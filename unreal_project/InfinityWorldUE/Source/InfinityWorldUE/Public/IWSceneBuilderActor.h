#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "Engine/DataTable.h"
#include "IWTypes.h"
#include "IWSceneBuilderActor.generated.h"

class USceneComponent;
class UStaticMesh;
class UMaterialInterface;
class UInstancedStaticMeshComponent;
class UStaticMeshComponent;
class UTextRenderComponent;
class UPointLightComponent;
class UAnimSequence;
class USkeleton;
class UIWCharacterAnimInstance;
class UMaterialInstanceDynamic;

USTRUCT()
struct FIWEntityAnimState
{
	GENERATED_BODY()

	TWeakObjectPtr<USceneComponent> VisualComp;
	TWeakObjectPtr<UIWCharacterAnimInstance> AnimInstance;
	TWeakObjectPtr<UTextRenderComponent> LabelComp;
	float MeshForwardYawOffset = 0.0f;
	float HeightScale = 1.0f;
	bool bHasSkeletalAnim = false;
	bool bIsLegacyHumanoid = false;
	FVector BaseLocation = FVector::ZeroVector;
	FVector BaseScale = FVector::OneVector;
	FRotator BaseRotation = FRotator::ZeroRotator;
	float PhaseOffset = 0.0f;
	bool bFloating = false;
	bool bWasMoving = false;
	FString ActionType;
	float ActionTimeRemaining = 0.0f;
	float ActionDuration = 0.48f;
};

USTRUCT()
struct FIWEntityLocomotion
{
	GENERATED_BODY()

	TArray<FVector> PathPoints;
	TArray<float> CumulativeDist;
	float TotalDistance = 0.0f;
	float TraveledDistance = 0.0f;
	float CurrentSpeed = 0.0f;
	float TargetCruiseSpeed = 240.0f;
	float Acceleration = 820.0f;
	float Deceleration = 940.0f;
	float CurrentYawDeg = 0.0f;
	float SmoothedYawRate = 0.0f;
	FIntPoint FinalDestCell = FIntPoint(-1, -1);
};

USTRUCT()
struct FIWFlickerLight
{
	GENERATED_BODY()

	TWeakObjectPtr<UPointLightComponent> LightComp;
	float BaseIntensity = 1600.0f;
	float Phase = 0.0f;
};

USTRUCT()
struct FIWFloatingText
{
	GENERATED_BODY()

	TWeakObjectPtr<UTextRenderComponent> TextComp;
	float Elapsed = 0.0f;
	float Lifetime = 1.35f;
	FVector StartLoc = FVector::ZeroVector;
};

USTRUCT()
struct FIWActionVfxItem
{
	GENERATED_BODY()

	TWeakObjectPtr<UStaticMeshComponent> MeshComp;
	TWeakObjectPtr<UPointLightComponent> LightComp;
	FVector StartLoc = FVector::ZeroVector;
	FVector EndLoc = FVector::ZeroVector;
	float Elapsed = 0.0f;
	float Duration = 0.42f;
	bool bIsImpactBurst = false;
	FLinearColor Color = FLinearColor(0.62f, 0.36f, 1.0f, 1.0f);
};

/**
 * Reconstructs any Infinity World SceneBlueprint + Entities inside Unreal Engine 5.
 * Uses instanced floor/wall meshes (zero Lumen surface-cache bloat), Movable Lumen lights,
 * smooth 3D hero movement, overhead HP labels, and a glowing tactical hover cursor.
 */
UCLASS()
class INFINITYWORLDUE_API AIWSceneBuilderActor : public AActor
{
	GENERATED_BODY()

public:
	AIWSceneBuilderActor();

