#include "IWSceneBuilderActor.h"
#include "InfinityWorldUE.h"
#include "IWGameBridgeSubsystem.h"
#include "IWCharacterAnimInstance.h"
#include "IWTacticalCameraPawn.h"
#include "Components/StaticMeshComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/TextRenderComponent.h"
#include "NiagaraComponent.h"
#include "NiagaraFunctionLibrary.h"
#include "Engine/StaticMesh.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "Engine/DirectionalLight.h"
#include "Engine/ExponentialHeightFog.h"
#include "Engine/SkyLight.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/SkyLightComponent.h"
#include "EngineUtils.h"
#include "Kismet/GameplayStatics.h"
#include "Camera/PlayerCameraManager.h"
#include "Animation/AnimSequence.h"
#include "Animation/Skeleton.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Materials/MaterialInterface.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "UObject/ConstructorHelpers.h"

AIWSceneBuilderActor::AIWSceneBuilderActor()
{
	PrimaryActorTick.bCanEverTick = true;

	SceneRoot = CreateDefaultSubobject<USceneComponent>(TEXT("SceneRoot"));
	RootComponent = SceneRoot;

	static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeFinder(TEXT("/Engine/BasicShapes/Cube.Cube"));
	if (CubeFinder.Succeeded())
	{
		FallbackCubeMesh = CubeFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UStaticMesh> CylFinder(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	if (CylFinder.Succeeded())
	{
		FallbackCylinderMesh = CylFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UStaticMesh> SphereFinder(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	if (SphereFinder.Succeeded())
	{
		FallbackSphereMesh = SphereFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> DynVfxFinder(TEXT("/Game/InfinityWorld/Materials/M_IWDynamicVfx.M_IWDynamicVfx"));
	if (DynVfxFinder.Succeeded())
	{
		DynamicVfxMaterial = DynVfxFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> DarkMatFinder(TEXT("/Game/InfinityWorld/Materials/M_DarkArenaStone.M_DarkArenaStone"));
	if (DarkMatFinder.Succeeded())
	{
		DefaultDarkFloorMaterial = DarkMatFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> WallMatFinder(TEXT("/Game/InfinityWorld/Materials/M_CryptWallStone.M_CryptWallStone"));
	if (WallMatFinder.Succeeded())
	{
		DefaultCryptWallMaterial = WallMatFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> GlowMatFinder(TEXT("/Game/InfinityWorld/Materials/M_HoverTileGlow.M_HoverTileGlow"));
	if (GlowMatFinder.Succeeded())
	{
		DefaultHoverGlowMaterial = GlowMatFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> TavernMatFinder(TEXT("/Game/InfinityWorld/Materials/M_TavernWoodFloor.M_TavernWoodFloor"));
	if (TavernMatFinder.Succeeded())
	{
		TavernFloorMaterial = TavernMatFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> ForestMatFinder(TEXT("/Game/InfinityWorld/Materials/M_ForestGround.M_ForestGround"));
	if (ForestMatFinder.Succeeded())
	{
		ForestFloorMaterial = ForestMatFinder.Object;
	}

	static ConstructorHelpers::FObjectFinder<UMaterialInterface> AbyssMatFinder(TEXT("/Game/InfinityWorld/Materials/M_AbyssObsidianFloor.M_AbyssObsidianFloor"));
	if (AbyssMatFinder.Succeeded())
	{
		AbyssFloorMaterial = AbyssMatFinder.Object;
	}

	FloorISM = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("FloorISM"));
	FloorISM->SetupAttachment(SceneRoot);
	FloorISM->bAffectDistanceFieldLighting = false;
	FloorISM->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
	FloorISM->SetCollisionResponseToAllChannels(ECR_Block);

	WallISM = CreateDefaultSubobject<UInstancedStaticMeshComponent>(TEXT("WallISM"));
	WallISM->SetupAttachment(SceneRoot);
	WallISM->bAffectDistanceFieldLighting = false;
	WallISM->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
	WallISM->SetCollisionResponseToAllChannels(ECR_Block);

	auto MakeOverlayISM = [this](const TCHAR* Name, UStaticMesh* Mesh) -> UInstancedStaticMeshComponent*
	{
		UInstancedStaticMeshComponent* Comp = CreateDefaultSubobject<UInstancedStaticMeshComponent>(Name);
		Comp->SetupAttachment(SceneRoot);
		Comp->bAffectDistanceFieldLighting = false;
		Comp->SetCastShadow(false);
		Comp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		if (Mesh) Comp->SetStaticMesh(Mesh);
		return Comp;
	};
	ReachableTilesISM = MakeOverlayISM(TEXT("ReachableTilesISM"), FallbackCubeMesh);
	PathDotsISM = MakeOverlayISM(TEXT("PathDotsISM"), FallbackSphereMesh ? FallbackSphereMesh : FallbackCubeMesh);
	RangeOverlayISM = MakeOverlayISM(TEXT("RangeOverlayISM"), FallbackCubeMesh);
	AoEPreviewISM = MakeOverlayISM(TEXT("AoEPreviewISM"), FallbackCubeMesh);

	HoverTileComp = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("HoverTileComp"));
	HoverTileComp->SetupAttachment(SceneRoot);
	HoverTileComp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	HoverTileComp->SetCastShadow(false);
	HoverTileComp->SetVisibility(false);
	if (FallbackCubeMesh) HoverTileComp->SetStaticMesh(FallbackCubeMesh);
	if (DefaultHoverGlowMaterial) HoverTileComp->SetMaterial(0, DefaultHoverGlowMaterial);

	SelectionRingComp = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("SelectionRingComp"));
	SelectionRingComp->SetupAttachment(SceneRoot);
	SelectionRingComp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	SelectionRingComp->SetCastShadow(false);
	SelectionRingComp->SetVisibility(false);
	if (FallbackCylinderMesh) SelectionRingComp->SetStaticMesh(FallbackCylinderMesh);
	if (DefaultHoverGlowMaterial) SelectionRingComp->SetMaterial(0, DefaultHoverGlowMaterial);
}

void AIWSceneBuilderActor::BeginPlay()
{
	Super::BeginPlay();

	if (UGameInstance* GI = GetGameInstance())
	{
		if (UIWGameBridgeSubsystem* Bridge = GI->GetSubsystem<UIWGameBridgeSubsystem>())
		{
			Bridge->OnSceneBlueprintLoaded.AddDynamic(this, &AIWSceneBuilderActor::HandleSceneBlueprintLoaded);
			Bridge->OnEntitiesUpdated.AddDynamic(this, &AIWSceneBuilderActor::HandleEntitiesUpdated);
			Bridge->OnEntityMoved.AddDynamic(this, &AIWSceneBuilderActor::HandleEntityMoved);
			Bridge->OnSelectedHeroChanged.AddDynamic(this, &AIWSceneBuilderActor::HandleSelectedHeroChanged);
			Bridge->OnEntityActionTriggered.AddDynamic(this, &AIWSceneBuilderActor::HandleEntityActionTriggered);
			Bridge->OnFloatingTextRequested.AddDynamic(this, &AIWSceneBuilderActor::HandleFloatingTextRequested);
			Bridge->OnTacticalQueryUpdated.AddDynamic(this, &AIWSceneBuilderActor::HandleTacticalQueryUpdated);
			Bridge->OnEntityPathMoved.AddDynamic(this, &AIWSceneBuilderActor::HandleEntityPathMoved);
			ActiveSelectedHeroId = Bridge->SelectedHeroId;
			EnsureOverlayMaterials();

			if (!Bridge->CurrentScene.Id.IsEmpty())
			{
				HideStaticShowcaseActors();
				BuildFromBlueprint(Bridge->CurrentScene, Bridge->CurrentEntities);
			}
		}
	}
}

void AIWSceneBuilderActor::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);

	AnimClock += DeltaTime;

	// Physical constant-stride locomotion along Chaikin-smoothed A* paths
	TArray<FString> FinishedMoves;
	for (TPair<FString, FIWEntityLocomotion>& Pair : ActiveLocomotions)
	{
		const FString& EntityId = Pair.Key;
		FIWEntityLocomotion& Loco = Pair.Value;
		USceneComponent** RootPtr = EntityRoots.Find(EntityId);
		if (!RootPtr || !IsValid(*RootPtr) || Loco.PathPoints.Num() < 2 || Loco.TotalDistance <= 1.0f)
		{
			FinishedMoves.Add(EntityId);
			continue;
		}
		USceneComponent* Root = *RootPtr;

		const float RemainingDist = FMath::Max(0.0f, Loco.TotalDistance - Loco.TraveledDistance);
		if (RemainingDist <= 1.5f)
		{
			Root->SetRelativeLocation(Loco.PathPoints.Last());
			Loco.TraveledDistance = Loco.TotalDistance;
			Loco.CurrentSpeed = 0.0f;
			Loco.SmoothedYawRate = 0.0f;
			FinishedMoves.Add(EntityId);
			continue;
		}

		// Predictive braking stops cleanly on exact center of destination tile without overshoot or crawl
		const float BrakeSpeed = FMath::Sqrt(2.0f * Loco.Deceleration * RemainingDist);
		const float DesiredSpeed = FMath::Min(Loco.TargetCruiseSpeed, BrakeSpeed);
		const float Rate = (DesiredSpeed >= Loco.CurrentSpeed) ? Loco.Acceleration : Loco.Deceleration;
		if (Loco.CurrentSpeed < DesiredSpeed)
		{
			Loco.CurrentSpeed = FMath::Min(DesiredSpeed, Loco.CurrentSpeed + Rate * DeltaTime);
		}
		else
		{
			Loco.CurrentSpeed = FMath::Max(DesiredSpeed, Loco.CurrentSpeed - Rate * DeltaTime);
		}
		if (RemainingDist > 2.0f)
		{
			Loco.CurrentSpeed = FMath::Max(Loco.CurrentSpeed, 35.0f);
		}

		Loco.TraveledDistance = FMath::Min(Loco.TotalDistance, Loco.TraveledDistance + Loco.CurrentSpeed * DeltaTime);

		FVector CurTangent = FVector::ForwardVector;
		const FVector NewPos = SamplePathAtDistance(Loco, Loco.TraveledDistance, CurTangent);

		FVector LookAheadTangent = CurTangent;
		SamplePathAtDistance(Loco, FMath::Min(Loco.TotalDistance, Loco.TraveledDistance + 55.0f), LookAheadTangent);
		if (!LookAheadTangent.IsNearlyZero(0.01f))
		{
			const FVector FlatLook(LookAheadTangent.X, LookAheadTangent.Y, 0.0f);
			if (!FlatLook.IsNearlyZero(0.01f))
			{
				const float DesiredYaw = FlatLook.Rotation().Yaw;
				const float DeltaYawAbs = FMath::Abs(FMath::FindDeltaAngleDegrees(Loco.CurrentYawDeg, DesiredYaw));
				const float TurnRate = (DeltaYawAbs > 75.0f) ? 13.0f : 9.5f;
				const FRotator NextRot = FMath::RInterpTo(FRotator(0.0f, Loco.CurrentYawDeg, 0.0f), FRotator(0.0f, DesiredYaw, 0.0f), DeltaTime, TurnRate);
				const float RawYawRate = FMath::FindDeltaAngleDegrees(Loco.CurrentYawDeg, NextRot.Yaw) / FMath::Max(DeltaTime, 0.001f);
				Loco.SmoothedYawRate = FMath::FInterpTo(Loco.SmoothedYawRate, RawYawRate, DeltaTime, 12.0f);
				Loco.CurrentYawDeg = NextRot.Yaw;
				Root->SetRelativeRotation(FRotator(0.0f, Loco.CurrentYawDeg, 0.0f));
			}
		}

		Root->SetRelativeLocation(NewPos);
	}
	for (const FString& DoneId : FinishedMoves)
	{
		ActiveLocomotions.Remove(DoneId);
	}

	UIWGameBridgeSubsystem* BridgeSub = GetGameInstance() ? GetGameInstance()->GetSubsystem<UIWGameBridgeSubsystem>() : nullptr;
	const bool bInCombat = BridgeSub ? BridgeSub->IsCombatActive() : false;

	// Continuous skeletal locomotion state, footstep audio sync, & procedural fallback motion
	for (TPair<FString, FIWEntityAnimState>& Pair : EntityAnimStates)
	{
		FIWEntityAnimState& State = Pair.Value;
		if (!State.VisualComp.IsValid()) continue;

		const FIWEntityLocomotion* ActiveLoco = ActiveLocomotions.Find(Pair.Key);
		const bool bIsMoving = (ActiveLoco != nullptr);
		FVector OffsetPos = FVector::ZeroVector;
		FRotator OffsetRot = FRotator::ZeroRotator;
		FVector ScaleMult = FVector::OneVector;

		if (State.bHasSkeletalAnim && State.AnimInstance.IsValid())
		{
			const float Speed = ActiveLoco ? ActiveLoco->CurrentSpeed : 0.0f;
			const float YawRate = ActiveLoco ? ActiveLoco->SmoothedYawRate : 0.0f;
			const float RemDist = ActiveLoco ? FMath::Max(0.0f, ActiveLoco->TotalDistance - ActiveLoco->TraveledDistance) : 0.0f;
			State.AnimInstance->UpdateLocomotion(Speed, YawRate, RemDist, bInCombat, State.HeightScale);
			State.bWasMoving = bIsMoving;

			float StrideIntensity = 0.0f;
			if (BridgeSub && State.AnimInstance->ConsumeFootstepEvent(StrideIntensity))
			{
				if ((AnimClock - LastFootstepSfxClock) > 0.14f)
				{
					const float Vol = (Pair.Key == ActiveSelectedHeroId ? 0.36f : 0.16f) * FMath::Clamp(StrideIntensity, 0.5f, 1.0f);
					BridgeSub->PlaySfx(TEXT("SFX_Footstep"), Vol);
					LastFootstepSfxClock = AnimClock;
				}
			}

			// Keep skeletal feet firmly planted; only add subtle airborne hover for flying monsters
			if (State.bFloating)
			{
				OffsetPos.Z += 12.0f + FMath::Sin(AnimClock * 2.2f + State.PhaseOffset) * 7.0f;
			}
			State.VisualComp->SetRelativeLocation(State.BaseLocation + OffsetPos);
			continue;
		}

		if (bIsMoving)
		{
			const float Stride = AnimClock * 11.5f + State.PhaseOffset;
			const float Hop = FMath::Abs(FMath::Sin(Stride)) * 13.0f;
			OffsetPos.Z += Hop;
			OffsetRot.Pitch = -9.0f;
			OffsetRot.Roll = FMath::Sin(Stride) * 7.0f;
			ScaleMult.Z = (Hop > 6.0f) ? 1.035f : 0.985f;
		}
		else
		{
			const float Breath = FMath::Sin(AnimClock * 2.15f + State.PhaseOffset);
			const float Sway = FMath::Sin(AnimClock * 1.15f + State.PhaseOffset * 1.3f);
			ScaleMult = FVector(1.0f - Breath * 0.008f, 1.0f - Breath * 0.008f, 1.0f + Breath * 0.024f);
			OffsetRot = FRotator(Breath * 1.2f, FMath::Sin(AnimClock * 0.65f + State.PhaseOffset) * 3.0f, Sway * 1.8f);
			if (State.bFloating)
			{
				OffsetPos.Z += 16.0f + FMath::Sin(AnimClock * 2.4f + State.PhaseOffset) * 10.0f;
			}
		}

		if (State.ActionTimeRemaining > 0.0f)
		{
			State.ActionTimeRemaining = FMath::Max(0.0f, State.ActionTimeRemaining - DeltaTime);
			const float P = 1.0f - (State.ActionTimeRemaining / FMath::Max(0.05f, State.ActionDuration));
			if (State.ActionType == TEXT("attack"))
			{
				if (P < 0.28f)
				{
					const float A = P / 0.28f;
					OffsetPos.X -= A * 14.0f;
					OffsetRot.Pitch += A * 14.0f;
				}
				else if (P < 0.60f)
				{
					const float A = (P - 0.28f) / 0.32f;
					const float Strike = FMath::Sin(A * PI * 0.5f);
					OffsetPos.X += FMath::Lerp(-14.0f, 44.0f, Strike);
					OffsetPos.Z += Strike * 12.0f;
					OffsetRot.Pitch += FMath::Lerp(14.0f, -22.0f, Strike);
				}
				else
				{
					const float A = (P - 0.60f) / 0.40f;
					OffsetPos.X += FMath::Lerp(44.0f, 0.0f, A);
					OffsetPos.Z += FMath::Lerp(12.0f, 0.0f, A);
					OffsetRot.Pitch += FMath::Lerp(-22.0f, 0.0f, A);
				}
			}
			else if (State.ActionType == TEXT("cast"))
			{
				const float Arc = FMath::Sin(P * PI);
				OffsetPos.Z += Arc * 22.0f;
				OffsetRot.Pitch += Arc * 14.0f;
				ScaleMult *= (1.0f + Arc * 0.07f);
			}
			else
			{
				const float Arc = FMath::Sin(P * PI);
				OffsetPos.X += Arc * 16.0f;
				OffsetRot.Pitch -= Arc * 14.0f;
			}
		}

		State.VisualComp->SetRelativeLocation(State.BaseLocation + OffsetPos);
		State.VisualComp->SetRelativeRotation(State.BaseRotation + OffsetRot);
		State.VisualComp->SetRelativeScale3D(State.BaseScale * ScaleMult);
	}

	// Atmospheric torch & campfire flicker
	for (const FIWFlickerLight& FL : FlickerLights)
	{
		if (FL.LightComp.IsValid())
		{
			const float Factor = 0.90f + 0.09f * FMath::Sin(AnimClock * 7.3f + FL.Phase) + 0.05f * FMath::Sin(AnimClock * 16.7f + FL.Phase * 2.1f);
			FL.LightComp->SetIntensity(FL.BaseIntensity * Factor);
		}
	}

	// Keep active hero selection ring locked beneath the selected hero
	if (!ActiveSelectedHeroId.IsEmpty())
	{
		if (USceneComponent** RootPtr = EntityRoots.Find(ActiveSelectedHeroId))
		{
			if (IsValid(*RootPtr))
			{
				SelectionRingComp->SetRelativeLocation((*RootPtr)->GetRelativeLocation() + FVector(0.0f, 0.0f, 2.0f));
				SelectionRingComp->SetRelativeScale3D(FVector(1.05f, 1.05f, 0.03f));
				SelectionRingComp->SetVisibility(true);
			}
		}
	}

	// Orient overhead HP labels & animate floating combat text cleanly toward the camera
	FVector CamLoc = FVector::ZeroVector;
	bool bHasCam = false;
	if (OverheadLabels.Num() > 0 || FloatingTexts.Num() > 0)
	{
		if (APlayerCameraManager* CamMgr = UGameplayStatics::GetPlayerCameraManager(this, 0))
		{
			CamLoc = CamMgr->GetCameraLocation();
			bHasCam = true;
			for (UTextRenderComponent* Label : OverheadLabels)
			{
				if (IsValid(Label))
				{
					const FVector ToCam = (CamLoc - Label->GetComponentLocation()).GetSafeNormal();
					if (!ToCam.IsNearlyZero())
					{
						Label->SetWorldRotation(ToCam.Rotation());
					}
				}
			}
		}
	}

	// Animate floating combat damage / heal text
	for (int32 i = FloatingTexts.Num() - 1; i >= 0; --i)
	{
		FIWFloatingText& FT = FloatingTexts[i];
		FT.Elapsed += DeltaTime;
		if (!FT.TextComp.IsValid() || FT.Elapsed >= FT.Lifetime)
		{
			if (FT.TextComp.IsValid())
			{
				SpawnedComponents.Remove(FT.TextComp.Get());
				FT.TextComp->DestroyComponent();
			}
			FloatingTexts.RemoveAtSwap(i);
			continue;
		}
		UTextRenderComponent* TC = FT.TextComp.Get();
		TC->SetRelativeLocation(FT.StartLoc + FVector(0.0f, 0.0f, FT.Elapsed * 85.0f));
		if (bHasCam)
		{
			const FVector ToCam = (CamLoc - TC->GetComponentLocation()).GetSafeNormal();
			if (!ToCam.IsNearlyZero())
			{
				TC->SetWorldRotation(ToCam.Rotation());
			}
		}
	}

	// Animate spell projectiles & impact flashes
	TArray<TPair<FVector, FLinearColor>> PendingBursts;
	for (int32 i = ActiveVfxItems.Num() - 1; i >= 0; --i)
	{
		FIWActionVfxItem& Item = ActiveVfxItems[i];
		Item.Elapsed += DeltaTime;
		const float Alpha = FMath::Clamp(Item.Elapsed / FMath::Max(0.05f, Item.Duration), 0.0f, 1.0f);
		if (Item.Elapsed >= Item.Duration)
		{
			if (!Item.bIsImpactBurst)
			{
				PendingBursts.Add(TPair<FVector, FLinearColor>(Item.EndLoc, Item.Color));
			}
			if (Item.MeshComp.IsValid())
			{
				SpawnedComponents.Remove(Item.MeshComp.Get());
				Item.MeshComp->DestroyComponent();
			}
			if (Item.LightComp.IsValid())
			{
				SpawnedComponents.Remove(Item.LightComp.Get());
				Item.LightComp->DestroyComponent();
			}
			ActiveVfxItems.RemoveAtSwap(i);
			continue;
		}

		if (Item.bIsImpactBurst)
		{
			if (Item.MeshComp.IsValid())
			{
				const float S = FMath::Lerp(0.45f, 1.85f, Alpha);
				Item.MeshComp->SetRelativeScale3D(FVector(S, S, S * 0.45f));
			}
			if (Item.LightComp.IsValid())
			{
				Item.LightComp->SetIntensity(3400.0f * (1.0f - Alpha));
			}
		}
		else
		{
			const FVector Pos = FMath::Lerp(Item.StartLoc, Item.EndLoc, Alpha) + FVector(0.0f, 0.0f, FMath::Sin(Alpha * PI) * 85.0f);
			if (Item.MeshComp.IsValid())
			{
				Item.MeshComp->SetRelativeLocation(Pos);
				const float Pulse = 0.24f + 0.06f * FMath::Sin(Alpha * 18.0f);
				Item.MeshComp->SetRelativeScale3D(FVector(Pulse));
			}
			if (Item.LightComp.IsValid())
			{
				Item.LightComp->SetRelativeLocation(Pos);
			}
		}
	}
	for (const TPair<FVector, FLinearColor>& Burst : PendingBursts)
	{
		SpawnImpactBurstAt(Burst.Key, Burst.Value, 0.36f);
	}
}

void AIWSceneBuilderActor::HandleSceneBlueprintLoaded(const FIWSceneBlueprint& Blueprint)
{
	HideStaticShowcaseActors();
	if (UGameInstance* GI = GetGameInstance())
	{
		if (UIWGameBridgeSubsystem* Bridge = GI->GetSubsystem<UIWGameBridgeSubsystem>())
		{
			ActiveSelectedHeroId = Bridge->SelectedHeroId;
			BuildFromBlueprint(Blueprint, Bridge->CurrentEntities);
			RecenterCameraOnScene(Blueprint);
		}
	}
}

void AIWSceneBuilderActor::HandleEntitiesUpdated(const TArray<FIWEntity>& Entities)
{
	if (UGameInstance* GI = GetGameInstance())
	{
		if (UIWGameBridgeSubsystem* Bridge = GI->GetSubsystem<UIWGameBridgeSubsystem>())
		{
			ActiveSelectedHeroId = Bridge->SelectedHeroId;
			if (!Bridge->CurrentScene.Id.IsEmpty())
			{
				if (CachedBlueprint.Id == Bridge->CurrentScene.Id &&
					CachedBlueprint.bIsCamp == Bridge->CurrentScene.bIsCamp &&
					EntityRoots.Num() > 0)
				{
					SyncEntitiesInPlace(Entities);
					SyncDynamicSceneElements(Bridge->CurrentScene);
				}
				else
				{
					BuildFromBlueprint(Bridge->CurrentScene, Entities);
				}
			}
		}
	}
}

void AIWSceneBuilderActor::HandleEntityMoved(const FString& EntityId, int32 CellX, int32 CellZ)
{
	MoveEntityToCell(EntityId, CellX, CellZ);
}

void AIWSceneBuilderActor::HandleSelectedHeroChanged(const FString& HeroId)
{
	ActiveSelectedHeroId = HeroId;
	UpdateSelectionRing(HeroId);

	if (USceneComponent** RootPtr = EntityRoots.Find(HeroId))
	{
		if (IsValid(*RootPtr))
		{
			if (UWorld* World = GetWorld())
			{
				for (TActorIterator<AIWTacticalCameraPawn> It(World); It; ++It)
				{
					if (AIWTacticalCameraPawn* CamPawn = *It)
					{
						CamPawn->FocusOnWorldLocation((*RootPtr)->GetComponentLocation());
						break;
					}
				}
			}
		}
	}
}

void AIWSceneBuilderActor::HandleEntityActionTriggered(const FString& EntityId, const FString& ActionType, int32 TargetX, int32 TargetZ)
{
	FIWEntityAnimState* State = EntityAnimStates.Find(EntityId);
	if (!State) return;

	if (USceneComponent** RootPtr = EntityRoots.Find(EntityId))
	{
		if (USceneComponent* Root = *RootPtr)
		{
			const FVector TargetPos = CellToWorld(static_cast<float>(TargetX), static_cast<float>(TargetZ), 0.0f);
			const FVector Delta(TargetPos.X - Root->GetRelativeLocation().X, TargetPos.Y - Root->GetRelativeLocation().Y, 0.0f);
			if (!Delta.IsNearlyZero(5.0f))
			{
				Root->SetRelativeRotation(FRotator(0.0f, Delta.Rotation().Yaw, 0.0f));
			}
		}
	}

	FString MappedAction = ActionType.ToLower();
	if (MappedAction == TEXT("death"))
	{
		MappedAction = TEXT("downed");
	}
	else if (MappedAction == TEXT("heal"))
	{
		MappedAction = TEXT("cast");
	}
	else if (MappedAction == TEXT("attack"))
	{
		for (const FIWEntity& Ent : CachedEntities)
		{
			if (Ent.Id == EntityId && Ent.Archetype.ToLower() == TEXT("ranger"))
			{
				MappedAction = TEXT("bow");
				break;
			}
		}
	}

	if (State->bHasSkeletalAnim && State->AnimInstance.IsValid())
	{
		State->AnimInstance->TriggerAction(MappedAction);
	}

	SpawnActionVfx(EntityId, ActionType, TargetX, TargetZ);

	State->ActionType = ActionType;
	State->ActionDuration = (ActionType == TEXT("attack")) ? 0.48f : 0.60f;
	State->ActionTimeRemaining = State->ActionDuration;
}

void AIWSceneBuilderActor::HandleFloatingTextRequested(int32 CellX, int32 CellZ, const FString& Text, const FString& ColorHex)
{
	const int32 Elev = GetElevationAt(CachedBlueprint, CellX, CellZ);
	const float StaggerZ = 205.0f + static_cast<float>(FloatingTexts.Num() % 4) * 26.0f;
	const FVector WorldPos = CellToWorld(static_cast<float>(CellX), static_cast<float>(CellZ), static_cast<float>(Elev)) + FVector(0.0f, 0.0f, StaggerZ);
	const FColor Color = ParseHexColor(ColorHex, FLinearColor(0.98f, 0.88f, 0.45f, 1.0f)).ToFColor(true);
	SpawnFloatingCombatText(WorldPos, Text, Color);
}

void AIWSceneBuilderActor::EnsureOverlayMaterials()
{
	UMaterialInterface* BaseMat = DynamicVfxMaterial ? DynamicVfxMaterial : DefaultHoverGlowMaterial;
	if (!BaseMat) return;
	auto ApplyMat = [&](UInstancedStaticMeshComponent* Comp, const FLinearColor& Tint, float Emissive)
	{
		if (!Comp) return;
		if (UMaterialInstanceDynamic* Dyn = UMaterialInstanceDynamic::Create(BaseMat, Comp))
		{
			Dyn->SetVectorParameterValue(TEXT("TintColor"), Tint);
			Dyn->SetScalarParameterValue(TEXT("EmissiveStrength"), Emissive);
			Comp->SetMaterial(0, Dyn);
		}
		else
		{
			Comp->SetMaterial(0, BaseMat);
		}
	};
	ApplyMat(ReachableTilesISM, FLinearColor(0.16f, 0.50f, 0.96f, 0.35f), 0.75f);
	ApplyMat(PathDotsISM, FLinearColor(0.98f, 0.82f, 0.32f, 0.90f), 2.4f);
	ApplyMat(RangeOverlayISM, FLinearColor(0.88f, 0.22f, 0.24f, 0.35f), 0.95f);
	ApplyMat(AoEPreviewISM, FLinearColor(0.98f, 0.46f, 0.14f, 0.65f), 2.8f);
}

void AIWSceneBuilderActor::HandleTacticalQueryUpdated(const TArray<FIWGridPoint>& ReachableCells, const TArray<FIWGridPoint>& PathCells, const TArray<FIWGridPoint>& RangeCells, const TArray<FIWGridPoint>& AoECells, const FIWTacticalHoverPreview& HoverPreview)
{
	if (CachedBlueprint.Id.IsEmpty()) return;

	if (ReachableTilesISM)
	{
		ReachableTilesISM->ClearInstances();
		for (const FIWGridPoint& Pt : ReachableCells)
		{
			const int32 Elev = GetElevationAt(CachedBlueprint, Pt.X, Pt.Z);
			const FVector Pos = CellToWorld(static_cast<float>(Pt.X), static_cast<float>(Pt.Z), static_cast<float>(Elev)) + FVector(0.0f, 0.0f, 1.4f);
			ReachableTilesISM->AddInstance(FTransform(FRotator::ZeroRotator, Pos, FVector(1.36f, 1.36f, 0.016f)), false);
		}
	}

	if (PathDotsISM)
	{
		PathDotsISM->ClearInstances();
		for (const FIWGridPoint& Pt : PathCells)
		{
			const int32 Elev = GetElevationAt(CachedBlueprint, Pt.X, Pt.Z);
			const FVector Pos = CellToWorld(static_cast<float>(Pt.X), static_cast<float>(Pt.Z), static_cast<float>(Elev)) + FVector(0.0f, 0.0f, 14.0f);
			PathDotsISM->AddInstance(FTransform(FRotator::ZeroRotator, Pos, FVector(0.24f, 0.24f, 0.12f)), false);
		}
	}

	if (RangeOverlayISM)
	{
		RangeOverlayISM->ClearInstances();
		for (const FIWGridPoint& Pt : RangeCells)
		{
			const int32 Elev = GetElevationAt(CachedBlueprint, Pt.X, Pt.Z);
			const FVector Pos = CellToWorld(static_cast<float>(Pt.X), static_cast<float>(Pt.Z), static_cast<float>(Elev)) + FVector(0.0f, 0.0f, 1.2f);
			RangeOverlayISM->AddInstance(FTransform(FRotator::ZeroRotator, Pos, FVector(1.32f, 1.32f, 0.014f)), false);
		}
	}

	if (AoEPreviewISM)
	{
		AoEPreviewISM->ClearInstances();
		for (const FIWGridPoint& Pt : AoECells)
		{
			const int32 Elev = GetElevationAt(CachedBlueprint, Pt.X, Pt.Z);
			const FVector Pos = CellToWorld(static_cast<float>(Pt.X), static_cast<float>(Pt.Z), static_cast<float>(Elev)) + FVector(0.0f, 0.0f, 2.8f);
			AoEPreviewISM->AddInstance(FTransform(FRotator::ZeroRotator, Pos, FVector(1.42f, 1.42f, 0.028f)), false);
		}
	}
}

FVector AIWSceneBuilderActor::SamplePathAtDistance(const FIWEntityLocomotion& Loco, float Dist, FVector& OutTangent)
{
	if (Loco.PathPoints.Num() == 0)
	{
		OutTangent = FVector::ForwardVector;
		return FVector::ZeroVector;
	}
	if (Loco.PathPoints.Num() == 1 || Loco.CumulativeDist.Num() != Loco.PathPoints.Num())
	{
		OutTangent = FVector::ForwardVector;
		return Loco.PathPoints[0];
	}
	const float ClampedDist = FMath::Clamp(Dist, 0.0f, Loco.TotalDistance);
	for (int32 i = 1; i < Loco.PathPoints.Num(); ++i)
	{
		if (ClampedDist <= Loco.CumulativeDist[i] || i == Loco.PathPoints.Num() - 1)
		{
			const float D0 = Loco.CumulativeDist[i - 1];
			const float D1 = Loco.CumulativeDist[i];
			const float SegLen = FMath::Max(1.0f, D1 - D0);
			const float Alpha = FMath::Clamp((ClampedDist - D0) / SegLen, 0.0f, 1.0f);
			OutTangent = (Loco.PathPoints[i] - Loco.PathPoints[i - 1]).GetSafeNormal();
			return FMath::Lerp(Loco.PathPoints[i - 1], Loco.PathPoints[i], Alpha);
		}
	}
	OutTangent = FVector::ForwardVector;
	return Loco.PathPoints.Last();
}

void AIWSceneBuilderActor::StartSmoothPathLocomotion(const FString& EntityId, const TArray<FVector>& RawPoints, const FIntPoint& FinalCell)
{
	USceneComponent** RootPtr = EntityRoots.Find(EntityId);
	if (!RootPtr || !IsValid(*RootPtr) || RawPoints.Num() == 0) return;

	TArray<FVector> CleanPoints;
	CleanPoints.Add((*RootPtr)->GetRelativeLocation());
	for (const FVector& Pt : RawPoints)
	{
		if (FVector::DistSquared(CleanPoints.Last(), Pt) > 400.0f) // > 20 cm
		{
			CleanPoints.Add(Pt);
		}
	}
	if (CleanPoints.Num() == 1)
	{
		const FVector FinalPt = RawPoints.Last();
		if (FVector::DistSquared(CleanPoints[0], FinalPt) <= 9.0f)
		{
			return;
		}
		CleanPoints.Add(FinalPt);
	}
	else if (FVector::DistSquared(CleanPoints.Last(), RawPoints.Last()) > 25.0f)
	{
		CleanPoints.Add(RawPoints.Last());
	}

	// Single Chaikin corner-rounding pass turns 90-degree grid steps into natural curved paths
	TArray<FVector> FinalPoints;
	if (CleanPoints.Num() >= 3)
	{
		FinalPoints.Add(CleanPoints[0]);
		for (int32 i = 0; i < CleanPoints.Num() - 1; ++i)
		{
			const FVector& A = CleanPoints[i];
			const FVector& B = CleanPoints[i + 1];
			if (i > 0)
			{
				FinalPoints.Add(FMath::Lerp(A, B, 0.25f));
			}
			if (i < CleanPoints.Num() - 2)
			{
				FinalPoints.Add(FMath::Lerp(A, B, 0.75f));
			}
		}
		FinalPoints.Add(CleanPoints.Last());
	}
	else
	{
		FinalPoints = MoveTemp(CleanPoints);
	}

	FIWEntityLocomotion NewLoco;
	NewLoco.PathPoints = MoveTemp(FinalPoints);
	NewLoco.CumulativeDist.Add(0.0f);
	float Accum = 0.0f;
	for (int32 i = 1; i < NewLoco.PathPoints.Num(); ++i)
	{
		Accum += FVector::Dist(NewLoco.PathPoints[i - 1], NewLoco.PathPoints[i]);
		NewLoco.CumulativeDist.Add(Accum);
	}
	NewLoco.TotalDistance = Accum;
	if (NewLoco.TotalDistance <= 2.0f)
	{
		return;
	}

	// Seamless momentum preservation if re-targeted mid-walk
	if (const FIWEntityLocomotion* Existing = ActiveLocomotions.Find(EntityId))
	{
		NewLoco.CurrentSpeed = Existing->CurrentSpeed;
		NewLoco.CurrentYawDeg = Existing->CurrentYawDeg;
		NewLoco.SmoothedYawRate = Existing->SmoothedYawRate;
	}
	else
	{
		NewLoco.CurrentSpeed = 0.0f;
		NewLoco.CurrentYawDeg = (*RootPtr)->GetRelativeRotation().Yaw;
		NewLoco.SmoothedYawRate = 0.0f;
	}

	if (NewLoco.TotalDistance <= 330.0f)
	{
		NewLoco.TargetCruiseSpeed = 215.0f;
	}
	else if (NewLoco.TotalDistance <= 640.0f)
	{
		NewLoco.TargetCruiseSpeed = 280.0f;
	}
	else
	{
		NewLoco.TargetCruiseSpeed = 355.0f;
	}
	NewLoco.FinalDestCell = FinalCell;
	ActiveLocomotions.Add(EntityId, MoveTemp(NewLoco));
}

void AIWSceneBuilderActor::HandleEntityPathMoved(const FString& EntityId, const TArray<FIWGridPoint>& PathCells)
{
	if (PathCells.Num() <= 1 || CachedBlueprint.Id.IsEmpty()) return;

	const FIWGridPoint DestCell = PathCells.Last();
	if (const FIWEntityLocomotion* Existing = ActiveLocomotions.Find(EntityId))
	{
		if (Existing->FinalDestCell.X == DestCell.X && Existing->FinalDestCell.Y == DestCell.Z)
		{
			// Already smoothly walking toward this exact cell (avoid restarting path on server echo)
			return;
		}
	}

	TArray<FVector> Waypoints;
	for (int32 i = 1; i < PathCells.Num(); ++i)
	{
		const FIWGridPoint& Pt = PathCells[i];
		const int32 Elev = GetElevationAt(CachedBlueprint, Pt.X, Pt.Z);
		Waypoints.Add(CellToWorld(static_cast<float>(Pt.X), static_cast<float>(Pt.Z), static_cast<float>(Elev)));
	}
	StartSmoothPathLocomotion(EntityId, Waypoints, FIntPoint(DestCell.X, DestCell.Z));
}

void AIWSceneBuilderActor::HideStaticShowcaseActors()
{
	UWorld* World = GetWorld();
	if (!World) return;

	for (TActorIterator<AActor> It(World); It; ++It)
	{
		AActor* Actor = *It;
		if (!IsValid(Actor) || Actor == this) continue;
		const FString Label = Actor->GetActorNameOrLabel();
		const bool bIsShowcase =
			Label.StartsWith(TEXT("IW_Companion_")) ||
			Label.StartsWith(TEXT("IW_Boss_")) ||
			Label.StartsWith(TEXT("IW_Sanctuary_")) ||
			Label == TEXT("IW_ArenaFloor") ||
			Label.StartsWith(TEXT("IW_TorchLight_")) ||
			Label == TEXT("IW_ArcaneRimLight");
		if (bIsShowcase)
		{
			Actor->SetActorHiddenInGame(true);
			Actor->SetActorEnableCollision(false);
		}
	}
}

void AIWSceneBuilderActor::RecenterCameraOnScene(const FIWSceneBlueprint& Blueprint)
{
	UWorld* World = GetWorld();
	if (!World) return;

	FVector FocusLoc = CellToWorld(Blueprint.Width * 0.5f, Blueprint.Depth * 0.5f, 0.0f);
	bool bFoundFocus = false;

	if (!ActiveSelectedHeroId.IsEmpty())
	{
		if (USceneComponent** RootPtr = EntityRoots.Find(ActiveSelectedHeroId))
		{
			if (IsValid(*RootPtr))
			{
				FocusLoc = (*RootPtr)->GetComponentLocation();
				bFoundFocus = true;
			}
		}
	}

	if (!bFoundFocus)
	{
		for (const FIWEntity& Ent : CachedEntities)
		{
			if (Ent.Faction == TEXT("party") && Ent.Hp > 0)
			{
				FocusLoc = CellToWorld(static_cast<float>(Ent.X), static_cast<float>(Ent.Z), static_cast<float>(GetElevationAt(Blueprint, Ent.X, Ent.Z)));
				bFoundFocus = true;
				break;
			}
		}
	}

	if (!bFoundFocus && Blueprint.PartySpawns.Num() > 0)
	{
		const FIWGridPoint& Sp = Blueprint.PartySpawns[0];
		FocusLoc = CellToWorld(static_cast<float>(Sp.X), static_cast<float>(Sp.Z), static_cast<float>(GetElevationAt(Blueprint, Sp.X, Sp.Z)));
	}

	for (TActorIterator<AIWTacticalCameraPawn> It(World); It; ++It)
	{
		if (AIWTacticalCameraPawn* CamPawn = *It)
		{
			CamPawn->FocusOnWorldLocation(FocusLoc);
			break;
		}
	}
}

FVector AIWSceneBuilderActor::CellToWorld(float X, float Z, float ElevationTier) const
{
	return FVector((X + 0.5f) * CellSizeCm, (Z + 0.5f) * CellSizeCm, ElevationTier * ElevationStepCm);
}

int32 AIWSceneBuilderActor::GetElevationAt(const FIWSceneBlueprint& Blueprint, int32 X, int32 Z) const
{
	if (X < 0 || Z < 0 || X >= Blueprint.Width || Z >= Blueprint.Depth)
	{
		return 0;
	}
	const int32 Index = Z * Blueprint.Width + X;
	return Blueprint.Heights.IsValidIndex(Index) ? Blueprint.Heights[Index] : 0;
}

FLinearColor AIWSceneBuilderActor::ParseHexColor(const FString& Hex, const FLinearColor& Fallback) const
{
	FString Clean = Hex;
	Clean.RemoveFromStart(TEXT("#"));
	if (Clean.Len() == 6 || Clean.Len() == 8)
	{
		return FLinearColor::FromSRGBColor(FColor::FromHex(Clean));
	}
	return Fallback;
}

UMaterialInterface* AIWSceneBuilderActor::ResolveBiomeFloorMaterial(const FString& Theme) const
{
	const FString T = Theme.ToLower();
	if (T.Contains(TEXT("tavern")) || T.Contains(TEXT("village")) || T.Contains(TEXT("ship")) || T.Contains(TEXT("library")) || T.Contains(TEXT("court")))
	{
		return TavernFloorMaterial ? TavernFloorMaterial : DefaultDarkFloorMaterial;
	}
	if (T.Contains(TEXT("forest")) || T.Contains(TEXT("swamp")) || T.Contains(TEXT("jungle")) || T.Contains(TEXT("meadow")) || T.Contains(TEXT("island")))
	{
		return ForestFloorMaterial ? ForestFloorMaterial : DefaultDarkFloorMaterial;
	}
	if (T.Contains(TEXT("abyss")) || T.Contains(TEXT("volcan")) || T.Contains(TEXT("hell")) || T.Contains(TEXT("void")) || T.Contains(TEXT("shadow")) || T.Contains(TEXT("astral")))
	{
		return AbyssFloorMaterial ? AbyssFloorMaterial : DefaultDarkFloorMaterial;
	}
	return DefaultDarkFloorMaterial;
}

FName AIWSceneBuilderActor::ResolveCompanionRowForArchetype(const FString& Archetype)
{
	const FString Lower = Archetype.ToLower();
	if (Lower == TEXT("vanguard")) return FName(TEXT("brannoc_ironvow"));
	if (Lower == TEXT("shadowblade")) return FName(TEXT("sable_wren"));
	if (Lower == TEXT("arcanist")) return FName(TEXT("ilyra_vey"));
	if (Lower == TEXT("warden")) return FName(TEXT("oswin_thale"));
	if (Lower == TEXT("ranger")) return FName(TEXT("kaelan_bramblethorne"));
	if (Lower == TEXT("bard")) return FName(TEXT("lyra_featherquill"));
	if (Lower == TEXT("warlock")) return FName(TEXT("malakor_the_bound"));
	if (Lower == TEXT("monk")) return FName(TEXT("master_jian"));
	return NAME_None;
}

FName AIWSceneBuilderActor::ResolveHumanoidMeshIdForEnemy(const FString& TemplateName)
{
	const FString Lower = TemplateName.ToLower();
	if (Lower == TEXT("hollow_cultist") || Lower == TEXT("vampire_spawn") || Lower == TEXT("high_inquisitor") || Lower == TEXT("void_stalker") || Lower == TEXT("astral_reaver"))
	{
		return FName(TEXT("malakor_the_bound"));
	}
	if (Lower == TEXT("rune_knight") || Lower == TEXT("hobgoblin_warlord") || Lower == TEXT("githyanki_warrior"))
	{
		return FName(TEXT("brannoc_ironvow"));
	}
	return NAME_None;
}

FName AIWSceneBuilderActor::ResolveHumanoidMeshIdForNpc(const FIWEntity& Ent)
{
	static const FName NpcMeshes[] = {
		FName(TEXT("kaelan_bramblethorne")),
		FName(TEXT("sable_wren")),
		FName(TEXT("lyra_featherquill")),
		FName(TEXT("oswin_thale")),
		FName(TEXT("master_jian")),
		FName(TEXT("ilyra_vey"))
	};
	const uint32 Hash = GetTypeHash(Ent.Id + Ent.Name);
	return NpcMeshes[Hash % UE_ARRAY_COUNT(NpcMeshes)];
}

FString AIWSceneBuilderActor::ResolveLegacyCreatureMeshName(const FString& TemplateName)
{
	const FString T = TemplateName.ToLower();
	if (T.Contains(TEXT("lich"))) return TEXT("LichWraith");
	if (T.Contains(TEXT("mind_flayer"))) return TEXT("MindFlayer");
	if (T.Contains(TEXT("beholder")) || T.Contains(TEXT("spectator"))) return TEXT("Beholder");
	if (T.Contains(TEXT("owlbear"))) return TEXT("Owlbear");
	if (T.Contains(TEXT("dragon")) || T.Contains(TEXT("drake"))) return TEXT("Dragon");
	if (T.Contains(TEXT("skeleton")) || T.Contains(TEXT("wight")) || T.Contains(TEXT("ghoul"))) return TEXT("UndeadSkeleton");
	if (T.Contains(TEXT("gnoll")) || T.Contains(TEXT("gnarlkin"))) return TEXT("GnollWarrior");
	if (T.Contains(TEXT("troll")) || T.Contains(TEXT("behemoth"))) return TEXT("BruteTroll");
	if (T.Contains(TEXT("golem")) || T.Contains(TEXT("sentinel")) || T.Contains(TEXT("gargant")) || T.Contains(TEXT("colossus"))) return TEXT("ConstructGolem");
	if (T.Contains(TEXT("hag")) || T.Contains(TEXT("siren"))) return TEXT("HagCrone");
	if (T.Contains(TEXT("harpy"))) return TEXT("WingedHarpy");
	if (T.Contains(TEXT("mimic"))) return TEXT("MimicOoze");
	if (T.Contains(TEXT("gelatinous")) || T.Contains(TEXT("cube"))) return TEXT("GelatinousCube");
	if (T.Contains(TEXT("intellect"))) return TEXT("IntellectDevourer");
	if (T.Contains(TEXT("wolf"))) return TEXT("DireWolf");
	if (T.Contains(TEXT("displacer"))) return TEXT("DisplacerBeast");
	if (T.Contains(TEXT("basilisk"))) return TEXT("BasiliskLizard");
	if (T.Contains(TEXT("treant"))) return TEXT("AncientTreant");
	if (T.Contains(TEXT("bear"))) return TEXT("DreadBear");
	if (T.Contains(TEXT("spider"))) return TEXT("Arachnid");
	if (T.Contains(TEXT("gryphon"))) return TEXT("Gryphon");
	if (T.Contains(TEXT("demon")) || T.Contains(TEXT("imp")) || T.Contains(TEXT("pyrolord")) || T.Contains(TEXT("archon"))) return TEXT("FiendDemon");
	if (T.Contains(TEXT("kraken"))) return TEXT("KrakenHorror");
	if (T.Contains(TEXT("leviathan")) || T.Contains(TEXT("sahuagin")) || T.Contains(TEXT("merfolk")) || T.Contains(TEXT("tide"))) return TEXT("AquaticLeviathan");
	if (T.Contains(TEXT("hydra"))) return TEXT("HydraSerpent");
	return TEXT("UndeadSkeleton");
}

void AIWSceneBuilderActor::ApplyPropFallbackMaterials(UStaticMeshComponent* Comp, const FString& PropKey) const
{
	if (!Comp) return;
	const FString KeyLower = PropKey.ToLower();

	const bool bPropWood =
		KeyLower.Contains(TEXT("crate")) || KeyLower.Contains(TEXT("barrel")) || KeyLower.Contains(TEXT("chest")) ||
		KeyLower.Contains(TEXT("book")) || KeyLower.Contains(TEXT("table")) || KeyLower.Contains(TEXT("bench")) ||
		KeyLower.Contains(TEXT("door")) || KeyLower.Contains(TEXT("sign")) || KeyLower.Contains(TEXT("counter")) ||
		KeyLower.Contains(TEXT("bed")) || KeyLower.Contains(TEXT("wagon")) || KeyLower.Contains(TEXT("fence")) ||
		KeyLower.Contains(TEXT("rack")) || KeyLower.Contains(TEXT("camp"));
	const bool bPropDark = KeyLower.Contains(TEXT("obsidian")) || KeyLower.Contains(TEXT("void"));

	const int32 NumMats = Comp->GetNumMaterials();
	for (int32 Idx = 0; Idx < NumMats; ++Idx)
	{
		UMaterialInterface* Mat = Comp->GetMaterial(Idx);
		const FString MatLower = Mat ? Mat->GetName().ToLower() : TEXT("");

		// Preserve intentional emissive, water/glass, or foliage/crystal shaders
		if (MatLower.Contains(TEXT("lava")) || MatLower.Contains(TEXT("rune")) || MatLower.Contains(TEXT("crystal")) ||
			MatLower.Contains(TEXT("techcyan")) || MatLower.Contains(TEXT("water")) || MatLower.Contains(TEXT("glass")) ||
			MatLower.Contains(TEXT("foliage")) || MatLower.Contains(TEXT("pine")) || MatLower.Contains(TEXT("palm")) ||
			MatLower.Contains(TEXT("moss")) || MatLower.Contains(TEXT("berry")) || MatLower.Contains(TEXT("coral")))
		{
			continue;
		}

		const bool bNeedsPbrFallback =
			!Mat ||
			MatLower.Contains(TEXT("worldgrid")) ||
			MatLower.Contains(TEXT("defaultmaterial")) ||
			MatLower.StartsWith(TEXT("material")) ||
			MatLower.StartsWith(TEXT("mat")) ||
			MatLower.Contains(TEXT("lambert")) ||
			MatLower.Contains(TEXT("phong")) ||
			MatLower.Contains(TEXT("white")) ||
			MatLower.Contains(TEXT("stone")) ||
			MatLower.Contains(TEXT("bone")) ||
			MatLower.Contains(TEXT("wood")) ||
			MatLower.Contains(TEXT("bark")) ||
			MatLower.Contains(TEXT("cloth")) ||
			MatLower.Contains(TEXT("parchment")) ||
			MatLower.Contains(TEXT("straw")) ||
			MatLower.Contains(TEXT("sand")) ||
			MatLower.Contains(TEXT("obsidian"));

		if (bNeedsPbrFallback)
		{
			UMaterialInterface* ReplacementMat = nullptr;
			if (MatLower.Contains(TEXT("wood")) || MatLower.Contains(TEXT("bark")) || (bPropWood && !MatLower.Contains(TEXT("stone"))))
			{
				ReplacementMat = TavernFloorMaterial ? TavernFloorMaterial : (DefaultCryptWallMaterial ? DefaultCryptWallMaterial : DefaultDarkFloorMaterial);
			}
			else if (MatLower.Contains(TEXT("obsidian")) || bPropDark)
			{
				ReplacementMat = AbyssFloorMaterial ? AbyssFloorMaterial : (DefaultDarkFloorMaterial ? DefaultDarkFloorMaterial : DefaultCryptWallMaterial);
			}
			else
			{
				ReplacementMat = DefaultCryptWallMaterial ? DefaultCryptWallMaterial : DefaultDarkFloorMaterial;
			}
			if (ReplacementMat)
			{
				Comp->SetMaterial(Idx, ReplacementMat);
			}
		}
	}
}

void AIWSceneBuilderActor::ClearScene()
{
	FloorISM->ClearInstances();
	WallISM->ClearInstances();
	if (ReachableTilesISM) ReachableTilesISM->ClearInstances();
	if (PathDotsISM) PathDotsISM->ClearInstances();
	if (RangeOverlayISM) RangeOverlayISM->ClearInstances();
	if (AoEPreviewISM) AoEPreviewISM->ClearInstances();
	EntityRoots.Empty();
	EntityOwnedComponents.Empty();
	DynamicSurfaceComponents.Empty();
	DynamicInteractableComponents.Empty();
	DynamicExitComponents.Empty();
	ActiveLocomotions.Empty();
	EntityAnimStates.Empty();
	FlickerLights.Empty();
	FloatingTexts.Empty();
	ActiveVfxItems.Empty();
	OverheadLabels.Empty();
	HoverTileComp->SetVisibility(false);
	SelectionRingComp->SetVisibility(false);

	for (UActorComponent* Comp : SpawnedComponents)
	{
		if (IsValid(Comp))
		{
			Comp->DestroyComponent();
		}
	}
	SpawnedComponents.Empty();

	for (AActor* Actor : SpawnedActors)
	{
		if (IsValid(Actor))
		{
			Actor->Destroy();
		}
	}
	SpawnedActors.Empty();
}

void AIWSceneBuilderActor::BuildFromBlueprint(const FIWSceneBlueprint& Blueprint, const TArray<FIWEntity>& Entities)
{
	ClearScene();
	CachedBlueprint = Blueprint;
	CachedEntities = Entities;

	const FIWThemeAssetRow* ThemeRow = nullptr;
	if (ThemeDataTable && !Blueprint.Theme.IsEmpty())
	{
		ThemeRow = ThemeDataTable->FindRow<FIWThemeAssetRow>(FName(*Blueprint.Theme), TEXT("ThemeLookup"));
	}

	SpawnFloorGrid(Blueprint, ThemeRow);
	SpawnObstacles(Blueprint);
	SpawnInteractables(Blueprint);
	SpawnSurfaces(Blueprint);
	SpawnExits(Blueprint);
	SpawnLights(Blueprint);
	ApplySceneAtmosphere(Blueprint);
	SpawnEntities(Blueprint, Entities);
	UpdateSelectionRing(ActiveSelectedHeroId);

	UE_LOG(LogInfinityWorld, Log, TEXT("Built UE5 scene '%s' (%dx%d, theme=%s, obstacles=%d, interactables=%d, entities=%d)"),
		*Blueprint.Name, Blueprint.Width, Blueprint.Depth, *Blueprint.Theme, Blueprint.Obstacles.Num(), Blueprint.Interactables.Num(), Entities.Num());
}

void AIWSceneBuilderActor::SpawnFloorGrid(const FIWSceneBlueprint& Blueprint, const FIWThemeAssetRow* ThemeRow)
{
	UStaticMesh* FloorMesh = FallbackCubeMesh;
	UMaterialInterface* GroundMat = ResolveBiomeFloorMaterial(Blueprint.Theme);
	if (ThemeRow)
	{
		if (!ThemeRow->FloorMesh.IsNull())
		{
			if (UStaticMesh* Loaded = ThemeRow->FloorMesh.LoadSynchronous())
			{
				FloorMesh = Loaded;
			}
		}
		if (!ThemeRow->GroundMaterial.IsNull())
		{
			if (UMaterialInterface* LoadedMat = ThemeRow->GroundMaterial.LoadSynchronous())
			{
				GroundMat = LoadedMat;
			}
		}
	}
	if (!FloorMesh) return;

	FloorISM->SetStaticMesh(FloorMesh);
	if (GroundMat) FloorISM->SetMaterial(0, GroundMat);

	const float TileScaleXY = (CellSizeCm * 0.996f) / 100.0f;
	for (int32 Z = 0; Z < Blueprint.Depth; ++Z)
	{
		for (int32 X = 0; X < Blueprint.Width; ++X)
		{
			const int32 Elev = GetElevationAt(Blueprint, X, Z);
			const float ThicknessCm = 30.0f + FMath::Max(0, Elev) * ElevationStepCm;
			const FVector Pos = CellToWorld(static_cast<float>(X), static_cast<float>(Z), static_cast<float>(Elev));
			const FTransform TileXf(
				FRotator::ZeroRotator,
				FVector(Pos.X, Pos.Y, Pos.Z - ThicknessCm * 0.5f),
				FVector(TileScaleXY, TileScaleXY, ThicknessCm / 100.0f));
			FloorISM->AddInstance(TileXf);
		}
	}
}

void AIWSceneBuilderActor::SpawnObstacles(const FIWSceneBlueprint& Blueprint)
{
	if (FallbackCubeMesh)
	{
		WallISM->SetStaticMesh(FallbackCubeMesh);
		if (DefaultCryptWallMaterial) WallISM->SetMaterial(0, DefaultCryptWallMaterial);
		else if (DefaultDarkFloorMaterial) WallISM->SetMaterial(0, DefaultDarkFloorMaterial);
	}

	for (const FIWObstacle& Obs : Blueprint.Obstacles)
	{
		UStaticMesh* MeshToUse = FallbackCubeMesh;
		float ScaleMult = 1.0f;
		float ZOffset = 0.0f;

		if (ObstacleDataTable && !Obs.Type.IsEmpty())
		{
			if (const FIWObstacleAssetRow* Row = ObstacleDataTable->FindRow<FIWObstacleAssetRow>(FName(*Obs.Type), TEXT("ObstacleLookup")))
			{
				if (!Row->StaticMesh.IsNull())
				{
					if (UStaticMesh* Loaded = Row->StaticMesh.LoadSynchronous())
					{
						MeshToUse = Loaded;
					}
				}
				ScaleMult = Row->ScaleMultiplier;
				ZOffset = Row->ZOffsetCm;
			}
		}

		if (MeshToUse == FallbackCubeMesh)
		{
			const FString Lower = Obs.Type.ToLower();
			if (Lower != TEXT("wall"))
			{
				const FString DirectPropPath = FString::Printf(TEXT("/Game/InfinityWorld/LegacyBlenderKit/props/prop_%s.prop_%s"), *Lower, *Lower);
				if (UStaticMesh* DirectMesh = Cast<UStaticMesh>(StaticLoadObject(UStaticMesh::StaticClass(), nullptr, *DirectPropPath)))
				{
					MeshToUse = DirectMesh;
				}
			}

			if (MeshToUse == FallbackCubeMesh && Lower != TEXT("wall"))
			{
				FString LegacyAssetName;
				if (Lower.Contains(TEXT("pillar")) || Lower.Contains(TEXT("column")) || Lower.Contains(TEXT("monolith"))) LegacyAssetName = TEXT("prop_pillar_gothic");
				else if (Lower.Contains(TEXT("crate")) || Lower.Contains(TEXT("box"))) LegacyAssetName = TEXT("prop_crate");
				else if (Lower.Contains(TEXT("barrel")) || Lower.Contains(TEXT("cask"))) LegacyAssetName = TEXT("prop_barrel");
				else if (Lower.Contains(TEXT("rock")) || Lower.Contains(TEXT("boulder")) || Lower.Contains(TEXT("crag")) || Lower.Contains(TEXT("stalag"))) LegacyAssetName = TEXT("prop_rock_crag");
				else if (Lower.Contains(TEXT("pine"))) LegacyAssetName = TEXT("prop_tree_pine");
				else if (Lower.Contains(TEXT("palm"))) LegacyAssetName = TEXT("prop_tree_palm");
				else if (Lower.Contains(TEXT("dead")) || Lower.Contains(TEXT("root"))) LegacyAssetName = TEXT("prop_tree_dead");
				else if (Lower.Contains(TEXT("tree"))) LegacyAssetName = TEXT("prop_tree_oak");
				else if (Lower.Contains(TEXT("book")) || Lower.Contains(TEXT("shelf"))) LegacyAssetName = TEXT("prop_bookshelf");
				else if (Lower.Contains(TEXT("sarcophag")) || Lower.Contains(TEXT("tomb"))) LegacyAssetName = TEXT("prop_sarcophagus");
				else if (Lower.Contains(TEXT("bone")) || Lower.Contains(TEXT("skull"))) LegacyAssetName = TEXT("prop_bone_pile");
				else if (Lower.Contains(TEXT("coffin"))) LegacyAssetName = TEXT("prop_coffin");
				else if (Lower.Contains(TEXT("arch"))) LegacyAssetName = TEXT("prop_archway");
				else if (Lower.Contains(TEXT("banner"))) LegacyAssetName = TEXT("prop_banner");
				else if (Lower.Contains(TEXT("counter"))) LegacyAssetName = TEXT("prop_bar_counter");
				else if (Lower.Contains(TEXT("table")) || Lower.Contains(TEXT("desk"))) LegacyAssetName = TEXT("prop_table");
				else if (Lower.Contains(TEXT("anvil"))) LegacyAssetName = TEXT("prop_blacksmith_anvil");
				else if (Lower.Contains(TEXT("fountain"))) LegacyAssetName = TEXT("prop_blood_fountain");
				else if (Lower.Contains(TEXT("throne"))) LegacyAssetName = TEXT("prop_royal_throne");
				else if (Lower.Contains(TEXT("candelabra")) || Lower.Contains(TEXT("chandelier"))) LegacyAssetName = TEXT("prop_gothic_candelabra");
				else if (Lower.Contains(TEXT("gargoyle"))) LegacyAssetName = TEXT("prop_statue_gargoyle");
				else if (Lower.Contains(TEXT("statue"))) LegacyAssetName = TEXT("prop_statue");
				else if (Lower.Contains(TEXT("armor"))) LegacyAssetName = TEXT("prop_suit_of_armor");
				else if (Lower.Contains(TEXT("cage")) || Lower.Contains(TEXT("gibbet"))) LegacyAssetName = TEXT("prop_soul_cage");
				else if (Lower.Contains(TEXT("portcullis")) || Lower.Contains(TEXT("prison"))) LegacyAssetName = TEXT("prop_iron_portcullis");
				else if (Lower.Contains(TEXT("crystal"))) LegacyAssetName = TEXT("prop_crystal");
				else if (Lower.Contains(TEXT("mushroom")) || Lower.Contains(TEXT("spore"))) LegacyAssetName = TEXT("prop_mushroom");
				else if (Lower.Contains(TEXT("cauldron")) || Lower.Contains(TEXT("alchemy"))) LegacyAssetName = TEXT("prop_witch_cauldron");
				else if (Lower.Contains(TEXT("circle")) || Lower.Contains(TEXT("rune"))) LegacyAssetName = TEXT("prop_arcane_circle");
				else if (Lower.Contains(TEXT("bed"))) LegacyAssetName = TEXT("prop_bed");
				else if (Lower.Contains(TEXT("tent"))) LegacyAssetName = TEXT("prop_tent");
				else if (Lower.Contains(TEXT("wagon")) || Lower.Contains(TEXT("cart"))) LegacyAssetName = TEXT("prop_merchant_wagon");
				else if (Lower.Contains(TEXT("cannon")) || Lower.Contains(TEXT("ballista"))) LegacyAssetName = TEXT("prop_cannon");
				else if (Lower.Contains(TEXT("fence")) || Lower.Contains(TEXT("barricade"))) LegacyAssetName = TEXT("prop_split_rail_fence");
				else if (Lower.Contains(TEXT("rubble")) || Lower.Contains(TEXT("collapsed"))) LegacyAssetName = TEXT("prop_rubble");
				else if (Lower.Contains(TEXT("obelisk"))) LegacyAssetName = TEXT("prop_obelisk");
				else if (Lower.Contains(TEXT("rack"))) LegacyAssetName = TEXT("prop_weapon_rack");

				if (!LegacyAssetName.IsEmpty())
				{
					const FString AssetPath = FString::Printf(TEXT("/Game/InfinityWorld/LegacyBlenderKit/props/%s.%s"), *LegacyAssetName, *LegacyAssetName);
					if (UStaticMesh* LegacyMesh = Cast<UStaticMesh>(StaticLoadObject(UStaticMesh::StaticClass(), nullptr, *AssetPath)))
					{
						MeshToUse = LegacyMesh;
					}
				}
			}
		}

		if (!MeshToUse) continue;

		const int32 Elev = GetElevationAt(Blueprint, Obs.X, Obs.Z);
		const float CenterX = static_cast<float>(Obs.X) + FMath::Max(1, Obs.W) * 0.5f - 0.5f;
		const float CenterZ = static_cast<float>(Obs.Z) + FMath::Max(1, Obs.D) * 0.5f - 0.5f;
		const FVector BasePos = CellToWorld(CenterX, CenterZ, static_cast<float>(Elev));
		const float HeightCm = FMath::Max(0.25f, Obs.H) * 100.0f * ScaleMult;

		if (MeshToUse == FallbackCubeMesh)
		{
			const FTransform WallXf(
				FRotator(0.0f, Obs.Rot, 0.0f),
				FVector(BasePos.X, BasePos.Y, BasePos.Z + HeightCm * 0.5f + ZOffset),
				FVector(
					(FMath::Max(1, Obs.W) * CellSizeCm * 0.94f) / 100.0f,
					(FMath::Max(1, Obs.D) * CellSizeCm * 0.94f) / 100.0f,
					HeightCm / 100.0f));
			WallISM->AddInstance(WallXf);
		}
		else
		{
			const FVector Ext = MeshToUse->GetBounds().BoxExtent * 2.0f;
			const float MaxDim = FMath::Max3(Ext.X, Ext.Y, Ext.Z);
			float FinalScale = ScaleMult;
			if (MaxDim > 1.0f && MaxDim * FinalScale > 380.0f)
			{
				FinalScale = 240.0f / MaxDim;
			}
			UStaticMeshComponent* ObsComp = NewObject<UStaticMeshComponent>(this);
			ObsComp->SetStaticMesh(MeshToUse);
			ObsComp->SetupAttachment(SceneRoot);
			ObsComp->RegisterComponent();
			ObsComp->SetRelativeLocation(FVector(BasePos.X, BasePos.Y, BasePos.Z + ZOffset));
			ObsComp->SetRelativeScale3D(FVector(FinalScale));
			ObsComp->SetRelativeRotation(FRotator(0.0f, Obs.Rot, 0.0f));
			ApplyPropFallbackMaterials(ObsComp, Obs.Type);
			SpawnedComponents.Add(ObsComp);
		}
	}
}

void AIWSceneBuilderActor::SpawnInteractables(const FIWSceneBlueprint& Blueprint)
{
	for (const FIWInteractable& Item : Blueprint.Interactables)
	{
		if (Item.bHidden) continue;

		const FString Lower = Item.Type.ToLower();
		UStaticMesh* MeshToUse = FallbackCubeMesh;
		{
			const FString DirectItPath = FString::Printf(TEXT("/Game/InfinityWorld/LegacyBlenderKit/props/it_%s.it_%s"), *Lower, *Lower);
			if (UStaticMesh* DirectIt = Cast<UStaticMesh>(StaticLoadObject(UStaticMesh::StaticClass(), nullptr, *DirectItPath)))
			{
				MeshToUse = DirectIt;
			}
		}

		FString AssetName;
		if (MeshToUse == FallbackCubeMesh)
		{
			if (Lower.Contains(TEXT("chest")) || Lower.Contains(TEXT("sarcophag"))) AssetName = TEXT("it_chest_base");
			else if (Lower.Contains(TEXT("brazier")) || Lower.Contains(TEXT("torch"))) AssetName = TEXT("it_brazier");
			else if (Lower.Contains(TEXT("altar")) || Lower.Contains(TEXT("shrine"))) AssetName = TEXT("it_altar");
			else if (Lower.Contains(TEXT("camp")) || Lower.Contains(TEXT("fire"))) AssetName = TEXT("it_campfire");
			else if (Lower.Contains(TEXT("door")) || Lower.Contains(TEXT("gate")) || Lower.Contains(TEXT("bridge"))) AssetName = TEXT("it_door_frame");
			else if (Lower.Contains(TEXT("portal")) || Lower.Contains(TEXT("rift"))) AssetName = TEXT("it_portal_arch");
			else if (Lower.Contains(TEXT("well")) || Lower.Contains(TEXT("fountain"))) AssetName = TEXT("it_well");
			else if (Lower.Contains(TEXT("book")) || Lower.Contains(TEXT("pedestal"))) AssetName = TEXT("it_bookstand");
			else if (Lower.Contains(TEXT("lever")) || Lower.Contains(TEXT("switch")) || Lower.Contains(TEXT("valve"))) AssetName = TEXT("it_lever_base");
			else if (Lower.Contains(TEXT("beacon")) || Lower.Contains(TEXT("crystal")) || Lower.Contains(TEXT("prism")) || Lower.Contains(TEXT("mine"))) AssetName = TEXT("it_crystal_beacon");
			else if (Lower.Contains(TEXT("sign"))) AssetName = TEXT("it_sign");
			else if (Lower.Contains(TEXT("pillar")) || Lower.Contains(TEXT("rune"))) AssetName = TEXT("prop_ancient_menhir");
			else if (Lower.Contains(TEXT("trap")) || Lower.Contains(TEXT("plate")) || Lower.Contains(TEXT("wire"))) AssetName = TEXT("prop_spike_grate");
			else if (Lower.Contains(TEXT("corpse"))) AssetName = TEXT("prop_bone_pile");
			else if (Lower.Contains(TEXT("ballista"))) AssetName = TEXT("prop_cannon");
			else if (Lower.Contains(TEXT("bell")) || Lower.Contains(TEXT("chandelier"))) AssetName = TEXT("prop_gothic_candelabra");
		}

		if (MeshToUse == FallbackCubeMesh && !AssetName.IsEmpty())
		{
			const FString AssetPath = FString::Printf(TEXT("/Game/InfinityWorld/LegacyBlenderKit/props/%s.%s"), *AssetName, *AssetName);
			if (UStaticMesh* Loaded = Cast<UStaticMesh>(StaticLoadObject(UStaticMesh::StaticClass(), nullptr, *AssetPath)))
			{
				MeshToUse = Loaded;
			}
		}
		if (!MeshToUse) continue;

		const int32 Elev = GetElevationAt(Blueprint, Item.X, Item.Z);
		const FVector Pos = CellToWorld(static_cast<float>(Item.X), static_cast<float>(Item.Z), static_cast<float>(Elev));

		UStaticMeshComponent* Comp = NewObject<UStaticMeshComponent>(this);
		Comp->SetStaticMesh(MeshToUse);
		Comp->SetupAttachment(SceneRoot);
		Comp->RegisterComponent();

		if (MeshToUse == FallbackCubeMesh)
		{
			if (DefaultCryptWallMaterial) Comp->SetMaterial(0, DefaultCryptWallMaterial);
			Comp->SetRelativeLocation(Pos + FVector(0.0f, 0.0f, 40.0f));
			Comp->SetRelativeScale3D(FVector(0.65f, 0.65f, 0.8f));
		}
		else
		{
			const FVector Ext = MeshToUse->GetBounds().BoxExtent * 2.0f;
			const float MaxDim = FMath::Max3(Ext.X, Ext.Y, Ext.Z);
			float ItemScale = 1.0f;
			if (MaxDim > 380.0f)
			{
				ItemScale = 240.0f / MaxDim;
			}
			Comp->SetRelativeLocation(Pos);
			Comp->SetRelativeScale3D(FVector(ItemScale));
		}
		Comp->SetRelativeRotation(FRotator(0.0f, Item.Rot, 0.0f));
		ApplyPropFallbackMaterials(Comp, Item.Type);
		SpawnedComponents.Add(Comp);
		DynamicInteractableComponents.Add(Comp);

		// Add warm firelight above braziers/campfires for immediate BG3 dungeon atmosphere
		if (Lower.Contains(TEXT("brazier")) || Lower.Contains(TEXT("camp")) || Lower.Contains(TEXT("torch")))
		{
			UPointLightComponent* FireLight = NewObject<UPointLightComponent>(this);
			FireLight->SetMobility(EComponentMobility::Movable);
			FireLight->SetCastShadows(false);
			FireLight->SetupAttachment(SceneRoot);
			FireLight->RegisterComponent();
			FireLight->SetRelativeLocation(Pos + FVector(0.0f, 0.0f, 170.0f));
			FireLight->SetLightColor(FLinearColor(1.0f, 0.56f, 0.18f));
			FireLight->SetIntensityUnits(ELightUnits::Lumens);
			FireLight->SetIntensity(1600.0f);
			FireLight->SetAttenuationRadius(850.0f);
			SpawnedComponents.Add(FireLight);
			DynamicInteractableComponents.Add(FireLight);
			FIWFlickerLight FL;
			FL.LightComp = FireLight;
			FL.BaseIntensity = 1600.0f;
			FL.Phase = static_cast<float>((GetTypeHash(Item.Type) + Item.X * 17 + Item.Z * 31) % 628) * 0.01f;
			FlickerLights.Add(FL);
		}
	}
}

FLinearColor AIWSceneBuilderActor::ResolveSurfaceColor(const FString& SurfaceType, bool& bOutEmitLight)
{
	const FString T = SurfaceType.ToLower();
	bOutEmitLight = false;
	if (T.Contains(TEXT("fire")) || T.Contains(TEXT("lava")) || T.Contains(TEXT("ember")))
	{
		bOutEmitLight = true;
		return FLinearColor(1.0f, 0.32f, 0.06f, 1.0f);
	}
	if (T.Contains(TEXT("poison")) || T.Contains(TEXT("acid")) || T.Contains(TEXT("bile")))
	{
		return FLinearColor(0.35f, 0.92f, 0.16f, 1.0f);
	}
	if (T.Contains(TEXT("ice")) || T.Contains(TEXT("frost")))
	{
		return FLinearColor(0.45f, 0.85f, 1.0f, 1.0f);
	}
	if (T.Contains(TEXT("water")) || T.Contains(TEXT("electri")))
	{
		return FLinearColor(0.18f, 0.56f, 0.98f, 1.0f);
	}
	if (T.Contains(TEXT("blood")))
	{
		return FLinearColor(0.62f, 0.04f, 0.05f, 1.0f);
	}
	if (T.Contains(TEXT("oil")) || T.Contains(TEXT("grease")))
	{
		return FLinearColor(0.32f, 0.22f, 0.08f, 1.0f);
	}
	if (T.Contains(TEXT("arcane")) || T.Contains(TEXT("void")) || T.Contains(TEXT("rift")))
	{
		bOutEmitLight = true;
		return FLinearColor(0.65f, 0.28f, 1.0f, 1.0f);
	}
	return FLinearColor(0.95f, 0.78f, 0.25f, 1.0f);
}

void AIWSceneBuilderActor::SpawnSurfaces(const FIWSceneBlueprint& Blueprint)
{
	for (const FIWSurfaceTile& Surf : Blueprint.Surfaces)
	{
		const int32 Elev = GetElevationAt(Blueprint, Surf.X, Surf.Z);
		const FVector LocalPos = CellToWorld(static_cast<float>(Surf.X), static_cast<float>(Surf.Z), static_cast<float>(Elev)) + FVector(0.0f, 0.0f, 3.0f);

		bool bSpawnedVfx = false;
		if (SurfaceVFXDataTable)
		{
			if (const FIWSurfaceVFXRow* Row = SurfaceVFXDataTable->FindRow<FIWSurfaceVFXRow>(FName(*Surf.Type), TEXT("SurfaceLookup")))
			{
				if (!Row->NiagaraSystem.IsNull())
				{
					if (UNiagaraSystem* System = Row->NiagaraSystem.LoadSynchronous())
					{
						const FVector WorldPos = GetActorTransform().TransformPosition(LocalPos);
						if (UNiagaraComponent* NiagaraComp = UNiagaraFunctionLibrary::SpawnSystemAtLocation(GetWorld(), System, WorldPos))
						{
							SpawnedComponents.Add(NiagaraComp);
							DynamicSurfaceComponents.Add(NiagaraComp);
							bSpawnedVfx = true;
						}
					}
				}
			}
		}

		if (!bSpawnedVfx && FallbackCubeMesh)
		{
			bool bEmitLight = false;
			const FLinearColor SurfColor = ResolveSurfaceColor(Surf.Type, bEmitLight);
			UStaticMeshComponent* TileMarker = NewObject<UStaticMeshComponent>(this);
			TileMarker->SetStaticMesh(FallbackCubeMesh);
			UMaterialInterface* BaseVfxMat = DynamicVfxMaterial ? DynamicVfxMaterial : DefaultHoverGlowMaterial;
			if (BaseVfxMat)
			{
				if (UMaterialInstanceDynamic* DynMat = UMaterialInstanceDynamic::Create(BaseVfxMat, TileMarker))
				{
					DynMat->SetVectorParameterValue(TEXT("TintColor"), SurfColor);
					DynMat->SetScalarParameterValue(TEXT("EmissiveStrength"), bEmitLight ? 3.2f : 1.3f);
					TileMarker->SetMaterial(0, DynMat);
				}
				else
				{
					TileMarker->SetMaterial(0, BaseVfxMat);
				}
			}
			TileMarker->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			TileMarker->SetupAttachment(SceneRoot);
			TileMarker->RegisterComponent();
			TileMarker->SetRelativeLocation(LocalPos);
			TileMarker->SetRelativeScale3D(FVector(1.38f, 1.38f, 0.03f));
			SpawnedComponents.Add(TileMarker);
			DynamicSurfaceComponents.Add(TileMarker);

			if (bEmitLight && FlickerLights.Num() < 16)
			{
				UPointLightComponent* SurfLight = NewObject<UPointLightComponent>(this);
				SurfLight->SetMobility(EComponentMobility::Movable);
				SurfLight->SetCastShadows(false);
				SurfLight->SetupAttachment(SceneRoot);
				SurfLight->RegisterComponent();
				SurfLight->SetRelativeLocation(LocalPos + FVector(0.0f, 0.0f, 55.0f));
				SurfLight->SetLightColor(SurfColor);
				SurfLight->SetIntensityUnits(ELightUnits::Lumens);
				SurfLight->SetIntensity(850.0f);
				SurfLight->SetAttenuationRadius(360.0f);
				SpawnedComponents.Add(SurfLight);
				DynamicSurfaceComponents.Add(SurfLight);
				FIWFlickerLight FL;
				FL.LightComp = SurfLight;
				FL.BaseIntensity = 850.0f;
				FL.Phase = static_cast<float>((Surf.X * 19 + Surf.Z * 37) % 628) * 0.01f;
				FlickerLights.Add(FL);
			}
		}
	}
}

bool AIWSceneBuilderActor::IsPlaceholderExitTarget(const FString& Dest)
{
	const FString T = Dest.TrimStartAndEnd().ToLower();
	if (T.IsEmpty()) return true;
	return T == TEXT("previous_location") ||
		T.Contains(TEXT("back the way")) ||
		T.Contains(TEXT("the way you came")) ||
		T.Contains(TEXT("deeper into the unknown")) ||
		T.Contains(TEXT("somewhere unknown"));
}

void AIWSceneBuilderActor::SpawnExits(const FIWSceneBlueprint& Blueprint)
{
	if (Blueprint.Exits.Num() == 0) return;

	UStaticMesh* ArchMesh = Cast<UStaticMesh>(StaticLoadObject(
		UStaticMesh::StaticClass(),
		nullptr,
		TEXT("/Game/InfinityWorld/LegacyBlenderKit/props/prop_archway.prop_archway")));
	UMaterialInterface* BaseVfxMat = DynamicVfxMaterial ? DynamicVfxMaterial : DefaultHoverGlowMaterial;

	for (const FIWExit& Exit : Blueprint.Exits)
	{
		const int32 Elev = GetElevationAt(Blueprint, Exit.X, Exit.Z);
		const FVector BasePos = CellToWorld(static_cast<float>(Exit.X), static_cast<float>(Exit.Z), static_cast<float>(Elev));
		const FLinearColor PortalColor = Exit.bLocked
			? FLinearColor(0.95f, 0.40f, 0.16f, 1.0f)
			: FLinearColor(0.22f, 0.92f, 0.78f, 1.0f);

		if (ArchMesh)
		{
			const FVector Ext = ArchMesh->GetBounds().BoxExtent * 2.0f;
			const float MaxDim = FMath::Max3(Ext.X, Ext.Y, Ext.Z);
			float ArchScale = 0.95f;
			if (MaxDim * ArchScale > 380.0f)
			{
				ArchScale = 280.0f / MaxDim;
			}
			UStaticMeshComponent* ArchComp = NewObject<UStaticMeshComponent>(this);
			ArchComp->SetStaticMesh(ArchMesh);
			ArchComp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			ArchComp->SetupAttachment(SceneRoot);
			ArchComp->RegisterComponent();
			ArchComp->SetRelativeLocation(BasePos + FVector(0.0f, 0.0f, 4.0f));
			ArchComp->SetRelativeScale3D(FVector(ArchScale));
			ApplyPropFallbackMaterials(ArchComp, TEXT("archway"));
			SpawnedComponents.Add(ArchComp);
			DynamicExitComponents.Add(ArchComp);
		}

		// Threshold rune pad
		if (UStaticMesh* PadMesh = FallbackCylinderMesh ? FallbackCylinderMesh : FallbackCubeMesh)
		{
			UStaticMeshComponent* PadComp = NewObject<UStaticMeshComponent>(this);
			PadComp->SetStaticMesh(PadMesh);
			PadComp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			PadComp->SetCastShadow(false);
			PadComp->SetupAttachment(SceneRoot);
			PadComp->RegisterComponent();
			PadComp->SetRelativeLocation(BasePos + FVector(0.0f, 0.0f, 5.0f));
			PadComp->SetRelativeScale3D(FVector(1.32f, 1.32f, 0.04f));
			if (BaseVfxMat)
			{
				if (UMaterialInstanceDynamic* DynMat = UMaterialInstanceDynamic::Create(BaseVfxMat, PadComp))
				{
					DynMat->SetVectorParameterValue(TEXT("TintColor"), PortalColor);
					DynMat->SetScalarParameterValue(TEXT("EmissiveStrength"), Exit.bLocked ? 2.2f : 3.8f);
					PadComp->SetMaterial(0, DynMat);
				}
				else
				{
					PadComp->SetMaterial(0, BaseVfxMat);
				}
			}
			SpawnedComponents.Add(PadComp);
			DynamicExitComponents.Add(PadComp);
		}

		// Shimmering portal veil
		if (FallbackCubeMesh)
		{
			UStaticMeshComponent* VeilComp = NewObject<UStaticMeshComponent>(this);
			VeilComp->SetStaticMesh(FallbackCubeMesh);
			VeilComp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			VeilComp->SetCastShadow(false);
			VeilComp->SetupAttachment(SceneRoot);
			VeilComp->RegisterComponent();
			VeilComp->SetRelativeLocation(BasePos + FVector(0.0f, 0.0f, 108.0f));
			VeilComp->SetRelativeScale3D(FVector(1.05f, 0.06f, 2.0f));
			if (BaseVfxMat)
			{
				if (UMaterialInstanceDynamic* DynMat = UMaterialInstanceDynamic::Create(BaseVfxMat, VeilComp))
				{
					DynMat->SetVectorParameterValue(TEXT("TintColor"), PortalColor);
					DynMat->SetScalarParameterValue(TEXT("EmissiveStrength"), Exit.bLocked ? 1.5f : 3.0f);
					VeilComp->SetMaterial(0, DynMat);
				}
				else
				{
					VeilComp->SetMaterial(0, BaseVfxMat);
				}
			}
			SpawnedComponents.Add(VeilComp);
			DynamicExitComponents.Add(VeilComp);
		}

		// Portal beacon light
		UPointLightComponent* PortalLight = NewObject<UPointLightComponent>(this);
		PortalLight->SetMobility(EComponentMobility::Movable);
		PortalLight->SetCastShadows(false);
		PortalLight->SetupAttachment(SceneRoot);
		PortalLight->RegisterComponent();
		PortalLight->SetRelativeLocation(BasePos + FVector(0.0f, 0.0f, 155.0f));
		PortalLight->SetLightColor(PortalColor);
		PortalLight->SetIntensityUnits(ELightUnits::Lumens);
		PortalLight->SetIntensity(1250.0f);
		PortalLight->SetAttenuationRadius(450.0f);
		SpawnedComponents.Add(PortalLight);
		DynamicExitComponents.Add(PortalLight);

		if (FlickerLights.Num() < 20)
		{
			FIWFlickerLight FL;
			FL.LightComp = PortalLight;
			FL.BaseIntensity = 1250.0f;
			FL.Phase = static_cast<float>((Exit.X * 29 + Exit.Z * 41) % 628) * 0.01f;
			FlickerLights.Add(FL);
		}

		// Overhead portal label (suppress internal placeholder target names like previous_location)
		UTextRenderComponent* LabelComp = NewObject<UTextRenderComponent>(this);
		LabelComp->SetupAttachment(SceneRoot);
		LabelComp->RegisterComponent();
		LabelComp->SetRelativeLocation(BasePos + FVector(0.0f, 0.0f, 245.0f));
		LabelComp->SetHorizontalAlignment(EHTA_Center);
		LabelComp->SetVerticalAlignment(EVRTA_TextCenter);
		LabelComp->SetWorldSize(21.0f);
		LabelComp->SetCastShadow(false);
		UMaterialInterface* ExitTextMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/EngineMaterials/UnlitText.UnlitText"));
		if (!ExitTextMat) ExitTextMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/EngineMaterials/DefaultTextMaterialTranslucent.DefaultTextMaterialTranslucent"));
		if (ExitTextMat) LabelComp->SetTextMaterial(ExitTextMat);
		const FString ExitTitle = Exit.Label.IsEmpty() ? TEXT("Passage") : Exit.Label;
		const FString LabelText = IsPlaceholderExitTarget(Exit.LeadsTo)
			? FString::Printf(TEXT("%s %s"), Exit.bLocked ? TEXT("[LOCKED]") : TEXT("[EXIT]"), *ExitTitle)
			: FString::Printf(TEXT("%s %s\n-> %s"), Exit.bLocked ? TEXT("[LOCKED]") : TEXT("[EXIT]"), *ExitTitle, *Exit.LeadsTo);
		LabelComp->SetText(FText::FromString(LabelText));
		LabelComp->SetTextRenderColor(Exit.bLocked ? FColor(245, 165, 95) : FColor(115, 245, 225));
		SpawnedComponents.Add(LabelComp);
		DynamicExitComponents.Add(LabelComp);
		OverheadLabels.Add(LabelComp);
	}
}

void AIWSceneBuilderActor::ApplySceneAtmosphere(const FIWSceneBlueprint& Blueprint)
{
	UWorld* World = GetWorld();
	if (!World) return;

	const FString ThemeLower = Blueprint.Theme.ToLower();
	const FString TimeLower = Blueprint.Ambient.TimeOfDay.ToLower();
	const FString FogLower = Blueprint.Ambient.FogLevel.ToLower();

	// Resolve sun / moonlight color & intensity from blueprint ambient
	FLinearColor SunColor = ParseHexColor(Blueprint.Ambient.SunColor, FLinearColor(0.75f, 0.82f, 1.0f));
	float SunLux = FMath::Clamp(Blueprint.Ambient.SunIntensity * 2.2f, 0.6f, 6.5f);
	FRotator SunRot(-48.0f, -35.0f, 0.0f);

	if (TimeLower.Contains(TEXT("night")) || TimeLower.Contains(TEXT("midnight")) || ThemeLower.Contains(TEXT("crypt")) || ThemeLower.Contains(TEXT("abyss")))
	{
		SunColor = ParseHexColor(Blueprint.Ambient.SunColor, FLinearColor(0.45f, 0.58f, 0.92f));
		SunLux = FMath::Clamp(Blueprint.Ambient.SunIntensity * 1.35f, 0.5f, 3.0f);
		SunRot = FRotator(-56.0f, 25.0f, 0.0f);
	}
	else if (TimeLower.Contains(TEXT("dusk")) || TimeLower.Contains(TEXT("sunset")) || TimeLower.Contains(TEXT("dawn")))
	{
		SunColor = ParseHexColor(Blueprint.Ambient.SunColor, FLinearColor(1.0f, 0.68f, 0.42f));
		SunLux = FMath::Clamp(Blueprint.Ambient.SunIntensity * 2.4f, 0.8f, 4.5f);
		SunRot = FRotator(-32.0f, -55.0f, 0.0f);
	}

	ADirectionalLight* DirActor = nullptr;
	for (TActorIterator<ADirectionalLight> It(World); It; ++It)
	{
		if (IsValid(*It))
		{
			DirActor = *It;
			break;
		}
	}
	if (!DirActor)
	{
		DirActor = World->SpawnActor<ADirectionalLight>();
		if (DirActor)
		{
			SpawnedActors.Add(DirActor);
		}
	}
	if (DirActor)
	{
		DirActor->SetActorRotation(SunRot);
		if (UDirectionalLightComponent* DirComp = Cast<UDirectionalLightComponent>(DirActor->GetLightComponent()))
		{
			DirComp->SetMobility(EComponentMobility::Movable);
			DirComp->SetLightColor(SunColor);
			DirComp->SetIntensity(SunLux);
			DirComp->SetForwardShadingPriority(10);
		}
	}

	// Resolve exponential height fog from blueprint ambient
	FLinearColor FogColor = ParseHexColor(Blueprint.Ambient.FogColor, FLinearColor(0.06f, 0.08f, 0.14f));
	float FogDensity = FMath::Clamp(Blueprint.Ambient.FogDensity * 0.45f, 0.002f, 0.032f);
	if (FogLower.Contains(TEXT("heavy")) || FogLower.Contains(TEXT("thick")) || ThemeLower.Contains(TEXT("swamp")) || ThemeLower.Contains(TEXT("mist")))
	{
		FogDensity = FMath::Max(FogDensity, 0.018f);
	}
	else if (FogLower.Contains(TEXT("clear")) || FogLower.Contains(TEXT("none")))
	{
		FogDensity = 0.003f;
	}

	AExponentialHeightFog* FogActor = nullptr;
	for (TActorIterator<AExponentialHeightFog> It(World); It; ++It)
	{
		if (IsValid(*It))
		{
			FogActor = *It;
			break;
		}
	}
	if (!FogActor)
	{
		FogActor = World->SpawnActor<AExponentialHeightFog>();
		if (FogActor)
		{
			SpawnedActors.Add(FogActor);
		}
	}
	if (FogActor && FogActor->GetComponent())
	{
		UExponentialHeightFogComponent* FogComp = FogActor->GetComponent();
		FogComp->SetMobility(EComponentMobility::Movable);
		FogComp->SetFogDensity(FogDensity);
		FogComp->SetFogInscatteringColor(FogColor);
		FogComp->SetFogHeightFalloff(0.18f);
		FogComp->SetStartDistance(250.0f);
	}

	// Resolve ambient skylight fill
	FLinearColor SkyColor = ParseHexColor(Blueprint.Ambient.SkyColor, FLinearColor(0.28f, 0.34f, 0.52f));
	ASkyLight* SkyActor = nullptr;
	for (TActorIterator<ASkyLight> It(World); It; ++It)
	{
		if (IsValid(*It))
		{
			SkyActor = *It;
			break;
		}
	}
	if (!SkyActor)
	{
		SkyActor = World->SpawnActor<ASkyLight>();
		if (SkyActor)
		{
			SpawnedActors.Add(SkyActor);
		}
	}
	if (SkyActor && SkyActor->GetLightComponent())
	{
		USkyLightComponent* SkyComp = SkyActor->GetLightComponent();
		SkyComp->SetMobility(EComponentMobility::Movable);
		SkyComp->SetLightColor(SkyColor);
		SkyComp->SetIntensity(0.75f);
	}
}

void AIWSceneBuilderActor::SpawnLights(const FIWSceneBlueprint& Blueprint)
{
	int32 ShadowLightCount = 0;
	for (const FIWSceneLight& L : Blueprint.Lights)
	{
		UPointLightComponent* LightComp = NewObject<UPointLightComponent>(this);
		LightComp->SetMobility(EComponentMobility::Movable);
		LightComp->SetCastShadows(ShadowLightCount < 2);
		++ShadowLightCount;
		LightComp->SetupAttachment(SceneRoot);
		LightComp->RegisterComponent();

		const FVector Pos = CellToWorld(L.X, L.Z, 0.0f);
		LightComp->SetRelativeLocation(FVector(Pos.X, Pos.Y, FMath::Max(180.0f, L.Y * 100.0f)));
		LightComp->SetLightColor(ParseHexColor(L.Color, FLinearColor(1.0f, 0.56f, 0.22f)));
		LightComp->SetIntensityUnits(ELightUnits::Lumens);
		LightComp->SetIntensity(FMath::Clamp(L.Intensity * 1400.0f, 1400.0f, 2600.0f));
		LightComp->SetAttenuationRadius(950.0f);
		SpawnedComponents.Add(LightComp);
	}

	// Ensure even minimal AI rooms have a soft moonlit overhead tactical fill light
	UPointLightComponent* FillLight = NewObject<UPointLightComponent>(this);
	FillLight->SetMobility(EComponentMobility::Movable);
	FillLight->SetCastShadows(false);
	FillLight->SetupAttachment(SceneRoot);
	FillLight->RegisterComponent();
	const FVector RoomCenter = CellToWorld(Blueprint.Width * 0.5f, Blueprint.Depth * 0.5f, 0.0f);
	FillLight->SetRelativeLocation(RoomCenter + FVector(0.0f, 0.0f, 650.0f));
	FillLight->SetLightColor(FLinearColor(0.72f, 0.80f, 1.0f));
	FillLight->SetIntensityUnits(ELightUnits::Lumens);
	FillLight->SetIntensity(1600.0f);
	FillLight->SetAttenuationRadius(2600.0f);
	SpawnedComponents.Add(FillLight);
}

const TMap<FName, UAnimSequence*>& AIWSceneBuilderActor::FindAnimationsForSkeleton(USkeleton* Skel)
{
	static const TMap<FName, UAnimSequence*> EmptyMap;
	if (!Skel) return EmptyMap;

	if (const TMap<FName, UAnimSequence*>* Cached = SkeletonClipCache.Find(Skel))
	{
		return *Cached;
	}

	TMap<FName, UAnimSequence*>& ClipMap = SkeletonClipCache.Add(Skel);
	FAssetRegistryModule& AssetRegMod = FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry"));
	TArray<FAssetData> AnimAssets;
	FARFilter Filter;
	Filter.PackagePaths.Add(TEXT("/Game/InfinityWorld/Assets"));
	Filter.PackagePaths.Add(TEXT("/Game/InfinityWorld/LegacyBlenderKit"));
	Filter.bRecursivePaths = true;
	Filter.ClassPaths.Add(UAnimSequence::StaticClass()->GetClassPathName());
	AssetRegMod.Get().GetAssets(Filter, AnimAssets);

	for (const FAssetData& Data : AnimAssets)
	{
		if (UAnimSequence* Seq = Cast<UAnimSequence>(Data.GetAsset()))
		{
			if (Seq->GetSkeleton() != Skel) continue;

			const FString Lower = Data.AssetName.ToString().ToLower();
			FName CanonicalKey = NAME_None;
			if (Lower.Contains(TEXT("idle_glance"))) CanonicalKey = FName(TEXT("idle_glance"));
			else if (Lower.Contains(TEXT("idle_shift"))) CanonicalKey = FName(TEXT("idle_shift"));
			else if (Lower.Contains(TEXT("idle_combat")) || Lower.Contains(TEXT("sword_idle"))) CanonicalKey = FName(TEXT("idle_combat"));
			else if (Lower.Contains(TEXT("idle"))) CanonicalKey = FName(TEXT("idle"));
			else if (Lower.Contains(TEXT("walk"))) CanonicalKey = FName(TEXT("walk"));
			else if (Lower.Contains(TEXT("run"))) CanonicalKey = FName(TEXT("run"));
			else if (Lower.Contains(TEXT("attack_melee")) || Lower.Contains(TEXT("attack"))) CanonicalKey = FName(TEXT("attack_melee"));
			else if (Lower.Contains(TEXT("cast_spell")) || Lower.Contains(TEXT("cast"))) CanonicalKey = FName(TEXT("cast_spell"));
			else if (Lower.Contains(TEXT("shoot_bow")) || Lower.Contains(TEXT("bow"))) CanonicalKey = FName(TEXT("shoot_bow"));
			else if (Lower.Contains(TEXT("interact"))) CanonicalKey = FName(TEXT("interact"));
			else if (Lower.Contains(TEXT("hit_flinch")) || Lower.Contains(TEXT("flinch"))) CanonicalKey = FName(TEXT("hit_flinch"));
			else if (Lower.Contains(TEXT("downed")) || Lower.Contains(TEXT("death"))) CanonicalKey = FName(TEXT("downed"));

			if (!CanonicalKey.IsNone() && !ClipMap.Contains(CanonicalKey))
			{
				ClipMap.Add(CanonicalKey, Seq);
			}
		}
	}

	return ClipMap;
}

void AIWSceneBuilderActor::AttachEquipmentAndRaceVisuals(USkeletalMeshComponent* SkelComp, const FIWEntity& Ent, bool bIsLegacyHumanoid)
{
	if (!SkelComp || !bIsLegacyHumanoid) return;

	auto AttachSocketMesh = [this, SkelComp, &Ent](const FString& AssetName, const FName& SocketName)
	{
		if (AssetName.IsEmpty() || SkelComp->GetBoneIndex(SocketName) == INDEX_NONE) return;
		const FString MeshPath = FString::Printf(TEXT("/Game/InfinityWorld/LegacyBlenderKit/weapons/%s.%s"), *AssetName, *AssetName);
		if (UStaticMesh* AttachMesh = Cast<UStaticMesh>(StaticLoadObject(UStaticMesh::StaticClass(), nullptr, *MeshPath)))
		{
			UStaticMeshComponent* Comp = NewObject<UStaticMeshComponent>(this);
			Comp->SetStaticMesh(AttachMesh);
			Comp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Comp->SetCastShadow(false);
			Comp->RegisterComponent();
			Comp->AttachToComponent(SkelComp, FAttachmentTransformRules::SnapToTargetNotIncludingScale, SocketName);
			// Humanoid FBX rigs bake ~77.8x armature scale onto bones; keep world scale independent
			Comp->SetUsingAbsoluteScale(true);

			const FVector Ext = AttachMesh->GetBounds().BoxExtent * 2.0f;
			const float MaxDim = FMath::Max3(Ext.X, Ext.Y, Ext.Z);
			float TargetMaxCm = 44.0f;
			if (AssetName == TEXT("weapon_staff") || AssetName == TEXT("weapon_greatsword")) TargetMaxCm = 155.0f;
			else if (AssetName == TEXT("weapon_bow") || AssetName == TEXT("weapon_sword") || AssetName == TEXT("weapon_hammer") || AssetName == TEXT("weapon_cutlass") || AssetName == TEXT("weapon_lute")) TargetMaxCm = 95.0f;
			else if (AssetName == TEXT("weapon_shield")) TargetMaxCm = 72.0f;
			else if (AssetName == TEXT("back_cape") || AssetName == TEXT("back_wings")) TargetMaxCm = 105.0f;
			else if (AssetName.StartsWith(TEXT("back_"))) TargetMaxCm = 48.0f;
			else if (AssetName.StartsWith(TEXT("hair_")) || AssetName.StartsWith(TEXT("hg_")) || AssetName.StartsWith(TEXT("race_"))) TargetMaxCm = 34.0f;

			const float SafeScale = (MaxDim > 1.0f) ? FMath::Clamp(TargetMaxCm / MaxDim, 0.01f, 3.0f) : 1.0f;
			Comp->SetWorldScale3D(FVector(SafeScale));
			SpawnedComponents.Add(Comp);
			EntityOwnedComponents.FindOrAdd(Ent.Id).Add(Comp);
		}
	};

	const FString Arch = Ent.Archetype.ToLower();
	const FString Race = Ent.Race.ToLower();
	const uint32 Hash = GetTypeHash(Ent.Id + Ent.Name);

	// 1. Hand Weapons & Offhand Gear
	if (Arch == TEXT("vanguard") || Ent.Name.ToLower().Contains(TEXT("guard")))
	{
		AttachSocketMesh(TEXT("weapon_sword"), FName(TEXT("Hand_R")));
		AttachSocketMesh(TEXT("weapon_shield"), FName(TEXT("Hand_L")));
	}
	else if (Arch == TEXT("shadowblade"))
	{
		AttachSocketMesh(TEXT("weapon_dagger"), FName(TEXT("Hand_R")));
		AttachSocketMesh(TEXT("weapon_dagger"), FName(TEXT("Hand_L")));
	}
	else if (Arch == TEXT("arcanist") || Arch == TEXT("warlock") || Ent.Name.ToLower().Contains(TEXT("mage")))
	{
		AttachSocketMesh(TEXT("weapon_staff"), FName(TEXT("Hand_R")));
		AttachSocketMesh(TEXT("weapon_grimoire"), FName(TEXT("Hand_L")));
	}
	else if (Arch == TEXT("warden"))
	{
		AttachSocketMesh(TEXT("weapon_hammer"), FName(TEXT("Hand_R")));
		AttachSocketMesh(TEXT("weapon_shield"), FName(TEXT("Hand_L")));
	}
	else if (Arch == TEXT("ranger"))
	{
		AttachSocketMesh(TEXT("weapon_bow"), FName(TEXT("Hand_L")));
	}
	else if (Arch == TEXT("bard"))
	{
		AttachSocketMesh(TEXT("weapon_lute"), FName(TEXT("Hand_L")));
	}
	else if (Ent.Faction == TEXT("npc") || Ent.bIsNpc)
	{
		static const TCHAR* NpcItems[] = { TEXT(""), TEXT("weapon_chalice"), TEXT("weapon_grimoire"), TEXT("weapon_staff"), TEXT("weapon_dagger") };
		AttachSocketMesh(NpcItems[Hash % UE_ARRAY_COUNT(NpcItems)], FName(TEXT("Hand_R")));
	}

	// 2. Racial Anatomy & Headgear/Hair
	if (Race.Contains(TEXT("elf"))) AttachSocketMesh(TEXT("race_ears_elf"), FName(TEXT("Head")));
	else if (Race.Contains(TEXT("dwarf"))) AttachSocketMesh(TEXT("race_beard_dwarf"), FName(TEXT("Head")));
	else if (Race.Contains(TEXT("orc"))) AttachSocketMesh(TEXT("race_tusks_orc"), FName(TEXT("Head")));
	else if (Race.Contains(TEXT("dragon"))) AttachSocketMesh(TEXT("race_snout_dragonborn"), FName(TEXT("Head")));
	else if (Race.Contains(TEXT("tiefling"))) AttachSocketMesh(TEXT("hg_horns"), FName(TEXT("Head")));

	static const TCHAR* HeadVariants[] = { TEXT("hair_short"), TEXT("hair_long"), TEXT("hair_braided"), TEXT("hg_hood"), TEXT("hg_helm"), TEXT("hg_feather_beret") };
	AttachSocketMesh(HeadVariants[(Hash >> 2) % UE_ARRAY_COUNT(HeadVariants)], FName(TEXT("Head")));

	// 3. Back Cloak / Pack
	if (Hash % 2 == 0)
	{
		AttachSocketMesh(TEXT("back_cape"), FName(TEXT("Spine_Upper")));
	}
}

void AIWSceneBuilderActor::SpawnSingleEntity(const FIWSceneBlueprint& Blueprint, const FIWEntity& Ent)
{
	if (Ent.Hp <= 0) return;

	const int32 Elev = GetElevationAt(Blueprint, Ent.X, Ent.Z);
	const FVector Pos = CellToWorld(static_cast<float>(Ent.X), static_cast<float>(Ent.Z), static_cast<float>(Elev));

	USceneComponent* EntityRoot = NewObject<USceneComponent>(this);
	EntityRoot->SetupAttachment(SceneRoot);
	EntityRoot->RegisterComponent();
	EntityRoot->SetRelativeLocation(Pos);
	SpawnedComponents.Add(EntityRoot);
	EntityRoots.Add(Ent.Id, EntityRoot);
	EntityOwnedComponents.FindOrAdd(Ent.Id).Add(EntityRoot);

	USkeletalMesh* FoundSkel = nullptr;
	UStaticMesh* FoundStatic = nullptr;
	float ScaleMult = 1.0f;
	bool bIsLegacyHumanoid = false;

	if ((Ent.Faction == TEXT("party") || Ent.Faction == TEXT("npc") || Ent.bIsNpc) && CharacterDataTable)
	{
		if (Ent.Faction == TEXT("npc") || Ent.bIsNpc)
		{
			static const TCHAR* NpcRigBodies[] = {
				TEXT("humanoid_average"),
				TEXT("humanoid_fem_average"),
				TEXT("humanoid_robed"),
				TEXT("humanoid_fem_robed"),
				TEXT("humanoid_slender"),
				TEXT("humanoid_fem_slender"),
				TEXT("humanoid_bulky"),
				TEXT("humanoid_androgynous_average"),
				TEXT("humanoid_androgynous_robed"),
				TEXT("humanoid_fem_bulky")
			};
			const uint32 Hash = GetTypeHash(Ent.Id + Ent.Name);
			const FString RigName = NpcRigBodies[Hash % UE_ARRAY_COUNT(NpcRigBodies)];
			const FString RigPath = FString::Printf(TEXT("/Game/InfinityWorld/LegacyBlenderKit/characters/Humanoid_%s.Humanoid_%s"), *RigName, *RigName);
			FoundSkel = Cast<USkeletalMesh>(StaticLoadObject(USkeletalMesh::StaticClass(), nullptr, *RigPath));
			bIsLegacyHumanoid = (FoundSkel != nullptr);
		}

		if (!FoundSkel && !FoundStatic)
		{
			TArray<FName> CandidateKeys;
			if (Ent.Faction == TEXT("npc") || Ent.bIsNpc)
			{
				CandidateKeys.Add(ResolveHumanoidMeshIdForNpc(Ent));
			}
			else
			{
				CandidateKeys.Add(FName(*Ent.Id));
				if (!Ent.Archetype.IsEmpty())
				{
					CandidateKeys.Add(FName(*Ent.Archetype));
					const FName Mapped = ResolveCompanionRowForArchetype(Ent.Archetype);
					if (!Mapped.IsNone()) CandidateKeys.Add(Mapped);
				}
				CandidateKeys.Add(FName(TEXT("brannoc_ironvow")));
			}

			for (const FName& Key : CandidateKeys)
			{
				if (const FIWCharacterAssetRow* Row = CharacterDataTable->FindRow<FIWCharacterAssetRow>(Key, TEXT("CharLookup")))
				{
					if (Row->ReviewStatus == TEXT("inserted") && !Row->SkeletalMesh.IsNull())
					{
						FoundSkel = Row->SkeletalMesh.LoadSynchronous();
						if (!FoundSkel)
						{
							FoundStatic = Cast<UStaticMesh>(Row->SkeletalMesh.ToSoftObjectPath().TryLoad());
						}
						if (FoundSkel || FoundStatic) break;
					}
				}
			}
		}
	}
	else
	{
		const FString SearchTemplate = !Ent.TemplateName.IsEmpty() ? Ent.TemplateName : Ent.Id;
		if (CreatureDataTable && !SearchTemplate.IsEmpty())
		{
			const FString TL = SearchTemplate.ToLower();
			FName CreatureRowName(*SearchTemplate);
			const FIWCreatureAssetRow* Row = CreatureDataTable->FindRow<FIWCreatureAssetRow>(CreatureRowName, TEXT("CreatureLookup"));
			if (!Row)
			{
				if (TL.Contains(TEXT("skeleton")) || TL.Contains(TEXT("ghoul")) || TL.Contains(TEXT("wight"))) CreatureRowName = FName(TEXT("skeleton_warrior"));
				else if (TL.Contains(TEXT("vampire"))) CreatureRowName = FName(TEXT("vampire_spawn"));
				else if (TL.Contains(TEXT("troll")) || TL.Contains(TEXT("behemoth")) || TL.Contains(TEXT("colossus"))) CreatureRowName = FName(TEXT("cavern_troll"));
				else if (TL.Contains(TEXT("hag")) || TL.Contains(TEXT("siren")) || TL.Contains(TEXT("wretch"))) CreatureRowName = FName(TEXT("mire_hag"));
				else if (TL.Contains(TEXT("gnarlkin")) || TL.Contains(TEXT("gnoll")) || TL.Contains(TEXT("goblin"))) CreatureRowName = FName(TEXT("goblin_raider"));
				else if (TL.Contains(TEXT("demon")) || TL.Contains(TEXT("pit_lord")) || TL.Contains(TEXT("pyrolord")) || TL.Contains(TEXT("archon")) || TL.Contains(TEXT("imp"))) CreatureRowName = FName(TEXT("abyssal_demon"));
				else if (TL.Contains(TEXT("dragon")) || TL.Contains(TEXT("drake"))) CreatureRowName = FName(TEXT("ancient_dragon"));
				Row = CreatureDataTable->FindRow<FIWCreatureAssetRow>(CreatureRowName, TEXT("CreatureAliasLookup"));
			}

			if (Row)
			{
				if (Row->ReviewStatus == TEXT("inserted") && !Row->SkeletalMesh.IsNull())
				{
					FoundSkel = Row->SkeletalMesh.LoadSynchronous();
					if (!FoundSkel)
					{
						FoundStatic = Cast<UStaticMesh>(Row->SkeletalMesh.ToSoftObjectPath().TryLoad());
					}
					ScaleMult = Row->ScaleMultiplier;
				}
			}
		}

		if (!FoundSkel && !FoundStatic && CharacterDataTable)
		{
			const FName HumanoidKey = ResolveHumanoidMeshIdForEnemy(SearchTemplate);
			if (!HumanoidKey.IsNone())
			{
				if (const FIWCharacterAssetRow* Row = CharacterDataTable->FindRow<FIWCharacterAssetRow>(HumanoidKey, TEXT("HumanoidEnemyLookup")))
				{
					if (!Row->SkeletalMesh.IsNull())
					{
						FoundSkel = Row->SkeletalMesh.LoadSynchronous();
						if (!FoundSkel)
						{
							FoundStatic = Cast<UStaticMesh>(Row->SkeletalMesh.ToSoftObjectPath().TryLoad());
						}
					}
				}
			}
		}

		if (!FoundSkel && !FoundStatic)
		{
			const FString LegacyMeshName = ResolveLegacyCreatureMeshName(SearchTemplate);
			const FString LegacyPath = FString::Printf(TEXT("/Game/InfinityWorld/LegacyBlenderKit/creatures/%s.%s"), *LegacyMeshName, *LegacyMeshName);
			FoundSkel = Cast<USkeletalMesh>(StaticLoadObject(USkeletalMesh::StaticClass(), nullptr, *LegacyPath));
			if (!FoundSkel)
			{
				FoundStatic = Cast<UStaticMesh>(StaticLoadObject(UStaticMesh::StaticClass(), nullptr, *LegacyPath));
			}
		}
	}

	const float PhaseNormalized = static_cast<float>(GetTypeHash(Ent.Id + Ent.Name) % 628) / 628.0f;
	USceneComponent* VisualRoot = nullptr;
	UIWCharacterAnimInstance* CreatedAnimInst = nullptr;
	bool bHasSkelAnim = false;
	float MeshForwardYawOffset = 0.0f;
	float ComputedHeightScale = 1.0f;

	if (FoundSkel)
	{
		USkeletalMeshComponent* SkelComp = NewObject<USkeletalMeshComponent>(this);
		SkelComp->SetSkeletalMesh(FoundSkel);
		SkelComp->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
		SkelComp->SetCollisionResponseToChannel(ECC_Visibility, ECR_Block);
		SkelComp->SetAnimationMode(EAnimationMode::AnimationBlueprint);
		SkelComp->SetAnimInstanceClass(UIWCharacterAnimInstance::StaticClass());
		SkelComp->SetupAttachment(EntityRoot);
		SkelComp->RegisterComponent();
		SkelComp->SetRelativeScale3D(FVector(ScaleMult));
		SkelComp->RefreshBoneTransforms();

		// Auto-calibrate mesh forward axis so character toes/face align cleanly with UE +X movement yaw
		auto LocalBonePos = [SkelComp](const FName& BoneName) -> FVector
		{
			return SkelComp->GetComponentTransform().InverseTransformPosition(
				SkelComp->GetBoneLocation(BoneName, EBoneSpaces::WorldSpace));
		};
		FVector FwdXY = FVector::ZeroVector;
		if (SkelComp->GetBoneIndex(TEXT("Foot_L")) != INDEX_NONE && SkelComp->GetBoneIndex(TEXT("Toe_L")) != INDEX_NONE)
		{
			FwdXY = LocalBonePos(TEXT("Toe_L")) - LocalBonePos(TEXT("Foot_L"));
		}
		else if (SkelComp->GetBoneIndex(TEXT("Foot_R")) != INDEX_NONE && SkelComp->GetBoneIndex(TEXT("Toe_R")) != INDEX_NONE)
		{
			FwdXY = LocalBonePos(TEXT("Toe_R")) - LocalBonePos(TEXT("Foot_R"));
		}
		else if (SkelComp->GetBoneIndex(TEXT("Body_Core")) != INDEX_NONE && SkelComp->GetBoneIndex(TEXT("Eye_Center")) != INDEX_NONE)
		{
			FwdXY = LocalBonePos(TEXT("Eye_Center")) - LocalBonePos(TEXT("Body_Core"));
		}
		else if (SkelComp->GetBoneIndex(TEXT("Chest")) != INDEX_NONE && SkelComp->GetBoneIndex(TEXT("Head")) != INDEX_NONE)
		{
			FwdXY = LocalBonePos(TEXT("Head")) - LocalBonePos(TEXT("Chest"));
		}
		else if (SkelComp->GetBoneIndex(TEXT("Shoulder_L")) != INDEX_NONE && SkelComp->GetBoneIndex(TEXT("Shoulder_R")) != INDEX_NONE)
		{
			const FVector RMinusL = LocalBonePos(TEXT("Shoulder_R")) - LocalBonePos(TEXT("Shoulder_L"));
			FwdXY = FVector::CrossProduct(RMinusL, FVector::UpVector);
		}
		FwdXY.Z = 0.0f;
		if (!FwdXY.IsNearlyZero(1.0f))
		{
			const float MeasuredYaw = FwdXY.Rotation().Yaw;
			float OffsetYaw = FMath::FindDeltaAngleDegrees(MeasuredYaw, 0.0f);
			const float SnappedYaw = FMath::RoundToFloat(OffsetYaw / 90.0f) * 90.0f;
			if (FMath::Abs(FMath::FindDeltaAngleDegrees(OffsetYaw, SnappedYaw)) < 35.0f)
			{
				OffsetYaw = SnappedYaw;
			}
			MeshForwardYawOffset = OffsetYaw;
			SkelComp->SetRelativeRotation(FRotator(0.0f, MeshForwardYawOffset, 0.0f));
		}

		SkelComp->UpdateBounds();
		const float HeightCm = SkelComp->Bounds.BoxExtent.Z * 2.0f;
		if (HeightCm > 30.0f)
		{
			ComputedHeightScale = FMath::Clamp(HeightCm / 175.0f, 0.65f, 1.45f);
		}

		if (USkeleton* Skel = FoundSkel->GetSkeleton())
		{
			const TMap<FName, UAnimSequence*>& ClipMap = FindAnimationsForSkeleton(Skel);
			if (ClipMap.Num() > 0)
			{
				CreatedAnimInst = Cast<UIWCharacterAnimInstance>(SkelComp->GetAnimInstance());
				if (CreatedAnimInst)
				{
					CreatedAnimInst->SetClipSet(ClipMap, PhaseNormalized);
					bHasSkelAnim = CreatedAnimInst->HasAnyClips();
				}
			}
		}

		AttachEquipmentAndRaceVisuals(SkelComp, Ent, bIsLegacyHumanoid);
		SpawnedComponents.Add(SkelComp);
		EntityOwnedComponents.FindOrAdd(Ent.Id).Add(SkelComp);
		VisualRoot = SkelComp;
	}
	else if (FoundStatic)
	{
		UStaticMeshComponent* StaticComp = NewObject<UStaticMeshComponent>(this);
		StaticComp->SetStaticMesh(FoundStatic);
		StaticComp->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
		StaticComp->SetCollisionResponseToChannel(ECC_Visibility, ECR_Block);
		StaticComp->SetupAttachment(EntityRoot);
		StaticComp->RegisterComponent();
		StaticComp->SetRelativeScale3D(FVector(ScaleMult));
		SpawnedComponents.Add(StaticComp);
		EntityOwnedComponents.FindOrAdd(Ent.Id).Add(StaticComp);
		VisualRoot = StaticComp;
	}
	else if (FallbackCylinderMesh)
	{
		UStaticMeshComponent* TokenComp = NewObject<UStaticMeshComponent>(this);
		TokenComp->SetStaticMesh(FallbackCylinderMesh);
		TokenComp->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
		TokenComp->SetCollisionResponseToChannel(ECC_Visibility, ECR_Block);
		TokenComp->SetupAttachment(EntityRoot);
		TokenComp->RegisterComponent();
		TokenComp->SetRelativeLocation(FVector(0.0f, 0.0f, 90.0f));
		TokenComp->SetRelativeScale3D(FVector(0.65f, 0.65f, 1.8f));
		SpawnedComponents.Add(TokenComp);
		EntityOwnedComponents.FindOrAdd(Ent.Id).Add(TokenComp);
		VisualRoot = TokenComp;
	}

	UTextRenderComponent* LabelComp = NewObject<UTextRenderComponent>(this);
	LabelComp->SetupAttachment(EntityRoot);
	LabelComp->RegisterComponent();
	LabelComp->SetRelativeLocation(FVector(0.0f, 0.0f, 225.0f * ScaleMult));
	LabelComp->SetHorizontalAlignment(EHTA_Center);
	LabelComp->SetVerticalAlignment(EVRTA_TextBottom);
	LabelComp->SetWorldSize(22.0f);
	LabelComp->SetCastShadow(false);
	UMaterialInterface* UnitTextMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/EngineMaterials/UnlitText.UnlitText"));
	if (!UnitTextMat) UnitTextMat = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/EngineMaterials/DefaultTextMaterialTranslucent.DefaultTextMaterialTranslucent"));
	if (UnitTextMat) LabelComp->SetTextMaterial(UnitTextMat);
	LabelComp->SetText(FText::FromString(FString::Printf(TEXT("%s\n[%d/%d]"), *Ent.Name, Ent.Hp, Ent.MaxHp)));
	const FColor LabelColor = (Ent.Faction == TEXT("party"))
		? FColor(255, 236, 168)
		: (Ent.Faction == TEXT("npc") ? FColor(145, 255, 200) : FColor(255, 118, 108));
	LabelComp->SetTextRenderColor(LabelColor);
	SpawnedComponents.Add(LabelComp);
	EntityOwnedComponents.FindOrAdd(Ent.Id).Add(LabelComp);
	OverheadLabels.Add(LabelComp);

	if (VisualRoot)
	{
		FIWEntityAnimState AnimState;
		AnimState.VisualComp = VisualRoot;
		AnimState.AnimInstance = CreatedAnimInst;
		AnimState.LabelComp = LabelComp;
		AnimState.MeshForwardYawOffset = MeshForwardYawOffset;
		AnimState.HeightScale = ComputedHeightScale;
		AnimState.bHasSkeletalAnim = bHasSkelAnim;
		AnimState.bIsLegacyHumanoid = bIsLegacyHumanoid;
		AnimState.BaseLocation = VisualRoot->GetRelativeLocation();
		AnimState.BaseScale = VisualRoot->GetRelativeScale3D();
		AnimState.BaseRotation = VisualRoot->GetRelativeRotation();
		AnimState.PhaseOffset = PhaseNormalized * 6.28f;
		const FString TplLower = Ent.TemplateName.ToLower();
		AnimState.bFloating =
			TplLower.Contains(TEXT("beholder")) || TplLower.Contains(TEXT("dragon")) ||
			TplLower.Contains(TEXT("harpy")) || TplLower.Contains(TEXT("lich")) ||
			TplLower.Contains(TEXT("spectator")) || TplLower.Contains(TEXT("mind_flayer")) ||
			TplLower.Contains(TEXT("wraith"));
		EntityAnimStates.Add(Ent.Id, AnimState);
	}
}

void AIWSceneBuilderActor::SpawnEntities(const FIWSceneBlueprint& Blueprint, const TArray<FIWEntity>& Entities)
{
	for (const FIWEntity& Ent : Entities)
	{
		SpawnSingleEntity(Blueprint, Ent);
	}
}

void AIWSceneBuilderActor::DestroySingleEntity(const FString& EntityId)
{
	if (TArray<UActorComponent*>* Owned = EntityOwnedComponents.Find(EntityId))
	{
		for (UActorComponent* Comp : *Owned)
		{
			if (IsValid(Comp))
			{
				SpawnedComponents.Remove(Comp);
				if (UTextRenderComponent* TC = Cast<UTextRenderComponent>(Comp))
				{
					OverheadLabels.Remove(TC);
				}
				Comp->DestroyComponent();
			}
		}
		EntityOwnedComponents.Remove(EntityId);
	}
	EntityRoots.Remove(EntityId);
	ActiveLocomotions.Remove(EntityId);
	EntityAnimStates.Remove(EntityId);
	if (ActiveSelectedHeroId == EntityId)
	{
		UpdateSelectionRing(TEXT(""));
	}
}

void AIWSceneBuilderActor::DestroyComponentBucket(TArray<UActorComponent*>& Bucket)
{
	for (UActorComponent* Comp : Bucket)
	{
		if (IsValid(Comp))
		{
			SpawnedComponents.Remove(Comp);
			if (UTextRenderComponent* TC = Cast<UTextRenderComponent>(Comp))
			{
				OverheadLabels.Remove(TC);
			}
			Comp->DestroyComponent();
		}
	}
	Bucket.Empty();
	FlickerLights.RemoveAll([](const FIWFlickerLight& FL) { return !FL.LightComp.IsValid(); });
}

void AIWSceneBuilderActor::SyncDynamicSceneElements(const FIWSceneBlueprint& LatestBlueprint)
{
	bool bSurfacesChanged = (CachedBlueprint.Surfaces.Num() != LatestBlueprint.Surfaces.Num());
	if (!bSurfacesChanged)
	{
		for (int32 i = 0; i < CachedBlueprint.Surfaces.Num(); ++i)
		{
			const FIWSurfaceTile& A = CachedBlueprint.Surfaces[i];
			const FIWSurfaceTile& B = LatestBlueprint.Surfaces[i];
			if (A.X != B.X || A.Z != B.Z || A.Type != B.Type)
			{
				bSurfacesChanged = true;
				break;
			}
		}
	}
	if (bSurfacesChanged)
	{
		DestroyComponentBucket(DynamicSurfaceComponents);
		CachedBlueprint.Surfaces = LatestBlueprint.Surfaces;
		SpawnSurfaces(CachedBlueprint);
	}

	bool bInteractablesChanged = (CachedBlueprint.Interactables.Num() != LatestBlueprint.Interactables.Num());
	if (!bInteractablesChanged)
	{
		for (int32 i = 0; i < CachedBlueprint.Interactables.Num(); ++i)
		{
			const FIWInteractable& A = CachedBlueprint.Interactables[i];
			const FIWInteractable& B = LatestBlueprint.Interactables[i];
			if (A.Id != B.Id || A.Type != B.Type || A.X != B.X || A.Z != B.Z || A.bHidden != B.bHidden || A.State != B.State)
			{
				bInteractablesChanged = true;
				break;
			}
		}
	}
	if (bInteractablesChanged)
	{
		DestroyComponentBucket(DynamicInteractableComponents);
		CachedBlueprint.Interactables = LatestBlueprint.Interactables;
		SpawnInteractables(CachedBlueprint);
	}

	bool bExitsChanged = (CachedBlueprint.Exits.Num() != LatestBlueprint.Exits.Num());
	if (!bExitsChanged)
	{
		for (int32 i = 0; i < CachedBlueprint.Exits.Num(); ++i)
		{
			const FIWExit& A = CachedBlueprint.Exits[i];
			const FIWExit& B = LatestBlueprint.Exits[i];
			if (A.Id != B.Id || A.X != B.X || A.Z != B.Z || A.bLocked != B.bLocked || A.Label != B.Label || A.LeadsTo != B.LeadsTo)
			{
				bExitsChanged = true;
				break;
			}
		}
	}
	if (bExitsChanged)
	{
		DestroyComponentBucket(DynamicExitComponents);
		CachedBlueprint.Exits = LatestBlueprint.Exits;
		SpawnExits(CachedBlueprint);
	}
}

void AIWSceneBuilderActor::SyncEntitiesInPlace(const TArray<FIWEntity>& Entities)
{
	TSet<FString> IncomingIds;
	for (const FIWEntity& Ent : Entities)
	{
		IncomingIds.Add(Ent.Id);
	}
	TArray<FString> StaleIds;
	for (const TPair<FString, USceneComponent*>& Pair : EntityRoots)
	{
		if (!IncomingIds.Contains(Pair.Key))
		{
			StaleIds.Add(Pair.Key);
		}
	}
	for (const FString& StaleId : StaleIds)
	{
		DestroySingleEntity(StaleId);
	}

	TMap<FString, FIWEntity> OldById;
	for (const FIWEntity& OldEnt : CachedEntities)
	{
		OldById.Add(OldEnt.Id, OldEnt);
	}

	bool bPlayedHitSfx = false;
	bool bPlayedHealSfx = false;
	UIWGameBridgeSubsystem* Bridge = GetGameInstance() ? GetGameInstance()->GetSubsystem<UIWGameBridgeSubsystem>() : nullptr;

	for (const FIWEntity& NewEnt : Entities)
	{
		const FIWEntity* PrevEnt = OldById.Find(NewEnt.Id);
		if (!EntityRoots.Contains(NewEnt.Id))
		{
			if (NewEnt.Hp > 0)
			{
				SpawnSingleEntity(CachedBlueprint, NewEnt);
			}
			continue;
		}

		// Smoothly walk to updated tile coordinate (preserve active curved A* path if destination matches)
		if (NewEnt.Hp <= 0)
		{
			ActiveLocomotions.Remove(NewEnt.Id);
		}
		else if (PrevEnt && (PrevEnt->X != NewEnt.X || PrevEnt->Z != NewEnt.Z))
		{
			const FIWEntityLocomotion* Existing = ActiveLocomotions.Find(NewEnt.Id);
			if (!Existing || Existing->FinalDestCell.X != NewEnt.X || Existing->FinalDestCell.Y != NewEnt.Z)
			{
				const int32 Elev = GetElevationAt(CachedBlueprint, NewEnt.X, NewEnt.Z);
				TArray<FVector> FallbackPts;
				FallbackPts.Add(CellToWorld(static_cast<float>(NewEnt.X), static_cast<float>(NewEnt.Z), static_cast<float>(Elev)));
				StartSmoothPathLocomotion(NewEnt.Id, FallbackPts, FIntPoint(NewEnt.X, NewEnt.Z));
			}
		}

		// Trigger real skeletal combat reactions & update HP tag in place
		if (FIWEntityAnimState* State = EntityAnimStates.Find(NewEnt.Id))
		{
			if (State->LabelComp.IsValid())
			{
				const FString Tag = NewEnt.Hp <= 0
					? FString::Printf(TEXT("%s\n[%s]"), *NewEnt.Name, (NewEnt.Faction == TEXT("party") ? TEXT("DOWNED") : TEXT("SLAIN")))
					: FString::Printf(TEXT("%s\n[%d/%d]"), *NewEnt.Name, FMath::Max(0, NewEnt.Hp), NewEnt.MaxHp);
				State->LabelComp->SetText(FText::FromString(Tag));
				if (NewEnt.Hp <= 0)
				{
					State->LabelComp->SetTextRenderColor(FColor(145, 145, 155));
				}
			}
			if (PrevEnt && NewEnt.Hp != PrevEnt->Hp)
			{
				if (NewEnt.Hp < PrevEnt->Hp)
				{
					if (Bridge && !bPlayedHitSfx)
					{
						Bridge->PlaySfx(TEXT("SFX_HitImpact"), 0.78f);
						bPlayedHitSfx = true;
					}
					if (State->bHasSkeletalAnim && State->AnimInstance.IsValid())
					{
						State->AnimInstance->TriggerAction(NewEnt.Hp <= 0 ? TEXT("downed") : TEXT("hit"));
					}
				}
				else if (NewEnt.Hp > PrevEnt->Hp)
				{
					if (Bridge && !bPlayedHealSfx)
					{
						Bridge->PlaySfx(TEXT("SFX_HealChime"), 0.72f);
						bPlayedHealSfx = true;
					}
				}
			}
		}
	}

	CachedEntities = Entities;
	UpdateSelectionRing(ActiveSelectedHeroId);
}

void AIWSceneBuilderActor::SpawnFloatingCombatText(const FVector& WorldPos, const FString& Text, const FColor& Color)
{
	UTextRenderComponent* TextComp = NewObject<UTextRenderComponent>(this);
	TextComp->SetupAttachment(SceneRoot);
	TextComp->RegisterComponent();
	TextComp->SetRelativeLocation(WorldPos);
	TextComp->SetHorizontalAlignment(EHTA_Center);
	TextComp->SetVerticalAlignment(EVRTA_TextCenter);
	TextComp->SetWorldSize(32.0f);
	TextComp->SetText(FText::FromString(Text));
	TextComp->SetTextRenderColor(Color);
	SpawnedComponents.Add(TextComp);

	FIWFloatingText FT;
	FT.TextComp = TextComp;
	FT.StartLoc = WorldPos;
	FT.Elapsed = 0.0f;
	FT.Lifetime = 1.4f;
	FloatingTexts.Add(FT);
}

void AIWSceneBuilderActor::SpawnImpactBurstAt(const FVector& EndLoc, const FLinearColor& Color, float Duration)
{
	UStaticMesh* BurstMesh = FallbackSphereMesh ? FallbackSphereMesh : FallbackCubeMesh;
	UMaterialInterface* BaseMat = DynamicVfxMaterial ? DynamicVfxMaterial : DefaultHoverGlowMaterial;
	if (!BurstMesh) return;

	UStaticMeshComponent* BurstComp = NewObject<UStaticMeshComponent>(this);
	BurstComp->SetStaticMesh(BurstMesh);
	BurstComp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	BurstComp->SetCastShadow(false);
	BurstComp->SetupAttachment(SceneRoot);
	BurstComp->RegisterComponent();
	BurstComp->SetRelativeLocation(EndLoc);
	BurstComp->SetRelativeScale3D(FVector(0.45f, 0.45f, 0.22f));
	if (BaseMat)
	{
		if (UMaterialInstanceDynamic* DynMat = UMaterialInstanceDynamic::Create(BaseMat, BurstComp))
		{
			DynMat->SetVectorParameterValue(TEXT("TintColor"), Color);
			DynMat->SetScalarParameterValue(TEXT("EmissiveStrength"), 5.5f);
			BurstComp->SetMaterial(0, DynMat);
		}
		else
		{
			BurstComp->SetMaterial(0, BaseMat);
		}
	}
	SpawnedComponents.Add(BurstComp);

	UPointLightComponent* BurstLight = NewObject<UPointLightComponent>(this);
	BurstLight->SetMobility(EComponentMobility::Movable);
	BurstLight->SetCastShadows(false);
	BurstLight->SetupAttachment(SceneRoot);
	BurstLight->RegisterComponent();
	BurstLight->SetRelativeLocation(EndLoc + FVector(0.0f, 0.0f, 60.0f));
	BurstLight->SetLightColor(Color);
	BurstLight->SetIntensityUnits(ELightUnits::Lumens);
	BurstLight->SetIntensity(3200.0f);
	BurstLight->SetAttenuationRadius(520.0f);
	SpawnedComponents.Add(BurstLight);

	FIWActionVfxItem Item;
	Item.MeshComp = BurstComp;
	Item.LightComp = BurstLight;
	Item.StartLoc = EndLoc;
	Item.EndLoc = EndLoc;
	Item.Elapsed = 0.0f;
	Item.Duration = Duration;
	Item.bIsImpactBurst = true;
	Item.Color = Color;
	ActiveVfxItems.Add(Item);

	if (UIWGameBridgeSubsystem* Bridge = GetGameInstance() ? GetGameInstance()->GetSubsystem<UIWGameBridgeSubsystem>() : nullptr)
	{
		const bool bIsArcane = (Color.B > Color.R);
		Bridge->PlaySfx(bIsArcane ? TEXT("SFX_SpellImpact") : TEXT("SFX_HitImpact"), 0.70f);
	}
}

void AIWSceneBuilderActor::SpawnActionVfx(const FString& EntityId, const FString& ActionType, int32 TargetX, int32 TargetZ)
{
	USceneComponent** RootPtr = EntityRoots.Find(EntityId);
	if (!RootPtr || !IsValid(*RootPtr)) return;

	const FVector CasterLoc = (*RootPtr)->GetRelativeLocation() + FVector(0.0f, 0.0f, 115.0f);
	int32 AimX = TargetX;
	int32 AimZ = TargetZ;
	for (const FIWEntity& Ent : CachedEntities)
	{
		if (Ent.Id == EntityId && AimX == Ent.X && AimZ == Ent.Z)
		{
			int32 BestDist = MAX_int32;
			for (const FIWEntity& Cand : CachedEntities)
			{
				if (Cand.Faction == TEXT("enemy") && Cand.Hp > 0)
				{
					const int32 D = FMath::Max(FMath::Abs(Cand.X - Ent.X), FMath::Abs(Cand.Z - Ent.Z));
					if (D < BestDist)
					{
						BestDist = D;
						AimX = Cand.X;
						AimZ = Cand.Z;
					}
				}
			}
			break;
		}
	}
	const int32 TargetElev = GetElevationAt(CachedBlueprint, AimX, AimZ);
	FVector TargetLoc = CellToWorld(static_cast<float>(AimX), static_cast<float>(AimZ), static_cast<float>(TargetElev)) + FVector(0.0f, 0.0f, 95.0f);
	if (CasterLoc.Equals(TargetLoc, 35.0f))
	{
		TargetLoc = CasterLoc + (*RootPtr)->GetRelativeRotation().Vector() * 240.0f;
	}
	const FString Lower = ActionType.ToLower();

	if (Lower.Contains(TEXT("cast")) || Lower.Contains(TEXT("spell")))
	{
		const FLinearColor ArcaneColor(0.55f, 0.34f, 1.0f, 1.0f);
		UStaticMesh* OrbMesh = FallbackSphereMesh ? FallbackSphereMesh : FallbackCylinderMesh;
		UMaterialInterface* BaseMat = DynamicVfxMaterial ? DynamicVfxMaterial : DefaultHoverGlowMaterial;
		if (!OrbMesh) return;

		UStaticMeshComponent* BoltComp = NewObject<UStaticMeshComponent>(this);
		BoltComp->SetStaticMesh(OrbMesh);
		BoltComp->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		BoltComp->SetCastShadow(false);
		BoltComp->SetupAttachment(SceneRoot);
		BoltComp->RegisterComponent();
		BoltComp->SetRelativeLocation(CasterLoc);
		BoltComp->SetRelativeScale3D(FVector(0.26f));
		if (BaseMat)
		{
			if (UMaterialInstanceDynamic* DynMat = UMaterialInstanceDynamic::Create(BaseMat, BoltComp))
			{
				DynMat->SetVectorParameterValue(TEXT("TintColor"), ArcaneColor);
				DynMat->SetScalarParameterValue(TEXT("EmissiveStrength"), 5.5f);
				BoltComp->SetMaterial(0, DynMat);
			}
			else
			{
				BoltComp->SetMaterial(0, BaseMat);
			}
		}
		SpawnedComponents.Add(BoltComp);

		UPointLightComponent* BoltLight = NewObject<UPointLightComponent>(this);
		BoltLight->SetMobility(EComponentMobility::Movable);
		BoltLight->SetCastShadows(false);
		BoltLight->SetupAttachment(SceneRoot);
		BoltLight->RegisterComponent();
		BoltLight->SetRelativeLocation(CasterLoc);
		BoltLight->SetLightColor(ArcaneColor);
		BoltLight->SetIntensityUnits(ELightUnits::Lumens);
		BoltLight->SetIntensity(2600.0f);
		BoltLight->SetAttenuationRadius(450.0f);
		SpawnedComponents.Add(BoltLight);

		FIWActionVfxItem BoltItem;
		BoltItem.MeshComp = BoltComp;
		BoltItem.LightComp = BoltLight;
		BoltItem.StartLoc = CasterLoc;
		BoltItem.EndLoc = TargetLoc;
		BoltItem.Elapsed = 0.0f;
		BoltItem.Duration = 0.38f;
		BoltItem.bIsImpactBurst = false;
		BoltItem.Color = ArcaneColor;
		ActiveVfxItems.Add(BoltItem);
	}
	else if (Lower.Contains(TEXT("attack")) || Lower.Contains(TEXT("bow")))
	{
		SpawnImpactBurstAt(TargetLoc, FLinearColor(1.0f, 0.42f, 0.16f, 1.0f), 0.30f);
	}
	else if (Lower.Contains(TEXT("heal")))
	{
		SpawnImpactBurstAt(TargetLoc, FLinearColor(0.24f, 0.94f, 0.56f, 1.0f), 0.42f);
	}
}

void AIWSceneBuilderActor::UpdateHoverTile(int32 CellX, int32 CellZ, bool bVisible)
{
	if (!HoverTileComp) return;
	if (!bVisible || CachedBlueprint.Id.IsEmpty() || CellX < 0 || CellZ < 0 || CellX >= CachedBlueprint.Width || CellZ >= CachedBlueprint.Depth)
	{
		HoverTileComp->SetVisibility(false);
		return;
	}
	const int32 Elev = GetElevationAt(CachedBlueprint, CellX, CellZ);
	const FVector Pos = CellToWorld(static_cast<float>(CellX), static_cast<float>(CellZ), static_cast<float>(Elev));
	HoverTileComp->SetRelativeLocation(Pos + FVector(0.0f, 0.0f, 2.5f));
	HoverTileComp->SetRelativeScale3D(FVector(1.42f, 1.42f, 0.03f));
	HoverTileComp->SetVisibility(true);
}

void AIWSceneBuilderActor::UpdateSelectionRing(const FString& EntityId)
{
	ActiveSelectedHeroId = EntityId;
	if (!SelectionRingComp) return;
	if (EntityId.IsEmpty())
	{
		SelectionRingComp->SetVisibility(false);
		return;
	}
	if (USceneComponent** RootPtr = EntityRoots.Find(EntityId))
	{
		if (IsValid(*RootPtr))
		{
			SelectionRingComp->SetRelativeLocation((*RootPtr)->GetRelativeLocation() + FVector(0.0f, 0.0f, 2.0f));
			SelectionRingComp->SetRelativeScale3D(FVector(1.05f, 1.05f, 0.03f));
			SelectionRingComp->SetVisibility(true);
			return;
		}
	}
	SelectionRingComp->SetVisibility(false);
}

void AIWSceneBuilderActor::MoveEntityToCell(const FString& EntityId, int32 CellX, int32 CellZ)
{
	for (FIWEntity& Ent : CachedEntities)
	{
		if (Ent.Id == EntityId)
		{
			Ent.X = CellX;
			Ent.Z = CellZ;
			break;
		}
	}
	const int32 Elev = GetElevationAt(CachedBlueprint, CellX, CellZ);
	const FVector TargetPos = CellToWorld(static_cast<float>(CellX), static_cast<float>(CellZ), static_cast<float>(Elev));
	TArray<FVector> Pts;
	Pts.Add(TargetPos);
	StartSmoothPathLocomotion(EntityId, Pts, FIntPoint(CellX, CellZ));
}

bool AIWSceneBuilderActor::GetEntityWorldLocation(const FString& EntityId, FVector& OutLocation) const
{
	if (USceneComponent* const* RootPtr = EntityRoots.Find(EntityId))
	{
		if (IsValid(*RootPtr))
		{
			OutLocation = (*RootPtr)->GetRelativeLocation();
			return true;
		}
	}
	return false;
}

bool AIWSceneBuilderActor::GetEntityLocomotionSample(const FString& EntityId, float& OutSpeed, float& OutForwardYawErrDeg, bool& bOutIsMoving) const
{
	const FIWEntityLocomotion* Loco = ActiveLocomotions.Find(EntityId);
	bOutIsMoving = (Loco != nullptr);
	OutSpeed = Loco ? Loco->CurrentSpeed : 0.0f;
	OutForwardYawErrDeg = 0.0f;
	if (!Loco) return false;

	if (USceneComponent* const* RootPtr = EntityRoots.Find(EntityId))
	{
		if (IsValid(*RootPtr))
		{
			FVector Tan = FVector::ForwardVector;
			SamplePathAtDistance(*Loco, Loco->TraveledDistance, Tan);
			const FVector FlatTan(Tan.X, Tan.Y, 0.0f);
			if (!FlatTan.IsNearlyZero(0.01f))
			{
				const float TanYaw = FlatTan.Rotation().Yaw;
				const float RootYaw = (*RootPtr)->GetRelativeRotation().Yaw;
				OutForwardYawErrDeg = FMath::Abs(FMath::FindDeltaAngleDegrees(RootYaw, TanYaw));
			}
		}
	}
	return true;
}

void AIWSceneBuilderActor::TriggerTestPathWalk(const FString& EntityId, const TArray<FIWGridPoint>& PathCells)
{
	HandleEntityPathMoved(EntityId, PathCells);
}

bool AIWSceneBuilderActor::FindEntityAtCell(int32 CellX, int32 CellZ, FIWEntity& OutEntity) const
{
	for (const FIWEntity& Ent : CachedEntities)
	{
		if (Ent.Hp > 0 && Ent.X == CellX && Ent.Z == CellZ)
		{
			OutEntity = Ent;
			return true;
		}
	}
	return false;
}

bool AIWSceneBuilderActor::FindInteractableAtCell(int32 CellX, int32 CellZ, FIWInteractable& OutInteractable) const
{
	for (const FIWInteractable& Item : CachedBlueprint.Interactables)
	{
		if (!Item.bHidden && Item.X == CellX && Item.Z == CellZ)
		{
			OutInteractable = Item;
			return true;
		}
	}
	return false;
}

bool AIWSceneBuilderActor::FindExitAtCell(int32 CellX, int32 CellZ, FIWExit& OutExit) const
{
	for (const FIWExit& Exit : CachedBlueprint.Exits)
	{
		if (Exit.X == CellX && Exit.Z == CellZ)
		{
			OutExit = Exit;
			return true;
		}
	}
	return false;
}

void AIWSceneBuilderActor::RunAnimationUprightAudit(int32& OutTotalChecked, int32& OutUprightCount, float& OutMaxAttachmentDimCm) const
{
	OutTotalChecked = 0;
	OutUprightCount = 0;
	OutMaxAttachmentDimCm = 0.0f;

	TSet<USceneComponent*> DownedRoots;
	for (const FIWEntity& Ent : CachedEntities)
	{
		if (Ent.Hp <= 0)
		{
			if (USceneComponent* const* RootPtr = EntityRoots.Find(Ent.Id))
			{
				if (*RootPtr) DownedRoots.Add(*RootPtr);
			}
		}
	}

	TArray<USkeletalMeshComponent*> SkelComps;
	GetComponents<USkeletalMeshComponent>(SkelComps);
	for (USkeletalMeshComponent* Skel : SkelComps)
	{
		if (!Skel || !Skel->IsVisible() || !Skel->GetSkeletalMeshAsset())
		{
			continue;
		}
		if (DownedRoots.Contains(Skel) || DownedRoots.Contains(Skel->GetAttachParent()))
		{
			continue;
		}

		FName HeadBone = NAME_None;
		if (Skel->GetBoneIndex(TEXT("Head")) != INDEX_NONE) HeadBone = TEXT("Head");
		else if (Skel->GetBoneIndex(TEXT("Neck")) != INDEX_NONE) HeadBone = TEXT("Neck");
		else if (Skel->GetBoneIndex(TEXT("Spine2")) != INDEX_NONE) HeadBone = TEXT("Spine2");

		const FVector RootPos = (Skel->GetBoneIndex(TEXT("Root")) != INDEX_NONE)
			? Skel->GetBoneLocation(TEXT("Root"), EBoneSpaces::WorldSpace)
			: Skel->GetComponentLocation();

		float DeltaZ = Skel->Bounds.BoxExtent.Z * 2.0f;
		bool bUpright = false;
		if (HeadBone != NAME_None)
		{
			const FVector HeadPos = Skel->GetBoneLocation(HeadBone, EBoneSpaces::WorldSpace);
			DeltaZ = HeadPos.Z - RootPos.Z;
			bUpright = (DeltaZ > 45.0f);
		}
		else
		{
			bUpright = (Skel->Bounds.BoxExtent.Z >= 35.0f && Skel->Bounds.BoxExtent.Z >= Skel->Bounds.BoxExtent.X * 0.55f);
		}

		++OutTotalChecked;
		if (bUpright)
		{
			++OutUprightCount;
		}

		UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SKEL %s DeltaZ=%.1f Bounds=(%.1f,%.1f,%.1f) Upright=%d"),
			*Skel->GetSkeletalMeshAsset()->GetName(),
			DeltaZ,
			Skel->Bounds.BoxExtent.X,
			Skel->Bounds.BoxExtent.Y,
			Skel->Bounds.BoxExtent.Z,
			bUpright ? 1 : 0);
	}

	TArray<UStaticMeshComponent*> StaticComps;
	GetComponents<UStaticMeshComponent>(StaticComps);
	for (UStaticMeshComponent* StaticComp : StaticComps)
	{
		if (!StaticComp || !StaticComp->IsVisible()) continue;
		if (Cast<USkeletalMeshComponent>(StaticComp->GetAttachParent()))
		{
			const float MaxDim = StaticComp->Bounds.BoxExtent.GetMax() * 2.0f;
			OutMaxAttachmentDimCm = FMath::Max(OutMaxAttachmentDimCm, MaxDim);
			if (MaxDim > 260.0f)
			{
				UE_LOG(LogInfinityWorld, Warning, TEXT("[IWAutoTest] OVERSIZE_ATTACH %s DimCm=%.1f"), *StaticComp->GetName(), MaxDim);
			}
		}
	}

	UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] AUDIT Checked=%d Upright=%d Fallen=%d MaxAttachDimCm=%.1f"),
		OutTotalChecked,
		OutUprightCount,
		OutTotalChecked - OutUprightCount,
		OutMaxAttachmentDimCm);
}

void AIWSceneBuilderActor::CountRenderedEntitiesByFaction(int32& OutParty, int32& OutEnemy, int32& OutNpc) const
{
	OutParty = 0;
	OutEnemy = 0;
	OutNpc = 0;
	TMap<FString, FIWEntity> ById;
	for (const FIWEntity& Ent : CachedEntities)
	{
		ById.Add(Ent.Id, Ent);
	}
	for (const TPair<FString, USceneComponent*>& Pair : EntityRoots)
	{
		if (!IsValid(Pair.Value)) continue;
		const FIWEntity* EntPtr = ById.Find(Pair.Key);
		if (!EntPtr)
		{
			// Orphaned root without a matching entity counts as stale enemy/ghost
			++OutEnemy;
			continue;
		}
		if (EntPtr->Faction == TEXT("party"))
		{
			++OutParty;
		}
		else if (EntPtr->Faction == TEXT("npc") || EntPtr->bIsNpc)
		{
			++OutNpc;
		}
		else
		{
			++OutEnemy;
		}
	}
}
