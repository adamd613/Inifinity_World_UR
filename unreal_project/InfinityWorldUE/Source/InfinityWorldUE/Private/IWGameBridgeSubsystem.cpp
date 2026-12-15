#include "IWGameBridgeSubsystem.h"
#include "InfinityWorldUE.h"
#include "HttpModule.h"
#include "Interfaces/IHttpResponse.h"
#include "Dom/JsonObject.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/CommandLine.h"
#include "HAL/FileManager.h"
#include "Sound/SoundWaveProcedural.h"
#include "Sound/SoundWave.h"
#include "Kismet/GameplayStatics.h"
#include "Components/AudioComponent.h"
#include "Engine/Texture2D.h"

namespace
{
	bool ParseWavPcm16(const TArray<uint8>& WavBytes, uint32& OutSampleRate, uint16& OutNumChannels, const uint8*& OutPcmData, uint32& OutPcmSize)
	{
		if (WavBytes.Num() < 44) return false;
		const uint8* Data = WavBytes.GetData();
		if (FMemory::Memcmp(Data, "RIFF", 4) != 0 || FMemory::Memcmp(Data + 8, "WAVE", 4) != 0)
		{
			return false;
		}

		bool bHasFmt = false;
		bool bHasData = false;
		OutSampleRate = 24000;
		OutNumChannels = 1;
		OutPcmData = nullptr;
		OutPcmSize = 0;

		int32 Offset = 12;
		while (Offset + 8 <= WavBytes.Num())
		{
			uint32 ChunkSize = 0;
			FMemory::Memcpy(&ChunkSize, Data + Offset + 4, sizeof(uint32));
			const int32 PayloadOffset = Offset + 8;
			const uint32 SafeSize = static_cast<uint32>(FMath::Min<int64>(ChunkSize, FMath::Max<int64>(0, WavBytes.Num() - PayloadOffset)));

			if (FMemory::Memcmp(Data + Offset, "fmt ", 4) == 0 && SafeSize >= 16)
			{
				uint16 AudioFormat = 0;
				uint16 BitsPerSample = 0;
				FMemory::Memcpy(&AudioFormat, Data + PayloadOffset, sizeof(uint16));
				FMemory::Memcpy(&OutNumChannels, Data + PayloadOffset + 2, sizeof(uint16));
				FMemory::Memcpy(&OutSampleRate, Data + PayloadOffset + 4, sizeof(uint32));
				FMemory::Memcpy(&BitsPerSample, Data + PayloadOffset + 14, sizeof(uint16));
				if (AudioFormat != 1 || BitsPerSample != 16 || OutNumChannels == 0 || OutSampleRate == 0)
				{
					return false;
				}
				bHasFmt = true;
			}
			else if (FMemory::Memcmp(Data + Offset, "data", 4) == 0 && SafeSize > 0)
			{
				OutPcmData = Data + PayloadOffset;
				OutPcmSize = SafeSize;
				bHasData = true;
			}

			const int64 Advance = 8 + static_cast<int64>(ChunkSize) + (ChunkSize & 1);
			if (Advance <= 8 || Offset + Advance > WavBytes.Num() + 1) break;
			Offset += static_cast<int32>(Advance);
		}
		return bHasFmt && bHasData && OutPcmData != nullptr && OutPcmSize > 0;
	}

	FString ResolvePortraitAssetKey(const FIWEntity& Ent)
	{
		const FString IdLower = Ent.Id.ToLower();
		const FString ArchLower = Ent.Archetype.ToLower();
		const FString TplLower = Ent.TemplateName.ToLower();

		if (Ent.Faction == TEXT("party"))
		{
			if (ArchLower == TEXT("vanguard") || IdLower.Contains(TEXT("brannoc"))) return TEXT("brannoc_ironvow");
			if (ArchLower == TEXT("shadowblade") || IdLower.Contains(TEXT("sable"))) return TEXT("sable_wren");
			if (ArchLower == TEXT("arcanist") || IdLower.Contains(TEXT("ilyra"))) return TEXT("ilyra_vey");
			if (ArchLower == TEXT("warden") || IdLower.Contains(TEXT("oswin"))) return TEXT("oswin_thale");
			if (ArchLower == TEXT("ranger") || IdLower.Contains(TEXT("kaelan"))) return TEXT("kaelan_bramblethorne");
			if (ArchLower == TEXT("bard") || IdLower.Contains(TEXT("lyra"))) return TEXT("lyra_featherquill");
			if (ArchLower == TEXT("warlock") || IdLower.Contains(TEXT("malakor"))) return TEXT("malakor_the_bound");
			if (ArchLower == TEXT("monk") || IdLower.Contains(TEXT("jian"))) return TEXT("master_jian");
		}
		if (TplLower == TEXT("sepulcher_lich") || TplLower == TEXT("lich_wraith") || TplLower.Contains(TEXT("lich"))) return TEXT("sepulcher_lich");
		if (TplLower.Contains(TEXT("skeleton")) || TplLower.Contains(TEXT("ghoul")) || TplLower.Contains(TEXT("wight"))) return TEXT("skeleton_warrior");
		if (TplLower.Contains(TEXT("vampire"))) return TEXT("vampire_spawn");
		if (TplLower.Contains(TEXT("troll")) || TplLower.Contains(TEXT("behemoth")) || TplLower.Contains(TEXT("colossus"))) return TEXT("cavern_troll");
		if (TplLower.Contains(TEXT("hag")) || TplLower.Contains(TEXT("siren")) || TplLower.Contains(TEXT("wretch"))) return TEXT("mire_hag");
		if (TplLower.Contains(TEXT("gnarlkin")) || TplLower.Contains(TEXT("gnoll")) || TplLower.Contains(TEXT("goblin"))) return TEXT("goblin_raider");
		if (TplLower.Contains(TEXT("demon")) || TplLower.Contains(TEXT("pit_lord")) || TplLower.Contains(TEXT("pyrolord")) || TplLower.Contains(TEXT("archon")) || TplLower.Contains(TEXT("imp"))) return TEXT("abyssal_demon");
		if (TplLower == TEXT("mind_flayer") || TplLower.Contains(TEXT("intellect"))) return TEXT("mind_flayer");
		if (TplLower == TEXT("beholder") || TplLower == TEXT("spectator")) return TEXT("beholder");
		if (TplLower == TEXT("owlbear") || TplLower.Contains(TEXT("bear"))) return TEXT("owlbear");
		if (TplLower.Contains(TEXT("dragon")) || TplLower.Contains(TEXT("drake"))) return TEXT("ancient_dragon");
		if (TplLower.Contains(TEXT("cultist")) || TplLower.Contains(TEXT("warlock")) || TplLower.Contains(TEXT("inquisitor")) || TplLower.Contains(TEXT("stalker"))) return TEXT("malakor_the_bound");
		if (TplLower.Contains(TEXT("knight")) || TplLower.Contains(TEXT("warlord")) || TplLower.Contains(TEXT("sentinel")) || TplLower.Contains(TEXT("githyanki"))) return TEXT("brannoc_ironvow");

		// Deterministic portrait for any humanoid NPC
		if (Ent.Faction == TEXT("npc") || Ent.bIsNpc)
		{
			static const TCHAR* NpcPortraits[] = {
				TEXT("kaelan_bramblethorne"),
				TEXT("sable_wren"),
				TEXT("lyra_featherquill"),
				TEXT("oswin_thale"),
				TEXT("master_jian"),
				TEXT("ilyra_vey")
			};
			const uint32 Hash = GetTypeHash(Ent.Id + Ent.Name);
			return NpcPortraits[Hash % UE_ARRAY_COUNT(NpcPortraits)];
		}
		return TEXT("");
	}
}

void UIWGameBridgeSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	if (GConfig)
	{
		FString SavedKey;
		if (GConfig->GetString(TEXT("InfinityWorld.Settings"), TEXT("GeminiApiKey"), SavedKey, GGameUserSettingsIni))
		{
			CustomGeminiApiKey = SavedKey.TrimStartAndEnd();
		}
	}
	if (FParse::Param(FCommandLine::Get(), TEXT("IWAutoTest")))
	{
		bVoiceNarrationEnabled = false;
	}
	UE_LOG(LogInfinityWorld, Log, TEXT("IWGameBridgeSubsystem initialized (Server: %s)"), *ServerBaseUrl);
}

void UIWGameBridgeSubsystem::Deinitialize()
{
	StopNarrationAudio();
	if (IsValid(ActiveMusicAudio))
	{
		ActiveMusicAudio->Stop();
		ActiveMusicAudio = nullptr;
	}
	PortraitTextureCache.Empty();
	SfxCache.Empty();
	Super::Deinitialize();
}

void UIWGameBridgeSubsystem::CheckHealth()
{
	TWeakObjectPtr<UIWGameBridgeSubsystem> WeakThis(this);
	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(ServerBaseUrl + TEXT("/api/health"));
	Request->SetVerb(TEXT("GET"));
	Request->SetHeader(TEXT("Accept"), TEXT("application/json"));

	Request->OnProcessRequestComplete().BindLambda(
		[WeakThis](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bWasSuccessful)
		{
			if (!WeakThis.IsValid()) return;
			UIWGameBridgeSubsystem* Self = WeakThis.Get();
			const bool bOk = bWasSuccessful && Resp.IsValid() && EHttpResponseCodes::IsOk(Resp->GetResponseCode());
			const FString Body = Resp.IsValid() ? Resp->GetContentAsString() : TEXT("No response");
			if (bOk)
			{
				TSharedPtr<FJsonObject> RootObj;
				TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Body);
				if (FJsonSerializer::Deserialize(Reader, RootObj) && RootObj.IsValid())
				{
					const TSharedPtr<FJsonObject>* ProvidersPtr = nullptr;
					if (RootObj->TryGetObjectField(TEXT("providers"), ProvidersPtr) && ProvidersPtr && ProvidersPtr->IsValid())
					{
						bool bGemini = false;
						if ((*ProvidersPtr)->TryGetBoolField(TEXT("gemini"), bGemini))
						{
							Self->bServerHasGeminiKey = bGemini;
						}
					}
				}
			}
			Self->OnHealthChecked.Broadcast(bOk, Body);
		});

	Request->ProcessRequest();
}

bool UIWGameBridgeSubsystem::HasActiveGeminiKey() const
{
	return !CustomGeminiApiKey.TrimStartAndEnd().IsEmpty() || bServerHasGeminiKey;
}

void UIWGameBridgeSubsystem::SaveGeminiApiKey(const FString& NewKey)
{
	const FString Trimmed = NewKey.TrimStartAndEnd();
	CustomGeminiApiKey = Trimmed;
	if (GConfig)
	{
		GConfig->SetString(TEXT("InfinityWorld.Settings"), TEXT("GeminiApiKey"), *Trimmed, GGameUserSettingsIni);
		GConfig->Flush(false, GGameUserSettingsIni);
	}

	if (Trimmed.IsEmpty())
	{
		CheckHealth();
		return;
	}

	TSharedRef<FJsonObject> PayloadObj = MakeShared<FJsonObject>();
	PayloadObj->SetStringField(TEXT("geminiApiKey"), Trimmed);
	PayloadObj->SetStringField(TEXT("defaultProvider"), TEXT("gemini"));

	FString PayloadJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&PayloadJson);
	FJsonSerializer::Serialize(PayloadObj, Writer);

	TWeakObjectPtr<UIWGameBridgeSubsystem> WeakThis(this);
	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(ServerBaseUrl + TEXT("/api/settings"));
	Request->SetVerb(TEXT("POST"));
	Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
	Request->SetContentAsString(PayloadJson);
	Request->OnProcessRequestComplete().BindLambda(
		[WeakThis](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bWasSuccessful)
		{
			if (!WeakThis.IsValid()) return;
			WeakThis->CheckHealth();
		});
	Request->ProcessRequest();
	OnStatusMessage.Broadcast(TEXT("Gemini API key saved locally and synced with server."));
}

void UIWGameBridgeSubsystem::ClearGeminiApiKey()
{
	CustomGeminiApiKey.Empty();
	if (GConfig)
	{
		GConfig->SetString(TEXT("InfinityWorld.Settings"), TEXT("GeminiApiKey"), TEXT(""), GGameUserSettingsIni);
		GConfig->Flush(false, GGameUserSettingsIni);
	}
	CheckHealth();
	OnStatusMessage.Broadcast(TEXT("Cleared personal Gemini API key."));
}

void UIWGameBridgeSubsystem::StartNewGame(const FString& PayloadJson)
{
	SendJsonPost(TEXT("/api/new-game"), PayloadJson, false);
}

void UIWGameBridgeSubsystem::StartQuickCampaign(const FString& PremiseText)
{
	FIWHeroCreationSpec Spec;
	Spec.PremiseText = PremiseText;
	StartCustomCampaign(Spec);
}

void UIWGameBridgeSubsystem::StartCustomCampaign(const FIWHeroCreationSpec& Spec)
{
	TSharedRef<FJsonObject> RootObj = MakeShared<FJsonObject>();
	TSharedRef<FJsonObject> CharObj = MakeShared<FJsonObject>();
	CharObj->SetStringField(TEXT("name"), Spec.HeroName.IsEmpty() ? TEXT("Brannoc Ironvow") : Spec.HeroName);
	CharObj->SetStringField(TEXT("pronouns"), Spec.Pronouns.IsEmpty() ? TEXT("they/them") : Spec.Pronouns);
	CharObj->SetStringField(TEXT("archetype"), Spec.Archetype.IsEmpty() ? TEXT("vanguard") : Spec.Archetype.ToLower());
	CharObj->SetStringField(TEXT("race"), Spec.Race.IsEmpty() ? TEXT("human") : Spec.Race.ToLower());
	CharObj->SetStringField(TEXT("origin"), Spec.Origin.IsEmpty() ? TEXT("exiled_noble") : Spec.Origin.ToLower());
	if (!Spec.Bio.IsEmpty())
	{
		CharObj->SetStringField(TEXT("bio"), Spec.Bio);
	}

	TArray<TSharedPtr<FJsonValue>> TraitVals;
	for (const FString& T : Spec.Traits)
	{
		if (!T.IsEmpty())
		{
			TraitVals.Add(MakeShared<FJsonValueString>(T));
		}
	}
	CharObj->SetArrayField(TEXT("traits"), TraitVals);

	TSharedRef<FJsonObject> AttrObj = MakeShared<FJsonObject>();
	AttrObj->SetNumberField(TEXT("might"), Spec.Might);
	AttrObj->SetNumberField(TEXT("agility"), Spec.Agility);
	AttrObj->SetNumberField(TEXT("resilience"), Spec.Resilience);
	AttrObj->SetNumberField(TEXT("intellect"), Spec.Intellect);
	AttrObj->SetNumberField(TEXT("awareness"), Spec.Awareness);
	AttrObj->SetNumberField(TEXT("presence"), Spec.Presence);
	CharObj->SetObjectField(TEXT("attributes"), AttrObj);

	TSharedRef<FJsonObject> AppObj = MakeShared<FJsonObject>();
	AppObj->SetStringField(TEXT("armorTheme"), Spec.ArmorTheme.IsEmpty() ? TEXT("medieval") : Spec.ArmorTheme);
	AppObj->SetStringField(TEXT("bodyType"), Spec.BodyType.IsEmpty() ? TEXT("average") : Spec.BodyType);
	AppObj->SetStringField(TEXT("weaponStyle"), Spec.WeaponStyle.IsEmpty() ? TEXT("sword_shield") : Spec.WeaponStyle);
	AppObj->SetStringField(TEXT("headgear"), Spec.Headgear.IsEmpty() ? TEXT("none") : Spec.Headgear);
	CharObj->SetObjectField(TEXT("appearance"), AppObj);

	RootObj->SetObjectField(TEXT("character"), CharObj);

	TSharedRef<FJsonObject> PremiseObj = MakeShared<FJsonObject>();
	PremiseObj->SetStringField(TEXT("id"), TEXT("ue5_custom"));
	PremiseObj->SetStringField(TEXT("title"), Spec.PremiseTitle.IsEmpty() ? TEXT("") : Spec.PremiseTitle);
	PremiseObj->SetStringField(TEXT("theme"), Spec.PremiseTheme.IsEmpty() ? TEXT("premise_driven") : Spec.PremiseTheme.ToLower());
	PremiseObj->SetStringField(TEXT("text"), Spec.PremiseText);
	PremiseObj->SetNumberField(TEXT("startingLevel"), FMath::Clamp(Spec.StartingLevel, 1, 8));
	RootObj->SetObjectField(TEXT("premisePreset"), PremiseObj);

	FString JsonStr;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&JsonStr);
	FJsonSerializer::Serialize(RootObj, Writer);

	const FString DisplayTitle = Spec.PremiseTitle.IsEmpty() ? TEXT("Custom Saga") : Spec.PremiseTitle;
	OnStatusMessage.Broadcast(FString::Printf(TEXT("Architecting '%s' with AI Game Master..."), *DisplayTitle));
	SendJsonPost(TEXT("/api/new-game"), JsonStr, false);
}

void UIWGameBridgeSubsystem::RequestGeneratePremise(const FString& CurrentPrompt, const FString& Style)
{
	TSharedRef<FJsonObject> ReqObj = MakeShared<FJsonObject>();
	ReqObj->SetStringField(TEXT("theme"), TEXT("premise_driven"));
	ReqObj->SetStringField(TEXT("tone"), Style == TEXT("silly") ? TEXT("Absurd Comedy & Satire") : TEXT("Premise Driven"));
	ReqObj->SetStringField(TEXT("prompt"), CurrentPrompt);
	ReqObj->SetStringField(TEXT("style"), Style.IsEmpty() ? TEXT("standard") : Style);

	FString PayloadJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&PayloadJson);
	FJsonSerializer::Serialize(ReqObj, Writer);

	TWeakObjectPtr<UIWGameBridgeSubsystem> WeakThis(this);
	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(ServerBaseUrl + TEXT("/api/generate-premise"));
	Request->SetVerb(TEXT("POST"));
	Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
	const FString TrimmedKey = CustomGeminiApiKey.TrimStartAndEnd();
	if (!TrimmedKey.IsEmpty())
	{
		Request->SetHeader(TEXT("x-gemini-api-key"), TrimmedKey);
	}
	Request->SetContentAsString(PayloadJson);

	OnStatusMessage.Broadcast(Style == TEXT("silly")
		? TEXT("Dreaming up a chaotic premise with AI DM...")
		: TEXT("Conjuring a fresh adventure premise with AI DM..."));

	Request->OnProcessRequestComplete().BindLambda(
		[WeakThis, Style](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bWasSuccessful)
		{
			if (!WeakThis.IsValid()) return;
			UIWGameBridgeSubsystem* Self = WeakThis.Get();

			if (bWasSuccessful && Resp.IsValid() && EHttpResponseCodes::IsOk(Resp->GetResponseCode()))
			{
				TSharedPtr<FJsonObject> RespObj;
				TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Resp->GetContentAsString());
				if (FJsonSerializer::Deserialize(Reader, RespObj) && RespObj.IsValid())
				{
					FString GenTitle, GenText, GenTheme;
					RespObj->TryGetStringField(TEXT("title"), GenTitle);
					RespObj->TryGetStringField(TEXT("text"), GenText);
					RespObj->TryGetStringField(TEXT("theme"), GenTheme);
					if (!GenText.IsEmpty())
					{
						Self->OnPremiseGenerated.Broadcast(GenTitle, GenText, GenTheme);
						Self->OnStatusMessage.Broadcast(TEXT("AI DM forged a new adventure prompt!"));
						return;
					}
				}
			}

			// Offline fallback
			const FString FallbackTitle = (Style == TEXT("silly"))
				? TEXT("The Great Duck Tax Uprising")
				: TEXT("Shadows of the Ashen Sanctuary");
			const FString FallbackText = (Style == TEXT("silly"))
				? TEXT("A pretentious goblin baron has taxed every tavern tankard in the valley, replacing all ale with lukewarm turnip broth. Your party storms his gilded manor with spoons, mischief, and questionable strategy.")
				: TEXT("Tomb bells toll beneath a violet storm front as ancient bone-wards crack open. Armed with torchlight and iron, your party descends to seal the breach before the valley falls to darkness.");
			Self->OnPremiseGenerated.Broadcast(FallbackTitle, FallbackText, (Style == TEXT("silly")) ? TEXT("tavern") : TEXT("crypt"));
			Self->OnStatusMessage.Broadcast(TEXT("Generated offline premise spark (start :8787 + Gemini key for AI generation)."));
		});

	Request->ProcessRequest();
}