	virtual void Tick(float DeltaTime) override;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Scene")
	USceneComponent* SceneRoot;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Scene")
	UInstancedStaticMeshComponent* FloorISM;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Scene")
	UInstancedStaticMeshComponent* WallISM;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Tactical")
	UInstancedStaticMeshComponent* ReachableTilesISM;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Tactical")
	UInstancedStaticMeshComponent* PathDotsISM;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Tactical")
	UInstancedStaticMeshComponent* RangeOverlayISM;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Tactical")
	UInstancedStaticMeshComponent* AoEPreviewISM;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Cursor")
	UStaticMeshComponent* HoverTileComp;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Cursor")
	UStaticMeshComponent* SelectionRingComp;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|DataTables")
	UDataTable* ThemeDataTable;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|DataTables")
	UDataTable* ObstacleDataTable;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|DataTables")
	UDataTable* CharacterDataTable;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|DataTables")
	UDataTable* CreatureDataTable;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|DataTables")
	UDataTable* SurfaceVFXDataTable;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UStaticMesh* FallbackCubeMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UStaticMesh* FallbackCylinderMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UStaticMesh* FallbackSphereMesh;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UMaterialInterface* DynamicVfxMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UMaterialInterface* DefaultDarkFloorMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UMaterialInterface* DefaultCryptWallMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UMaterialInterface* DefaultHoverGlowMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UMaterialInterface* TavernFloorMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UMaterialInterface* ForestFloorMaterial;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Fallback")
	UMaterialInterface* AbyssFloorMaterial;

