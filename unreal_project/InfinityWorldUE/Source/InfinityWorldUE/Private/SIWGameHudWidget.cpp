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
#include "Rendering/DrawElements.h"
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

	struct FIWStartingTierInfo
	{
		int32 Level;
		const TCHAR* Title;
		const TCHAR* CrLabel;
		const TCHAR* Desc;
	};

	const FIWStartingTierInfo GStartingTiers[] = {
		{ 1, TEXT("Lv 1 Novice"), TEXT("CR 1/4"), TEXT("Standard starter party. 1st-level spells, classic skirmishes.") },
		{ 2, TEXT("Lv 2 Adventurer"), TEXT("CR 1/2"), TEXT("Extra vitality, class features & tactical stamina.") },
		{ 3, TEXT("Lv 3 Heroic"), TEXT("CR 1"), TEXT("Subclasses unlocked! Whirlwind, Shadow Step, Smite & tougher foes.") },
		{ 4, TEXT("Lv 4 Veteran"), TEXT("CR 2"), TEXT("Feats unlocked, enhanced combat attributes & stamina.") },
		{ 5, TEXT("Lv 5 Master"), TEXT("CR 3"), TEXT("Major power spike! Extra Attack, 3rd-level spells.") },
		{ 6, TEXT("Lv 6 Champion"), TEXT("CR 4"), TEXT("Hardened combatants battling monstrous dungeon horrors.") },
		{ 8, TEXT("Lv 8 Legend"), TEXT("CR 5+"), TEXT("Epic high-tier play facing ancient wyrms and planar overlords.") },
	};

	struct FIWTraitDef
	{
		const TCHAR* Id;
		const TCHAR* Name;
		const TCHAR* AllowedClass; // "" for universal
		const TCHAR* Summary;
	};

	const FIWTraitDef GTraitsCatalog[] = {
		{ TEXT("tenacious_spirit"), TEXT("Tenacious Spirit"), TEXT(""), TEXT("+3 Max HP and grit on death saving throws.") },
		{ TEXT("fleet_footed"), TEXT("Fleet Footed"), TEXT(""), TEXT("+1 Movement speed cell every tactical turn.") },
		{ TEXT("arcane_initiate"), TEXT("Arcane Initiate"), TEXT(""), TEXT("+1 Intellect checks and arcane weave sensitivity.") },
		{ TEXT("iron_nerve"), TEXT("Iron Nerve"), TEXT(""), TEXT("+1 Awareness checks and ambush resistance.") },
		{ TEXT("shield_bastion"), TEXT("Shield Bastion"), TEXT("vanguard"), TEXT("+1 Defense; protects adjacent party members.") },
		{ TEXT("reckless_momentum"), TEXT("Reckless Momentum"), TEXT("vanguard"), TEXT("+2 melee damage after moving 3+ tiles before striking.") },
		{ TEXT("shadow_prowler"), TEXT("Shadow Prowler"), TEXT("shadowblade"), TEXT("Hidden stance costs 0 movement; +1d6 sneak damage.") },
		{ TEXT("viper_reflexes"), TEXT("Viper Reflexes"), TEXT("shadowblade"), TEXT("Critical strikes inflict Poisoned for 2 turns.") },
		{ TEXT("arcane_weaver"), TEXT("Arcane Weaver"), TEXT("arcanist"), TEXT("Spell criticals restore 1 expended spell slot.") },
		{ TEXT("elemental_affinity"), TEXT("Elemental Affinity"), TEXT("arcanist"), TEXT("Fire and Cold spells deal +2 bonus elemental damage.") },
		{ TEXT("divine_conduit"), TEXT("Divine Conduit"), TEXT("warden"), TEXT("Casting a heal also restores +2 HP to yourself.") },
		{ TEXT("righteous_smiter"), TEXT("Righteous Smiter"), TEXT("warden"), TEXT("Melee hits deal +1d6 radiant damage vs undead & fiends.") },
		{ TEXT("deadeye_sniper"), TEXT("Deadeye Sniper"), TEXT("ranger"), TEXT("+2 range tiles on bow & javelin attacks.") },
		{ TEXT("beast_stalker"), TEXT("Beast Stalker"), TEXT("ranger"), TEXT("+2 bonus damage against marked enemies.") },
		{ TEXT("cutting_satire"), TEXT("Cutting Satire"), TEXT("bard"), TEXT("Vicious Mockery inflicts Disadvantage + 1d4 psychic.") },
		{ TEXT("inspiring_aria"), TEXT("Inspiring Aria"), TEXT("bard"), TEXT("Inspired allies recover +3 HP and +1 Speed.") },
		{ TEXT("eldritch_spear"), TEXT("Eldritch Spear"), TEXT("warlock"), TEXT("Eldritch Blast range extended by +4 tiles.") },
		{ TEXT("dark_resilience"), TEXT("Dark Resilience"), TEXT("warlock"), TEXT("Gain +3 temporary HP when an enemy falls.") },
		{ TEXT("ki_deflection"), TEXT("Ki Deflection"), TEXT("monk"), TEXT("Deflect incoming missiles using Agility reflexes.") },
		{ TEXT("flurry_mastery"), TEXT("Flurry Mastery"), TEXT("monk"), TEXT("Bonus unarmed strike deals +2 impact damage.") },
	};
}

/**
 * Custom Slate vector 20-sided icosahedron (d20) widget supporting smooth spin, bounce scale,
 * and dynamic gold/emerald/crimson facet rim highlights without external sprite sheets.
 */
class SIWD20DieWidget : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SIWD20DieWidget) {}
		SLATE_ARGUMENT(FSlateFontInfo, Font)
	SLATE_END_ARGS()

	void Construct(const FArguments& InArgs)
	{
		SetRenderTransformPivot(FVector2D(0.5f, 0.5f));
		ChildSlot
		[
			SNew(SBox)
			.WidthOverride(112.0f)
			.HeightOverride(112.0f)
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SAssignNew(FaceNumberText, STextBlock)
				.Text(FText::FromString(TEXT("20")))
				.Font(InArgs._Font)
				.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
				.Justification(ETextJustify::Center)
			]
		];
	}

	void SetVisualState(int32 DisplayNumber, const FLinearColor& InRimColor, const FLinearColor& InFacetColor, float AngleRad, float Scale)
	{
		RimColor = InRimColor;
		FacetColor = InFacetColor;
		if (FaceNumberText.IsValid())
		{
			FaceNumberText->SetText(FText::FromString(FString::Printf(TEXT("%d"), DisplayNumber)));
			FaceNumberText->SetColorAndOpacity(FSlateColor(InRimColor * 0.25f + FLinearColor(0.75f, 0.75f, 0.75f, 1.0f)));
		}
		SetRenderTransform(FSlateRenderTransform(Concatenate(FScale2f(Scale, Scale), FQuat2f(AngleRad))));
	}

	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& AllottedGeometry, const FSlateRect& MyCullingRect,
		FSlateWindowElementList& OutDrawElements, int32 LayerId, const FWidgetStyle& InWidgetStyle, bool bParentEnabled) const override
	{
		const FVector2D Size = AllottedGeometry.GetLocalSize();
		const FVector2D Center = Size * 0.5f;
		const float OuterR = FMath::Min(Size.X, Size.Y) * 0.43f;
		const float GlowR = OuterR + 4.0f;
		const float InnerR = OuterR * 0.54f;

		TArray<FVector2D> OuterHex;
		TArray<FVector2D> GlowHex;
		OuterHex.Reserve(7);
		GlowHex.Reserve(7);
		for (int32 i = 0; i <= 6; ++i)
		{
			const float Ang = FMath::DegreesToRadians(static_cast<float>(i % 6) * 60.0f - 90.0f);
			const FVector2D Dir(FMath::Cos(Ang), FMath::Sin(Ang));
			OuterHex.Add(Center + Dir * OuterR);
			GlowHex.Add(Center + Dir * GlowR);
		}

		FVector2D InnerTri[3];
		for (int32 i = 0; i < 3; ++i)
		{
			const float Ang = FMath::DegreesToRadians(static_cast<float>(i) * 120.0f - 90.0f);
			InnerTri[i] = Center + FVector2D(FMath::Cos(Ang), FMath::Sin(Ang)) * InnerR;
		}

		// Soft outer aura ring
		FLinearColor GlowCol = RimColor;
		GlowCol.A = 0.36f;
		FSlateDrawElement::MakeLines(OutDrawElements, LayerId, AllottedGeometry.ToPaintGeometry(), GlowHex, ESlateDrawEffect::None, GlowCol, true, 5.5f);

		// Inner icosahedron triangular face & faceted spokes connecting outer hex vertices
		TArray<FVector2D> InnerTriLoop = { InnerTri[0], InnerTri[1], InnerTri[2], InnerTri[0] };
		FSlateDrawElement::MakeLines(OutDrawElements, LayerId + 1, AllottedGeometry.ToPaintGeometry(), InnerTriLoop, ESlateDrawEffect::None, FacetColor, true, 1.8f);

		auto DrawEdge = [&](const FVector2D& A, const FVector2D& B)
		{
			TArray<FVector2D> Seg = { A, B };
			FSlateDrawElement::MakeLines(OutDrawElements, LayerId + 1, AllottedGeometry.ToPaintGeometry(), Seg, ESlateDrawEffect::None, FacetColor, true, 1.35f);
		};
		DrawEdge(OuterHex[0], InnerTri[0]);
		DrawEdge(OuterHex[1], InnerTri[0]);
		DrawEdge(OuterHex[1], InnerTri[1]);
		DrawEdge(OuterHex[2], InnerTri[1]);
		DrawEdge(OuterHex[3], InnerTri[1]);
		DrawEdge(OuterHex[3], InnerTri[2]);
		DrawEdge(OuterHex[4], InnerTri[2]);
		DrawEdge(OuterHex[5], InnerTri[2]);
		DrawEdge(OuterHex[5], InnerTri[0]);

		// Crisp outer bevel border
		FSlateDrawElement::MakeLines(OutDrawElements, LayerId + 2, AllottedGeometry.ToPaintGeometry(), OuterHex, ESlateDrawEffect::None, RimColor, true, 2.8f);

		return SCompoundWidget::OnPaint(Args, AllottedGeometry, MyCullingRect, OutDrawElements, LayerId + 3, InWidgetStyle, bParentEnabled);
	}

