#pragma once

#include "CoreMinimal.h"
#include "Engine/DataTable.h"
#include "IWTypes.generated.h"

class UStaticMesh;
class USkeletalMesh;
class UMaterialInterface;
class UNiagaraSystem;
class UTexture2D;
class UAnimInstance;

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWGridPoint
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Grid")
	int32 X = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Grid")
	int32 Z = 0;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWObstacle
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Type = TEXT("rock");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 X = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 Z = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 W = 1;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 D = 1;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	float H = 1.5f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	float Rot = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString WallStyle;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWSurfaceTile
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 X = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 Z = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Type = TEXT("water");
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWSceneLight
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	float X = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	float Z = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	float Y = 1.8f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Color = TEXT("#ff9b42");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	float Intensity = 2.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Kind = TEXT("torch");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	bool bPulse = true;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWInteractable
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Type = TEXT("chest");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 X = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 Z = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Description;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString State = TEXT("closed");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	bool bHidden = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	float Rot = 0.0f;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWExit
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 X = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 Z = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Label;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString LeadsTo;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	bool bLocked = false;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWItem
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	int32 Quantity = 1;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	FString Kind = TEXT("misc");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	FString Rarity = TEXT("common");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	FString Description;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	FString Slot;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	FString BonusSummary;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Inventory")
	bool bEquipable = false;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWEntity
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Faction = TEXT("party");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Archetype;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString TemplateName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Race = TEXT("human");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 X = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Z = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Hp = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 MaxHp = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Defense = 12;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Speed = 6;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Level = 1;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Xp = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Might = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Agility = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Resilience = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Intellect = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Awareness = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 Presence = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	TArray<FString> Conditions;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	TArray<FString> Abilities;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Color = TEXT("#d4af37");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bIsBoss = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bIsPlayer = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bIsNpc = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 TempHp = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bIsHostile = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 DeathSaveSuccesses = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 DeathSaveFailures = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bIsDead = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bIsStabilized = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	TMap<FString, int32> AbilityUses;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Subclass;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString SubclassName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Origin;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Bio;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString Pronouns;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	TArray<FString> Feats;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	TArray<FString> Passives;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	TMap<FString, FIWItem> Equipment;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 ApprovalScore = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString ApprovalTier = TEXT("Neutral");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString ApprovalReason;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bInCampRoster = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bIsLeader = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	FString PartyGroup = TEXT("group1");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	bool bCanLevelUp = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Entity")
	int32 XpToNextLevel = 100;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWScenePuzzle
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Puzzle")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Puzzle")
	FString Title;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Puzzle")
	FString Archetype;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Puzzle")
	FString Status = TEXT("unsolved");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Puzzle")
	int32 HintTierUsed = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Puzzle")
	TArray<FString> Hints;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Puzzle")
	TArray<FString> Clues;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWSceneAmbient
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString SkyColor = TEXT("#0b0c14");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString GroundColor = TEXT("#1c1b22");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString FogColor = TEXT("#161822");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	float FogDensity = 0.025f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString SunColor = TEXT("#a8b4d8");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	float SunIntensity = 1.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString TimeOfDay = TEXT("night");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString FogLevel = TEXT("misty");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString SkyPreset = TEXT("auto");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString Weather = TEXT("none");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Ambient")
	FString LandmarkVista = TEXT("auto");
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWSceneBlueprint
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Description;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString Theme = TEXT("crypt");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 Width = 20;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	int32 Depth = 20;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FString FloorColor = TEXT("#23252d");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	FIWSceneAmbient Ambient;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<FIWObstacle> Obstacles;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<FIWInteractable> Interactables;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<FIWSceneLight> Lights;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<FIWGridPoint> PartySpawns;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<FIWExit> Exits;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<int32> Heights;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<FIWSurfaceTile> Surfaces;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	bool bIsCamp = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scene")
	TArray<FIWScenePuzzle> Puzzles;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWHeroCreationSpec
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString HeroId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString HeroName = TEXT("Brannoc Ironvow");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString Pronouns = TEXT("they/them");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString Archetype = TEXT("vanguard");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString Race = TEXT("human");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString Origin = TEXT("exiled_noble");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString Bio = TEXT("A disgraced heir seeking redemption in the uncharted rifts.");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	TArray<FString> Traits;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	int32 Might = 14;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	int32 Agility = 12;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	int32 Resilience = 14;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	int32 Intellect = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	int32 Awareness = 11;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	int32 Presence = 11;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString ArmorTheme = TEXT("medieval");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString BodyType = TEXT("average");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString WeaponStyle = TEXT("sword_shield");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString Headgear = TEXT("none");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	int32 StartingLevel = 1;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString PremiseTitle = TEXT("The Sunken Crypt of Ash");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString PremiseTheme = TEXT("premise_driven");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Hero")
	FString PremiseText = TEXT("You stand before the breached seal of an ancient catacomb. Cold air drifts up from the stone staircase, carrying the scent of ancient incense and dust.");
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWSavedPremise
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Premise")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Premise")
	FString Title;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Premise")
	FString Theme = TEXT("premise_driven");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Premise")
	FString Text;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Premise")
	int32 StartingLevel = 1;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWQuest
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	FString Title;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	FString Status = TEXT("active");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	FString Note;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	FString Description;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	FString Category = TEXT("main");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	FString Location;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	FString Result;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	TArray<FString> Objectives;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Quests")
	TArray<FString> History;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWCampaignBeat
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Title;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Status = TEXT("resolved");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString ResolvedNote;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWWorldConsequence
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Summary;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString SceneName;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWCampaignArc
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	int32 Act = 1;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Title;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString OverarchingThreat;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	TArray<FIWCampaignBeat> Beats;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	TArray<FIWWorldConsequence> WorldConsequences;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWFactionStanding
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	int32 Reputation = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Tier = TEXT("Neutral");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString LatestNote;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWRecurringNpc
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Role;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString LastSeenScene;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Attitude = TEXT("neutral");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	FString Summary;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Journal")
	bool bAlive = true;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWLevelUpSubclassOption
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString Tagline;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString PassiveName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString PassiveDesc;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString NextUnlockTitle;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString NextUnlockDesc;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString NextUnlockAbilityId;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWLevelUpFeatOption
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString Id;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString Name;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString EffectSummary;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString Description;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWLevelUpOptions
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	bool bValid = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString HeroId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString HeroName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString Archetype;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	int32 CurrentLevel = 1;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	int32 NextLevel = 2;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	int32 CurrentMaxHp = 12;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	int32 BaseNextMaxHp = 18;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	bool bNeedsSubclass = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString CurrentSubclassId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString CurrentSubclassName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	TArray<FIWLevelUpSubclassOption> Subclasses;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	TArray<FIWLevelUpFeatOption> Feats;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString ClassUnlockTitle;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString ClassUnlockDesc;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|LevelUp")
	FString ClassUnlockAbilityId;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWCombatLogEntry
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString Badge = TEXT("TURN");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString Text;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString Category = TEXT("info");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString AccentHex = TEXT("#38bdf8");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString RollSummary;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWCombatState
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bActive = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	int32 Round = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	int32 TurnIndex = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	TArray<FString> Order;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bActionAvailable = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bBonusAvailable = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bReactionAvailable = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	int32 MovementLeft = 0;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWFloatingTextEvent
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	int32 X = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	int32 Z = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	FString Text;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	FString ColorHex = TEXT("#ffffff");
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWActionAnimEvent
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	FString EntityId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	FString ActionType;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	int32 TargetX = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|VFX")
	int32 TargetZ = 0;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWTacticalHoverPreview
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	bool bValid = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	FString TargetEntityId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	FString TargetName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	FString AbilityName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	int32 HitChancePct = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	FString EstimatedDamage;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	FString Mode;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	bool bInRange = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	bool bBlocked = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	FString BlockedReason;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	TArray<FString> Tags;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	int32 DistFt = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	FString SurfaceWarning;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	int32 CellX = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Tactical")
	int32 CellZ = 0;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWFleeAssessment
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bValid = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bCanFlee = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bIsActorsTurn = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bHasAction = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bIsDisengaged = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	int32 AdjacentFoeCount = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	int32 LivingFoeCount = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	int32 EscapeDc = 12;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	bool bHasAdvantage = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString DcBreakdown;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString PreviousSceneName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Combat")
	FString Reason;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWQuickInteractContext
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	bool bValid = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	FString Kind;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	FString TargetId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	FString Title;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	FString Subtitle;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	int32 CellX = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	int32 CellZ = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	FString InteractableType;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	FString InteractableState;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Interact")
	int32 TrapDC = 12;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWRollRecord
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	FString Kind = TEXT("check");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	FString Label;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	FString ActorName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	int32 DieResult = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	int32 Sides = 20;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	int32 Modifier = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	int32 Total = 10;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	int32 DC = 0;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	bool bHasDC = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	bool bSuccess = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Dice")
	bool bCritical = false;
};

