#pragma once

#include "CoreMinimal.h"
#include "IWTypes.h"
#include "Widgets/SCompoundWidget.h"
#include "Widgets/DeclarativeSyntaxSupport.h"
#include "Styling/SlateTypes.h"
#include "Brushes/SlateRoundedBoxBrush.h"
#include "Brushes/SlateColorBrush.h"
#include "Fonts/CompositeFont.h"

class UIWGameBridgeSubsystem;
class SIWD20DieWidget;
class SVerticalBox;
class SScrollBox;
class SHorizontalBox;
class SWrapBox;
class SEditableTextBox;
class SMultiLineEditableTextBox;
class STextBlock;
class SBorder;
class SButton;
class SImage;
class SWidget;
struct FSlateBrush;

enum class EIWHudMode : uint8
{
	Landing,
	ForgeAdventure,
	CharacterCreator,
	HeroVault,
	SavedGames,
	RulesCodex,
	ApiKeySetup,
	WorldMap,
	CampSanctuary,
	Playing
};

struct FIWHudLogEntry
{
	FString Speaker;
	FString Message;
	FLinearColor Color;
	FString Category;
};

enum class EIWCreatorTab : uint8
{
	Class,
	Race,
	Origin,
	Traits,
	Attributes,
	Appearance
};

enum class EIWDrawerTab : uint8
{
	None,
	Character,
	Inventory,
	Quests,
	Saves
};

enum class EIWJournalSubTab : uint8
{
	Quests,
	LoreNpcs,
	Factions,
	Puzzles
};

/**
 * Cross-platform (Windows & Mac) Baldur's Gate 3-style obsidian-and-gold Slate UI:
 * 1) Orbiting 3D Arena Landing Screen
 * 2) 2-Column Live-Portrait Hero & Realm Creator
 * 3) Compact Tactical Battlemap HUD with AI DM Log & Hotbar
 */
class INFINITYWORLDUE_API SIWGameHudWidget : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SIWGameHudWidget) {}
		SLATE_ARGUMENT(TWeakObjectPtr<UIWGameBridgeSubsystem>, Bridge)
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs);
	virtual void Tick(const FGeometry& AllottedGeometry, const double InCurrentTime, const float InDeltaTime) override;
	void RefreshAll();
	void AppendLogEntry(const FString& Speaker, const FString& Message, const FLinearColor& Color);
	void SetStatusBanner(const FString& StatusText);
	void SetHealthStatus(bool bOnline);
	void ShowDiceRollBanner(const FIWRollRecord& Roll);
	void HandlePremiseGenerated(const FString& Title, const FString& Text, const FString& Theme);
	void SetHudMode(EIWHudMode NewMode);
	bool IsCreatorOpen() const { return CurrentMode != EIWHudMode::Playing; }
	bool IsGameplayHudActive() const { return CurrentMode == EIWHudMode::Playing; }
	void UpdateTacticalHover(const FIWTacticalHoverPreview& Preview);
	void ShowQuickInteractPopover(const FIWQuickInteractContext& Ctx);
	void HideQuickInteractPopover();
	void ShowXpToast(int32 XpAmount, const TArray<FString>& LevelUpReadyIds);
	void ShowFleeModal(const FIWFleeAssessment& Assessment);
	void ShowLevelUpModal(const FIWLevelUpOptions& Options);
	void AppendCombatLogEntry(const FIWCombatLogEntry& Entry);
	void ToggleCombatLog(bool bForceOpen = false);
	void SetJournalSubTab(EIWJournalSubTab SubTab);
	void ToggleDrawerTab(EIWDrawerTab Tab);
	void ToggleWorldMap();
	void ToggleCamp();
	void ToggleSkillsDrawer();
	void CloseActiveOverlayOrDrawer();
	bool IsTextInputFocused() const;

