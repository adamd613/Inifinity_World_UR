#include "IWTacticalCameraPawn.h"
#include "GameFramework/SpringArmComponent.h"
#include "Camera/CameraComponent.h"
#include "Components/InputComponent.h"

AIWTacticalCameraPawn::AIWTacticalCameraPawn()
{
	PrimaryActorTick.bCanEverTick = true;

	RootPivot = CreateDefaultSubobject<USceneComponent>(TEXT("RootPivot"));
	RootComponent = RootPivot;

	SpringArm = CreateDefaultSubobject<USpringArmComponent>(TEXT("SpringArm"));
	SpringArm->SetupAttachment(RootPivot);
	SpringArm->bDoCollisionTest = false;
	SpringArm->TargetArmLength = TargetArmLength;
	SpringArm->SetRelativeRotation(FRotator(-9.0f, 0.0f, 0.0f));
	SpringArm->bEnableCameraLag = true;
	SpringArm->CameraLagSpeed = 6.0f;

	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("TacticalCamera"));
	Camera->SetupAttachment(SpringArm, USpringArmComponent::SocketName);
}

void AIWTacticalCameraPawn::SetupPlayerInputComponent(UInputComponent* PlayerInputComponent)
{
	Super::SetupPlayerInputComponent(PlayerInputComponent);

	PlayerInputComponent->BindAxis(TEXT("IW_MoveForward"), this, &AIWTacticalCameraPawn::OnMoveForward);
	PlayerInputComponent->BindAxis(TEXT("IW_MoveRight"), this, &AIWTacticalCameraPawn::OnMoveRight);
	PlayerInputComponent->BindAxis(TEXT("IW_OrbitYaw"), this, &AIWTacticalCameraPawn::OnOrbitYaw);
	PlayerInputComponent->BindAxis(TEXT("IW_Zoom"), this, &AIWTacticalCameraPawn::OnZoom);
}

void AIWTacticalCameraPawn::OnMoveForward(float Value)
{
	ForwardInput = Value;
}

void AIWTacticalCameraPawn::OnMoveRight(float Value)
{
	RightInput = Value;
}

void AIWTacticalCameraPawn::OnOrbitYaw(float Value)
{
	OrbitInput = Value;
}

void AIWTacticalCameraPawn::OnZoom(float Value)
{
	if (FMath::IsNearlyZero(Value)) return;
	TargetArmLength = FMath::Clamp(TargetArmLength - Value * ZoomStep, MinZoomDistance, MaxZoomDistance);
}

void AIWTacticalCameraPawn::UpdateCameraPitchFromZoom()
{
	const float Alpha = (SpringArm->TargetArmLength - MinZoomDistance) / FMath::Max(1.0f, MaxZoomDistance - MinZoomDistance);
	const float Pitch = FMath::Lerp(-28.0f, -62.0f, FMath::Clamp(Alpha, 0.0f, 1.0f));
	FRotator Rot = SpringArm->GetRelativeRotation();
	Rot.Pitch = Pitch;
	SpringArm->SetRelativeRotation(Rot);
}

void AIWTacticalCameraPawn::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);

	if (bAutoOrbitDiorama)
	{
		LandingSwayTime += DeltaTime;
		const FVector TargetLoc(60.0f, 0.0f, 185.0f);
		SetActorLocation(FMath::VInterpTo(GetActorLocation(), TargetLoc, DeltaTime, 3.0f));

		TargetArmLength = 720.0f;
		SpringArm->TargetArmLength = FMath::FInterpTo(SpringArm->TargetArmLength, TargetArmLength, DeltaTime, 3.5f);

		const float SwayYaw = -22.0f + FMath::Sin(LandingSwayTime * 0.22f) * 3.5f;
		const float SwayPitch = -24.0f + FMath::Sin(LandingSwayTime * 0.16f) * 1.2f;
		const FRotator CurRot = SpringArm->GetRelativeRotation();
		SpringArm->SetRelativeRotation(FMath::RInterpTo(CurRot, FRotator(SwayPitch, SwayYaw, 0.0f), DeltaTime, 3.5f));
		return;
	}

	if (!FMath::IsNearlyZero(OrbitInput))
	{
		FRotator Rot = SpringArm->GetRelativeRotation();
		Rot.Yaw += OrbitInput * OrbitSpeed * DeltaTime;
		SpringArm->SetRelativeRotation(Rot);
	}

	if (!FMath::IsNearlyZero(ForwardInput) || !FMath::IsNearlyZero(RightInput))
	{
		const FRotator YawOnly(0.0f, SpringArm->GetRelativeRotation().Yaw, 0.0f);
		const FVector ForwardDir = FRotationMatrix(YawOnly).GetUnitAxis(EAxis::X);
		const FVector RightDir = FRotationMatrix(YawOnly).GetUnitAxis(EAxis::Y);
		const FVector Delta = (ForwardDir * ForwardInput + RightDir * RightInput).GetSafeNormal() * PanSpeed * DeltaTime;
		AddActorWorldOffset(Delta);
	}

	SpringArm->TargetArmLength = FMath::FInterpTo(SpringArm->TargetArmLength, TargetArmLength, DeltaTime, 10.0f);
	UpdateCameraPitchFromZoom();
}

FIntPoint AIWTacticalCameraPawn::WorldLocationToGridCell(const FVector& WorldLocation) const
{
	return FIntPoint(
		FMath::FloorToInt(WorldLocation.X / CellSizeCm),
		FMath::FloorToInt(WorldLocation.Y / CellSizeCm));
}

void AIWTacticalCameraPawn::SetAutoOrbitDiorama(bool bEnabled)
{
	const bool bLeavingLanding = (bAutoOrbitDiorama && !bEnabled);
	bAutoOrbitDiorama = bEnabled;
	if (bLeavingLanding)
	{
		TargetArmLength = 1050.0f;
		SpringArm->SetRelativeRotation(FRotator(-48.0f, 45.0f, 0.0f));
	}
}

void AIWTacticalCameraPawn::FocusOnWorldLocation(const FVector& WorldLocation)
{
	SetAutoOrbitDiorama(false);
	SetActorLocation(WorldLocation + FVector(0.0f, 0.0f, 40.0f));
}
