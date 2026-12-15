#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimInstanceProxy.h"
#include "IWCharacterAnimInstance.generated.h"

class UAnimSequence;

UENUM()
enum class EIWAnimClipSlot : uint8
{
	Idle,
	IdleFidget1,
	IdleFidget2,
	Walk,
	Run,
	AttackMelee,
	CastSpell,
	ShootBow,
	Interact,
	HitFlinch,
	Downed
};

/**
 * Worker-thread-safe animation proxy providing seamless bone-space crossfading
 * between UAnimSequence clips without requiring pre-authored AnimBlueprint graphs.
 */
USTRUCT()
struct INFINITYWORLDUE_API FIWCharacterAnimProxy : public FAnimInstanceProxy
{
	GENERATED_BODY()

	FIWCharacterAnimProxy() = default;
	explicit FIWCharacterAnimProxy(UAnimInstance* InAnimInstance)
		: FAnimInstanceProxy(InAnimInstance)
	{
	}

	virtual void PreUpdate(UAnimInstance* InAnimInstance, float DeltaSeconds) override;
	virtual void Update(float DeltaSeconds) override;
	virtual bool Evaluate(FPoseContext& Output) override;

	UAnimSequence* CurrentSequence = nullptr;
	float CurrentTime = 0.0f;
	bool bCurrentLooping = true;
	float CurrentPlayRate = 1.0f;

	UAnimSequence* PrevSequence = nullptr;
	float PrevTime = 0.0f;
	bool bPrevLooping = true;
	float PrevPlayRate = 1.0f;

	float BlendElapsed = 0.25f;
	float BlendDuration = 0.20f;
	bool bOneShotActive = false;
	bool bCurrentDowned = false;

	// Continuous grounded locomotion state
	UAnimSequence* IdleSeq = nullptr;
	UAnimSequence* WalkSeq = nullptr;
	UAnimSequence* RunSeq = nullptr;
	float TargetSpeed = 0.0f;
	float TargetYawRate = 0.0f;
	bool bCombatStance = false;
	float StrideScale = 1.0f;

	float SmoothedSpeed = 0.0f;
	float SmoothedYawRate = 0.0f;
	float LocomotionPhase = 0.0f;
	float PrevLocomotionPhase = 0.0f;
	float WalkBlendAlpha = 0.0f;
	float RunBlendAlpha = 0.0f;
	bool bFootstepTriggered = false;
	float LastFootstepIntensity = 0.7f;

	void BeginCrossfade(UAnimSequence* NextSeq, bool bLoop, float PlayRate, float InBlendDuration, float InitialTime = 0.0f);
};

/**
 * Runtime C++ UAnimInstance for all Infinity World characters, NPCs, and monsters.
 * Handles speed-matched Idle <-> Walk <-> Jog blending, stride phasing, turn banking,
 * combat idle stances, footstep events, one-shot actions, and collapsed downed states.
 */
UCLASS()
class INFINITYWORLDUE_API UIWCharacterAnimInstance : public UAnimInstance
{
	GENERATED_BODY()

public:
	virtual void NativeInitializeAnimation() override;
	virtual void NativeUpdateAnimation(float DeltaSeconds) override;
	virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;
	virtual void DestroyAnimInstanceProxy(FAnimInstanceProxy* InProxy) override;

	/** Populate the character/creature's animation clips from AssetRegistry lookup. */
	void SetClipSet(const TMap<FName, UAnimSequence*>& InClips, float InitialIdlePhaseNormalized = 0.0f);

	/** Continuous locomotion update called every tick with actual velocity, yaw rate, combat stance, and height scale. */
	void UpdateLocomotion(float SpeedCmPerSec, float YawRateDegPerSec, float RemainingDistCm, bool bInCombat, float InHeightScale = 1.0f);

	/** Compatibility helper forwarding binary moving/speed into continuous locomotion. */
	void SetMoving(bool bInMoving, float SpeedCmPerSec = 240.0f);

	/** Returns true once per foot-strike phase crossing while walking or jogging. */
	bool ConsumeFootstepEvent(float& OutStrideIntensity);

	/** Trigger a high-priority combat/interaction one-shot ("attack", "cast", "bow", "interact", "hit", "downed"). */
	void TriggerAction(const FString& ActionType);

	/** Put entity into persistent collapsed state (or revive to idle). */
	void SetDowned(bool bInDowned);

	bool HasAnyClips() const;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> IdleAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> CombatIdleAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> IdleFidget1Anim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> IdleFidget2Anim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> WalkAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> RunAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> AttackMeleeAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> CastSpellAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> ShootBowAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> InteractAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> HitFlinchAnim = nullptr;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> DownedAnim = nullptr;

private:
	friend struct FIWCharacterAnimProxy;

	FIWCharacterAnimProxy AnimProxy;

	bool bMoving = false;
	float CurrentMoveSpeed = 0.0f;
	float CurrentYawRate = 0.0f;
	float CurrentRemainingDist = 0.0f;
	bool bInCombat = false;
	float HeightScale = 1.0f;
	bool bHasPendingFootstep = false;
	float PendingFootstepIntensity = 0.7f;
	bool bDowned = false;
	float NextFidgetCountdown = 6.0f;
	float PendingInitialIdleTime = 0.0f;
	bool bPendingClipReset = false;

	FString PendingActionType;
	bool bHasPendingAction = false;

	UAnimSequence* ResolveBaseIdleSequence() const;
	UAnimSequence* ResolveActionSequence(const FString& ActionType, bool& bOutLoop, float& OutBlendTime) const;
};