private:
	TSharedPtr<STextBlock> FaceNumberText;
	FLinearColor RimColor = FLinearColor(0.95f, 0.78f, 0.34f, 1.0f);
	FLinearColor FacetColor = FLinearColor(0.75f, 0.62f, 0.32f, 0.85f);
};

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
		FLinearColor(0.022f, 0.024f, 0.038f, 0.94f), 10.0f, FLinearColor(0.78f, 0.60f, 0.28f, 0.85f), 1.5f);
	LandingCardBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.026f, 0.028f, 0.044f, 0.94f), 12.0f, GoldBorder, 2.0f);
	ShrineBackdropBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.018f, 0.020f, 0.032f, 0.88f), 14.0f, GoldBorder, 2.0f);
	SoftVeilBrush = MakeShared<FSlateColorBrush>(FLinearColor(0.010f, 0.012f, 0.020f, 0.48f));
	ThreatCardBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.115f, 0.052f, 0.062f, 0.94f), 7.0f, FLinearColor(0.72f, 0.24f, 0.22f, 0.85f), 1.3f);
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

	CrimsonBtnNormBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.24f, 0.075f, 0.075f, 0.96f), 6.0f, FLinearColor(0.82f, 0.28f, 0.24f, 0.88f), 1.3f);
	CrimsonBtnHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.34f, 0.105f, 0.105f, 1.0f), 6.0f, FLinearColor(0.96f, 0.42f, 0.36f, 1.0f), 1.6f);
	CrimsonActionButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	CrimsonActionButtonStyle
		.SetNormal(*CrimsonBtnNormBrush)
		.SetHovered(*CrimsonBtnHoverBrush)
		.SetPressed(*CrimsonBtnNormBrush)
		.SetNormalPadding(FMargin(10.0f, 5.0f))
		.SetPressedPadding(FMargin(10.0f, 6.0f, 10.0f, 4.0f));

	ArcaneBtnNormBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.075f, 0.135f, 0.245f, 0.96f), 6.0f, FLinearColor(0.32f, 0.62f, 0.94f, 0.88f), 1.3f);
	ArcaneBtnHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.110f, 0.195f, 0.345f, 1.0f), 6.0f, FLinearColor(0.50f, 0.78f, 1.00f, 1.0f), 1.6f);
	ArcaneActionButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	ArcaneActionButtonStyle
		.SetNormal(*ArcaneBtnNormBrush)
		.SetHovered(*ArcaneBtnHoverBrush)
		.SetPressed(*ArcaneBtnNormBrush)
		.SetNormalPadding(FMargin(10.0f, 5.0f))
		.SetPressedPadding(FMargin(10.0f, 6.0f, 10.0f, 4.0f));

	EmeraldBtnNormBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.065f, 0.190f, 0.120f, 0.96f), 6.0f, FLinearColor(0.28f, 0.78f, 0.48f, 0.88f), 1.3f);
	EmeraldBtnHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.095f, 0.265f, 0.170f, 1.0f), 6.0f, FLinearColor(0.45f, 0.92f, 0.62f, 1.0f), 1.6f);
	EmeraldActionButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	EmeraldActionButtonStyle
		.SetNormal(*EmeraldBtnNormBrush)
		.SetHovered(*EmeraldBtnHoverBrush)
		.SetPressed(*EmeraldBtnNormBrush)
		.SetNormalPadding(FMargin(10.0f, 5.0f))
		.SetPressedPadding(FMargin(10.0f, 6.0f, 10.0f, 4.0f));

	VioletBtnNormBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.155f, 0.095f, 0.235f, 0.96f), 6.0f, FLinearColor(0.66f, 0.44f, 0.92f, 0.88f), 1.3f);
	VioletBtnHoverBrush = MakeShared<FSlateRoundedBoxBrush>(
		FLinearColor(0.220f, 0.135f, 0.325f, 1.0f), 6.0f, FLinearColor(0.80f, 0.62f, 1.00f, 1.0f), 1.6f);
	VioletActionButtonStyle = FCoreStyle::Get().GetWidgetStyle<FButtonStyle>("Button");
	VioletActionButtonStyle
		.SetNormal(*VioletBtnNormBrush)
		.SetHovered(*VioletBtnHoverBrush)
		.SetPressed(*VioletBtnNormBrush)
		.SetNormalPadding(FMargin(10.0f, 5.0f))
		.SetPressedPadding(FMargin(10.0f, 6.0f, 10.0f, 4.0f));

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
	DraftSpec.Traits = { TEXT("tenacious_spirit"), TEXT("shield_bastion") };
	DraftSpec.PremiseTheme = TEXT("premise_driven");
	DraftSpec.StartingLevel = 1;

	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);
	const FLinearColor EmeraldText(0.42f, 0.90f, 0.62f, 1.0f);

	auto MakeCreatorTabBtn = [this, &IvoryText](EIWCreatorTab Tab, const FString& Label)
	{
		TSharedPtr<SButton> Btn;
		TSharedRef<SWidget> W = SAssignNew(Btn, SButton)
			.ButtonStyle(&PillNormalButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnSelectCreatorTab, Tab)
			[
				SNew(STextBlock)
				.Text(FText::FromString(Label))
				.Font(MakeHudFont(true, 10))
				.ColorAndOpacity(FSlateColor(IvoryText))
			];
		CreatorTabButtons.Add(Tab, Btn);
		return W;
	};

	TSharedRef<SWrapBox> ForgeTierWrap = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f));
	for (const FIWStartingTierInfo& Tier : GStartingTiers)
	{
		TSharedPtr<SButton> Btn;
		ForgeTierWrap->AddSlot()
		[
			SAssignNew(Btn, SButton)
			.ButtonStyle(&PillNormalButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnForgeSelectLevel, Tier.Level)
			[
				SNew(STextBlock)
				.Text(FText::FromString(FString::Printf(TEXT("%s (%s)"), Tier.Title, Tier.CrLabel)))
				.Font(MakeHudFont(true, 9))
				.ColorAndOpacity(FSlateColor(IvoryText))
			]
		];
		ForgeLevelButtons.Add(Tier.Level, Btn);
	}

	ChildSlot
	[
		SNew(SOverlay)

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 1: DARK FANTASY LANDING SHRINE OVER GLOWING 3D SANCTUARY DIORAMA
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(LandingRoot, SBorder)
			.BorderImage(SoftVeilBrush.Get())
			.Padding(FMargin(24.0f, 18.0f))
			[
				SNew(SVerticalBox)

				// ── Top Brand & Status Bar (matches original LandingPage.tsx) ──────
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(SBorder)
						.BorderImage(ObsidianPanelBrush.Get())
						.Padding(FMargin(14.0f, 6.0f))
						[
							SNew(STextBlock)
							.Text(FText::FromString(TEXT("INFINITY WORLD  ·  TACTICAL d20 + UNREAL ENGINE 5.9")))
							.Font(MakeTitleFont(9, false))
							.ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().FillWidth(1.0f) [ SNew(SSpacer) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnOpenApiKeyModalClicked)
						[
							SAssignNew(LandingApiKeyBtnText, STextBlock)
							.Text(FText::FromString(TEXT("SETUP FREE GEMINI AI KEY (60s)")))
							.Font(MakeHudFont(true, 9))
							.ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleMusicClicked)
						[
							SAssignNew(LandingMusicText, STextBlock)
							.Text(FText::FromString(TEXT("Music: ON")))
							.Font(MakeHudFont(false, 9))
							.ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleVoiceClicked)
						[
							SAssignNew(LandingVoiceText, STextBlock)
							.Text(FText::FromString(TEXT("Voice: ON")))
							.Font(MakeHudFont(false, 9))
							.ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
				]

				+ SVerticalBox::Slot().FillHeight(1.0f).HAlign(HAlign_Center).VAlign(VAlign_Center)
				[
					SNew(SBox)
					.WidthOverride(680.0f)
					[
						SNew(SBorder)
						.BorderImage(ShrineBackdropBrush.Get())
						.Padding(FMargin(32.0f, 24.0f))
						[
							SNew(SVerticalBox)

							// Gilded Emblem Crest + Title
							+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
							[
								SNew(SBorder)
								.BorderImage(PortraitFrameBrush.Get())
								.Padding(6.0f)
								[
									SNew(SBox)
									.WidthOverride(104.0f)
									.HeightOverride(104.0f)
									[
										CrestBrush.IsValid()
											? StaticCastSharedRef<SWidget>(SNew(SImage).Image(CrestBrush.Get()))
											: StaticCastSharedRef<SWidget>(SNew(SSpacer))
									]
								]
							]
							+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 2.0f))
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("INFINITE STORIES  ·  TACTICAL 3D TABLETOP")))
								.Font(MakeTitleFont(9, false))
								.ColorAndOpacity(FSlateColor(FLinearColor(0.88f, 0.74f, 0.38f, 0.98f)))
							]
							+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("INFINITY WORLD")))
								.Font(MakeTitleFont(38, true))
								.ShadowOffset(FVector2D(2.0f, 2.0f))
								.ShadowColorAndOpacity(FLinearColor(0.0f, 0.0f, 0.0f, 0.90f))
								.ColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.86f, 0.54f, 1.0f)))
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(54.0f, 0.0f, 54.0f, 2.0f))
							[
								SNew(SBox).HeightOverride(2.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(100.0f, 0.0f, 100.0f, 10.0f))
							[
								SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(EmberLineBrush.Get()) ]
							]
							+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(12.0f, 0.0f, 12.0f, 14.0f))
							[
								SNew(STextBlock)
								.AutoWrapText(true)
								.Justification(ETextJustify::Center)
								.Text(FText::FromString(TEXT("Imagine any adventure and watch your AI Dungeon Master build a playable 3D realm around your vision — complete with tactical turn-based combat and freeform roleplay.")))
								.Font(MakeSerifFont(11))
								.ColorAndOpacity(FSlateColor(IvoryText))
							]

							// Centerpiece Card: FORGE ADVENTURE
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(8.0f, 0.0f, 8.0f, 12.0f))
							[
								SNew(SBorder)
								.BorderImage(CardSelectedBrush.Get())
								.Padding(FMargin(24.0f, 16.0f))
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("BEGIN YOUR CUSTOM SAGA")))
										.Font(MakeTitleFont(10, false))
										.ColorAndOpacity(FSlateColor(GoldText))
									]
									+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("Enter the prompt of your dreams — the AI DM crafts the world")))
										.Font(MakeHudFont(false, 11))
										.ColorAndOpacity(FSlateColor(IvoryText))
									]
									+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
									[
										SNew(SBox).WidthOverride(340.0f).HeightOverride(48.0f)
										[
											SNew(SButton)
											.ButtonStyle(&PrimaryGoldButtonStyle)
											.HAlign(HAlign_Center)
											.VAlign(VAlign_Center)
											.OnClicked(this, &SIWGameHudWidget::OnOpenForgeClicked)
											[
												SNew(STextBlock)
												.Text(FText::FromString(TEXT("FORGE ADVENTURE")))
												.Font(MakeTitleFont(14, true))
												.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
											]
										]
									]
								]
							]

							// Rich Continue Last Adventure Card (when save exists)
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(8.0f, 0.0f, 8.0f, 10.0f))
							[
								SAssignNew(ContinueSaveBtn, SButton)
								.ButtonStyle(&GhostButtonStyle)
								.Visibility(EVisibility::Collapsed)
								.OnClicked(this, &SIWGameHudWidget::OnContinueSavedClicked)
								[
									SNew(SHorizontalBox)
									+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
									[
										SNew(SVerticalBox)
										+ SVerticalBox::Slot().AutoHeight()
										[
											SNew(STextBlock)
											.Text(FText::FromString(TEXT("CONTINUE LAST ADVENTURE")))
											.Font(MakeHudFont(true, 9))
											.ColorAndOpacity(FSlateColor(EmeraldText))
										]
										+ SVerticalBox::Slot().AutoHeight()
										[
											SAssignNew(LandingContinueSummaryText, STextBlock)
											.Text(FText::FromString(TEXT("Resume your latest saved campaign")))
											.Font(MakeHudFont(true, 11))
											.ColorAndOpacity(FSlateColor(IvoryText))
										]
									]
									+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("▶ RESUME")))
										.Font(MakeTitleFont(10, false))
										.ColorAndOpacity(FSlateColor(EmeraldText))
									]
								]
							]

							// Sleek Single-Row Secondary Navigation Ribbon
							+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 2.0f, 0.0f, 12.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
								[
									SNew(SButton)
									.ButtonStyle(&PillNormalButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnOpenSavedGamesClicked)
									[
										SAssignNew(LandingSavedCountText, STextBlock)
										.Text(FText::FromString(TEXT("Saved Games")))
										.Font(MakeHudFont(true, 9))
										.ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
								[
									SNew(SButton)
									.ButtonStyle(&PillNormalButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnOpenHeroVaultClicked)
									[
										SAssignNew(LandingVaultCountText, STextBlock)
										.Text(FText::FromString(TEXT("Hero Vault")))
										.Font(MakeHudFont(true, 9))
										.ColorAndOpacity(FSlateColor(GoldText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
								[
									SNew(SButton)
									.ButtonStyle(&PillNormalButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnOpenRulesCodexClicked)
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("Rules Codex")))
										.Font(MakeHudFont(true, 9))
										.ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
								[
									SNew(SButton)
									.ButtonStyle(&ArcaneActionButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnLoadSunkenCryptClicked)
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("Quick Crypt")))
										.Font(MakeHudFont(true, 9))
										.ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth()
								[
									SNew(SButton)
									.ButtonStyle(&GhostButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnTestVoiceClicked)
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("Test Voice")))
										.Font(MakeHudFont(false, 9))
										.ColorAndOpacity(FSlateColor(MutedText))
									]
								]
							]

							// Live Status Pill Footer
							+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
							[
								SNew(SBorder)
								.BorderImage(CardNormalBrush.Get())
								.Padding(FMargin(14.0f, 5.0f))
								[
									SAssignNew(LandingHealthText, STextBlock)
									.Text(FText::FromString(TEXT("● Connecting to AI Dungeon Master (:8787)...")))
									.Font(MakeHudFont(true, 9))
									.ColorAndOpacity(FSlateColor(FLinearColor(0.85f, 0.80f, 0.55f, 1.0f)))
								]
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 1B: FORGE YOUR ADVENTURE MODAL (Matches CustomPremiseModal.tsx)
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(ForgeAdventureRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBorder)
				.BorderImage(LandingCardBrush.Get())
				.Padding(FMargin(28.0f, 22.0f))
				[
					SNew(SBox)
					.WidthOverride(780.0f)
					.MaxDesiredHeight(680.0f)
					[
						SNew(SScrollBox)
						+ SScrollBox::Slot()
						[
							SNew(SVerticalBox)

							// Modal Header
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight()
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("FORGE YOUR ADVENTURE")))
										.Font(MakeTitleFont(18, true))
										.ColorAndOpacity(FSlateColor(GoldText))
									]
									+ SVerticalBox::Slot().AutoHeight()
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("Your story drives the entire world — write any premise and let the AI DM craft the opening 3D realm.")))
										.Font(MakeHudFont(false, 10))
										.ColorAndOpacity(FSlateColor(MutedText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
								[
									SNew(SButton)
									.ButtonStyle(&GhostButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnCloseForgeClicked)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("✕")))
										.Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
							[
								SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
							]

							// Saved Custom Prompts Shelf
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
							[
								SNew(SBorder)
								.BorderImage(CardNormalBrush.Get())
								.Padding(FMargin(12.0f, 8.0f))
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
									[
										SNew(SHorizontalBox)
										+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
										[
											SNew(STextBlock).Text(FText::FromString(TEXT("SAVED CUSTOM PROMPTS")))
											.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
										]
										+ SHorizontalBox::Slot().AutoWidth()
										[
											SNew(SButton)
											.ButtonStyle(&GhostButtonStyle)
											.OnClicked(this, &SIWGameHudWidget::OnForgeNewBlankPrompt)
											[
												SNew(STextBlock).Text(FText::FromString(TEXT("+ New Blank Prompt")))
												.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.78f, 0.98f, 1.0f)))
											]
										]
									]
									+ SVerticalBox::Slot().AutoHeight()
									[
										SAssignNew(ForgeSavedPromptsBox, SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f))
									]
								]
							]

							// Dream Prompt Box + AI Inspiration Buttons
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
							[
								SNew(SBorder)
								.BorderImage(CardSelectedBrush.Get())
								.Padding(FMargin(14.0f, 12.0f))
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
									[
										SNew(SHorizontalBox)
										+ SHorizontalBox::Slot().FillWidth(1.0f)
										[
											SNew(STextBlock).Text(FText::FromString(TEXT("ENTER THE PROMPT OF YOUR DREAMS")))
											.Font(MakeTitleFont(12, false)).ColorAndOpacity(FSlateColor(GoldText))
										]
										+ SHorizontalBox::Slot().AutoWidth()
										[
											SNew(STextBlock).Text(FText::FromString(TEXT("REQUIRED")))
											.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
										]
									]
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
									[
										SNew(SBox).HeightOverride(86.0f)
										[
											SAssignNew(ForgePremiseInput, SMultiLineEditableTextBox)
											.Style(&DarkInputStyle)
											.AutoWrapText(true)
											.Text(FText::FromString(DraftSpec.PremiseText))
											.HintText(FText::FromString(TEXT("Describe any world, era, mystery, or conflict you can imagine...")))
											.OnTextChanged(this, &SIWGameHudWidget::OnForgePremiseChanged)
										]
									]
									+ SVerticalBox::Slot().AutoHeight()
									[
										SNew(SHorizontalBox)
										+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
										[
											SAssignNew(ForgeDmSensesText, STextBlock)
											.Text(FText::FromString(TEXT("DM Senses: Crypt")))
											.Font(MakeHudFont(true, 9))
											.ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.84f, 0.52f, 1.0f)))
										]
										+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
										[
											SNew(SButton)
											.ButtonStyle(&PillNormalButtonStyle)
											.OnClicked(this, &SIWGameHudWidget::OnForgeRandomPromptClicked, FString(TEXT("standard")))
											[
												SNew(STextBlock).Text(FText::FromString(TEXT("Random Prompt")))
												.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
											]
										]
										+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
										[
											SNew(SButton)
											.ButtonStyle(&PillNormalButtonStyle)
											.OnClicked(this, &SIWGameHudWidget::OnForgeRandomPromptClicked, FString(TEXT("silly")))
											[
												SNew(STextBlock).Text(FText::FromString(TEXT("Random Silly")))
												.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.96f, 0.65f, 0.85f, 1.0f)))
											]
										]
										+ SHorizontalBox::Slot().AutoWidth()
										[
											SNew(SButton)
											.ButtonStyle(&PrimaryGoldButtonStyle)
											.OnClicked(this, &SIWGameHudWidget::OnForgeEnhancePromptClicked)
											[
												SNew(STextBlock).Text(FText::FromString(TEXT("Enhance with AI DM")))
												.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
											]
										]
									]
								]
							]

							// Optional Title + Starting Level & Power Tier
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("CAMPAIGN TITLE (Optional — AI DM names if blank)")))
									.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
								[
									SAssignNew(ForgeTitleInput, SEditableTextBox)
									.Style(&DarkInputStyle)
									.Text(FText::FromString(DraftSpec.PremiseTitle))
									.HintText(FText::FromString(TEXT("Optional — AI DM names your adventure if left blank")))
									.OnTextChanged(this, &SIWGameHudWidget::OnForgeTitleChanged)
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("STARTING LEVEL & POWER TIER")))
									.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
								[
									ForgeTierWrap
								]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SAssignNew(ForgeLevelDescText, STextBlock)
									.Text(FText::FromString(GStartingTiers[0].Desc))
									.Font(MakeHudFont(false, 9))
									.ColorAndOpacity(FSlateColor(MutedText))
								]
							]

							// Choose Your Champion (Create New Hero or pick from Hero Vault)
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 14.0f))
							[
								SNew(SBorder)
								.BorderImage(CardNormalBrush.Get())
								.Padding(FMargin(12.0f, 10.0f))
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("CHOOSE YOUR CHAMPION (New Hero or Veteran from Hero Vault)")))
										.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
									]
									+ SVerticalBox::Slot().AutoHeight()
									[
										SAssignNew(ForgeVaultChampionsBox, SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f))
									]
								]
							]

							// Footer Actions
							+ SVerticalBox::Slot().AutoHeight()
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
								[
									SNew(SButton)
									.ButtonStyle(&GhostButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnCloseForgeClicked)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("Cancel")))
										.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth()
								[
									SNew(SButton)
									.ButtonStyle(&GhostButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnForgeSavePromptClicked)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("Save Prompt")))
										.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().FillWidth(1.0f) [ SNew(SSpacer) ]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
								[
									SNew(SButton)
									.ButtonStyle(&PillNormalButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnForgeQuickPlayClicked)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("Quick Play (Starter Party)")))
										.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth()
								[
									SNew(SButton)
									.ButtonStyle(&PrimaryGoldButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnForgeEmbarkClicked)
									[
										SAssignNew(ForgeEmbarkBtnText, STextBlock)
										.Text(FText::FromString(TEXT("Create Hero & Begin ->")))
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

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 1C: HERO VAULT MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(HeroVaultRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBorder)
				.BorderImage(LandingCardBrush.Get())
				.Padding(FMargin(26.0f, 22.0f))
				[
					SNew(SBox).WidthOverride(680.0f).MaxDesiredHeight(560.0f)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("HERO VAULT")))
								.Font(MakeTitleFont(18, true)).ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCloseSubModalClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Close"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
						]
						+ SVerticalBox::Slot().FillHeight(1.0f)
						[
							SNew(SScrollBox)
							+ SScrollBox::Slot() [ SAssignNew(HeroVaultListBox, SVerticalBox) ]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 1D: SAVED GAMES MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(SavedGamesRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBorder)
				.BorderImage(LandingCardBrush.Get())
				.Padding(FMargin(26.0f, 22.0f))
				[
					SNew(SBox).WidthOverride(580.0f)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("SAVED CAMPAIGNS")))
								.Font(MakeTitleFont(18, true)).ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCloseSubModalClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Close"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight()
						[
							SAssignNew(SavedGamesListBox, SVerticalBox)
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 1E: THE INFINITY RULESET CODEX MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(RulesCodexRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBorder)
				.BorderImage(LandingCardBrush.Get())
				.Padding(FMargin(28.0f, 24.0f))
				[
					SNew(SBox).WidthOverride(740.0f)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("THE INFINITY RULESET")))
								.Font(MakeTitleFont(18, true)).ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCloseSubModalClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Close Codex"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(14.0f, 10.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
								[ SNew(STextBlock).Text(FText::FromString(TEXT("THE 6 CORE ATTRIBUTES"))).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(GoldText)) ]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SNew(STextBlock).AutoWrapText(true).Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(IvoryText))
									.Text(FText::FromString(TEXT("Might: Melee strikes, shoving foes & kicking braziers.\nAgility: Reflexes, stealth, ranged attacks & initiative order.\nResilience: Health pool, endurance & poison/frost saves.\nIntellect: Arcane spellcraft, elemental bursts & ancient lore.\nAwareness: Perception, divine healing & spotting hidden traps.\nPresence: Persuasion, intimidation, leadership & eldritch pacts.")))
								]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(14.0f, 10.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
								[ SNew(STextBlock).Text(FText::FromString(TEXT("TACTICAL TURN ECONOMY"))).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(GoldText)) ]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SNew(STextBlock).AutoWrapText(true).Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(IvoryText))
									.Text(FText::FromString(TEXT("Movement: 30 ft (6 cells) per turn on the 3D battlemap.\nAction: Melee strikes, ranged shots, class spells, Inspect or Help.\nBonus Action: Shove, quick buffs, Vanish, or class techniques.\nExits: Click glowing [EXIT] archways to travel to new rooms.")))
								]
							]
						]
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(SBorder).BorderImage(CardSelectedBrush.Get()).Padding(FMargin(14.0f, 10.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
								[ SNew(STextBlock).Text(FText::FromString(TEXT("FREEFORM AI DM ACTIONS"))).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(FLinearColor(0.55f, 0.80f, 1.0f, 1.0f))) ]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SNew(STextBlock).AutoWrapText(true).Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(IvoryText))
									.Text(FText::FromString(TEXT("Type any creative plan in the action bar — interrogate NPCs, improvise traps, negotiate truces, or journey into entirely new realms. The AI DM calls dynamic d20 skill checks and reshapes the UE5 3D scene.")))
								]
							]
						]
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
		// MODE 2: 6-TAB HERO CREATION STUDIO (Matches CharacterCreator.tsx)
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
				.Padding(FMargin(24.0f, 20.0f))
				[
					SNew(SBox)
					.WidthOverride(960.0f)
					.MaxDesiredHeight(680.0f)
					[
						SNew(SVerticalBox)

						// Top Studio Header
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight()
								[
									SNew(STextBlock)
									.Text(FText::FromString(TEXT("HERO CREATION STUDIO")))
									.Font(MakeTitleFont(18, true))
									.ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SAssignNew(CreatorPremiseSummaryText, STextBlock)
									.Text(FText::FromString(TEXT("Adventure Premise Ready")))
									.Font(MakeHudFont(false, 9))
									.ColorAndOpacity(FSlateColor(MutedText))
									.AutoWrapText(true)
								]
							]
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnOpenHeroVaultClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Hero Vault"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText)) ]
							]
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnRollRandomHeroClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Quick Random Hero"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnBackToForgeClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Edit Adventure"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
							+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCloseCreatorClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Back"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(MutedText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
						[
							SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
						]

						// 6 Navigation Tabs Bar
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 12.0f))
						[
							SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f))
							+ SWrapBox::Slot()[ MakeCreatorTabBtn(EIWCreatorTab::Class, TEXT("1. Class")) ]
							+ SWrapBox::Slot()[ MakeCreatorTabBtn(EIWCreatorTab::Race, TEXT("2. Lineage & Race")) ]
							+ SWrapBox::Slot()[ MakeCreatorTabBtn(EIWCreatorTab::Origin, TEXT("3. Identity & Origin")) ]
							+ SWrapBox::Slot()[ MakeCreatorTabBtn(EIWCreatorTab::Traits, TEXT("4. Traits & Talents")) ]
							+ SWrapBox::Slot()[ MakeCreatorTabBtn(EIWCreatorTab::Attributes, TEXT("5. Attributes (Point Buy)")) ]
							+ SWrapBox::Slot()[ MakeCreatorTabBtn(EIWCreatorTab::Appearance, TEXT("6. Appearance")) ]
						]

						// 2-Column Body: Live Portrait Card + Dynamic Tab Panel
						+ SVerticalBox::Slot().FillHeight(1.0f)
						[
							SNew(SHorizontalBox)

							// Left Column: Portrait Preview, Build, Attributes Readout & Embark
							+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 20.0f, 0.0f))
							[
								SNew(SBox).WidthOverride(236.0f)
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
									[
										SNew(SBorder).BorderImage(PortraitFrameBrush.Get()).Padding(5.0f)
										[
											SNew(SBox).WidthOverride(184.0f).HeightOverride(184.0f)
											[
												SAssignNew(CreatorPortraitImage, SImage)
											]
										]
									]
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 2.0f))
									[
										SAssignNew(CreatorHeroPreviewNameText, STextBlock)
										.Text(FText::FromString(DraftSpec.HeroName))
										.Font(MakeHudFont(true, 14))
										.ColorAndOpacity(FSlateColor(IvoryText))
										.AutoWrapText(true)
									]
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
									[
										SAssignNew(CreatorBuildPreviewText, STextBlock)
										.Text(FText::FromString(TEXT("Human Vanguard · Exiled Noble")))
										.Font(MakeHudFont(true, 10))
										.ColorAndOpacity(FSlateColor(GoldText))
										.AutoWrapText(true)
									]
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
									[
										SAssignNew(CreatorClassDescText, STextBlock)
										.Text(FText::FromString(GetArchetypeBlurb(DraftSpec.Archetype)))
										.Font(MakeHudFont(false, 9))
										.ColorAndOpacity(FSlateColor(MutedText))
										.AutoWrapText(true)
									]
									+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
									[
										SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(10.0f, 8.0f))
										[
											SAssignNew(CreatorStatsSummaryText, STextBlock)
											.Text(FText::FromString(TEXT("MGT 15  AGI 13  RES 15\nINT 8   AWR 10  PRE 12")))
											.Font(MakeHudFont(true, 9))
											.ColorAndOpacity(FSlateColor(IvoryText))
											.AutoWrapText(true)
										]
									]
									+ SVerticalBox::Slot().FillHeight(1.0f) [ SNew(SSpacer) ]
									+ SVerticalBox::Slot().AutoHeight()
									[
										SNew(SBox).HeightOverride(42.0f)
										[
											SNew(SButton)
											.ButtonStyle(&PrimaryGoldButtonStyle)
											.HAlign(HAlign_Center)
											.VAlign(VAlign_Center)
											.OnClicked(this, &SIWGameHudWidget::OnBeginAdventureClicked)
											[
												SNew(STextBlock)
												.Text(FText::FromString(TEXT("EMBARK ON ADVENTURE ->")))
												.Font(MakeHudFont(true, 11))
												.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
											]
										]
									]
								]
							]

							// Right Column: Dynamic 6-Tab Content
							+ SHorizontalBox::Slot().FillWidth(1.0f)
							[
								SNew(SScrollBox)
								+ SScrollBox::Slot()
								[
									SAssignNew(CreatorTabContentBox, SVerticalBox)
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
				.Padding(FMargin(10.0f, 6.0f))
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot()
					.FillWidth(1.0f)
					.VAlign(VAlign_Center)
					.Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
					[
						SNew(SVerticalBox)
						.Clipping(EWidgetClipping::ClipToBounds)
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
							.Font(MakeHudFont(false, 9))
							.ColorAndOpacity(FSlateColor(MutedText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SAssignNew(SheetTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Character)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Sheet")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SAssignNew(BagTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Inventory)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Bag")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SAssignNew(QuestsTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Quests)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Quests")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SAssignNew(SavesTabBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleDrawerTab, EIWDrawerTab::Saves)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Saves")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&ArcaneActionButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnOpenWorldMapClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Map")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.75f, 0.90f, 1.00f, 1.0f)))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SAssignNew(TopCampBtn, SButton)
						.ButtonStyle(&EmeraldActionButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnOpenCampClicked)
						[
							SAssignNew(TopCampBtnText, STextBlock)
							.Text(FText::FromString(TEXT("Camp")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.76f, 0.96f, 0.82f, 1.0f)))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
					[
						SNew(SBox).WidthOverride(1.0f).HeightOverride(20.0f)
						[
							SNew(SBorder).BorderImage(GoldLineBrush.Get())
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SAssignNew(TurnBasedToggleBtn, SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleTurnBasedClicked)
						[
							SAssignNew(TurnBasedToggleText, STextBlock)
							.Text(FText::FromString(TEXT("Turns")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.76f, 0.44f, 1.0f)))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnOpenApiKeyModalClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Key")))
							.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleMusicClicked)
						[
							SAssignNew(MusicToggleText, STextBlock)
							.Text(FText::FromString(TEXT("Music")))
							.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(GoldText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleVoiceClicked)
						[
							SAssignNew(VoiceToggleText, STextBlock)
							.Text(FText::FromString(TEXT("Voice")))
							.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f, 0.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnBackToMainMenuClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Menu")))
							.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText))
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

			// ── Middle Row (Portrait Party/CombatLog + Open 3D Arena + RPG Drawer) ──
			+ SVerticalBox::Slot()
			.FillHeight(1.0f)
			.Padding(FMargin(0.0f, 8.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot()
				.AutoWidth()
				.VAlign(VAlign_Fill)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot()
					.AutoHeight()
					[
						SNew(SBox)
						.WidthOverride(294.0f)
						.MaxDesiredHeight(372.0f)
						[
							SNew(SBorder)
							.BorderImage(ObsidianPanelBrush.Get())
							.Padding(FMargin(10.0f, 10.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
								[
									SNew(SHorizontalBox)
									+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("PARTY ROSTER")))
										.Font(MakeTitleFont(10, true))
										.ColorAndOpacity(FSlateColor(GoldText))
									]
									+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
									[
										SNew(SButton)
										.ButtonStyle(&PillNormalButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnOpenRosterModalClicked)
										[
											SNew(STextBlock)
											.Text(FText::FromString(TEXT("Roster")))
											.Font(MakeHudFont(true, 8))
											.ColorAndOpacity(FSlateColor(GoldText))
										]
									]
									+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
									[
										SNew(SButton)
										.ButtonStyle(&EmeraldActionButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnLongRestClicked)
										[
											SNew(STextBlock)
											.Text(FText::FromString(TEXT("Long Rest")))
											.Font(MakeHudFont(true, 8))
											.ColorAndOpacity(FSlateColor(FLinearColor(0.76f, 0.96f, 0.82f, 1.0f)))
										]
									]
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 5.0f))
								[
									SAssignNew(PartyResourceHeaderText, STextBlock)
									.Text(FText::FromString(TEXT("0 gp  ·  ★ 0 Insp")))
									.Font(MakeHudFont(true, 9))
									.ColorAndOpacity(FSlateColor(IvoryText))
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
								[
									SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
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
					+ SVerticalBox::Slot()
					.FillHeight(1.0f)
					[
						SNew(SSpacer)
					]
					// ── Separate Collapsible Combat Log Panel ───────────────
					+ SVerticalBox::Slot()
					.AutoHeight()
					.HAlign(HAlign_Left)
					[
						SAssignNew(CombatLogCollapsedBtn, SButton)
						.ButtonStyle(&PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnToggleCombatLogClicked)
						[
							SAssignNew(CombatLogCollapsedText, STextBlock)
							.Text(FText::FromString(TEXT("⚔ Combat Log [0]")))
							.Font(MakeHudFont(true, 9))
							.ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
					+ SVerticalBox::Slot()
					.AutoHeight()
					.HAlign(HAlign_Left)
					[
						SAssignNew(CombatLogExpandedRoot, SBorder)
						.Visibility(EVisibility::Collapsed)
						.BorderImage(ObsidianPanelBrush.Get())
						.Padding(FMargin(10.0f, 8.0f))
						[
							SNew(SBox)
							.WidthOverride(330.0f)
							.MaxDesiredHeight(208.0f)
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
								[
									SNew(SHorizontalBox)
									+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("COMBAT LOG")))
										.Font(MakeTitleFont(10, true))
										.ColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.66f, 0.56f, 1.0f)))
									]
									+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
									[
										SAssignNew(CombatLogRoundText, STextBlock)
										.Text(FText::FromString(TEXT("")))
										.Font(MakeHudFont(true, 8))
										.ColorAndOpacity(FSlateColor(GoldText))
									]
									+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
									[
										SNew(SButton)
										.ButtonStyle(&GhostButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnToggleCombatLogClicked)
										[
											SNew(STextBlock).Text(FText::FromString(TEXT("✕")))
											.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(MutedText))
										]
									]
								]
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
								[
									SNew(SHorizontalBox)
									+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
									[
										SAssignNew(CombatLogFilterAllBtn, SButton)
										.ButtonStyle(&PillSelectedButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnSetCombatLogFilter, FString(TEXT("all")))
										[ SNew(STextBlock).Text(FText::FromString(TEXT("All"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
									]
									+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
									[
										SAssignNew(CombatLogFilterDamageBtn, SButton)
										.ButtonStyle(&GhostButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnSetCombatLogFilter, FString(TEXT("damage")))
										[ SNew(STextBlock).Text(FText::FromString(TEXT("Attacks & Heals"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
									]
									+ SHorizontalBox::Slot().AutoWidth()
									[
										SAssignNew(CombatLogFilterStatusBtn, SButton)
										.ButtonStyle(&GhostButtonStyle)
										.OnClicked(this, &SIWGameHudWidget::OnSetCombatLogFilter, FString(TEXT("status")))
										[ SNew(STextBlock).Text(FText::FromString(TEXT("Effects & Turns"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
									]
								]
								+ SVerticalBox::Slot().FillHeight(1.0f)
								[
									SAssignNew(CombatLogScrollBox, SScrollBox)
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
					.WidthOverride(398.0f)
					.MaxDesiredHeight(470.0f)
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

			// ── Bottom 2-Column BG3 Chronicle & Tactical Command Bar ────────────
			+ SVerticalBox::Slot()
			.AutoHeight()
			[
				SNew(SBorder)
				.BorderImage(ObsidianPanelBrush.Get())
				.Padding(FMargin(14.0f, 10.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
					[
						SAssignNew(SkillsDrawerRoot, SBorder)
						.Visibility(EVisibility::Collapsed)
						.BorderImage(CardNormalBrush.Get())
						.Padding(FMargin(8.0f, 6.0f))
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
								[
									SNew(STextBlock).Text(FText::FromString(TEXT("D20 SKILL CHECKS")))
									.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
								[
									SAssignNew(SkillCatAllBtn, SButton).ButtonStyle(&PillSelectedButtonStyle).OnClicked(this, &SIWGameHudWidget::OnSetSkillCategory, FString(TEXT("all")))
									[ SNew(STextBlock).Text(FText::FromString(TEXT("All (17)"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
								[
									SAssignNew(SkillCatSocialBtn, SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnSetSkillCategory, FString(TEXT("social")))
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Social"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
								[
									SAssignNew(SkillCatExploreBtn, SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnSetSkillCategory, FString(TEXT("exploration")))
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Explore"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
								[
									SAssignNew(SkillCatPhysicalBtn, SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnSetSkillCategory, FString(TEXT("physical")))
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Physical"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
								]
								+ SHorizontalBox::Slot().AutoWidth()
								[
									SAssignNew(SkillCatLoreBtn, SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnSetSkillCategory, FString(TEXT("knowledge")))
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Lore"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
								]
							]
							+ SVerticalBox::Slot().AutoHeight()
							[
								SNew(SBox).MaxDesiredHeight(112.0f)
								[
									SNew(SScrollBox)
									+ SScrollBox::Slot()
									[
										SAssignNew(SkillsDrawerListBox, SVerticalBox)
									]
								]
							]
						]
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)

						// ── Left Column: DM Chronicle & Limitless Prompt ──
						+ SHorizontalBox::Slot().FillWidth(0.47f)
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
								[
									SNew(STextBlock)
									.Text(FText::FromString(TEXT("DM CHRONICLE")))
									.Font(MakeTitleFont(10, true))
									.ColorAndOpacity(FSlateColor(GoldText))
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
								[
									SAssignNew(LogFilterAllBtn, SButton)
									.ButtonStyle(&PillSelectedButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnSetLogFilter, FString(TEXT("all")))
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("All"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
								[
									SAssignNew(LogFilterStoryBtn, SButton)
									.ButtonStyle(&PillNormalButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnSetLogFilter, FString(TEXT("story")))
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("Story"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
								[
									SAssignNew(LogFilterCombatBtn, SButton)
									.ButtonStyle(&PillNormalButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnSetLogFilter, FString(TEXT("combat")))
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("Combat"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText))
									]
								]
								+ SHorizontalBox::Slot().FillWidth(1.0f) [ SNew(SSpacer) ]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
								[
									SNew(SButton)
									.ButtonStyle(&GhostButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnTestVoiceClicked)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("Test Voice")))
										.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText))
									]
								]
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
							[
								SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
							]
							+ SVerticalBox::Slot().AutoHeight()
							[
								SNew(SBox)
								.HeightOverride(98.0f)
								[
									SAssignNew(LogScrollBox, SScrollBox)
								]
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 4.0f, 0.0f, 4.0f))
							[
								SAssignNew(ChoicesRowBox, SHorizontalBox)
							]
							+ SVerticalBox::Slot().AutoHeight()
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
								[
									SAssignNew(ActionInputBox, SEditableTextBox)
									.Style(&DarkInputStyle)
									.HintText(FText::FromString(TEXT("Describe any limitless action for the AI DM (Enter to act)...")))
									.OnTextCommitted(this, &SIWGameHudWidget::OnActionTextCommitted)
								]
								+ SHorizontalBox::Slot().AutoWidth()
								[
									SNew(SButton)
									.ButtonStyle(&PrimaryGoldButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnSendActionClicked)
									[
										SNew(STextBlock)
										.Text(FText::FromString(TEXT("ACT ✦")))
										.Font(MakeHudFont(true, 10))
										.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
									]
								]
							]
						]

						// ── Vertical Gold/Ember Divider ─────────────────────
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(10.0f, 2.0f))
						[
							SNew(SBox).WidthOverride(1.0f) [ SNew(SBorder).BorderImage(EmberLineBrush.Get()) ]
						]

						// ── Right Column: Active Hero Medallion + Tactical Deck ─
						+ SHorizontalBox::Slot().FillWidth(0.53f)
						[
							SNew(SVerticalBox)
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 10.0f, 0.0f))
								[
									SNew(SBorder).BorderImage(PortraitFrameBrush.Get()).Padding(2.0f)
									[
										SNew(SBox).WidthOverride(42.0f).HeightOverride(42.0f)
										[
											SAssignNew(ActiveHeroPortraitImage, SImage)
										]
									]
								]
								+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
								[
									SNew(SVerticalBox)
									+ SVerticalBox::Slot().AutoHeight()
									[
										SAssignNew(ActiveHeroNameText, STextBlock)
										.Text(FText::FromString(TEXT("Active Champion")))
										.Font(MakeTitleFont(12, true))
										.ColorAndOpacity(FSlateColor(GoldText))
									]
									+ SVerticalBox::Slot().AutoHeight()
									[
										SAssignNew(ActiveHeroMetaText, STextBlock)
										.Text(FText::FromString(TEXT("Explore freely or click tiles / targets")))
										.Font(MakeHudFont(false, 9))
										.ColorAndOpacity(FSlateColor(MutedText))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f))
								[
									SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(7.0f, 4.0f))
									[
										SAssignNew(ActionPipText, STextBlock)
										.Text(FText::FromString(TEXT("◆ ACTION")))
										.Font(MakeHudFont(true, 8))
										.ColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.92f, 0.62f, 1.0f)))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
								[
									SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(7.0f, 4.0f))
									[
										SAssignNew(BonusPipText, STextBlock)
										.Text(FText::FromString(TEXT("▲ BONUS")))
										.Font(MakeHudFont(true, 8))
										.ColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.78f, 0.36f, 1.0f)))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(2.0f, 0.0f))
								[
									SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(7.0f, 4.0f))
									[
										SAssignNew(MovePipText, STextBlock)
										.Text(FText::FromString(TEXT("➜ FREE")))
										.Font(MakeHudFont(true, 8))
										.ColorAndOpacity(FSlateColor(FLinearColor(0.55f, 0.85f, 0.98f, 1.0f)))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
								[
									SAssignNew(BottomEndTurnBtn, SButton)
									.Visibility(EVisibility::Collapsed)
									.ButtonStyle(&PrimaryGoldButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnEndTurnClicked)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("End Turn")))
										.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
									]
								]
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
								[
									SAssignNew(FleeCombatBtn, SButton)
									.Visibility(EVisibility::Collapsed)
									.ButtonStyle(&CrimsonActionButtonStyle)
									.OnClicked(this, &SIWGameHudWidget::OnFleeCombatClicked)
									[
										SNew(STextBlock).Text(FText::FromString(TEXT("Flee")))
										.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.80f, 0.78f, 1.0f)))
									]
								]
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 7.0f))
							[
								SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
							]
							+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 7.0f))
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 5.0f, 0.0f))
								[
									SNew(SButton).ButtonStyle(&CrimsonActionButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarAttackClicked)
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Attack"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.78f, 0.75f, 1.0f))) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 5.0f, 0.0f))
								[
									SNew(SButton).ButtonStyle(&ArcaneActionButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarCastClicked)
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Cast Spell"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.78f, 0.90f, 1.00f, 1.0f))) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 5.0f, 0.0f))
								[
									SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarInspectClicked)
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Inspect"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 5.0f, 0.0f))
								[
									SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarInteractClicked)
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Interact"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 5.0f, 0.0f))
								[
									SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarParleyClicked)
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Parley"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)) ]
								]
								+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 5.0f, 0.0f))
								[
									SAssignNew(SkillsToggleBtn, SButton).ButtonStyle(&VioletActionButtonStyle).OnClicked(this, &SIWGameHudWidget::OnToggleSkillsDrawerClicked)
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Skills [K]"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.88f, 0.78f, 1.00f, 1.0f))) ]
								]
								+ SHorizontalBox::Slot().AutoWidth()
								[
									SNew(SButton).ButtonStyle(&EmeraldActionButtonStyle).OnClicked(this, &SIWGameHudWidget::OnHotbarRestClicked)
									[ SNew(STextBlock).Text(FText::FromString(TEXT("Short Rest"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.76f, 0.96f, 0.82f, 1.0f))) ]
								]
							]
							+ SVerticalBox::Slot().AutoHeight()
							[
								SNew(SHorizontalBox)
								+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
								[
									SNew(STextBlock)
									.Text(FText::FromString(TEXT("ABILITIES:")))
									.Font(MakeTitleFont(8, false))
									.ColorAndOpacity(FSlateColor(MutedText))
								]
								+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
								[
									SAssignNew(ClassAbilitiesRowBox, SHorizontalBox)
								]
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 4: ANIMATED TUMBLING d20 ROLL SHOWCASE + INSPIRATION REROLL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Center)
		.VAlign(VAlign_Top)
		.Padding(FMargin(0.0f, 96.0f, 0.0f, 0.0f))
		[
			SAssignNew(DiceBannerRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(LandingCardBrush.Get())
			.Padding(FMargin(24.0f, 16.0f))
			[
				SNew(SBox)
				.WidthOverride(368.0f)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
						[
							SAssignNew(DiceTitleText, STextBlock)
							.Text(FText::FromString(TEXT("BRANNOC — PERCEPTION CHECK")))
							.Font(MakeTitleFont(11, false))
							.ColorAndOpacity(FSlateColor(GoldText))
							.AutoWrapText(true)
						]
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Top)
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.OnClicked(this, &SIWGameHudWidget::OnDismissDiceBannerClicked)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("✕")))
								.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(MutedText))
							]
						]
					]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 10.0f, 0.0f, 8.0f))
					[
						SAssignNew(DiceDieWidget, SIWD20DieWidget)
						.Font(MakeTitleFont(30, true))
					]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 2.0f))
					[
						SAssignNew(DiceBreakdownText, STextBlock)
						.Text(FText::FromString(TEXT("Rolling d20...")))
						.Font(MakeHudFont(true, 11))
						.ColorAndOpacity(FSlateColor(IvoryText))
						.Justification(ETextJustify::Center)
						.AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 4.0f, 0.0f, 0.0f))
					[
						SAssignNew(DiceOutcomeText, STextBlock)
						.Text(FText::FromString(TEXT("SUCCESS")))
						.Font(MakeTitleFont(14, true))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.36f, 0.90f, 0.56f, 1.0f)))
					]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 8.0f, 0.0f, 0.0f))
					[
						SAssignNew(DiceInspirationBtn, SButton)
						.Visibility(EVisibility::Collapsed)
						.ButtonStyle(&PrimaryGoldButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnSpendInspirationRerollClicked)
						[
							SAssignNew(DiceInspirationBtnText, STextBlock)
							.Text(FText::FromString(TEXT("★ Spend Inspiration to Reroll (Adv)")))
							.Font(MakeHudFont(true, 9))
							.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
						]
					]
					+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 6.0f, 0.0f, 0.0f))
					[
						SAssignNew(DiceContinueBtn, SButton)
						.Visibility(EVisibility::Collapsed)
						.ButtonStyle(&GhostButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnDismissDiceBannerClicked)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Continue ➔")))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// TACTICAL HOVER HIT/RANGE HUD (Top-Center, Non-Blocking)
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Center)
		.VAlign(VAlign_Top)
		.Padding(FMargin(0.0f, 68.0f, 0.0f, 0.0f))
		[
			SAssignNew(TacticalHoverBox, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(ObsidianPanelBrush.Get())
			.Padding(FMargin(14.0f, 7.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 14.0f, 0.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SAssignNew(TacticalHoverTitleText, STextBlock)
						.Text(FText::FromString(TEXT("Cleaving Strike -> Skeleton")))
						.Font(MakeHudFont(true, 10))
						.ColorAndOpacity(FSlateColor(IvoryText))
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SAssignNew(TacticalHoverSubText, STextBlock)
						.Text(FText::FromString(TEXT("Damage: 1d8+3")))
						.Font(MakeHudFont(false, 9))
						.ColorAndOpacity(FSlateColor(MutedText))
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SAssignNew(TacticalHoverTagsText, STextBlock)
						.Text(FText::FromString(TEXT("")))
						.Font(MakeHudFont(true, 8))
						.ColorAndOpacity(FSlateColor(GoldText))
					]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SAssignNew(TacticalHoverPctText, STextBlock)
					.Text(FText::FromString(TEXT("75%")))
					.Font(MakeTitleFont(18, true))
					.ColorAndOpacity(FSlateColor(FLinearColor(0.36f, 0.90f, 0.56f, 1.0f)))
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// XP & LEVEL-UP TOAST BANNER (Top-Right)
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Right)
		.VAlign(VAlign_Top)
		.Padding(FMargin(0.0f, 68.0f, 18.0f, 0.0f))
		[
			SAssignNew(XpToastRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(CardSelectedBrush.Get())
			.Padding(FMargin(14.0f, 8.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 10.0f, 0.0f))
				[
					SAssignNew(XpToastTitleText, STextBlock)
					.Text(FText::FromString(TEXT("+100 XP")))
					.Font(MakeTitleFont(12, true))
					.ColorAndOpacity(FSlateColor(GoldText))
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SAssignNew(XpLevelUpActionBtn, SButton)
					.Visibility(EVisibility::Collapsed)
					.ButtonStyle(&PrimaryGoldButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnXpToastLevelUpClicked)
					[
						SNew(STextBlock).Text(FText::FromString(TEXT("LEVEL UP!")))
						.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// RIGHT-CLICK QUICK-INTERACT CONTEXT POPOVER
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Center)
		.VAlign(VAlign_Center)
		[
			SAssignNew(QuickInteractRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(LandingCardBrush.Get())
			.Padding(FMargin(16.0f, 12.0f))
			[
				SNew(SBox).WidthOverride(290.0f)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
						[
							SAssignNew(QuickInteractTitleText, STextBlock)
							.Text(FText::FromString(TEXT("Target")))
							.Font(MakeTitleFont(12, true))
							.ColorAndOpacity(FSlateColor(GoldText))
						]
						+ SHorizontalBox::Slot().AutoWidth()
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.OnClicked(this, &SIWGameHudWidget::OnCloseQuickInteractClicked)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("✕")))
								.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(MutedText))
							]
						]
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
					[
						SAssignNew(QuickInteractSubtitleText, STextBlock)
						.Text(FText::FromString(TEXT("")))
						.Font(MakeHudFont(false, 9))
						.ColorAndOpacity(FSlateColor(MutedText))
						.AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SAssignNew(QuickInteractActionsBox, SVerticalBox)
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// TACTICAL COMBAT RETREAT (FLEE) MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(FleeModalRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(480.0f)
				[
					SNew(SBorder).BorderImage(LandingCardBrush.Get()).Padding(FMargin(24.0f, 20.0f))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("TACTICAL COMBAT RETREAT")))
								.Font(MakeTitleFont(16, true))
								.ColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.62f, 0.60f, 1.0f)))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCancelFleeClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("✕"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(MutedText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SAssignNew(FleeHeaderMetaText, STextBlock)
							.Text(FText::FromString(TEXT("Agility Escape Check vs DC 12")))
							.Font(MakeHudFont(true, 10))
							.ColorAndOpacity(FSlateColor(GoldText))
							.AutoWrapText(true)
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
						[
							SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(12.0f, 10.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
								[
									SAssignNew(FleeStatusText, STextBlock)
									.Text(FText::FromString(TEXT("Costs 1 Action · Disengage for Advantage")))
									.Font(MakeHudFont(true, 10))
									.ColorAndOpacity(FSlateColor(IvoryText))
									.AutoWrapText(true)
								]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SAssignNew(FleeBreakdownText, STextBlock)
									.Text(FText::FromString(TEXT("Base DC 10")))
									.Font(MakeHudFont(false, 9))
									.ColorAndOpacity(FSlateColor(MutedText))
									.AutoWrapText(true)
								]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 8.0f, 0.0f, 0.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCancelFleeClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Stay & Fight"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
							+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(6.0f, 0.0f, 0.0f, 0.0f))
							[
								SAssignNew(FleeConfirmBtn, SButton).ButtonStyle(&CrimsonActionButtonStyle).OnClicked(this, &SIWGameHudWidget::OnConfirmFleeClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Retreat to Camp"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.88f, 0.86f, 1.0f))) ]
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// PHASE 3: INTERACTIVE LEVEL-UP WIZARD MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(LevelUpModalRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(700.0f).MaxDesiredHeight(600.0f)
				[
					SNew(SBorder).BorderImage(LandingCardBrush.Get()).Padding(FMargin(24.0f, 18.0f))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
							[
								SAssignNew(LevelUpHeaderText, STextBlock)
								.Text(FText::FromString(TEXT("★ LEVEL UP")))
								.Font(MakeTitleFont(18, true))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCancelLevelUpClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("✕"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(MutedText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
						[
							SNew(SBorder).BorderImage(CardSelectedBrush.Get()).Padding(FMargin(12.0f, 7.0f))
							[
								SAssignNew(LevelUpPreviewStatsText, STextBlock)
								.Text(FText::FromString(TEXT("Lv 1 -> Lv 2")))
								.Font(MakeHudFont(true, 10))
								.ColorAndOpacity(FSlateColor(IvoryText))
								.AutoWrapText(true)
							]
						]
						+ SVerticalBox::Slot().FillHeight(1.0f).Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SNew(SScrollBox)
							+ SScrollBox::Slot()
							[
								SAssignNew(LevelUpBodyBox, SVerticalBox)
							]
						]
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f) [ SNew(SSpacer) ]
							+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCancelLevelUpClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Cancel"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SAssignNew(LevelUpConfirmBtn, SButton).ButtonStyle(&PrimaryGoldButtonStyle).OnClicked(this, &SIWGameHudWidget::OnConfirmLevelUpClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Confirm Level Up ★"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f))) ]
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 5: WORLD MAP & REALM ARCHITECT MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(WorldMapRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(760.0f).HeightOverride(560.0f)
				[
					SNew(SBorder).BorderImage(LandingCardBrush.Get()).Padding(FMargin(24.0f, 20.0f))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("REALM ATLAS & FAST TRAVEL")))
								.Font(MakeTitleFont(18, true))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnOpenCampClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Visit Camp"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.72f, 0.40f, 1.0f))) ]
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCloseSubModalClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Close"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SNew(SBorder).BorderImage(CardSelectedBrush.Get()).Padding(FMargin(10.0f, 8.0f))
							[
								SNew(SVerticalBox)
								+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
								[
									SNew(STextBlock)
									.Text(FText::FromString(TEXT("ARCHITECT ANY REALM — Imagine any plane, city, dungeon, or cosmos for the AI DM to conjure")))
									.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText)).AutoWrapText(true)
								]
								+ SVerticalBox::Slot().AutoHeight()
								[
									SNew(SHorizontalBox)
									+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
									[
										SAssignNew(WorldMapCustomRealmInput, SEditableTextBox)
										.Style(&DarkInputStyle)
										.HintText(FText::FromString(TEXT("e.g. A sunken clockwork cathedral beneath a bioluminescent ocean...")))
									]
									+ SHorizontalBox::Slot().AutoWidth()
									[
										SNew(SButton).ButtonStyle(&PrimaryGoldButtonStyle).OnClicked(this, &SIWGameHudWidget::OnArchitectRealmClicked)
										[ SNew(STextBlock).Text(FText::FromString(TEXT("Conjure Realm"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f))) ]
									]
								]
							]
						]
						+ SVerticalBox::Slot().FillHeight(1.0f)
						[
							SNew(SScrollBox)
							+ SScrollBox::Slot()
							[
								SAssignNew(WorldMapListBox, SVerticalBox)
							]
						]
					]
				]
			]
		]

		// ═══════════════════════════════════════════════════════════════════════
		// MODE 6: CAMP SANCTUARY & COMPANION ROSTER MODAL
		// ═══════════════════════════════════════════════════════════════════════
		+ SOverlay::Slot()
		.HAlign(HAlign_Fill)
		.VAlign(VAlign_Fill)
		[
			SAssignNew(CampSanctuaryRoot, SBorder)
			.Visibility(EVisibility::Collapsed)
			.BorderImage(DimBackdropBrush.Get())
			.HAlign(HAlign_Center)
			.VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(780.0f).HeightOverride(580.0f)
				[
					SNew(SBorder).BorderImage(LandingCardBrush.Get()).Padding(FMargin(24.0f, 20.0f))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
							[
								SNew(STextBlock)
								.Text(FText::FromString(TEXT("CAMP SANCTUARY & COMPANION ROSTER")))
								.Font(MakeTitleFont(18, true))
								.ColorAndOpacity(FSlateColor(GoldText))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnReturnToAdventureClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("✕ Close"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SAssignNew(CampStatusText, STextBlock)
							.Text(FText::FromString(TEXT("Rest by the firelight, manage your traveling party, and inspect companion approvals.")))
							.Font(MakeHudFont(false, 10))
							.ColorAndOpacity(FSlateColor(IvoryText))
							.AutoWrapText(true)
						]
						+ SVerticalBox::Slot().FillHeight(1.0f).Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))
						[
							SNew(SScrollBox)
							+ SScrollBox::Slot()
							[
								SAssignNew(CampRosterListBox, SVerticalBox)
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCampRestClicked, false)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Short Rest (+25% HP)"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.60f, 0.90f, 0.68f, 1.0f))) ]
							]
							+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(6.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&PrimaryGoldButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCampRestClicked, true)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Long Rest (Full HP + Cure)"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f))) ]
							]
							+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(6.0f, 0.0f, 0.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnCampBanterClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Campfire Banter"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)) ]
							]
						]
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnReturnToAdventureClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Done"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
							]
							+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
							[
								SNew(SButton).ButtonStyle(&EmeraldActionButtonStyle).OnClicked(this, &SIWGameHudWidget::OnOpenCampClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("Travel to / Leave Camp"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.76f, 0.96f, 0.82f, 1.0f))) ]
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(SButton).ButtonStyle(&ArcaneActionButtonStyle).OnClicked(this, &SIWGameHudWidget::OnOpenWorldMapClicked)
								[ SNew(STextBlock).Text(FText::FromString(TEXT("World Map"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.75f, 0.90f, 1.00f, 1.0f))) ]
							]
						]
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
	if (NewMode != EIWHudMode::Playing)
	{
		if (TacticalHoverBox.IsValid()) TacticalHoverBox->SetVisibility(EVisibility::Collapsed);
		if (QuickInteractRoot.IsValid()) QuickInteractRoot->SetVisibility(EVisibility::Collapsed);
		if (FleeModalRoot.IsValid()) FleeModalRoot->SetVisibility(EVisibility::Collapsed);
		if (LevelUpModalRoot.IsValid()) LevelUpModalRoot->SetVisibility(EVisibility::Collapsed);
	}
	if (LandingRoot.IsValid())
	{
		LandingRoot->SetVisibility(NewMode == EIWHudMode::Landing ? EVisibility::SelfHitTestInvisible : EVisibility::Collapsed);
	}
	if (ForgeAdventureRoot.IsValid())
	{
		ForgeAdventureRoot->SetVisibility(NewMode == EIWHudMode::ForgeAdventure ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (CreatorRoot.IsValid())
	{
		CreatorRoot->SetVisibility(NewMode == EIWHudMode::CharacterCreator ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (HeroVaultRoot.IsValid())
	{
		HeroVaultRoot->SetVisibility(NewMode == EIWHudMode::HeroVault ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (SavedGamesRoot.IsValid())
	{
		SavedGamesRoot->SetVisibility(NewMode == EIWHudMode::SavedGames ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (RulesCodexRoot.IsValid())
	{
		RulesCodexRoot->SetVisibility(NewMode == EIWHudMode::RulesCodex ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (ApiKeyRoot.IsValid())
	{
		ApiKeyRoot->SetVisibility(NewMode == EIWHudMode::ApiKeySetup ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (WorldMapRoot.IsValid())
	{
		WorldMapRoot->SetVisibility(NewMode == EIWHudMode::WorldMap ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (CampSanctuaryRoot.IsValid())
	{
		CampSanctuaryRoot->SetVisibility(NewMode == EIWHudMode::CampSanctuary ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (PlayingRoot.IsValid())
	{
		const bool bShowPlaying = (NewMode == EIWHudMode::Playing || NewMode == EIWHudMode::WorldMap || NewMode == EIWHudMode::CampSanctuary);
		PlayingRoot->SetVisibility(bShowPlaying ? EVisibility::SelfHitTestInvisible : EVisibility::Collapsed);
	}

	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		if (UWorld* World = Bridge->GetWorld())
		{
			for (TActorIterator<AIWTacticalCameraPawn> It(World); It; ++It)
			{
				if (AIWTacticalCameraPawn* Cam = *It)
				{
					const bool bPlayLayer = (NewMode == EIWHudMode::Playing || NewMode == EIWHudMode::WorldMap || NewMode == EIWHudMode::CampSanctuary);
					Cam->SetAutoOrbitDiorama(!bPlayLayer);
					break;
				}
			}
		}

		if (NewMode == EIWHudMode::ApiKeySetup && ModalApiKeyInput.IsValid())
		{
			ModalApiKeyInput->SetText(FText::FromString(Bridge->CustomGeminiApiKey));
		}
	}

	if (NewMode == EIWHudMode::ForgeAdventure)
	{
		RebuildForgeContents();
	}
	else if (NewMode == EIWHudMode::CharacterCreator)
	{
		RefreshCreatorVisuals();
		RebuildCreatorTabContent();
	}
	else if (NewMode == EIWHudMode::HeroVault)
	{
		RebuildHeroVaultContents();
	}
	else if (NewMode == EIWHudMode::SavedGames)
	{
		RebuildSavedGamesContents();
	}
	else if (NewMode == EIWHudMode::WorldMap)
	{
		RebuildWorldMapContents();
	}
	else if (NewMode == EIWHudMode::CampSanctuary)
	{
		RebuildCampContents();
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
	if (VoiceToggleText.IsValid()) VoiceToggleText->SetText(FText::FromString(Bridge->bVoiceNarrationEnabled ? TEXT("Voice") : TEXT("Muted")));
	if (LandingVoiceText.IsValid()) LandingVoiceText->SetText(FText::FromString(VoiceLabel));

	const FString MusicLabel = Bridge->bMusicEnabled ? TEXT("Music: ON") : TEXT("Music: OFF");
	if (MusicToggleText.IsValid()) MusicToggleText->SetText(FText::FromString(Bridge->bMusicEnabled ? TEXT("Music") : TEXT("No Mus")));
	if (LandingMusicText.IsValid()) LandingMusicText->SetText(FText::FromString(MusicLabel));

	if (LandingApiKeyBtnText.IsValid())
	{
		LandingApiKeyBtnText->SetText(FText::FromString(
			Bridge->HasActiveGeminiKey() ? TEXT("✓ GEMINI AI KEY ACTIVE — MANAGE") : TEXT("SETUP FREE GEMINI AI KEY (60s)")));
	}

	if (ContinueSaveBtn.IsValid())
	{
		const int32 SaveCount = Bridge->CountSaveSlots();
		ContinueSaveBtn->SetVisibility(SaveCount > 0 ? EVisibility::Visible : EVisibility::Collapsed);
		if (LandingSavedCountText.IsValid())
		{
			LandingSavedCountText->SetText(FText::FromString(SaveCount > 0
				? FString::Printf(TEXT("Saved Games (%d)"), SaveCount)
				: TEXT("Saved Games")));
		}
		if (LandingContinueSummaryText.IsValid() && SaveCount > 0)
		{
			for (int32 S = 1; S <= 3; ++S)
			{
				const FString Summary = Bridge->GetSaveSlotSummary(S);
				if (Summary != TEXT("Empty Slot"))
				{
					LandingContinueSummaryText->SetText(FText::FromString(Summary));
					break;
				}
			}
		}
	}
	if (LandingVaultCountText.IsValid())
	{
		const int32 VaultCount = Bridge->LoadVaultHeroes().Num();
		LandingVaultCountText->SetText(FText::FromString(VaultCount > 0
			? FString::Printf(TEXT("Hero Vault (%d)"), VaultCount)
			: TEXT("Hero Vault")));
	}

	RefreshInitiativeBar();
	RefreshDrawerContents();
	if (bSkillsDrawerOpen)
	{
		RebuildSkillsDrawer();
	}
	if (!bWasCombatActiveLastRefresh && Bridge->CurrentCombat.bActive)
	{
		bCombatLogOpen = true;
	}
	bWasCombatActiveLastRefresh = Bridge->CurrentCombat.bActive;
	RebuildCombatLogPanel();
	if (CurrentMode == EIWHudMode::CampSanctuary)
	{
		RebuildCampContents();
	}

	if (PartyResourceHeaderText.IsValid())
	{
		PartyResourceHeaderText->SetText(FText::FromString(FString::Printf(TEXT("%d gp  ·  ★ %d Insp"), Bridge->PartyGold, Bridge->PartyInspiration)));
	}
	if (TopCampBtn.IsValid())
	{
		TopCampBtn->SetButtonStyle(Bridge->CurrentCombat.bActive ? &CrimsonActionButtonStyle : &EmeraldActionButtonStyle);
	}
	if (TopCampBtnText.IsValid())
	{
		const FString CampLabel = Bridge->CurrentCombat.bActive
			? TEXT("Flee")
			: (Bridge->CurrentScene.bIsCamp ? TEXT("Leave") : TEXT("Camp"));
		TopCampBtnText->SetText(FText::FromString(CampLabel));
		TopCampBtnText->SetColorAndOpacity(FSlateColor(Bridge->CurrentCombat.bActive
			? FLinearColor(0.98f, 0.80f, 0.78f, 1.0f)
			: FLinearColor(0.76f, 0.96f, 0.82f, 1.0f)));
	}
	if (TurnBasedToggleBtn.IsValid() && TurnBasedToggleText.IsValid())
	{
		TurnBasedToggleBtn->SetButtonStyle(Bridge->CurrentCombat.bActive ? &CrimsonActionButtonStyle : &GhostButtonStyle);
		TurnBasedToggleText->SetText(FText::FromString(Bridge->CurrentCombat.bActive ? TEXT("Combat") : TEXT("Turns")));
		TurnBasedToggleText->SetColorAndOpacity(FSlateColor(Bridge->CurrentCombat.bActive
			? FLinearColor(0.98f, 0.78f, 0.75f, 1.0f)
			: FLinearColor(0.95f, 0.76f, 0.44f, 1.0f)));
	}
	if (ActionInputBox.IsValid())
	{
		ActionInputBox->SetIsReadOnly(Bridge->CurrentCombat.bActive);
		ActionInputBox->SetHintText(FText::FromString(Bridge->CurrentCombat.bActive
			? TEXT("Turn-Based Combat Active — Click enemies, abilities, tiles, or End Turn...")
			: TEXT("Describe any limitless action for the AI DM (Enter to act)...")));
	}
	if (FleeCombatBtn.IsValid())
	{
		FleeCombatBtn->SetVisibility(Bridge->CurrentCombat.bActive ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (BottomEndTurnBtn.IsValid())
	{
		BottomEndTurnBtn->SetVisibility(Bridge->CurrentCombat.bActive ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (const FIWEntity* SelHero = Bridge->FindEntityById(Bridge->SelectedHeroId))
	{
		if (ActiveHeroPortraitImage.IsValid())
		{
			TSharedPtr<FSlateBrush> HeroBrush = GetOrCreateBrushForEntity(*SelHero);
			ActiveHeroPortraitImage->SetImage(HeroBrush.IsValid() ? HeroBrush.Get() : FCoreStyle::Get().GetDefaultBrush());
		}
		if (ActiveHeroNameText.IsValid())
		{
			ActiveHeroNameText->SetText(FText::FromString(SelHero->Name));
		}
		if (ActiveHeroMetaText.IsValid())
		{
			const FString Role = !SelHero->Archetype.IsEmpty() ? FormatDisplayLabel(SelHero->Archetype) : FormatDisplayLabel(SelHero->Faction);
			ActiveHeroMetaText->SetText(FText::FromString(FString::Printf(
				TEXT("Lv %d %s  ·  HP %d/%d  ·  AC %d"),
				FMath::Max(1, SelHero->Level), *Role, SelHero->Hp, SelHero->MaxHp, SelHero->Defense)));
		}
	}
	if (ActionPipText.IsValid())
	{
		const bool bAct = !Bridge->CurrentCombat.bActive || Bridge->CurrentCombat.bActionAvailable;
		ActionPipText->SetText(FText::FromString(bAct ? TEXT("◆ ACTION") : TEXT("◇ USED")));
		ActionPipText->SetColorAndOpacity(FSlateColor(bAct
			? FLinearColor(0.45f, 0.92f, 0.62f, 1.0f)
			: FLinearColor(0.48f, 0.50f, 0.56f, 1.0f)));
	}
	if (BonusPipText.IsValid())
	{
		const bool bBonus = !Bridge->CurrentCombat.bActive || Bridge->CurrentCombat.bBonusAvailable;
		BonusPipText->SetText(FText::FromString(bBonus ? TEXT("▲ BONUS") : TEXT("△ USED")));
		BonusPipText->SetColorAndOpacity(FSlateColor(bBonus
			? FLinearColor(0.98f, 0.78f, 0.36f, 1.0f)
			: FLinearColor(0.48f, 0.50f, 0.56f, 1.0f)));
	}
	if (MovePipText.IsValid())
	{
		MovePipText->SetText(FText::FromString(Bridge->CurrentCombat.bActive
			? FString::Printf(TEXT("➜ %dft"), FMath::Max(0, Bridge->CurrentCombat.MovementLeft * 5))
			: TEXT("➜ FREE")));
	}

	if (PartyListBox.IsValid())
	{
		PartyListBox->ClearChildren();

		TArray<FIWEntity> PartyGroup;
		TArray<FIWEntity> ThreatGroup;
		for (const FIWEntity& Ent : Bridge->CurrentEntities)
		{
			if (Ent.Faction == TEXT("party"))
			{
				PartyGroup.Add(Ent);
			}
			else
			{
				ThreatGroup.Add(Ent);
			}
		}

		TArray<FIWEntity> OrderedEntities;
		OrderedEntities.Append(PartyGroup);
		OrderedEntities.Append(ThreatGroup);

		bool bAddedThreatDivider = false;
		for (const FIWEntity& Ent : OrderedEntities)
		{
			const bool bIsParty = (Ent.Faction == TEXT("party"));
			const bool bFriendly = (bIsParty || Ent.Faction == TEXT("npc"));
			if (!bIsParty && !bAddedThreatDivider)
			{
				bAddedThreatDivider = true;
				PartyListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 6.0f, 0.0f, 2.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
					[
						SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(EmberLineBrush.Get()) ]
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(TEXT("THREATS & NPCS")))
						.Font(MakeTitleFont(9, false))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.56f, 0.50f, 1.0f)))
					]
				];
			}

			const bool bSelected = (Ent.Id == Bridge->SelectedHeroId);
			const float Pct = Ent.MaxHp > 0 ? FMath::Clamp(static_cast<float>(Ent.Hp) / static_cast<float>(Ent.MaxHp), 0.0f, 1.0f) : 0.0f;
			const int32 XpGoal = FMath::Max(1, Ent.XpToNextLevel > 0 ? Ent.XpToNextLevel : UIWGameBridgeSubsystem::GetXpThresholdForLevel(Ent.Level));
			const float XpPct = FMath::Clamp(static_cast<float>(Ent.Xp) / static_cast<float>(XpGoal), 0.0f, 1.0f);

			const FLinearColor NameCol = Ent.Hp <= 0
				? FLinearColor(0.45f, 0.45f, 0.45f, 1.0f)
				: (bSelected ? FLinearColor(0.98f, 0.86f, 0.44f, 1.0f)
					: (bFriendly ? FLinearColor(0.72f, 0.94f, 0.78f, 1.0f) : FLinearColor(0.98f, 0.52f, 0.48f, 1.0f)));
			const FLinearColor BarCol = bFriendly
				? FLinearColor(0.22f, 0.80f, 0.44f, 1.0f)
				: FLinearColor(0.88f, 0.24f, 0.22f, 1.0f);

			const FString RoleRaw = !Ent.Archetype.IsEmpty() ? Ent.Archetype : (!Ent.TemplateName.IsEmpty() ? Ent.TemplateName : Ent.Faction);
			const FString SubTag = !Ent.SubclassName.IsEmpty() ? FString::Printf(TEXT(" · %s"), *Ent.SubclassName) : FString();
			const FString RoleLabel = bIsParty
				? FString::Printf(TEXT("Lv %d %s%s  ·  AC %d"), FMath::Max(1, Ent.Level), *FormatDisplayLabel(RoleRaw), *SubTag, Ent.Defense)
				: FString::Printf(TEXT("Lv %d %s"), FMath::Max(1, Ent.Level), *FormatDisplayLabel(RoleRaw));
			const FString CondLabel = Ent.Conditions.Num() > 0 ? FString::Printf(TEXT("  [%s]"), *FString::Join(Ent.Conditions, TEXT(", "))) : FString();
			const FString HpText = FString::Printf(TEXT("HP %d/%d  ·  (%d, %d)%s"), Ent.Hp, Ent.MaxHp, Ent.X, Ent.Z, *CondLabel);
			const bool bCanLevelUp = (bIsParty && Ent.Hp > 0 && (Ent.bCanLevelUp || Ent.Xp >= XpGoal));

			TSharedPtr<FSlateBrush> Portrait = GetOrCreateBrushForEntity(Ent);
			TSharedRef<SHorizontalBox> CardRow = SNew(SHorizontalBox);

			if (Portrait.IsValid())
			{
				CardRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
				[
					SNew(SBorder).BorderImage(PortraitFrameBrush.Get()).Padding(2.0f)
					[
						SNew(SBox).WidthOverride(44.0f).HeightOverride(44.0f)
						[
							SNew(SImage).Image(Portrait.Get())
						]
					]
				];
			}

			TSharedRef<SVerticalBox> InfoStack = SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock)
					.Text(FText::FromString(FString::Printf(TEXT("%s%s"), bSelected ? TEXT("★ ") : TEXT(""), *Ent.Name)))
					.Font(MakeHudFont(true, 10))
					.ColorAndOpacity(FSlateColor(NameCol))
					.AutoWrapText(true)
				]
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock)
					.Text(FText::FromString(RoleLabel))
					.Font(MakeHudFont(false, 9))
					.ColorAndOpacity(FSlateColor(FLinearColor(0.72f, 0.76f, 0.84f, 1.0f)))
					.AutoWrapText(true)
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 3.0f, 0.0f, 2.0f))
				[
					SNew(SBox).HeightOverride(7.0f)
					[
						SNew(SProgressBar).Percent(Pct).FillColorAndOpacity(BarCol)
					]
				];

			if (bIsParty)
			{
				InfoStack->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 2.0f))
				[
					SNew(SBox).HeightOverride(3.0f)
					[
						SNew(SProgressBar).Percent(XpPct).FillColorAndOpacity(FLinearColor(0.92f, 0.74f, 0.28f, 0.90f))
					]
				];
			}

			InfoStack->AddSlot().AutoHeight()
			[
				SNew(STextBlock)
				.Text(FText::FromString(HpText))
				.Font(MakeHudFont(false, 9))
				.ColorAndOpacity(FSlateColor(FLinearColor(0.78f, 0.82f, 0.90f, 1.0f)))
			];

			CardRow->AddSlot().FillWidth(1.0f).VAlign(VAlign_Center)[ InfoStack ];

			TSharedRef<SVerticalBox> OuterCardBox = SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(SButton)
					.ButtonStyle(&CardButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnEntityCardClicked, Ent)
					[
						CardRow
					]
				];

			if (bCanLevelUp)
			{
				OuterCardBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f, 0.0f, 0.0f))
				[
					SNew(SButton)
					.ButtonStyle(&PrimaryGoldButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnLevelUpHeroClicked, Ent.Id)
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("★ LEVEL UP TO LV %d!"), Ent.Level + 1)))
						.Font(MakeHudFont(true, 9))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
					]
				];
			}

			const FSlateBrush* CardBrush = bSelected
				? CardSelectedBrush.Get()
				: (!bFriendly ? ThreatCardBrush.Get() : CardNormalBrush.Get());

			PartyListBox->AddSlot()
				.AutoHeight()
				.Padding(FMargin(0.0f, 3.0f))
				[
					SNew(SBorder)
					.BorderImage(CardBrush)
					.Padding(6.0f)
					[
						OuterCardBox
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
			const int32 MaxAbil = FMath::Min(5, SelectedHero->Abilities.Num());
			for (int32 i = 0; i < MaxAbil; ++i)
			{
				const FString AbilId = SelectedHero->Abilities[i];
				const FString Label = FormatDisplayLabel(AbilId);
				const bool bIsArmed = (!Bridge->ArmedAbilityId.IsEmpty() && Bridge->ArmedAbilityId == AbilId);
				ClassAbilitiesRowBox->AddSlot()
					.AutoWidth()
					.Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(bIsArmed ? &CrimsonActionButtonStyle : &PillSelectedButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnClassAbilityClicked, AbilId)
						[
							SNew(STextBlock)
							.Text(FText::FromString(bIsArmed ? FString::Printf(TEXT("* %s"), *Label) : Label))
							.Font(MakeHudFont(true, 10))
							.ColorAndOpacity(FSlateColor(bIsArmed ? FLinearColor(0.98f, 0.94f, 0.88f, 1.0f) : AbilityGold))
						]
					];
			}
		}
	}
}

