#include "SIWGameHudWidget.h"
#include "IWGameBridgeSubsystem.h"
#include "IWTacticalCameraPawn.h"
#include "Widgets/SOverlay.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SSpacer.h"
#include "Widgets/Layout/SWrapBox.h"
#include "Widgets/Text/STextBlock.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Input/SEditableTextBox.h"
#include "Widgets/Input/SMultiLineEditableTextBox.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Notifications/SProgressBar.h"
#include "Styling/CoreStyle.h"
#include "Styling/SlateBrush.h"
#include "Misc/Paths.h"
#include "HAL/PlatformProcess.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "EngineUtils.h"

namespace
{
	FSlateFontInfo MakeHudFont(bool bBold, int32 Size)
	{
		return FCoreStyle::GetDefaultFontStyle(bBold ? TEXT("Bold") : TEXT("Regular"), Size);
	}
}

FSlateFontInfo SIWGameHudWidget::MakeTitleFont(int32 Size, bool bOutline) const
{
	const FFontOutlineSettings Outline = bOutline
		? FFontOutlineSettings(2, FLinearColor(0.01f, 0.01f, 0.02f, 0.92f))
		: FFontOutlineSettings();
	if (CinzelBoldFont.IsValid())
	{
		return FSlateFontInfo(CinzelBoldFont, static_cast<float>(Size), NAME_None, Outline);
	}
	return FSlateFontInfo(FCoreStyle::GetDefaultFontStyle(TEXT("Bold"), Size));
}

FSlateFontInfo SIWGameHudWidget::MakeSerifFont(int32 Size) const
{
	if (CinzelRegularFont.IsValid())
	{
		return FSlateFontInfo(CinzelRegularFont, static_cast<float>(Size), NAME_None, FFontOutlineSettings(1, FLinearColor(0.01f, 0.01f, 0.02f, 0.72f)));
	}
	return FCoreStyle::GetDefaultFontStyle(TEXT("Regular"), Size);
}

void SIWGameHudWidget::InitTheme()
{
	const FString BoldFontPath = FPaths::ProjectContentDir() / TEXT("InfinityWorld/Fonts/Cinzel-Bold.ttf");
	if (FPaths::FileExists(BoldFontPath))
	{
		CinzelBoldFont = MakeShared<FStandaloneCompositeFont>(
			FName(TEXT("CinzelBold")), BoldFontPath, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
	}
	const FString RegFontPath = FPaths::ProjectContentDir() / TEXT("InfinityWorld/Fonts/Cinzel-Regular.ttf");
	if (FPaths::FileExists(RegFontPath))
	{
		CinzelRegularFont = MakeShared<FStandaloneCompositeFont>(
			FName(TEXT("CinzelRegular")), RegFontPath, EFontHinting::Default, EFontLoadingPolicy::LazyLoad);
	}

	const FLinearColor GoldBorder(0.76f, 0.58f, 0.26f, 0.85f);
	const FLinearColor BrightGold(0.95f, 0.78f, 0.36f, 1.0f);
	const FLinearColor SubtleBorder(0.30f, 0.32f, 0.42f, 0.78f);

	ObsidianPanelBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.032f, 0.034f, 0.050f, 0.92f), 10.0f, FLinearColor(0.70f, 0.54f, 0.24f, 0.78f), 1.5f);
	LandingCardBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.026f, 0.028f, 0.044f, 0.94f), 12.0f, GoldBorder, 2.0f);
	LandingVeilBrush = MakeShared<FSlateColorBrush>(FLinearColor(0.020f, 0.022f, 0.034f, 0.88f));
	GoldLineBrush = MakeShared<FSlateColorBrush>(FLinearColor(0.82f, 0.65f, 0.28f, 0.85f));
	EmberLineBrush = MakeShared<FSlateColorBrush>(FLinearColor(0.42f, 0.28f, 0.12f, 0.55f));

	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		if (UTexture2D* CrestTex = Bridge->LoadUiTexture(TEXT("T_UI_InfinityWorldCrest")))
		{
			CrestBrush = MakeShared<FSlateBrush>();
			CrestBrush->SetResourceObject(CrestTex);
			CrestBrush->ImageSize = FVector2D(126.0f, 126.0f);
			CrestBrush->DrawAs = ESlateBrushDrawType::Image;
		}
	}
	CardNormalBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.085f, 0.090f, 0.122f, 0.92f), 7.0f, SubtleBorder, 1.0f);
	CardSelectedBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.17f, 0.13f, 0.06f, 0.96f), 7.0f, BrightGold, 2.0f);
	PortraitFrameBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.035f, 0.038f, 0.055f, 1.0f), 8.0f, GoldBorder, 2.0f);
	InputBgBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.030f, 0.032f, 0.048f, 0.96f), 6.0f, FLinearColor(0.45f, 0.38f, 0.24f, 0.85f), 1.2f);
	DimBackdropBrush = MakeShared<FSlateColorBrush>(FLinearColor(0.012f, 0.014f, 0.022f, 0.70f));

	GoldBtnNormBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.54f, 0.38f, 0.12f, 1.0f), 6.0f, BrightGold, 1.5f);
	GoldBtnHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.70f, 0.50f, 0.17f, 1.0f), 6.0f, BrightGold, 1.8f);
	GoldBtnPressBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.42f, 0.28f, 0.09f, 1.0f), 6.0f, GoldBorder, 1.5f);

	PrimaryGoldButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	PrimaryGoldButtonStyle
		.SetNormal(*GoldBtnNormBrush)
		.SetHovered(*GoldBtnHoverBrush)
		.SetPressed(*GoldBtnPressBrush)
		.SetNormalPadding(FMargin(14.0f, 7.0f))
		.SetPressedPadding(FMargin(14.0f, 8.0f, 14.0f, 6.0f));

	PillNormBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.105f, 0.112f, 0.155f, 0.96f), 6.0f, SubtleBorder, 1.0f);
	PillNormHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.165f, 0.178f, 0.240f, 1.0f), 6.0f, GoldBorder, 1.2f);

	PillNormalButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	PillNormalButtonStyle
		.SetNormal(*PillNormBrush)
		.SetHovered(*PillNormHoverBrush)
		.SetPressed(*PillNormBrush)
		.SetNormalPadding(FMargin(10.0f, 5.0f))
		.SetPressedPadding(FMargin(10.0f, 6.0f, 10.0f, 4.0f));

	PillSelBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.34f, 0.24f, 0.08f, 0.98f), 6.0f, BrightGold, 1.6f);
	PillSelHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.42f, 0.31f, 0.11f, 1.0f), 6.0f, BrightGold, 1.8f);

	PillSelectedButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	PillSelectedButtonStyle
		.SetNormal(*PillSelBrush)
		.SetHovered(*PillSelHoverBrush)
		.SetPressed(*PillSelBrush)
		.SetNormalPadding(FMargin(10.0f, 5.0f))
		.SetPressedPadding(FMargin(10.0f, 6.0f, 10.0f, 4.0f));

	GhostBtnBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.065f, 0.072f, 0.105f, 0.85f), 6.0f, FLinearColor(0.55f, 0.44f, 0.24f, 0.72f), 1.0f);
	GhostBtnHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.135f, 0.145f, 0.205f, 0.96f), 6.0f, BrightGold, 1.3f);

	GhostButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	GhostButtonStyle
		.SetNormal(*GhostBtnBrush)
		.SetHovered(*GhostBtnHoverBrush)
		.SetPressed(*GhostBtnBrush)
		.SetNormalPadding(FMargin(11.0f, 5.0f))
		.SetPressedPadding(FMargin(11.0f, 6.0f, 11.0f, 4.0f));

	CardButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	CardButtonStyle
		.SetNormal(FSlateNoResource())
		.SetHovered(FSlateNoResource())
		.SetPressed(FSlateNoResource())
		.SetNormalPadding(FMargin(2.0f))
		.SetPressedPadding(FMargin(2.0f));

	DarkInputStyle = FCoreStyle::Get().GetWidgetStyle<FEditableTextBoxStyle>("NormalEditableTextBox");
	DarkInputStyle
		.SetBackgroundImageNormal(*InputBgBrush)
		.SetBackgroundImageHovered(*InputBgBrush)
		.SetBackgroundImageFocused(*InputBgBrush)
		.SetBackgroundImageReadOnly(*InputBgBrush)
		.SetForegroundColor(FSlateColor(FLinearColor(0.95f, 0.92f, 0.86f, 1.0f)))
		.SetFocusedForegroundColor(FSlateColor(FLinearColor(0.98f, 0.96f, 0.90f, 1.0f)))
		.SetPadding(FMargin(8.0f, 6.0f))
		.SetTextStyle(FCoreStyle::Get().GetWidgetStyle<FTextBlockStyle>("NormalText"));
}

FString SIWGameHudWidget::FormatDisplayLabel(const FString& Raw)
{
	FString Cleaned = Raw;
	Cleaned.ReplaceInline(TEXT("_"), TEXT(" "));
	Cleaned.ReplaceInline(TEXT("-"), TEXT(" "));
	Cleaned.TrimStartAndEndInline();
	if (Cleaned.IsEmpty()) return Cleaned;

	TArray<FString> Words;
	Cleaned.ParseIntoArrayWS(Words);
	for (FString& W : Words)
	{
		if (W.Len() > 0)
		{
			W = W.Left(1).ToUpper() + W.Mid(1).ToLower();
		}
	}
	return FString::Join(Words, TEXT(" "));
}

FString SIWGameHudWidget::GetArchetypeBlurb(const FString& Archetype)
{
	const FString L = Archetype.ToLower();
	if (L == TEXT("vanguard")) return TEXT("Oath-bound frontline shield & steel champion built to break ambushes.");
	if (L == TEXT("shadowblade")) return TEXT("Silent blade and lockpick, lethal from dungeon shadows.");
	if (L == TEXT("arcanist")) return TEXT("Master of weavecraft, radiant bolts, and forbidden sigils.");
	if (L == TEXT("warden")) return TEXT("Runic bastion channeling earth and flame to shield allies.");
	if (L == TEXT("ranger")) return TEXT("Relentless tracker whose silvered arrows pierce darkness.");
	if (L == TEXT("bard")) return TEXT("Silver-tongued chronicler turning steel and fate alike.");
	if (L == TEXT("warlock")) return TEXT("Pact-bound channeler wielding abyssal hexes and eldritch fire.");
	if (L == TEXT("monk")) return TEXT("Disciplined ascetic striking faster than the eye can follow.");
	return TEXT("Adventurer shaped by fate in a limitless AI-driven realm.");
}