	/** 1 grid cell = 150 cm (1.5m) matching shared/types.ts. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scale")
	float CellSizeCm = 150.0f;

	/** Vertical height per elevation tier in cm. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Scale")
	float ElevationStepCm = 90.0f;

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Grid")
	FVector CellToWorld(float X, float Z, float ElevationTier = 0.0f) const;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Scene")
	void ClearScene();

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Scene")
	void BuildFromBlueprint(const FIWSceneBlueprint& Blueprint, const TArray<FIWEntity>& Entities);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Cursor")
	void UpdateHoverTile(int32 CellX, int32 CellZ, bool bVisible);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Cursor")
	void UpdateSelectionRing(const FString& EntityId);

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Gameplay")
	void MoveEntityToCell(const FString& EntityId, int32 CellX, int32 CellZ);

	bool FindEntityAtCell(int32 CellX, int32 CellZ, FIWEntity& OutEntity) const;
	bool FindInteractableAtCell(int32 CellX, int32 CellZ, FIWInteractable& OutInteractable) const;
	bool FindExitAtCell(int32 CellX, int32 CellZ, FIWExit& OutExit) const;

	void RunAnimationUprightAudit(int32& OutTotalChecked, int32& OutUprightCount, float& OutMaxAttachmentDimCm) const;
	void CountRenderedEntitiesByFaction(int32& OutParty, int32& OutEnemy, int32& OutNpc) const;

	bool GetEntityWorldLocation(const FString& EntityId, FVector& OutLocation) const;
	bool GetEntityLocomotionSample(const FString& EntityId, float& OutSpeed, float& OutForwardYawErrDeg, bool& bOutIsMoving) const;
	void TriggerTestPathWalk(const FString& EntityId, const TArray<FIWGridPoint>& PathCells);

protected:
	virtual void BeginPlay() override;

private:
	UPROPERTY(Transient)
	TArray<UActorComponent*> SpawnedComponents;

	UPROPERTY(Transient)
	TArray<AActor*> SpawnedActors;

	TMap<FString, USceneComponent*> EntityRoots;
	TMap<FString, TArray<UActorComponent*>> EntityOwnedComponents;
	TArray<UActorComponent*> DynamicSurfaceComponents;
	TArray<UActorComponent*> DynamicInteractableComponents;
	TArray<UActorComponent*> DynamicExitComponents;
	TMap<FString, FIWEntityLocomotion> ActiveLocomotions;
	TMap<FString, FIWEntityAnimState> EntityAnimStates;
	TMap<USkeleton*, TMap<FName, UAnimSequence*>> SkeletonClipCache;
	TArray<FIWFlickerLight> FlickerLights;
	TArray<FIWFloatingText> FloatingTexts;
	TArray<FIWActionVfxItem> ActiveVfxItems;
	TArray<UTextRenderComponent*> OverheadLabels;
	FIWSceneBlueprint CachedBlueprint;
	TArray<FIWEntity> CachedEntities;
	FString ActiveSelectedHeroId;
	float AnimClock = 0.0f;
	float LastFootstepSfxClock = -10.0f;

	UFUNCTION()
	void HandleSceneBlueprintLoaded(const FIWSceneBlueprint& Blueprint);

	UFUNCTION()
	void HandleEntitiesUpdated(const TArray<FIWEntity>& Entities);

	UFUNCTION()
	void HandleEntityMoved(const FString& EntityId, int32 CellX, int32 CellZ);

	UFUNCTION()
	void HandleSelectedHeroChanged(const FString& HeroId);

	UFUNCTION()
	void HandleEntityActionTriggered(const FString& EntityId, const FString& ActionType, int32 TargetX, int32 TargetZ);

	UFUNCTION()
	void HandleFloatingTextRequested(int32 CellX, int32 CellZ, const FString& Text, const FString& ColorHex);

	UFUNCTION()
	void HandleTacticalQueryUpdated(const TArray<FIWGridPoint>& ReachableCells, const TArray<FIWGridPoint>& PathCells, const TArray<FIWGridPoint>& RangeCells, const TArray<FIWGridPoint>& AoECells, const FIWTacticalHoverPreview& HoverPreview);

	UFUNCTION()
	void HandleEntityPathMoved(const FString& EntityId, const TArray<FIWGridPoint>& PathCells);

	void StartSmoothPathLocomotion(const FString& EntityId, const TArray<FVector>& RawPoints, const FIntPoint& FinalCell);
	static FVector SamplePathAtDistance(const FIWEntityLocomotion& Loco, float Dist, FVector& OutTangent);
	void EnsureOverlayMaterials();

	void HideStaticShowcaseActors();
	void RecenterCameraOnScene(const FIWSceneBlueprint& Blueprint);
	int32 GetElevationAt(const FIWSceneBlueprint& Blueprint, int32 X, int32 Z) const;
	FLinearColor ParseHexColor(const FString& Hex, const FLinearColor& Fallback = FLinearColor::White) const;
	UMaterialInterface* ResolveBiomeFloorMaterial(const FString& Theme) const;
	void ApplyPropFallbackMaterials(UStaticMeshComponent* Comp, const FString& PropKey) const;
	static FName ResolveCompanionRowForArchetype(const FString& Archetype);
	static FString ResolveLegacyCreatureMeshName(const FString& TemplateName);
	static FName ResolveHumanoidMeshIdForEnemy(const FString& TemplateName);
	static FName ResolveHumanoidMeshIdForNpc(const FIWEntity& Ent);
	void SpawnFloorGrid(const FIWSceneBlueprint& Blueprint, const FIWThemeAssetRow* ThemeRow);
	void SpawnObstacles(const FIWSceneBlueprint& Blueprint);
	void SpawnInteractables(const FIWSceneBlueprint& Blueprint);
	void SpawnSurfaces(const FIWSceneBlueprint& Blueprint);
	void SpawnExits(const FIWSceneBlueprint& Blueprint);
	void SpawnLights(const FIWSceneBlueprint& Blueprint);
	void ApplySceneAtmosphere(const FIWSceneBlueprint& Blueprint);
	void SpawnEntities(const FIWSceneBlueprint& Blueprint, const TArray<FIWEntity>& Entities);
	void SpawnSingleEntity(const FIWSceneBlueprint& Blueprint, const FIWEntity& Ent);
	void DestroySingleEntity(const FString& EntityId);
	void SyncEntitiesInPlace(const TArray<FIWEntity>& Entities);
	void SyncDynamicSceneElements(const FIWSceneBlueprint& LatestBlueprint);
	void DestroyComponentBucket(TArray<UActorComponent*>& Bucket);
	static bool IsPlaceholderExitTarget(const FString& Dest);
	const TMap<FName, UAnimSequence*>& FindAnimationsForSkeleton(USkeleton* Skel);
	void AttachEquipmentAndRaceVisuals(USkeletalMeshComponent* SkelComp, const FIWEntity& Ent, bool bIsLegacyHumanoid);
	void SpawnFloatingCombatText(const FVector& WorldPos, const FString& Text, const FColor& Color);
	void SpawnActionVfx(const FString& EntityId, const FString& ActionType, int32 TargetX, int32 TargetZ);
	void SpawnImpactBurstAt(const FVector& EndLoc, const FLinearColor& Color, float Duration = 0.34f);
	static FLinearColor ResolveSurfaceColor(const FString& SurfaceType, bool& bOutEmitLight);
};
