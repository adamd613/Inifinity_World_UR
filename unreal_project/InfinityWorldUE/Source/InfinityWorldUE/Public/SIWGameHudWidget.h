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
class SVerticalBox;
class SScrollBox;
class SHorizontalBox;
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
	CharacterCreator,
	ApiKeySetup,
	Playing
};

enum class EIWDrawerTab : uint8
{
	None,
	Character,
	Inventory,
	Quests,
	Saves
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
	void SetHudMode(EIWHudMode NewMode);
	bool IsCreatorOpen() const { return CurrentMode != EIWHudMode::Playing; }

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
	FButtonStyle CardButtonStyle;
	FEditableTextBoxStyle DarkInputStyle;

	EIWHudMode CurrentMode = EIWHudMode::Landing;
	EIWHudMode PreviousModeBeforeCreator = EIWHudMode::Landing;

	// Top-level mode containers
	TSharedPtr<SWidget> LandingRoot;
	TSharedPtr<SWidget> CreatorRoot;
	TSharedPtr<SWidget> ApiKeyRoot;
	TSharedPtr<SWidget> PlayingRoot;

	// Landing widgets
	TSharedPtr<STextBlock> LandingHealthText;
	TSharedPtr<STextBlock> LandingVoiceText;
	TSharedPtr<STextBlock> LandingMusicText;
	TSharedPtr<STextBlock> LandingApiKeyBtnText;
	TSharedPtr<SButton> ContinueSaveBtn;

	// API Key Onboarding Modal widgets
	TSharedPtr<SEditableTextBox> ModalApiKeyInput;
	TSharedPtr<STextBlock> ModalApiKeyStatusText;

	// Initiative Tracker Bar & d20 Dice Banner widgets
	TSharedPtr<SWidget> InitiativeBarBox;
	TSharedPtr<SHorizontalBox> InitiativeOrderRow;
	TSharedPtr<STextBlock> InitiativeRoundText;
	TSharedPtr<STextBlock> InitiativeActionStateText;

	TSharedPtr<SWidget> DiceBannerRoot;
	TSharedPtr<STextBlock> DiceTitleText;
	TSharedPtr<STextBlock> DiceTotalText;
	TSharedPtr<STextBlock> DiceBreakdownText;
	TSharedPtr<STextBlock> DiceOutcomeText;
	float DiceBannerRemainingSec = 0.0f;

	// Right-Side Obsidian RPG Drawer widgets
	EIWDrawerTab ActiveDrawerTab = EIWDrawerTab::None;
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
	TSharedPtr<SVerticalBox> PartyListBox;
	TSharedPtr<SScrollBox> LogScrollBox;
	TSharedPtr<SHorizontalBox> ChoicesRowBox;
	TSharedPtr<SHorizontalBox> ClassAbilitiesRowBox;
	TSharedPtr<SEditableTextBox> ActionInputBox;

	// 2-Column Character & Realm Creator widgets
	FIWHeroCreationSpec DraftSpec;
	TSharedPtr<SImage> CreatorPortraitImage;
	TSharedPtr<FSlateBrush> CreatorPortraitBrush;
	TSharedPtr<STextBlock> CreatorHeroPreviewNameText;
	TSharedPtr<STextBlock> CreatorBuildPreviewText;
	TSharedPtr<STextBlock> CreatorClassDescText;
	TSharedPtr<STextBlock> CreatorRealmBadgeText;
	TSharedPtr<SEditableTextBox> HeroNameInput;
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
	TSharedPtr<FSlateBrush> GetOrCreateBrushForEntity(const FIWEntity& Ent);
	void RefreshCreatorVisuals();
	void RefreshInitiativeBar();
	void RefreshDrawerContents();
	static FString FormatAttrMod(int32 Score);
	static FLinearColor GetRarityColor(const FString& Rarity);

	FReply OnContinueSavedClicked();
	FReply OnToggleDrawerTab(EIWDrawerTab Tab);
	FReply OnSaveSlotClicked(int32 SlotIndex);
	FReply OnLoadSlotClicked(int32 SlotIndex);
	FReply OnEndTurnClicked();

	FReply OnOpenCreatorClicked();
	FReply OnCloseCreatorClicked();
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
	FReply OnClassAbilityClicked(FString AbilityName);
};