void SIWGameHudWidget::Construct(const FArguments& InArgs)
{
	BridgeWeak = InArgs._Bridge;
	InitTheme();

	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	auto MakeCreatorRow = [this, &IvoryText](
		const TArray<FString>& Options,
		bool bIsClass,
		bool bIsRace,
		bool bIsOrigin,
		TMap<FString, TSharedPtr<SButton>>& OutMap)
	{
		TSharedRef<SWrapBox> Wrap = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f));
		for (const FString& Opt : Options)
		{
			FReply (SIWGameHudWidget::*Handler)(FString) = &SIWGameHudWidget::OnSelectOrigin;
			if (bIsClass) Handler = &SIWGameHudWidget::OnSelectClass;
			else if (bIsRace) Handler = &SIWGameHudWidget::OnSelectRace;

			TSharedPtr<SButton> Btn;
			Wrap->AddSlot()
			[
				SAssignNew(Btn, SButton)
				.ButtonStyle(&PillNormalButtonStyle)
				.OnClicked(this, Handler, Opt)
				[
					SNew(STextBlock)
					.Text(FText::FromString(FormatDisplayLabel(Opt)))
					.Font(MakeHudFont(true, 10))
					.ColorAndOpacity(FSlateColor(IvoryText))
				]
			];
			OutMap.Add(Opt, Btn);
		}
		return Wrap;
	};

	const TArray<FString> ClassOpts = { TEXT("vanguard"), TEXT("shadowblade"), TEXT("arcanist"), TEXT("warden"), TEXT("ranger"), TEXT("bard"), TEXT("warlock"), TEXT("monk") };
	const TArray<FString> RaceOpts = { TEXT("human"), TEXT("elf"), TEXT("dwarf"), TEXT("halfling"), TEXT("tiefling"), TEXT("dragonborn"), TEXT("orc"), TEXT("gnome") };
	const TArray<FString> OriginOpts = { TEXT("exiled_noble"), TEXT("ashwaste_survivor"), TEXT("wandering_scholar"), TEXT("street_shadow"), TEXT("temple_foundling"), TEXT("pit_fighter") };

	auto MakeRealmPill = [this, &IvoryText](const FString& PresetId, const FString& Label)
	{
		TSharedPtr<SButton> Btn;
		TSharedRef<SWidget> Widget = SAssignNew(Btn, SButton)
			.ButtonStyle(&PillNormalButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnSelectWorldPreset, PresetId)
			[
				SNew(STextBlock)
				.Text(FText::FromString(Label))
				.Font(MakeHudFont(true, 10))
				.ColorAndOpacity(FSlateColor(IvoryText))
			];
		RealmButtons.Add(PresetId, Btn);
		return Widget;
	};

	ChildSlot
	[
		SNew(SOverlay)

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 1: CENTERED DARK-FANTASY LANDING SCREEN OVER GLOWING PORTAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Center)
		.VAlign(VAlign_Center)
		[
			SAssignNew(LandingRoot, SBorder)
			.BorderImage(LandingCardBrush.Get())
			.Padding(FMargin(44.0f, 34.0f))
			[
				SNew(SBox)
				.WidthOverride(520.0f)
				[
					SNew(SVerticalBox)

					// Bespoke Infinity World Emblem Crest
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
					[
						SNew(SBox)
						.WidthOverride(112.0f)
						.HeightOverride(112.0f)
						[
							CrestBrush.IsValid()
								? StaticCastSharedRef<SWidget>(SNew(SImage).Image(CrestBrush.Get()))
								: StaticCastSharedRef<SWidget>(SNew(SSpacer))
						]
					]

					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(TEXT("· A LIMITLESS AI DARK FANTASY CHRONICLE ·")))
						.Font(MakeTitleFont(9, false))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.86f, 0.72f, 0.36f, 0.95f)))
					]

					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(TEXT("INFINITY WORLD")))
						.Font(MakeTitleFont(38, true))
						.ShadowOffset(FVector2D(2.0f, 2.0f))
						.ShadowColorAndOpacity(FLinearColor(0.0f, 0.0f, 0.0f, 0.85f))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.97f, 0.85f, 0.52f, 1.0f)))
					]

					// Dual Gilded Ornamental Divider
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(36.0f, 0.0f, 36.0f, 2.0f))
					[
						SNew(SBox).HeightOverride(2.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(72.0f, 0.0f, 72.0f, 14.0f))
					[
						SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(EmberLineBrush.Get()) ]
					]

					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(10.0f, 0.0f, 10.0f, 22.0f))
					[
						SNew(STextBlock)
						.AutoWrapText(true)
						.Justification(ETextJustify::Center)
						.Text(FText::FromString(TEXT("Forge Any Hero. Shape Any Realm. Every Choice Rewrites the World.")))
						.Font(MakeSerifFont(12))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.88f, 0.84f, 0.76f, 1.0f)))
					]

					// Primary Engraved Gold CTA
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(28.0f, 0.0f, 28.0f, 10.0f))
					[
						SNew(SBox).HeightOverride(48.0f)
						[
							SNew(SButton)
							.ButtonStyle(&PrimaryGoldButtonStyle)
							.HAlign(HAlign_Center)
							.VAlign(VAlign_Center)
							.OnClicked(this, &SIWGameHudWidget::OnOpenCreatorClicked)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("FORGE YOUR DESTINY")))
								.Font(MakeTitleFont(13, true))
								.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
							]
						]
					]

					// Secondary Obsidian & Gold CTA
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(28.0f, 0.0f, 28.0f, 10.0f))
					[
						SNew(SBox).HeightOverride(42.0f)
						[
							SAssignNew(ContinueSaveBtn, SButton)
							.ButtonStyle(&GhostButtonStyle)
							.HAlign(HAlign_Center)
							.VAlign(VAlign_Center)
							.Visibility(EVisibility::Collapsed)
							.OnClicked(this, &SIWGameHudWidget::OnContinueSavedClicked)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("CONTINUE SAVED ADVENTURE")))
								.Font(MakeTitleFont(11, false))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
						]
					]

					// Enter Sample Crypt Offline/Quickstart
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(28.0f, 0.0f, 28.0f, 10.0f))
					[
						SNew(SBox).HeightOverride(42.0f)
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.HAlign(HAlign_Center)
							.VAlign(VAlign_Center)
							.OnClicked(this, &SIWGameHudWidget::OnLoadSunkenCryptClicked)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("ENTER THE SUNKEN CRYPT")))
								.Font(MakeTitleFont(11, false))
								.ColorAndOpacity(FSlateColor(IvoryText))
							]
						]
					]

					// Free Gemini API Key 60s Setup CTA
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(28.0f, 0.0f, 28.0f, 16.0f))
					[
						SNew(SBox).HeightOverride(38.0f)
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.HAlign(HAlign_Center)
							.VAlign(VAlign_Center)
							.OnClicked(this, &SIWGameHudWidget::OnOpenApiKeyModalClicked)
							[
								SAssignNew(LandingApiKeyBtnText, STextBlock)
								.Text(FText::FromString(TEXT("SETUP FREE GEMINI AI KEY (60s)")))
								.Font(MakeHudFont(true, 10))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
						]
					]

					// Compact Soundtrack & Voice Controls
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(28.0f, 0.0f, 28.0f, 14.0f))
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.HAlign(HAlign_Center)
							.OnClicked(this, &SIWGameHudWidget::OnToggleMusicClicked)
							[
								SAssignNew(LandingMusicText, STextBlock)
								.Text(FText::FromString(TEXT("Music: ON")))
								.Font(MakeHudFont(false, 9))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
						]
						+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.HAlign(HAlign_Center)
							.OnClicked(this, &SIWGameHudWidget::OnToggleVoiceClicked)
							[
								SAssignNew(LandingVoiceText, STextBlock)
								.Text(FText::FromString(TEXT("Voice: ON")))
								.Font(MakeHudFont(false, 9))
								.ColorAndOpacity(FSlateColor(MutedText))
							]
						]
						+ SHorizontalBox::Slot().FillWidth(1.0f)
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.HAlign(HAlign_Center)
							.OnClicked(this, &SIWGameHudWidget::OnTestVoiceClicked)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("Test Voice")))
								.Font(MakeHudFont(false, 9))
								.ColorAndOpacity(FSlateColor(MutedText))
							]
						]
					]

					// Live Status Footer
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
					[
						SAssignNew(LandingHealthText, STextBlock)
						.Text(FText::FromString(TEXT("● Connecting to AI Dungeon Master (:8787)...")))
						.Font(MakeHudFont(false, 9))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.85f, 0.80f, 0.55f, 1.0f)))
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 2B: FREE GEMINI API KEY 60-SECOND ONBOARDING MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(ApiKeyRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBorder)
				.BorderImage(LandingCardBrush.Get())
				.Padding(FMargin(28.0f, 24.0f))
				[
					SNew(SBox)
					.WidthOverride(680.0f)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
						[
							SNew(STextBlock)
							.Text(FText::FromString(TEXT("SETUP FREE GEMINI AI GAME MASTER")))
							.Font(MakeTitleFont(18, true))
							.ColorAndOpacity(FSlateColor(GoldText))
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
						[
							SNew(STextBlock)
							.Text(FText::FromString(TEXT("Unlock dynamic AI storytelling, custom worlds, and voice narration in 60 seconds.")))
							.Font(MakeHudFont(false, 10))
							.ColorAndOpacity(FSlateColor(MutedText))
						]

						// 3 Highlights Strip
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 16.0f))
						[
							SNew(SBorder)
							.BorderImage(CardNormalBrush.Get())
							.Padding(FMargin(12.0f, 8.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().FillWidth(1.0f).HAlign(HAlign_Center)
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("✓ 100% Free Forever")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.35f, 0.88f, 0.60f, 1.0f)))
								]
								+ SHorizontalBox::Slot().FillWidth(1.0f).HAlign(HAlign_Center)
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("⚡ No Credit Card Required")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.72f, 0.98f, 1.0f)))
								]
								+ SHorizontalBox::Slot().FillWidth(1.0f).HAlign(HAlign_Center)
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("🔒 Saved Locally Only")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
								]
							]
						]

						// Step 1: Google AI Studio Direct Button & Instructions
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
						[
							SNew(SBorder)
							.BorderImage(CardNormalBrush.Get())
							.Padding(FMargin(16.0f, 14.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
								[
									SNew(STextBlock)
									.Text(FText::FromString(TEXT("1. Get Your Free Key from Google AI Studio")))
									.Font(MakeHudFont(true, 12))
									.ColorAndOpacity(FSlateColor(IvoryText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
								[
									SNew(STextBlock)
									.AutoWrapText(true)
									.Text(FText::FromString(TEXT("Google provides free Gemini API access for personal RPG campaigns (no billing needed). Sign in with Google, click \"Create API key\", and copy the key starting with AIzaSy...")))
									.Font(MakeHudFont(false, 10))
									.ColorAndOpacity(FSlateColor(MutedText))
								]
								+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Left)
								[
									SNew(SButton)
									.ButtonStyle(&PrimaryGoldButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnLaunchGoogleAIStudioClicked)
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("OPEN GOOGLE AI STUDIO (aistudio.google.com/apikey) ↗")))
										.Font(MakeHudFont(true, 10))
										.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
									]
								]
							]
						]

						// Step 2: Paste & Save Box
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 14.0f))
						[
							SNew(SBorder)
							.BorderImage(CardSelectedBrush.Get())
							.Padding(FMargin(16.0f, 14.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
								[
									SNew(STextBlock)
									.Text(FText::FromString(TEXT("2. Paste & Activate Your Key")))
									.Font(MakeHudFont(true, 12))
									.ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
								[
									SAssignNew(ModalApiKeyInput, SEditableTextBox)
									.Style(&DarkInputStyle)
									.IsPassword(true)
									.HintText(FText::FromString(TEXT("Paste your AIzaSy... Gemini API key here")))
								]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SAssignNew(ModalApiKeyStatusText, STextBlock)
									.Text(FText::FromString(TEXT("Your key is stored locally in GameUserSettings.ini and synced to your local AI DM server.")))
									.Font(MakeHudFont(false, 9))
									.AutoWrapText(true)
									.ColorAndOpacity(FSlateColor(MutedText))
								]
							]
						]

						// Modal Action Row
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton)
								.ButtonStyle(&GhostButtonStyle)
								.OnClicked(this, &SIWGameHudWidget::OnClearApiKeyClicked)
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("Clear Saved Key")))
									.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(MutedText))
								]
							]
							+ SHorizontalBox::Slot().FillWidth(1.0f) [ SNew(SSpacer) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 10.0f, 0.0f))
							[
								SNew(SButton)
								.ButtonStyle(&GhostButtonStyle)
								.OnClicked(this, &SIWGameHudWidget::OnCloseApiKeyModalClicked)
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("Back")))
									.Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(IvoryText))
								]
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton)
								.ButtonStyle(&PrimaryGoldButtonStyle)
								.OnClicked(this, &SIWGameHudWidget::OnSaveApiKeyClicked)
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("SAVE & ACTIVATE KEY")))
									.Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
								]
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 2: 2-COLUMN HERO & REALM CREATOR
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(CreatorRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBorder)
				.BorderImage(LandingCardBrush.Get())
				.Padding(FMargin(24.0f, 22.0f))
				[
					SNew(SBox)
					.WidthOverride(900.0f)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 14.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("FORGE YOUR HERO & REALM")))
								.Font(MakeTitleFont(18, true))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
							[
								SAssignNew(CreatorRealmBadgeText, STextBlock)
								.Text(FText::FromString(TEXT("Realm: Sunken Crypt")))
								.Font(MakeHudFont(true, 11))
								.ColorAndOpacity(FSlateColor(FLinearColor(0.68f, 0.90f, 0.85f, 1.0f)))
							]
						]

						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(SHorizontalBox)

							// Left Column: Live Nano-Banana Portrait Preview & Class Card
							+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 22.0f, 0.0f))
							[
								SNew(SBox)
								.WidthOverride(240.0f)
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
									[
										SNew(SBorder)
										.BorderImage(PortraitFrameBrush.Get())
										.Padding(6.0f)
										[
											SNew(SBox)
											.WidthOverride(196.0f)
											.HeightOverride(196.0f)
											[
												SAssignNew(CreatorPortraitImage, SImage)
											]
										]
									]
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
									[
										SAssignNew(CreatorHeroPreviewNameText, STextBlock)
										.Text(FText::FromString(DraftSpec.HeroName))
										.Font(MakeHudFont(true, 15))
										.ColorAndOpacity(FSlateColor(IvoryText))
										.AutoWrapText(true)
									]
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
									[
										SAssignNew(CreatorBuildPreviewText, STextBlock)
										.Text(FText::FromString(TEXT("Human Vanguard  ·  Exiled Noble")))
										.Font(MakeHudFont(true, 10))
										.ColorAndOpacity(FSlateColor(GoldText))
										.AutoWrapText(true)
									]
									+ SVerticalBox::Slot().AutoHeight()
									[
										SAssignNew(CreatorClassDescText, STextBlock)
										.Text(FText::FromString(GetArchetypeBlurb(DraftSpec.Archetype)))
										.Font(MakeHudFont(false, 10))
										.ColorAndOpacity(FSlateColor(MutedText))
										.AutoWrapText(true)
									]
								]
							]

							// Right Column: Hero Name, Archetype, Race, Origin, Realm & Wrapped Premise
							+ SHorizontalBox::Slot().FillWidth(1.0f)
							[
								SNew(SVerticalBox)

								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("Hero Name")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
								[
									SAssignNew(HeroNameInput, SEditableTextBox)
									.Style(&DarkInputStyle)
									.Text(FText::FromString(DraftSpec.HeroName))
									.OnTextChanged(this, &SIWGameHudWidget::OnHeroNameChanged)
								]

								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("Class Archetype")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
								[
									MakeCreatorRow(ClassOpts, true, false, false, ClassButtons)
								]

								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("Race")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
								[
									MakeCreatorRow(RaceOpts, false, true, false, RaceButtons)
								]

								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("Background Origin")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
								[
									MakeCreatorRow(OriginOpts, false, false, true, OriginButtons)
								]

								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("Starting Realm Preset & Custom Premise")))
									.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
								[
									SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f))
									+ SWrapBox::Slot()[ MakeRealmPill(TEXT("crypt"), TEXT("Sunken Crypt")) ]
									+ SWrapBox::Slot()[ MakeRealmPill(TEXT("forest"), TEXT("Whispering Woods")) ]
									+ SWrapBox::Slot()[ MakeRealmPill(TEXT("tavern"), TEXT("Ashen Tavern")) ]
									+ SWrapBox::Slot()[ MakeRealmPill(TEXT("vampire"), TEXT("Sanguine Court")) ]
									+ SWrapBox::Slot()[ MakeRealmPill(TEXT("abyss"), TEXT("Abyssal Rift")) ]
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
								[
									SNew(SBox)
									.HeightOverride(66.0f)
									[
										SAssignNew(PremiseTextInput, SMultiLineEditableTextBox)
										.Style(&DarkInputStyle)
										.AutoWrapText(true)
										.Text(FText::FromString(DraftSpec.PremiseText))
									]
								]

								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
								[
									SNew(SHorizontalBox)
									+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("Gemini API Key (Optional):")))
										.Font(MakeHudFont(false, 9))
										.ColorAndOpacity(FSlateColor(MutedText))
									]
									+ SHorizontalBox::Slot().FillWidth(1.0f)
									[
										SAssignNew(ApiKeyInput, SEditableTextBox)
										.Style(&DarkInputStyle)
										.IsPassword(true)
										.HintText(FText::FromString(TEXT("Leave blank to use server .env key")))
										.OnTextChanged(this, &SIWGameHudWidget::OnApiKeyChanged)
									]
								]

								+ SVerticalBox::Slot().AutoHeight()
								[
									SNew(SHorizontalBox)
									+ SHorizontalBox::Slot().FillWidth(1.0f) [ SNew(SSpacer) ]
									+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 10.0f, 0.0f))
									[
										SNew(SButton)
										.ButtonStyle(&GhostButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnCloseCreatorClicked)
										[
											SNew(STextBlock)
											.Text(FText::FromString(TEXT("Back")))
											.Font(MakeHudFont(true, 11))
											.ColorAndOpacity(FSlateColor(IvoryText))
										]
									]
									+ SHorizontalBox::Slot().AutoWidth()
									[
										SNew(SButton)
										.ButtonStyle(&PrimaryGoldButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnBeginAdventureClicked)
										[
											SNew(STextBlock)
											.Text(FText::FromString(TEXT("BEGIN ADVENTURE")))
											.Font(MakeHudFont(true, 11))
											.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
										]
									]
								]
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 3: COMPACT TACTICAL BATTLEMAP HUD
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		.Padding(FMargin(14.0f, 12.0f))
		[
			SAssignNew(PlayingRoot, SVerticalBox)
			.Visibility(EVisibility::Collapsed)

			// ── Top Bar ────────────────────────────────────────────────────────
			+ SVerticalBox::Slot()
			.AutoHeight()
			[
				SNew(SBorder)
				.BorderImage(ObsidianPanelBrush.Get())
				.Padding(FMargin(14.0f, 8.0f))
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot()
					.FillWidth(1.0f)
					.VAlign(VAlign_Center)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()
						[
							SAssignNew(SceneTitleText, STextBlock)
							.Text(FText::FromString(TEXT("INFINITY WORLD")))
							.Font(MakeTitleFont(13, true))
							.ColorAndOpacity(FSlateColor(GoldText))
						]
						+ SVerticalBox::Slot().AutoHeight()
						[
							SAssignNew(StatusBannerText, STextBlock)
							.Text(FText::FromString(TEXT("Click ground tiles to move, enemies to attack, or type any limitless action.")))
							.Font(MakeHudFont(false, 10))
							.ColorAndOpacity(FSlateColor(MutedText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SAssignNew(SheetTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Character)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Sheet")))
							.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SAssignNew(BagTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Inventory)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Bag")))
							.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SAssignNew(QuestsTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Quests)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Quests")))
							.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SAssignNew(SavesTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Saves)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Saves")))
							.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&PrimaryGoldButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnOpenCreatorClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("New Hero")))
							.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnLoadSunkenCryptClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Reset Crypt")))
							.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnTestVoiceClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Test Voice")))
							.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnOpenApiKeyModalClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("AI Key")))
							.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleMusicClicked)
						[
							SAssignNew(MusicToggleText, STextBlock)
							.Text(FText::FromString(TEXT("Music: ON")))
							.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleVoiceClicked)
						[
							SAssignNew(VoiceToggleText, STextBlock)
							.Text(FText::FromString(TEXT("Voice: ON")))
							.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
				]
			]

			// ── Initiative & Turn Order Bar (visible during combat) ────────────
			+ SVerticalBox::Slot()
			.AutoHeight()
			.HAlign(HAlign_Center)
			.Padding(FMargin(0.0f, 6.0f, 0.0f, 0.0f))
			[
				SAssignNew(InitiativeBarBox, SBorder)
				.Visibility(EVisibility::Collapsed)
				.BorderImage(ObsidianPanelBrush.Get())
				.Padding(FMargin(14.0f, 6.0f))
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 12.0f, 0.0f))
					[
						SAssignNew(InitiativeRoundText, STextBlock)
						.Text(FText::FromString(TEXT("ROUND 1")))
						.Font(MakeTitleFont(11, true))
						.ColorAndOpacity(FSlateColor(GoldText))
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SAssignNew(InitiativeOrderRow, SHorizontalBox)
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(12.0f, 0.0f, 8.0f, 0.0f))
					[
						SAssignNew(InitiativeActionStateText, STextBlock)
						.Text(FText::FromString(TEXT("Action · Bonus")))
						.Font(MakeHudFont(false, 9))
						.ColorAndOpacity(FSlateColor(MutedText))
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(SButton)
						.ButtonStyle(&PrimaryGoldButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnEndTurnClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("End Turn")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
						]
					]
				]
			]

			// ── Middle Row (Portrait Party/Threats Panel + Open 3D Arena + RPG Drawer) ──
			+ SVerticalBox::Slot()
			.FillHeight(1.0f)
			.Padding(FMargin(0.0f, 8.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot()
				.AutoWidth()
				.VAlign(VAlign_Top)
				[
					SNew(SBox)
					.WidthOverride(254.0f)
					.MaxDesiredHeight(310.0f)
					[
						SNew(SBorder)
						.BorderImage(ObsidianPanelBrush.Get())
						.Padding(FMargin(10.0f, 10.0f))
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("PARTY & THREATS")))
								.Font(MakeHudFont(true, 10))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SVerticalBox::Slot().FillHeight(1.0f)
							[
								SNew(SScrollBox)
								+ SScrollBox::Slot()
								[
									SAssignNew(PartyListBox, SVerticalBox)
								]
							]
						]
					]
				]
				+ SHorizontalBox::Slot().FillWidth(1.0f)
				[
					SNew(SSpacer)
				]
				+ SHorizontalBox::Slot()
				.AutoWidth()
				.VAlign(VAlign_Top)
				[
					SAssignNew(DrawerRoot, SBox)
					.Visibility(EVisibility::Collapsed)
					.WidthOverride(340.0f)
					.MaxDesiredHeight(420.0f)
					[
						SNew(SBorder)
						.BorderImage(ObsidianPanelBrush.Get())
						.Padding(FMargin(14.0f, 12.0f))
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
								[
									SAssignNew(DrawerTitleText, STextBlock)
									.Text(FText::FromString(TEXT("CHARACTER SHEET")))
									.Font(MakeTitleFont(12, true))
									.ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
								[
									SNew(SButton)
									.ButtonStyle(&GhostButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::None)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("✕")))
										.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(MutedText))
									]
								]
							]
							+ SVerticalBox::Slot().FillHeight(1.0f)
							[
								SNew(SScrollBox)
								+ SScrollBox::Slot()
								[
									SAssignNew(DrawerContentBox, SVerticalBox)
								]
							]
						]
					]
				]
			]

			// ── Bottom Chronicle & Tactical Hotbar Dock ─────────────────────────
			+ SVerticalBox::Slot()
			.AutoHeight()
			[
				SNew(SBorder)
				.BorderImage(ObsidianPanelBrush.Get())
				.Padding(FMargin(12.0f, 8.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SBox)
						.HeightOverride(76.0f)
						[
							SAssignNew(LogScrollBox, SScrollBox)
						]
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 5.0f, 0.0f, 3.0f))
					[
						SAssignNew(ChoicesRowBox, SHorizontalBox)
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 6.0f))
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
						[
							SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarAttackClicked)
							[ SNew(STextBlock).Text(FText::FromString(TEXT("Attack"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.96f, 0.56f, 0.50f, 1.0f))) ]
						]
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
						[
							SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarCastClicked)
							[ SNew(STextBlock).Text(FText::FromString(TEXT("Cast Spell"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.62f, 0.78f, 0.98f, 1.0f))) ]
						]
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
						[
							SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarInspectClicked)
							[ SNew(STextBlock).Text(FText::FromString(TEXT("Inspect"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
						]
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
						[
							SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarInteractClicked)
							[ SNew(STextBlock).Text(FText::FromString(TEXT("Interact"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
						]
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
						[
							SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarParleyClicked)
							[ SNew(STextBlock).Text(FText::FromString(TEXT("Parley"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)) ]
						]
						+ SHorizontalBox::Slot().AutoWidth()
						[
							SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarRestClicked)
							[ SNew(STextBlock).Text(FText::FromString(TEXT("Short Rest"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.60f, 0.90f, 0.68f, 1.0f))) ]
						]
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(12.0f, 0.0f, 0.0f, 0.0f))
						[
							SAssignNew(ClassAbilitiesRowBox, SHorizontalBox)
						]
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
						[
							SAssignNew(ActionInputBox, SEditableTextBox)
							.Style(&DarkInputStyle)
							.HintText(FText::FromString(TEXT("Describe any limitless action for the AI DM (Enter to send)...")))
							.OnTextCommitted(this, &SIWGameHudWidget::OnActionTextCommitted)
						]
						+ SHorizontalBox::Slot().AutoWidth()
						[
							SNew(SButton)
							.ButtonStyle(&PrimaryGoldButtonStyle)
							.OnClicked(this, &SIWGameHudWidget::OnSendActionClicked)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("Act")))
								.Font(MakeHudFont(true, 10))
								.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 4: DRAMATIC D20 DICE ROLL BANNER OVERLAY
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Center)
		.VAlign(VAlign_Top)
		.Padding(FMargin(0.0f, 88.0f, 0.0f, 0.0f))
		[
			SAssignNew(DiceBannerRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(LandingCardBrush.Get())
			.Padding(FMargin(24.0f, 12.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 16.0f, 0.0f))
				[
					SNew(SBorder)
					.BorderImage(PortraitFrameBrush.Get())
					.Padding(FMargin(14.0f, 6.0f))
					[
						SAssignNew(DiceTotalText, STextBlock)
						.Text(FText::FromString(TEXT("20")))
						.Font(MakeTitleFont(26, true))
						.ColorAndOpacity(FSlateColor(GoldText))
					]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SAssignNew(DiceTitleText, STextBlock)
						.Text(FText::FromString(TEXT("Brannoc — Persuasion Check")))
						.Font(MakeTitleFont(12, false))
						.ColorAndOpacity(FSlateColor(IvoryText))
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SAssignNew(DiceBreakdownText, STextBlock)
						.Text(FText::FromString(TEXT("d20 (16) + 4  ·  vs DC 14")))
						.Font(MakeHudFont(false, 10))
						.ColorAndOpacity(FSlateColor(MutedText))
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SAssignNew(DiceOutcomeText, STextBlock)
						.Text(FText::FromString(TEXT("SUCCESS")))
						.Font(MakeHudFont(true, 10))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.36f, 0.90f, 0.56f, 1.0f)))
					]
				]
			]
		]
	];

	RefreshCreatorVisuals();
	AppendLogEntry(
		TEXT("Dungeon Master"),
		TEXT("Welcome to Infinity World UE5. Forging realms with live AI storytelling and neural narration."),
		FLinearColor(0.92f, 0.85f, 0.65f, 1.0f));
	RefreshAll();

	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		SetHudMode(Bridge->CurrentScene.Id.IsEmpty() ? EIWHudMode::Landing : EIWHudMode::Playing);
		Bridge->CheckHealth();
		Bridge->UpdateMusicForCurrentScene(false);
	}
	else
	{
		SetHudMode(EIWHudMode::Landing);
	}
}