void SIWGameHudWidget::AppendLogEntry(const FString& Speaker, const FString& Message, const FLinearColor& Color)
{
	const FString Clean = UIWGameBridgeSubsystem::CleanDisplayMarkdown(Message);
	const FString Lower = Clean.ToLower();
	const bool bIsCombat = Speaker.Equals(TEXT("Tactical"), ESearchCase::IgnoreCase)
		|| Lower.Contains(TEXT("attack"))
		|| Lower.Contains(TEXT("damage"))
		|| Lower.Contains(TEXT("hit "))
		|| Lower.Contains(TEXT("initiative"))
		|| Lower.Contains(TEXT("slain"))
		|| Lower.Contains(TEXT("defeated"));

	FIWHudLogEntry Entry;
	Entry.Speaker = Speaker;
	Entry.Message = Clean;
	Entry.Color = Color;
	Entry.Category = bIsCombat ? TEXT("combat") : TEXT("story");
	StoredLogEntries.Add(Entry);
	if (StoredLogEntries.Num() > 120)
	{
		StoredLogEntries.RemoveAt(0, StoredLogEntries.Num() - 120);
	}
	RebuildLogScrollBox();
}

void SIWGameHudWidget::SetStatusBanner(const FString& StatusText)
{
	if (StatusBannerText.IsValid())
	{
		StatusBannerText->SetText(FText::FromString(StatusText));
	}
}