private:
	TWeakObjectPtr<UIWGameBridgeSubsystem> BridgeWeak;
	TMap<FString, TSharedPtr<FSlateBrush>> PortraitBrushes;

	// Persistent Dark-Fantasy Slate Brushes & Styles (never stack-local)
	TSharedPtr<FSlateRoundedBoxBrush> ObsidianPanelBrush;
	TSharedPtr<FSlateRoundedBoxBrush> LandingCardBrush;
	TSharedPtr<FSlateRoundedBoxBrush> CardNormalBrush;
	TSharedPtr<FSlateRoundedBoxBrush> CardSelectedBrush;
	TSharedPtr<FSlateRoundedBoxBrush> PortraitFrameBrush;
	TSharedPtr<FSlateRoundedBoxBrush> InputBgBrush;
	TSharedPtr<FSlateColorBrush> DimBackdropBrush;
	TSharedPtr<FSlateRoundedBoxBrush> GoldBtnNormBrush;
	TSharedPtr<FSlateRoundedBoxBrush> GoldBtnHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> GoldBtnPressBrush;
	TSharedPtr<FSlateRoundedBoxBrush> PillNormBrush;
	TSharedPtr<FSlateRoundedBoxBrush> PillNormHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> PillSelBrush;
	TSharedPtr<FSlateRoundedBoxBrush> PillSelHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> GhostBtnBrush;
	TSharedPtr<FSlateRoundedBoxBrush> GhostBtnHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> CrimsonBtnNormBrush;
	TSharedPtr<FSlateRoundedBoxBrush> CrimsonBtnHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> ArcaneBtnNormBrush;
	TSharedPtr<FSlateRoundedBoxBrush> ArcaneBtnHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> EmeraldBtnNormBrush;
	TSharedPtr<FSlateRoundedBoxBrush> EmeraldBtnHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> VioletBtnNormBrush;
	TSharedPtr<FSlateRoundedBoxBrush> VioletBtnHoverBrush;
	TSharedPtr<FSlateRoundedBoxBrush> ThreatCardBrush;
	TSharedPtr<FSlateRoundedBoxBrush> ShrineBackdropBrush;
	TSharedPtr<FSlateColorBrush> SoftVeilBrush;
	TSharedPtr<FSlateColorBrush> LandingVeilBrush;
	TSharedPtr<FSlateColorBrush> GoldLineBrush;
	TSharedPtr<FSlateColorBrush> EmberLineBrush;
	TSharedPtr<FSlateBrush> CrestBrush;

	TSharedPtr<const FCompositeFont> CinzelBoldFont;
	TSharedPtr<const FCompositeFont> CinzelRegularFont;

	FButtonStyle PrimaryGoldButtonStyle;
	FButtonStyle PillNormalButtonStyle;
	FButtonStyle PillSelectedButtonStyle;
	FButtonStyle GhostButtonStyle;
	FButtonStyle CrimsonActionButtonStyle;
	FButtonStyle ArcaneActionButtonStyle;
	FButtonStyle EmeraldActionButtonStyle;
	FButtonStyle VioletActionButtonStyle;
	FButtonStyle CardButtonStyle;
	FEditableTextBoxStyle DarkInputStyle;

	EIWHudMode CurrentMode = EIWHudMode::Landing;
	EIWHudMode PreviousModeBeforeCreator = EIWHudMode::Landing;

	// Top-level mode containers
	TSharedPtr<SWidget> LandingRoot;
	TSharedPtr<SWidget> ForgeAdventureRoot;
	TSharedPtr<SWidget> CreatorRoot;
	TSharedPtr<SWidget> HeroVaultRoot;
	TSharedPtr<SWidget> SavedGamesRoot;
	TSharedPtr<SWidget> RulesCodexRoot;
	TSharedPtr<SWidget> ApiKeyRoot;
	TSharedPtr<SWidget> WorldMapRoot;
	TSharedPtr<SWidget> CampSanctuaryRoot;
	TSharedPtr<SWidget> PlayingRoot;

	// Landing widgets
	TSharedPtr<STextBlock> LandingHealthText;
	TSharedPtr<STextBlock> LandingVoiceText;
	TSharedPtr<STextBlock> LandingMusicText;
	TSharedPtr<STextBlock> LandingApiKeyBtnText;
	TSharedPtr<STextBlock> LandingSavedCountText;
	TSharedPtr<STextBlock> LandingVaultCountText;
	TSharedPtr<STextBlock> LandingContinueSummaryText;
	TSharedPtr<SButton> ContinueSaveBtn;

	// Forge Adventure Modal widgets
	FString ActiveSavedPremiseId;
	FString SelectedVaultChampionId;
	TSharedPtr<SWrapBox> ForgeSavedPromptsBox;
	TSharedPtr<SMultiLineEditableTextBox> ForgePremiseInput;
	TSharedPtr<SEditableTextBox> ForgeTitleInput;
	TSharedPtr<STextBlock> ForgeDmSensesText;
	TSharedPtr<STextBlock> ForgeLevelDescText;
	TSharedPtr<SWrapBox> ForgeVaultChampionsBox;
	TSharedPtr<STextBlock> ForgeEmbarkBtnText;
	TMap<int32, TSharedPtr<SButton>> ForgeLevelButtons;

	// Hero Vault & Saved Games Modal boxes
	TSharedPtr<SVerticalBox> HeroVaultListBox;
	TSharedPtr<SVerticalBox> SavedGamesListBox;

	// API Key Onboarding Modal widgets
	TSharedPtr<SEditableTextBox> ModalApiKeyInput;
	TSharedPtr<STextBlock> ModalApiKeyStatusText;

	// Initiative Tracker Bar & d20 Dice Banner widgets
	TSharedPtr<SWidget> InitiativeBarBox;
	TSharedPtr<SHorizontalBox> InitiativeOrderRow;
	TSharedPtr<STextBlock> InitiativeRoundText;
	TSharedPtr<STextBlock> InitiativeActionStateText;

	TSharedPtr<SWidget> DiceBannerRoot;
	TSharedPtr<SIWD20DieWidget> DiceDieWidget;
	TSharedPtr<STextBlock> DiceTitleText;
	TSharedPtr<STextBlock> DiceTotalText;
	TSharedPtr<STextBlock> DiceBreakdownText;
	TSharedPtr<STextBlock> DiceOutcomeText;
	TSharedPtr<SButton> DiceInspirationBtn;
	TSharedPtr<STextBlock> DiceInspirationBtnText;
	TSharedPtr<SButton> DiceContinueBtn;
	FIWRollRecord ActiveDiceRoll;
	bool bDiceRollAnimating = false;
	float DiceAnimElapsedSec = 0.0f;
	float DiceAnimDurationSec = 0.95f;
	float DiceNextFaceSwapSec = 0.0f;
	int32 DiceDisplayedFace = 20;
	float DiceImpactPopSec = 0.0f;
	float DiceBannerRemainingSec = 0.0f;

	// Phase 2 Tactical Hover HUD, Quick-Interact Popover, XP Toast, Flee Modal
	TSharedPtr<SBorder> TacticalHoverBox;
	TSharedPtr<STextBlock> TacticalHoverTitleText;
	TSharedPtr<STextBlock> TacticalHoverPctText;
	TSharedPtr<STextBlock> TacticalHoverSubText;
	TSharedPtr<STextBlock> TacticalHoverTagsText;

	TSharedPtr<SBorder> QuickInteractRoot;
	TSharedPtr<STextBlock> QuickInteractTitleText;
	TSharedPtr<STextBlock> QuickInteractSubtitleText;
	TSharedPtr<SVerticalBox> QuickInteractActionsBox;
	FIWQuickInteractContext ActiveQuickInteractCtx;

	TSharedPtr<SBorder> XpToastRoot;
	TSharedPtr<STextBlock> XpToastTitleText;
	TSharedPtr<SButton> XpLevelUpActionBtn;
	FString PendingLevelUpHeroId;
	float XpToastRemainingSec = 0.0f;

	TSharedPtr<SBorder> FleeModalRoot;
	TSharedPtr<STextBlock> FleeHeaderMetaText;
	TSharedPtr<STextBlock> FleeStatusText;
	TSharedPtr<STextBlock> FleeBreakdownText;
	TSharedPtr<SButton> FleeConfirmBtn;
	FIWFleeAssessment ActiveFleeAssessment;

	// Phase 3 Interactive Level-Up Wizard Modal
	TSharedPtr<SBorder> LevelUpModalRoot;
	TSharedPtr<STextBlock> LevelUpHeaderText;
	TSharedPtr<STextBlock> LevelUpPreviewStatsText;
	TSharedPtr<SVerticalBox> LevelUpBodyBox;
	TSharedPtr<SButton> LevelUpConfirmBtn;
	FIWLevelUpOptions ActiveLevelUpOptions;
	FString LevelUpSelectedSubclassId;
	bool bLevelUpUseFeat = false;
	FString LevelUpSelectedFeatId;
	TMap<FString, int32> LevelUpAttrBoosts;
	int32 LevelUpPointsRemaining = 2;

	// Phase 3 Separate Collapsible Combat Log Panel
	bool bCombatLogOpen = false;
	bool bWasCombatActiveLastRefresh = false;
	FString ActiveCombatLogFilter = TEXT("all");
	TSharedPtr<SButton> CombatLogCollapsedBtn;
	TSharedPtr<STextBlock> CombatLogCollapsedText;
	TSharedPtr<SBorder> CombatLogExpandedRoot;
	TSharedPtr<STextBlock> CombatLogRoundText;
	TSharedPtr<SButton> CombatLogFilterAllBtn;
	TSharedPtr<SButton> CombatLogFilterDamageBtn;
	TSharedPtr<SButton> CombatLogFilterStatusBtn;
	TSharedPtr<SScrollBox> CombatLogScrollBox;

	// Right-Side Obsidian RPG Drawer widgets
	EIWDrawerTab ActiveDrawerTab = EIWDrawerTab::None;
	EIWJournalSubTab ActiveJournalTab = EIWJournalSubTab::Quests;
	FString ActiveEquipPickerSlot;
	TSharedPtr<SWidget> DrawerRoot;
	TSharedPtr<STextBlock> DrawerTitleText;
	TSharedPtr<SVerticalBox> DrawerContentBox;
	TSharedPtr<SButton> SheetTabBtn;
	TSharedPtr<SButton> BagTabBtn;
	TSharedPtr<SButton> QuestsTabBtn;
	TSharedPtr<SButton> SavesTabBtn;

	// Playing HUD widgets
	TSharedPtr<STextBlock> SceneTitleText;
	TSharedPtr<STextBlock> StatusBannerText;
	TSharedPtr<STextBlock> VoiceToggleText;
	TSharedPtr<STextBlock> MusicToggleText;
	TSharedPtr<STextBlock> PartyResourceHeaderText;
	TSharedPtr<SButton> TopCampBtn;
	TSharedPtr<STextBlock> TopCampBtnText;
	TSharedPtr<SButton> TurnBasedToggleBtn;
	TSharedPtr<STextBlock> TurnBasedToggleText;
	TSharedPtr<STextBlock> ActionEconomyBarText;
	TSharedPtr<SWidget> FleeCombatBtn;
	TSharedPtr<SImage> ActiveHeroPortraitImage;
	TSharedPtr<STextBlock> ActiveHeroNameText;
	TSharedPtr<STextBlock> ActiveHeroMetaText;
	TSharedPtr<STextBlock> ActionPipText;
	TSharedPtr<STextBlock> BonusPipText;
	TSharedPtr<STextBlock> MovePipText;
	TSharedPtr<SWidget> BottomEndTurnBtn;
	TSharedPtr<SVerticalBox> PartyListBox;
	TSharedPtr<SScrollBox> LogScrollBox;
	TSharedPtr<SButton> LogFilterAllBtn;
	TSharedPtr<SButton> LogFilterStoryBtn;
	TSharedPtr<SButton> LogFilterCombatBtn;
	TArray<FIWHudLogEntry> StoredLogEntries;
	FString ActiveLogFilter = TEXT("all");
	TSharedPtr<SHorizontalBox> ChoicesRowBox;
	TSharedPtr<SHorizontalBox> ClassAbilitiesRowBox;
	TSharedPtr<SEditableTextBox> ActionInputBox;

	// 17-Skill d20 Roll Drawer & WorldMap / Camp Sanctuary widgets
	TSharedPtr<SButton> SkillsToggleBtn;
	TSharedPtr<SBorder> SkillsDrawerRoot;
	TSharedPtr<SVerticalBox> SkillsDrawerListBox;
	TSharedPtr<SButton> SkillCatAllBtn;
	TSharedPtr<SButton> SkillCatSocialBtn;
	TSharedPtr<SButton> SkillCatExploreBtn;
	TSharedPtr<SButton> SkillCatPhysicalBtn;
	TSharedPtr<SButton> SkillCatLoreBtn;
	bool bSkillsDrawerOpen = false;
	FString ActiveSkillCategory = TEXT("all");
	TSharedPtr<SEditableTextBox> WorldMapCustomRealmInput;
	TSharedPtr<SVerticalBox> WorldMapListBox;
	TSharedPtr<STextBlock> CampStatusText;
	TSharedPtr<SVerticalBox> CampRosterListBox;
	FString SelectedBenchMemberId;
	FString ConfirmKickMemberId;

	// 2-Column 6-Tab Character & Realm Creator widgets
	FIWHeroCreationSpec DraftSpec;
	EIWCreatorTab ActiveCreatorTab = EIWCreatorTab::Class;
	int32 CreatorPointsRemaining = 4;
	TSharedPtr<SImage> CreatorPortraitImage;
	TSharedPtr<FSlateBrush> CreatorPortraitBrush;
	TSharedPtr<STextBlock> CreatorHeroPreviewNameText;
	TSharedPtr<STextBlock> CreatorBuildPreviewText;
	TSharedPtr<STextBlock> CreatorClassDescText;
	TSharedPtr<STextBlock> CreatorStatsSummaryText;
	TSharedPtr<STextBlock> CreatorRealmBadgeText;
	TSharedPtr<STextBlock> CreatorPremiseSummaryText;
	TSharedPtr<SVerticalBox> CreatorTabContentBox;
	TMap<EIWCreatorTab, TSharedPtr<SButton>> CreatorTabButtons;
	TSharedPtr<SEditableTextBox> HeroNameInput;
	TSharedPtr<SMultiLineEditableTextBox> BioInput;
	TSharedPtr<SMultiLineEditableTextBox> PremiseTextInput;
	TSharedPtr<SEditableTextBox> ApiKeyInput;

	TMap<FString, TSharedPtr<SButton>> ClassButtons;
	TMap<FString, TSharedPtr<SButton>> RaceButtons;
	TMap<FString, TSharedPtr<SButton>> OriginButtons;
	TMap<FString, TSharedPtr<SButton>> RealmButtons;

	void InitTheme();
	FSlateFontInfo MakeTitleFont(int32 Size, bool bOutline = true) const;
	FSlateFontInfo MakeSerifFont(int32 Size) const;
	static FString FormatDisplayLabel(const FString& Raw);
	static FString GetArchetypeBlurb(const FString& Archetype);
	static void GetBaseAttributesForClass(const FString& Archetype, int32 OutAttrs[6]);
	static void GetRacialBonuses(const FString& Race, int32 OutBonuses[6]);
	void ComputeFinalAttributes(int32 OutFinal[6]) const;
	void ResetAttributesForClass(const FString& Archetype);
	TSharedPtr<FSlateBrush> GetOrCreateBrushForEntity(const FIWEntity& Ent);
	void RefreshCreatorVisuals();
	void RebuildCreatorTabContent();
	void RebuildForgeContents();
	void RebuildHeroVaultContents();
	void RebuildSavedGamesContents();
	void RefreshInitiativeBar();
	void RefreshDrawerContents();
	void RebuildLogScrollBox();
	void RebuildSkillsDrawer();
	void RebuildWorldMapContents();
	void RebuildCampContents();
	void RebuildLevelUpModal();
	void RebuildCombatLogPanel();
	static FLinearColor ParseHexColorSafe(const FString& Hex, const FLinearColor& Fallback);
	static int32 GetSkillAttributeMod(const FIWEntity* Hero, const FString& SkillName);
	static FString FormatAttrMod(int32 Score);
	static FLinearColor GetRarityColor(const FString& Rarity);

	FReply OnContinueSavedClicked();
	FReply OnToggleDrawerTab(EIWDrawerTab Tab);
	FReply OnSaveSlotClicked(int32 SlotIndex);
	FReply OnLoadSlotClicked(int32 SlotIndex);
	FReply OnEndTurnClicked();
	FReply OnToggleTurnBasedClicked();

	// Forge Adventure Handlers
	FReply OnOpenForgeClicked();
	FReply OnCloseForgeClicked();
	FReply OnForgeRandomPromptClicked(FString Style);
	FReply OnForgeEnhancePromptClicked();
	FReply OnForgeSavePromptClicked();
	FReply OnForgeQuickPlayClicked();
	FReply OnForgeEmbarkClicked();
	FReply OnForgeSelectLevel(int32 Level);
	FReply OnForgeSelectSavedPremise(FIWSavedPremise Premise);
	FReply OnForgeDeleteSavedPremise(FString PremiseId);
	FReply OnForgeNewBlankPrompt();
	FReply OnForgeSelectChampion(FString HeroId);
	void OnForgePremiseChanged(const FText& NewText);
	void OnForgeTitleChanged(const FText& NewText);

	// Sub-modal Handlers (Hero Vault, Saved Games, Rules Codex)
	FReply OnOpenHeroVaultClicked();
	FReply OnOpenSavedGamesClicked();
	FReply OnOpenRulesCodexClicked();
	FReply OnCloseSubModalClicked();
	FReply OnLoadHeroFromVault(FIWHeroCreationSpec Hero, bool bGoToForge);
	FReply OnDeleteHeroFromVault(FString HeroId);

	// 6-Tab Hero Creator Handlers
	FReply OnOpenCreatorClicked();
	FReply OnCloseCreatorClicked();
	FReply OnBackToForgeClicked();
	FReply OnSelectCreatorTab(EIWCreatorTab Tab);
	FReply OnRollRandomHeroClicked();
	FReply OnRollRandomNameClicked();
	FReply OnSelectPronouns(FString NewPronouns);
	FReply OnToggleTrait(FString TraitId);
	FReply OnAdjustAttribute(int32 AttrIndex, int32 Delta);
	FReply OnSelectAppearanceOption(FString Category, FString Value);
	void OnBioChanged(const FText& NewText);
	FReply OnOpenApiKeyModalClicked();
	FReply OnCloseApiKeyModalClicked();
	FReply OnLaunchGoogleAIStudioClicked();
	FReply OnSaveApiKeyClicked();
	FReply OnClearApiKeyClicked();
	FReply OnBeginAdventureClicked();
	FReply OnSelectClass(FString ClassId);
	FReply OnSelectRace(FString RaceId);
	FReply OnSelectOrigin(FString OriginId);
	FReply OnSelectWorldPreset(FString PresetId);
	void OnHeroNameChanged(const FText& NewText);
	void OnApiKeyChanged(const FText& NewText);

	FReply OnLoadSunkenCryptClicked();
	FReply OnTestVoiceClicked();
	FReply OnToggleVoiceClicked();
	FReply OnToggleMusicClicked();
	FReply OnSendActionClicked();
	void OnActionTextCommitted(const FText& Text, ETextCommit::Type CommitType);
	FReply OnChoiceClicked(FString ChoiceText);
	FReply OnEntityCardClicked(FIWEntity Entity);

	FReply OnHotbarAttackClicked();
	FReply OnHotbarCastClicked();
	FReply OnHotbarInspectClicked();
	FReply OnHotbarInteractClicked();
	FReply OnHotbarParleyClicked();
	FReply OnHotbarRestClicked();
	FReply OnLongRestClicked();
	FReply OnLevelUpHeroClicked(FString HeroId);
	FReply OnOpenWorldMapClicked();
	FReply OnOpenCampClicked();
	FReply OnBackToMainMenuClicked();
	FReply OnFleeCombatClicked();
	FReply OnSetLogFilter(FString FilterCat);
	FReply OnToggleSkillsDrawerClicked();
	FReply OnSetSkillCategory(FString Category);
	FReply OnRollSkillClicked(FString SkillName, FString ActionTemplate);
	FReply OnUseBagItemClicked(FString ItemName);
	FReply OnTravelWaypointClicked(FString Theme, FString Name, FString Description);
	FReply OnArchitectRealmClicked();
	FReply OnCampRestClicked(bool bLongRest);
	FReply OnCampBanterClicked();
	FReply OnReturnToAdventureClicked();
	FReply OnClassAbilityClicked(FString AbilityName);
	FReply OnSpendInspirationRerollClicked();
	FReply OnDismissDiceBannerClicked();
	FReply OnQuickInteractActionClicked(FString ActionId);
	FReply OnCloseQuickInteractClicked();
	FReply OnXpToastLevelUpClicked();
	FReply OnConfirmFleeClicked();
	FReply OnCancelFleeClicked();

	// Phase 3 Equipment, Level-Up Wizard, Camp Roster, Journal, Combat Log Handlers
	FReply OnToggleEquipSlotPicker(FString SlotId);
	FReply OnEquipItemClicked(FString HeroId, FString ItemName, FString SlotId);
	FReply OnUnequipSlotClicked(FString HeroId, FString SlotId);
	FReply OnSelectJournalTab(EIWJournalSubTab SubTab);
	FReply OnAskAboutQuestClicked(FString QuestTitle);
	FReply OnSelectLevelUpSubclass(FString SubclassId);
	FReply OnSelectLevelUpGrowthMode(bool bUseFeat);
	FReply OnAdjustLevelUpAttr(FString AttrKey, int32 Delta);
	FReply OnSelectLevelUpFeat(FString FeatId);
	FReply OnConfirmLevelUpClicked();
	FReply OnCancelLevelUpClicked();
	FReply OnOpenRosterModalClicked();
	FReply OnSelectBenchMember(FString MemberId);
	FReply OnSwapCampCompanion(FString BenchId, FString CampId);
	FReply OnSendMemberToCamp(FString MemberId);
	FReply OnBringCampToParty(FString CampId);
	FReply OnDismissCompanionClicked(FString MemberId);
	FReply OnConfirmDismissCompanion(FString MemberId);
	FReply OnCancelDismissCompanion();
	FReply OnSetMemberGroupClicked(FString MemberId, FString Group);
	FReply OnToggleGroupAllClicked();
	FReply OnToggleCombatLogClicked();
	FReply OnSetCombatLogFilter(FString FilterCat);
};