void SIWGameHudWidget::SetHealthStatus(bool bOnline)
{
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	const bool bHasKey = Bridge ? Bridge->HasActiveGeminiKey() : false;

	if (LandingApiKeyBtnText.IsValid())
	{
		LandingApiKeyBtnText->SetText(FText::FromString(
			bHasKey ? TEXT("✓ GEMINI AI KEY ACTIVE — MANAGE") : TEXT("SETUP FREE GEMINI AI KEY (60s)")));
	}

	if (!LandingHealthText.IsValid()) return;
	if (bOnline && bHasKey)
	{
		LandingHealthText->SetText(FText::FromString(TEXT("● Live Gemini AI DM + Free Neural Voice Ready (:8787)")));
		LandingHealthText->SetColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.90f, 0.58f, 1.0f)));
	}
	else if (bOnline)
	{
		LandingHealthText->SetText(FText::FromString(TEXT("● Server Ready (:8787) — Click 'Setup Free Gemini AI Key' above to enable full AI DM")));
		LandingHealthText->SetColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.78f, 0.36f, 1.0f)));
	}
	else
	{
		LandingHealthText->SetText(FText::FromString(TEXT("● Server Offline — Sunken Crypt works locally or start npm run dev")));
		LandingHealthText->SetColorAndOpacity(FSlateColor(FLinearColor(0.92f, 0.65f, 0.35f, 1.0f)));
	}
}