FString UIWGameBridgeSubsystem::DetectThemeFromPremiseText(const FString& Text, const FString& Title)
{
	const FString L = (Title + TEXT(" ") + Text).ToLower();
	if (L.Contains(TEXT("cyber")) || L.Contains(TEXT("neon")) || L.Contains(TEXT("arcology")) || L.Contains(TEXT("hacker"))) return TEXT("cyberpunk");
	if (L.Contains(TEXT("steampunk")) || L.Contains(TEXT("airship")) || L.Contains(TEXT("clockwork")) || L.Contains(TEXT("brass"))) return TEXT("steampunk");
	if (L.Contains(TEXT("space")) || L.Contains(TEXT("starship")) || L.Contains(TEXT("orbital")) || L.Contains(TEXT("galaxy"))) return TEXT("space");
	if (L.Contains(TEXT("vampire")) || L.Contains(TEXT("blood")) || L.Contains(TEXT("crimson")) || L.Contains(TEXT("masquerade"))) return TEXT("sanguine");
	if (L.Contains(TEXT("tavern")) || L.Contains(TEXT("inn")) || L.Contains(TEXT("ale")) || L.Contains(TEXT("barkeep"))) return TEXT("tavern");
	if (L.Contains(TEXT("crypt")) || L.Contains(TEXT("tomb")) || L.Contains(TEXT("catacomb")) || L.Contains(TEXT("undead")) || L.Contains(TEXT("lich"))) return TEXT("crypt");
	if (L.Contains(TEXT("forest")) || L.Contains(TEXT("woods")) || L.Contains(TEXT("grove")) || L.Contains(TEXT("sylvan"))) return TEXT("forest");
	if (L.Contains(TEXT("swamp")) || L.Contains(TEXT("bog")) || L.Contains(TEXT("marsh")) || L.Contains(TEXT("mire"))) return TEXT("swamp");
	if (L.Contains(TEXT("ocean")) || L.Contains(TEXT("galleon")) || L.Contains(TEXT("pirate")) || L.Contains(TEXT("sea"))) return TEXT("ocean");
	if (L.Contains(TEXT("island")) || L.Contains(TEXT("atoll")) || L.Contains(TEXT("coral"))) return TEXT("island");
	if (L.Contains(TEXT("volcan")) || L.Contains(TEXT("magma")) || L.Contains(TEXT("lava")) || L.Contains(TEXT("caldera"))) return TEXT("volcano");
	if (L.Contains(TEXT("glacier")) || L.Contains(TEXT("frost")) || L.Contains(TEXT("ice")) || L.Contains(TEXT("blizzard"))) return TEXT("glacier");
	if (L.Contains(TEXT("abyss")) || L.Contains(TEXT("demon")) || L.Contains(TEXT("infernal")) || L.Contains(TEXT("hell"))) return TEXT("abyssal");
	if (L.Contains(TEXT("astral")) || L.Contains(TEXT("celestial")) || L.Contains(TEXT("starlight"))) return TEXT("astral");
	if (L.Contains(TEXT("temple")) || L.Contains(TEXT("shrine")) || L.Contains(TEXT("sanctum"))) return TEXT("temple");
	if (L.Contains(TEXT("cavern")) || L.Contains(TEXT("cave")) || L.Contains(TEXT("crystal")) || L.Contains(TEXT("mine"))) return TEXT("cavern");
	if (L.Contains(TEXT("castle")) || L.Contains(TEXT("keep")) || L.Contains(TEXT("throne")) || L.Contains(TEXT("citadel"))) return TEXT("castle");
	if (L.Contains(TEXT("desert")) || L.Contains(TEXT("oasis")) || L.Contains(TEXT("dune")) || L.Contains(TEXT("pyramid"))) return TEXT("desert");
	if (L.Contains(TEXT("village")) || L.Contains(TEXT("town")) || L.Contains(TEXT("hamlet"))) return TEXT("village");
	if (L.Contains(TEXT("city")) || L.Contains(TEXT("street")) || L.Contains(TEXT("syndicate"))) return TEXT("city");
	if (L.Contains(TEXT("sewer")) || L.Contains(TEXT("cistern")) || L.Contains(TEXT("aqueduct"))) return TEXT("sewer");
	if (L.Contains(TEXT("mountain")) || L.Contains(TEXT("peak")) || L.Contains(TEXT("crag"))) return TEXT("mountain");
	return TEXT("ruins");
}

void UIWGameBridgeSubsystem::SendDMAction(const FString& PayloadJson)
{
	SendJsonPost(TEXT("/api/ue/chat"), PayloadJson, true);
}

void UIWGameBridgeSubsystem::SendPlayerAction(const FString& ActionText)
{
	const FString Trimmed = ActionText.TrimStartAndEnd();
	if (Trimmed.IsEmpty()) return;

	if (LastRawGameStateJson.IsEmpty())
	{
		LoadSampleCryptOffline();
	}

	TSharedPtr<FJsonObject> StateObj;
	if (!LastRawGameStateJson.IsEmpty())
	{
		TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(LastRawGameStateJson);
		FJsonSerializer::Deserialize(Reader, StateObj);
	}

	TSharedRef<FJsonObject> PayloadObj = MakeShared<FJsonObject>();
	PayloadObj->SetStringField(TEXT("message"), Trimmed);
	if (!SelectedHeroId.IsEmpty())
	{
		PayloadObj->SetStringField(TEXT("actorId"), SelectedHeroId);
		PayloadObj->SetStringField(TEXT("activeEntityId"), SelectedHeroId);
	}
	if (StateObj.IsValid())
	{
		PayloadObj->SetObjectField(TEXT("state"), StateObj.ToSharedRef());
	}

	FString PayloadJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&PayloadJson);
	FJsonSerializer::Serialize(PayloadObj, Writer);

	OnStatusMessage.Broadcast(FString::Printf(TEXT("AI DM resolving: \"%s\"..."), *Trimmed));
	SendJsonPost(TEXT("/api/ue/chat"), PayloadJson, true);
}

void UIWGameBridgeSubsystem::SendUeAction(const FString& ActionName, TSharedPtr<FJsonObject> ExtraParams, bool bSpeakNarration, const FString& PendingChatFollowUpPrompt)
{
	if (bIsBusy)
	{
		UE_LOG(LogInfinityWorld, Warning, TEXT("SendUeAction('%s') skipped because bIsBusy=true"), *ActionName);
		return;
	}
	if (LastRawGameStateJson.IsEmpty())
	{
		LoadSampleCryptOffline();
	}

	TSharedPtr<FJsonObject> StateObj;
	if (!LastRawGameStateJson.IsEmpty())
	{
		TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(LastRawGameStateJson);
		FJsonSerializer::Deserialize(Reader, StateObj);
	}

	TSharedRef<FJsonObject> PayloadObj = ExtraParams.IsValid() ? ExtraParams.ToSharedRef() : MakeShared<FJsonObject>();
	PayloadObj->SetStringField(TEXT("action"), ActionName);
	if (!SelectedHeroId.IsEmpty() && !PayloadObj->HasField(TEXT("actorId")))
	{
		PayloadObj->SetStringField(TEXT("actorId"), SelectedHeroId);
	}
	if (StateObj.IsValid())
	{
		PayloadObj->SetObjectField(TEXT("state"), StateObj.ToSharedRef());
	}

	FString PayloadJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&PayloadJson);
	FJsonSerializer::Serialize(PayloadObj, Writer);

	bIsBusy = true;
	TWeakObjectPtr<UIWGameBridgeSubsystem> WeakThis(this);
	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(ServerBaseUrl + TEXT("/api/ue/action"));
	Request->SetVerb(TEXT("POST"));
	Request->SetTimeout(12.0f);
	Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
	Request->SetHeader(TEXT("Accept"), TEXT("application/json"));
	const FString TrimmedKey = CustomGeminiApiKey.TrimStartAndEnd();
	if (!TrimmedKey.IsEmpty())
	{
		Request->SetHeader(TEXT("x-gemini-api-key"), TrimmedKey);
	}
	Request->SetContentAsString(PayloadJson);

	Request->OnProcessRequestComplete().BindLambda(
		[WeakThis, ActionName, bSpeakNarration, PendingChatFollowUpPrompt](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bWasSuccessful)
		{
			if (!WeakThis.IsValid()) return;
			UIWGameBridgeSubsystem* Self = WeakThis.Get();
			Self->bIsBusy = false;

			if (!bWasSuccessful || !Resp.IsValid() || !EHttpResponseCodes::IsOk(Resp->GetResponseCode()))
			{
				const int32 Code = Resp.IsValid() ? Resp->GetResponseCode() : 0;
				const FString ErrBody = Resp.IsValid() ? Resp->GetContentAsString().Left(240) : TEXT("No response");
				UE_LOG(LogInfinityWorld, Warning, TEXT("SendUeAction('%s') failed (ok=%d HTTP %d): %s"), *ActionName, bWasSuccessful ? 1 : 0, Code, *ErrBody);
				Self->OnStatusMessage.Broadcast(FString::Printf(TEXT("Action '%s' failed (HTTP %d) — check server on :8787"), *ActionName, Code));
				return;
			}
			UE_LOG(LogInfinityWorld, Log, TEXT("SendUeAction('%s') OK (%d bytes)"), *ActionName, Resp->GetContentAsString().Len());

			TSharedPtr<FJsonObject> RootObj;
			TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Resp->GetContentAsString());
			if (FJsonSerializer::Deserialize(Reader, RootObj) && RootObj.IsValid())
			{
				Self->ProcessUeEngineResponse(RootObj, bSpeakNarration);

				bool bNeedsDm = false;
				FString DmPrompt = PendingChatFollowUpPrompt;
				if (RootObj->TryGetBoolField(TEXT("needsDmFollowUp"), bNeedsDm) && bNeedsDm)
				{
					FString ServerPrompt;
					if (RootObj->TryGetStringField(TEXT("dmFollowUpPrompt"), ServerPrompt) && !ServerPrompt.IsEmpty())
					{
						DmPrompt = ServerPrompt;
					}
					if (!DmPrompt.IsEmpty())
					{
						Self->SendPlayerAction(DmPrompt);
					}
				}
			}
		});

	Request->ProcessRequest();
}