void SIWGameHudWidget::GetBaseAttributesForClass(const FString& Archetype, int32 OutAttrs[6])
{
	const FString L = Archetype.ToLower();
	if (L == TEXT("shadowblade")) { OutAttrs[0]=10; OutAttrs[1]=16; OutAttrs[2]=12; OutAttrs[3]=12; OutAttrs[4]=12; OutAttrs[5]=10; }
	else if (L == TEXT("arcanist")) { OutAttrs[0]=8; OutAttrs[1]=12; OutAttrs[2]=10; OutAttrs[3]=16; OutAttrs[4]=12; OutAttrs[5]=12; }
	else if (L == TEXT("warden")) { OutAttrs[0]=13; OutAttrs[1]=10; OutAttrs[2]=13; OutAttrs[3]=10; OutAttrs[4]=15; OutAttrs[5]=11; }
	else if (L == TEXT("ranger")) { OutAttrs[0]=11; OutAttrs[1]=15; OutAttrs[2]=12; OutAttrs[3]=10; OutAttrs[4]=14; OutAttrs[5]=10; }
	else if (L == TEXT("bard")) { OutAttrs[0]=9; OutAttrs[1]=13; OutAttrs[2]=11; OutAttrs[3]=12; OutAttrs[4]=11; OutAttrs[5]=16; }
	else if (L == TEXT("warlock")) { OutAttrs[0]=9; OutAttrs[1]=12; OutAttrs[2]=12; OutAttrs[3]=13; OutAttrs[4]=11; OutAttrs[5]=15; }
	else if (L == TEXT("monk")) { OutAttrs[0]=12; OutAttrs[1]=15; OutAttrs[2]=13; OutAttrs[3]=10; OutAttrs[4]=14; OutAttrs[5]=8; }
	else { OutAttrs[0]=14; OutAttrs[1]=12; OutAttrs[2]=14; OutAttrs[3]=8; OutAttrs[4]=10; OutAttrs[5]=12; }
}

void SIWGameHudWidget::GetRacialBonuses(const FString& Race, int32 OutBonuses[6])
{
	for (int32 i = 0; i < 6; ++i) OutBonuses[i] = 0;
	const FString L = Race.ToLower();
	if (L == TEXT("human")) { OutBonuses[0] = 1; OutBonuses[1] = 1; OutBonuses[2] = 1; }
	else if (L == TEXT("elf")) { OutBonuses[1] = 2; OutBonuses[4] = 1; }
	else if (L == TEXT("dwarf")) { OutBonuses[2] = 2; OutBonuses[0] = 1; }
	else if (L == TEXT("halfling")) { OutBonuses[1] = 2; OutBonuses[5] = 1; }
	else if (L == TEXT("tiefling")) { OutBonuses[5] = 2; OutBonuses[3] = 1; }
	else if (L == TEXT("dragonborn")) { OutBonuses[0] = 2; OutBonuses[5] = 1; }
	else if (L == TEXT("orc")) { OutBonuses[0] = 2; OutBonuses[2] = 1; }
	else if (L == TEXT("gnome")) { OutBonuses[3] = 2; OutBonuses[1] = 1; }
}

void SIWGameHudWidget::ComputeFinalAttributes(int32 OutFinal[6]) const
{
	int32 Bonuses[6];
	GetRacialBonuses(DraftSpec.Race, Bonuses);
	OutFinal[0] = DraftSpec.Might + Bonuses[0];
	OutFinal[1] = DraftSpec.Agility + Bonuses[1];
	OutFinal[2] = DraftSpec.Resilience + Bonuses[2];
	OutFinal[3] = DraftSpec.Intellect + Bonuses[3];
	OutFinal[4] = DraftSpec.Awareness + Bonuses[4];
	OutFinal[5] = DraftSpec.Presence + Bonuses[5];
}

void SIWGameHudWidget::ResetAttributesForClass(const FString& Archetype)
{
	int32 Base[6];
	GetBaseAttributesForClass(Archetype, Base);
	DraftSpec.Might = Base[0];
	DraftSpec.Agility = Base[1];
	DraftSpec.Resilience = Base[2];
	DraftSpec.Intellect = Base[3];
	DraftSpec.Awareness = Base[4];
	DraftSpec.Presence = Base[5];
	CreatorPointsRemaining = 4;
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
	if (CreatorPremiseSummaryText.IsValid())
	{
		const FString Title = DraftSpec.PremiseTitle.IsEmpty()
			? FormatDisplayLabel(UIWGameBridgeSubsystem::DetectThemeFromPremiseText(DraftSpec.PremiseText, TEXT("")))
			: DraftSpec.PremiseTitle;
		CreatorPremiseSummaryText->SetText(FText::FromString(FString::Printf(
			TEXT("Saga: %s (Lv %d)  —  \"%s\""),
			*Title, DraftSpec.StartingLevel,
			DraftSpec.PremiseText.Len() > 86 ? *(DraftSpec.PremiseText.Left(83) + TEXT("...")) : *DraftSpec.PremiseText)));
	}
	if (CreatorStatsSummaryText.IsValid())
	{
		int32 F[6];
		ComputeFinalAttributes(F);
		CreatorStatsSummaryText->SetText(FText::FromString(FString::Printf(
			TEXT("MGT %s   AGI %s   RES %s\nINT %s   AWR %s   PRE %s\nTraits: %d selected"),
			*FormatAttrMod(F[0]), *FormatAttrMod(F[1]), *FormatAttrMod(F[2]),
			*FormatAttrMod(F[3]), *FormatAttrMod(F[4]), *FormatAttrMod(F[5]),
			DraftSpec.Traits.Num())));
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
					CreatorPortraitBrush->ImageSize = FVector2D(184.0f, 184.0f);
					CreatorPortraitBrush->DrawAs = ESlateBrushDrawType::Image;
				}
				CreatorPortraitBrush->SetResourceObject(Tex);
				CreatorPortraitImage->SetImage(CreatorPortraitBrush.Get());
			}
		}
	}

	for (const TPair<EIWCreatorTab, TSharedPtr<SButton>>& Pair : CreatorTabButtons)
	{
		if (Pair.Value.IsValid())
		{
			Pair.Value->SetButtonStyle(Pair.Key == ActiveCreatorTab ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
		}
	}
}

void SIWGameHudWidget::RebuildCreatorTabContent()
{
	if (!CreatorTabContentBox.IsValid()) return;
	CreatorTabContentBox->ClearChildren();

	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	if (ActiveCreatorTab == EIWCreatorTab::Class)
	{
		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
		[ SNew(STextBlock).Text(FText::FromString(TEXT("CHOOSE CLASS ARCHETYPE"))).Font(MakeTitleFont(12, false)).ColorAndOpacity(FSlateColor(GoldText)) ];

		const TArray<FString> Classes = { TEXT("vanguard"), TEXT("shadowblade"), TEXT("arcanist"), TEXT("warden"), TEXT("ranger"), TEXT("bard"), TEXT("warlock"), TEXT("monk") };
		for (const FString& CId : Classes)
		{
			const bool bSel = CId.Equals(DraftSpec.Archetype, ESearchCase::IgnoreCase);
			int32 Base[6];
			GetBaseAttributesForClass(CId, Base);
			CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
			[
				SNew(SButton)
				.ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnSelectClass, CId)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f)
						[ SNew(STextBlock).Text(FText::FromString(FormatDisplayLabel(CId))).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText)) ]
						+ SHorizontalBox::Slot().AutoWidth()
						[ SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("MGT %d  AGI %d  RES %d  INT %d  AWR %d  PRE %d"), Base[0], Base[1], Base[2], Base[3], Base[4], Base[5]))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)) ]
					]
					+ SVerticalBox::Slot().AutoHeight()
					[ SNew(STextBlock).Text(FText::FromString(GetArchetypeBlurb(CId))).Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true) ]
				]
			];
		}
	}
	else if (ActiveCreatorTab == EIWCreatorTab::Race)
	{
		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
		[ SNew(STextBlock).Text(FText::FromString(TEXT("CHOOSE LINEAGE & RACE"))).Font(MakeTitleFont(12, false)).ColorAndOpacity(FSlateColor(GoldText)) ];

		struct FRaceDesc { const TCHAR* Id; const TCHAR* Bonus; const TCHAR* Desc; };
		static const FRaceDesc Races[] = {
			{ TEXT("human"), TEXT("+1 Might, +1 Agility, +1 Resilience  ·  3 Traits Max"), TEXT("Versatile pathfinders adaptable to any frontier or arcane order.") },
			{ TEXT("elf"), TEXT("+2 Agility, +1 Awareness"), TEXT("Graceful immortals with razor senses and ancestral spellcraft.") },
			{ TEXT("dwarf"), TEXT("+2 Resilience, +1 Might"), TEXT("Mountain-forged stalwarts resistant to poison, blade, and fear.") },
			{ TEXT("halfling"), TEXT("+2 Agility, +1 Presence"), TEXT("Nimble, brave, and uncannily fortunate in lethal ambushes.") },
			{ TEXT("tiefling"), TEXT("+2 Presence, +1 Intellect"), TEXT("Horned scions bearing infernal sparks and razor charisma.") },
			{ TEXT("dragonborn"), TEXT("+2 Might, +1 Presence"), TEXT("Draconic warriors commanding awe, steel, and elemental breath.") },
			{ TEXT("orc"), TEXT("+2 Might, +1 Resilience"), TEXT("Relentless frontliners fueled by fierce battle endurance.") },
			{ TEXT("gnome"), TEXT("+2 Intellect, +1 Agility"), TEXT("Ingenious tinkerers and rune scholars with bright curiosity.") },
		};
		for (const FRaceDesc& R : Races)
		{
			const bool bSel = DraftSpec.Race.Equals(R.Id, ESearchCase::IgnoreCase);
			CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
			[
				SNew(SButton)
				.ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnSelectRace, FString(R.Id))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f)
						[ SNew(STextBlock).Text(FText::FromString(FormatDisplayLabel(R.Id))).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText)) ]
						+ SHorizontalBox::Slot().AutoWidth()
						[ SNew(STextBlock).Text(FText::FromString(R.Bonus)).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.88f, 0.62f, 1.0f))) ]
					]
					+ SVerticalBox::Slot().AutoHeight()
					[ SNew(STextBlock).Text(FText::FromString(R.Desc)).Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true) ]
				]
			];
		}
	}
	else if (ActiveCreatorTab == EIWCreatorTab::Origin)
	{
		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
		[ SNew(STextBlock).Text(FText::FromString(TEXT("HERO NAME & PRONOUNS"))).Font(MakeTitleFont(12, false)).ColorAndOpacity(FSlateColor(GoldText)) ];

		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 8.0f, 0.0f))
			[
				SAssignNew(HeroNameInput, SEditableTextBox)
				.Style(&DarkInputStyle)
				.Text(FText::FromString(DraftSpec.HeroName))
				.OnTextChanged(this, &SIWGameHudWidget::OnHeroNameChanged)
			]
			+ SHorizontalBox::Slot().AutoWidth()
			[
				SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnRollRandomNameClicked)
				[ SNew(STextBlock).Text(FText::FromString(TEXT("Roll Name"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText)) ]
			]
		];

		TSharedRef<SHorizontalBox> PronounsRow = SNew(SHorizontalBox);
		for (const FString& P : { FString(TEXT("they/them")), FString(TEXT("she/her")), FString(TEXT("he/him")) })
		{
			const bool bSel = DraftSpec.Pronouns.Equals(P, ESearchCase::IgnoreCase);
			PronounsRow->AddSlot().AutoWidth().Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
			[
				SNew(SButton).ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnSelectPronouns, P)
				[ SNew(STextBlock).Text(FText::FromString(P)).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
			];
		}
		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))[ PronounsRow ];

		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
		[ SNew(STextBlock).Text(FText::FromString(TEXT("BACKGROUND ORIGIN"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)) ];

		TSharedRef<SWrapBox> OriginsWrap = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f));
		for (const FString& Orig : { FString(TEXT("exiled_noble")), FString(TEXT("ashwaste_survivor")), FString(TEXT("wandering_scholar")), FString(TEXT("street_shadow")), FString(TEXT("temple_foundling")), FString(TEXT("pit_fighter")) })
		{
			const bool bSel = DraftSpec.Origin.Equals(Orig, ESearchCase::IgnoreCase);
			OriginsWrap->AddSlot()
			[
				SNew(SButton).ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnSelectOrigin, Orig)
				[ SNew(STextBlock).Text(FText::FromString(FormatDisplayLabel(Orig))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
			];
		}
		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))[ OriginsWrap ];

		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
		[ SNew(STextBlock).Text(FText::FromString(TEXT("CHARACTER BIO / BACKSTORY (Read by AI DM)"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)) ];
		CreatorTabContentBox->AddSlot().AutoHeight()
		[
			SNew(SBox).HeightOverride(82.0f)
			[
				SAssignNew(BioInput, SMultiLineEditableTextBox)
				.Style(&DarkInputStyle)
				.AutoWrapText(true)
				.Text(FText::FromString(DraftSpec.Bio))
				.OnTextChanged(this, &SIWGameHudWidget::OnBioChanged)
			]
		];
	}
	else if (ActiveCreatorTab == EIWCreatorTab::Traits)
	{
		const int32 MaxTraits = DraftSpec.Race.Equals(TEXT("human"), ESearchCase::IgnoreCase) ? 3 : 2;
		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
		[
			SNew(STextBlock)
			.Text(FText::FromString(FString::Printf(TEXT("TRAITS & TALENTS (%d/%d Selected)"), DraftSpec.Traits.Num(), MaxTraits)))
			.Font(MakeTitleFont(12, false)).ColorAndOpacity(FSlateColor(GoldText))
		];

		for (const FIWTraitDef& Tr : GTraitsCatalog)
		{
			if (FCString::Strlen(Tr.AllowedClass) > 0 && !DraftSpec.Archetype.Equals(Tr.AllowedClass, ESearchCase::IgnoreCase))
			{
				continue;
			}
			const bool bSel = DraftSpec.Traits.Contains(FString(Tr.Id));
			const FString Badge = FCString::Strlen(Tr.AllowedClass) > 0 ? FormatDisplayLabel(Tr.AllowedClass) : TEXT("Universal");
			CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
			[
				SNew(SButton)
				.ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnToggleTrait, FString(Tr.Id))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f)
						[ SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s %s"), bSel ? TEXT("✓") : TEXT("○"), Tr.Name))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText)) ]
						+ SHorizontalBox::Slot().AutoWidth()
						[ SNew(STextBlock).Text(FText::FromString(Badge)).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)) ]
					]
					+ SVerticalBox::Slot().AutoHeight()
					[ SNew(STextBlock).Text(FText::FromString(Tr.Summary)).Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true) ]
				]
			];
		}
	}
	else if (ActiveCreatorTab == EIWCreatorTab::Attributes)
	{
		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
		[
			SNew(STextBlock)
			.Text(FText::FromString(FString::Printf(TEXT("POINT-BUY ATTRIBUTES  (%d Points Remaining)"), CreatorPointsRemaining)))
			.Font(MakeTitleFont(12, false)).ColorAndOpacity(FSlateColor(GoldText))
		];

		struct FAttrInfo { const TCHAR* Name; const TCHAR* Desc; };
		static const FAttrInfo AttrInfos[6] = {
			{ TEXT("Might"), TEXT("Melee weapon attacks, physical damage & shoving.") },
			{ TEXT("Agility"), TEXT("Ranged attacks, stealth, reflex saves & initiative.") },
			{ TEXT("Resilience"), TEXT("Max Hit Points, stamina & poison/cold resistance.") },
			{ TEXT("Intellect"), TEXT("Arcane spellcraft, elemental damage & lore checks.") },
			{ TEXT("Awareness"), TEXT("Divine healing magnitude, perception & trap detection.") },
			{ TEXT("Presence"), TEXT("Persuasion, intimidation, bardic/warlock magic.") },
		};
		const int32 BaseArr[6] = { DraftSpec.Might, DraftSpec.Agility, DraftSpec.Resilience, DraftSpec.Intellect, DraftSpec.Awareness, DraftSpec.Presence };
		int32 Bonuses[6];
		GetRacialBonuses(DraftSpec.Race, Bonuses);

		for (int32 i = 0; i < 6; ++i)
		{
			const int32 FinalScore = BaseArr[i] + Bonuses[i];
			CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f))
			[
				SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(12.0f, 8.0f))
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()
						[ SNew(STextBlock).Text(FText::FromString(AttrInfos[i].Name)).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(IvoryText)) ]
						+ SVerticalBox::Slot().AutoHeight()
						[ SNew(STextBlock).Text(FText::FromString(AttrInfos[i].Desc)).Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)) ]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(8.0f, 0.0f))
					[
						SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnAdjustAttribute, i, -1)
						[ SNew(STextBlock).Text(FText::FromString(TEXT(" - "))).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(IvoryText)) ]
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(6.0f, 0.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(Bonuses[i] > 0
							? FString::Printf(TEXT("%s (+%d Race)"), *FormatAttrMod(FinalScore), Bonuses[i])
							: FormatAttrMod(FinalScore)))
						.Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(GoldText))
					]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(8.0f, 0.0f, 0.0f, 0.0f))
					[
						SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnAdjustAttribute, i, 1)
						[ SNew(STextBlock).Text(FText::FromString(TEXT(" + "))).Font(MakeHudFont(true, 11)).ColorAndOpacity(FSlateColor(IvoryText)) ]
					]
				]
			];
		}
	}
	else // Appearance
	{
		auto AddAppSection = [this, &IvoryText, &GoldText](const FString& Heading, const FString& Category, const FString& CurrentVal, const TArray<FString>& Options)
		{
			CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f, 0.0f, 3.0f))
			[ SNew(STextBlock).Text(FText::FromString(Heading)).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)) ];

			TSharedRef<SWrapBox> Wrap = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(6.0f, 6.0f));
			for (const FString& Opt : Options)
			{
				const bool bSel = Opt.Equals(CurrentVal, ESearchCase::IgnoreCase);
				Wrap->AddSlot()
				[
					SNew(SButton).ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnSelectAppearanceOption, Category, Opt)
					[ SNew(STextBlock).Text(FText::FromString(FormatDisplayLabel(Opt))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
				];
			}
			CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))[ Wrap ];
		};

		CreatorTabContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
		[ SNew(STextBlock).Text(FText::FromString(TEXT("APPEARANCE & GEAR LOADOUT"))).Font(MakeTitleFont(12, false)).ColorAndOpacity(FSlateColor(GoldText)) ];

		AddAppSection(TEXT("ARMOR STYLE"), TEXT("armorTheme"), DraftSpec.ArmorTheme, { TEXT("medieval"), TEXT("wilderness"), TEXT("celestial"), TEXT("steampunk"), TEXT("scifi") });
		AddAppSection(TEXT("BODY BUILD"), TEXT("bodyType"), DraftSpec.BodyType, { TEXT("bulky"), TEXT("muscular"), TEXT("average"), TEXT("slender"), TEXT("robed") });
		AddAppSection(TEXT("WEAPON LOADOUT"), TEXT("weaponStyle"), DraftSpec.WeaponStyle, { TEXT("sword_shield"), TEXT("dual_daggers"), TEXT("staff"), TEXT("bow"), TEXT("greatsword"), TEXT("wand_orb"), TEXT("unarmed") });
		AddAppSection(TEXT("HEADGEAR"), TEXT("headgear"), DraftSpec.Headgear, { TEXT("none"), TEXT("helm"), TEXT("winged_helm"), TEXT("horned_helm"), TEXT("hood"), TEXT("wizard_hat"), TEXT("circlet"), TEXT("halo"), TEXT("horns") });
	}
}