void SIWGameHudWidget::SetHudMode(EIWHudMode NewMode)
{
	CurrentMode = NewMode;
	if (LandingRoot.IsValid())
	{
		LandingRoot->SetVisibility(NewMode == EIWHudMode::Landing ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (CreatorRoot.IsValid())
	{
		CreatorRoot->SetVisibility(NewMode == EIWHudMode::CharacterCreator ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (ApiKeyRoot.IsValid())
	{
		ApiKeyRoot->SetVisibility(NewMode == EIWHudMode::ApiKeySetup ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (PlayingRoot.IsValid())
	{
		PlayingRoot->SetVisibility(NewMode == EIWHudMode::Playing ? EVisibility::SelfHitTestInvisible : EVisibility::Collapsed);
	}

	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		if (UWorld* World = Bridge->GetWorld())
		{
			for (TActorIterator<AIWTacticalCameraPawn> It(World); It; ++It)
			{
				if (AIWTacticalCameraPawn* Cam = *It)
				{
					Cam->SetAutoOrbitDiorama(NewMode != EIWHudMode::Playing);
					break;
				}
			}
		}

		if (NewMode == EIWHudMode::ApiKeySetup && ModalApiKeyInput.IsValid())
		{
			ModalApiKeyInput->SetText(FText::FromString(Bridge->CustomGeminiApiKey));
		}
		if (NewMode == EIWHudMode::CharacterCreator && ApiKeyInput.IsValid())
		{
			ApiKeyInput->SetText(FText::FromString(Bridge->CustomGeminiApiKey));
		}
	}

	if (NewMode == EIWHudMode::CharacterCreator)
	{
		RefreshCreatorVisuals();
	}
}

TSharedPtr<FSlateBrush> SIWGameHudWidget::GetOrCreateBrushForEntity(const FIWEntity& Ent)
{
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	if (!Bridge) return nullptr;

	UTexture2D* Tex = Bridge->GetOrLoadPortraitForEntity(Ent);
	if (!Tex) return nullptr;

	const FString CacheKey = Tex->GetPathName();
	if (TSharedPtr<FSlateBrush>* Found = PortraitBrushes.Find(CacheKey))
	{
		return *Found;
	}

	TSharedPtr<FSlateBrush> Brush = MakeShared<FSlateBrush>();
	Brush->SetResourceObject(Tex);
	Brush->ImageSize = FVector2D(44.0f, 44.0f);
	Brush->DrawAs = ESlateBrushDrawType::Image;
	PortraitBrushes.Add(CacheKey, Brush);
	return Brush;
}

void SIWGameHudWidget::RefreshAll()
{
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	if (!Bridge) return;

	if (SceneTitleText.IsValid())
	{
		const FString Title = Bridge->CurrentScene.Name.IsEmpty()
			? TEXT("INFINITY WORLD")
			: FString::Printf(TEXT("%s  ·  %s  (%dx%d)"),
				*Bridge->CurrentScene.Name.ToUpper(),
				*FormatDisplayLabel(Bridge->CurrentScene.Theme),
				Bridge->CurrentScene.Width,
				Bridge->CurrentScene.Depth);
		SceneTitleText->SetText(FText::FromString(Title));
	}

	const FString VoiceLabel = Bridge->bVoiceNarrationEnabled ? TEXT("Voice: ON") : TEXT("Voice: OFF");
	if (VoiceToggleText.IsValid()) VoiceToggleText->SetText(FText::FromString(VoiceLabel));
	if (LandingVoiceText.IsValid()) LandingVoiceText->SetText(FText::FromString(VoiceLabel));

	const FString MusicLabel = Bridge->bMusicEnabled ? TEXT("Music: ON") : TEXT("Music: OFF");
	if (MusicToggleText.IsValid()) MusicToggleText->SetText(FText::FromString(MusicLabel));
	if (LandingMusicText.IsValid()) LandingMusicText->SetText(FText::FromString(MusicLabel));

	if (LandingApiKeyBtnText.IsValid())
	{
		LandingApiKeyBtnText->SetText(FText::FromString(
			Bridge->HasActiveGeminiKey() ? TEXT("✓ GEMINI AI KEY ACTIVE — MANAGE") : TEXT("SETUP FREE GEMINI AI KEY (60s)")));
	}

	if (ContinueSaveBtn.IsValid())
	{
		ContinueSaveBtn->SetVisibility(Bridge->HasAnySaveSlot() ? EVisibility::Visible : EVisibility::Collapsed);
	}

	RefreshInitiativeBar();
	RefreshDrawerContents();

	if (PartyListBox.IsValid())
	{
		PartyListBox->ClearChildren();

		for (const FIWEntity& Ent : Bridge->CurrentEntities)
		{
			const bool bFriendly = (Ent.Faction == TEXT("party") || Ent.Faction == TEXT("npc"));
			const bool bSelected = (Ent.Id == Bridge->SelectedHeroId);
			const float Pct = Ent.MaxHp > 0 ? FMath::Clamp(static_cast<float>(Ent.Hp) / static_cast<float>(Ent.MaxHp), 0.0f, 1.0f) : 0.0f;

			const FLinearColor NameCol = Ent.Hp <= 0
				? FLinearColor(0.45f, 0.45f, 0.45f, 1.0f)
				: (bSelected ? FLinearColor(0.96f, 0.84f, 0.42f, 1.0f)
					: (bFriendly ? FLinearColor(0.68f, 0.92f, 0.75f, 1.0f) : FLinearColor(0.96f, 0.50f, 0.48f, 1.0f)));
			const FLinearColor BarCol = bFriendly
				? FLinearColor(0.20f, 0.78f, 0.42f, 1.0f)
				: FLinearColor(0.86f, 0.22f, 0.20f, 1.0f);

			const FString RoleRaw = !Ent.Archetype.IsEmpty() ? Ent.Archetype : (!Ent.TemplateName.IsEmpty() ? Ent.TemplateName : Ent.Faction);
			const FString RoleLabel = FormatDisplayLabel(RoleRaw);
			const FString HpText = FString::Printf(TEXT("HP %d/%d  ·  (%d, %d)"), Ent.Hp, Ent.MaxHp, Ent.X, Ent.Z);

			TSharedPtr<FSlateBrush> Portrait = GetOrCreateBrushForEntity(Ent);
			TSharedRef<SHorizontalBox> CardRow = SNew(SHorizontalBox);

			if (Portrait.IsValid())
			{
				CardRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
				[
					SNew(SBox).WidthOverride(44.0f).HeightOverride(44.0f)
					[
						SNew(SImage).Image(Portrait.Get())
					]
				];
			}

			CardRow->AddSlot().FillWidth(1.0f).VAlign(VAlign_Center)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock)
					.Text(FText::FromString(FString::Printf(TEXT("%s%s"), bSelected ? TEXT("★ ") : TEXT(""), *Ent.Name)))
					.Font(MakeHudFont(true, 10))
					.ColorAndOpacity(FSlateColor(NameCol))
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock)
					.Text(FText::FromString(RoleLabel))
					.Font(MakeHudFont(false, 9))
					.ColorAndOpacity(FSlateColor(FLinearColor(0.68f, 0.72f, 0.80f, 1.0f)))
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
				[
					SNew(SBox).HeightOverride(6.0f)
					[
						SNew(SProgressBar).Percent(Pct).FillColorAndOpacity(BarCol)
					]
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock)
					.Text(FText::FromString(HpText))
					.Font(MakeHudFont(false, 9))
					.ColorAndOpacity(FSlateColor(FLinearColor(0.75f, 0.80f, 0.88f, 1.0f)))
				]
			];

			PartyListBox->AddSlot()
				.AutoHeight()
				.Padding(FMargin(0.0f, 3.0f))
				[
					SNew(SBorder)
					.BorderImage(bSelected ? CardSelectedBrush.Get() : CardNormalBrush.Get())
					.Padding(6.0f)
					[
						SNew(SButton)
						.ButtonStyle(&CardButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnEntityCardClicked, Ent)
						[
							CardRow
						]
					]
				];
		}

		if (Bridge->CurrentEntities.Num() == 0)
		{
			PartyListBox->AddSlot().AutoHeight()
			[
				SNew(STextBlock)
				.Text(FText::FromString(TEXT("No active campaign loaded yet.")))
				.Font(MakeHudFont(false, 10))
				.ColorAndOpacity(FSlateColor(FLinearColor(0.65f, 0.70f, 0.78f, 1.0f)))
			];
		}
	}

	if (ChoicesRowBox.IsValid())
	{
		ChoicesRowBox->ClearChildren();
		const int32 MaxChoices = FMath::Min(4, Bridge->CurrentChoices.Num());
		for (int32 i = 0; i < MaxChoices; ++i)
		{
			const FString Choice = Bridge->CurrentChoices[i];
			const FString ShortLabel = Choice.Len() > 38 ? Choice.Left(35) + TEXT("...") : Choice;
			ChoicesRowBox->AddSlot()
				.AutoWidth()
				.Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
				[
					SNew(SButton)
					.ButtonStyle(&GhostButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnChoiceClicked, Choice)
					[
						SNew(STextBlock)
						.Text(FText::FromString(ShortLabel))
						.Font(MakeHudFont(false, 9))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.94f, 0.90f, 0.82f, 1.0f)))
					]
				];
		}
	}

	if (ClassAbilitiesRowBox.IsValid())
	{
		ClassAbilitiesRowBox->ClearChildren();
		const FIWEntity* SelectedHero = Bridge->FindEntityById(Bridge->SelectedHeroId);
		if (SelectedHero && SelectedHero->Abilities.Num() > 0)
		{
			const FLinearColor AbilityGold(0.96f, 0.84f, 0.44f, 1.0f);
			const int32 MaxAbil = FMath::Min(4, SelectedHero->Abilities.Num());
			for (int32 i = 0; i < MaxAbil; ++i)
			{
				const FString AbilId = SelectedHero->Abilities[i];
				const FString Label = FormatDisplayLabel(AbilId);
				ClassAbilitiesRowBox->AddSlot()
					.AutoWidth()
					.Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&PillSelectedButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnClassAbilityClicked, AbilId)
						[
							SNew(STextBlock)
							.Text(FText::FromString(Label))
							.Font(MakeHudFont(true, 10))
							.ColorAndOpacity(FSlateColor(AbilityGold))
						]
					];
			}
		}
	}
}