// ───────────────────────────────────────────────────────────────────────────
// DataTable Row Structs (Free Pre-Made Fab Assets + Review-Gated Nano Banana)
// ───────────────────────────────────────────────────────────────────────────

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWThemeAssetRow : public FTableRowBase
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	TSoftObjectPtr<UStaticMesh> FloorMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	TSoftObjectPtr<UStaticMesh> WallMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	TSoftObjectPtr<UMaterialInterface> GroundMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	FLinearColor PostProcessTint = FLinearColor(0.85f, 0.88f, 0.96f, 1.0f);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	FLinearColor FogColor = FLinearColor(0.06f, 0.07f, 0.10f, 1.0f);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	FLinearColor AmbientLightTint = FLinearColor(0.55f, 0.62f, 0.78f, 1.0f);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	FString DefaultSkyPreset = TEXT("moonlit_night");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Theme")
	FString FabSourceNote;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWObstacleAssetRow : public FTableRowBase
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Obstacle")
	TSoftObjectPtr<UStaticMesh> StaticMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Obstacle")
	float ScaleMultiplier = 1.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Obstacle")
	float ZOffsetCm = 0.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Obstacle")
	FString FabSourceNote;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWCharacterAssetRow : public FTableRowBase
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	FString CharacterId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	FString DisplayName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	FString Archetype;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	FString Race = TEXT("human");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	TSoftObjectPtr<USkeletalMesh> SkeletalMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	TSoftClassPtr<UAnimInstance> AnimBlueprint;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	TSoftObjectPtr<UTexture2D> PortraitTexture;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	FString ReviewStatus = TEXT("pending_review");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Character")
	FString ConceptArtPath;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWCreatureAssetRow : public FTableRowBase
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Creature")
	FString CreatureTemplateId;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Creature")
	FString DisplayName;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Creature")
	TSoftObjectPtr<USkeletalMesh> SkeletalMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Creature")
	float ScaleMultiplier = 1.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Creature")
	FString ReviewStatus = TEXT("pending_review");

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Creature")
	FString ConceptArtPath;
};

USTRUCT(BlueprintType)
struct INFINITYWORLDUE_API FIWSurfaceVFXRow : public FTableRowBase
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Surface")
	FString SurfaceType;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Surface")
	TSoftObjectPtr<UNiagaraSystem> NiagaraSystem;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Surface")
	TSoftObjectPtr<UMaterialInterface> DecalMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Surface")
	FLinearColor ColorTint = FLinearColor::White;
};