void UIWGameBridgeSubsystem::ProcessUeEngineResponse(const TSharedPtr<FJsonObject>& RootObj, bool bSpeakNarration)
{
	if (!RootObj.IsValid()) return;

	// Broadcast A* walked paths BEFORE ParseGameStateJson so SyncEntitiesInPlace sees active path targets
	const TSharedPtr<FJsonObject>* WalkedPtr = nullptr;
	if (RootObj->TryGetObjectField(TEXT("walkedPaths"), WalkedPtr) && WalkedPtr && WalkedPtr->IsValid())
	{
		for (const auto& Pair : (*WalkedPtr)->Values)
		{
			const TArray<TSharedPtr<FJsonValue>>* PtsArr = nullptr;
			if (Pair.Value->TryGetArray(PtsArr) && PtsArr && PtsArr->Num() > 1)
			{
				TArray<FIWGridPoint> PathPts;
				for (const auto& Pv : *PtsArr)
				{
					const TSharedPtr<FJsonObject> PObj = Pv->AsObject();
					if (!PObj.IsValid()) continue;
					FIWGridPoint Pt;
					PObj->TryGetNumberField(TEXT("x"), Pt.X);
					PObj->TryGetNumberField(TEXT("z"), Pt.Z);
					PathPts.Add(Pt);
				}
				if (PathPts.Num() > 1)
				{
					FString EntKey;
					EntKey = Pair.Key;
					OnEntityPathMoved.Broadcast(EntKey, PathPts);
				}
			}
		}
	}

	FString BodyStr;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&BodyStr);
	FJsonSerializer::Serialize(RootObj.ToSharedRef(), Writer);
	ParseGameStateJson(BodyStr);

	double XpVal = 0.0;
	int32 XpGained = 0;
	if (RootObj->TryGetNumberField(TEXT("xpGained"), XpVal))
	{
		XpGained = static_cast<int32>(XpVal);
	}
	TArray<FString> LevelUpReadyIds;
	const TArray<TSharedPtr<FJsonValue>>* ReadyArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("levelUpReadyIds"), ReadyArr) && ReadyArr)
	{
		for (const auto& V : *ReadyArr)
		{
			FString IdStr;
			if (V->TryGetString(IdStr) && !IdStr.IsEmpty())
			{
				LevelUpReadyIds.Add(IdStr);
			}
		}
	}
	if (XpGained > 0 || LevelUpReadyIds.Num() > 0)
	{
		OnXpAwarded.Broadcast(XpGained, LevelUpReadyIds);
	}

	const TSharedPtr<FJsonObject>* FleePtr = nullptr;
	if (RootObj->TryGetObjectField(TEXT("fleeAssessment"), FleePtr) && FleePtr && FleePtr->IsValid())
	{
		FIWFleeAssessment FA;
		FA.bValid = true;
		(*FleePtr)->TryGetBoolField(TEXT("canFlee"), FA.bCanFlee);
		(*FleePtr)->TryGetBoolField(TEXT("isActorsTurn"), FA.bIsActorsTurn);
		(*FleePtr)->TryGetBoolField(TEXT("hasAction"), FA.bHasAction);
		(*FleePtr)->TryGetBoolField(TEXT("isDisengaged"), FA.bIsDisengaged);
		(*FleePtr)->TryGetNumberField(TEXT("adjacentFoeCount"), FA.AdjacentFoeCount);
		(*FleePtr)->TryGetNumberField(TEXT("livingFoeCount"), FA.LivingFoeCount);
		(*FleePtr)->TryGetNumberField(TEXT("escapeDc"), FA.EscapeDc);
		(*FleePtr)->TryGetBoolField(TEXT("hasAdvantage"), FA.bHasAdvantage);
		(*FleePtr)->TryGetStringField(TEXT("previousSceneName"), FA.PreviousSceneName);
		(*FleePtr)->TryGetStringField(TEXT("reason"), FA.Reason);
		const TArray<TSharedPtr<FJsonValue>>* BdArr = nullptr;
		if ((*FleePtr)->TryGetArrayField(TEXT("dcBreakdown"), BdArr) && BdArr)
		{
			TArray<FString> Parts;
			for (const auto& V : *BdArr)
			{
				FString S;
				if (V->TryGetString(S) && !S.IsEmpty()) Parts.Add(S);
			}
			FA.DcBreakdown = FString::Join(Parts, TEXT(" · "));
		}
		OnFleeAssessmentReceived.Broadcast(FA);
	}

	if (const FIWEntity* HeroAfter = FindEntityById(SelectedHeroId))
	{
		RequestTacticalQuery(HeroAfter->X, HeroAfter->Z);
	}

	FString NewSelId;
	if (RootObj->TryGetStringField(TEXT("selectedEntityId"), NewSelId) && !NewSelId.IsEmpty())
	{
		if (FindEntityById(NewSelId))
		{
			SelectedHeroId = NewSelId;
			OnSelectedHeroChanged.Broadcast(SelectedHeroId);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* SfxArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("sfxCues"), SfxArr) && SfxArr)
	{
		for (const auto& Val : *SfxArr)
		{
			FString Cue;
			if (Val->TryGetString(Cue) && !Cue.IsEmpty())
			{
				PlaySfx(Cue, 0.72f);
			}
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* AnimArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("actionAnims"), AnimArr) && AnimArr)
	{
		for (const auto& Val : *AnimArr)
		{
			const TSharedPtr<FJsonObject> AObj = Val->AsObject();
			if (!AObj.IsValid()) continue;
			FString EntId, ActType;
			int32 TX = 0, TZ = 0;
			AObj->TryGetStringField(TEXT("entityId"), EntId);
			AObj->TryGetStringField(TEXT("actionType"), ActType);
			AObj->TryGetNumberField(TEXT("targetX"), TX);
			AObj->TryGetNumberField(TEXT("targetZ"), TZ);
			if (!EntId.IsEmpty() && !ActType.IsEmpty())
			{
				OnEntityActionTriggered.Broadcast(EntId, ActType, TX, TZ);
			}
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* FloatArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("floatingTexts"), FloatArr) && FloatArr)
	{
		for (const auto& Val : *FloatArr)
		{
			const TSharedPtr<FJsonObject> FObj = Val->AsObject();
			if (!FObj.IsValid()) continue;
			int32 FX = 0, FZ = 0;
			FString Txt, Col;
			FObj->TryGetNumberField(TEXT("x"), FX);
			FObj->TryGetNumberField(TEXT("z"), FZ);
			FObj->TryGetStringField(TEXT("text"), Txt);
			FObj->TryGetStringField(TEXT("color"), Col);
			if (!Txt.IsEmpty())
			{
				OnFloatingTextRequested.Broadcast(FX, FZ, Txt, Col.IsEmpty() ? TEXT("#ffffff") : Col);
			}
		}
	}

	const TSharedPtr<FJsonObject>* LvlOptPtr = nullptr;
	if (RootObj->TryGetObjectField(TEXT("levelUpOptions"), LvlOptPtr) && LvlOptPtr && LvlOptPtr->IsValid())
	{
		FIWLevelUpOptions Opts;
		Opts.bValid = true;
		(*LvlOptPtr)->TryGetStringField(TEXT("heroId"), Opts.HeroId);
		(*LvlOptPtr)->TryGetStringField(TEXT("heroName"), Opts.HeroName);
		(*LvlOptPtr)->TryGetStringField(TEXT("archetype"), Opts.Archetype);
		(*LvlOptPtr)->TryGetNumberField(TEXT("currentLevel"), Opts.CurrentLevel);
		(*LvlOptPtr)->TryGetNumberField(TEXT("nextLevel"), Opts.NextLevel);
		(*LvlOptPtr)->TryGetNumberField(TEXT("currentMaxHp"), Opts.CurrentMaxHp);
		(*LvlOptPtr)->TryGetNumberField(TEXT("baseNextMaxHp"), Opts.BaseNextMaxHp);
		(*LvlOptPtr)->TryGetBoolField(TEXT("needsSubclass"), Opts.bNeedsSubclass);
		(*LvlOptPtr)->TryGetStringField(TEXT("currentSubclassId"), Opts.CurrentSubclassId);
		(*LvlOptPtr)->TryGetStringField(TEXT("currentSubclassName"), Opts.CurrentSubclassName);
		(*LvlOptPtr)->TryGetStringField(TEXT("classUnlockTitle"), Opts.ClassUnlockTitle);
		(*LvlOptPtr)->TryGetStringField(TEXT("classUnlockDesc"), Opts.ClassUnlockDesc);
		(*LvlOptPtr)->TryGetStringField(TEXT("classUnlockAbilityId"), Opts.ClassUnlockAbilityId);

		const TArray<TSharedPtr<FJsonValue>>* ScArr = nullptr;
		if ((*LvlOptPtr)->TryGetArrayField(TEXT("subclasses"), ScArr) && ScArr)
		{
			for (const auto& V : *ScArr)
			{
				const TSharedPtr<FJsonObject> SObj = V->AsObject();
				if (!SObj.IsValid()) continue;
				FIWLevelUpSubclassOption Sc;
				SObj->TryGetStringField(TEXT("id"), Sc.Id);
				SObj->TryGetStringField(TEXT("name"), Sc.Name);
				SObj->TryGetStringField(TEXT("tagline"), Sc.Tagline);
				SObj->TryGetStringField(TEXT("passiveName"), Sc.PassiveName);
				SObj->TryGetStringField(TEXT("passiveDesc"), Sc.PassiveDesc);
				SObj->TryGetStringField(TEXT("nextUnlockTitle"), Sc.NextUnlockTitle);
				SObj->TryGetStringField(TEXT("nextUnlockDesc"), Sc.NextUnlockDesc);
				SObj->TryGetStringField(TEXT("nextUnlockAbilityId"), Sc.NextUnlockAbilityId);
				if (!Sc.Id.IsEmpty()) Opts.Subclasses.Add(Sc);
			}
		}

		const TArray<TSharedPtr<FJsonValue>>* FtArr = nullptr;
		if ((*LvlOptPtr)->TryGetArrayField(TEXT("feats"), FtArr) && FtArr)
		{
			for (const auto& V : *FtArr)
			{
				const TSharedPtr<FJsonObject> FObj = V->AsObject();
				if (!FObj.IsValid()) continue;
				FIWLevelUpFeatOption Ft;
				FObj->TryGetStringField(TEXT("id"), Ft.Id);
				FObj->TryGetStringField(TEXT("name"), Ft.Name);
				FObj->TryGetStringField(TEXT("effectSummary"), Ft.EffectSummary);
				FObj->TryGetStringField(TEXT("description"), Ft.Description);
				if (!Ft.Id.IsEmpty()) Opts.Feats.Add(Ft);
			}
		}

		OnLevelUpOptionsReceived.Broadcast(Opts);
	}

	const TArray<TSharedPtr<FJsonValue>>* RollsArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("rolls"), RollsArr) && RollsArr && RollsArr->Num() > 0)
	{
		const TSharedPtr<FJsonObject> RollObj = (*RollsArr)[RollsArr->Num() - 1]->AsObject();
		if (RollObj.IsValid())
		{
			FIWRollRecord Roll;
			RollObj->TryGetStringField(TEXT("kind"), Roll.Kind);
			RollObj->TryGetStringField(TEXT("label"), Roll.Label);
			RollObj->TryGetStringField(TEXT("actorName"), Roll.ActorName);
			RollObj->TryGetNumberField(TEXT("sides"), Roll.Sides);
			RollObj->TryGetNumberField(TEXT("modifier"), Roll.Modifier);
			RollObj->TryGetNumberField(TEXT("total"), Roll.Total);
			double DcVal = 0.0;
			if (RollObj->TryGetNumberField(TEXT("dc"), DcVal))
			{
				Roll.DC = static_cast<int32>(DcVal);
				Roll.bHasDC = (Roll.DC > 0);
			}
			RollObj->TryGetBoolField(TEXT("success"), Roll.bSuccess);
			RollObj->TryGetBoolField(TEXT("critical"), Roll.bCritical);
			const TArray<TSharedPtr<FJsonValue>>* DiceArr = nullptr;
			if (RollObj->TryGetArrayField(TEXT("dice"), DiceArr) && DiceArr && DiceArr->Num() > 0)
			{
				Roll.DieResult = static_cast<int32>((*DiceArr)[0]->AsNumber());
			}
			LastDiceRoll = Roll;
			OnDiceRollReceived.Broadcast(LastDiceRoll);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* CombatLinesArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("combatLines"), CombatLinesArr) && CombatLinesArr)
	{
		for (int32 LineIdx = 0; LineIdx < CombatLinesArr->Num(); ++LineIdx)
		{
			FString Line;
			if ((*CombatLinesArr)[LineIdx]->TryGetString(Line) && !Line.IsEmpty())
			{
				const FString CleanLine = CleanDisplayMarkdown(Line);
				const FIWRollRecord* OptRoll = (RollsArr && RollsArr->IsValidIndex(LineIdx) && LastDiceRoll.Total > 0) ? &LastDiceRoll : nullptr;
				FIWCombatLogEntry CEntry = ClassifyCombatLogLine(CleanLine, OptRoll);
				CombatLogHistory.Add(CEntry);
				if (CombatLogHistory.Num() > 120)
				{
					CombatLogHistory.RemoveAt(0, CombatLogHistory.Num() - 120);
				}
				OnCombatLogReceived.Broadcast(CEntry);
			}
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* SysArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("systemMessages"), SysArr) && SysArr)
	{
		for (const auto& Val : *SysArr)
		{
			FString Line;
			if (Val->TryGetString(Line) && !Line.IsEmpty())
			{
				OnDMNarrationReceived.Broadcast(CleanDisplayMarkdown(Line));
			}
		}
	}

	FString CombatAlert;
	if (RootObj->TryGetStringField(TEXT("combatAlert"), CombatAlert) && !CombatAlert.IsEmpty())
	{
		OnStatusMessage.Broadcast(CombatAlert);
	}
	else if (CurrentCombat.bActive)
	{
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Combat Round %d — Click enemies to strike, abilities, or End Turn."), FMath::Max(1, CurrentCombat.Round)));
	}
	else
	{
		OnStatusMessage.Broadcast(TEXT("Explore freely — click ground to move, enemies to engage, or type an action."));
	}

	FString Narration;
	if (RootObj->TryGetStringField(TEXT("narration"), Narration) && !Narration.IsEmpty())
	{
		LastNarration = CleanDisplayMarkdown(Narration);
		OnDMNarrationReceived.Broadcast(LastNarration);
		if (bSpeakNarration && bVoiceNarrationEnabled)
		{
			RequestNarrationAudio(Narration);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* ChoicesArr = nullptr;
	if (RootObj->TryGetArrayField(TEXT("choices"), ChoicesArr) && ChoicesArr)
	{
		CurrentChoices.Empty();
		for (const auto& Val : *ChoicesArr)
		{
			FString ChoiceStr;
			if (Val->TryGetString(ChoiceStr) && !ChoiceStr.IsEmpty())
			{
				CurrentChoices.Add(ChoiceStr);
			}
		}
		OnChoicesUpdated.Broadcast(CurrentChoices);
	}
}

void UIWGameBridgeSubsystem::SendJsonPost(const FString& Endpoint, const FString& PayloadJson, bool bIsChatResponse)
{
	bIsBusy = true;
	TWeakObjectPtr<UIWGameBridgeSubsystem> WeakThis(this);

	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(ServerBaseUrl + Endpoint);
	Request->SetVerb(TEXT("POST"));
	Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
	Request->SetHeader(TEXT("Accept"), TEXT("application/json"));
	const FString TrimmedKey = CustomGeminiApiKey.TrimStartAndEnd();
	if (!TrimmedKey.IsEmpty())
	{
		Request->SetHeader(TEXT("x-gemini-api-key"), TrimmedKey);
	}
	Request->SetContentAsString(PayloadJson);

	Request->OnProcessRequestComplete().BindLambda(
		[WeakThis, bIsChatResponse, Endpoint](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bWasSuccessful)
		{
			if (!WeakThis.IsValid()) return;
			UIWGameBridgeSubsystem* Self = WeakThis.Get();
			Self->bIsBusy = false;

			if (!bWasSuccessful || !Resp.IsValid() || !EHttpResponseCodes::IsOk(Resp->GetResponseCode()))
			{
				const int32 Code = Resp.IsValid() ? Resp->GetResponseCode() : 0;
				const FString ErrBody = Resp.IsValid() ? Resp->GetContentAsString() : TEXT("Server offline (start npm run dev on port 8787)");
				UE_LOG(LogInfinityWorld, Warning, TEXT("HTTP POST %s failed (%d): %s"), *Endpoint, Code, *ErrBody);
				Self->OnStatusMessage.Broadcast(FString::Printf(TEXT("AI DM %s (%d) — loaded offline sample or verify server on :8787"), *Endpoint, Code));
				if (!bIsChatResponse && Self->CurrentScene.Id.IsEmpty())
				{
					Self->LoadSampleCryptOffline();
				}
				return;
			}

			const FString Body = Resp->GetContentAsString();
			TSharedPtr<FJsonObject> RootObj;
			TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Body);
			if (FJsonSerializer::Deserialize(Reader, RootObj) && RootObj.IsValid())
			{
				if (RootObj->HasField(TEXT("combatLines")) || RootObj->HasField(TEXT("floatingTexts")) || RootObj->HasField(TEXT("ok")))
				{
					Self->ProcessUeEngineResponse(RootObj, true);
					return;
				}
			}

			Self->ParseGameStateJson(Body);
			Self->OnStatusMessage.Broadcast(TEXT("Live AI DM connected — click ground to move, enemies to attack, or type any action."));

			if (RootObj.IsValid())
			{
				FString Narration;
				if (RootObj->TryGetStringField(TEXT("narration"), Narration) && !Narration.IsEmpty())
				{
					Self->LastNarration = CleanDisplayMarkdown(Narration);
					Self->OnDMNarrationReceived.Broadcast(Self->LastNarration);
					if (Self->bVoiceNarrationEnabled)
					{
						Self->RequestNarrationAudio(Narration);
					}
				}
				else if (!bIsChatResponse)
				{
					FString OpeningText;
					const TArray<TSharedPtr<FJsonValue>>* LogArr = nullptr;
					if (RootObj->TryGetArrayField(TEXT("log"), LogArr) && LogArr && LogArr->Num() > 0)
					{
						const TSharedPtr<FJsonObject> FirstEntry = (*LogArr)[0]->AsObject();
						if (FirstEntry.IsValid())
						{
							FirstEntry->TryGetStringField(TEXT("text"), OpeningText);
						}
					}
					if (OpeningText.IsEmpty())
					{
						RootObj->TryGetStringField(TEXT("premise"), OpeningText);
					}
					if (!OpeningText.IsEmpty())
					{
						Self->LastNarration = CleanDisplayMarkdown(OpeningText);
						Self->OnDMNarrationReceived.Broadcast(Self->LastNarration);
						if (Self->bVoiceNarrationEnabled)
						{
							Self->RequestNarrationAudio(OpeningText);
						}
					}
				}

				const TArray<TSharedPtr<FJsonValue>>* ChoicesArr = nullptr;
				if (RootObj->TryGetArrayField(TEXT("choices"), ChoicesArr) && ChoicesArr)
				{
					Self->CurrentChoices.Empty();
					for (const auto& Val : *ChoicesArr)
					{
						FString ChoiceStr;
						if (Val->TryGetString(ChoiceStr) && !ChoiceStr.IsEmpty())
						{
							Self->CurrentChoices.Add(ChoiceStr);
						}
					}
					Self->OnChoicesUpdated.Broadcast(Self->CurrentChoices);
				}
			}
		});

	Request->ProcessRequest();
}

bool UIWGameBridgeSubsystem::LoadSampleCryptOffline()
{
	FString SamplePath = FPaths::Combine(FPaths::ProjectContentDir(), TEXT("Data"), TEXT("sunken_crypt_blueprint.json"));
	if (!FPaths::FileExists(SamplePath))
	{
		SamplePath = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("SampleScenes"), TEXT("sunken_crypt_blueprint.json"));
	}
	const bool bLoaded = LoadSceneBlueprintFromFile(SamplePath);
	if (bLoaded)
	{
		if (LastNarration.IsEmpty())
		{
			LastNarration = !CurrentScene.Description.IsEmpty()
				? CleanDisplayMarkdown(CurrentScene.Description)
				: TEXT("You descend into the Sunken Crypt of Ash. Cold torchlight dances over carved sarcophagi as shadows stir ahead.");
		}
		if (CurrentChoices.Num() == 0)
		{
			CurrentChoices = {
				TEXT("Scout the central altar carefully"),
				TEXT("Raise shields and advance toward the Ash Ghoul"),
				TEXT("Scan the runes for arcane traps")
			};
		}
		OnChoicesUpdated.Broadcast(CurrentChoices);
		OnDMNarrationReceived.Broadcast(LastNarration);
		OnStatusMessage.Broadcast(TEXT("Loaded Sunken Crypt of Ash — click ground to move, or enemies to engage."));
		if (bVoiceNarrationEnabled)
		{
			RequestNarrationAudio(LastNarration);
		}
	}
	else
	{
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Could not open sample file: %s"), *SamplePath));
	}
	return bLoaded;
}

bool UIWGameBridgeSubsystem::LoadSceneBlueprintFromFile(const FString& FilePath)
{
	FString JsonStr;
	if (!FFileHelper::LoadFileToString(JsonStr, *FilePath))
	{
		UE_LOG(LogInfinityWorld, Warning, TEXT("Failed to read SceneBlueprint JSON file: %s"), *FilePath);
		return false;
	}
	return ParseGameStateJson(JsonStr);
}