void SIWGameHudWidget::RebuildForgeContents()
{
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	if (ForgeSavedPromptsBox.IsValid())
	{
		ForgeSavedPromptsBox->ClearChildren();
		const TArray<FIWSavedPremise> Prompts = Bridge ? Bridge->LoadSavedPremises() : TArray<FIWSavedPremise>();
		if (Prompts.Num() == 0)
		{
			ForgeSavedPromptsBox->AddSlot()
			[ SNew(STextBlock).Text(FText::FromString(TEXT("No saved prompts yet — write any premise below or click Random Prompt!"))).Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)) ];
		}
		else
		{
			for (const FIWSavedPremise& P : Prompts)
			{
				const bool bSel = (!ActiveSavedPremiseId.IsEmpty() && ActiveSavedPremiseId == P.Id);
				const FString Label = !P.Title.IsEmpty() ? P.Title : (P.Text.Len() > 32 ? P.Text.Left(29) + TEXT("...") : P.Text);
				ForgeSavedPromptsBox->AddSlot()
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth()
					[
						SNew(SButton).ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnForgeSelectSavedPremise, P)
						[ SNew(STextBlock).Text(FText::FromString(Label)).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText)) ]
					]
					+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(2.0f, 0.0f, 0.0f, 0.0f))
					[
						SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnForgeDeleteSavedPremise, P.Id)
						[ SNew(STextBlock).Text(FText::FromString(TEXT("✕"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.45f, 0.45f, 1.0f))) ]
					]
				];
			}
		}
	}

	if (ForgeDmSensesText.IsValid())
	{
		const FString Sensed = UIWGameBridgeSubsystem::DetectThemeFromPremiseText(DraftSpec.PremiseText, DraftSpec.PremiseTitle);
		ForgeDmSensesText->SetText(FText::FromString(FString::Printf(TEXT("DM Senses Starting Biome: %s"), *FormatDisplayLabel(Sensed))));
	}

	for (const TPair<int32, TSharedPtr<SButton>>& Pair : ForgeLevelButtons)
	{
		if (Pair.Value.IsValid())
		{
			Pair.Value->SetButtonStyle(Pair.Key == DraftSpec.StartingLevel ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
		}
	}
	if (ForgeLevelDescText.IsValid())
	{
		for (const FIWStartingTierInfo& Tier : GStartingTiers)
		{
			if (Tier.Level == DraftSpec.StartingLevel)
			{
				ForgeLevelDescText->SetText(FText::FromString(Tier.Desc));
				break;
			}
		}
	}

	if (ForgeVaultChampionsBox.IsValid())
	{
		ForgeVaultChampionsBox->ClearChildren();
		const bool bCreateNew = SelectedVaultChampionId.IsEmpty();
		ForgeVaultChampionsBox->AddSlot()
		[
			SNew(SButton).ButtonStyle(bCreateNew ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnForgeSelectChampion, FString())
			[ SNew(STextBlock).Text(FText::FromString(TEXT("Create New Hero"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(bCreateNew ? GoldText : IvoryText)) ]
		];

		const TArray<FIWHeroCreationSpec> Vault = Bridge ? Bridge->LoadVaultHeroes() : TArray<FIWHeroCreationSpec>();
		for (const FIWHeroCreationSpec& H : Vault)
		{
			const bool bSel = (!SelectedVaultChampionId.IsEmpty() && SelectedVaultChampionId == H.HeroId);
			ForgeVaultChampionsBox->AddSlot()
			[
				SNew(SButton).ButtonStyle(bSel ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnForgeSelectChampion, H.HeroId)
				[ SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s (%s %s)"), *H.HeroName, *FormatDisplayLabel(H.Race), *FormatDisplayLabel(H.Archetype)))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText)) ]
			];
		}
	}

	if (ForgeEmbarkBtnText.IsValid())
	{
		if (SelectedVaultChampionId.IsEmpty())
		{
			ForgeEmbarkBtnText->SetText(FText::FromString(TEXT("Create Hero & Begin ->")));
		}
		else
		{
			ForgeEmbarkBtnText->SetText(FText::FromString(FString::Printf(TEXT("Embark with %s ->"), *DraftSpec.HeroName)));
		}
	}
}

void SIWGameHudWidget::RebuildHeroVaultContents()
{
	if (!HeroVaultListBox.IsValid()) return;
	HeroVaultListBox->ClearChildren();
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	const TArray<FIWHeroCreationSpec> Vault = Bridge ? Bridge->LoadVaultHeroes() : TArray<FIWHeroCreationSpec>();
	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	if (Vault.Num() == 0)
	{
		HeroVaultListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 10.0f))
		[
			SNew(STextBlock).AutoWrapText(true).Font(MakeHudFont(false, 11)).ColorAndOpacity(FSlateColor(MutedText))
			.Text(FText::FromString(TEXT("Your Hero Vault is currently empty. Create a character in the Hero Creation Studio and embark on an adventure to archive heroes here!")))
		];
		return;
	}

	for (const FIWHeroCreationSpec& H : Vault)
	{
		HeroVaultListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f))
		[
			SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(14.0f, 10.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[ SNew(STextBlock).Text(FText::FromString(H.HeroName)).Font(MakeTitleFont(13, false)).ColorAndOpacity(FSlateColor(GoldText)) ]
					+ SVerticalBox::Slot().AutoHeight()
					[ SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s %s · %s · MGT %d AGI %d RES %d INT %d AWR %d PRE %d"), *FormatDisplayLabel(H.Race), *FormatDisplayLabel(H.Archetype), *FormatDisplayLabel(H.Origin), H.Might, H.Agility, H.Resilience, H.Intellect, H.Awareness, H.Presence))).Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true) ]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(6.0f, 0.0f))
				[
					SNew(SButton).ButtonStyle(&PrimaryGoldButtonStyle).OnClicked(this, &SIWGameHudWidget::OnLoadHeroFromVault, H, true)
					[ SNew(STextBlock).Text(FText::FromString(TEXT("Take to Forge"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
				[
					SNew(SButton).ButtonStyle(&PillNormalButtonStyle).OnClicked(this, &SIWGameHudWidget::OnLoadHeroFromVault, H, false)
					[ SNew(STextBlock).Text(FText::FromString(TEXT("Edit"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(SButton).ButtonStyle(&GhostButtonStyle).OnClicked(this, &SIWGameHudWidget::OnDeleteHeroFromVault, H.HeroId)
					[ SNew(STextBlock).Text(FText::FromString(TEXT("Delete"))).Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.45f, 0.45f, 1.0f))) ]
				]
			]
		];
	}
}

void SIWGameHudWidget::RebuildSavedGamesContents()
{
	if (!SavedGamesListBox.IsValid()) return;
	SavedGamesListBox->ClearChildren();
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	if (!Bridge) return;
	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	for (int32 SlotIdx = 1; SlotIdx <= 3; ++SlotIdx)
	{
		const FString Summary = Bridge->GetSaveSlotSummary(SlotIdx);
		const bool bHasSave = (Summary != TEXT("Empty Slot"));
		SavedGamesListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f))
		[
			SNew(SBorder).BorderImage(bHasSave ? CardSelectedBrush.Get() : CardNormalBrush.Get()).Padding(FMargin(14.0f, 10.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[ SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("CAMPAIGN SLOT %d"), SlotIdx))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)) ]
					+ SVerticalBox::Slot().AutoHeight()
					[ SNew(STextBlock).Text(FText::FromString(Summary)).Font(MakeHudFont(false, 10)).ColorAndOpacity(FSlateColor(bHasSave ? IvoryText : MutedText)) ]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
				[
					SNew(SButton).ButtonStyle(bHasSave ? &PrimaryGoldButtonStyle : &GhostButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnLoadSlotClicked, SlotIdx)
					[ SNew(STextBlock).Text(FText::FromString(bHasSave ? TEXT("▶ Resume") : TEXT("Empty"))).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText)) ]
				]
			]
		];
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
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	DraftSpec.Archetype = ClassId;
	ResetAttributesForClass(ClassId);
	DraftSpec.Traits.Empty();
	DraftSpec.Traits.Add(TEXT("tenacious_spirit"));
	for (const FIWTraitDef& Tr : GTraitsCatalog)
	{
		if (DraftSpec.Archetype.Equals(Tr.AllowedClass, ESearchCase::IgnoreCase))
		{
			DraftSpec.Traits.Add(FString(Tr.Id));
			break;
		}
	}
	RefreshCreatorVisuals();
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectRace(FString RaceId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	DraftSpec.Race = RaceId;
	const int32 MaxTraits = DraftSpec.Race.Equals(TEXT("human"), ESearchCase::IgnoreCase) ? 3 : 2;
	if (DraftSpec.Traits.Num() > MaxTraits) DraftSpec.Traits.SetNum(MaxTraits);
	RefreshCreatorVisuals();
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectOrigin(FString OriginId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	DraftSpec.Origin = OriginId;
	RefreshCreatorVisuals();
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectWorldPreset(FString PresetId)
{
	DraftSpec.PremiseTheme = PresetId;
	RefreshCreatorVisuals();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnBeginAdventureClicked()
{
	if (HeroNameInput.IsValid())
	{
		DraftSpec.HeroName = HeroNameInput->GetText().ToString().TrimStartAndEnd();
	}
	if (BioInput.IsValid())
	{
		DraftSpec.Bio = BioInput->GetText().ToString().TrimStartAndEnd();
	}
	if (DraftSpec.HeroName.IsEmpty()) DraftSpec.HeroName = TEXT("Brannoc Ironvow");
	if (DraftSpec.HeroId.IsEmpty())
	{
		DraftSpec.HeroId = FString::Printf(TEXT("hero_%lld"), FDateTime::UtcNow().ToUnixTimestamp());
	}

	SetHudMode(EIWHudMode::Playing);
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->SaveHeroToVault(DraftSpec);
		if (!DraftSpec.PremiseText.TrimStartAndEnd().IsEmpty())
		{
			FIWSavedPremise P;
			P.Id = ActiveSavedPremiseId;
			P.Title = DraftSpec.PremiseTitle;
			P.Theme = UIWGameBridgeSubsystem::DetectThemeFromPremiseText(DraftSpec.PremiseText, DraftSpec.PremiseTitle);
			P.Text = DraftSpec.PremiseText;
			P.StartingLevel = DraftSpec.StartingLevel;
			Bridge->SaveCustomPremise(P);
		}
		Bridge->StartCustomCampaign(DraftSpec);
	}
	return FReply::Handled();
}

void SIWGameHudWidget::HandlePremiseGenerated(const FString& Title, const FString& Text, const FString& Theme)
{
	DraftSpec.PremiseTitle = Title;
	DraftSpec.PremiseText = Text;
	DraftSpec.PremiseTheme = Theme.IsEmpty() ? TEXT("premise_driven") : Theme;
	if (ForgeTitleInput.IsValid()) ForgeTitleInput->SetText(FText::FromString(DraftSpec.PremiseTitle));
	if (ForgePremiseInput.IsValid()) ForgePremiseInput->SetText(FText::FromString(DraftSpec.PremiseText));
	if (ForgeDmSensesText.IsValid())
	{
		const FString Sensed = !Theme.IsEmpty() ? Theme : UIWGameBridgeSubsystem::DetectThemeFromPremiseText(Text, Title);
		ForgeDmSensesText->SetText(FText::FromString(FString::Printf(TEXT("DM Senses Starting Biome: %s"), *FormatDisplayLabel(Sensed))));
	}
}

FReply SIWGameHudWidget::OnOpenForgeClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	PreviousModeBeforeCreator = EIWHudMode::Landing;
	SetHudMode(EIWHudMode::ForgeAdventure);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCloseForgeClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	SetHudMode(PreviousModeBeforeCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeRandomPromptClicked(FString Style)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_DiceRoll"), 0.55f);
		Bridge->RequestGeneratePremise(TEXT(""), Style);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeEnhancePromptClicked()
{
	if (ForgePremiseInput.IsValid()) DraftSpec.PremiseText = ForgePremiseInput->GetText().ToString();
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_SpellCast"), 0.55f);
		Bridge->RequestGeneratePremise(DraftSpec.PremiseText, TEXT("standard"));
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeSavePromptClicked()
{
	if (ForgePremiseInput.IsValid()) DraftSpec.PremiseText = ForgePremiseInput->GetText().ToString().TrimStartAndEnd();
	if (ForgeTitleInput.IsValid()) DraftSpec.PremiseTitle = ForgeTitleInput->GetText().ToString().TrimStartAndEnd();
	if (DraftSpec.PremiseText.IsEmpty()) return FReply::Handled();
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		FIWSavedPremise P;
		P.Id = ActiveSavedPremiseId;
		P.Title = DraftSpec.PremiseTitle;
		P.Theme = UIWGameBridgeSubsystem::DetectThemeFromPremiseText(DraftSpec.PremiseText, DraftSpec.PremiseTitle);
		P.Text = DraftSpec.PremiseText;
		P.StartingLevel = DraftSpec.StartingLevel;
		Bridge->SaveCustomPremise(P);
		RebuildForgeContents();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeQuickPlayClicked()
{
	if (ForgePremiseInput.IsValid()) DraftSpec.PremiseText = ForgePremiseInput->GetText().ToString().TrimStartAndEnd();
	if (ForgeTitleInput.IsValid()) DraftSpec.PremiseTitle = ForgeTitleInput->GetText().ToString().TrimStartAndEnd();
	if (DraftSpec.PremiseText.IsEmpty())
	{
		DraftSpec.PremiseText = TEXT("You stand before the breached seal of an ancient catacomb. Cold air drifts up from the stone staircase.");
	}
	FIWHeroCreationSpec QuickSpec = DraftSpec;
	QuickSpec.HeroName = TEXT("Brannoc Ironvow");
	QuickSpec.Archetype = TEXT("vanguard");
	QuickSpec.Race = TEXT("human");
	QuickSpec.Origin = TEXT("exiled_noble");
	SetHudMode(EIWHudMode::Playing);
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_DiceSuccess"), 0.65f);
		Bridge->StartCustomCampaign(QuickSpec);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeEmbarkClicked()
{
	if (ForgePremiseInput.IsValid()) DraftSpec.PremiseText = ForgePremiseInput->GetText().ToString().TrimStartAndEnd();
	if (ForgeTitleInput.IsValid()) DraftSpec.PremiseTitle = ForgeTitleInput->GetText().ToString().TrimStartAndEnd();
	if (DraftSpec.PremiseText.IsEmpty())
	{
		DraftSpec.PremiseText = TEXT("You stand before the breached seal of an ancient catacomb. Cold air drifts up from the stone staircase.");
	}
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);

	if (!SelectedVaultChampionId.IsEmpty())
	{
		SetHudMode(EIWHudMode::Playing);
		if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
		{
			Bridge->StartCustomCampaign(DraftSpec);
		}
		return FReply::Handled();
	}

	PreviousModeBeforeCreator = EIWHudMode::ForgeAdventure;
	SetHudMode(EIWHudMode::CharacterCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeSelectLevel(int32 Level)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	DraftSpec.StartingLevel = Level;
	RebuildForgeContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeSelectSavedPremise(FIWSavedPremise Premise)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	ActiveSavedPremiseId = Premise.Id;
	DraftSpec.PremiseTitle = Premise.Title;
	DraftSpec.PremiseText = Premise.Text;
	DraftSpec.PremiseTheme = Premise.Theme;
	if (Premise.StartingLevel >= 1) DraftSpec.StartingLevel = Premise.StartingLevel;
	if (ForgeTitleInput.IsValid()) ForgeTitleInput->SetText(FText::FromString(DraftSpec.PremiseTitle));
	if (ForgePremiseInput.IsValid()) ForgePremiseInput->SetText(FText::FromString(DraftSpec.PremiseText));
	RebuildForgeContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeDeleteSavedPremise(FString PremiseId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
		Bridge->DeleteCustomPremise(PremiseId);
		if (ActiveSavedPremiseId == PremiseId) ActiveSavedPremiseId.Empty();
		RebuildForgeContents();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeNewBlankPrompt()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	ActiveSavedPremiseId.Empty();
	DraftSpec.PremiseTitle.Empty();
	DraftSpec.PremiseText.Empty();
	DraftSpec.StartingLevel = 1;
	if (ForgeTitleInput.IsValid()) ForgeTitleInput->SetText(FText::GetEmpty());
	if (ForgePremiseInput.IsValid()) ForgePremiseInput->SetText(FText::GetEmpty());
	RebuildForgeContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnForgeSelectChampion(FString HeroId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		SelectedVaultChampionId = HeroId;
		if (!HeroId.IsEmpty())
		{
			const TArray<FIWHeroCreationSpec> Vault = Bridge->LoadVaultHeroes();
			for (const FIWHeroCreationSpec& H : Vault)
			{
				if (H.HeroId == HeroId)
				{
					const FString KeepTitle = DraftSpec.PremiseTitle;
					const FString KeepText = DraftSpec.PremiseText;
					const FString KeepTheme = DraftSpec.PremiseTheme;
					const int32 KeepLevel = DraftSpec.StartingLevel;
					DraftSpec = H;
					DraftSpec.PremiseTitle = KeepTitle;
					DraftSpec.PremiseText = KeepText;
					DraftSpec.PremiseTheme = KeepTheme;
					DraftSpec.StartingLevel = KeepLevel;
					break;
				}
			}
		}
		RebuildForgeContents();
	}
	return FReply::Handled();
}

void SIWGameHudWidget::OnForgePremiseChanged(const FText& NewText)
{
	DraftSpec.PremiseText = NewText.ToString();
	if (ForgeDmSensesText.IsValid())
	{
		const FString Sensed = UIWGameBridgeSubsystem::DetectThemeFromPremiseText(DraftSpec.PremiseText, DraftSpec.PremiseTitle);
		ForgeDmSensesText->SetText(FText::FromString(FString::Printf(TEXT("DM Senses Starting Biome: %s"), *FormatDisplayLabel(Sensed))));
	}
}

void SIWGameHudWidget::OnForgeTitleChanged(const FText& NewText)
{
	DraftSpec.PremiseTitle = NewText.ToString();
}

FReply SIWGameHudWidget::OnOpenHeroVaultClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	PreviousModeBeforeCreator = CurrentMode;
	SetHudMode(EIWHudMode::HeroVault);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnOpenSavedGamesClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	PreviousModeBeforeCreator = CurrentMode;
	SetHudMode(EIWHudMode::SavedGames);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnOpenRulesCodexClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	PreviousModeBeforeCreator = CurrentMode;
	SetHudMode(EIWHudMode::RulesCodex);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCloseSubModalClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	if (PreviousModeBeforeCreator == EIWHudMode::HeroVault || PreviousModeBeforeCreator == EIWHudMode::SavedGames || PreviousModeBeforeCreator == EIWHudMode::RulesCodex)
	{
		PreviousModeBeforeCreator = EIWHudMode::Landing;
	}
	else if (PreviousModeBeforeCreator == EIWHudMode::WorldMap || PreviousModeBeforeCreator == EIWHudMode::CampSanctuary)
	{
		PreviousModeBeforeCreator = EIWHudMode::Playing;
	}
	SetHudMode(PreviousModeBeforeCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnLoadHeroFromVault(FIWHeroCreationSpec Hero, bool bGoToForge)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
	const FString KeepTitle = DraftSpec.PremiseTitle;
	const FString KeepText = DraftSpec.PremiseText;
	const FString KeepTheme = DraftSpec.PremiseTheme;
	const int32 KeepLevel = DraftSpec.StartingLevel;
	DraftSpec = Hero;
	DraftSpec.PremiseTitle = KeepTitle;
	DraftSpec.PremiseText = KeepText;
	DraftSpec.PremiseTheme = KeepTheme;
	DraftSpec.StartingLevel = KeepLevel;
	SelectedVaultChampionId = bGoToForge ? Hero.HeroId : FString();
	CreatorPointsRemaining = 0;
	SetHudMode(bGoToForge ? EIWHudMode::ForgeAdventure : EIWHudMode::CharacterCreator);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnDeleteHeroFromVault(FString HeroId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
		Bridge->DeleteVaultHero(HeroId);
		if (SelectedVaultChampionId == HeroId) SelectedVaultChampionId.Empty();
		RebuildHeroVaultContents();
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnBackToForgeClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	SetHudMode(EIWHudMode::ForgeAdventure);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectCreatorTab(EIWCreatorTab Tab)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	ActiveCreatorTab = Tab;
	RefreshCreatorVisuals();
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnRollRandomHeroClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_DiceRoll"), 0.65f);
	static const TCHAR* Classes[] = { TEXT("vanguard"), TEXT("shadowblade"), TEXT("arcanist"), TEXT("warden"), TEXT("ranger"), TEXT("bard"), TEXT("warlock"), TEXT("monk") };
	static const TCHAR* Races[] = { TEXT("human"), TEXT("elf"), TEXT("dwarf"), TEXT("halfling"), TEXT("tiefling"), TEXT("dragonborn"), TEXT("orc"), TEXT("gnome") };
	static const TCHAR* Origins[] = { TEXT("exiled_noble"), TEXT("ashwaste_survivor"), TEXT("wandering_scholar"), TEXT("street_shadow"), TEXT("temple_foundling"), TEXT("pit_fighter") };
	DraftSpec.Archetype = Classes[FMath::RandRange(0, UE_ARRAY_COUNT(Classes) - 1)];
	DraftSpec.Race = Races[FMath::RandRange(0, UE_ARRAY_COUNT(Races) - 1)];
	DraftSpec.Origin = Origins[FMath::RandRange(0, UE_ARRAY_COUNT(Origins) - 1)];
	ResetAttributesForClass(DraftSpec.Archetype);
	OnRollRandomNameClicked();
	DraftSpec.Traits.Empty();
	DraftSpec.Traits.Add(TEXT("tenacious_spirit"));
	for (const FIWTraitDef& Tr : GTraitsCatalog)
	{
		if (DraftSpec.Archetype.Equals(Tr.AllowedClass, ESearchCase::IgnoreCase))
		{
			DraftSpec.Traits.Add(FString(Tr.Id));
			break;
		}
	}
	RefreshCreatorVisuals();
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnRollRandomNameClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_DiceRoll"), 0.50f);
	static const TCHAR* Firsts[] = { TEXT("Kaelen"), TEXT("Theren"), TEXT("Seraphina"), TEXT("Bramwell"), TEXT("Isolde"), TEXT("Darian"), TEXT("Vesper"), TEXT("Tamsin"), TEXT("Garrick"), TEXT("Mirella") };
	static const TCHAR* Lasts[] = { TEXT("Thorn"), TEXT("Ashford"), TEXT("Stormveil"), TEXT("Duskward"), TEXT("Ironcrest"), TEXT("Grimshaw"), TEXT("Moonhollow"), TEXT("Blackbriar") };
	DraftSpec.HeroName = FString::Printf(TEXT("%s %s"), Firsts[FMath::RandRange(0, UE_ARRAY_COUNT(Firsts) - 1)], Lasts[FMath::RandRange(0, UE_ARRAY_COUNT(Lasts) - 1)]);
	if (HeroNameInput.IsValid()) HeroNameInput->SetText(FText::FromString(DraftSpec.HeroName));
	RefreshCreatorVisuals();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectPronouns(FString NewPronouns)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	DraftSpec.Pronouns = NewPronouns;
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnToggleTrait(FString TraitId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	const int32 MaxTraits = DraftSpec.Race.Equals(TEXT("human"), ESearchCase::IgnoreCase) ? 3 : 2;
	if (DraftSpec.Traits.Contains(TraitId))
	{
		DraftSpec.Traits.Remove(TraitId);
	}
	else
	{
		if (DraftSpec.Traits.Num() >= MaxTraits && DraftSpec.Traits.Num() > 0)
		{
			DraftSpec.Traits.RemoveAt(0);
		}
		DraftSpec.Traits.Add(TraitId);
	}
	RefreshCreatorVisuals();
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnAdjustAttribute(int32 AttrIndex, int32 Delta)
{
	if (Delta > 0 && CreatorPointsRemaining <= 0) return FReply::Handled();
	int32* Targets[6] = { &DraftSpec.Might, &DraftSpec.Agility, &DraftSpec.Resilience, &DraftSpec.Intellect, &DraftSpec.Awareness, &DraftSpec.Presence };
	if (AttrIndex < 0 || AttrIndex >= 6) return FReply::Handled();
	int32& Val = *Targets[AttrIndex];
	if (Val + Delta < 8 || Val + Delta > 18) return FReply::Handled();
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	Val += Delta;
	CreatorPointsRemaining -= Delta;
	RefreshCreatorVisuals();
	RebuildCreatorTabContent();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectAppearanceOption(FString Category, FString Value)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	if (Category == TEXT("armorTheme")) DraftSpec.ArmorTheme = Value;
	else if (Category == TEXT("bodyType")) DraftSpec.BodyType = Value;
	else if (Category == TEXT("weaponStyle")) DraftSpec.WeaponStyle = Value;
	else if (Category == TEXT("headgear")) DraftSpec.Headgear = Value;
	RebuildCreatorTabContent();
	return FReply::Handled();
}

void SIWGameHudWidget::OnBioChanged(const FText& NewText)
{
	DraftSpec.Bio = NewText.ToString();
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
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		if (Bridge->IsCombatActive())
		{
			AppendLogEntry(TEXT("System"), TEXT("Combat active — click enemies, class abilities, ground tiles to move, or End Turn."), FLinearColor(0.96f, 0.78f, 0.36f, 1.0f));
			return FReply::Handled();
		}
	}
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

	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	auto ResolveSettledColors = [this](FLinearColor& OutRim, FLinearColor& OutFacet)
	{
		if (ActiveDiceRoll.bCritical)
		{
			OutRim = FLinearColor(0.98f, 0.84f, 0.30f, 1.0f);
			OutFacet = FLinearColor(0.95f, 0.72f, 0.22f, 0.85f);
		}
		else if (ActiveDiceRoll.bHasDC && !ActiveDiceRoll.bSuccess)
		{
			OutRim = FLinearColor(0.94f, 0.34f, 0.34f, 1.0f);
			OutFacet = FLinearColor(0.75f, 0.24f, 0.24f, 0.80f);
		}
		else if (ActiveDiceRoll.bHasDC)
		{
			OutRim = FLinearColor(0.30f, 0.90f, 0.56f, 1.0f);
			OutFacet = FLinearColor(0.24f, 0.70f, 0.45f, 0.80f);
		}
		else
		{
			OutRim = FLinearColor(0.94f, 0.78f, 0.38f, 1.0f);
			OutFacet = FLinearColor(0.72f, 0.58f, 0.28f, 0.80f);
		}
	};

	if (bDiceRollAnimating)
	{
		DiceAnimElapsedSec += InDeltaTime;
		const float T = FMath::Clamp(DiceAnimElapsedSec / FMath::Max(0.2f, DiceAnimDurationSec), 0.0f, 1.0f);
		const float EaseOut = 1.0f - FMath::Pow(1.0f - T, 3.0f);
		const float AngleRad = (2.5f * 2.0f * PI) * EaseOut;
		const float BounceScale = 1.0f + 0.14f * FMath::Abs(FMath::Sin(T * PI * 3.0f)) * (1.0f - T);

		if (DiceAnimElapsedSec >= DiceNextFaceSwapSec)
		{
			const int32 Sides = FMath::Max(4, ActiveDiceRoll.Sides);
			int32 NextFace = FMath::RandRange(1, Sides);
			if (NextFace == DiceDisplayedFace) NextFace = (NextFace % Sides) + 1;
			DiceDisplayedFace = NextFace;
			DiceNextFaceSwapSec = DiceAnimElapsedSec + FMath::Lerp(0.045f, 0.13f, T * T);
		}

		if (DiceDieWidget.IsValid())
		{
			const FLinearColor RollRim(0.45f, 0.78f, 0.98f, 1.0f);
			const FLinearColor RollFacet(0.28f, 0.52f, 0.82f, 0.82f);
			DiceDieWidget->SetVisualState(DiceDisplayedFace, RollRim, RollFacet, AngleRad, BounceScale);
		}

		if (T >= 1.0f)
		{
			bDiceRollAnimating = false;
			DiceImpactPopSec = 0.32f;
			DiceDisplayedFace = ActiveDiceRoll.DieResult;

			FLinearColor RimCol, FacetCol;
			ResolveSettledColors(RimCol, FacetCol);
			if (DiceDieWidget.IsValid())
			{
				DiceDieWidget->SetVisualState(ActiveDiceRoll.DieResult, RimCol, FacetCol, 0.0f, 1.18f);
			}

			if (DiceBreakdownText.IsValid())
			{
				const FString ModStr = ActiveDiceRoll.Modifier >= 0
					? FString::Printf(TEXT("+ %d"), ActiveDiceRoll.Modifier)
					: FString::Printf(TEXT("- %d"), FMath::Abs(ActiveDiceRoll.Modifier));
				const FString DcStr = ActiveDiceRoll.bHasDC ? FString::Printf(TEXT("  (DC %d)"), ActiveDiceRoll.DC) : TEXT("");
				DiceBreakdownText->SetText(FText::FromString(FString::Printf(TEXT("Die: %d %s = %d%s"),
					ActiveDiceRoll.DieResult, *ModStr, ActiveDiceRoll.Total, *DcStr)));
			}
			if (DiceOutcomeText.IsValid())
			{
				if (ActiveDiceRoll.bCritical)
				{
					DiceOutcomeText->SetText(FText::FromString(TEXT("★ CRITICAL SUCCESS! ★")));
					DiceOutcomeText->SetColorAndOpacity(FSlateColor(FLinearColor(0.98f, 0.84f, 0.34f, 1.0f)));
				}
				else if (ActiveDiceRoll.bHasDC)
				{
					DiceOutcomeText->SetText(FText::FromString(ActiveDiceRoll.bSuccess ? TEXT("✓ SUCCESS") : TEXT("✗ FAILURE")));
					DiceOutcomeText->SetColorAndOpacity(FSlateColor(ActiveDiceRoll.bSuccess ? FLinearColor(0.36f, 0.90f, 0.56f, 1.0f) : FLinearColor(0.94f, 0.38f, 0.36f, 1.0f)));
				}
				else
				{
					DiceOutcomeText->SetText(FText::FromString(FormatDisplayLabel(ActiveDiceRoll.Kind).ToUpper()));
					DiceOutcomeText->SetColorAndOpacity(FSlateColor(FLinearColor(0.94f, 0.78f, 0.38f, 1.0f)));
				}
				DiceOutcomeText->SetVisibility(EVisibility::Visible);
			}

			const bool bCanReroll = Bridge && Bridge->PartyInspiration > 0 && !ActiveDiceRoll.bCritical && ActiveDiceRoll.bHasDC && !ActiveDiceRoll.Label.Contains(TEXT("[Inspired]"));
			if (DiceInspirationBtn.IsValid())
			{
				DiceInspirationBtn->SetVisibility(bCanReroll ? EVisibility::Visible : EVisibility::Collapsed);
			}
			if (DiceInspirationBtnText.IsValid() && bCanReroll)
			{
				DiceInspirationBtnText->SetText(FText::FromString(FString::Printf(TEXT("★ Spend Inspiration to Reroll (%d Left)"), Bridge->PartyInspiration)));
			}
			if (DiceContinueBtn.IsValid())
			{
				DiceContinueBtn->SetVisibility(EVisibility::Visible);
			}
			if (Bridge)
			{
				if (ActiveDiceRoll.bHasDC)
				{
					Bridge->PlaySfx(ActiveDiceRoll.bSuccess ? TEXT("SFX_DiceSuccess") : TEXT("SFX_DiceFail"), 0.72f);
				}
				else if (ActiveDiceRoll.bCritical)
				{
					Bridge->PlaySfx(TEXT("SFX_DiceSuccess"), 0.82f);
				}
			}
			DiceBannerRemainingSec = bCanReroll ? 8.5f : 4.2f;
		}
	}
	else if (DiceImpactPopSec > 0.0f)
	{
		DiceImpactPopSec = FMath::Max(0.0f, DiceImpactPopSec - InDeltaTime);
		const float PopPhase = DiceImpactPopSec / 0.32f;
		const float Scale = 1.0f + 0.24f * FMath::Sin(PopPhase * PI);
		if (DiceDieWidget.IsValid())
		{
			FLinearColor RimCol, FacetCol;
			ResolveSettledColors(RimCol, FacetCol);
			DiceDieWidget->SetVisualState(ActiveDiceRoll.DieResult, RimCol, FacetCol, 0.0f, Scale);
		}
	}

	if (!bDiceRollAnimating && DiceBannerRemainingSec > 0.0f)
	{
		DiceBannerRemainingSec -= InDeltaTime;
		if (DiceBannerRemainingSec <= 0.0f && DiceBannerRoot.IsValid())
		{
			DiceBannerRemainingSec = 0.0f;
			DiceBannerRoot->SetVisibility(EVisibility::Collapsed);
		}
	}
	if (XpToastRemainingSec > 0.0f)
	{
		XpToastRemainingSec -= InDeltaTime;
		if (XpToastRemainingSec <= 0.0f && XpToastRoot.IsValid())
		{
			XpToastRemainingSec = 0.0f;
			XpToastRoot->SetVisibility(EVisibility::Collapsed);
		}
	}
}

void SIWGameHudWidget::ShowDiceRollBanner(const FIWRollRecord& Roll)
{
	if (!DiceBannerRoot.IsValid()) return;
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();

	ActiveDiceRoll = Roll;
	bDiceRollAnimating = true;
	DiceAnimElapsedSec = 0.0f;
	DiceAnimDurationSec = 0.95f;
	DiceNextFaceSwapSec = 0.0f;
	DiceImpactPopSec = 0.0f;
	DiceBannerRemainingSec = 0.0f;
	DiceDisplayedFace = FMath::RandRange(1, FMath::Max(4, Roll.Sides));

	if (DiceTitleText.IsValid())
	{
		const FString Actor = Roll.ActorName.IsEmpty() ? TEXT("Party") : Roll.ActorName;
		const FString Label = Roll.Label.IsEmpty() ? FormatDisplayLabel(Roll.Kind) : Roll.Label;
		DiceTitleText->SetText(FText::FromString(FString::Printf(TEXT("%s  ·  %s"), *Actor.ToUpper(), *Label.ToUpper())));
	}
	if (DiceBreakdownText.IsValid())
	{
		DiceBreakdownText->SetText(FText::FromString(FString::Printf(TEXT("Rolling d%d..."), FMath::Max(4, Roll.Sides))));
	}
	if (DiceOutcomeText.IsValid())
	{
		DiceOutcomeText->SetVisibility(EVisibility::Collapsed);
	}
	if (DiceInspirationBtn.IsValid())
	{
		DiceInspirationBtn->SetVisibility(EVisibility::Collapsed);
	}
	if (DiceContinueBtn.IsValid())
	{
		DiceContinueBtn->SetVisibility(EVisibility::Collapsed);
	}
	if (DiceDieWidget.IsValid())
	{
		DiceDieWidget->SetVisualState(DiceDisplayedFace, FLinearColor(0.45f, 0.78f, 0.98f, 1.0f), FLinearColor(0.28f, 0.52f, 0.82f, 0.82f), 0.0f, 1.08f);
	}
	if (Bridge)
	{
		Bridge->PlaySfx(TEXT("SFX_DiceRoll"), 0.82f);
	}

	DiceBannerRoot->SetVisibility(EVisibility::Visible);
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
			const int32 MaxAbil = FMath::Min(5, SelectedHero->Abilities.Num());
			for (int32 i = 0; i < MaxAbil; ++i)
			{
				const FString AbilId = SelectedHero->Abilities[i];
				const FString Label = FormatDisplayLabel(AbilId);
				const bool bIsArmed = (!Bridge->ArmedAbilityId.IsEmpty() && Bridge->ArmedAbilityId == AbilId);
				ClassAbilitiesRowBox->AddSlot()
					.AutoWidth()
					.Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
					[
						SNew(SButton)
						.ButtonStyle(bIsArmed ? &CrimsonActionButtonStyle : &PillSelectedButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnClassAbilityClicked, AbilId)
						[
							SNew(STextBlock)
							.Text(FText::FromString(bIsArmed ? FString::Printf(TEXT("* %s"), *Label) : Label))
							.Font(MakeHudFont(true, 10))
							.ColorAndOpacity(FSlateColor(bIsArmed ? FLinearColor(0.98f, 0.94f, 0.88f, 1.0f) : AbilityGold))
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
		if (DrawerTitleText.IsValid()) DrawerTitleText->SetText(FText::FromString(TEXT("CHARACTER SHEET & GEAR")));
		const FIWEntity* Hero = Bridge->FindAnyRosterEntityById(Bridge->SelectedHeroId);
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
		const FString SubSuffix = !Hero->SubclassName.IsEmpty() ? FString::Printf(TEXT(" (%s)"), *Hero->SubclassName) : FString();
		const int32 SheetXpGoal = FMath::Max(1, Hero->XpToNextLevel > 0 ? Hero->XpToNextLevel : UIWGameBridgeSubsystem::GetXpThresholdForLevel(Hero->Level));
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
				SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("Lv %d %s %s%s  (%d/%d XP)"),
					Hero->Level, *FormatDisplayLabel(Hero->Race), *FormatDisplayLabel(Hero->Archetype), *SubSuffix, Hero->Xp, SheetXpGoal)))
				.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("HP %d/%d  ·  AC %d  ·  SPD %d"),
					Hero->Hp, Hero->MaxHp, Hero->Defense, Hero->Speed)))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(MutedText))
			]
		];
		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))[ HeaderRow ];

		const float SheetHpPct = Hero->MaxHp > 0 ? FMath::Clamp(static_cast<float>(Hero->Hp) / static_cast<float>(Hero->MaxHp), 0.0f, 1.0f) : 0.0f;
		const float SheetXpPct = FMath::Clamp(static_cast<float>(Hero->Xp) / static_cast<float>(SheetXpGoal), 0.0f, 1.0f);

		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 3.0f))
		[
			SNew(SBox).HeightOverride(7.0f)
			[
				SNew(SProgressBar).Percent(SheetHpPct).FillColorAndOpacity(FLinearColor(0.22f, 0.80f, 0.44f, 1.0f))
			]
		];
		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
		[
			SNew(SBox).HeightOverride(3.0f)
			[
				SNew(SProgressBar).Percent(SheetXpPct).FillColorAndOpacity(FLinearColor(0.92f, 0.74f, 0.28f, 0.92f))
			]
		];

		if (Hero->bCanLevelUp || (Hero->Faction == TEXT("party") && Hero->Xp >= SheetXpGoal))
		{
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 6.0f))
			[
				SNew(SButton)
				.ButtonStyle(&PrimaryGoldButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnLevelUpHeroClicked, Hero->Id)
				[
					SNew(STextBlock)
					.Text(FText::FromString(FString::Printf(TEXT("★ LEVEL UP WIZARD -> LV %d"), Hero->Level + 1)))
					.Font(MakeHudFont(true, 9))
					.ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
				]
			];
		}

		if (!Hero->bIsLeader && Hero->Faction == TEXT("party"))
		{
			const float AppPct = FMath::Clamp(static_cast<float>(Hero->ApprovalScore + 100) / 200.0f, 0.0f, 1.0f);
			const FLinearColor AppCol = Hero->ApprovalScore >= 30
				? FLinearColor(0.32f, 0.88f, 0.56f, 1.0f)
				: (Hero->ApprovalScore < 0 ? FLinearColor(0.96f, 0.46f, 0.44f, 1.0f) : FLinearColor(0.45f, 0.78f, 0.98f, 1.0f));
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 6.0f))
			[
				SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 5.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f)
						[
							SNew(STextBlock).Text(FText::FromString(TEXT("Companion Approval")))
							.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(MutedText))
						]
						+ SHorizontalBox::Slot().AutoWidth()
						[
							SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s (%s%d)"), *Hero->ApprovalTier, Hero->ApprovalScore >= 0 ? TEXT("+") : TEXT(""), Hero->ApprovalScore)))
							.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(AppCol))
						]
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 3.0f, 0.0f, 0.0f))
					[
						SNew(SBox).HeightOverride(4.0f)
						[
							SNew(SProgressBar).Percent(AppPct).FillColorAndOpacity(AppCol)
						]
					]
				]
			];
		}

		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
		[
			SNew(SBox).HeightOverride(1.0f) [ SNew(SBorder).BorderImage(GoldLineBrush.Get()) ]
		];

		auto MakeAttrTile = [this, &GoldText, &IvoryText, &MutedText](const FString& Code, int32 Score) -> TSharedRef<SWidget>
		{
			const int32 Mod = FMath::FloorToInt(static_cast<float>(Score - 10) * 0.5f);
			const FString ModStr = Mod >= 0 ? FString::Printf(TEXT("+%d"), Mod) : FString::Printf(TEXT("%d"), Mod);
			return SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 6.0f))
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[
					SNew(STextBlock).Text(FText::FromString(Code))
					.Font(MakeTitleFont(8, false)).ColorAndOpacity(FSlateColor(GoldText))
				]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(FMargin(0.0f, 1.0f))
				[
					SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%d"), Score)))
					.Font(MakeTitleFont(14, true)).ColorAndOpacity(FSlateColor(IvoryText))
				]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[
					SNew(STextBlock).Text(FText::FromString(ModStr))
					.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(Mod >= 0 ? FLinearColor(0.45f, 0.90f, 0.60f, 1.0f) : MutedText))
				]
			];
		};

		TSharedRef<SWidget> T_Mgt = MakeAttrTile(TEXT("MGT"), Hero->Might);
		TSharedRef<SWidget> T_Agi = MakeAttrTile(TEXT("AGI"), Hero->Agility);
		TSharedRef<SWidget> T_Res = MakeAttrTile(TEXT("RES"), Hero->Resilience);
		TSharedRef<SWidget> T_Int = MakeAttrTile(TEXT("INT"), Hero->Intellect);
		TSharedRef<SWidget> T_Awr = MakeAttrTile(TEXT("AWR"), Hero->Awareness);
		TSharedRef<SWidget> T_Pre = MakeAttrTile(TEXT("PRE"), Hero->Presence);

		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 5.0f))
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))[ T_Mgt ]
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(2.0f, 0.0f, 2.0f, 0.0f))[ T_Agi ]
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))[ T_Res ]
		];
		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))[ T_Int ]
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(2.0f, 0.0f, 2.0f, 0.0f))[ T_Awr ]
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))[ T_Pre ]
		];

		// ── Equipment Paperdoll (5 Slots) ────────────────────────────────────
		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 6.0f, 0.0f, 4.0f))
		[
			SNew(STextBlock).Text(FText::FromString(TEXT("EQUIPMENT PAPERDOLL")))
			.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
		];

		struct FEquipSlotDef
		{
			const TCHAR* Id;
			const TCHAR* Label;
		};
		static const FEquipSlotDef GEquipSlots[5] = {
			{ TEXT("mainHand"), TEXT("Main Hand") },
			{ TEXT("offHand"), TEXT("Off-Hand") },
			{ TEXT("armor"), TEXT("Armor / Robes") },
			{ TEXT("head"), TEXT("Headgear") },
			{ TEXT("accessory"), TEXT("Accessory") }
		};

		for (const FEquipSlotDef& SlotDef : GEquipSlots)
		{
			const FString SlotId(SlotDef.Id);
			const FIWItem* Equipped = Hero->Equipment.Find(SlotId);
			const bool bPickerOpen = (ActiveEquipPickerSlot == SlotId);

			TSharedRef<SHorizontalBox> SlotRow = SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("%s:  %s"), SlotDef.Label, Equipped ? *Equipped->Name : TEXT("Empty"))))
						.Font(MakeHudFont(Equipped != nullptr, 9))
						.ColorAndOpacity(FSlateColor(Equipped ? GetRarityColor(Equipped->Rarity) : MutedText))
						.AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(Equipped && !Equipped->BonusSummary.IsEmpty() ? Equipped->BonusSummary : TEXT("")))
						.Font(MakeHudFont(false, 8))
						.ColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.90f, 0.62f, 1.0f)))
						.Visibility((Equipped && !Equipped->BonusSummary.IsEmpty()) ? EVisibility::Visible : EVisibility::Collapsed)
					]
				];

			if (Equipped)
			{
				SlotRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton)
					.ButtonStyle(&GhostButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnUnequipSlotClicked, Hero->Id, SlotId)
					[
						SNew(STextBlock).Text(FText::FromString(TEXT("Unequip"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.62f, 0.56f, 1.0f)))
					]
				];
			}

			SlotRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
			[
				SNew(SButton)
				.ButtonStyle(bPickerOpen ? &PillSelectedButtonStyle : &PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnToggleEquipSlotPicker, SlotId)
				[
					SNew(STextBlock).Text(FText::FromString(bPickerOpen ? TEXT("Close") : (Equipped ? TEXT("Swap") : TEXT("Equip"))))
					.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(GoldText))
				]
			];

			TSharedRef<SVerticalBox> SlotCardInner = SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()[ SlotRow ];

			if (bPickerOpen)
			{
				TSharedRef<SVerticalBox> PickerBox = SNew(SVerticalBox);
				int32 CandidateCount = 0;
				for (const FIWItem& BagItem : Bridge->PartyInventory)
				{
					if (!BagItem.bEquipable) continue;
					if (!BagItem.Slot.IsEmpty() && !BagItem.Slot.Equals(SlotId, ESearchCase::IgnoreCase)) continue;
					++CandidateCount;
					PickerBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 0.0f))
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
						[
							SNew(STextBlock)
							.Text(FText::FromString(BagItem.BonusSummary.IsEmpty() ? BagItem.Name : FString::Printf(TEXT("%s (%s)"), *BagItem.Name, *BagItem.BonusSummary)))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(GetRarityColor(BagItem.Rarity))).AutoWrapText(true)
						]
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
						[
							SNew(SButton)
							.ButtonStyle(&PrimaryGoldButtonStyle)
							.OnClicked(this, &SIWGameHudWidget::OnEquipItemClicked, Hero->Id, BagItem.Name, SlotId)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("Put On"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f)))
							]
						]
					];
				}
				if (CandidateCount == 0)
				{
					PickerBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SNew(STextBlock).Text(FText::FromString(TEXT("No matching gear for this slot in pack.")))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText))
					];
				}
				SlotCardInner->AddSlot().AutoHeight().Padding(FMargin(4.0f, 4.0f, 0.0f, 0.0f))[ PickerBox ];
			}

			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
			[
				SNew(SBorder).BorderImage(Equipped ? CardSelectedBrush.Get() : CardNormalBrush.Get()).Padding(FMargin(8.0f, 5.0f))
				[
					SlotCardInner
				]
			];
		}

		if (Hero->Feats.Num() > 0 || Hero->Passives.Num() > 0)
		{
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 8.0f, 0.0f, 2.0f))
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("FEATS & PASSIVES")))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
			];
			TArray<FString> CombinedTraits;
			for (const FString& P : Hero->Passives) CombinedTraits.Add(FormatDisplayLabel(P));
			for (const FString& F : Hero->Feats) CombinedTraits.Add(FormatDisplayLabel(F));
			DrawerContentBox->AddSlot().AutoHeight()
			[
				SNew(STextBlock).Text(FText::FromString(FString::Join(CombinedTraits, TEXT(" · "))))
				.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.55f, 0.90f, 0.72f, 1.0f))).AutoWrapText(true)
			];
		}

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
			TSharedRef<SWrapBox> AbilWrap = SNew(SWrapBox).UseAllottedSize(true);
			for (const FString& Abil : Hero->Abilities)
			{
				TSharedRef<SWidget> AbilChip = SNew(SBox)
					.Padding(FMargin(0.0f, 2.0f, 5.0f, 2.0f))
					[
						SNew(SButton)
						.ButtonStyle(&PillSelectedButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnClassAbilityClicked, Abil)
						[
							SNew(STextBlock)
							.Text(FText::FromString(FormatDisplayLabel(Abil)))
							.Font(MakeHudFont(true, 8))
							.ColorAndOpacity(FSlateColor(GoldText))
						]
					];
				AbilWrap->AddSlot()[ AbilChip ];
			}
			DrawerContentBox->AddSlot().AutoHeight()[ AbilWrap ];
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
			const FString KindL = Item.Kind.ToLower();
			const bool bUsable = (KindL == TEXT("consumable") || KindL == TEXT("potion") || KindL == TEXT("scroll") || KindL == TEXT("food"));

			TSharedRef<SHorizontalBox> ItemHeaderRow = SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
				[
					SNew(STextBlock)
					.Text(FText::FromString(FString::Printf(TEXT("%dx %s  [%s]"), FMath::Max(1, Item.Quantity), *Item.Name,
						!Item.Slot.IsEmpty() ? *FormatDisplayLabel(Item.Slot) : *FormatDisplayLabel(Item.Kind))))
					.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(RarityCol)).AutoWrapText(true)
				];

			if (Item.bEquipable)
			{
				ItemHeaderRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(6.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton)
					.ButtonStyle(&PillSelectedButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnEquipItemClicked, Bridge->SelectedHeroId, Item.Name, Item.Slot)
					[
						SNew(STextBlock).Text(FText::FromString(TEXT("Equip"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(GoldText))
					]
				];
			}

			if (bUsable)
			{
				ItemHeaderRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(6.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton)
					.ButtonStyle(&PillNormalButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnUseBagItemClicked, Item.Name)
					[
						SNew(STextBlock).Text(FText::FromString(TEXT("Use"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(GoldText))
					]
				];
			}

			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.5f))
			[
				SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 6.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						ItemHeaderRow
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(Item.BonusSummary))
						.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.45f, 0.90f, 0.62f, 1.0f)))
						.Visibility(Item.BonusSummary.IsEmpty() ? EVisibility::Collapsed : EVisibility::Visible)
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
		if (DrawerTitleText.IsValid()) DrawerTitleText->SetText(FText::FromString(TEXT("JOURNAL & CHRONICLES")));

		// ── 4-Tab Bar: Quests | Lore | Factions | Puzzles ────────────────────
		TSharedRef<SHorizontalBox> SubTabRow = SNew(SHorizontalBox);
		auto AddJTab = [&](EIWJournalSubTab Tab, const FString& Label)
		{
			const bool bSel = (ActiveJournalTab == Tab);
			SubTabRow->AddSlot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 3.0f, 0.0f))
			[
				SNew(SButton)
				.ButtonStyle(bSel ? &PillSelectedButtonStyle : &GhostButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnSelectJournalTab, Tab)
				[
					SNew(STextBlock)
					.Text(FText::FromString(Label))
					.Font(MakeHudFont(bSel, 8))
					.ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText))
				]
			];
		};
		AddJTab(EIWJournalSubTab::Quests, FString::Printf(TEXT("Quests (%d)"), Bridge->ActiveQuests.Num()));
		AddJTab(EIWJournalSubTab::LoreNpcs, FString::Printf(TEXT("Lore (%d)"), Bridge->RecurringNpcs.Num() + Bridge->CampaignArc.WorldConsequences.Num()));
		AddJTab(EIWJournalSubTab::Factions, FString::Printf(TEXT("Factions (%d)"), Bridge->Factions.Num()));
		AddJTab(EIWJournalSubTab::Puzzles, FString::Printf(TEXT("Puzzles (%d)"), Bridge->CurrentScene.Puzzles.Num()));
		DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))[ SubTabRow ];

		if (ActiveJournalTab == EIWJournalSubTab::Quests)
		{
			for (const FIWQuest& Q : Bridge->ActiveQuests)
			{
				const bool bDone = Q.Status.Equals(TEXT("done"), ESearchCase::IgnoreCase);
				const bool bFailed = Q.Status.Equals(TEXT("failed"), ESearchCase::IgnoreCase);
				const FLinearColor StatusCol = bDone
					? FLinearColor(0.38f, 0.88f, 0.56f, 1.0f)
					: (bFailed ? FLinearColor(0.96f, 0.44f, 0.44f, 1.0f) : GoldText);

				TSharedRef<SVerticalBox> QInner = SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
						[
							SNew(STextBlock)
							.Text(FText::FromString(FString::Printf(TEXT("[%s] %s"), *Q.Status.ToUpper(), *Q.Title)))
							.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(StatusCol)).AutoWrapText(true)
						]
						+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
						[
							SNew(SButton)
							.ButtonStyle(&GhostButtonStyle)
							.OnClicked(this, &SIWGameHudWidget::OnAskAboutQuestClicked, Q.Title)
							[
								SNew(STextBlock).Text(FText::FromString(TEXT("Ask DM"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(GoldText))
							]
						]
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("%s%s"), *FormatDisplayLabel(Q.Category), Q.Location.IsEmpty() ? TEXT("") : *FString::Printf(TEXT("  ·  %s"), *Q.Location))))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText))
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(bDone && !Q.Result.IsEmpty() ? Q.Result : Q.Note))
						.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
					];

				if (Q.Objectives.Num() > 0)
				{
					QInner->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f, 0.0f, 0.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Join(Q.Objectives, TEXT("\n"))))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
					];
				}
				if (Q.History.Num() > 0)
				{
					QInner->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f, 0.0f, 0.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(TEXT("Milestones: ") + FString::Join(Q.History, TEXT(" · "))))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.65f, 0.80f, 0.95f, 1.0f))).AutoWrapText(true)
					];
				}

				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
				[
					SNew(SBorder).BorderImage(bDone ? CardNormalBrush.Get() : CardSelectedBrush.Get()).Padding(FMargin(10.0f, 8.0f))
					[
						QInner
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
		else if (ActiveJournalTab == EIWJournalSubTab::LoreNpcs)
		{
			const FIWCampaignArc& Arc = Bridge->CampaignArc;
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 6.0f))
			[
				SNew(SBorder).BorderImage(CardSelectedBrush.Get()).Padding(FMargin(10.0f, 8.0f))
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("ACT %d  ·  %s"), FMath::Max(1, Arc.Act), Arc.Title.IsEmpty() ? TEXT("Living Campaign Chronicle") : *Arc.Title)))
						.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText)).AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(Arc.OverarchingThreat.IsEmpty() ? TEXT("Your party's choices and bargains shape the realm chronicle.") : Arc.OverarchingThreat))
						.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
					]
				]
			];

			if (Arc.Beats.Num() > 0)
			{
				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f, 0.0f, 2.0f))
				[
					SNew(STextBlock).Text(FText::FromString(TEXT("RESOLVED MILESTONES")))
					.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(GoldText))
				];
				for (const FIWCampaignBeat& B : Arc.Beats)
				{
					DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 5.0f))
						[
							SNew(STextBlock)
							.Text(FText::FromString(B.ResolvedNote.IsEmpty() ? B.Title : FString::Printf(TEXT("✓ %s — %s"), *B.Title, *B.ResolvedNote)))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.55f, 0.92f, 0.68f, 1.0f))).AutoWrapText(true)
						]
					];
				}
			}

			if (Arc.WorldConsequences.Num() > 0)
			{
				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 6.0f, 0.0f, 2.0f))
				[
					SNew(STextBlock).Text(FText::FromString(TEXT("WORLD CONSEQUENCES")))
					.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(GoldText))
				];
				for (int32 i = Arc.WorldConsequences.Num() - 1; i >= 0; --i)
				{
					const FIWWorldConsequence& Wc = Arc.WorldConsequences[i];
					DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 5.0f))
						[
							SNew(STextBlock)
							.Text(FText::FromString(Wc.SceneName.IsEmpty() ? Wc.Summary : FString::Printf(TEXT("[%s] %s"), *Wc.SceneName, *Wc.Summary)))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
						]
					];
				}
			}

			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 8.0f, 0.0f, 3.0f))
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("KNOWN CONTACTS & NPCS")))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.76f, 0.58f, 0.98f, 1.0f)))
			];
			for (const FIWRecurringNpc& Npc : Bridge->RecurringNpcs)
			{
				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
				[
					SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(8.0f, 6.0f))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f)
							[
								SNew(STextBlock).Text(FText::FromString(Npc.Name))
								.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(Npc.bAlive ? IvoryText : MutedText))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(STextBlock).Text(FText::FromString(Npc.bAlive ? Npc.Attitude.ToUpper() : TEXT("SLAIN")))
								.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(Npc.bAlive ? FLinearColor(0.82f, 0.68f, 0.98f, 1.0f) : FLinearColor(0.96f, 0.44f, 0.44f, 1.0f)))
							]
						]
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s%s"), Npc.Role.IsEmpty() ? TEXT("Contact") : *Npc.Role,
								Npc.LastSeenScene.IsEmpty() ? TEXT("") : *FString::Printf(TEXT("  ·  Last seen: %s"), *Npc.LastSeenScene))))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText))
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 0.0f))
						[
							SNew(STextBlock).Text(FText::FromString(Npc.Summary))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
						]
					]
				];
			}
			if (Bridge->RecurringNpcs.Num() == 0)
			{
				DrawerContentBox->AddSlot().AutoHeight()
				[
					SNew(STextBlock).Text(FText::FromString(TEXT("No recurring contacts recorded yet.")))
					.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText))
				];
			}
		}
		else if (ActiveJournalTab == EIWJournalSubTab::Factions)
		{
			for (const FIWFactionStanding& Fac : Bridge->Factions)
			{
				const float FactionPct = FMath::Clamp(static_cast<float>(Fac.Reputation + 100) / 200.0f, 0.0f, 1.0f);
				const FLinearColor FCol = Fac.Tier.Equals(TEXT("Allied"), ESearchCase::IgnoreCase)
					? FLinearColor(0.25f, 0.88f, 0.56f, 1.0f)
					: (Fac.Tier.Equals(TEXT("Friendly"), ESearchCase::IgnoreCase)
						? FLinearColor(0.35f, 0.78f, 0.98f, 1.0f)
						: (Fac.Tier.Equals(TEXT("Hostile"), ESearchCase::IgnoreCase)
							? FLinearColor(0.95f, 0.35f, 0.35f, 1.0f)
							: GoldText));
				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
				[
					SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(10.0f, 7.0f))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(SHorizontalBox)
							+ SHorizontalBox::Slot().FillWidth(1.0f)
							[
								SNew(STextBlock).Text(FText::FromString(Fac.Name))
								.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
							]
							+ SHorizontalBox::Slot().AutoWidth()
							[
								SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s (%s%d)"), *Fac.Tier, Fac.Reputation >= 0 ? TEXT("+") : TEXT(""), Fac.Reputation)))
								.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FCol))
							]
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 4.0f))
						[
							SNew(SBox).HeightOverride(5.0f)
							[
								SNew(SProgressBar).Percent(FactionPct).FillColorAndOpacity(FCol)
							]
						]
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(STextBlock).Text(FText::FromString(Fac.LatestNote))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
							.Visibility(Fac.LatestNote.IsEmpty() ? EVisibility::Collapsed : EVisibility::Visible)
						]
					]
				];
			}
			if (Bridge->Factions.Num() == 0)
			{
				DrawerContentBox->AddSlot().AutoHeight()
				[
					SNew(STextBlock).Text(FText::FromString(TEXT("No realm factions encountered yet. Choices & diplomacy shape faction standings.")))
					.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
				];
			}
		}
		else
		{
			for (const FIWScenePuzzle& Puz : Bridge->CurrentScene.Puzzles)
			{
				const bool bSolved = Puz.Status.Equals(TEXT("solved"), ESearchCase::IgnoreCase);
				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
				[
					SNew(SBorder).BorderImage(bSolved ? CardNormalBrush.Get() : CardSelectedBrush.Get()).Padding(FMargin(10.0f, 8.0f))
					[
						SNew(SVerticalBox)
						+ SVerticalBox::Slot().AutoHeight()
						[
							SNew(STextBlock)
							.Text(FText::FromString(FString::Printf(TEXT("[%s] %s (%s)"), *Puz.Status.ToUpper(), *Puz.Title, *FormatDisplayLabel(Puz.Archetype))))
							.Font(MakeHudFont(true, 9))
							.ColorAndOpacity(FSlateColor(bSolved ? FLinearColor(0.38f, 0.88f, 0.56f, 1.0f) : GoldText))
							.AutoWrapText(true)
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
						[
							SNew(STextBlock)
							.Text(FText::FromString(Puz.Clues.Num() > 0 ? (TEXT("Clues:\n• ") + FString::Join(Puz.Clues, TEXT("\n• "))) : TEXT("Inspect statues, levers, runes, or plaques nearby for clues.")))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
						]
						+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 3.0f, 0.0f, 0.0f))
						[
							SNew(STextBlock)
							.Text(FText::FromString(TEXT("Hints: ") + FString::Join(Puz.Hints, TEXT(" · "))))
							.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
							.Visibility(Puz.Hints.Num() > 0 ? EVisibility::Visible : EVisibility::Collapsed)
						]
					]
				];
			}
			if (Bridge->CurrentScene.Puzzles.Num() == 0)
			{
				DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 8.0f))
				[
					SNew(STextBlock).Text(FText::FromString(TEXT("No active room puzzles detected in this chamber. Inspect suspicious mechanisms to uncover hidden secrets.")))
					.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
				];
			}
			DrawerContentBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f))
			[
				SNew(SButton)
				.ButtonStyle(&ArcaneActionButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnHotbarInspectClicked)
				[
					SNew(STextBlock).Text(FText::FromString(TEXT("🔍 Investigate Room for Clues"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText))
				]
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

void SIWGameHudWidget::RebuildLogScrollBox()
{
	if (LogFilterAllBtn.IsValid()) LogFilterAllBtn->SetButtonStyle(ActiveLogFilter == TEXT("all") ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
	if (LogFilterStoryBtn.IsValid()) LogFilterStoryBtn->SetButtonStyle(ActiveLogFilter == TEXT("story") ? &PillSelectedButtonStyle : &PillNormalButtonStyle);
	if (LogFilterCombatBtn.IsValid()) LogFilterCombatBtn->SetButtonStyle(ActiveLogFilter == TEXT("combat") ? &PillSelectedButtonStyle : &PillNormalButtonStyle);

	if (!LogScrollBox.IsValid()) return;
	LogScrollBox->ClearChildren();

	for (const FIWHudLogEntry& Entry : StoredLogEntries)
	{
		if (ActiveLogFilter != TEXT("all") && Entry.Category != ActiveLogFilter)
		{
			continue;
		}
		const FString Formatted = FString::Printf(TEXT("[%s] %s"), *Entry.Speaker, *Entry.Message);
		LogScrollBox->AddSlot()
			.Padding(FMargin(0.0f, 2.0f))
			[
				SNew(STextBlock)
				.Text(FText::FromString(Formatted))
				.Font(MakeHudFont(false, 10))
				.AutoWrapText(true)
				.ColorAndOpacity(FSlateColor(Entry.Color))
			];
	}
	LogScrollBox->ScrollToEnd();
}

int32 SIWGameHudWidget::GetSkillAttributeMod(const FIWEntity* Hero, const FString& SkillName)
{
	if (!Hero) return 0;
	int32 Score = Hero->Awareness;
	if (SkillName == TEXT("Athletics"))
	{
		Score = Hero->Might;
	}
	else if (SkillName == TEXT("Acrobatics") || SkillName == TEXT("Sleight of Hand") || SkillName == TEXT("Stealth"))
	{
		Score = Hero->Agility;
	}
	else if (SkillName == TEXT("Arcana") || SkillName == TEXT("History") || SkillName == TEXT("Investigation") || SkillName == TEXT("Nature") || SkillName == TEXT("Religion"))
	{
		Score = Hero->Intellect;
	}
	else if (SkillName == TEXT("Deception") || SkillName == TEXT("Intimidation") || SkillName == TEXT("Performance") || SkillName == TEXT("Persuasion"))
	{
		Score = Hero->Presence;
	}
	return FMath::FloorToInt(static_cast<float>(Score - 10) * 0.5f);
}

void SIWGameHudWidget::RebuildSkillsDrawer()
{
	if (SkillCatAllBtn.IsValid()) SkillCatAllBtn->SetButtonStyle(ActiveSkillCategory == TEXT("all") ? &PillSelectedButtonStyle : &GhostButtonStyle);
	if (SkillCatSocialBtn.IsValid()) SkillCatSocialBtn->SetButtonStyle(ActiveSkillCategory == TEXT("social") ? &PillSelectedButtonStyle : &GhostButtonStyle);
	if (SkillCatExploreBtn.IsValid()) SkillCatExploreBtn->SetButtonStyle(ActiveSkillCategory == TEXT("exploration") ? &PillSelectedButtonStyle : &GhostButtonStyle);
	if (SkillCatPhysicalBtn.IsValid()) SkillCatPhysicalBtn->SetButtonStyle(ActiveSkillCategory == TEXT("physical") ? &PillSelectedButtonStyle : &GhostButtonStyle);
	if (SkillCatLoreBtn.IsValid()) SkillCatLoreBtn->SetButtonStyle(ActiveSkillCategory == TEXT("knowledge") ? &PillSelectedButtonStyle : &GhostButtonStyle);

	if (!SkillsDrawerListBox.IsValid()) return;
	SkillsDrawerListBox->ClearChildren();

	struct FIWSkillDef
	{
		const TCHAR* Name;
		const TCHAR* Category;
		const TCHAR* Template;
	};
	static const FIWSkillDef GSkillsCatalog[17] = {
		{ TEXT("Persuasion"), TEXT("social"), TEXT("Attempt a Persuasion check to diplomacy, reason, or negotiate.") },
		{ TEXT("Deception"), TEXT("social"), TEXT("Attempt a Deception check to bluff, disguise intent, or mislead.") },
		{ TEXT("Intimidation"), TEXT("social"), TEXT("Attempt an Intimidation check to coerce, threaten, or command.") },
		{ TEXT("Insight"), TEXT("social"), TEXT("Read motives, body language, and truthfulness with Insight.") },
		{ TEXT("Performance"), TEXT("social"), TEXT("Captivate or distract onlookers using Performance.") },
		{ TEXT("Perception"), TEXT("exploration"), TEXT("Scan the surroundings closely for hidden threats, traps, or clues.") },
		{ TEXT("Investigation"), TEXT("exploration"), TEXT("Examine physical evidence, mechanisms, or runes with Investigation.") },
		{ TEXT("Stealth"), TEXT("exploration"), TEXT("Move silently and slip into shadows using Stealth.") },
		{ TEXT("Sleight of Hand"), TEXT("exploration"), TEXT("Pick a lock, disarm a mechanism, or palm an item with Sleight of Hand.") },
		{ TEXT("Survival"), TEXT("exploration"), TEXT("Track trails, forage, or read natural hazards with Survival.") },
		{ TEXT("Athletics"), TEXT("physical"), TEXT("Leap, climb, shove, or force heavy obstacles with Athletics.") },
		{ TEXT("Acrobatics"), TEXT("physical"), TEXT("Tumble, balance, or vault nimbly past hazards with Acrobatics.") },
		{ TEXT("Arcana"), TEXT("knowledge"), TEXT("Sense magical auras, wards, or eldritch lore using Arcana.") },
		{ TEXT("History"), TEXT("knowledge"), TEXT("Recall ancient legends, lineages, or forgotten events with History.") },
		{ TEXT("Religion"), TEXT("knowledge"), TEXT("Identify divine symbols, rites, or undead nature with Religion.") },
		{ TEXT("Medicine"), TEXT("knowledge"), TEXT("Inspect wounds, ailments, or stabilize the injured with Medicine.") },
		{ TEXT("Nature"), TEXT("knowledge"), TEXT("Identify flora, beasts, poisons, or weather signs with Nature.") }
	};

	const UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	const FIWEntity* Hero = Bridge ? Bridge->FindEntityById(Bridge->SelectedHeroId) : nullptr;
	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);

	TSharedRef<SWrapBox> WrapBox = SNew(SWrapBox).UseAllottedSize(true);
	for (const FIWSkillDef& Sk : GSkillsCatalog)
	{
		const FString CatStr(Sk.Category);
		if (ActiveSkillCategory != TEXT("all") && !CatStr.Equals(ActiveSkillCategory, ESearchCase::IgnoreCase))
		{
			continue;
		}
		const FString SkillName(Sk.Name);
		const FString ActionTemplate(Sk.Template);
		const int32 Mod = GetSkillAttributeMod(Hero, SkillName);
		const FString Label = Mod >= 0
			? FString::Printf(TEXT("%s (+%d)"), *SkillName, Mod)
			: FString::Printf(TEXT("%s (%d)"), *SkillName, Mod);

		TSharedRef<SWidget> SkillBtn = SNew(SBox)
			.Padding(FMargin(0.0f, 2.0f, 6.0f, 2.0f))
			[
				SNew(SButton)
				.ButtonStyle(&PillNormalButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnRollSkillClicked, SkillName, ActionTemplate)
				[
					SNew(STextBlock)
					.Text(FText::FromString(Label))
					.Font(MakeHudFont(true, 9))
					.ColorAndOpacity(FSlateColor(IvoryText))
				]
			];
		WrapBox->AddSlot()[ SkillBtn ];
	}
	SkillsDrawerListBox->AddSlot().AutoHeight()[ WrapBox ];
}

void SIWGameHudWidget::RebuildWorldMapContents()
{
	if (!WorldMapListBox.IsValid()) return;
	WorldMapListBox->ClearChildren();

	struct FIWWaypointDef
	{
		const TCHAR* Theme;
		const TCHAR* Name;
		const TCHAR* Desc;
	};
	static const FIWWaypointDef GWaypoints[] = {
		{ TEXT("tavern"), TEXT("The Gilded Lantern Tavern"), TEXT("Warm hearthfire, rumor brokers, bounty boards, and weary sellswords.") },
		{ TEXT("forest"), TEXT("Whispering Woods"), TEXT("Ancient mossy oaks, fae-lit glades, and ambushes along forgotten hunting trails.") },
		{ TEXT("crypt"), TEXT("Sunken Crypt of Ash"), TEXT("Breached marble sarcophagi, cold brazier smoke, and restless bone guardians.") },
		{ TEXT("village"), TEXT("Oakhaven Frontier Square"), TEXT("Half-timbered market stalls, watchtowers, and townsfolk pleading for aid.") },
		{ TEXT("cavern"), TEXT("Echoing Underdark Cavern"), TEXT("Bioluminescent fungi, subterranean chasms, and deep crystal veins.") },
		{ TEXT("temple"), TEXT("Sanctum of the Starlit Oath"), TEXT("Collapsing temple colonnades, sacred altars, and long-sealed reliquaries.") },
		{ TEXT("ruins"), TEXT("Shattered Watchtower Ruins"), TEXT("Toppled masonry battlements overlooking a mist-choked border valley.") },
		{ TEXT("swamp"), TEXT("Drowned Fen of Mourn"), TEXT("Bog lanterns, twisted cypress roots, and hag-cursed sunken boardwalks.") },
		{ TEXT("volcano"), TEXT("Caldera of Cinder & Iron"), TEXT("Obsidian bridges, magma fissures, and ancient forge-anvils of fire giants.") },
		{ TEXT("glacier"), TEXT("Frostspire Pale Expanse"), TEXT("Rime-locked crevasses, howling gale ridges, and ice-entombed monoliths.") },
		{ TEXT("astral"), TEXT("Astral Sea Fracture"), TEXT("Drifting silver void islands suspended beneath fractured constellations.") },
		{ TEXT("sky"), TEXT("Nimbus Citadel Bastion"), TEXT("Cloud-wreathed marble bridges and wind-carved celestial spires.") },
		{ TEXT("abyssal"), TEXT("Pit of Chains — Abyssal Rift"), TEXT("Crimson sulfur fumes, jagged obsidian spikes, and demonic summoning circles.") }
	};

	const UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	const FString CurrentTheme = Bridge ? Bridge->CurrentScene.Theme.ToLower() : FString();
	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	for (const FIWWaypointDef& Wp : GWaypoints)
	{
		const FString Theme(Wp.Theme);
		const FString Name(Wp.Name);
		const FString Desc(Wp.Desc);
		const bool bHere = (!CurrentTheme.IsEmpty() && CurrentTheme == Theme);

		TSharedRef<SWidget> Card = SNew(SBorder)
			.BorderImage(bHere ? CardSelectedBrush.Get() : CardNormalBrush.Get())
			.Padding(FMargin(12.0f, 8.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("%s%s  [%s]"), *Name, bHere ? TEXT(" (Current Realm)") : TEXT(""), *Theme.ToUpper())))
						.Font(MakeHudFont(true, 10))
						.ColorAndOpacity(FSlateColor(bHere ? GoldText : IvoryText))
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 0.0f))
					[
						SNew(STextBlock)
						.Text(FText::FromString(Desc))
						.Font(MakeHudFont(false, 9))
						.ColorAndOpacity(FSlateColor(MutedText))
						.AutoWrapText(true)
					]
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(10.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton)
					.ButtonStyle(bHere ? &GhostButtonStyle : &PillSelectedButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnTravelWaypointClicked, Theme, Name, Desc)
					[
						SNew(STextBlock)
						.Text(FText::FromString(bHere ? TEXT("Revisit") : TEXT("Travel")))
						.Font(MakeHudFont(true, 9))
						.ColorAndOpacity(FSlateColor(bHere ? MutedText : GoldText))
					]
				]
			];
		WorldMapListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))[ Card ];
	}
}

