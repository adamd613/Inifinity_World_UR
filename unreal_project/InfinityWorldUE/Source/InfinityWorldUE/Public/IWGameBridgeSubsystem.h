#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "Interfaces/IHttpRequest.h"
#include "IWTypes.h"
#include "IWGameBridgeSubsystem.generated.h"

class UAudioComponent;
class USoundWave;
class UTexture2D;

DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnSceneBlueprintLoaded, const FIWSceneBlueprint&, Blueprint);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnEntitiesUpdated, const TArray<FIWEntity>&, Entities);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnDMNarrationReceived, const FString&, Narration);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnChoicesUpdated, const TArray<FString>&, Choices);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnStatusMessage, const FString&, Status);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnSelectedHeroChanged, const FString&, HeroId);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(FIWOnEntityMoved, const FString&, EntityId, int32, CellX, int32, CellZ);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_FourParams(FIWOnEntityActionTriggered, const FString&, EntityId, const FString&, ActionType, int32, TargetX, int32, TargetZ);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FIWOnHealthChecked, bool, bOk, const FString&, RawResponse);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnDiceRollReceived, const FIWRollRecord&, Roll);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(FIWOnPremiseGenerated, const FString&, Title, const FString&, Text, const FString&, Theme);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_FourParams(FIWOnFloatingTextRequested, int32, CellX, int32, CellZ, const FString&, Text, const FString&, ColorHex);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_FiveParams(FIWOnTacticalQueryUpdated, const TArray<FIWGridPoint>&, ReachableCells, const TArray<FIWGridPoint>&, PathCells, const TArray<FIWGridPoint>&, RangeCells, const TArray<FIWGridPoint>&, AoECells, const FIWTacticalHoverPreview&, HoverPreview);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FIWOnEntityPathMoved, const FString&, EntityId, const TArray<FIWGridPoint>&, PathCells);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FIWOnXpAwarded, int32, XpAmount, const TArray<FString>&, LevelUpReadyIds);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnFleeAssessmentReceived, const FIWFleeAssessment&, Assessment);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnLevelUpOptionsReceived, const FIWLevelUpOptions&, Options);
DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam(FIWOnCombatLogReceived, const FIWCombatLogEntry&, Entry);

/**
 * Cross-platform (Windows & Mac) HTTP/JSON + Audio bridge connecting the
 * Unreal Engine 5 client to the Infinity World Node/TypeScript AI DM & Free TTS Server (http://localhost:8787).
 */