bool UIWGameBridgeSubsystem::ParseGameStateJson(const FString& JsonString)
{
	TSharedPtr<FJsonObject> RootObj;
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonString);
	if (!FJsonSerializer::Deserialize(Reader, RootObj) || !RootObj.IsValid())
	{
		UE_LOG(LogInfinityWorld, Warning, TEXT("ParseGameStateJson: invalid JSON payload"));
		return false;
	}

	const FString PrevSceneId = CurrentScene.Id;
	const bool bPrevIsCamp = CurrentScene.bIsCamp;

	const TSharedPtr<FJsonObject>* StatePtr = nullptr;
	if (RootObj->TryGetObjectField(TEXT("state"), StatePtr) && StatePtr && StatePtr->IsValid())
	{
		FString StateJson;
		TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&StateJson);
		FJsonSerializer::Serialize((*StatePtr).ToSharedRef(), Writer);
		LastRawGameStateJson = StateJson;
	}
	else if (RootObj->HasField(TEXT("scene")) && RootObj->HasField(TEXT("entities")))
	{
		LastRawGameStateJson = JsonString;
	}

	const TSharedPtr<FJsonObject>* ActiveStateObj = (StatePtr && StatePtr->IsValid()) ? StatePtr : &RootObj;

	double GoldVal = 0.0;
	if ((*ActiveStateObj)->TryGetNumberField(TEXT("gold"), GoldVal))
	{
		PartyGold = static_cast<int32>(GoldVal);
	}
	double InspVal = 1.0;
	if ((*ActiveStateObj)->TryGetNumberField(TEXT("inspiration"), InspVal))
	{
		PartyInspiration = static_cast<int32>(InspVal);
	}

	const TArray<TSharedPtr<FJsonValue>>* InvArr = nullptr;
	if ((*ActiveStateObj)->TryGetArrayField(TEXT("inventory"), InvArr) && InvArr)
	{
		PartyInventory.Empty();
		for (const auto& Val : *InvArr)
		{
			const TSharedPtr<FJsonObject> ItemObj = Val->AsObject();
			if (!ItemObj.IsValid()) continue;
			FIWItem Item;
			ParseItemObject(ItemObj, Item);
			if (!Item.Name.IsEmpty())
			{
				PartyInventory.Add(Item);
			}
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* QuestsArr = nullptr;
	if ((*ActiveStateObj)->TryGetArrayField(TEXT("quests"), QuestsArr) && QuestsArr)
	{
		ActiveQuests.Empty();
		for (const auto& Val : *QuestsArr)
		{
			const TSharedPtr<FJsonObject> QObj = Val->AsObject();
			if (!QObj.IsValid()) continue;
			FIWQuest Q;
			QObj->TryGetStringField(TEXT("title"), Q.Title);
			QObj->TryGetStringField(TEXT("status"), Q.Status);
			QObj->TryGetStringField(TEXT("note"), Q.Note);
			QObj->TryGetStringField(TEXT("description"), Q.Description);
			QObj->TryGetStringField(TEXT("category"), Q.Category);
			QObj->TryGetStringField(TEXT("location"), Q.Location);
			QObj->TryGetStringField(TEXT("result"), Q.Result);
			const TArray<TSharedPtr<FJsonValue>>* ObjArr = nullptr;
			if (QObj->TryGetArrayField(TEXT("objectives"), ObjArr) && ObjArr)
			{
				for (const auto& Ov : *ObjArr)
				{
					const TSharedPtr<FJsonObject> OObj = Ov->AsObject();
					if (!OObj.IsValid()) continue;
					FString ObjText;
					bool bComp = false;
					OObj->TryGetStringField(TEXT("text"), ObjText);
					OObj->TryGetBoolField(TEXT("completed"), bComp);
					if (!ObjText.IsEmpty())
					{
						Q.Objectives.Add(FString::Printf(TEXT("%s %s"), bComp ? TEXT("[x]") : TEXT("[ ]"), *ObjText));
					}
				}
			}
			const TArray<TSharedPtr<FJsonValue>>* HistArr = nullptr;
			if (QObj->TryGetArrayField(TEXT("history"), HistArr) && HistArr)
			{
				for (const auto& Hv : *HistArr)
				{
					const TSharedPtr<FJsonObject> HObj = Hv->AsObject();
					if (!HObj.IsValid()) continue;
					FString HTxt;
					HObj->TryGetStringField(TEXT("text"), HTxt);
					if (!HTxt.IsEmpty()) Q.History.Add(HTxt);
				}
			}
			if (!Q.Title.IsEmpty())
			{
				ActiveQuests.Add(Q);
			}
		}
	}

	LeaderId.Empty();
	(*ActiveStateObj)->TryGetStringField(TEXT("leaderId"), LeaderId);

	ActivePartyIds.Empty();
	const TArray<TSharedPtr<FJsonValue>>* PartyIdsArr = nullptr;
	if ((*ActiveStateObj)->TryGetArrayField(TEXT("partyIds"), PartyIdsArr) && PartyIdsArr)
	{
		for (const auto& V : *PartyIdsArr)
		{
			FString IdStr;
			if (V->TryGetString(IdStr) && !IdStr.IsEmpty()) ActivePartyIds.Add(IdStr);
		}
	}

	CampPartyIds.Empty();
	const TArray<TSharedPtr<FJsonValue>>* CampIdsArr = nullptr;
	if ((*ActiveStateObj)->TryGetArrayField(TEXT("campPartyIds"), CampIdsArr) && CampIdsArr)
	{
		for (const auto& V : *CampIdsArr)
		{
			FString IdStr;
			if (V->TryGetString(IdStr) && !IdStr.IsEmpty()) CampPartyIds.Add(IdStr);
		}
	}

	TMap<FString, FString> ParsedPartyGroups;
	const TSharedPtr<FJsonObject>* GroupsPtr = nullptr;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("partyGroups"), GroupsPtr) && GroupsPtr && GroupsPtr->IsValid())
	{
		for (const auto& Pair : (*GroupsPtr)->Values)
		{
			FString EntKey, GrpVal;
			EntKey = Pair.Key;
			if (Pair.Value->TryGetString(GrpVal))
			{
				ParsedPartyGroups.Add(EntKey, GrpVal);
			}
		}
	}

	struct FApprovalRecord
	{
		int32 Score = 0;
		FString Tier = TEXT("Neutral");
		FString Reason;
	};
	TMap<FString, FApprovalRecord> ParsedApprovals;
	const TSharedPtr<FJsonObject>* ApprovalPtr = nullptr;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("companionApproval"), ApprovalPtr) && ApprovalPtr && ApprovalPtr->IsValid())
	{
		for (const auto& Pair : (*ApprovalPtr)->Values)
		{
			const TSharedPtr<FJsonObject> AObj = Pair.Value->AsObject();
			if (!AObj.IsValid()) continue;
			FString EntKey;
			EntKey = Pair.Key;
			FApprovalRecord Rec;
			AObj->TryGetNumberField(TEXT("score"), Rec.Score);
			AObj->TryGetStringField(TEXT("tier"), Rec.Tier);
			AObj->TryGetStringField(TEXT("recentReason"), Rec.Reason);
			ParsedApprovals.Add(EntKey, Rec);
		}
	}

	CampaignArc = FIWCampaignArc();
	const TSharedPtr<FJsonObject>* ArcPtr = nullptr;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("campaignArc"), ArcPtr) && ArcPtr && ArcPtr->IsValid())
	{
		(*ArcPtr)->TryGetNumberField(TEXT("act"), CampaignArc.Act);
		(*ArcPtr)->TryGetStringField(TEXT("title"), CampaignArc.Title);
		(*ArcPtr)->TryGetStringField(TEXT("overarchingThreat"), CampaignArc.OverarchingThreat);
		const TArray<TSharedPtr<FJsonValue>>* BeatsArr = nullptr;
		if ((*ArcPtr)->TryGetArrayField(TEXT("beats"), BeatsArr) && BeatsArr)
		{
			for (const auto& Bv : *BeatsArr)
			{
				const TSharedPtr<FJsonObject> BObj = Bv->AsObject();
				if (!BObj.IsValid()) continue;
				FString Status;
				BObj->TryGetStringField(TEXT("status"), Status);
				// Spoiler-safe: never display upcoming hidden DM beats
				if (!Status.Equals(TEXT("resolved"), ESearchCase::IgnoreCase)) continue;
				FIWCampaignBeat Beat;
				BObj->TryGetStringField(TEXT("id"), Beat.Id);
				BObj->TryGetStringField(TEXT("title"), Beat.Title);
				Beat.Status = Status;
				BObj->TryGetStringField(TEXT("resolvedNote"), Beat.ResolvedNote);
				CampaignArc.Beats.Add(Beat);
			}
		}
		const TArray<TSharedPtr<FJsonValue>>* WcArr = nullptr;
		if ((*ArcPtr)->TryGetArrayField(TEXT("worldConsequences"), WcArr) && WcArr)
		{
			for (const auto& Wv : *WcArr)
			{
				const TSharedPtr<FJsonObject> WObj = Wv->AsObject();
				if (!WObj.IsValid()) continue;
				FIWWorldConsequence Wc;
				WObj->TryGetStringField(TEXT("id"), Wc.Id);
				WObj->TryGetStringField(TEXT("summary"), Wc.Summary);
				WObj->TryGetStringField(TEXT("sceneName"), Wc.SceneName);
				if (!Wc.Summary.IsEmpty()) CampaignArc.WorldConsequences.Add(Wc);
			}
		}
	}

	Factions.Empty();
	const TSharedPtr<FJsonObject>* FactionsPtr = nullptr;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("factions"), FactionsPtr) && FactionsPtr && FactionsPtr->IsValid())
	{
		for (const auto& Pair : (*FactionsPtr)->Values)
		{
			const TSharedPtr<FJsonObject> FObj = Pair.Value->AsObject();
			if (!FObj.IsValid()) continue;
			FIWFactionStanding Fac;
			Fac.Id = Pair.Key;
			FObj->TryGetStringField(TEXT("id"), Fac.Id);
			FObj->TryGetStringField(TEXT("name"), Fac.Name);
			FObj->TryGetNumberField(TEXT("reputation"), Fac.Reputation);
			FObj->TryGetStringField(TEXT("tier"), Fac.Tier);
			const TArray<TSharedPtr<FJsonValue>>* NotesArr = nullptr;
			if (FObj->TryGetArrayField(TEXT("notes"), NotesArr) && NotesArr && NotesArr->Num() > 0)
			{
				(*NotesArr)[NotesArr->Num() - 1]->TryGetString(Fac.LatestNote);
			}
			if (!Fac.Name.IsEmpty()) Factions.Add(Fac);
		}
	}

	RecurringNpcs.Empty();
	const TSharedPtr<FJsonObject>* NpcsPtr = nullptr;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("recurringNpcs"), NpcsPtr) && NpcsPtr && NpcsPtr->IsValid())
	{
		for (const auto& Pair : (*NpcsPtr)->Values)
		{
			const TSharedPtr<FJsonObject> NObj = Pair.Value->AsObject();
			if (!NObj.IsValid()) continue;
			FIWRecurringNpc Rec;
			Rec.Id = Pair.Key;
			NObj->TryGetStringField(TEXT("id"), Rec.Id);
			NObj->TryGetStringField(TEXT("name"), Rec.Name);
			NObj->TryGetStringField(TEXT("role"), Rec.Role);
			NObj->TryGetStringField(TEXT("lastSeenScene"), Rec.LastSeenScene);
			NObj->TryGetStringField(TEXT("attitude"), Rec.Attitude);
			NObj->TryGetStringField(TEXT("summary"), Rec.Summary);
			NObj->TryGetBoolField(TEXT("alive"), Rec.bAlive);
			if (!Rec.Name.IsEmpty()) RecurringNpcs.Add(Rec);
		}
	}

	const TSharedPtr<FJsonObject>* CombatPtr = nullptr;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("combat"), CombatPtr) && CombatPtr && CombatPtr->IsValid())
	{
		CurrentCombat = FIWCombatState();
		(*CombatPtr)->TryGetBoolField(TEXT("active"), CurrentCombat.bActive);
		(*CombatPtr)->TryGetNumberField(TEXT("round"), CurrentCombat.Round);
		(*CombatPtr)->TryGetNumberField(TEXT("turnIndex"), CurrentCombat.TurnIndex);
		(*CombatPtr)->TryGetBoolField(TEXT("actionAvailable"), CurrentCombat.bActionAvailable);
		(*CombatPtr)->TryGetBoolField(TEXT("bonusAvailable"), CurrentCombat.bBonusAvailable);
		(*CombatPtr)->TryGetBoolField(TEXT("reactionAvailable"), CurrentCombat.bReactionAvailable);
		(*CombatPtr)->TryGetNumberField(TEXT("movementLeft"), CurrentCombat.MovementLeft);
		const TArray<TSharedPtr<FJsonValue>>* OrderArr = nullptr;
		if ((*CombatPtr)->TryGetArrayField(TEXT("order"), OrderArr) && OrderArr)
		{
			for (const auto& Ov : *OrderArr)
			{
				FString Cid;
				if (Ov->TryGetString(Cid) && !Cid.IsEmpty())
				{
					CurrentCombat.Order.Add(Cid);
				}
			}
		}
		const TSharedPtr<FJsonObject>* ResMapPtr = nullptr;
		if ((*CombatPtr)->TryGetObjectField(TEXT("combatantResources"), ResMapPtr) && ResMapPtr && ResMapPtr->IsValid())
		{
			FString TargetHeroKey = SelectedHeroId;
			if (CurrentCombat.Order.IsValidIndex(CurrentCombat.TurnIndex))
			{
				const FString ActiveTurnId = CurrentCombat.Order[CurrentCombat.TurnIndex];
				if ((*ResMapPtr)->HasField(SelectedHeroId))
				{
					TargetHeroKey = SelectedHeroId;
				}
				else
				{
					TargetHeroKey = ActiveTurnId;
				}
			}
			const TSharedPtr<FJsonObject>* HeroResPtr = nullptr;
			if (!TargetHeroKey.IsEmpty() && (*ResMapPtr)->TryGetObjectField(TargetHeroKey, HeroResPtr) && HeroResPtr && HeroResPtr->IsValid())
			{
				bool bExtraAct = false;
				(*HeroResPtr)->TryGetBoolField(TEXT("extraActionAvailable"), bExtraAct);
				(*HeroResPtr)->TryGetBoolField(TEXT("actionAvailable"), CurrentCombat.bActionAvailable);
				if (bExtraAct) CurrentCombat.bActionAvailable = true;
				(*HeroResPtr)->TryGetBoolField(TEXT("bonusAvailable"), CurrentCombat.bBonusAvailable);
				(*HeroResPtr)->TryGetBoolField(TEXT("reactionAvailable"), CurrentCombat.bReactionAvailable);
				(*HeroResPtr)->TryGetNumberField(TEXT("movementLeft"), CurrentCombat.MovementLeft);
			}
		}
	}

	// Scan log entries from newest to oldest for latest dice roll
	const TArray<TSharedPtr<FJsonValue>>* LogArr = nullptr;
	if ((*ActiveStateObj)->TryGetArrayField(TEXT("log"), LogArr) && LogArr)
	{
		for (int32 i = LogArr->Num() - 1; i >= 0; --i)
		{
			const TSharedPtr<FJsonObject> EntryObj = (*LogArr)[i]->AsObject();
			if (!EntryObj.IsValid()) continue;
			const TSharedPtr<FJsonObject>* RollPtr = nullptr;
			if (EntryObj->TryGetObjectField(TEXT("roll"), RollPtr) && RollPtr && RollPtr->IsValid())
			{
				FString LogId;
				EntryObj->TryGetStringField(TEXT("id"), LogId);
				if (LogId.IsEmpty())
				{
					LogId = FString::Printf(TEXT("idx_%d"), i);
				}
				if (LogId != LastSeenRollLogId)
				{
					LastSeenRollLogId = LogId;
					FIWRollRecord Roll;
					(*RollPtr)->TryGetStringField(TEXT("kind"), Roll.Kind);
					(*RollPtr)->TryGetStringField(TEXT("label"), Roll.Label);
					(*RollPtr)->TryGetStringField(TEXT("actorName"), Roll.ActorName);
					(*RollPtr)->TryGetNumberField(TEXT("sides"), Roll.Sides);
					(*RollPtr)->TryGetNumberField(TEXT("modifier"), Roll.Modifier);
					(*RollPtr)->TryGetNumberField(TEXT("total"), Roll.Total);
					double DcVal = 0.0;
					if ((*RollPtr)->TryGetNumberField(TEXT("dc"), DcVal))
					{
						Roll.DC = static_cast<int32>(DcVal);
						Roll.bHasDC = (Roll.DC > 0);
					}
					(*RollPtr)->TryGetBoolField(TEXT("success"), Roll.bSuccess);
					(*RollPtr)->TryGetBoolField(TEXT("critical"), Roll.bCritical);
					const TArray<TSharedPtr<FJsonValue>>* DiceArr = nullptr;
					if ((*RollPtr)->TryGetArrayField(TEXT("dice"), DiceArr) && DiceArr && DiceArr->Num() > 0)
					{
						Roll.DieResult = static_cast<int32>((*DiceArr)[0]->AsNumber());
					}
					LastDiceRoll = Roll;
					OnDiceRollReceived.Broadcast(LastDiceRoll);
					if (Roll.bHasDC)
					{
						PlaySfx(Roll.bSuccess ? TEXT("SFX_DiceSuccess") : TEXT("SFX_DiceFail"), 0.68f);
					}
					else
					{
						PlaySfx(TEXT("SFX_DiceRoll"), 0.72f);
					}
				}
				break;
			}
		}
	}

	// Parse scene & entities BEFORE broadcasting OnSceneBlueprintLoaded so scene builders never see stale room/camp roster entities
	const TSharedPtr<FJsonObject>* ScenePtr = nullptr;
	bool bSceneParsedFromState = false;
	bool bSceneParsedFromRoot = false;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("scene"), ScenePtr) && ScenePtr && ScenePtr->IsValid())
	{
		ParseSceneObject(*ScenePtr, CurrentScene);
		bSceneParsedFromState = true;
	}
	else if (RootObj->HasField(TEXT("obstacles")) && RootObj->HasField(TEXT("width")))
	{
		ParseSceneObject(RootObj, CurrentScene);
		bSceneParsedFromRoot = true;
	}

	const TSharedPtr<FJsonObject>* EntitiesPtr = nullptr;
	bool bHasParsedEntities = false;
	if ((*ActiveStateObj)->TryGetObjectField(TEXT("entities"), EntitiesPtr) && EntitiesPtr && EntitiesPtr->IsValid())
	{
		TArray<FIWEntity> AllParsedEntities;
		ParseEntitiesObject(*EntitiesPtr, AllParsedEntities);

		CurrentEntities.Empty();
		CampCompanions.Empty();
		for (FIWEntity& Ent : AllParsedEntities)
		{
			Ent.bIsLeader = (!LeaderId.IsEmpty() && Ent.Id == LeaderId) || Ent.bIsPlayer;
			Ent.bInCampRoster = CampPartyIds.Contains(Ent.Id);
			if (const FString* Grp = ParsedPartyGroups.Find(Ent.Id))
			{
				Ent.PartyGroup = *Grp;
			}
			if (const FApprovalRecord* App = ParsedApprovals.Find(Ent.Id))
			{
				Ent.ApprovalScore = App->Score;
				Ent.ApprovalTier = App->Tier;
				Ent.ApprovalReason = App->Reason;
			}
			Ent.XpToNextLevel = GetXpThresholdForLevel(Ent.Level);
			Ent.bCanLevelUp = (Ent.Faction == TEXT("party") && !Ent.Archetype.IsEmpty() && Ent.Xp >= Ent.XpToNextLevel);

			if (Ent.bInCampRoster)
			{
				CampCompanions.Add(Ent);
			}
			// Render camp-roster companions only when visiting Camp Sanctuary (never on adventure maps)
			if (!Ent.bInCampRoster || CurrentScene.bIsCamp)
			{
				CurrentEntities.Add(Ent);
			}
		}
		EnsureSelectedHeroValid();
		bHasParsedEntities = true;
	}

	if (bSceneParsedFromState)
	{
		if (PrevSceneId != CurrentScene.Id || bPrevIsCamp != CurrentScene.bIsCamp)
		{
			OnSceneBlueprintLoaded.Broadcast(CurrentScene);
		}
		UpdateMusicForCurrentScene(CurrentCombat.bActive);
	}
	else if (bSceneParsedFromRoot)
	{
		OnSceneBlueprintLoaded.Broadcast(CurrentScene);
		UpdateMusicForCurrentScene(CurrentCombat.bActive);
	}
	else
	{
		UpdateMusicForCurrentScene(CurrentCombat.bActive);
	}

	if (bHasParsedEntities)
	{
		OnEntitiesUpdated.Broadcast(CurrentEntities);
	}

	FString PremiseFallback;
	if ((*ActiveStateObj)->TryGetStringField(TEXT("premise"), PremiseFallback) && !PremiseFallback.IsEmpty())
	{
		LastNarration = CleanDisplayMarkdown(PremiseFallback);
	}

	return true;
}

void UIWGameBridgeSubsystem::EnsureSelectedHeroValid()
{
	if (!SelectedHeroId.IsEmpty())
	{
		if (const FIWEntity* Existing = FindEntityById(SelectedHeroId))
		{
			if (Existing->Hp > 0 && Existing->Faction == TEXT("party"))
			{
				return;
			}
		}
	}

	for (const FIWEntity& Ent : CurrentEntities)
	{
		if (Ent.Faction == TEXT("party") && Ent.Hp > 0)
		{
			SelectedHeroId = Ent.Id;
			OnSelectedHeroChanged.Broadcast(SelectedHeroId);
			return;
		}
	}
}

void UIWGameBridgeSubsystem::SelectHero(const FString& EntityId)
{
	if (EntityId.IsEmpty()) return;
	if (const FIWEntity* Ent = FindEntityById(EntityId))
	{
		SelectedHeroId = Ent->Id;
		OnSelectedHeroChanged.Broadcast(SelectedHeroId);
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Selected %s (%s) — click ground to move or target to act."), *Ent->Name, *Ent->Archetype));
	}
}

const FIWEntity* UIWGameBridgeSubsystem::FindEntityById(const FString& EntityId) const
{
	for (const FIWEntity& Ent : CurrentEntities)
	{
		if (Ent.Id == EntityId) return &Ent;
	}
	return nullptr;
}

const FIWEntity* UIWGameBridgeSubsystem::FindAnyRosterEntityById(const FString& EntityId) const
{
	if (const FIWEntity* Active = FindEntityById(EntityId))
	{
		return Active;
	}
	for (const FIWEntity& CampEnt : CampCompanions)
	{
		if (CampEnt.Id == EntityId) return &CampEnt;
	}
	return nullptr;
}

int32 UIWGameBridgeSubsystem::GetXpThresholdForLevel(int32 Level)
{
	// Matches shared/rules.ts XP_THRESHOLDS = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000]
	static const int32 Thresholds[] = { 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000 };
	const int32 Clamped = FMath::Clamp(Level, 1, 9);
	return Thresholds[Clamped];
}

FString UIWGameBridgeSubsystem::GetSelectedHeroName() const
{
	if (const FIWEntity* Hero = FindEntityById(SelectedHeroId))
	{
		return Hero->Name;
	}
	return TEXT("The party");
}

bool UIWGameBridgeSubsystem::IsCellWalkable(int32 CellX, int32 CellZ) const
{
	if (CurrentScene.Id.IsEmpty()) return false;
	if (CellX < 0 || CellZ < 0 || CellX >= CurrentScene.Width || CellZ >= CurrentScene.Depth)
	{
		return false;
	}
	for (const FIWObstacle& Obs : CurrentScene.Obstacles)
	{
		const int32 MaxX = Obs.X + FMath::Max(1, Obs.W) - 1;
		const int32 MaxZ = Obs.Z + FMath::Max(1, Obs.D) - 1;
		if (CellX >= Obs.X && CellX <= MaxX && CellZ >= Obs.Z && CellZ <= MaxZ)
		{
			return false;
		}
	}
	for (const FIWEntity& Ent : CurrentEntities)
	{
		if (Ent.Hp > 0 && Ent.X == CellX && Ent.Z == CellZ)
		{
			return false;
		}
	}
	return true;
}

void UIWGameBridgeSubsystem::PatchEntityCoordinatesInRawJson(const FString& EntityId, int32 CellX, int32 CellZ)
{
	if (LastRawGameStateJson.IsEmpty()) return;
	TSharedPtr<FJsonObject> StateObj;
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(LastRawGameStateJson);
	if (!FJsonSerializer::Deserialize(Reader, StateObj) || !StateObj.IsValid()) return;

	const TSharedPtr<FJsonObject>* EntitiesPtr = nullptr;
	if (StateObj->TryGetObjectField(TEXT("entities"), EntitiesPtr) && EntitiesPtr && EntitiesPtr->IsValid())
	{
		const TSharedPtr<FJsonObject>* TargetPtr = nullptr;
		if ((*EntitiesPtr)->TryGetObjectField(EntityId, TargetPtr) && TargetPtr && TargetPtr->IsValid())
		{
			(*TargetPtr)->SetNumberField(TEXT("x"), CellX);
			(*TargetPtr)->SetNumberField(TEXT("z"), CellZ);
			FString UpdatedJson;
			TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&UpdatedJson);
			FJsonSerializer::Serialize(StateObj.ToSharedRef(), Writer);
			LastRawGameStateJson = UpdatedJson;
		}
	}
}

bool UIWGameBridgeSubsystem::MoveSelectedHeroToCell(int32 CellX, int32 CellZ)
{
	EnsureSelectedHeroValid();
	if (!ArmedAbilityId.IsEmpty())
	{
		const FString AbilityToFire = ArmedAbilityId;
		ClearArmedAbility();
		TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
		Extra->SetStringField(TEXT("abilityId"), AbilityToFire);
		Extra->SetNumberField(TEXT("targetX"), CellX);
		Extra->SetNumberField(TEXT("targetZ"), CellZ);
		SendUeAction(TEXT("ability"), Extra, false);
		return true;
	}

	if (SelectedHeroId.IsEmpty() || !IsCellWalkable(CellX, CellZ))
	{
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Tile (%d, %d) is blocked or out of bounds."), CellX, CellZ));
		return false;
	}

	// Start walking immediately along the last hovered A* path so movement begins on click frame 0
	if (LastTacticalPath.Num() > 1 && LastTacticalPath.Last().X == CellX && LastTacticalPath.Last().Z == CellZ)
	{
		OnEntityPathMoved.Broadcast(SelectedHeroId, LastTacticalPath);
	}

	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetNumberField(TEXT("targetX"), CellX);
	Extra->SetNumberField(TEXT("targetZ"), CellZ);
	SendUeAction(TEXT("move"), Extra, false);
	return true;
}

void UIWGameBridgeSubsystem::AttackEntity(const FIWEntity& Target)
{
	EnsureSelectedHeroValid();
	const FString AbilityToUse = ArmedAbilityId.IsEmpty() ? TEXT("basic_attack") : ArmedAbilityId;
	ArmedAbilityId.Empty();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("abilityId"), AbilityToUse);
	Extra->SetStringField(TEXT("targetId"), Target.Id);
	Extra->SetNumberField(TEXT("targetX"), Target.X);
	Extra->SetNumberField(TEXT("targetZ"), Target.Z);
	UpdateMusicForCurrentScene(true);
	SendUeAction(TEXT("ability"), Extra, false);
}