void SIWGameHudWidget::AppendLogEntry(const FString& Speaker, const FString& Message, const FLinearColor& Color)
{
	if (!LogScrollBox.IsValid()) return;
	const FString Clean = UIWGameBridgeSubsystem::CleanDisplayMarkdown(Message);
	const FString Formatted = FString::Printf(TEXT("[%s] %s"), *Speaker, *Clean);
	LogScrollBox->AddSlot()
		.Padding(FMargin(0.0f, 2.5f))
		[
			SNew(STextBlock)
			.Text(FText::FromString(Formatted))
			.Font(MakeHudFont(false, 10))
			.AutoWrapText(true)
			.ColorAndOpacity(FSlateColor(Color))
		];
	LogScrollBox->ScrollToEnd();
}

void SIWGameHudWidget::SetStatusBanner(const FString& StatusText)
{
	if (StatusBannerText.IsValid())
	{
		StatusBannerText->SetText(FText::FromString(StatusText));
	}
}

void SIWGameHudWidget::RefreshCreatorVisuals()
{
	if (CreatorHeroPreviewNameText.IsValid())
	{
		CreatorHeroPreviewNameText->SetText(FText::FromString(
			DraftSpec.HeroName.TrimStartAndEnd().IsEmpty() ? TEXT("Unnamed Wanderer") : DraftSpec.HeroName));
	}
	if (CreatorBuildPreviewText.IsValid())
	{
		CreatorBuildPreviewText->SetText(FText::FromString(FString::Printf(
			TEXT("%s %s  ·  %s"),
			*FormatDisplayLabel(DraftSpec.Race),
			*FormatDisplayLabel(DraftSpec.Archetype),
			*FormatDisplayLabel(DraftSpec.Origin))));
	}
	if (CreatorClassDescText.IsValid())
	{
		CreatorClassDescText->SetText(FText::FromString(GetArchetypeBlurb(DraftSpec.Archetype)));
	}
	if (CreatorRealmBadgeText.IsValid())
	{
		CreatorRealmBadgeText->SetText(FText::FromString(FString::Printf(
			TEXT("Realm: %s"),
			DraftSpec.PremiseTitle.IsEmpty() ? *FormatDisplayLabel(DraftSpec.PremiseTheme) : *DraftSpec.PremiseTitle)));
	}

	if (CreatorPortraitImage.IsValid())
	{
		if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
		{
			if (UTexture2D* Tex = Bridge->GetOrLoadPortraitByArchetype(DraftSpec.Archetype))
			{
				if (!CreatorPortraitBrush.IsValid())
				{
					CreatorPortraitBrush = MakeShared<FSlateBrush>();
					CreatorPortraitBrush->ImageSize = FVector2D(196.0f, 196.0f);
					CreatorPortraitBrush->DrawAs = ESlateBrushDrawType::Image;
				}
				CreatorPortraitBrush->SetResourceObject(Tex);
				CreatorPortraitImage->SetImage(CreatorPortraitBrush.Get());
			}
		}
	}

	for (const TPair<FString, TSharedPtr<SButton>>& Pair : ClassButtons)
	{
		if (Pair.Value.IsValid())
		{
			Pair.Value->SetButtonStyle(Pair.Key.Equals(DraftSpec.Archetype, ESearchCase::IgnoreCase) ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
		}
	}
	for (const TPair<FString, TSharedPtr<SButton>>& Pair : RaceButtons)
	{
		if (Pair.Value.IsValid())
		{
			Pair.Value->SetButtonStyle(Pair.Key.Equals(DraftSpec.Race, ESearchCase::IgnoreCase) ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
		}
	}
	for (const TPair<FString, TSharedPtr<SButton>>& Pair : OriginButtons)
	{
		if (Pair.Value.IsValid())
		{
			Pair.Value->SetButtonStyle(Pair.Key.Equals(DraftSpec.Origin, ESearchCase::IgnoreCase) ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
		}
	}
	for (const TPair<FString, TSharedPtr<SButton>>& Pair : RealmButtons)
	{
		if (Pair.Value.IsValid())
		{
			Pair.Value->SetButtonStyle(Pair.Key.Equals(DraftSpec.PremiseTheme, ESearchCase::IgnoreCase) ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
		}
	}
}

FReply SIWGameHudWidget::OnOpenCreatorClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	}
	PreviousModeBeforeCreator = (CurrentMode == EIWHudMode::Playing) ? EIWHudMode::Playing : EIWHudMode::Landing;
	SetHudMode(EIWHudMode::CharacterCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCloseCreatorClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	}
	SetHudMode(PreviousModeBeforeCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnOpenApiKeyModalClicked()
{
	PreviousModeBeforeCreator = (CurrentMode == EIWHudMode::Playing) ? EIWHudMode::Playing : EIWHudMode::Landing;
	SetHudMode(EIWHudMode::ApiKeySetup);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCloseApiKeyModalClicked()
{
	SetHudMode(PreviousModeBeforeCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnLaunchGoogleAIStudioClicked()
{
	FPlatformProcess::LaunchURL(TEXT("https://aistudio.google.com/apikey"), nullptr, nullptr);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSaveApiKeyClicked()
{
	if (!ModalApiKeyInput.IsValid()) return FReply::Handled();
	const FString Key = ModalApiKeyInput->GetText().ToString().TrimStartAndEnd();
	if (Key.IsEmpty())
	{
		if (ModalApiKeyStatusText.IsValid())
		{
			ModalApiKeyStatusText->SetText(FText::FromString(TEXT("Please paste your AIzaSy... key first.")));
			ModalApiKeyStatusText->SetColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.55f, 0.45f, 1.0f)));
		}
		return FReply::Handled();
	}

	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->SaveGeminiApiKey(Key);
	}
	if (ModalApiKeyStatusText.IsValid())
	{
		ModalApiKeyStatusText->SetText(FText::FromString(TEXT("✓ Gemini API Key saved & activated! Full AI DM unlocked.")));
		ModalApiKeyStatusText->SetColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.90f, 0.58f, 1.0f)));
	}
	RefreshAll();
	SetHudMode(PreviousModeBeforeCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnClearApiKeyClicked()
{
	if (ModalApiKeyInput.IsValid())
	{
		ModalApiKeyInput->SetText(FText::GetEmpty());
	}
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->ClearGeminiApiKey();
	}
	if (ModalApiKeyStatusText.IsValid())
	{
		ModalApiKeyStatusText->SetText(FText::FromString(TEXT("Saved key cleared. Paste a new key above whenever ready.")));
		ModalApiKeyStatusText->SetColorAndOpacity(FSlateColor(FLinearColor(0.85f, 0.78f, 0.55f, 1.0f)));
	}
	RefreshAll();
	return FReply::Handled();
}

void SIWGameHudWidget::OnHeroNameChanged(const FText& NewText)
{
	DraftSpec.HeroName = NewText.ToString();
	if (CreatorHeroPreviewNameText.IsValid())
	{
		CreatorHeroPreviewNameText->SetText(FText::FromString(
			DraftSpec.HeroName.TrimStartAndEnd().IsEmpty() ? TEXT("Unnamed Wanderer") : DraftSpec.HeroName));
	}
}

void SIWGameHudWidget::OnApiKeyChanged(const FText& NewText)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->CustomGeminiApiKey = NewText.ToString().TrimStartAndEnd();
	}
}