UCLASS()
class INFINITYWORLDUE_API UIWGameBridgeSubsystem : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Bridge")
	FString ServerBaseUrl = TEXT("http://localhost:8787");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Bridge")
	FString CustomGeminiApiKey;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Voice")
	bool bVoiceNarrationEnabled = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Voice")
	FString NarratorVoice = TEXT("onyx");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Audio")
	bool bMusicEnabled = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Audio")
	float MusicVolume = 0.42f;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	FString LastRawGameStateJson;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	FIWSceneBlueprint CurrentScene;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	TArray<FIWEntity> CurrentEntities;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	TArray<FString> CurrentChoices;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	FString LastNarration;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	FString SelectedHeroId;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	bool bIsBusy = false;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Bridge")
	bool bServerHasGeminiKey = false;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	int32 PartyGold = 0;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	int32 PartyInspiration = 1;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	TArray<FIWItem> PartyInventory;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	TArray<FIWQuest> ActiveQuests;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	FIWCombatState CurrentCombat;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Dice")
	FIWRollRecord LastDiceRoll;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	FString LeaderId;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	TArray<FString> ActivePartyIds;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	TArray<FString> CampPartyIds;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|RPG")
	TArray<FIWEntity> CampCompanions;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Journal")
	FIWCampaignArc CampaignArc;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Journal")
	TArray<FIWFactionStanding> Factions;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Journal")
	TArray<FIWRecurringNpc> RecurringNpcs;

	UPROPERTY(BlueprintReadOnly, Category = "InfinityWorld|Combat")
	TArray<FIWCombatLogEntry> CombatLogHistory;

	FString LastSeenRollLogId;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnSceneBlueprintLoaded OnSceneBlueprintLoaded;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnEntitiesUpdated OnEntitiesUpdated;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnDMNarrationReceived OnDMNarrationReceived;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnChoicesUpdated OnChoicesUpdated;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnStatusMessage OnStatusMessage;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnSelectedHeroChanged OnSelectedHeroChanged;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnEntityMoved OnEntityMoved;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnEntityActionTriggered OnEntityActionTriggered;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnHealthChecked OnHealthChecked;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Dice")
	FIWOnDiceRollReceived OnDiceRollReceived;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Bridge")
	FIWOnPremiseGenerated OnPremiseGenerated;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|VFX")
	FIWOnFloatingTextRequested OnFloatingTextRequested;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Tactical")
	FIWOnTacticalQueryUpdated OnTacticalQueryUpdated;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Tactical")
	FIWOnEntityPathMoved OnEntityPathMoved;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|RPG")
	FIWOnXpAwarded OnXpAwarded;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Combat")
	FIWOnFleeAssessmentReceived OnFleeAssessmentReceived;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|RPG")
	FIWOnLevelUpOptionsReceived OnLevelUpOptionsReceived;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Combat")
	FIWOnCombatLogReceived OnCombatLogReceived;

	UPROPERTY(BlueprintReadWrite, Category = "InfinityWorld|Gameplay")
	FString ArmedAbilityId;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void CheckHealth();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void SaveGeminiApiKey(const FString& NewKey);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void ClearGeminiApiKey();

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Bridge")
	bool HasActiveGeminiKey() const;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void StartNewGame(const FString& PayloadJson);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void StartQuickCampaign(const FString& PremiseText = TEXT("You stand before the breached seal of an ancient catacomb. Cold air drifts up from the stone staircase, carrying the scent of ancient incense and dust."));

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void StartCustomCampaign(const FIWHeroCreationSpec& Spec);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void RequestGeneratePremise(const FString& CurrentPrompt, const FString& Style = TEXT("standard"));

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Bridge")
	static FString DetectThemeFromPremiseText(const FString& Text, const FString& Title);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void SendDMAction(const FString& PayloadJson);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	void SendPlayerAction(const FString& ActionText);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	bool LoadSampleCryptOffline();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	bool LoadSceneBlueprintFromFile(const FString& FilePath);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Bridge")
	bool ParseGameStateJson(const FString& JsonString);

	// ── Tactical Gameplay Actions ─────────────────────────────────────────
	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void SelectHero(const FString& EntityId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	bool MoveSelectedHeroToCell(int32 CellX, int32 CellZ);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void AttackEntity(const FIWEntity& Target);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void TalkToEntity(const FIWEntity& Target);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void InteractWithObject(const FIWInteractable& Target);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void TravelThroughExit(const FIWExit& Exit);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void UseClassAbility(const FString& AbilityName);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void AttackNearestEnemy();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void CastSignatureSpell();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void InspectRoom();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void ParleyNearest();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void InteractNearest();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void ShortRestParty();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void LongRestParty();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void TravelToWaypoint(const FString& Theme, const FString& Name, const FString& Description);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void ArchitectCustomRealm(const FString& PromptText);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void GoToCampSanctuary(bool bFleeCombat = false);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void RollSkillCheck(const FString& SkillName, const FString& ActionTemplate);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void UseInventoryItem(const FString& ItemName);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void TriggerLevelUp(const FString& HeroId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|RPG")
	void EquipInventoryItem(const FString& HeroId, const FString& ItemName, const FString& Slot = TEXT(""));

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|RPG")
	void UnequipHeroSlot(const FString& HeroId, const FString& Slot);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|RPG")
	void RequestLevelUpOptions(const FString& HeroId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|RPG")
	void ConfirmHeroLevelUp(const FString& HeroId, const FString& SubclassId, const TMap<FString, int32>& AttributeBoosts, const FString& FeatId, const FString& UnlockedAbilityId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Camp")
	void SwapCampCompanion(const FString& BenchActiveId, const FString& ActivateCampId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Camp")
	void SendHeroToCamp(const FString& MemberId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Camp")
	void BringCampCompanionToParty(const FString& CampId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Camp")
	void DismissCompanion(const FString& MemberId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Camp")
	void SetPartyMemberGroup(const FString& MemberId, const FString& Group);

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|RPG")
	static int32 GetXpThresholdForLevel(int32 Level);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void EndCombatTurn();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void ToggleTurnBasedMode();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void LeaveCampSanctuary();

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Gameplay")
	bool IsCombatActive() const { return CurrentCombat.bActive; }

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Tactical")
	void RequestTacticalQuery(int32 CellX, int32 CellZ);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Tactical")
	void ArmAbility(const FString& AbilityId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Tactical")
	void ClearArmedAbility();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Dice")
	void SpendInspirationReroll();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Combat")
	void RequestFleeAssessment();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Combat")
	void ConfirmFleeCombat(const FString& Destination);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Interact")
	void ExecuteQuickInteract(const FIWQuickInteractContext& Ctx, const FString& ActionId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	bool SaveCampaignSlot(int32 SlotIndex);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	bool LoadCampaignSlot(int32 SlotIndex);

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Saves")
	FString GetSaveSlotSummary(int32 SlotIndex) const;

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Saves")
	bool HasAnySaveSlot() const;

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Saves")
	int32 CountSaveSlots() const;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	TArray<FIWSavedPremise> LoadSavedPremises() const;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	void SaveCustomPremise(const FIWSavedPremise& Premise);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	void DeleteCustomPremise(const FString& PremiseId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	TArray<FIWHeroCreationSpec> LoadVaultHeroes() const;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	void SaveHeroToVault(const FIWHeroCreationSpec& Hero);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Saves")
	void DeleteVaultHero(const FString& HeroId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Voice")
	void RequestNarrationAudio(const FString& Text);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Voice")
	void StopNarrationAudio();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Audio")
	void PlayMusicTrack(const FString& TrackKey);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Audio")
	void UpdateMusicForCurrentScene(bool bInCombat = false);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Audio")
	void SetMusicEnabled(bool bEnabled);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Audio")
	void PlaySfx(const FString& SfxKey, float VolumeMultiplier = 0.85f);

	const FIWEntity* FindEntityById(const FString& EntityId) const;
	const FIWEntity* FindAnyRosterEntityById(const FString& EntityId) const;
	FString GetSelectedHeroName() const;
	UTexture2D* GetOrLoadPortraitForEntity(const FIWEntity& Ent);
	UTexture2D* GetOrLoadPortraitByArchetype(const FString& Archetype);
	UTexture2D* LoadUiTexture(const FString& AssetName);
	static FString CleanDisplayMarkdown(const FString& RawText);

private:
	UPROPERTY(Transient)
	TObjectPtr<UAudioComponent> ActiveNarratorAudio = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAudioComponent> ActiveMusicAudio = nullptr;

	FString CurrentMusicTrackKey;

	UPROPERTY(Transient)
	TMap<FString, TObjectPtr<UTexture2D>> PortraitTextureCache;

	UPROPERTY(Transient)
	TMap<FString, TObjectPtr<USoundWave>> SfxCache;

	UFUNCTION()
	void HandleNarratorAudioFinished();

	UPROPERTY(Transient)
	TArray<FIWGridPoint> LastTacticalPath;

	bool bTacticalQueryInFlight = false;
	int32 PendingQueryX = -1;
	int32 PendingQueryZ = -1;

	void EnsureSelectedHeroValid();
	bool IsCellWalkable(int32 CellX, int32 CellZ) const;
	void PatchEntityCoordinatesInRawJson(const FString& EntityId, int32 CellX, int32 CellZ);
	void SendJsonPost(const FString& Endpoint, const FString& PayloadJson, bool bIsChatResponse);
	void SendUeAction(const FString& ActionName, TSharedPtr<class FJsonObject> ExtraParams = nullptr, bool bSpeakNarration = false, const FString& PendingChatFollowUpPrompt = TEXT(""));
	void ProcessUeEngineResponse(const TSharedPtr<class FJsonObject>& RootObj, bool bSpeakNarration);
	void ParseSceneObject(const TSharedPtr<class FJsonObject>& SceneObj, FIWSceneBlueprint& OutScene) const;
	void ParseEntitiesObject(const TSharedPtr<class FJsonObject>& EntitiesObj, TArray<FIWEntity>& OutEntities) const;
	static void ParseItemObject(const TSharedPtr<class FJsonObject>& ItemObj, FIWItem& OutItem);
	static FIWCombatLogEntry ClassifyCombatLogLine(const FString& Line, const FIWRollRecord* OptRoll = nullptr);
	static FString SanitizeForSpeech(const FString& RawText);
};