void UIWGameBridgeSubsystem::TalkToEntity(const FIWEntity& Target)
{
	EnsureSelectedHeroValid();
	OnEntityActionTriggered.Broadcast(SelectedHeroId, TEXT("interact"), Target.X, Target.Z);
	const FString HeroName = GetSelectedHeroName();
	SendPlayerAction(FString::Printf(TEXT("%s approaches and speaks with %s."), *HeroName, *Target.Name));
}

void UIWGameBridgeSubsystem::InteractWithObject(const FIWInteractable& Target)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("interactableId"), Target.Id);
	const FString HeroName = GetSelectedHeroName();
	const FString Label = Target.Name.IsEmpty() ? Target.Type : Target.Name;
	const FString FallbackPrompt = FString::Printf(TEXT("%s inspects and interacts with the %s at (%d, %d)."), *HeroName, *Label, Target.X, Target.Z);
	SendUeAction(TEXT("interact"), Extra, false, FallbackPrompt);
}

void UIWGameBridgeSubsystem::TravelThroughExit(const FIWExit& Exit)
{
	EnsureSelectedHeroValid();
	if (CurrentScene.bIsCamp || Exit.LeadsTo.Equals(TEXT("previous_location"), ESearchCase::IgnoreCase))
	{
		PlaySfx(TEXT("SFX_SpellCast"), 0.62f);
		LeaveCampSanctuary();
		return;
	}

	const FString HeroName = GetSelectedHeroName();
	const FString Label = Exit.Label.IsEmpty() ? TEXT("Passage") : Exit.Label;
	const FString Dest = Exit.LeadsTo.IsEmpty() ? TEXT("the next chamber") : Exit.LeadsTo;
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("exitId"), Exit.Id);
	Extra->SetStringField(TEXT("label"), Label);
	Extra->SetStringField(TEXT("leadsTo"), Exit.LeadsTo);
	Extra->SetNumberField(TEXT("targetX"), Exit.X);
	Extra->SetNumberField(TEXT("targetZ"), Exit.Z);
	const FString FallbackPrompt = FString::Printf(TEXT("%s leads the party through the exit '%s' toward %s, transitioning to the new location."), *HeroName, *Label, *Dest);
	SendUeAction(TEXT("travel_exit"), Extra, true, FallbackPrompt);
}

void UIWGameBridgeSubsystem::UseClassAbility(const FString& AbilityName)
{
	EnsureSelectedHeroValid();
	const FIWEntity* Hero = FindEntityById(SelectedHeroId);
	const FString Lower = AbilityName.ToLower();
	const bool bRequiresTileOrAoE = Lower == TEXT("jump") || Lower == TEXT("fey_step") ||
		Lower == TEXT("shadow_step") || Lower == TEXT("shadow_teleport") ||
		Lower == TEXT("fireball") || Lower == TEXT("frost_nova") || Lower == TEXT("meteor_strike") ||
		Lower == TEXT("volley_of_arrows") || Lower == TEXT("shatter") || Lower == TEXT("fan_of_knives");
	if (bRequiresTileOrAoE)
	{
		ArmAbility(AbilityName);
		return;
	}

	const bool bIsHealOrBuff = Lower.Contains(TEXT("heal")) || Lower.Contains(TEXT("mend")) || Lower.Contains(TEXT("cure")) ||
		Lower.Contains(TEXT("bless")) || Lower.Contains(TEXT("second_wind")) || Lower.Contains(TEXT("lay_on")) ||
		Lower.Contains(TEXT("song")) || Lower.Contains(TEXT("ward")) || Lower.Contains(TEXT("dash")) ||
		Lower.Contains(TEXT("inspiration")) || Lower.Contains(TEXT("hide")) || Lower.Contains(TEXT("bulwark"));

	const FIWEntity* BestEnemy = nullptr;
	int32 BestDist = MAX_int32;
	if (!bIsHealOrBuff)
	{
		for (const FIWEntity& Ent : CurrentEntities)
		{
			if ((Ent.Faction == TEXT("enemy") || Ent.bIsHostile) && Ent.Hp > 0)
			{
				const int32 Dist = Hero ? FMath::Max(FMath::Abs(Ent.X - Hero->X), FMath::Abs(Ent.Z - Hero->Z)) : 0;
				if (Dist < BestDist)
				{
					BestDist = Dist;
					BestEnemy = &Ent;
				}
			}
		}
	}

	if (!bIsHealOrBuff && !BestEnemy)
	{
		ArmedAbilityId = AbilityName;
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Armed [%s] — click an enemy or tile to target."), *AbilityName));
		return;
	}

	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("abilityId"), AbilityName);
	if (BestEnemy)
	{
		Extra->SetStringField(TEXT("targetId"), BestEnemy->Id);
		Extra->SetNumberField(TEXT("targetX"), BestEnemy->X);
		Extra->SetNumberField(TEXT("targetZ"), BestEnemy->Z);
		UpdateMusicForCurrentScene(true);
	}
	else if (Hero)
	{
		Extra->SetStringField(TEXT("targetId"), Hero->Id);
		Extra->SetNumberField(TEXT("targetX"), Hero->X);
		Extra->SetNumberField(TEXT("targetZ"), Hero->Z);
	}
	SendUeAction(TEXT("ability"), Extra, false);
}

void UIWGameBridgeSubsystem::AttackNearestEnemy()
{
	EnsureSelectedHeroValid();
	const FIWEntity* Hero = FindEntityById(SelectedHeroId);
	const FIWEntity* BestEnemy = nullptr;
	int32 BestDist = MAX_int32;
	for (const FIWEntity& Ent : CurrentEntities)
	{
		if ((Ent.Faction == TEXT("enemy") || Ent.bIsHostile) && Ent.Hp > 0)
		{
			const int32 Dist = Hero ? FMath::Max(FMath::Abs(Ent.X - Hero->X), FMath::Abs(Ent.Z - Hero->Z)) : 0;
			if (Dist < BestDist)
			{
				BestDist = Dist;
				BestEnemy = &Ent;
			}
		}
	}
	if (BestEnemy)
	{
		AttackEntity(*BestEnemy);
	}
	else
	{
		OnStatusMessage.Broadcast(TEXT("No hostile enemies in sight to attack."));
	}
}

void UIWGameBridgeSubsystem::CastSignatureSpell()
{
	EnsureSelectedHeroValid();
	const FIWEntity* Hero = FindEntityById(SelectedHeroId);
	if (Hero)
	{
		for (const FString& AbId : Hero->Abilities)
		{
			const FString L = AbId.ToLower();
			if (L.Contains(TEXT("bolt")) || L.Contains(TEXT("blast")) || L.Contains(TEXT("fire")) ||
				L.Contains(TEXT("smite")) || L.Contains(TEXT("mockery")) || L.Contains(TEXT("whispers")) ||
				L.Contains(TEXT("frost")) || L.Contains(TEXT("lightning")) || L.Contains(TEXT("hex")) ||
				L.Contains(TEXT("javelin")) || L.Contains(TEXT("bow")) || L.Contains(TEXT("second_wind")))
			{
				UseClassAbility(AbId);
				return;
			}
		}
		if (Hero->Abilities.Num() > 0)
		{
			UseClassAbility(Hero->Abilities[0]);
			return;
		}
	}
	PlaySfx(TEXT("SFX_SpellCast"), 0.76f);
	SendPlayerAction(FString::Printf(TEXT("%s channels their signature spell toward the danger ahead!"), *GetSelectedHeroName()));
}

void UIWGameBridgeSubsystem::InspectRoom()
{
	EnsureSelectedHeroValid();
	const FIWEntity* Hero = FindEntityById(SelectedHeroId);
	OnEntityActionTriggered.Broadcast(SelectedHeroId, TEXT("interact"), Hero ? Hero->X : 0, Hero ? Hero->Z : 0);
	SendPlayerAction(FString::Printf(TEXT("%s carefully inspects the room for hidden traps, secret doors, and ancient inscriptions."), *GetSelectedHeroName()));
}

void UIWGameBridgeSubsystem::ParleyNearest()
{
	for (const FIWEntity& Ent : CurrentEntities)
	{
		if (Ent.Faction == TEXT("npc") && Ent.Hp > 0)
		{
			TalkToEntity(Ent);
			return;
		}
	}
	for (const FIWEntity& Ent : CurrentEntities)
	{
		if (Ent.Faction == TEXT("enemy") && Ent.Hp > 0)
		{
			TalkToEntity(Ent);
			return;
		}
	}
	SendPlayerAction(FString::Printf(TEXT("%s calls out into the chamber, seeking parley."), *GetSelectedHeroName()));
}

void UIWGameBridgeSubsystem::InteractNearest()
{
	const FIWEntity* Hero = FindEntityById(SelectedHeroId);
	const FIWInteractable* BestObj = nullptr;
	int32 BestDist = MAX_int32;
	for (const FIWInteractable& Item : CurrentScene.Interactables)
	{
		if (Item.bHidden) continue;
		const int32 Dist = Hero ? FMath::Max(FMath::Abs(Item.X - Hero->X), FMath::Abs(Item.Z - Hero->Z)) : 0;
		if (Dist < BestDist)
		{
			BestDist = Dist;
			BestObj = &Item;
		}
	}
	if (BestObj)
	{
		InteractWithObject(*BestObj);
	}
	else
	{
		InspectRoom();
	}
}

void UIWGameBridgeSubsystem::ShortRestParty()
{
	EnsureSelectedHeroValid();
	SendUeAction(TEXT("short_rest"), nullptr, false);
}

void UIWGameBridgeSubsystem::LongRestParty()
{
	EnsureSelectedHeroValid();
	SendUeAction(TEXT("long_rest"), nullptr, true);
}

void UIWGameBridgeSubsystem::TravelToWaypoint(const FString& Theme, const FString& Name, const FString& Description)
{
	EnsureSelectedHeroValid();
	PlaySfx(TEXT("SFX_SpellCast"), 0.65f);
	SendPlayerAction(FString::Printf(
		TEXT("[Travel] The party journeys across the realm to %s (%s zone): %s"),
		*Name, *Theme, *Description));
}

void UIWGameBridgeSubsystem::ArchitectCustomRealm(const FString& PromptText)
{
	const FString Trimmed = PromptText.TrimStartAndEnd();
	if (Trimmed.IsEmpty()) return;
	EnsureSelectedHeroValid();
	PlaySfx(TEXT("SFX_SpellCast"), 0.72f);
	SendPlayerAction(FString::Printf(
		TEXT("[Travel / Architect New Realm] The party steps through an uncharted planar horizon toward: %s"),
		*Trimmed));
}

void UIWGameBridgeSubsystem::GoToCampSanctuary(bool bFleeCombat)
{
	EnsureSelectedHeroValid();
	if (bFleeCombat && CurrentCombat.bActive)
	{
		TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
		Extra->SetStringField(TEXT("destination"), TEXT("camp"));
		SendUeAction(TEXT("flee"), Extra, true);
	}
	else if (CurrentScene.bIsCamp)
	{
		LeaveCampSanctuary();
	}
	else
	{
		SendUeAction(TEXT("enter_camp"), nullptr, true);
	}
}

void UIWGameBridgeSubsystem::LeaveCampSanctuary()
{
	EnsureSelectedHeroValid();
	SendUeAction(TEXT("leave_camp"), nullptr, true);
}

void UIWGameBridgeSubsystem::RollSkillCheck(const FString& SkillName, const FString& ActionTemplate)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("skill"), SkillName);
	Extra->SetStringField(TEXT("actionTemplate"), ActionTemplate);
	SendUeAction(TEXT("skill_check"), Extra, true);
}

void UIWGameBridgeSubsystem::UseInventoryItem(const FString& ItemName)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("itemName"), ItemName);
	Extra->SetStringField(TEXT("targetId"), SelectedHeroId);
	SendUeAction(TEXT("use_item"), Extra, false);
}

void UIWGameBridgeSubsystem::TriggerLevelUp(const FString& HeroId)
{
	RequestLevelUpOptions(HeroId);
}

void UIWGameBridgeSubsystem::EquipInventoryItem(const FString& HeroId, const FString& ItemName, const FString& Slot)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("actorId"), HeroId.IsEmpty() ? SelectedHeroId : HeroId);
	Extra->SetStringField(TEXT("itemName"), ItemName);
	if (!Slot.IsEmpty()) Extra->SetStringField(TEXT("slot"), Slot);
	SendUeAction(TEXT("equip"), Extra, false);
}

void UIWGameBridgeSubsystem::UnequipHeroSlot(const FString& HeroId, const FString& Slot)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("actorId"), HeroId.IsEmpty() ? SelectedHeroId : HeroId);
	Extra->SetStringField(TEXT("slot"), Slot);
	SendUeAction(TEXT("unequip"), Extra, false);
}

void UIWGameBridgeSubsystem::RequestLevelUpOptions(const FString& HeroId)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("actorId"), HeroId.IsEmpty() ? SelectedHeroId : HeroId);
	SendUeAction(TEXT("get_level_up_options"), Extra, false);
}

void UIWGameBridgeSubsystem::ConfirmHeroLevelUp(const FString& HeroId, const FString& SubclassId, const TMap<FString, int32>& AttributeBoosts, const FString& FeatId, const FString& UnlockedAbilityId)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> ChoicesObj = MakeShared<FJsonObject>();
	if (!SubclassId.IsEmpty())
	{
		ChoicesObj->SetStringField(TEXT("chosenSubclassId"), SubclassId);
	}
	if (!FeatId.IsEmpty())
	{
		ChoicesObj->SetStringField(TEXT("chosenFeatId"), FeatId);
	}
	else if (AttributeBoosts.Num() > 0)
	{
		TSharedRef<FJsonObject> BoostObj = MakeShared<FJsonObject>();
		for (const auto& Pair : AttributeBoosts)
		{
			if (Pair.Value > 0)
			{
				BoostObj->SetNumberField(Pair.Key, Pair.Value);
			}
		}
		ChoicesObj->SetObjectField(TEXT("attributeBoosts"), BoostObj);
	}
	if (!UnlockedAbilityId.IsEmpty())
	{
		ChoicesObj->SetStringField(TEXT("unlockedAbilityId"), UnlockedAbilityId);
	}

	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("actorId"), HeroId.IsEmpty() ? SelectedHeroId : HeroId);
	Extra->SetObjectField(TEXT("choices"), ChoicesObj);
	SendUeAction(TEXT("level_up"), Extra, false);
}

void UIWGameBridgeSubsystem::SwapCampCompanion(const FString& BenchActiveId, const FString& ActivateCampId)
{
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("memberId"), BenchActiveId);
	Extra->SetStringField(TEXT("campId"), ActivateCampId);
	SendUeAction(TEXT("swap_camp_companion"), Extra, false);
}

void UIWGameBridgeSubsystem::SendHeroToCamp(const FString& MemberId)
{
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("memberId"), MemberId);
	SendUeAction(TEXT("send_to_camp"), Extra, false);
}

void UIWGameBridgeSubsystem::BringCampCompanionToParty(const FString& CampId)
{
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("campId"), CampId);
	SendUeAction(TEXT("bring_to_party"), Extra, false);
}

void UIWGameBridgeSubsystem::DismissCompanion(const FString& MemberId)
{
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("memberId"), MemberId);
	SendUeAction(TEXT("dismiss_companion"), Extra, false);
}

void UIWGameBridgeSubsystem::SetPartyMemberGroup(const FString& MemberId, const FString& Group)
{
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	if (!MemberId.IsEmpty()) Extra->SetStringField(TEXT("memberId"), MemberId);
	Extra->SetStringField(TEXT("group"), Group);
	SendUeAction(TEXT("set_party_group"), Extra, false);
}

void UIWGameBridgeSubsystem::EndCombatTurn()
{
	EnsureSelectedHeroValid();
	SendUeAction(TEXT("end_turn"), nullptr, false);
}

void UIWGameBridgeSubsystem::ToggleTurnBasedMode()
{
	EnsureSelectedHeroValid();
	SendUeAction(TEXT("toggle_turn_based"), nullptr, false);
}

void UIWGameBridgeSubsystem::ArmAbility(const FString& AbilityId)
{
	if (ArmedAbilityId == AbilityId)
	{
		ClearArmedAbility();
		return;
	}
	ArmedAbilityId = AbilityId;
	FString Pretty = AbilityId;
	Pretty.ReplaceInline(TEXT("_"), TEXT(" "));
	OnStatusMessage.Broadcast(FString::Printf(TEXT("ARMED [%s] — Click a target or tile (Right-Click / Esc to cancel)."), *Pretty));
	if (const FIWEntity* Hero = FindEntityById(SelectedHeroId))
	{
		RequestTacticalQuery(Hero->X, Hero->Z);
	}
}

void UIWGameBridgeSubsystem::ClearArmedAbility()
{
	if (ArmedAbilityId.IsEmpty()) return;
	ArmedAbilityId.Empty();
	OnStatusMessage.Broadcast(TEXT("Targeting cancelled."));
	if (const FIWEntity* Hero = FindEntityById(SelectedHeroId))
	{
		RequestTacticalQuery(Hero->X, Hero->Z);
	}
}