FReply SIWGameHudWidget::OnSelectClass(FString ClassId)
{
	DraftSpec.Archetype = ClassId;
	RefreshCreatorVisuals();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectRace(FString RaceId)
{
	DraftSpec.Race = RaceId;
	RefreshCreatorVisuals();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectOrigin(FString OriginId)
{
	DraftSpec.Origin = OriginId;
	RefreshCreatorVisuals();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectWorldPreset(FString PresetId)
{
	DraftSpec.PremiseTheme = PresetId;
	if (PresetId == TEXT("crypt"))
	{
		DraftSpec.PremiseTitle = TEXT("The Sunken Crypt of Ash");
		DraftSpec.PremiseText = TEXT("You stand before the breached seal of an ancient catacomb. Cold air drifts up from the stone staircase, carrying ancient incense and danger.");
	}
	else if (PresetId == TEXT("forest"))
	{
		DraftSpec.PremiseTitle = TEXT("Camp in the Whispering Woods");
		DraftSpec.PremiseText = TEXT("Deep within the ancient canopy of the Whispering Woods, firelight dances across towering pines while strange tracks circle the stone shrine.");
	}
	else if (PresetId == TEXT("tavern"))
	{
		DraftSpec.PremiseTitle = TEXT("The Hearth & Tankard");
		DraftSpec.PremiseText = TEXT("Stepping out of an autumn storm into the Hearth & Tankard tavern, the barkeep slides over a sealed bounty parchment with a warning glance.");
	}
	else if (PresetId == TEXT("vampire"))
	{
		DraftSpec.PremiseTitle = TEXT("The Sanguine Court");
		DraftSpec.PremiseText = TEXT("Beneath crimson stained glass in a candlelit gothic cathedral, silver goblets glint as vampire courtiers turn their gaze toward your party.");
	}
	else
	{
		DraftSpec.PremiseTitle = TEXT("Edge of the Abyssal Rift");
		DraftSpec.PremiseText = TEXT("Violent amethyst lightning tears open reality above obsidian ruins as eldritch cultists chant beside an unstable Infinity Rift.");
	}
	if (PremiseTextInput.IsValid())
	{
		PremiseTextInput->SetText(FText::FromString(DraftSpec.PremiseText));
	}
	RefreshCreatorVisuals();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnBeginAdventureClicked()
{
	if (HeroNameInput.IsValid())
	{
		DraftSpec.HeroName = HeroNameInput->GetText().ToString().TrimStartAndEnd();
	}
	if (PremiseTextInput.IsValid())
	{
		DraftSpec.PremiseText = PremiseTextInput->GetText().ToString().TrimStartAndEnd();
	}
	if (ApiKeyInput.IsValid())
	{
		if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
		{
			const FString Entered = ApiKeyInput->GetText().ToString().TrimStartAndEnd();
			if (!Entered.IsEmpty() && Entered != Bridge->CustomGeminiApiKey)
			{
				Bridge->SaveGeminiApiKey(Entered);
			}
		}
	}
	SetHudMode(EIWHudMode::Playing);
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->StartCustomCampaign(DraftSpec);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnLoadSunkenCryptClicked()
{
	SetHudMode(EIWHudMode::Playing);
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->LoadSampleCryptOffline();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnTestVoiceClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->RequestNarrationAudio(
			TEXT("Cold stone greets your boots. \"Keep your blades sharp!\" Brannoc warns as shadows stir in the sunken crypt."));
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnToggleVoiceClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->bVoiceNarrationEnabled = !Bridge->bVoiceNarrationEnabled;
		if (!Bridge->bVoiceNarrationEnabled)
		{
			Bridge->StopNarrationAudio();
		}
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnToggleMusicClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->SetMusicEnabled(!Bridge->bMusicEnabled);
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSendActionClicked()
{
	if (!ActionInputBox.IsValid()) return FReply::Handled();
	const FString Text = ActionInputBox->GetText().ToString().TrimStartAndEnd();
	if (!Text.IsEmpty())
	{
		ActionInputBox->SetText(FText::GetEmpty());
		AppendLogEntry(TEXT("You"), Text, FLinearColor(0.55f, 0.85f, 1.0f, 1.0f));
		if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
		{
			Bridge->SendPlayerAction(Text);
		}
	}
	return FReply::Handled();
}

void SIWGameHudWidget::OnActionTextCommitted(const FText& Text, ETextCommit::Type CommitType)
{
	if (CommitType == ETextCommit::OnEnter)
	{
		OnSendActionClicked();
	}
}

FReply SIWGameHudWidget::OnChoiceClicked(FString ChoiceText)
{
	AppendLogEntry(TEXT("You"), ChoiceText, FLinearColor(0.55f, 0.85f, 1.0f, 1.0f));
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->SendPlayerAction(ChoiceText);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnEntityCardClicked(FIWEntity Entity)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		if (Entity.Faction == TEXT("party"))
		{
			Bridge->SelectHero(Entity.Id);
		}
		else if (Entity.Faction == TEXT("enemy"))
		{
			AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("Targeting %s!"), *Entity.Name), FLinearColor(0.95f, 0.55f, 0.50f, 1.0f));
			Bridge->AttackEntity(Entity);
		}
		else
		{
			AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("Approaching %s..."), *Entity.Name), FLinearColor(0.95f, 0.82f, 0.45f, 1.0f));
			Bridge->TalkToEntity(Entity);
		}
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnHotbarAttackClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->AttackNearestEnemy();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnHotbarCastClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->CastSignatureSpell();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnHotbarInspectClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->InspectRoom();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnHotbarInteractClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->InteractNearest();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnHotbarParleyClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->ParleyNearest();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnHotbarRestClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->ShortRestParty();
	return FReply::Handled();
}

void SIWGameHudWidget::Tick(const FGeometry& AllottedGeometry, const double InCurrentTime, const float InDeltaTime)
{
	SCompoundWidget::Tick(AllottedGeometry, InCurrentTime, InDeltaTime);

	if (DiceBannerRemainingSec > 0.0f)
	{
		DiceBannerRemainingSec -= InDeltaTime;
		if (DiceBannerRemainingSec <= 0.0f && DiceBannerRoot.IsValid())
		{
			DiceBannerRemainingSec = 0.0f;
			DiceBannerRoot->SetVisibility(EVisibility::Collapsed);
		}
	}
}

void SIWGameHudWidget::ShowDiceRollBanner(const FIWRollRecord& Roll)
{
	if (!DiceBannerRoot.IsValid()) return;

	if (DiceTotalText.IsValid())
	{
		DiceTotalText->SetText(FText::FromString(FString::Printf(TEXT("%d"), Roll.Total)));
	}
	if (DiceTitleText.IsValid())
	{
		const FString Actor = Roll.ActorName.IsEmpty() ? TEXT("Party") : Roll.ActorName;
		const FString Label = Roll.Label.IsEmpty() ? FormatDisplayLabel(Roll.Kind) : Roll.Label;
		DiceTitleText->SetText(FText::FromString(FString::Printf(TEXT("%s  —  %s"), *Actor, *Label)));
	}
	if (DiceBreakdownText.IsValid())
	{
		const FString ModStr = Roll.Modifier >= 0
			? FString::Printf(TEXT("+ %d"), Roll.Modifier)
			: FString::Printf(TEXT("- %d"), FMath::Abs(Roll.Modifier));
		const FString DcStr = Roll.bHasDC ? FString::Printf(TEXT("  ·  vs DC %d"), Roll.DC) : TEXT("");
		DiceBreakdownText->SetText(FText::FromString(FString::Printf(TEXT("d%d (%d) %s%s"), Roll.Sides, Roll.DieResult, *ModStr, *DcStr)));
	}
	if (DiceOutcomeText.IsValid())
	{
		if (Roll.bCritical)
		{
			DiceOutcomeText->SetText(FText::FromString(TEXT("CRITICAL TRIUMPH!")));
			DiceOutcomeText->SetColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.84f, 0.34f, 1.0f)));
		}
		else if (Roll.bHasDC)
		{
			DiceOutcomeText->SetText(FText::FromString(Roll.bSuccess ? TEXT("SUCCESS") : TEXT("FAILURE")));
			DiceOutcomeText->SetColorAndOpacity(FSlateColor(Roll.bSuccess ? FLinearColor(0.36f, 0.90f, 0.56f, 1.0f) : FLinearColor(0.94f, 0.38f, 0.36f, 1.0f)));
		}
		else
		{
			DiceOutcomeText->SetText(FText::FromString(FormatDisplayLabel(Roll.Kind).ToUpper()));
			DiceOutcomeText->SetColorAndOpacity(FSlateColor(FLinearColor(0.94f, 0.78f, 0.38f, 1.0f)));
		}
	}

	DiceBannerRemainingSec = 4.5f;
	DiceBannerRoot->SetVisibility(EVisibility::SelfHitTestInvisible);
}