void SIWGameHudWidget::RebuildCampContents()
{
	UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	if (!Bridge) return;

	const bool bAtCamp = Bridge->CurrentScene.bIsCamp;
	TArray<FIWEntity> ActiveMembers;
	for (const FIWEntity& Ent : Bridge->CurrentEntities)
	{
		if (Ent.Faction == TEXT("party") && !Ent.bInCampRoster)
		{
			ActiveMembers.Add(Ent);
		}
	}
	const TArray<FIWEntity>& CampMembers = Bridge->CampCompanions;
	const int32 TotalCompany = ActiveMembers.Num() + CampMembers.Num();

	if (CampStatusText.IsValid())
	{
		int32 TotalHp = 0, TotalMaxHp = 0;
		for (const FIWEntity& M : ActiveMembers)
		{
			TotalHp += FMath::Max(0, M.Hp);
			TotalMaxHp += FMath::Max(1, M.MaxHp);
		}
		CampStatusText->SetText(FText::FromString(FString::Printf(
			TEXT("Active Party: %d/4 (%d/%d HP)  ·  Camp Sanctuary: %d  ·  Company: %d/8  ·  Mode: %s"),
			ActiveMembers.Num(), TotalHp, TotalMaxHp, CampMembers.Num(), TotalCompany,
			bAtCamp ? TEXT("AT CAMP (Swapping Enabled)") : TEXT("ADVENTURING (Travel to Camp to Swap)"))));
	}

	if (!CampRosterListBox.IsValid()) return;
	CampRosterListBox->ClearChildren();

	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	CampRosterListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
		[
			SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("ACTIVE TRAVELING PARTY (%d/4)"), ActiveMembers.Num())))
			.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
		]
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
		[
			SNew(SButton)
			.ButtonStyle(&PillNormalButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnToggleGroupAllClicked)
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("Toggle Group All"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.55f, 0.85f, 0.98f, 1.0f)))
			]
		]
	];

	for (const FIWEntity& Member : ActiveMembers)
	{
		const bool bBenchSel = (SelectedBenchMemberId == Member.Id);
		const bool bKickConfirm = (ConfirmKickMemberId == Member.Id);
		const FString RoleStr = Member.SubclassName.IsEmpty() ? FormatDisplayLabel(Member.Archetype) : Member.SubclassName;
		const float AppPct = FMath::Clamp(static_cast<float>(Member.ApprovalScore + 100) / 200.0f, 0.0f, 1.0f);

		TSharedRef<SHorizontalBox> Row = SNew(SHorizontalBox);
		if (TSharedPtr<FSlateBrush> Portrait = GetOrCreateBrushForEntity(Member))
		{
			Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 10.0f, 0.0f))
			[
				SNew(SBox).WidthOverride(44.0f).HeightOverride(44.0f)
				[
					SNew(SImage).Image(Portrait.Get())
				]
			];
		}

		TSharedRef<SVerticalBox> InfoCol = SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock)
				.Text(FText::FromString(FString::Printf(TEXT("%s%s"), *Member.Name, Member.bIsLeader ? TEXT("  [LEADER]") : TEXT(""))))
				.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(Member.bIsLeader ? GoldText : IvoryText))
			]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(STextBlock)
				.Text(FText::FromString(FString::Printf(TEXT("Lv %d %s  ·  HP %d/%d  ·  AC %d  ·  Group: %s"),
					Member.Level, *RoleStr, Member.Hp, Member.MaxHp, Member.Defense, *Member.PartyGroup)))
				.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText))
			];

		if (!Member.bIsLeader)
		{
			InfoCol->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f, 0.0f, 0.0f))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(0.0f, 0.0f, 6.0f, 0.0f))
				[
					SNew(STextBlock)
					.Text(FText::FromString(FString::Printf(TEXT("Approval: %s (%s%d)"), *Member.ApprovalTier, Member.ApprovalScore >= 0 ? TEXT("+") : TEXT(""), Member.ApprovalScore)))
					.Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.50f, 0.88f, 0.72f, 1.0f)))
				]
				+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
				[
					SNew(SBox).HeightOverride(4.0f)
					[
						SNew(SProgressBar).Percent(AppPct).FillColorAndOpacity(FLinearColor(0.32f, 0.85f, 0.62f, 1.0f))
					]
				]
			];
		}

		Row->AddSlot().FillWidth(1.0f).VAlign(VAlign_Center)[ InfoCol ];

		TSharedRef<SHorizontalBox> BtnCol = SNew(SHorizontalBox);
		BtnCol->AddSlot().AutoWidth().Padding(FMargin(2.0f, 0.0f))
		[
			SNew(SButton).ButtonStyle(Member.PartyGroup == TEXT("group1") ? &PillSelectedButtonStyle : &GhostButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnSetMemberGroupClicked, Member.Id, FString(TEXT("group1")))
			[ SNew(STextBlock).Text(FText::FromString(TEXT("Grp1"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
		];
		BtnCol->AddSlot().AutoWidth().Padding(FMargin(2.0f, 0.0f))
		[
			SNew(SButton).ButtonStyle(Member.PartyGroup == TEXT("group2") ? &PillSelectedButtonStyle : &GhostButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnSetMemberGroupClicked, Member.Id, FString(TEXT("group2")))
			[ SNew(STextBlock).Text(FText::FromString(TEXT("Grp2"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
		];
		BtnCol->AddSlot().AutoWidth().Padding(FMargin(2.0f, 0.0f))
		[
			SNew(SButton).ButtonStyle(Member.PartyGroup == TEXT("solo") ? &PillSelectedButtonStyle : &GhostButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnSetMemberGroupClicked, Member.Id, FString(TEXT("solo")))
			[ SNew(STextBlock).Text(FText::FromString(TEXT("Solo"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
		];

		if (!Member.bIsLeader)
		{
			if (bAtCamp && ActiveMembers.Num() > 1)
			{
				BtnCol->AddSlot().AutoWidth().Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton).ButtonStyle(bBenchSel ? &CrimsonActionButtonStyle : &PillNormalButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnSelectBenchMember, Member.Id)
					[ SNew(STextBlock).Text(FText::FromString(bBenchSel ? TEXT("Cancel") : TEXT("Swap"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(GoldText)) ]
				];
				BtnCol->AddSlot().AutoWidth().Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton).ButtonStyle(&GhostButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnSendMemberToCamp, Member.Id)
					[ SNew(STextBlock).Text(FText::FromString(TEXT("To Camp"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)) ]
				];
			}
			if (bKickConfirm)
			{
				BtnCol->AddSlot().AutoWidth().Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton).ButtonStyle(&CrimsonActionButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnConfirmDismissCompanion, Member.Id)
					[ SNew(STextBlock).Text(FText::FromString(TEXT("Confirm!"))).Font(MakeHudFont(true, 8)).ColorAndOpacity(FSlateColor(IvoryText)) ]
				];
			}
			else
			{
				BtnCol->AddSlot().AutoWidth().Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
				[
					SNew(SButton).ButtonStyle(&GhostButtonStyle)
					.OnClicked(this, &SIWGameHudWidget::OnDismissCompanionClicked, Member.Id)
					[ SNew(STextBlock).Text(FText::FromString(TEXT("Kick"))).Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.96f, 0.44f, 0.44f, 1.0f))) ]
				];
			}
		}

		Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(8.0f, 0.0f, 0.0f, 0.0f))[ BtnCol ];
		CampRosterListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
		[
			SNew(SBorder).BorderImage(bBenchSel ? CardSelectedBrush.Get() : CardNormalBrush.Get()).Padding(FMargin(10.0f, 7.0f))[ Row ]
		];
	}

	CampRosterListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 10.0f, 0.0f, 4.0f))
	[
		SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("CAMP SANCTUARY COMPANIONS (%d Resting)"), CampMembers.Num())))
		.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.42f, 0.78f, 0.98f, 1.0f)))
	];

	if (CampMembers.Num() == 0)
	{
		CampRosterListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 4.0f))
		[
			SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(12.0f, 10.0f))
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("No companions are resting at camp. Recruit friendly allies across the realm to expand your company (up to 8 total).")))
				.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
			]
		];
	}
	else
	{
		for (const FIWEntity& Comp : CampMembers)
		{
			const bool bCanAdd = (ActiveMembers.Num() < 4);
			const FString RoleStr = Comp.SubclassName.IsEmpty() ? FormatDisplayLabel(Comp.Archetype) : Comp.SubclassName;
			const float AppPct = FMath::Clamp(static_cast<float>(Comp.ApprovalScore + 100) / 200.0f, 0.0f, 1.0f);

			TSharedRef<SHorizontalBox> CRow = SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock).Text(FText::FromString(Comp.Name)).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(IvoryText))
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock)
						.Text(FText::FromString(FString::Printf(TEXT("Lv %d %s  ·  HP %d/%d  ·  Approval: %s (%s%d)"),
							Comp.Level, *RoleStr, Comp.Hp, Comp.MaxHp, *Comp.ApprovalTier, Comp.ApprovalScore >= 0 ? TEXT("+") : TEXT(""), Comp.ApprovalScore)))
						.Font(MakeHudFont(false, 9)).ColorAndOpacity(FSlateColor(MutedText))
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 3.0f, 0.0f, 0.0f))
					[
						SNew(SBox).HeightOverride(3.0f)
						[
							SNew(SProgressBar).Percent(AppPct).FillColorAndOpacity(FLinearColor(0.38f, 0.78f, 0.98f, 1.0f))
						]
					]
				];

			if (bAtCamp)
			{
				if (!SelectedBenchMemberId.IsEmpty())
				{
					CRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(6.0f, 0.0f, 0.0f, 0.0f))
					[
						SNew(SButton).ButtonStyle(&EmeraldActionButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnSwapCampCompanion, SelectedBenchMemberId, Comp.Id)
						[ SNew(STextBlock).Text(FText::FromString(TEXT("✓ Swap In"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.76f, 0.96f, 0.82f, 1.0f))) ]
					];
				}
				else if (bCanAdd)
				{
					CRow->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(FMargin(6.0f, 0.0f, 0.0f, 0.0f))
					[
						SNew(SButton).ButtonStyle(&PrimaryGoldButtonStyle)
						.OnClicked(this, &SIWGameHudWidget::OnBringCampToParty, Comp.Id)
						[ SNew(STextBlock).Text(FText::FromString(TEXT("+ Add to Party"))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(FLinearColor(0.99f, 0.96f, 0.88f, 1.0f))) ]
					];
				}
			}

			CampRosterListBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
			[
				SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(10.0f, 7.0f))[ CRow ]
			];
		}
	}
}