void UIWGameBridgeSubsystem::RequestTacticalQuery(int32 CellX, int32 CellZ)
{
	if (CurrentScene.Id.IsEmpty() || LastRawGameStateJson.IsEmpty()) return;
	if (bTacticalQueryInFlight)
	{
		PendingQueryX = CellX;
		PendingQueryZ = CellZ;
		return;
	}

	TSharedPtr<FJsonObject> StateObj;
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(LastRawGameStateJson);
	if (!FJsonSerializer::Deserialize(Reader, StateObj) || !StateObj.IsValid()) return;

	TSharedRef<FJsonObject> PayloadObj = MakeShared<FJsonObject>();
	PayloadObj->SetObjectField(TEXT("state"), StateObj.ToSharedRef());
	if (!SelectedHeroId.IsEmpty()) PayloadObj->SetStringField(TEXT("actorId"), SelectedHeroId);
	PayloadObj->SetNumberField(TEXT("cellX"), CellX);
	PayloadObj->SetNumberField(TEXT("cellZ"), CellZ);
	if (!ArmedAbilityId.IsEmpty()) PayloadObj->SetStringField(TEXT("abilityId"), ArmedAbilityId);

	FString PayloadJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&PayloadJson);
	FJsonSerializer::Serialize(PayloadObj, Writer);

	bTacticalQueryInFlight = true;
	PendingQueryX = -1;
	PendingQueryZ = -1;

	TWeakObjectPtr<UIWGameBridgeSubsystem> WeakThis(this);
	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(ServerBaseUrl + TEXT("/api/ue/tactical-query"));
	Request->SetVerb(TEXT("POST"));
	Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
	Request->SetHeader(TEXT("Accept"), TEXT("application/json"));
	Request->SetContentAsString(PayloadJson);

	Request->OnProcessRequestComplete().BindLambda(
		[WeakThis, CellX, CellZ](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bWasSuccessful)
		{
			if (!WeakThis.IsValid()) return;
			UIWGameBridgeSubsystem* Self = WeakThis.Get();
			Self->bTacticalQueryInFlight = false;

			if (bWasSuccessful && Resp.IsValid() && EHttpResponseCodes::IsOk(Resp->GetResponseCode()))
			{
				TSharedPtr<FJsonObject> RootObj;
				TSharedRef<TJsonReader<>> Rdr = TJsonReaderFactory<>::Create(Resp->GetContentAsString());
				if (FJsonSerializer::Deserialize(Rdr, RootObj) && RootObj.IsValid())
				{
					auto ParsePointArray = [&](const TCHAR* Key, TArray<FIWGridPoint>& OutArr)
					{
						const TArray<TSharedPtr<FJsonValue>>* Arr = nullptr;
						if (RootObj->TryGetArrayField(Key, Arr) && Arr)
						{
							for (const auto& V : *Arr)
							{
								const TSharedPtr<FJsonObject> PObj = V->AsObject();
								if (!PObj.IsValid()) continue;
								FIWGridPoint Pt;
								PObj->TryGetNumberField(TEXT("x"), Pt.X);
								PObj->TryGetNumberField(TEXT("z"), Pt.Z);
								OutArr.Add(Pt);
							}
						}
					};

					TArray<FIWGridPoint> Reachable, Path, Range, AoE;
					ParsePointArray(TEXT("reachableCells"), Reachable);
					ParsePointArray(TEXT("path"), Path);
					ParsePointArray(TEXT("rangeCells"), Range);
					ParsePointArray(TEXT("aoeCells"), AoE);
					Self->LastTacticalPath = (Path.Num() > 1) ? Path : TArray<FIWGridPoint>();

					FIWTacticalHoverPreview Preview;
					Preview.CellX = CellX;
					Preview.CellZ = CellZ;
					double DistVal = 0.0;
					if (RootObj->TryGetNumberField(TEXT("distFt"), DistVal))
					{
						Preview.DistFt = static_cast<int32>(DistVal);
					}
					RootObj->TryGetStringField(TEXT("surfaceWarning"), Preview.SurfaceWarning);

					const TSharedPtr<FJsonObject>* HoverPtr = nullptr;
					if (RootObj->TryGetObjectField(TEXT("hoverPreview"), HoverPtr) && HoverPtr && HoverPtr->IsValid())
					{
						Preview.bValid = true;
						(*HoverPtr)->TryGetStringField(TEXT("targetEntityId"), Preview.TargetEntityId);
						(*HoverPtr)->TryGetStringField(TEXT("targetName"), Preview.TargetName);
						(*HoverPtr)->TryGetStringField(TEXT("abilityName"), Preview.AbilityName);
						(*HoverPtr)->TryGetNumberField(TEXT("hitChancePct"), Preview.HitChancePct);
						(*HoverPtr)->TryGetStringField(TEXT("estimatedDamage"), Preview.EstimatedDamage);
						(*HoverPtr)->TryGetStringField(TEXT("mode"), Preview.Mode);
						(*HoverPtr)->TryGetBoolField(TEXT("inRange"), Preview.bInRange);
						(*HoverPtr)->TryGetBoolField(TEXT("blocked"), Preview.bBlocked);
						(*HoverPtr)->TryGetStringField(TEXT("blockedReason"), Preview.BlockedReason);
						const TArray<TSharedPtr<FJsonValue>>* TagsArr = nullptr;
						if ((*HoverPtr)->TryGetArrayField(TEXT("tags"), TagsArr) && TagsArr)
						{
							for (const auto& TV : *TagsArr)
							{
								FString TStr;
								if (TV->TryGetString(TStr) && !TStr.IsEmpty()) Preview.Tags.Add(TStr);
							}
						}
					}
					else if ((Self->CurrentCombat.bActive && Preview.DistFt > 0) || !Preview.SurfaceWarning.IsEmpty())
					{
						Preview.bValid = true;
					}

					Self->OnTacticalQueryUpdated.Broadcast(Reachable, Path, Range, AoE, Preview);
				}
			}

			if (Self->PendingQueryX >= 0 && Self->PendingQueryZ >= 0)
			{
				const int32 NX = Self->PendingQueryX;
				const int32 NZ = Self->PendingQueryZ;
				Self->PendingQueryX = -1;
				Self->PendingQueryZ = -1;
				Self->RequestTacticalQuery(NX, NZ);
			}
		});
	Request->ProcessRequest();
}

void UIWGameBridgeSubsystem::SpendInspirationReroll()
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetNumberField(TEXT("rollModifier"), LastDiceRoll.Modifier);
	Extra->SetNumberField(TEXT("rollDc"), LastDiceRoll.bHasDC ? LastDiceRoll.DC : 12);
	Extra->SetStringField(TEXT("rollLabel"), LastDiceRoll.Label);
	Extra->SetStringField(TEXT("rollKind"), LastDiceRoll.Kind);
	SendUeAction(TEXT("reroll_inspiration"), Extra, false);
}

void UIWGameBridgeSubsystem::RequestFleeAssessment()
{
	EnsureSelectedHeroValid();
	SendUeAction(TEXT("assess_flee"), nullptr, false);
}

void UIWGameBridgeSubsystem::ConfirmFleeCombat(const FString& Destination)
{
	EnsureSelectedHeroValid();
	TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
	Extra->SetStringField(TEXT("destination"), Destination.IsEmpty() ? TEXT("camp") : Destination);
	SendUeAction(TEXT("flee"), Extra, true);
}

void UIWGameBridgeSubsystem::ExecuteQuickInteract(const FIWQuickInteractContext& Ctx, const FString& ActionId)
{
	if (!Ctx.bValid) return;
	EnsureSelectedHeroValid();
	if (ActionId == TEXT("attack"))
	{
		if (const FIWEntity* Ent = FindEntityById(Ctx.TargetId))
		{
			AttackEntity(*Ent);
		}
	}
	else if (ActionId == TEXT("talk"))
	{
		if (const FIWEntity* Ent = FindEntityById(Ctx.TargetId))
		{
			TalkToEntity(*Ent);
		}
	}
	else if (ActionId == TEXT("ask_dm"))
	{
		SendPlayerAction(FString::Printf(TEXT("%s carefully examines %s at (%d, %d)."), *GetSelectedHeroName(), *Ctx.Title, Ctx.CellX, Ctx.CellZ));
	}
	else
	{
		TSharedRef<FJsonObject> Extra = MakeShared<FJsonObject>();
		Extra->SetStringField(TEXT("interactableId"), Ctx.TargetId);
		Extra->SetStringField(TEXT("interactMode"), ActionId);
		const FString Prompt = FString::Printf(TEXT("%s inspects %s (%s)."), *GetSelectedHeroName(), *Ctx.Title, *ActionId);
		SendUeAction(TEXT("interact"), Extra, false, Prompt);
	}
}

bool UIWGameBridgeSubsystem::SaveCampaignSlot(int32 SlotIndex)
{
	if (LastRawGameStateJson.IsEmpty())
	{
		OnStatusMessage.Broadcast(TEXT("Start an adventure before saving to a campaign slot."));
		return false;
	}
	const int32 ClampedSlot = FMath::Clamp(SlotIndex, 1, 3);
	const FString SaveDir = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldSaves"));
	IFileManager::Get().MakeDirectory(*SaveDir, true);
	const FString SavePath = FPaths::Combine(SaveDir, FString::Printf(TEXT("slot_%d.json"), ClampedSlot));
	if (FFileHelper::SaveStringToFile(LastRawGameStateJson, *SavePath, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM))
	{
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Campaign saved to Slot %d (%s)."), ClampedSlot, *CurrentScene.Name));
		return true;
	}
	OnStatusMessage.Broadcast(FString::Printf(TEXT("Failed writing save file to Slot %d."), ClampedSlot));
	return false;
}

bool UIWGameBridgeSubsystem::LoadCampaignSlot(int32 SlotIndex)
{
	const int32 ClampedSlot = FMath::Clamp(SlotIndex, 1, 3);
	const FString SavePath = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldSaves"), FString::Printf(TEXT("slot_%d.json"), ClampedSlot));
	FString JsonStr;
	if (!FFileHelper::LoadFileToString(JsonStr, *SavePath) || JsonStr.IsEmpty())
	{
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Save Slot %d is empty."), ClampedSlot));
		return false;
	}

	LastSeenRollLogId.Empty();
	if (!ParseGameStateJson(JsonStr))
	{
		OnStatusMessage.Broadcast(FString::Printf(TEXT("Save Slot %d could not be parsed."), ClampedSlot));
		return false;
	}

	// Restore latest DM narration & choices for the loaded save
	TSharedPtr<FJsonObject> RootObj;
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonStr);
	if (FJsonSerializer::Deserialize(Reader, RootObj) && RootObj.IsValid())
	{
		const TArray<TSharedPtr<FJsonValue>>* LogArr = nullptr;
		if (RootObj->TryGetArrayField(TEXT("log"), LogArr) && LogArr)
		{
			for (int32 i = LogArr->Num() - 1; i >= 0; --i)
			{
				const TSharedPtr<FJsonObject> Entry = (*LogArr)[i]->AsObject();
				if (!Entry.IsValid()) continue;
				FString Kind, Txt;
				Entry->TryGetStringField(TEXT("kind"), Kind);
				Entry->TryGetStringField(TEXT("text"), Txt);
				if (Kind == TEXT("dm") && !Txt.IsEmpty())
				{
					LastNarration = CleanDisplayMarkdown(Txt);
					OnDMNarrationReceived.Broadcast(LastNarration);
					break;
				}
			}
		}
	}

	if (CurrentChoices.Num() == 0)
	{
		CurrentChoices = { TEXT("Scout the surrounding area"), TEXT("Check equipment and continue"), TEXT("Speak with companions") };
	}
	OnChoicesUpdated.Broadcast(CurrentChoices);
	OnStatusMessage.Broadcast(FString::Printf(TEXT("Loaded Slot %d: %s"), ClampedSlot, *CurrentScene.Name));
	return true;
}

FString UIWGameBridgeSubsystem::GetSaveSlotSummary(int32 SlotIndex) const
{
	const int32 ClampedSlot = FMath::Clamp(SlotIndex, 1, 3);
	const FString SavePath = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldSaves"), FString::Printf(TEXT("slot_%d.json"), ClampedSlot));
	FString JsonStr;
	if (!FFileHelper::LoadFileToString(JsonStr, *SavePath) || JsonStr.IsEmpty())
	{
		return TEXT("Empty Slot");
	}
	TSharedPtr<FJsonObject> RootObj;
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonStr);
	if (!FJsonSerializer::Deserialize(Reader, RootObj) || !RootObj.IsValid())
	{
		return TEXT("Corrupted Save");
	}

	FString SceneName = TEXT("Unknown Realm");
	const TSharedPtr<FJsonObject>* ScenePtr = nullptr;
	if (RootObj->TryGetObjectField(TEXT("scene"), ScenePtr) && ScenePtr && ScenePtr->IsValid())
	{
		(*ScenePtr)->TryGetStringField(TEXT("name"), SceneName);
	}

	FString HeroName = TEXT("Hero");
	int32 HeroLevel = 1;
	const TSharedPtr<FJsonObject>* EntPtr = nullptr;
	if (RootObj->TryGetObjectField(TEXT("entities"), EntPtr) && EntPtr && EntPtr->IsValid())
	{
		for (const auto& Pair : (*EntPtr)->Values)
		{
			const TSharedPtr<FJsonObject> EObj = Pair.Value->AsObject();
			if (!EObj.IsValid()) continue;
			FString Faction;
			EObj->TryGetStringField(TEXT("faction"), Faction);
			if (Faction == TEXT("party"))
			{
				EObj->TryGetStringField(TEXT("name"), HeroName);
				EObj->TryGetNumberField(TEXT("level"), HeroLevel);
				bool bIsPlayer = false;
				if (EObj->TryGetBoolField(TEXT("isPlayer"), bIsPlayer) && bIsPlayer) break;
			}
		}
	}

	return FString::Printf(TEXT("%s  ·  %s (Lv %d)"), *SceneName, *HeroName, HeroLevel);
}

bool UIWGameBridgeSubsystem::HasAnySaveSlot() const
{
	return CountSaveSlots() > 0;
}

int32 UIWGameBridgeSubsystem::CountSaveSlots() const
{
	int32 Count = 0;
	for (int32 Slot = 1; Slot <= 3; ++Slot)
	{
		const FString SavePath = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldSaves"), FString::Printf(TEXT("slot_%d.json"), Slot));
		if (FPaths::FileExists(SavePath))
		{
			++Count;
		}
	}
	return Count;
}

TArray<FIWSavedPremise> UIWGameBridgeSubsystem::LoadSavedPremises() const
{
	TArray<FIWSavedPremise> Out;
	const FString FilePath = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldPremises"), TEXT("prompts.json"));
	FString JsonStr;
	if (!FFileHelper::LoadFileToString(JsonStr, *FilePath) || JsonStr.IsEmpty())
	{
		return Out;
	}
	TArray<TSharedPtr<FJsonValue>> Arr;
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonStr);
	if (FJsonSerializer::Deserialize(Reader, Arr))
	{
		for (const auto& Val : Arr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWSavedPremise P;
			Obj->TryGetStringField(TEXT("id"), P.Id);
			Obj->TryGetStringField(TEXT("title"), P.Title);
			Obj->TryGetStringField(TEXT("theme"), P.Theme);
			Obj->TryGetStringField(TEXT("text"), P.Text);
			Obj->TryGetNumberField(TEXT("startingLevel"), P.StartingLevel);
			if (!P.Text.IsEmpty())
			{
				Out.Add(P);
			}
		}
	}
	return Out;
}