void SIWGameHudWidget::RefreshInitiativeBar()
{
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	if (!Bridge || !InitiativeBarBox.IsValid()) return;

	if (!Bridge->CurrentCombat.bActive || Bridge->CurrentCombat.Order.Num() == 0)
	{
		InitiativeBarBox->SetVisibility(EVisibility::Collapsed);
		return;
	}

	InitiativeBarBox->SetVisibility(EVisibility::SelfHitTestInvisible);
	if (InitiativeRoundText.IsValid())
	{
		InitiativeRoundText->SetText(FText::FromString(FString::Printf(TEXT("ROUND %d"), FMath::Max(1, Bridge->CurrentCombat.Round))));
	}
	if (InitiativeActionStateText.IsValid())
	{
		InitiativeActionStateText->SetText(FText::FromString(FString::Printf(
			TEXT("%s  ·  %s"),
			Bridge->CurrentCombat.bActionAvailable ? TEXT("Action Ready") : TEXT("Action Used"),
			Bridge->CurrentCombat.bBonusAvailable ? TEXT("Bonus Ready") : TEXT("Bonus Used"))));
	}

	if (InitiativeOrderRow.IsValid())
	{
		InitiativeOrderRow->ClearChildren();
		const int32 MaxShown = FMath::Min(8, Bridge->CurrentCombat.Order.Num());
		for (int32 i = 0; i < MaxShown; ++i)
		{
			const FString& EntId = Bridge->CurrentCombat.Order[i];
			const FIWEntity* Ent = Bridge->FindEntityById(EntId);
			const bool bIsCurrentTurn = (i == Bridge->CurrentCombat.TurnIndex);
			const bool bFriendly = !Ent || Ent->Faction == TEXT("party") || Ent->Faction == TEXT("npc");
			const FString Display = Ent ? Ent->Name.Left(14) : EntId.Left(12);
			const FLinearColor Col = bIsCurrentTurn
				? FLinearColor(0.98f, 0.85f, 0.42f, 1.0f)
				: (bFriendly ? FLinearColor(0.66f, 0.90f, 0.74f, 1.0f) : FLinearColor(0.94f, 0.50f, 0.48f, 1.0f));

			InitiativeOrderRow->AddSlot()
				.AutoWidth()
				.Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
				[
					SNew(SBorder)
					.BorderImage(bIsCurrentTurn ? CardSelectedBrush.Get() : CardNormalBrush.Get())
					.Padding(FMargin(8.0f, 3.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(Display))
						.Font(MakeHudFont(bIsCurrentTurn, 9))
						.ColorAndOpacity(FSlateColor(Col))
					]
				];
		}
	}

	if (ClassAbilitiesRowBox.IsValid())
	{
		ClassAbilitiesRowBox->ClearChildren();
		const FIWEntity* SelectedHero = Bridge->FindEntityById(Bridge->SelectedHeroId);
		if (SelectedHero && SelectedHero->Abilities.Num() > 0)
		{
			const FLinearColor AbilityGold(0.96f, 0.84f, 0.44f, 1.0f);
			const int32 MaxAbil = FMath::Min(4, SelectedHero->Abilities.Num());
			for (int32 i = 0; i < MaxAbil; ++i)
			{
				const FString AbilId = SelectedHero->Abilities[i];
				const FString Label = FormatDisplayLabel(AbilId);
				ClassAbilitiesRowBox->AddSlot()
					.AutoWidth()
					.Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&PillSelectedButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnClassAbilityClicked, AbilId)
						[
							SNew(STextBlock)
							.Text(FText::FromString(Label))
							.Font(MakeHudFont(true, 10))
							.ColorAndOpacity(FSlateColor(AbilityGold))
						]
					];
			}
		}
	}
}