FReply SIWGameHudWidget::OnSetLogFilter(FString FilterCat)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	ActiveLogFilter = FilterCat;
	RebuildLogScrollBox();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnLongRestClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->LongRestParty();
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnLevelUpHeroClicked(FString HeroId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->RequestLevelUpOptions(HeroId);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnOpenWorldMapClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	if (CurrentMode == EIWHudMode::Playing || CurrentMode == EIWHudMode::Landing)
	{
		PreviousModeBeforeCreator = CurrentMode;
	}
	SetHudMode(EIWHudMode::WorldMap);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnToggleTurnBasedClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->ToggleTurnBasedMode();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnOpenCampClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		if (Bridge->CurrentCombat.bActive)
		{
			Bridge->RequestFleeAssessment();
			return FReply::Handled();
		}
		else if (Bridge->CurrentScene.bIsCamp)
		{
			Bridge->LeaveCampSanctuary();
		}
		else
		{
			Bridge->GoToCampSanctuary(false);
		}
	}
	SetHudMode(EIWHudMode::Playing);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnBackToMainMenuClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	SetHudMode(EIWHudMode::Landing);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnFleeCombatClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->RequestFleeAssessment();
	}
	return FReply::Handled();
}

void SIWGameHudWidget::UpdateTacticalHover(const FIWTacticalHoverPreview& Preview)
{
	if (!TacticalHoverBox.IsValid()) return;
	if (!Preview.bValid || CurrentMode != EIWHudMode::Playing)
	{
		TacticalHoverBox->SetVisibility(EVisibility::Collapsed);
		return;
	}

	if (!Preview.TargetName.IsEmpty())
	{
		if (TacticalHoverTitleText.IsValid())
		{
			TacticalHoverTitleText->SetText(FText::FromString(FString::Printf(TEXT("%s -> %s"), *Preview.AbilityName, *Preview.TargetName)));
		}
		if (TacticalHoverSubText.IsValid())
		{
			const FString Sub = Preview.bBlocked
				? (Preview.BlockedReason.IsEmpty() ? TEXT("Blocked by Terrain") : Preview.BlockedReason)
				: (!Preview.bInRange ? FString::Printf(TEXT("Out of range (%dft)"), Preview.DistFt)
					: FString::Printf(TEXT("Est: %s  ·  %dft"), *Preview.EstimatedDamage, Preview.DistFt));
			TacticalHoverSubText->SetText(FText::FromString(Sub));
		}
		if (TacticalHoverPctText.IsValid())
		{
			const FString PctStr = Preview.bBlocked ? TEXT("BLK") : (!Preview.bInRange ? TEXT("FAR") : FString::Printf(TEXT("%d%%"), Preview.HitChancePct));
			const FLinearColor PctCol = (Preview.bBlocked || !Preview.bInRange)
				? FLinearColor(0.96f, 0.44f, 0.44f, 1.0f)
				: (Preview.HitChancePct >= 75 ? FLinearColor(0.30f, 0.90f, 0.56f, 1.0f)
					: (Preview.HitChancePct >= 50 ? FLinearColor(0.98f, 0.78f, 0.30f, 1.0f) : FLinearColor(0.96f, 0.46f, 0.48f, 1.0f)));
			TacticalHoverPctText->SetText(FText::FromString(PctStr));
			TacticalHoverPctText->SetColorAndOpacity(FSlateColor(PctCol));
		}
		if (TacticalHoverTagsText.IsValid())
		{
			TArray<FString> Combined = Preview.Tags;
			if (!Preview.SurfaceWarning.IsEmpty()) Combined.Add(Preview.SurfaceWarning);
			TacticalHoverTagsText->SetText(FText::FromString(FString::Join(Combined, TEXT(" · "))));
		}
	}
	else
	{
		if (TacticalHoverTitleText.IsValid())
		{
			TacticalHoverTitleText->SetText(FText::FromString(FString::Printf(TEXT("Move -> (%d, %d)"), Preview.CellX, Preview.CellZ)));
		}
		if (TacticalHoverSubText.IsValid())
		{
			TacticalHoverSubText->SetText(FText::FromString(Preview.SurfaceWarning.IsEmpty() ? TEXT("Walkable path") : Preview.SurfaceWarning));
		}
		if (TacticalHoverPctText.IsValid())
		{
			TacticalHoverPctText->SetText(FText::FromString(FString::Printf(TEXT("%dft"), Preview.DistFt)));
			TacticalHoverPctText->SetColorAndOpacity(FSlateColor(!Preview.SurfaceWarning.IsEmpty() ? FLinearColor(0.98f, 0.52f, 0.24f, 1.0f) : FLinearColor(0.92f, 0.76f, 0.34f, 1.0f)));
		}
		if (TacticalHoverTagsText.IsValid())
		{
			TacticalHoverTagsText->SetText(FText::GetEmpty());
		}
	}

	TacticalHoverBox->SetVisibility(EVisibility::SelfHitTestInvisible);
}

void SIWGameHudWidget::ShowQuickInteractPopover(const FIWQuickInteractContext& Ctx)
{
	if (!QuickInteractRoot.IsValid() || !QuickInteractActionsBox.IsValid()) return;
	ActiveQuickInteractCtx = Ctx;
	if (!Ctx.bValid)
	{
		QuickInteractRoot->SetVisibility(EVisibility::Collapsed);
		return;
	}

	if (QuickInteractTitleText.IsValid()) QuickInteractTitleText->SetText(FText::FromString(Ctx.Title));
	if (QuickInteractSubtitleText.IsValid()) QuickInteractSubtitleText->SetText(FText::FromString(Ctx.Subtitle));
	QuickInteractActionsBox->ClearChildren();

	auto AddBtn = [&](const FString& Label, const FString& ActId, const FButtonStyle* Style)
	{
		QuickInteractActionsBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 3.0f))
		[
			SNew(SButton)
			.ButtonStyle(Style)
			.OnClicked(this, &SIWGameHudWidget::OnQuickInteractActionClicked, ActId)
			[
				SNew(STextBlock).Text(FText::FromString(Label)).Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(FLinearColor(0.95f, 0.93f, 0.87f, 1.0f)))
			]
		];
	};

	if (Ctx.Kind == TEXT("enemy"))
	{
		AddBtn(TEXT("⚔ Attack Target"), TEXT("attack"), &CrimsonActionButtonStyle);
		AddBtn(TEXT("💬 Speak / Parley"), TEXT("talk"), &GhostButtonStyle);
	}
	else if (Ctx.Kind == TEXT("npc"))
	{
		AddBtn(TEXT("💬 Speak with NPC"), TEXT("talk"), &PrimaryGoldButtonStyle);
		AddBtn(TEXT("⚔ Attack Target"), TEXT("attack"), &CrimsonActionButtonStyle);
	}
	else
	{
		const FString T = Ctx.InteractableType.ToLower();
		const FString St = Ctx.InteractableState.ToLower();
		if (T == TEXT("chest") || T == TEXT("corpse"))
		{
			if (St == TEXT("locked")) AddBtn(TEXT("🗝 Lockpick (Agility DC 13)"), TEXT("lockpick"), &PrimaryGoldButtonStyle);
			else if (St != TEXT("open") && St != TEXT("used")) AddBtn(TEXT("💰 Take All Loot"), TEXT("loot"), &EmeraldActionButtonStyle);
		}
		else if (T == TEXT("bear_trap") || T == TEXT("tripwire") || T == TEXT("arcane_mine"))
		{
			AddBtn(TEXT("🖐 Disarm Trap"), TEXT("disarm"), &PrimaryGoldButtonStyle);
		}
		else if (T == TEXT("siege_ballista"))
		{
			AddBtn(TEXT("🏹 Fire Siege Ballista (3d8)"), TEXT("fire_ballista"), &CrimsonActionButtonStyle);
		}
		else
		{
			AddBtn(TEXT("👁 Interact / Trigger"), TEXT("inspect"), &ArcaneActionButtonStyle);
		}
		AddBtn(TEXT("✦ Examine with AI DM"), TEXT("ask_dm"), &GhostButtonStyle);
	}

	QuickInteractRoot->SetVisibility(EVisibility::Visible);
}

void SIWGameHudWidget::HideQuickInteractPopover()
{
	if (QuickInteractRoot.IsValid())
	{
		QuickInteractRoot->SetVisibility(EVisibility::Collapsed);
	}
}

void SIWGameHudWidget::ShowXpToast(int32 XpAmount, const TArray<FString>& LevelUpReadyIds)
{
	if (!XpToastRoot.IsValid()) return;
	PendingLevelUpHeroId = LevelUpReadyIds.Num() > 0 ? LevelUpReadyIds[0] : TEXT("");
	if (XpAmount <= 0 && PendingLevelUpHeroId.IsEmpty()) return;

	if (XpToastTitleText.IsValid())
	{
		const FString Msg = !PendingLevelUpHeroId.IsEmpty()
			? FString::Printf(TEXT("+%d XP  ·  ★ LEVEL UP READY!"), XpAmount)
			: FString::Printf(TEXT("+%d XP Gained"), XpAmount);
		XpToastTitleText->SetText(FText::FromString(Msg));
	}
	if (XpLevelUpActionBtn.IsValid())
	{
		XpLevelUpActionBtn->SetVisibility(!PendingLevelUpHeroId.IsEmpty() ? EVisibility::Visible : EVisibility::Collapsed);
	}
	XpToastRemainingSec = 5.5f;
	XpToastRoot->SetVisibility(EVisibility::Visible);
}

void SIWGameHudWidget::ShowFleeModal(const FIWFleeAssessment& Assessment)
{
	if (!FleeModalRoot.IsValid()) return;
	ActiveFleeAssessment = Assessment;

	if (FleeHeaderMetaText.IsValid())
	{
		const FString Adv = Assessment.bHasAdvantage ? TEXT(" (Advantage)") : TEXT("");
		FleeHeaderMetaText->SetText(FText::FromString(
			Assessment.LivingFoeCount > 0
				? FString::Printf(TEXT("Costs 1 Action · Agility Escape Check vs DC %d%s (%d hostile%s)"),
					Assessment.EscapeDc, *Adv, Assessment.LivingFoeCount, Assessment.LivingFoeCount == 1 ? TEXT("") : TEXT("s"))
				: TEXT("No living hostiles — break away cleanly to Camp Sanctuary.")));
	}
	if (FleeStatusText.IsValid())
	{
		FString StatusMsg;
		if (!Assessment.bCanFlee)
		{
			StatusMsg = Assessment.Reason.IsEmpty() ? TEXT("Cannot retreat right now (need turn + 1 Action).") : Assessment.Reason;
		}
		else if (Assessment.bIsDisengaged)
		{
			StatusMsg = TEXT("Disengaged — escaping cleanly without provoking Opportunity Attacks.");
		}
		else if (Assessment.AdjacentFoeCount > 0)
		{
			StatusMsg = FString::Printf(TEXT("WARNING: %d adjacent foe(s) will make Opportunity Attacks as you break away!"), Assessment.AdjacentFoeCount);
		}
		else
		{
			StatusMsg = TEXT("Clear escape lane — roll Agility check to retreat to Camp Sanctuary.");
		}
		FleeStatusText->SetText(FText::FromString(StatusMsg));
	}
	if (FleeBreakdownText.IsValid())
	{
		FleeBreakdownText->SetText(FText::FromString(Assessment.DcBreakdown));
	}
	if (FleeConfirmBtn.IsValid())
	{
		FleeConfirmBtn->SetEnabled(Assessment.bCanFlee);
	}
	FleeModalRoot->SetVisibility(EVisibility::Visible);
}