void UIWGameBridgeSubsystem::SaveCustomPremise(const FIWSavedPremise& Premise)
{
	if (Premise.Text.TrimStartAndEnd().IsEmpty()) return;
	TArray<FIWSavedPremise> All = LoadSavedPremises();
	FIWSavedPremise ToSave = Premise;
	if (ToSave.Id.IsEmpty())
	{
		ToSave.Id = FString::Printf(TEXT("custom_%lld"), FDateTime::UtcNow().ToUnixTimestamp());
	}
	All.RemoveAll([&ToSave](const FIWSavedPremise& Item) { return Item.Id == ToSave.Id; });
	All.Insert(ToSave, 0);
	if (All.Num() > 16) All.SetNum(16);

	TArray<TSharedPtr<FJsonValue>> Arr;
	for (const FIWSavedPremise& P : All)
	{
		TSharedRef<FJsonObject> Obj = MakeShared<FJsonObject>();
		Obj->SetStringField(TEXT("id"), P.Id);
		Obj->SetStringField(TEXT("title"), P.Title);
		Obj->SetStringField(TEXT("theme"), P.Theme);
		Obj->SetStringField(TEXT("text"), P.Text);
		Obj->SetNumberField(TEXT("startingLevel"), P.StartingLevel);
		Arr.Add(MakeShared<FJsonValueObject>(Obj));
	}

	const FString Dir = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldPremises"));
	IFileManager::Get().MakeDirectory(*Dir, true);
	FString OutJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
	FJsonSerializer::Serialize(Arr, Writer);
	FFileHelper::SaveStringToFile(OutJson, *FPaths::Combine(Dir, TEXT("prompts.json")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
}

void UIWGameBridgeSubsystem::DeleteCustomPremise(const FString& PremiseId)
{
	TArray<FIWSavedPremise> All = LoadSavedPremises();
	All.RemoveAll([&PremiseId](const FIWSavedPremise& Item) { return Item.Id == PremiseId; });
	TArray<TSharedPtr<FJsonValue>> Arr;
	for (const FIWSavedPremise& P : All)
	{
		TSharedRef<FJsonObject> Obj = MakeShared<FJsonObject>();
		Obj->SetStringField(TEXT("id"), P.Id);
		Obj->SetStringField(TEXT("title"), P.Title);
		Obj->SetStringField(TEXT("theme"), P.Theme);
		Obj->SetStringField(TEXT("text"), P.Text);
		Obj->SetNumberField(TEXT("startingLevel"), P.StartingLevel);
		Arr.Add(MakeShared<FJsonValueObject>(Obj));
	}
	const FString Dir = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldPremises"));
	IFileManager::Get().MakeDirectory(*Dir, true);
	FString OutJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
	FJsonSerializer::Serialize(Arr, Writer);
	FFileHelper::SaveStringToFile(OutJson, *FPaths::Combine(Dir, TEXT("prompts.json")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
}

TArray<FIWHeroCreationSpec> UIWGameBridgeSubsystem::LoadVaultHeroes() const
{
	TArray<FIWHeroCreationSpec> Out;
	const FString FilePath = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldVault"), TEXT("heroes.json"));
	FString JsonStr;
	if (!FFileHelper::LoadFileToString(JsonStr, *FilePath) || JsonStr.IsEmpty())
	{
		return Out;
	}
	TArray<TSharedPtr<FJsonValue>> Arr;
	TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(JsonStr);
	if (FJsonSerializer::Deserialize(Reader, Arr))
	{
		for (const auto& Val : Arr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWHeroCreationSpec H;
			Obj->TryGetStringField(TEXT("heroId"), H.HeroId);
			Obj->TryGetStringField(TEXT("heroName"), H.HeroName);
			Obj->TryGetStringField(TEXT("pronouns"), H.Pronouns);
			Obj->TryGetStringField(TEXT("archetype"), H.Archetype);
			Obj->TryGetStringField(TEXT("race"), H.Race);
			Obj->TryGetStringField(TEXT("origin"), H.Origin);
			Obj->TryGetStringField(TEXT("bio"), H.Bio);
			Obj->TryGetNumberField(TEXT("might"), H.Might);
			Obj->TryGetNumberField(TEXT("agility"), H.Agility);
			Obj->TryGetNumberField(TEXT("resilience"), H.Resilience);
			Obj->TryGetNumberField(TEXT("intellect"), H.Intellect);
			Obj->TryGetNumberField(TEXT("awareness"), H.Awareness);
			Obj->TryGetNumberField(TEXT("presence"), H.Presence);
			Obj->TryGetStringField(TEXT("armorTheme"), H.ArmorTheme);
			Obj->TryGetStringField(TEXT("bodyType"), H.BodyType);
			Obj->TryGetStringField(TEXT("weaponStyle"), H.WeaponStyle);
			Obj->TryGetStringField(TEXT("headgear"), H.Headgear);
			const TArray<TSharedPtr<FJsonValue>>* TArr = nullptr;
			if (Obj->TryGetArrayField(TEXT("traits"), TArr) && TArr)
			{
				for (const auto& Tv : *TArr)
				{
					FString TId;
					if (Tv->TryGetString(TId) && !TId.IsEmpty()) H.Traits.Add(TId);
				}
			}
			if (!H.HeroName.IsEmpty())
			{
				Out.Add(H);
			}
		}
	}
	return Out;
}

void UIWGameBridgeSubsystem::SaveHeroToVault(const FIWHeroCreationSpec& Hero)
{
	if (Hero.HeroName.TrimStartAndEnd().IsEmpty()) return;
	TArray<FIWHeroCreationSpec> All = LoadVaultHeroes();
	FIWHeroCreationSpec ToSave = Hero;
	if (ToSave.HeroId.IsEmpty())
	{
		ToSave.HeroId = FString::Printf(TEXT("hero_%lld"), FDateTime::UtcNow().ToUnixTimestamp());
	}
	All.RemoveAll([&ToSave](const FIWHeroCreationSpec& Item) { return Item.HeroId == ToSave.HeroId || (Item.HeroName == ToSave.HeroName && Item.Archetype == ToSave.Archetype); });
	All.Insert(ToSave, 0);
	if (All.Num() > 20) All.SetNum(20);

	TArray<TSharedPtr<FJsonValue>> Arr;
	for (const FIWHeroCreationSpec& H : All)
	{
		TSharedRef<FJsonObject> Obj = MakeShared<FJsonObject>();
		Obj->SetStringField(TEXT("heroId"), H.HeroId);
		Obj->SetStringField(TEXT("heroName"), H.HeroName);
		Obj->SetStringField(TEXT("pronouns"), H.Pronouns);
		Obj->SetStringField(TEXT("archetype"), H.Archetype);
		Obj->SetStringField(TEXT("race"), H.Race);
		Obj->SetStringField(TEXT("origin"), H.Origin);
		Obj->SetStringField(TEXT("bio"), H.Bio);
		Obj->SetNumberField(TEXT("might"), H.Might);
		Obj->SetNumberField(TEXT("agility"), H.Agility);
		Obj->SetNumberField(TEXT("resilience"), H.Resilience);
		Obj->SetNumberField(TEXT("intellect"), H.Intellect);
		Obj->SetNumberField(TEXT("awareness"), H.Awareness);
		Obj->SetNumberField(TEXT("presence"), H.Presence);
		Obj->SetStringField(TEXT("armorTheme"), H.ArmorTheme);
		Obj->SetStringField(TEXT("bodyType"), H.BodyType);
		Obj->SetStringField(TEXT("weaponStyle"), H.WeaponStyle);
		Obj->SetStringField(TEXT("headgear"), H.Headgear);
		TArray<TSharedPtr<FJsonValue>> TVals;
		for (const FString& T : H.Traits) TVals.Add(MakeShared<FJsonValueString>(T));
		Obj->SetArrayField(TEXT("traits"), TVals);
		Arr.Add(MakeShared<FJsonValueObject>(Obj));
	}

	const FString Dir = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldVault"));
	IFileManager::Get().MakeDirectory(*Dir, true);
	FString OutJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
	FJsonSerializer::Serialize(Arr, Writer);
	FFileHelper::SaveStringToFile(OutJson, *FPaths::Combine(Dir, TEXT("heroes.json")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
}

void UIWGameBridgeSubsystem::DeleteVaultHero(const FString& HeroId)
{
	TArray<FIWHeroCreationSpec> All = LoadVaultHeroes();
	All.RemoveAll([&HeroId](const FIWHeroCreationSpec& Item) { return Item.HeroId == HeroId; });
	TArray<TSharedPtr<FJsonValue>> Arr;
	for (const FIWHeroCreationSpec& H : All)
	{
		TSharedRef<FJsonObject> Obj = MakeShared<FJsonObject>();
		Obj->SetStringField(TEXT("heroId"), H.HeroId);
		Obj->SetStringField(TEXT("heroName"), H.HeroName);
		Obj->SetStringField(TEXT("pronouns"), H.Pronouns);
		Obj->SetStringField(TEXT("archetype"), H.Archetype);
		Obj->SetStringField(TEXT("race"), H.Race);
		Obj->SetStringField(TEXT("origin"), H.Origin);
		Obj->SetStringField(TEXT("bio"), H.Bio);
		Obj->SetNumberField(TEXT("might"), H.Might);
		Obj->SetNumberField(TEXT("agility"), H.Agility);
		Obj->SetNumberField(TEXT("resilience"), H.Resilience);
		Obj->SetNumberField(TEXT("intellect"), H.Intellect);
		Obj->SetNumberField(TEXT("awareness"), H.Awareness);
		Obj->SetNumberField(TEXT("presence"), H.Presence);
		Obj->SetStringField(TEXT("armorTheme"), H.ArmorTheme);
		Obj->SetStringField(TEXT("bodyType"), H.BodyType);
		Obj->SetStringField(TEXT("weaponStyle"), H.WeaponStyle);
		Obj->SetStringField(TEXT("headgear"), H.Headgear);
		TArray<TSharedPtr<FJsonValue>> TVals;
		for (const FString& T : H.Traits) TVals.Add(MakeShared<FJsonValueString>(T));
		Obj->SetArrayField(TEXT("traits"), TVals);
		Arr.Add(MakeShared<FJsonValueObject>(Obj));
	}
	const FString Dir = FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("InfinityWorldVault"));
	IFileManager::Get().MakeDirectory(*Dir, true);
	FString OutJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&OutJson);
	FJsonSerializer::Serialize(Arr, Writer);
	FFileHelper::SaveStringToFile(OutJson, *FPaths::Combine(Dir, TEXT("heroes.json")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
}

UTexture2D* UIWGameBridgeSubsystem::GetOrLoadPortraitByArchetype(const FString& Archetype)
{
	const FString ArchLower = Archetype.ToLower();
	FString Key = TEXT("brannoc_ironvow");
	if (ArchLower == TEXT("shadowblade")) Key = TEXT("sable_wren");
	else if (ArchLower == TEXT("arcanist")) Key = TEXT("ilyra_vey");
	else if (ArchLower == TEXT("warden")) Key = TEXT("oswin_thale");
	else if (ArchLower == TEXT("ranger")) Key = TEXT("kaelan_bramblethorne");
	else if (ArchLower == TEXT("bard")) Key = TEXT("lyra_featherquill");
	else if (ArchLower == TEXT("warlock")) Key = TEXT("malakor_the_bound");
	else if (ArchLower == TEXT("monk")) Key = TEXT("master_jian");

	if (TObjectPtr<UTexture2D>* Cached = PortraitTextureCache.Find(Key))
	{
		return Cached->Get();
	}

	const FString AssetPath = FString::Printf(TEXT("/Game/InfinityWorld/Portraits/T_Portrait_%s.T_Portrait_%s"), *Key, *Key);
	if (UTexture2D* Tex = Cast<UTexture2D>(StaticLoadObject(UTexture2D::StaticClass(), nullptr, *AssetPath)))
	{
		PortraitTextureCache.Add(Key, Tex);
		return Tex;
	}
	return nullptr;
}

UTexture2D* UIWGameBridgeSubsystem::GetOrLoadPortraitForEntity(const FIWEntity& Ent)
{
	const FString Key = ResolvePortraitAssetKey(Ent);
	if (Key.IsEmpty()) return nullptr;

	if (TObjectPtr<UTexture2D>* Cached = PortraitTextureCache.Find(Key))
	{
		return Cached->Get();
	}

	const FString AssetPath = FString::Printf(TEXT("/Game/InfinityWorld/Portraits/T_Portrait_%s.T_Portrait_%s"), *Key, *Key);
	if (UTexture2D* Tex = Cast<UTexture2D>(StaticLoadObject(UTexture2D::StaticClass(), nullptr, *AssetPath)))
	{
		PortraitTextureCache.Add(Key, Tex);
		return Tex;
	}
	return nullptr;
}

UTexture2D* UIWGameBridgeSubsystem::LoadUiTexture(const FString& AssetName)
{
	if (AssetName.IsEmpty()) return nullptr;
	const FString CacheKey = TEXT("UI_") + AssetName;
	if (TObjectPtr<UTexture2D>* Cached = PortraitTextureCache.Find(CacheKey))
	{
		return Cached->Get();
	}
	const FString AssetPath = FString::Printf(TEXT("/Game/InfinityWorld/UI/%s.%s"), *AssetName, *AssetName);
	if (UTexture2D* Tex = Cast<UTexture2D>(StaticLoadObject(UTexture2D::StaticClass(), nullptr, *AssetPath)))
	{
		PortraitTextureCache.Add(CacheKey, Tex);
		return Tex;
	}
	return nullptr;
}

FString UIWGameBridgeSubsystem::CleanDisplayMarkdown(const FString& RawText)
{
	FString Out = RawText;
	Out.ReplaceInline(TEXT("**"), TEXT(""));
	Out.ReplaceInline(TEXT("*"), TEXT(""));
	Out.ReplaceInline(TEXT("`"), TEXT(""));
	Out.ReplaceInline(TEXT("### "), TEXT(""));
	Out.ReplaceInline(TEXT("## "), TEXT(""));
	Out.ReplaceInline(TEXT("# "), TEXT(""));
	return Out.TrimStartAndEnd();
}

FString UIWGameBridgeSubsystem::SanitizeForSpeech(const FString& RawText)
{
	FString Out = CleanDisplayMarkdown(RawText);
	Out.ReplaceInline(TEXT("_"), TEXT(" "));
	Out.ReplaceInline(TEXT("—"), TEXT(", "));
	return Out.TrimStartAndEnd();
}

void UIWGameBridgeSubsystem::RequestNarrationAudio(const FString& Text)
{
	const FString CleanText = SanitizeForSpeech(Text).Left(1200);
	if (CleanText.IsEmpty()) return;

	StopNarrationAudio();

	TSharedRef<FJsonObject> PayloadObj = MakeShared<FJsonObject>();
	PayloadObj->SetStringField(TEXT("text"), CleanText);
	PayloadObj->SetStringField(TEXT("voice"), NarratorVoice.IsEmpty() ? TEXT("onyx") : NarratorVoice);

	FString PayloadJson;
	TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&PayloadJson);
	FJsonSerializer::Serialize(PayloadObj, Writer);

	TWeakObjectPtr<UIWGameBridgeSubsystem> WeakThis(this);
	TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(ServerBaseUrl + TEXT("/api/tts"));
	Request->SetVerb(TEXT("POST"));
	Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
	const FString TrimmedKey = CustomGeminiApiKey.TrimStartAndEnd();
	if (!TrimmedKey.IsEmpty())
	{
		Request->SetHeader(TEXT("x-gemini-api-key"), TrimmedKey);
	}
	Request->SetContentAsString(PayloadJson);

	Request->OnProcessRequestComplete().BindLambda(
		[WeakThis](FHttpRequestPtr Req, FHttpResponsePtr Resp, bool bWasSuccessful)
		{
			if (!WeakThis.IsValid()) return;
			UIWGameBridgeSubsystem* Self = WeakThis.Get();

			if (!bWasSuccessful || !Resp.IsValid() || !EHttpResponseCodes::IsOk(Resp->GetResponseCode()))
			{
				UE_LOG(LogInfinityWorld, Warning, TEXT("TTS request failed — start npm run dev on :8787 for free Kokoro/Gemini narration."));
				return;
			}

			const TArray<uint8>& Bytes = Resp->GetContent();
			uint32 SampleRate = 24000;
			uint16 NumChannels = 1;
			const uint8* PcmData = nullptr;
			uint32 PcmSize = 0;

			if (!ParseWavPcm16(Bytes, SampleRate, NumChannels, PcmData, PcmSize))
			{
				UE_LOG(LogInfinityWorld, Warning, TEXT("TTS response was not valid PCM16 WAV (%d bytes)"), Bytes.Num());
				return;
			}

			USoundWaveProcedural* SoundWave = NewObject<USoundWaveProcedural>(GetTransientPackage());
			if (!SoundWave) return;

			SoundWave->SetSampleRate(SampleRate);
			SoundWave->NumChannels = NumChannels;
			SoundWave->Duration = static_cast<float>(PcmSize) / static_cast<float>(SampleRate * NumChannels * 2);
			SoundWave->SoundGroup = SOUNDGROUP_Voice;
			SoundWave->bLooping = false;
			SoundWave->QueueAudio(PcmData, PcmSize);

			UWorld* World = Self->GetWorld();
			if (World)
			{
				Self->StopNarrationAudio();
				Self->ActiveNarratorAudio = UGameplayStatics::SpawnSound2D(World, SoundWave, 1.0f, 1.0f, 0.0f, nullptr, false, true);
				if (IsValid(Self->ActiveNarratorAudio))
				{
					Self->ActiveNarratorAudio->OnAudioFinished.AddDynamic(Self, &UIWGameBridgeSubsystem::HandleNarratorAudioFinished);
					if (IsValid(Self->ActiveMusicAudio) && Self->bMusicEnabled)
					{
						Self->ActiveMusicAudio->AdjustVolume(0.35f, Self->MusicVolume * 0.28f);
					}
				}
			}
		});

	Request->ProcessRequest();
}

void UIWGameBridgeSubsystem::HandleNarratorAudioFinished()
{
	if (IsValid(ActiveMusicAudio) && bMusicEnabled)
	{
		ActiveMusicAudio->AdjustVolume(0.85f, MusicVolume);
	}
}

void UIWGameBridgeSubsystem::StopNarrationAudio()
{
	if (IsValid(ActiveNarratorAudio))
	{
		ActiveNarratorAudio->OnAudioFinished.RemoveDynamic(this, &UIWGameBridgeSubsystem::HandleNarratorAudioFinished);
		ActiveNarratorAudio->Stop();
		ActiveNarratorAudio = nullptr;
	}
	HandleNarratorAudioFinished();
}

void UIWGameBridgeSubsystem::PlayMusicTrack(const FString& TrackKey)
{
	if (!bMusicEnabled || TrackKey.IsEmpty()) return;
	if (CurrentMusicTrackKey == TrackKey && IsValid(ActiveMusicAudio) && ActiveMusicAudio->IsPlaying())
	{
		return;
	}

	UWorld* World = GetWorld();
	if (!World) return;

	const FString AssetPath = FString::Printf(TEXT("/Game/InfinityWorld/Audio/Music/%s.%s"), *TrackKey, *TrackKey);
	USoundWave* Wave = Cast<USoundWave>(StaticLoadObject(USoundWave::StaticClass(), nullptr, *AssetPath));
	if (!Wave)
	{
		UE_LOG(LogInfinityWorld, Log, TEXT("Soundtrack track not yet imported: %s"), *AssetPath);
		return;
	}

	Wave->bLooping = true;
	if (IsValid(ActiveMusicAudio))
	{
		ActiveMusicAudio->FadeOut(1.1f, 0.0f);
		ActiveMusicAudio = nullptr;
	}

	const float TargetVol = (IsValid(ActiveNarratorAudio) && ActiveNarratorAudio->IsPlaying())
		? MusicVolume * 0.28f
		: MusicVolume;
	ActiveMusicAudio = UGameplayStatics::SpawnSound2D(World, Wave, TargetVol, 1.0f, 0.0f, nullptr, false, true);
	if (IsValid(ActiveMusicAudio))
	{
		ActiveMusicAudio->FadeIn(1.4f, TargetVol);
		CurrentMusicTrackKey = TrackKey;
	}
}

void UIWGameBridgeSubsystem::UpdateMusicForCurrentScene(bool bInCombat)
{
	if (!bMusicEnabled) return;
	if (CurrentScene.Id.IsEmpty())
	{
		PlayMusicTrack(TEXT("01_main_theme"));
		return;
	}

	if (bInCombat)
	{
		bool bBossAlive = false;
		for (const FIWEntity& Ent : CurrentEntities)
		{
			if (Ent.Faction == TEXT("enemy") && Ent.Hp > 0)
			{
				const FString T = Ent.TemplateName.ToLower();
				if (T.Contains(TEXT("lich")) || T.Contains(TEXT("dragon")) || T.Contains(TEXT("beholder")) ||
					T.Contains(TEXT("mind_flayer")) || T.Contains(TEXT("hydra")) || T.Contains(TEXT("pit_lord")) ||
					T.Contains(TEXT("kraken")) || T.Contains(TEXT("colossus")))
				{
					bBossAlive = true;
					break;
				}
			}
		}
		PlayMusicTrack(bBossAlive ? TEXT("07_boss_battle") : TEXT("06_tactical_combat"));
		return;
	}

	const FString T = CurrentScene.Theme.ToLower();
	if (T.Contains(TEXT("tavern")) || T.Contains(TEXT("village")) || T.Contains(TEXT("city")))
	{
		PlayMusicTrack(TEXT("03_tavern_camp"));
	}
	else if (T.Contains(TEXT("forest")) || T.Contains(TEXT("swamp")) || T.Contains(TEXT("island")) || T.Contains(TEXT("plains")) || T.Contains(TEXT("mountain")))
	{
		PlayMusicTrack(TEXT("04_whispering_woods"));
	}
	else if (T.Contains(TEXT("sanguine")) || T.Contains(TEXT("abyss")) || T.Contains(TEXT("astral")) || T.Contains(TEXT("void")) || T.Contains(TEXT("volcan")))
	{
		PlayMusicTrack(TEXT("05_abyssal_court"));
	}
	else
	{
		PlayMusicTrack(TEXT("02_sunken_crypt"));
	}
}

void UIWGameBridgeSubsystem::SetMusicEnabled(bool bEnabled)
{
	bMusicEnabled = bEnabled;
	if (!bMusicEnabled)
	{
		if (IsValid(ActiveMusicAudio))
		{
			ActiveMusicAudio->FadeOut(0.45f, 0.0f);
			ActiveMusicAudio = nullptr;
		}
		CurrentMusicTrackKey.Empty();
	}
	else
	{
		UpdateMusicForCurrentScene(false);
	}
}

void UIWGameBridgeSubsystem::PlaySfx(const FString& SfxKey, float VolumeMultiplier)
{
	if (SfxKey.IsEmpty()) return;
	UWorld* World = GetWorld();
	if (!World) return;

	USoundWave* Wave = nullptr;
	if (TObjectPtr<USoundWave>* Cached = SfxCache.Find(SfxKey))
	{
		Wave = Cached->Get();
	}
	if (!Wave)
	{
		const FString AssetPath = FString::Printf(TEXT("/Game/InfinityWorld/Audio/SFX/%s.%s"), *SfxKey, *SfxKey);
		Wave = Cast<USoundWave>(StaticLoadObject(USoundWave::StaticClass(), nullptr, *AssetPath));
		if (!Wave)
		{
			return;
		}
		SfxCache.Add(SfxKey, Wave);
	}
	Wave->bLooping = false;
	UGameplayStatics::PlaySound2D(World, Wave, FMath::Clamp(VolumeMultiplier, 0.05f, 1.5f));
}

void UIWGameBridgeSubsystem::ParseSceneObject(const TSharedPtr<FJsonObject>& SceneObj, FIWSceneBlueprint& OutScene) const
{
	OutScene = FIWSceneBlueprint();
	SceneObj->TryGetStringField(TEXT("id"), OutScene.Id);
	SceneObj->TryGetStringField(TEXT("name"), OutScene.Name);
	SceneObj->TryGetStringField(TEXT("description"), OutScene.Description);
	SceneObj->TryGetStringField(TEXT("theme"), OutScene.Theme);
	SceneObj->TryGetNumberField(TEXT("width"), OutScene.Width);
	SceneObj->TryGetNumberField(TEXT("depth"), OutScene.Depth);
	SceneObj->TryGetStringField(TEXT("floorColor"), OutScene.FloorColor);
	SceneObj->TryGetBoolField(TEXT("isCamp"), OutScene.bIsCamp);

	const TSharedPtr<FJsonObject>* AmbientPtr = nullptr;
	if (SceneObj->TryGetObjectField(TEXT("ambient"), AmbientPtr) && AmbientPtr && AmbientPtr->IsValid())
	{
		(*AmbientPtr)->TryGetStringField(TEXT("skyColor"), OutScene.Ambient.SkyColor);
		(*AmbientPtr)->TryGetStringField(TEXT("groundColor"), OutScene.Ambient.GroundColor);
		(*AmbientPtr)->TryGetStringField(TEXT("fogColor"), OutScene.Ambient.FogColor);
		double FogDensityVal = 0.025;
		if ((*AmbientPtr)->TryGetNumberField(TEXT("fogDensity"), FogDensityVal))
		{
			OutScene.Ambient.FogDensity = static_cast<float>(FogDensityVal);
		}
		(*AmbientPtr)->TryGetStringField(TEXT("sunColor"), OutScene.Ambient.SunColor);
		double SunIntVal = 1.0;
		if ((*AmbientPtr)->TryGetNumberField(TEXT("sunIntensity"), SunIntVal))
		{
			OutScene.Ambient.SunIntensity = static_cast<float>(SunIntVal);
		}
		(*AmbientPtr)->TryGetStringField(TEXT("timeOfDay"), OutScene.Ambient.TimeOfDay);
		(*AmbientPtr)->TryGetStringField(TEXT("fogLevel"), OutScene.Ambient.FogLevel);
		(*AmbientPtr)->TryGetStringField(TEXT("skyPreset"), OutScene.Ambient.SkyPreset);
		(*AmbientPtr)->TryGetStringField(TEXT("weather"), OutScene.Ambient.Weather);
		(*AmbientPtr)->TryGetStringField(TEXT("landmarkVista"), OutScene.Ambient.LandmarkVista);
	}

	const TArray<TSharedPtr<FJsonValue>>* ObstaclesArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("obstacles"), ObstaclesArr))
	{
		for (const auto& Val : *ObstaclesArr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWObstacle Item;
			Obj->TryGetStringField(TEXT("type"), Item.Type);
			Obj->TryGetNumberField(TEXT("x"), Item.X);
			Obj->TryGetNumberField(TEXT("z"), Item.Z);
			Obj->TryGetNumberField(TEXT("w"), Item.W);
			Obj->TryGetNumberField(TEXT("d"), Item.D);
			double HVal = 1.5;
			if (Obj->TryGetNumberField(TEXT("h"), HVal)) Item.H = static_cast<float>(HVal);
			double RotVal = 0.0;
			if (Obj->TryGetNumberField(TEXT("rot"), RotVal)) Item.Rot = static_cast<float>(RotVal);
			Obj->TryGetStringField(TEXT("wallStyle"), Item.WallStyle);
			OutScene.Obstacles.Add(Item);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* InteractablesArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("interactables"), InteractablesArr))
	{
		for (const auto& Val : *InteractablesArr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWInteractable Item;
			Obj->TryGetStringField(TEXT("id"), Item.Id);
			Obj->TryGetStringField(TEXT("type"), Item.Type);
			Obj->TryGetNumberField(TEXT("x"), Item.X);
			Obj->TryGetNumberField(TEXT("z"), Item.Z);
			Obj->TryGetStringField(TEXT("name"), Item.Name);
			Obj->TryGetStringField(TEXT("description"), Item.Description);
			Obj->TryGetStringField(TEXT("state"), Item.State);
			Obj->TryGetBoolField(TEXT("hidden"), Item.bHidden);
			double RotVal = 0.0;
			if (Obj->TryGetNumberField(TEXT("rot"), RotVal)) Item.Rot = static_cast<float>(RotVal);
			OutScene.Interactables.Add(Item);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* LightsArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("lights"), LightsArr))
	{
		for (const auto& Val : *LightsArr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWSceneLight Item;
			double Num = 0.0;
			if (Obj->TryGetNumberField(TEXT("x"), Num)) Item.X = static_cast<float>(Num);
			if (Obj->TryGetNumberField(TEXT("z"), Num)) Item.Z = static_cast<float>(Num);
			if (Obj->TryGetNumberField(TEXT("y"), Num)) Item.Y = static_cast<float>(Num);
			Obj->TryGetStringField(TEXT("color"), Item.Color);
			if (Obj->TryGetNumberField(TEXT("intensity"), Num)) Item.Intensity = static_cast<float>(Num);
			Obj->TryGetStringField(TEXT("kind"), Item.Kind);
			Obj->TryGetBoolField(TEXT("pulse"), Item.bPulse);
			OutScene.Lights.Add(Item);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* SpawnsArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("partySpawns"), SpawnsArr))
	{
		for (const auto& Val : *SpawnsArr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWGridPoint Pt;
			Obj->TryGetNumberField(TEXT("x"), Pt.X);
			Obj->TryGetNumberField(TEXT("z"), Pt.Z);
			OutScene.PartySpawns.Add(Pt);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* ExitsArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("exits"), ExitsArr))
	{
		for (const auto& Val : *ExitsArr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWExit Item;
			Obj->TryGetStringField(TEXT("id"), Item.Id);
			Obj->TryGetNumberField(TEXT("x"), Item.X);
			Obj->TryGetNumberField(TEXT("z"), Item.Z);
			Obj->TryGetStringField(TEXT("label"), Item.Label);
			Obj->TryGetStringField(TEXT("leadsTo"), Item.LeadsTo);
			Obj->TryGetBoolField(TEXT("locked"), Item.bLocked);
			OutScene.Exits.Add(Item);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* HeightsArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("heights"), HeightsArr))
	{
		for (const auto& Val : *HeightsArr)
		{
			OutScene.Heights.Add(static_cast<int32>(Val->AsNumber()));
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* SurfacesArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("surfaces"), SurfacesArr))
	{
		for (const auto& Val : *SurfacesArr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWSurfaceTile Item;
			Obj->TryGetNumberField(TEXT("x"), Item.X);
			Obj->TryGetNumberField(TEXT("z"), Item.Z);
			Obj->TryGetStringField(TEXT("type"), Item.Type);
			OutScene.Surfaces.Add(Item);
		}
	}

	const TArray<TSharedPtr<FJsonValue>>* PuzzlesArr = nullptr;
	if (SceneObj->TryGetArrayField(TEXT("puzzles"), PuzzlesArr))
	{
		for (const auto& Val : *PuzzlesArr)
		{
			const TSharedPtr<FJsonObject> Obj = Val->AsObject();
			if (!Obj.IsValid()) continue;
			FIWScenePuzzle Puz;
			Obj->TryGetStringField(TEXT("id"), Puz.Id);
			Obj->TryGetStringField(TEXT("title"), Puz.Title);
			Obj->TryGetStringField(TEXT("archetype"), Puz.Archetype);
			Obj->TryGetStringField(TEXT("status"), Puz.Status);
			Obj->TryGetNumberField(TEXT("hintTierUsed"), Puz.HintTierUsed);

			const TArray<TSharedPtr<FJsonValue>>* HintArr = nullptr;
			if (Obj->TryGetArrayField(TEXT("hintLadder"), HintArr) && HintArr)
			{
				const int32 MaxHints = FMath::Min(HintArr->Num(), FMath::Max(0, Puz.HintTierUsed));
				for (int32 i = 0; i < MaxHints; ++i)
				{
					FString HStr;
					if ((*HintArr)[i]->TryGetString(HStr) && !HStr.IsEmpty()) Puz.Hints.Add(HStr);
				}
			}
			const TArray<TSharedPtr<FJsonValue>>* ClueArr = nullptr;
			if (Obj->TryGetArrayField(TEXT("clues"), ClueArr) && ClueArr)
			{
				for (const auto& Cv : *ClueArr)
				{
					const TSharedPtr<FJsonObject> CObj = Cv->AsObject();
					if (!CObj.IsValid()) continue;
					bool bRev = false;
					CObj->TryGetBoolField(TEXT("revealed"), bRev);
					if (!bRev && !Puz.Status.Equals(TEXT("solved"), ESearchCase::IgnoreCase)) continue;
					FString CTitle, CText;
					CObj->TryGetStringField(TEXT("title"), CTitle);
					CObj->TryGetStringField(TEXT("text"), CText);
					if (!CText.IsEmpty())
					{
						Puz.Clues.Add(CTitle.IsEmpty() ? CText : FString::Printf(TEXT("%s: %s"), *CTitle, *CText));
					}
				}
			}
			if (!Puz.Title.IsEmpty()) OutScene.Puzzles.Add(Puz);
		}
	}
}

void UIWGameBridgeSubsystem::ParseItemObject(const TSharedPtr<FJsonObject>& ItemObj, FIWItem& OutItem)
{
	if (!ItemObj.IsValid()) return;
	ItemObj->TryGetStringField(TEXT("name"), OutItem.Name);
	ItemObj->TryGetNumberField(TEXT("quantity"), OutItem.Quantity);
	ItemObj->TryGetStringField(TEXT("kind"), OutItem.Kind);
	ItemObj->TryGetStringField(TEXT("rarity"), OutItem.Rarity);
	ItemObj->TryGetStringField(TEXT("description"), OutItem.Description);
	ItemObj->TryGetStringField(TEXT("slot"), OutItem.Slot);

	const FString KindL = OutItem.Kind.ToLower();
	const FString NameL = OutItem.Name.ToLower();
	OutItem.bEquipable = !(KindL == TEXT("potion") || KindL == TEXT("scroll") || KindL == TEXT("key") || KindL == TEXT("food") ||
		NameL.Contains(TEXT("potion")) || NameL.Contains(TEXT("draught")) || NameL.Contains(TEXT("ration")) || NameL.Contains(TEXT("key")));

	if (OutItem.bEquipable && OutItem.Slot.IsEmpty())
	{
		if (NameL.Contains(TEXT("shield")) || NameL.Contains(TEXT("buckler")) || NameL.Contains(TEXT("orb")) || NameL.Contains(TEXT("tome")) || NameL.Contains(TEXT("spellbook")))
			OutItem.Slot = TEXT("offHand");
		else if (NameL.Contains(TEXT("helm")) || NameL.Contains(TEXT("hood")) || NameL.Contains(TEXT("circlet")) || NameL.Contains(TEXT("crown")) || NameL.Contains(TEXT("hat")) || NameL.Contains(TEXT("bascinet")) || NameL.Contains(TEXT("cowl")) || NameL.Contains(TEXT("diadem")))
			OutItem.Slot = TEXT("head");
		else if (NameL.Contains(TEXT("plate")) || NameL.Contains(TEXT("mail")) || NameL.Contains(TEXT("cuirass")) || NameL.Contains(TEXT("hauberk")) || NameL.Contains(TEXT("tunic")) || NameL.Contains(TEXT("robe")) || NameL.Contains(TEXT("jerkin")) || NameL.Contains(TEXT("doublet")) || KindL == TEXT("armor"))
			OutItem.Slot = TEXT("armor");
		else if (NameL.Contains(TEXT("ring")) || NameL.Contains(TEXT("amulet")) || NameL.Contains(TEXT("pendant")) || NameL.Contains(TEXT("necklace")) || NameL.Contains(TEXT("cloak")) || NameL.Contains(TEXT("boots")) || NameL.Contains(TEXT("gloves")) || NameL.Contains(TEXT("talisman")))
			OutItem.Slot = TEXT("accessory");
		else
			OutItem.Slot = TEXT("mainHand");
	}

	TArray<FString> BonusParts;
	const TSharedPtr<FJsonObject>* BonusPtr = nullptr;
	if (ItemObj->TryGetObjectField(TEXT("bonuses"), BonusPtr) && BonusPtr && BonusPtr->IsValid())
	{
		auto CheckBonus = [&](const TCHAR* Field, const TCHAR* ShortLabel)
		{
			double V = 0.0;
			if ((*BonusPtr)->TryGetNumberField(Field, V) && FMath::Abs(V) > 0.01)
			{
				const int32 IV = FMath::RoundToInt(V);
				BonusParts.Add(FString::Printf(TEXT("%s%d %s"), IV >= 0 ? TEXT("+") : TEXT(""), IV, ShortLabel));
			}
		};
		CheckBonus(TEXT("defense"), TEXT("DEF"));
		CheckBonus(TEXT("speed"), TEXT("SPD"));
		CheckBonus(TEXT("maxHp"), TEXT("HP"));
		CheckBonus(TEXT("might"), TEXT("MGT"));
		CheckBonus(TEXT("agility"), TEXT("AGI"));
		CheckBonus(TEXT("resilience"), TEXT("RES"));
		CheckBonus(TEXT("intellect"), TEXT("INT"));
		CheckBonus(TEXT("awareness"), TEXT("AWR"));
		CheckBonus(TEXT("presence"), TEXT("PRE"));
	}
	OutItem.BonusSummary = FString::Join(BonusParts, TEXT(" · "));
}

FIWCombatLogEntry UIWGameBridgeSubsystem::ClassifyCombatLogLine(const FString& Line, const FIWRollRecord* OptRoll)
{
	FIWCombatLogEntry Entry;
	Entry.Text = Line;
	const FString L = Line.ToLower();
	if (L.Contains(TEXT("crit")))
	{
		Entry.Badge = TEXT("CRIT");
		Entry.Category = TEXT("damage");
		Entry.AccentHex = TEXT("#fbbf24");
	}
	else if (L.Contains(TEXT("miss")) || L.Contains(TEXT("saved")) || L.Contains(TEXT("resists")))
	{
		Entry.Badge = L.Contains(TEXT("miss")) ? TEXT("MISS") : TEXT("SAVE");
		Entry.Category = TEXT("damage");
		Entry.AccentHex = TEXT("#94a3b8");
	}
	else if (L.Contains(TEXT("heal")) || L.Contains(TEXT("restor")) || L.Contains(TEXT("temp hp")))
	{
		Entry.Badge = TEXT("HEAL");
		Entry.Category = TEXT("damage");
		Entry.AccentHex = TEXT("#34d399");
	}
	else if (L.Contains(TEXT("stunned")) || L.Contains(TEXT("prone")) || L.Contains(TEXT("blinded")) || L.Contains(TEXT("burning")) ||
		L.Contains(TEXT("blessed")) || L.Contains(TEXT("hasted")) || L.Contains(TEXT("slowed")) || L.Contains(TEXT("hidden")) ||
		L.Contains(TEXT("marked")) || L.Contains(TEXT("ward")) || L.Contains(TEXT("rage")))
	{
		Entry.Badge = TEXT("EFFECT");
		Entry.Category = TEXT("status");
		Entry.AccentHex = TEXT("#c084fc");
	}
	else if (L.Contains(TEXT("dmg")) || L.Contains(TEXT("damage")) || L.Contains(TEXT("hit")) || L.Contains(TEXT("strike")) || L.Contains(TEXT("slash")))
	{
		Entry.Badge = TEXT("HIT");
		Entry.Category = TEXT("damage");
		Entry.AccentHex = TEXT("#f87171");
	}
	else
	{
		Entry.Badge = TEXT("TURN");
		Entry.Category = TEXT("status");
		Entry.AccentHex = TEXT("#38bdf8");
	}

	if (OptRoll && OptRoll->Total > 0)
	{
		Entry.RollSummary = FString::Printf(TEXT("d%d=%d %s%d -> %d"),
			OptRoll->Sides, OptRoll->DieResult, OptRoll->Modifier >= 0 ? TEXT("+") : TEXT(""), OptRoll->Modifier, OptRoll->Total);
	}
	return Entry;
}

void UIWGameBridgeSubsystem::ParseEntitiesObject(const TSharedPtr<FJsonObject>& EntitiesObj, TArray<FIWEntity>& OutEntities) const
{
	OutEntities.Empty();
	for (const auto& Pair : EntitiesObj->Values)
	{
		const TSharedPtr<FJsonObject> Obj = Pair.Value->AsObject();
		if (!Obj.IsValid()) continue;
		FIWEntity Ent;
		Ent.Id = Pair.Key;
		Obj->TryGetStringField(TEXT("id"), Ent.Id);
		Obj->TryGetStringField(TEXT("name"), Ent.Name);
		Obj->TryGetStringField(TEXT("faction"), Ent.Faction);
		Obj->TryGetStringField(TEXT("archetype"), Ent.Archetype);
		Obj->TryGetStringField(TEXT("template"), Ent.TemplateName);
		Obj->TryGetStringField(TEXT("race"), Ent.Race);
		Obj->TryGetNumberField(TEXT("x"), Ent.X);
		Obj->TryGetNumberField(TEXT("z"), Ent.Z);
		Obj->TryGetNumberField(TEXT("hp"), Ent.Hp);
		Obj->TryGetNumberField(TEXT("maxHp"), Ent.MaxHp);
		Obj->TryGetNumberField(TEXT("tempHp"), Ent.TempHp);
		Obj->TryGetNumberField(TEXT("defense"), Ent.Defense);
		Obj->TryGetNumberField(TEXT("speed"), Ent.Speed);
		Obj->TryGetNumberField(TEXT("level"), Ent.Level);
		Obj->TryGetNumberField(TEXT("xp"), Ent.Xp);
		FString Disp;
		if (Obj->TryGetStringField(TEXT("disposition"), Disp))
		{
			Ent.bIsHostile = (Disp.ToLower() == TEXT("hostile"));
		}
		const TSharedPtr<FJsonObject>* DsPtr = nullptr;
		if (Obj->TryGetObjectField(TEXT("deathSaves"), DsPtr) && DsPtr && DsPtr->IsValid())
		{
			(*DsPtr)->TryGetNumberField(TEXT("successes"), Ent.DeathSaveSuccesses);
			(*DsPtr)->TryGetNumberField(TEXT("failures"), Ent.DeathSaveFailures);
			(*DsPtr)->TryGetBoolField(TEXT("stabilized"), Ent.bIsStabilized);
			(*DsPtr)->TryGetBoolField(TEXT("dead"), Ent.bIsDead);
		}
		const TSharedPtr<FJsonObject>* UsesPtr = nullptr;
		if (Obj->TryGetObjectField(TEXT("abilityUses"), UsesPtr) && UsesPtr && UsesPtr->IsValid())
		{
			for (const auto& UP : (*UsesPtr)->Values)
			{
				FString AbilKey;
				AbilKey = UP.Key;
				Ent.AbilityUses.Add(AbilKey, static_cast<int32>(UP.Value->AsNumber()));
			}
		}
		const TSharedPtr<FJsonObject>* AttrPtr = nullptr;
		if (Obj->TryGetObjectField(TEXT("attributes"), AttrPtr) && AttrPtr && AttrPtr->IsValid())
		{
			(*AttrPtr)->TryGetNumberField(TEXT("might"), Ent.Might);
			(*AttrPtr)->TryGetNumberField(TEXT("agility"), Ent.Agility);
			(*AttrPtr)->TryGetNumberField(TEXT("resilience"), Ent.Resilience);
			(*AttrPtr)->TryGetNumberField(TEXT("intellect"), Ent.Intellect);
			(*AttrPtr)->TryGetNumberField(TEXT("awareness"), Ent.Awareness);
			(*AttrPtr)->TryGetNumberField(TEXT("presence"), Ent.Presence);
		}
		const TArray<TSharedPtr<FJsonValue>>* CondArr = nullptr;
		if (Obj->TryGetArrayField(TEXT("conditions"), CondArr) && CondArr)
		{
			for (const auto& Cv : *CondArr)
			{
				const TSharedPtr<FJsonObject> CObj = Cv->AsObject();
				FString CName;
				if (CObj.IsValid() && CObj->TryGetStringField(TEXT("name"), CName) && !CName.IsEmpty())
				{
					Ent.Conditions.Add(CName);
				}
			}
		}
		const TArray<TSharedPtr<FJsonValue>>* AbilArr = nullptr;
		if (Obj->TryGetArrayField(TEXT("abilities"), AbilArr) && AbilArr)
		{
			for (const auto& Av : *AbilArr)
			{
				FString AbilId;
				if (Av->TryGetString(AbilId) && !AbilId.IsEmpty())
				{
					Ent.Abilities.Add(AbilId);
				}
			}
		}
		Obj->TryGetStringField(TEXT("color"), Ent.Color);
		Obj->TryGetBoolField(TEXT("isBoss"), Ent.bIsBoss);
		Obj->TryGetBoolField(TEXT("isPlayer"), Ent.bIsPlayer);
		Obj->TryGetBoolField(TEXT("isNpc"), Ent.bIsNpc);
		Obj->TryGetStringField(TEXT("subclass"), Ent.Subclass);
		Obj->TryGetStringField(TEXT("subclassName"), Ent.SubclassName);
		Obj->TryGetStringField(TEXT("origin"), Ent.Origin);
		Obj->TryGetStringField(TEXT("bio"), Ent.Bio);
		Obj->TryGetStringField(TEXT("pronouns"), Ent.Pronouns);

		const TArray<TSharedPtr<FJsonValue>>* FeatsArr = nullptr;
		if (Obj->TryGetArrayField(TEXT("feats"), FeatsArr) && FeatsArr)
		{
			for (const auto& Fv : *FeatsArr)
			{
				FString FStr;
				if (Fv->TryGetString(FStr) && !FStr.IsEmpty()) Ent.Feats.Add(FStr);
			}
		}
		const TArray<TSharedPtr<FJsonValue>>* PassivesArr = nullptr;
		if (Obj->TryGetArrayField(TEXT("passives"), PassivesArr) && PassivesArr)
		{
			for (const auto& Pv : *PassivesArr)
			{
				FString PStr;
				if (Pv->TryGetString(PStr) && !PStr.IsEmpty()) Ent.Passives.Add(PStr);
			}
		}
		const TSharedPtr<FJsonObject>* EquipPtr = nullptr;
		if (Obj->TryGetObjectField(TEXT("equipment"), EquipPtr) && EquipPtr && EquipPtr->IsValid())
		{
			for (const auto& EP : (*EquipPtr)->Values)
			{
				const TSharedPtr<FJsonObject> EItemObj = EP.Value->AsObject();
				if (!EItemObj.IsValid()) continue;
				FString SlotKey;
				SlotKey = EP.Key;
				FIWItem EqItem;
				ParseItemObject(EItemObj, EqItem);
				if (EqItem.Slot.IsEmpty()) EqItem.Slot = SlotKey;
				if (!EqItem.Name.IsEmpty())
				{
					Ent.Equipment.Add(SlotKey, EqItem);
				}
			}
		}
		OutEntities.Add(Ent);
	}
}