FString SIWGameHudWidget::FormatAttrMod(int32 Score)
{
	const int32 Mod = FMath::FloorToInt(static_cast<float>(Score - 10) * 0.5f);
	return Mod >= 0
		? FString::Printf(TEXT("%d (+%d)"), Score, Mod)
		: FString::Printf(TEXT("%d (%d)"), Score, Mod);
}

FLinearColor SIWGameHudWidget::GetRarityColor(const FString& Rarity)
{
	const FString R = Rarity.ToLower();
	if (R == TEXT("uncommon")) return FLinearColor(0.36f, 0.86f, 0.52f, 1.0f);
	if (R == TEXT("rare")) return FLinearColor(0.38f, 0.68f, 0.98f, 1.0f);
	if (R == TEXT("epic")) return FLinearColor(0.74f, 0.48f, 0.98f, 1.0f);
	if (R == TEXT("legendary")) return FLinearColor(0.96f, 0.78f, 0.28f, 1.0f);
	return FLinearColor(0.92f, 0.90f, 0.84f, 1.0f);
}

void SIWGameHudWidget::RefreshDrawerContents()
{
	auto UpdateTabBtn = [this](TSharedPtr<SButton> Btn, EIWDrawerTab Tab)
	{
		if (Btn.IsValid())
		{
			Btn->SetButtonStyle(ActiveDrawerTab == Tab ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
		}
	};
	UpdateTabBtn(SheetTabBtn, EIWDrawerTab::Character);
	UpdateTabBtn(BagTabBtn, EIWDrawerTab::Inventory);
	UpdateTabBtn(QuestsTabBtn, EIWDrawerTab::Quests);
	UpdateTabBtn(SavesTabBtn, EIWDrawerTab::Saves);

	if (!DrawerRoot.IsValid() || !DrawerContentBox.IsValid()) return;
	if (ActiveDrawerTab == EIWDrawerTab::None)
	{
		DrawerRoot->SetVisibility(EVisibility::Collapsed);
		return;
	}

	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	if (!Bridge) return;

	DrawerRoot->SetVisibility(EVisibility::Visible);
	DrawerContentBox->ClearChildren();

	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	if (ActiveDrawerTab == EIWDrawerTab::Character)
	{
		if (DrawerTitleText.IsValid()) DrawerTitleText->SetText(FText::FromString(TEXT("CHARACTER SHEET")));
		const FIWEntity* Hero = Bridge->FindEntityById(Bridge->SelectedHeroId);
		if (!Hero)
		{
			DrawerContentBox->AddSlot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("Select a party member to inspect attributes.")))
				.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
			];
			return;
		}

		TSharedPtr<FSlateBrush> Portrait = GetOrCreateBrushForEntity(*Hero);
		TSharedRef<SHorizontalBox> HeaderRow = SNew(SHorizontalBox);
		if (Portrait.IsValid())
		{
			HeaderRow->AddSlot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 10.0f, 0.0f))
			[
				SNew(SBorder).BorderImage(PortraitFrameBrush.Get()).Padding(3.0f)
				[
					SNew(SBox).WidthOverride(56.0f).HeightOverride(56.0f)
					[
						SNew(SImage).Image(Portrait.Get())
					]
				]
			];
		}
		HeaderRow->AddSlot().FillWidth(1.0f).VAlign(VAlign_Center)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(Hero->Name))
				.Font(MakeTitleFont(13, true)).ColorAndOpacity(FSlateColor(GoldText))
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("Lv %d %s %s  (%d XP)"),
					Hero->Level, *FormatDisplayLabel(Hero->Race), *FormatDisplayLabel(Hero->Archetype), Hero->Xp)))
				.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("HP %d/%d  ·  AC %d  ·  SPD %d"),
					Hero->Hp, Hero->MaxHp, Hero->Defense, Hero->Speed)))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(MutedText))
			]
		];
		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))[ HeaderRow ];

		auto AddAttrPair = [this, &GoldText, &IvoryText](const FString& L1, const FString& V1, const FString& L2, const FString& V2)
		{
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
				[
					SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 5.0f))
					[
						SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s:  %s"), *L1, *V1)))
						.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
					]
				]
				+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 5.0f))
					[
						SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s:  %s"), *L2, *V2)))
						.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
					]
				]
			];
		};
		AddAttrPair(TEXT("MGT"), FormatAttrMod(Hero->Might), TEXT("AGI"), FormatAttrMod(Hero->Agility));
		AddAttrPair(TEXT("RES"), FormatAttrMod(Hero->Resilience), TEXT("INT"), FormatAttrMod(Hero->Intellect));
		AddAttrPair(TEXT("AWR"), FormatAttrMod(Hero->Awareness), TEXT("PRE"), FormatAttrMod(Hero->Presence));

		if (Hero->Conditions.Num() > 0)
		{
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 8.0f, 0.0f, 2.0f))
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("ACTIVE CONDITIONS")))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
			];
			DrawerContentBox->AddSlot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(FString::Join(Hero->Conditions, TEXT(" · "))))
				.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.65f, 0.38f, 1.0f))).AutoWrapText(true)
			];
		}

		if (Hero->Abilities.Num() > 0)
		{
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 8.0f, 0.0f, 4.0f))
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("KNOWN ABILITIES")))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
			];
			for (const FString& Abil : Hero->Abilities)
			{
				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 1.5f))
				[
					SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("• %s"), *FormatDisplayLabel(Abil))))
					.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
				];
			}
		}
	}
	else if (ActiveDrawerTab == EIWDrawerTab::Inventory)
	{
		if (DrawerTitleText.IsValid()) DrawerTitleText->SetText(FText::FromString(TEXT("PARTY INVENTORY")));
		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
		[
			SNew(SBorder).BorderImage(CardSelectedBrush.Get()).Padding(FMargin(10.0f, 6.0f))
			[
				SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("Treasury:  %d gp  ·  %d items"), Bridge->PartyGold, Bridge->PartyInventory.Num())))
				.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
			]
		];

		for (const FIWItem& Item : Bridge->PartyInventory)
		{
			const FLinearColor RarityCol = GetRarityColor(Item.Rarity);
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.5f))
			[
				SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 6.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("%dx %s  [%s]"), FMath::Max(1, Item.Quantity), *Item.Name, *FormatDisplayLabel(Item.Kind))))
						.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(RarityCol)).AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(Item.Description))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
						.Visibility(Item.Description.IsEmpty() ? EVisibility::Collapsed : EVisibility::Visible)
					]
				]
			];
		}
		if (Bridge->PartyInventory.Num() == 0)
		{
			DrawerContentBox->AddSlot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("Your party pack is currently empty.")))
				.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(MutedText))
			];
		}
	}
	else if (ActiveDrawerTab == EIWDrawerTab::Quests)
	{
		if (DrawerTitleText.IsValid()) DrawerTitleText->SetText(FText::FromString(TEXT("QUEST CHRONICLE")));
		for (const FIWQuest& Q : Bridge->ActiveQuests)
		{
			const bool bDone = Q.Status.Equals(TEXT("done"), ESearchCase::IgnoreCase);
			const FLinearColor StatusCol = bDone
				? FLinearColor(0.38f, 0.88f, 0.56f, 1.0f)
				: GoldText;
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
			[
				SNew(SBorder).BorderImage(bDone ? CardNormalBrush.Get() : CardSelectedBrush.Get()).Padding(FMargin(10.0f, 8.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("[%s] %s"), *Q.Status.ToUpper(), *Q.Title)))
						.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(StatusCol)).AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(Q.Note))
						.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Join(Q.Objectives, TEXT("\n"))))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
						.Visibility(Q.Objectives.Num() > 0 ? EVisibility::Visible : EVisibility::Collapsed)
					]
				]
			];
		}
		if (Bridge->ActiveQuests.Num() == 0)
		{
			DrawerContentBox->AddSlot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("No active quests recorded yet. Speak to NPCs or investigate ruins!")))
				.Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
			];
		}
	}
	else if (ActiveDrawerTab == EIWDrawerTab::Saves)
	{
		if (DrawerTitleText.IsValid()) DrawerTitleText->SetText(FText::FromString(TEXT("SAVE & LOAD CAMPAIGN")));
		for (int32 SlotIdx = 1; SlotIdx <= 3; ++SlotIdx)
		{
			const FString Summary = Bridge->GetSaveSlotSummary(SlotIdx);
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f))
			[
				SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(10.0f, 8.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("CAMPAIGN SLOT %d"), SlotIdx)))
						.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 6.0f))
					[
						SNew(STextBlock).Text(FText::FromString(Summary))
						.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
						[
							SNew(SButton).ButtonStyle(&PrimaryGoldButtonStyle).OnClicked(this, &SIWGameHudWidget::OnSaveSlotClicked, SlotIdx)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("Save Here")))
								.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
							]
						]
						+ SHorizontalBox::Slot().AutoWidth()
						[
							SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnLoadSlotClicked, SlotIdx)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("Load")))
								.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
							]
						]
					]
				]
			];
		}
	}
}

FReply SIWGameHudWidget::OnContinueSavedClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		for (int32 SlotIdx = 1; SlotIdx <= 3; ++SlotIdx)
		{
			if (Bridge->LoadCampaignSlot(SlotIdx))
			{
				SetHudMode(EIWHudMode::Playing);
				break;
			}
		}
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnToggleDrawerTab(EIWDrawerTab Tab)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	}
	ActiveDrawerTab = (ActiveDrawerTab == Tab || Tab == EIWDrawerTab::None) ? EIWDrawerTab::None : Tab;
	RefreshDrawerContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSaveSlotClicked(int32 SlotIndex)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->SaveCampaignSlot(SlotIndex);
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnLoadSlotClicked(int32 SlotIndex)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		if (Bridge->LoadCampaignSlot(SlotIndex))
		{
			SetHudMode(EIWHudMode::Playing);
			RefreshAll();
		}
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnEndTurnClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->EndCombatTurn();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnClassAbilityClicked(FString AbilityName)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("%s prepares [%s]..."), *Bridge->GetSelectedHeroName(), *FormatDisplayLabel(AbilityName)), FLinearColor(0.94f, 0.80f, 0.42f, 1.0f));
		Bridge->UseClassAbility(AbilityName);
	}
	return FReply::Handled();
}