FReply SIWGameHudWidget::OnSpendInspirationRerollClicked()
{
	bDiceRollAnimating = false;
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->SpendInspirationReroll();
	}
	if (DiceBannerRoot.IsValid())
	{
		DiceBannerRoot->SetVisibility(EVisibility::Collapsed);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnDismissDiceBannerClicked()
{
	bDiceRollAnimating = false;
	DiceBannerRemainingSec = 0.0f;
	if (DiceBannerRoot.IsValid()) DiceBannerRoot->SetVisibility(EVisibility::Collapsed);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnQuickInteractActionClicked(FString ActionId)
{
	HideQuickInteractPopover();
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->ExecuteQuickInteract(ActiveQuickInteractCtx, ActionId);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCloseQuickInteractClicked()
{
	HideQuickInteractPopover();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnXpToastLevelUpClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->TriggerLevelUp(PendingLevelUpHeroId);
	}
	XpToastRemainingSec = 0.0f;
	if (XpToastRoot.IsValid()) XpToastRoot->SetVisibility(EVisibility::Collapsed);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnConfirmFleeClicked()
{
	if (FleeModalRoot.IsValid()) FleeModalRoot->SetVisibility(EVisibility::Collapsed);
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->ConfirmFleeCombat(TEXT("camp"));
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCancelFleeClicked()
{
	if (FleeModalRoot.IsValid()) FleeModalRoot->SetVisibility(EVisibility::Collapsed);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnToggleSkillsDrawerClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	bSkillsDrawerOpen = !bSkillsDrawerOpen;
	if (SkillsDrawerRoot.IsValid())
	{
		SkillsDrawerRoot->SetVisibility(bSkillsDrawerOpen ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (SkillsToggleBtn.IsValid())
	{
		SkillsToggleBtn->SetButtonStyle(bSkillsDrawerOpen ? &PillSelectedButtonStyle : &VioletActionButtonStyle);
	}
	if (bSkillsDrawerOpen)
	{
		RebuildSkillsDrawer();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSetSkillCategory(FString Category)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	ActiveSkillCategory = Category;
	RebuildSkillsDrawer();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnRollSkillClicked(FString SkillName, FString ActionTemplate)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_DiceRoll"), 0.55f);
		Bridge->RollSkillCheck(SkillName, ActionTemplate);
		bSkillsDrawerOpen = false;
		if (SkillsDrawerRoot.IsValid()) SkillsDrawerRoot->SetVisibility(EVisibility::Collapsed);
		if (SkillsToggleBtn.IsValid()) SkillsToggleBtn->SetButtonStyle(&VioletActionButtonStyle);
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnUseBagItemClicked(FString ItemName)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->UseInventoryItem(ItemName);
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnTravelWaypointClicked(FString Theme, FString Name, FString Description)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->TravelToWaypoint(Theme, Name, Description);
		SetHudMode(EIWHudMode::Playing);
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnArchitectRealmClicked()
{
	if (!WorldMapCustomRealmInput.IsValid()) return FReply::Handled();
	const FString Prompt = WorldMapCustomRealmInput->GetText().ToString().TrimStartAndEnd();
	if (Prompt.IsEmpty()) return FReply::Handled();

	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->ArchitectCustomRealm(Prompt);
		WorldMapCustomRealmInput->SetText(FText::GetEmpty());
		SetHudMode(EIWHudMode::Playing);
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCampRestClicked(bool bLongRest)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		if (bLongRest)
		{
			Bridge->LongRestParty();
		}
		else
		{
			Bridge->SendPlayerAction(TEXT("Take a short rest by the campfire and tend to our wounds."));
		}
		RebuildCampContents();
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCampBanterClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->SendPlayerAction(TEXT("Gather around the campfire and speak with my companions about our quest and what lies ahead."));
		SetHudMode(EIWHudMode::Playing);
		RefreshAll();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnReturnToAdventureClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	SetHudMode(EIWHudMode::Playing);
	return FReply::Handled();
}

void SIWGameHudWidget::ToggleDrawerTab(EIWDrawerTab Tab)
{
	if (CurrentMode != EIWHudMode::Playing) return;
	OnToggleDrawerTab(Tab);
}

void SIWGameHudWidget::ToggleWorldMap()
{
	if (CurrentMode == EIWHudMode::WorldMap)
	{
		SetHudMode(EIWHudMode::Playing);
	}
	else if (CurrentMode == EIWHudMode::Playing)
	{
		OnOpenWorldMapClicked();
	}
}

void SIWGameHudWidget::ToggleCamp()
{
	if (CurrentMode == EIWHudMode::CampSanctuary)
	{
		SetHudMode(EIWHudMode::Playing);
	}
	else if (CurrentMode == EIWHudMode::Playing)
	{
		OnOpenCampClicked();
	}
}

void SIWGameHudWidget::ToggleSkillsDrawer()
{
	if (CurrentMode != EIWHudMode::Playing) return;
	OnToggleSkillsDrawerClicked();
}

void SIWGameHudWidget::CloseActiveOverlayOrDrawer()
{
	HideQuickInteractPopover();
	if (LevelUpModalRoot.IsValid() && LevelUpModalRoot->GetVisibility() == EVisibility::Visible)
	{
		LevelUpModalRoot->SetVisibility(EVisibility::Collapsed);
		return;
	}
	if (FleeModalRoot.IsValid() && FleeModalRoot->GetVisibility() == EVisibility::Visible)
	{
		FleeModalRoot->SetVisibility(EVisibility::Collapsed);
		return;
	}
	if (bSkillsDrawerOpen)
	{
		bSkillsDrawerOpen = false;
		if (SkillsDrawerRoot.IsValid()) SkillsDrawerRoot->SetVisibility(EVisibility::Collapsed);
		if (SkillsToggleBtn.IsValid()) SkillsToggleBtn->SetButtonStyle(&VioletActionButtonStyle);
	}
	if (ActiveDrawerTab != EIWDrawerTab::None)
	{
		ActiveDrawerTab = EIWDrawerTab::None;
		RefreshDrawerContents();
	}
	if (CurrentMode == EIWHudMode::WorldMap || CurrentMode == EIWHudMode::CampSanctuary)
	{
		SetHudMode(EIWHudMode::Playing);
	}
	else if (CurrentMode == EIWHudMode::ForgeAdventure || CurrentMode == EIWHudMode::CharacterCreator || CurrentMode == EIWHudMode::HeroVault || CurrentMode == EIWHudMode::SavedGames || CurrentMode == EIWHudMode::RulesCodex || CurrentMode == EIWHudMode::ApiKeySetup)
	{
		OnCloseSubModalClicked();
	}
}

bool SIWGameHudWidget::IsTextInputFocused() const
{
	auto CheckFocus = [](const TSharedPtr<SWidget>& WidgetPtr) -> bool
	{
		return WidgetPtr.IsValid() && (WidgetPtr->HasKeyboardFocus() || WidgetPtr->HasFocusedDescendants());
	};
	return CheckFocus(ActionInputBox)
		|| CheckFocus(WorldMapCustomRealmInput)
		|| CheckFocus(ForgePremiseInput)
		|| CheckFocus(ForgeTitleInput)
		|| CheckFocus(HeroNameInput)
		|| CheckFocus(BioInput)
		|| CheckFocus(PremiseTextInput)
		|| CheckFocus(ModalApiKeyInput)
		|| CheckFocus(ApiKeyInput);
}

FLinearColor SIWGameHudWidget::ParseHexColorSafe(const FString& Hex, const FLinearColor& Fallback)
{
	FString Clean = Hex.TrimStartAndEnd();
	Clean.RemoveFromStart(TEXT("#"));
	if (Clean.Len() != 6 && Clean.Len() != 8)
	{
		return Fallback;
	}
	return FLinearColor::FromSRGBColor(FColor::FromHex(Clean));
}

// ── Equipment Paperdoll Handlers ─────────────────────────────────────────────
FReply SIWGameHudWidget::OnToggleEquipSlotPicker(FString SlotId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	ActiveEquipPickerSlot = (ActiveEquipPickerSlot == SlotId) ? FString() : SlotId;
	RefreshDrawerContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnEquipItemClicked(FString HeroId, FString ItemName, FString SlotId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->EquipInventoryItem(HeroId, ItemName, SlotId);
	}
	ActiveEquipPickerSlot.Empty();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnUnequipSlotClicked(FString HeroId, FString SlotId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->UnequipHeroSlot(HeroId, SlotId);
	}
	return FReply::Handled();
}

// ── 4-Tab Journal Handlers ───────────────────────────────────────────────────
void SIWGameHudWidget::SetJournalSubTab(EIWJournalSubTab SubTab)
{
	ActiveJournalTab = SubTab;
	RefreshDrawerContents();
}

FReply SIWGameHudWidget::OnSelectJournalTab(EIWJournalSubTab SubTab)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	SetJournalSubTab(SubTab);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnAskAboutQuestClicked(FString QuestTitle)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->SendPlayerAction(FString::Printf(TEXT("What clues or next steps do we know regarding '%s'?"), *QuestTitle));
	}
	return FReply::Handled();
}

// ── Interactive Level-Up Wizard Modal ────────────────────────────────────────
void SIWGameHudWidget::ShowLevelUpModal(const FIWLevelUpOptions& Options)
{
	if (!LevelUpModalRoot.IsValid() || !Options.bValid) return;
	ActiveLevelUpOptions = Options;
	LevelUpSelectedSubclassId = Options.CurrentSubclassId;
	if (Options.bNeedsSubclass && Options.Subclasses.Num() > 0 && LevelUpSelectedSubclassId.IsEmpty())
	{
		LevelUpSelectedSubclassId = Options.Subclasses[0].Id;
	}
	bLevelUpUseFeat = false;
	LevelUpSelectedFeatId = (Options.Feats.Num() > 0) ? Options.Feats[0].Id : FString();
	LevelUpPointsRemaining = 2;
	LevelUpAttrBoosts.Empty();
	LevelUpAttrBoosts.Add(TEXT("might"), 0);
	LevelUpAttrBoosts.Add(TEXT("agility"), 0);
	LevelUpAttrBoosts.Add(TEXT("resilience"), 0);
	LevelUpAttrBoosts.Add(TEXT("intellect"), 0);
	LevelUpAttrBoosts.Add(TEXT("awareness"), 0);
	LevelUpAttrBoosts.Add(TEXT("presence"), 0);

	RebuildLevelUpModal();
	LevelUpModalRoot->SetVisibility(EVisibility::Visible);
}

void SIWGameHudWidget::RebuildLevelUpModal()
{
	const UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	const FIWEntity* Hero = Bridge ? Bridge->FindAnyRosterEntityById(ActiveLevelUpOptions.HeroId) : nullptr;
	if (LevelUpHeaderText.IsValid())
	{
		LevelUpHeaderText->SetText(FText::FromString(FString::Printf(
			TEXT("★ LEVEL UP: %s (%s Lv %d -> Lv %d)"),
			*ActiveLevelUpOptions.HeroName.ToUpper(), *ActiveLevelUpOptions.Archetype,
			ActiveLevelUpOptions.CurrentLevel, ActiveLevelUpOptions.NextLevel)));
	}

	int32 PreviewHp = ActiveLevelUpOptions.BaseNextMaxHp;
	const int32 ResBoost = LevelUpAttrBoosts.FindRef(TEXT("resilience"));
	if (!bLevelUpUseFeat && ResBoost > 0 && Hero)
	{
		const int32 OldMod = FMath::FloorToInt(static_cast<float>(Hero->Resilience - 10) * 0.5f);
		const int32 NewMod = FMath::FloorToInt(static_cast<float>(Hero->Resilience + ResBoost - 10) * 0.5f);
		PreviewHp += FMath::Max(0, NewMod - OldMod) * ActiveLevelUpOptions.NextLevel;
	}
	if (bLevelUpUseFeat && LevelUpSelectedFeatId == TEXT("tough"))
	{
		PreviewHp += ActiveLevelUpOptions.NextLevel * 3;
	}
	const int32 HpGain = FMath::Max(1, PreviewHp - ActiveLevelUpOptions.CurrentMaxHp);

	int32 PreviewDef = Hero ? Hero->Defense : 12;
	if (ActiveLevelUpOptions.bNeedsSubclass && (LevelUpSelectedSubclassId == TEXT("juggernaut") || LevelUpSelectedSubclassId == TEXT("shadow_dancer")))
	{
		PreviewDef += 1;
	}
	if (bLevelUpUseFeat && LevelUpSelectedFeatId == TEXT("heavy_armor_master"))
	{
		PreviewDef += 1;
	}
	int32 PreviewSpd = Hero ? Hero->Speed : 6;
	if (ActiveLevelUpOptions.bNeedsSubclass && LevelUpSelectedSubclassId == TEXT("shadow_dancer"))
	{
		PreviewSpd += 1;
	}
	if (bLevelUpUseFeat && LevelUpSelectedFeatId == TEXT("mobile"))
	{
		PreviewSpd += 2;
	}

	if (LevelUpPreviewStatsText.IsValid())
	{
		LevelUpPreviewStatsText->SetText(FText::FromString(FString::Printf(
			TEXT("Max HP: %d -> %d (+%d)   ·   Defense (AC): %d   ·   Speed: %d cells (%dft)"),
			ActiveLevelUpOptions.CurrentMaxHp, ActiveLevelUpOptions.CurrentMaxHp + HpGain, HpGain, PreviewDef, PreviewSpd, PreviewSpd * 5)));
	}

	if (!LevelUpBodyBox.IsValid()) return;
	LevelUpBodyBox->ClearChildren();

	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	const FLinearColor GoldText(0.94f, 0.78f, 0.38f, 1.0f);

	if (ActiveLevelUpOptions.bNeedsSubclass && ActiveLevelUpOptions.Subclasses.Num() > 0)
	{
		LevelUpBodyBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 4.0f))
		[
			SNew(STextBlock).Text(FText::FromString(TEXT("CHOOSE YOUR SUBCLASS SPECIALIZATION")))
			.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(GoldText))
		];

		TSharedRef<SHorizontalBox> ScRow = SNew(SHorizontalBox);
		for (const FIWLevelUpSubclassOption& Sc : ActiveLevelUpOptions.Subclasses)
		{
			const bool bSel = (LevelUpSelectedSubclassId == Sc.Id);
			ScRow->AddSlot().FillWidth(1.0f).Padding(FMargin(3.0f, 0.0f))
			[
				SNew(SButton)
				.ButtonStyle(bSel ? &PillSelectedButtonStyle : &GhostButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnSelectLevelUpSubclass, Sc.Id)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s%s"), bSel ? TEXT("✓ ") : TEXT(""), *Sc.Name)))
						.Font(MakeHudFont(true, 10)).ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText))
					]
					+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
					[
						SNew(STextBlock).Text(FText::FromString(Sc.Tagline))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("Passive: %s (%s)"), *Sc.PassiveName, *Sc.PassiveDesc)))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(FLinearColor(0.55f, 0.90f, 0.72f, 1.0f))).AutoWrapText(true)
					]
				]
			];
		}
		LevelUpBodyBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 10.0f))[ ScRow ];
	}

	LevelUpBodyBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 0.0f, 0.0f, 6.0f))
	[
		SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(0.0f, 0.0f, 4.0f, 0.0f))
		[
			SNew(SButton)
			.ButtonStyle(!bLevelUpUseFeat ? &PillSelectedButtonStyle : &GhostButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnSelectLevelUpGrowthMode, false)
			[
				SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("Attribute Boost (+2 pts · %d left)"), LevelUpPointsRemaining)))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(!bLevelUpUseFeat ? GoldText : IvoryText))
			]
		]
		+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(FMargin(4.0f, 0.0f, 0.0f, 0.0f))
		[
			SNew(SButton)
			.ButtonStyle(bLevelUpUseFeat ? &PillSelectedButtonStyle : &GhostButtonStyle)
			.OnClicked(this, &SIWGameHudWidget::OnSelectLevelUpGrowthMode, true)
			[
				SNew(STextBlock).Text(FText::FromString(TEXT("Choose Epic Feat (Perk)")))
				.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(bLevelUpUseFeat ? GoldText : IvoryText))
			]
		]
	];

	if (!bLevelUpUseFeat)
	{
		struct FAttrRowDef { const TCHAR* Key; const TCHAR* Label; int32 Base; };
		const FAttrRowDef AttrDefs[6] = {
			{ TEXT("might"), TEXT("Might (Melee)"), Hero ? Hero->Might : 10 },
			{ TEXT("agility"), TEXT("Agility (Ranged/AC)"), Hero ? Hero->Agility : 10 },
			{ TEXT("resilience"), TEXT("Resilience (HP/Fort)"), Hero ? Hero->Resilience : 10 },
			{ TEXT("intellect"), TEXT("Intellect (Arcana)"), Hero ? Hero->Intellect : 10 },
			{ TEXT("awareness"), TEXT("Awareness (Divine)"), Hero ? Hero->Awareness : 10 },
			{ TEXT("presence"), TEXT("Presence (Cha)"), Hero ? Hero->Presence : 10 }
		};

		for (int32 r = 0; r < 3; ++r)
		{
			TSharedRef<SHorizontalBox> PairRow = SNew(SHorizontalBox);
			for (int32 c = 0; c < 2; ++c)
			{
				const FAttrRowDef& A = AttrDefs[r * 2 + c];
				const FString AttrKey(A.Key);
				const int32 Boost = LevelUpAttrBoosts.FindRef(AttrKey);
				const int32 FinalScore = A.Base + Boost;
				PairRow->AddSlot().FillWidth(1.0f).Padding(FMargin(3.0f, 2.0f))
				[
					SNew(SBorder).BorderImage(Boost > 0 ? CardSelectedBrush.Get() : CardNormalBrush.Get()).Padding(FMargin(8.0f, 5.0f))
					[
						SNew(SHorizontalBox)
						+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)
						[
							SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s: %d"), A.Label, FinalScore)))
							.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(Boost > 0 ? FLinearColor(0.35f, 0.90f, 0.58f, 1.0f) : IvoryText))
						]
						+ SHorizontalBox::Slot().AutoWidth().Padding(FMargin(2.0f, 0.0f))
						[
							SNew(SButton).ButtonStyle(&GhostButtonStyle).IsEnabled(Boost > 0)
							.OnClicked(this, &SIWGameHudWidget::OnAdjustLevelUpAttr, AttrKey, -1)
							[ SNew(STextBlock).Text(FText::FromString(TEXT(" - "))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(IvoryText)) ]
						]
						+ SHorizontalBox::Slot().AutoWidth()
						[
							SNew(SButton).ButtonStyle(&PillNormalButtonStyle).IsEnabled(LevelUpPointsRemaining > 0)
							.OnClicked(this, &SIWGameHudWidget::OnAdjustLevelUpAttr, AttrKey, 1)
							[ SNew(STextBlock).Text(FText::FromString(TEXT(" + "))).Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText)) ]
						]
					]
				];
			}
			LevelUpBodyBox->AddSlot().AutoHeight()[ PairRow ];
		}
	}
	else
	{
		for (const FIWLevelUpFeatOption& Ft : ActiveLevelUpOptions.Feats)
		{
			const bool bSel = (LevelUpSelectedFeatId == Ft.Id);
			LevelUpBodyBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 2.0f))
			[
				SNew(SButton)
				.ButtonStyle(bSel ? &PillSelectedButtonStyle : &GhostButtonStyle)
				.OnClicked(this, &SIWGameHudWidget::OnSelectLevelUpFeat, Ft.Id)
				[
					SNew(SVerticalBox)
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("%s%s  [%s]"), bSel ? TEXT("✓ ") : TEXT(""), *Ft.Name, *Ft.EffectSummary)))
						.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(bSel ? GoldText : IvoryText))
					]
					+ SVerticalBox::Slot().AutoHeight()
					[
						SNew(STextBlock).Text(FText::FromString(Ft.Description))
						.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
					]
				]
			];
		}
	}

	// Ability Unlock Preview
	FString UnlockTitle = ActiveLevelUpOptions.ClassUnlockTitle;
	FString UnlockDesc = ActiveLevelUpOptions.ClassUnlockDesc;
	for (const FIWLevelUpSubclassOption& Sc : ActiveLevelUpOptions.Subclasses)
	{
		if (Sc.Id == LevelUpSelectedSubclassId && !Sc.NextUnlockTitle.IsEmpty())
		{
			UnlockTitle = Sc.NextUnlockTitle;
			UnlockDesc = Sc.NextUnlockDesc;
			break;
		}
	}
	if (!UnlockTitle.IsEmpty())
	{
		LevelUpBodyBox->AddSlot().AutoHeight().Padding(FMargin(0.0f, 10.0f, 0.0f, 0.0f))
		[
			SNew(SBorder).BorderImage(CardSelectedBrush.Get()).Padding(FMargin(10.0f, 7.0f))
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[
					SNew(STextBlock).Text(FText::FromString(FString::Printf(TEXT("⚡ NEW POWER UNLOCKED: %s"), *UnlockTitle)))
					.Font(MakeHudFont(true, 9)).ColorAndOpacity(FSlateColor(GoldText))
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(FMargin(0.0f, 2.0f, 0.0f, 0.0f))
				[
					SNew(STextBlock).Text(FText::FromString(UnlockDesc))
					.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(IvoryText)).AutoWrapText(true)
				]
			]
		];
	}
}

FReply SIWGameHudWidget::OnSelectLevelUpSubclass(FString SubclassId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	LevelUpSelectedSubclassId = SubclassId;
	RebuildLevelUpModal();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectLevelUpGrowthMode(bool bUseFeat)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	bLevelUpUseFeat = bUseFeat;
	RebuildLevelUpModal();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnAdjustLevelUpAttr(FString AttrKey, int32 Delta)
{
	const int32 Cur = LevelUpAttrBoosts.FindRef(AttrKey);
	if (Delta > 0 && LevelUpPointsRemaining > 0)
	{
		LevelUpAttrBoosts.Add(AttrKey, Cur + 1);
		--LevelUpPointsRemaining;
		if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
		RebuildLevelUpModal();
	}
	else if (Delta < 0 && Cur > 0)
	{
		LevelUpAttrBoosts.Add(AttrKey, Cur - 1);
		++LevelUpPointsRemaining;
		if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
		RebuildLevelUpModal();
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectLevelUpFeat(FString FeatId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	LevelUpSelectedFeatId = FeatId;
	RebuildLevelUpModal();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnConfirmLevelUpClicked()
{
	FString UnlockAbility = ActiveLevelUpOptions.ClassUnlockAbilityId;
	for (const FIWLevelUpSubclassOption& Sc : ActiveLevelUpOptions.Subclasses)
	{
		if (Sc.Id == LevelUpSelectedSubclassId && !Sc.NextUnlockAbilityId.IsEmpty())
		{
			UnlockAbility = Sc.NextUnlockAbilityId;
			break;
		}
	}
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_LevelUp"), 0.70f);
		Bridge->ConfirmHeroLevelUp(
			ActiveLevelUpOptions.HeroId,
			LevelUpSelectedSubclassId,
			bLevelUpUseFeat ? TMap<FString, int32>() : LevelUpAttrBoosts,
			bLevelUpUseFeat ? LevelUpSelectedFeatId : FString(),
			UnlockAbility);
	}
	if (LevelUpModalRoot.IsValid()) LevelUpModalRoot->SetVisibility(EVisibility::Collapsed);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCancelLevelUpClicked()
{
	if (LevelUpModalRoot.IsValid()) LevelUpModalRoot->SetVisibility(EVisibility::Collapsed);
	return FReply::Handled();
}

// ── Camp Companion Roster & Approvals Handlers ───────────────────────────────
FReply SIWGameHudWidget::OnOpenRosterModalClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
	SelectedBenchMemberId.Empty();
	ConfirmKickMemberId.Empty();
	PreviousModeBeforeCreator = CurrentMode;
	SetHudMode(EIWHudMode::CampSanctuary);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSelectBenchMember(FString MemberId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	SelectedBenchMemberId = (SelectedBenchMemberId == MemberId) ? FString() : MemberId;
	RebuildCampContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSwapCampCompanion(FString BenchId, FString CampId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.50f);
		Bridge->SwapCampCompanion(BenchId, CampId);
	}
	SelectedBenchMemberId.Empty();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSendMemberToCamp(FString MemberId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->SendHeroToCamp(MemberId);
	}
	SelectedBenchMemberId.Empty();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnBringCampToParty(FString CampId)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->BringCampCompanionToParty(CampId);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnDismissCompanionClicked(FString MemberId)
{
	ConfirmKickMemberId = MemberId;
	RebuildCampContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnConfirmDismissCompanion(FString MemberId)
{
	ConfirmKickMemberId.Empty();
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.45f);
		Bridge->DismissCompanion(MemberId);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnCancelDismissCompanion()
{
	ConfirmKickMemberId.Empty();
	RebuildCampContents();
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSetMemberGroupClicked(FString MemberId, FString Group)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
		Bridge->SetPartyMemberGroup(MemberId, Group);
	}
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnToggleGroupAllClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
	{
		Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
		Bridge->SetPartyMemberGroup(TEXT(""), TEXT("toggle_all"));
	}
	return FReply::Handled();
}

// ── Separate Combat Log Panel ────────────────────────────────────────────────
void SIWGameHudWidget::AppendCombatLogEntry(const FIWCombatLogEntry& Entry)
{
	if (!bCombatLogOpen)
	{
		if (const UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get())
		{
			if (Bridge->CurrentCombat.bActive) bCombatLogOpen = true;
		}
	}
	RebuildCombatLogPanel();
}

void SIWGameHudWidget::ToggleCombatLog(bool bForceOpen)
{
	bCombatLogOpen = bForceOpen ? true : !bCombatLogOpen;
	RebuildCombatLogPanel();
}

FReply SIWGameHudWidget::OnToggleCombatLogClicked()
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	ToggleCombatLog(false);
	return FReply::Handled();
}

FReply SIWGameHudWidget::OnSetCombatLogFilter(FString FilterCat)
{
	if (UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get()) Bridge->PlaySfx(TEXT("SFX_UiClick"), 0.40f);
	ActiveCombatLogFilter = FilterCat;
	RebuildCombatLogPanel();
	return FReply::Handled();
}

void SIWGameHudWidget::RebuildCombatLogPanel()
{
	const UIWGameBridgeSubsystem* Bridge = BridgeWeak.Get();
	const int32 TotalCount = Bridge ? Bridge->CombatLogHistory.Num() : 0;

	if (CombatLogCollapsedText.IsValid())
	{
		CombatLogCollapsedText->SetText(FText::FromString(FString::Printf(TEXT("⚔ Combat Log [%d]"), TotalCount)));
	}
	if (CombatLogCollapsedBtn.IsValid())
	{
		CombatLogCollapsedBtn->SetVisibility(bCombatLogOpen ? EVisibility::Collapsed : EVisibility::Visible);
	}
	if (CombatLogExpandedRoot.IsValid())
	{
		CombatLogExpandedRoot->SetVisibility(bCombatLogOpen ? EVisibility::Visible : EVisibility::Collapsed);
	}
	if (CombatLogRoundText.IsValid() && Bridge)
	{
		CombatLogRoundText->SetText(FText::FromString(Bridge->CurrentCombat.bActive
			? FString::Printf(TEXT("Rd %d"), FMath::Max(1, Bridge->CurrentCombat.Round))
			: TEXT("")));
	}
	if (CombatLogFilterAllBtn.IsValid()) CombatLogFilterAllBtn->SetButtonStyle(ActiveCombatLogFilter == TEXT("all") ? &PillSelectedButtonStyle : &GhostButtonStyle);
	if (CombatLogFilterDamageBtn.IsValid()) CombatLogFilterDamageBtn->SetButtonStyle(ActiveCombatLogFilter == TEXT("damage") ? &PillSelectedButtonStyle : &GhostButtonStyle);
	if (CombatLogFilterStatusBtn.IsValid()) CombatLogFilterStatusBtn->SetButtonStyle(ActiveCombatLogFilter == TEXT("status") ? &PillSelectedButtonStyle : &GhostButtonStyle);

	if (!bCombatLogOpen || !CombatLogScrollBox.IsValid() || !Bridge) return;
	CombatLogScrollBox->ClearChildren();

	const FLinearColor IvoryText(0.94f, 0.91f, 0.85f, 1.0f);
	const FLinearColor MutedText(0.72f, 0.75f, 0.82f, 1.0f);
	int32 Shown = 0;
	for (const FIWCombatLogEntry& Entry : Bridge->CombatLogHistory)
	{
		if (ActiveCombatLogFilter != TEXT("all") && Entry.Category != ActiveCombatLogFilter)
		{
			continue;
		}
		++Shown;
		const FLinearColor Accent = ParseHexColorSafe(Entry.AccentHex, FLinearColor(0.22f, 0.74f, 0.97f, 1.0f));
		const FString LineText = Entry.RollSummary.IsEmpty()
			? FString::Printf(TEXT("[%s] %s"), *Entry.Badge, *Entry.Text)
			: FString::Printf(TEXT("[%s] %s  (%s)"), *Entry.Badge, *Entry.Text, *Entry.RollSummary);

		CombatLogScrollBox->AddSlot().Padding(FMargin(0.0f, 1.5f))
		[
			SNew(SBorder).BorderImage(CardNormalBrush.Get()).Padding(FMargin(6.0f, 3.0f))
			[
				SNew(STextBlock)
				.Text(FText::FromString(LineText))
				.Font(MakeHudFont(false, 8))
				.ColorAndOpacity(FSlateColor(Accent))
				.AutoWrapText(true)
			]
		];
	}
	if (Shown == 0)
	{
		CombatLogScrollBox->AddSlot().Padding(FMargin(4.0f, 8.0f))
		[
			SNew(STextBlock)
			.Text(FText::FromString(TEXT("No combat rolls yet. Attacks, saves, heals, and status effects appear here.")))
			.Font(MakeHudFont(false, 8)).ColorAndOpacity(FSlateColor(MutedText)).AutoWrapText(true)
		];
	}
	CombatLogScrollBox->ScrollToEnd();
}
