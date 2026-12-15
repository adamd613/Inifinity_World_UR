#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"
#include "IWTypes.h"
#include "IWPlayerController.generated.h"

class SIWGameHudWidget;
class SWidget;
class AIWSceneBuilderActor;

DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams(FIWOnGridCellClicked, int32, CellX, int32, CellZ);

/**
 * Tactical mouse/keyboard controller enabling BG3-style ground hover, click-to-move,
 * click-to-attack, click-to-talk, and mounting the cross-platform Slate HUD.
 */
UCLASS()
class INFINITYWORLDUE_API AIWPlayerController : public APlayerController
{
	GENERATED_BODY()

public:
	AIWPlayerController();

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Grid")
	float CellSizeCm = 150.0f;

	UPROPERTY(BlueprintAssignable, Category = "InfinityWorld|Input")
	FIWOnGridCellClicked OnGridCellClicked;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Input")
	bool RaycastCursorToGridCell(int32& OutCellX, int32& OutCellZ, FVector& OutHitLocation) const;

	virtual void PlayerTick(float DeltaTime) override;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
	virtual void SetupInputComponent() override;
	void HandleSelectOrMove();

private:
	TSharedPtr<SIWGameHudWidget> HudWidget;
	TSharedPtr<SWidget> HudContainerWidget;
	TWeakObjectPtr<AIWSceneBuilderActor> CachedSceneBuilder;
	int32 LastHoveredX = -1;
	int32 LastHoveredZ = -1;

	void HandleHotkeySheet();
	void HandleHotkeyBag();
	void HandleHotkeyQuests();
	void HandleHotkeyWorldMap();
	void HandleHotkeySkills();
	void HandleHotkeyEscape();
	void HandleRightClick();

	AIWSceneBuilderActor* GetSceneBuilder() const;

	UFUNCTION()
	void HandleSceneLoaded(const FIWSceneBlueprint& Blueprint);

	UFUNCTION()
	void HandleEntitiesUpdated(const TArray<FIWEntity>& Entities);

	UFUNCTION()
	void HandleDMNarration(const FString& Narration);

	UFUNCTION()
	void HandleChoicesUpdated(const TArray<FString>& Choices);

	UFUNCTION()
	void HandleStatusMessage(const FString& Status);

	UFUNCTION()
	void HandleSelectedHeroChanged(const FString& HeroId);

	UFUNCTION()
	void HandleHealthChecked(bool bOk, const FString& RawResponse);

	UFUNCTION()
	void HandleDiceRollReceived(const FIWRollRecord& Roll);

	UFUNCTION()
	void HandlePremiseGenerated(const FString& Title, const FString& Text, const FString& Theme);

	UFUNCTION()
	void HandleTacticalQueryUpdated(const TArray<FIWGridPoint>& ReachableCells, const TArray<FIWGridPoint>& PathCells, const TArray<FIWGridPoint>& RangeCells, const TArray<FIWGridPoint>& AoECells, const FIWTacticalHoverPreview& HoverPreview);

	UFUNCTION()
	void HandleXpAwarded(int32 XpAmount, const TArray<FString>& LevelUpReadyIds);

	UFUNCTION()
	void HandleFleeAssessmentReceived(const FIWFleeAssessment& Assessment);

	UFUNCTION()
	void HandleLevelUpOptionsReceived(const FIWLevelUpOptions& Options);

	UFUNCTION()
	void HandleCombatLogReceived(const FIWCombatLogEntry& Entry);
};
