#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "IWTacticalCameraPawn.generated.h"

class USpringArmComponent;
class UCameraComponent;

/**
 * Baldur's Gate 3-style isometric/top-down tactical camera pawn.
 * Supports smooth WASD pan, Q/E or right-drag orbit, Mouse Wheel zoom with pitch curve,
 * and world-to-InfinityWorld-grid-cell conversion.
 */
UCLASS()
class INFINITYWORLDUE_API AIWTacticalCameraPawn : public APawn
{
	GENERATED_BODY()

public:
	AIWTacticalCameraPawn();

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Camera")
	USceneComponent* RootPivot;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Camera")
	USpringArmComponent* SpringArm;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "InfinityWorld|Camera")
	UCameraComponent* Camera;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	float PanSpeed = 1400.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	float OrbitSpeed = 95.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	float MinZoomDistance = 450.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	float MaxZoomDistance = 3200.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	float ZoomStep = 180.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	float CellSizeCm = 150.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	bool bAutoOrbitDiorama = true;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "InfinityWorld|Camera")
	float AutoOrbitSpeed = 8.5f;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Camera")
	void SetAutoOrbitDiorama(bool bEnabled);

	virtual void Tick(float DeltaTime) override;
	virtual void SetupPlayerInputComponent(class UInputComponent* PlayerInputComponent) override;

	UFUNCTION(BlueprintPure, Category = "InfinityWorld|Grid")
	FIntPoint WorldLocationToGridCell(const FVector& WorldLocation) const;

	UFUNCTION(BlueprintCallable, Category = "InfinityWorld|Camera")
	void FocusOnWorldLocation(const FVector& WorldLocation);

protected:
	void OnMoveForward(float Value);
	void OnMoveRight(float Value);
	void OnOrbitYaw(float Value);
	void OnZoom(float Value);

private:
	float TargetArmLength = 540.0f;
	float ForwardInput = 0.0f;
	float RightInput = 0.0f;
	float OrbitInput = 0.0f;
	float LandingSwayTime = 0.0f;

	void UpdateCameraPitchFromZoom();
};
