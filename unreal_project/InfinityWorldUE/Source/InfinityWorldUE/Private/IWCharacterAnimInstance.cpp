#include "IWCharacterAnimInstance.h"
#include "Animation/AnimSequence.h"
#include "Animation/AnimationPoseData.h"
#include "AnimationRuntime.h"
#include "Animation/AnimTypes.h"

namespace
{
	UAnimSequence* FindClipByPriority(const TMap<FName, UAnimSequence*>& Clips, std::initializer_list<const TCHAR*> Keys)
	{
		for (const TCHAR* Key : Keys)
		{
			if (UAnimSequence* const* Found = Clips.Find(FName(Key)))
			{
				if (IsValid(*Found))
				{
					return *Found;
				}
			}
		}
		return nullptr;
	}
}

void FIWCharacterAnimProxy::BeginCrossfade(UAnimSequence* NextSeq, bool bLoop, float PlayRate, float InBlendDuration, float InitialTime)
{
	if (!NextSeq)
	{
		return;
	}
	if (NextSeq == CurrentSequence && !bOneShotActive && bCurrentLooping == bLoop)
	{
		CurrentPlayRate = PlayRate;
		return;
	}

	if (CurrentSequence)
	{
		PrevSequence = CurrentSequence;
		PrevTime = CurrentTime;
		bPrevLooping = bCurrentLooping;
		PrevPlayRate = CurrentPlayRate;
		BlendDuration = FMath::Max(0.05f, InBlendDuration);
		BlendElapsed = 0.0f;
	}
	else
	{
		PrevSequence = nullptr;
		BlendElapsed = 1.0f;
		BlendDuration = 0.1f;
	}

	CurrentSequence = NextSeq;
	CurrentTime = InitialTime;
	bCurrentLooping = bLoop;
	CurrentPlayRate = FMath::Max(0.1f, PlayRate);
}

void FIWCharacterAnimProxy::PreUpdate(UAnimInstance* InAnimInstance, float DeltaSeconds)
{
	FAnimInstanceProxy::PreUpdate(InAnimInstance, DeltaSeconds);

	UIWCharacterAnimInstance* IWInst = Cast<UIWCharacterAnimInstance>(InAnimInstance);
	if (!IWInst)
	{
		return;
	}
	bCurrentDowned = IWInst->bDowned;

	// Propagate worker-detected heel strike back to the game thread before copying new locomotion state
	if (bFootstepTriggered)
	{
		IWInst->bHasPendingFootstep = true;
		IWInst->PendingFootstepIntensity = LastFootstepIntensity;
		bFootstepTriggered = false;
	}

	TargetSpeed = IWInst->CurrentMoveSpeed;
	TargetYawRate = IWInst->CurrentYawRate;
	bCombatStance = IWInst->bInCombat;
	StrideScale = FMath::Clamp(IWInst->HeightScale, 0.55f, 1.55f);

	UAnimSequence* PreferredIdle = IWInst->ResolveBaseIdleSequence();
	IdleSeq = PreferredIdle;
	WalkSeq = IWInst->WalkAnim.Get();
	RunSeq = IWInst->RunAnim.Get();

	if (IWInst->bPendingClipReset)
	{
		IWInst->bPendingClipReset = false;
		bOneShotActive = false;
		if (IWInst->bDowned && IWInst->DownedAnim)
		{
			BeginCrossfade(IWInst->DownedAnim, false, 1.0f, 0.15f, IWInst->DownedAnim->GetPlayLength());
		}
		else if (PreferredIdle)
		{
			const float Len = FMath::Max(0.05f, PreferredIdle->GetPlayLength());
			BeginCrossfade(PreferredIdle, true, 1.0f, 0.05f, FMath::Fmod(IWInst->PendingInitialIdleTime, Len));
		}
	}

	if (IWInst->bHasPendingAction)
	{
		IWInst->bHasPendingAction = false;
		bool bActionLoop = false;
		float ActionBlend = 0.12f;
		if (UAnimSequence* ActionSeq = IWInst->ResolveActionSequence(IWInst->PendingActionType, bActionLoop, ActionBlend))
		{
			bOneShotActive = !bActionLoop;
			BeginCrossfade(ActionSeq, bActionLoop, 1.0f, ActionBlend, 0.0f);
		}
	}
	else if (IWInst->bDowned)
	{
		if (IWInst->DownedAnim && CurrentSequence != IWInst->DownedAnim)
		{
			bOneShotActive = false;
			BeginCrossfade(IWInst->DownedAnim, false, 1.0f, 0.18f, 0.0f);
		}
	}
	else if (!bOneShotActive)
	{
		if (TargetSpeed > 15.0f || SmoothedSpeed > 12.0f)
		{
			// Ensure base idle track stays on the active stance while continuous Walk/Run blending runs in Evaluate()
			if (PreferredIdle && CurrentSequence != PreferredIdle)
			{
				BeginCrossfade(PreferredIdle, true, 1.0f, 0.16f, 0.0f);
			}
		}
		else
		{
			IWInst->NextFidgetCountdown -= DeltaSeconds;
			const bool bPlayingFidget =
				(CurrentSequence == IWInst->IdleFidget1Anim && IWInst->IdleFidget1Anim != nullptr) ||
				(CurrentSequence == IWInst->IdleFidget2Anim && IWInst->IdleFidget2Anim != nullptr);

			if (bPlayingFidget && CurrentSequence)
			{
				const float Len = FMath::Max(0.05f, CurrentSequence->GetPlayLength());
				if (CurrentTime >= Len - 0.12f && PreferredIdle)
				{
					BeginCrossfade(PreferredIdle, true, 1.0f, 0.25f, 0.0f);
				}
			}
			else if (IWInst->NextFidgetCountdown <= 0.0f && (IWInst->IdleFidget1Anim || IWInst->IdleFidget2Anim))
			{
				IWInst->NextFidgetCountdown = FMath::FRandRange(7.5f, 15.0f);
				UAnimSequence* ChosenFidget = nullptr;
				if (IWInst->IdleFidget1Anim && IWInst->IdleFidget2Anim)
				{
					ChosenFidget = FMath::RandBool() ? IWInst->IdleFidget1Anim.Get() : IWInst->IdleFidget2Anim.Get();
				}
				else
				{
					ChosenFidget = IWInst->IdleFidget1Anim ? IWInst->IdleFidget1Anim.Get() : IWInst->IdleFidget2Anim.Get();
				}
				if (ChosenFidget)
				{
					BeginCrossfade(ChosenFidget, false, 1.0f, 0.24f, 0.0f);
				}
			}
			else if (PreferredIdle && CurrentSequence != PreferredIdle && !bPlayingFidget)
			{
				BeginCrossfade(PreferredIdle, true, 1.0f, 0.22f, 0.0f);
			}
		}
	}
	else
	{
		// Return smoothly to idle/combat stance (and continuous locomotion blend if moving) once one-shot finishes
		if (CurrentSequence)
		{
			const float Len = FMath::Max(0.05f, CurrentSequence->GetPlayLength());
			if (CurrentTime >= Len - 0.10f)
			{
				bOneShotActive = false;
				if (PreferredIdle)
				{
					BeginCrossfade(PreferredIdle, true, 1.0f, 0.20f, 0.0f);
				}
			}
		}
	}
}

void FIWCharacterAnimProxy::Update(float DeltaSeconds)
{
	if (BlendElapsed < BlendDuration)
	{
		BlendElapsed += DeltaSeconds;
	}

	auto AdvanceClipTime = [DeltaSeconds](UAnimSequence* Seq, float& TimeRef, bool bLoop, float PlayRate)
	{
		if (!Seq) return;
		const float PlayLen = Seq->GetPlayLength();
		if (PlayLen <= KINDA_SMALL_NUMBER)
		{
			TimeRef = 0.0f;
			return;
		}
		TimeRef += DeltaSeconds * PlayRate;
		if (bLoop)
		{
			TimeRef = FMath::Fmod(TimeRef, PlayLen);
			if (TimeRef < 0.0f) TimeRef += PlayLen;
		}
		else
		{
			TimeRef = FMath::Clamp(TimeRef, 0.0f, PlayLen);
		}
	};

	AdvanceClipTime(CurrentSequence, CurrentTime, bCurrentLooping, CurrentPlayRate);
	if (PrevSequence && BlendElapsed < BlendDuration)
	{
		AdvanceClipTime(PrevSequence, PrevTime, bPrevLooping, PrevPlayRate);
	}

	// Smooth velocity & angular velocity + stride-matched normalized locomotion phase
	SmoothedSpeed = FMath::FInterpTo(SmoothedSpeed, TargetSpeed, DeltaSeconds, 11.0f);
	SmoothedYawRate = FMath::FInterpTo(SmoothedYawRate, TargetYawRate, DeltaSeconds, 9.0f);

	WalkBlendAlpha = FMath::Clamp((SmoothedSpeed - 12.0f) / 85.0f, 0.0f, 1.0f);
	RunBlendAlpha = FMath::Clamp((SmoothedSpeed - 225.0f) / 110.0f, 0.0f, 1.0f);

	if (!bCurrentDowned && !bOneShotActive && WalkBlendAlpha > 0.02f)
	{
		const float NominalWalk = 170.0f * StrideScale;
		const float NominalRun = 330.0f * StrideScale;
		const float EffectiveStrideSpeed = FMath::Lerp(NominalWalk, NominalRun, RunBlendAlpha);
		const float CyclesPerSec = FMath::Clamp(SmoothedSpeed / FMath::Max(60.0f, EffectiveStrideSpeed), 0.35f, 1.75f);

		PrevLocomotionPhase = LocomotionPhase;
		const float RawNext = LocomotionPhase + DeltaSeconds * CyclesPerSec;
		LocomotionPhase = FMath::Fmod(RawNext, 1.0f);
		if (LocomotionPhase < 0.0f) LocomotionPhase += 1.0f;

		if (WalkBlendAlpha > 0.35f)
		{
			auto CrossedPhase = [](float PrevP, float NextP, bool bWrapped, float Threshold) -> bool
			{
				if (!bWrapped)
				{
					return (PrevP < Threshold && NextP >= Threshold);
				}
				return (PrevP < Threshold) || (NextP >= Threshold);
			};
			const bool bWrapped = (RawNext >= 1.0f);
			if (CrossedPhase(PrevLocomotionPhase, LocomotionPhase, bWrapped, 0.08f) ||
				CrossedPhase(PrevLocomotionPhase, LocomotionPhase, bWrapped, 0.58f))
			{
				bFootstepTriggered = true;
				LastFootstepIntensity = FMath::Lerp(0.55f, 1.0f, FMath::Max(WalkBlendAlpha, RunBlendAlpha));
			}
		}
	}
	else if (WalkBlendAlpha < 0.02f)
	{
		LocomotionPhase = 0.0f;
		PrevLocomotionPhase = 0.0f;
	}
}

bool FIWCharacterAnimProxy::Evaluate(FPoseContext& Output)
{
	if (!Output.Pose.GetBoneContainer().IsValid())
	{
		return false;
	}

	Output.ResetToRefPose();
	USkeleton* ProxySkel = GetSkeleton();
	if (!ProxySkel || !CurrentSequence || CurrentSequence->GetSkeleton() != ProxySkel)
	{
		return true;
	}

	FAnimationPoseData CurrentPoseData(Output);
	FAnimExtractContext ExtractCtx(static_cast<double>(CurrentTime), false);
	ExtractCtx.bLooping = bCurrentLooping;
	CurrentSequence->GetAnimationPose(CurrentPoseData, ExtractCtx);

	if (PrevSequence && PrevSequence != CurrentSequence && PrevSequence->GetSkeleton() == ProxySkel &&
		BlendDuration > KINDA_SMALL_NUMBER && BlendElapsed < BlendDuration)
	{
		FPoseContext PrevContext(Output);
		PrevContext.ResetToRefPose();
		FAnimationPoseData PrevPoseData(PrevContext);
		FAnimExtractContext PrevCtx(static_cast<double>(PrevTime), false);
		PrevCtx.bLooping = bPrevLooping;
		PrevSequence->GetAnimationPose(PrevPoseData, PrevCtx);

		const float Alpha = FMath::Clamp(BlendElapsed / BlendDuration, 0.0f, 1.0f);
		const float SmoothAlpha = FMath::SmoothStep(0.0f, 1.0f, Alpha);
		FAnimationRuntime::BlendTwoPosesTogetherInPlace(CurrentPoseData, PrevPoseData, SmoothAlpha);
	}

	// Continuous Idle <-> Walk <-> Jog phase-synced locomotion blend
	if (!bCurrentDowned && !bOneShotActive && WalkBlendAlpha > 0.01f && WalkSeq && WalkSeq->GetSkeleton() == ProxySkel)
	{
		FPoseContext WalkContext(Output);
		WalkContext.ResetToRefPose();
		FAnimationPoseData WalkPoseData(WalkContext);
		const float WalkTime = LocomotionPhase * FMath::Max(0.05f, WalkSeq->GetPlayLength());
		FAnimExtractContext WalkCtx(static_cast<double>(WalkTime), false);
		WalkCtx.bLooping = true;
		WalkSeq->GetAnimationPose(WalkPoseData, WalkCtx);

		if (RunBlendAlpha > 0.01f && RunSeq && RunSeq != WalkSeq && RunSeq->GetSkeleton() == ProxySkel)
		{
			FPoseContext RunContext(Output);
			RunContext.ResetToRefPose();
			FAnimationPoseData RunPoseData(RunContext);
			const float RunTime = LocomotionPhase * FMath::Max(0.05f, RunSeq->GetPlayLength());
			FAnimExtractContext RunCtx(static_cast<double>(RunTime), false);
			RunCtx.bLooping = true;
			RunSeq->GetAnimationPose(RunPoseData, RunCtx);

			const float SmoothRun = FMath::SmoothStep(0.0f, 1.0f, RunBlendAlpha);
			// BlendTwoPosesTogetherInPlace blends A (weight 1-Alpha) and B (weight Alpha), so invert Alpha
			FAnimationRuntime::BlendTwoPosesTogetherInPlace(WalkPoseData, RunPoseData, 1.0f - SmoothRun);
		}

		const float SmoothWalk = FMath::SmoothStep(0.0f, 1.0f, WalkBlendAlpha);
		FAnimationRuntime::BlendTwoPosesTogetherInPlace(CurrentPoseData, WalkPoseData, 1.0f - SmoothWalk);

		// Subtle physical corner banking & forward acceleration lean using character-space ref rotation
		const float BankRollDeg = FMath::Clamp(SmoothedYawRate * 0.03f, -6.5f, 6.5f);
		const float ForwardLeanDeg = RunBlendAlpha * 3.5f;
		if (FMath::Abs(BankRollDeg) > 0.25f || ForwardLeanDeg > 0.2f)
		{
			const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
			const FReferenceSkeleton& RefSkel = ProxySkel->GetReferenceSkeleton();
			auto ApplyCharSpaceSpineTilt = [&](const FName& BoneName, float Weight)
			{
				const int32 RawIdx = RefSkel.FindBoneIndex(BoneName);
				if (RawIdx == INDEX_NONE) return;
				const FCompactPoseBoneIndex CPIdx = Bones.GetCompactPoseIndexFromSkeletonIndex(RawIdx);
				if (!CPIdx.IsValid()) return;

				FQuat CumulRefRot = FQuat::Identity;
				for (FCompactPoseBoneIndex Cur = CPIdx; Cur.IsValid(); Cur = Bones.GetParentBoneIndex(Cur))
				{
					CumulRefRot = Output.Pose.GetRefPose(Cur).GetRotation() * CumulRefRot;
				}
				const FQuat CharDelta(FRotator(-ForwardLeanDeg * Weight, 0.0f, BankRollDeg * Weight));
				const FQuat LocalDelta = CumulRefRot.Inverse() * CharDelta * CumulRefRot;
				FTransform& BoneXf = Output.Pose[CPIdx];
				BoneXf.SetRotation((BoneXf.GetRotation() * LocalDelta).GetNormalized());
			};
			ApplyCharSpaceSpineTilt(TEXT("Spine"), 0.5f);
			ApplyCharSpaceSpineTilt(TEXT("Spine_Upper"), 0.5f);
		}
	}

	// Defense-in-depth: living characters/creatures never tip over on Root bone
	if (!bCurrentDowned && Output.Pose.GetNumBones() > 0)
	{
		const FCompactPoseBoneIndex RootIdx(0);
		const FTransform RefRoot = Output.Pose.GetRefPose(RootIdx);
		FTransform& RootXf = Output.Pose[RootIdx];
		RootXf.SetRotation(RefRoot.GetRotation());
	}

	return true;
}

void UIWCharacterAnimInstance::NativeInitializeAnimation()
{
	Super::NativeInitializeAnimation();
	NextFidgetCountdown = FMath::FRandRange(3.5f, 10.5f);
}

void UIWCharacterAnimInstance::NativeUpdateAnimation(float DeltaSeconds)
{
	Super::NativeUpdateAnimation(DeltaSeconds);
}

FAnimInstanceProxy* UIWCharacterAnimInstance::CreateAnimInstanceProxy()
{
	return &AnimProxy;
}

void UIWCharacterAnimInstance::DestroyAnimInstanceProxy(FAnimInstanceProxy* InProxy)
{
	// Embedded member AnimProxy; intentionally do not delete.
}

void UIWCharacterAnimInstance::SetClipSet(const TMap<FName, UAnimSequence*>& InClips, float InitialIdlePhaseNormalized)
{
	IdleAnim = FindClipByPriority(InClips, {TEXT("idle")});
	CombatIdleAnim = FindClipByPriority(InClips, {TEXT("idle_combat"), TEXT("sword_idle"), TEXT("idle")});
	IdleFidget1Anim = FindClipByPriority(InClips, {TEXT("idle_glance")});
	IdleFidget2Anim = FindClipByPriority(InClips, {TEXT("idle_shift")});
	WalkAnim = FindClipByPriority(InClips, {TEXT("walk"), TEXT("run")});
	RunAnim = FindClipByPriority(InClips, {TEXT("run"), TEXT("walk")});
	AttackMeleeAnim = FindClipByPriority(InClips, {TEXT("attack_melee"), TEXT("cast_spell")});
	CastSpellAnim = FindClipByPriority(InClips, {TEXT("cast_spell"), TEXT("attack_melee")});
	ShootBowAnim = FindClipByPriority(InClips, {TEXT("shoot_bow"), TEXT("attack_melee")});
	InteractAnim = FindClipByPriority(InClips, {TEXT("interact"), TEXT("cast_spell"), TEXT("attack_melee")});
	HitFlinchAnim = FindClipByPriority(InClips, {TEXT("hit_flinch")});
	DownedAnim = FindClipByPriority(InClips, {TEXT("downed")});

	if (!IdleAnim)
	{
		for (const TPair<FName, UAnimSequence*>& Pair : InClips)
		{
			if (IsValid(Pair.Value))
			{
				IdleAnim = Pair.Value;
				break;
			}
		}
	}

	if (IdleAnim)
	{
		PendingInitialIdleTime = InitialIdlePhaseNormalized * FMath::Max(0.1f, IdleAnim->GetPlayLength());
	}
	bPendingClipReset = true;
}

void UIWCharacterAnimInstance::UpdateLocomotion(float SpeedCmPerSec, float YawRateDegPerSec, float RemainingDistCm, bool bInInCombat, float InHeightScale)
{
	CurrentMoveSpeed = FMath::Max(0.0f, SpeedCmPerSec);
	CurrentYawRate = YawRateDegPerSec;
	CurrentRemainingDist = RemainingDistCm;
	bInCombat = bInInCombat;
	HeightScale = FMath::Clamp(InHeightScale, 0.55f, 1.55f);
	bMoving = (CurrentMoveSpeed > 15.0f);
}

void UIWCharacterAnimInstance::SetMoving(bool bInMoving, float SpeedCmPerSec)
{
	UpdateLocomotion(bInMoving ? SpeedCmPerSec : 0.0f, 0.0f, 0.0f, bInCombat, HeightScale);
}

bool UIWCharacterAnimInstance::ConsumeFootstepEvent(float& OutStrideIntensity)
{
	if (bHasPendingFootstep)
	{
		bHasPendingFootstep = false;
		OutStrideIntensity = PendingFootstepIntensity;
		return true;
	}
	return false;
}

void UIWCharacterAnimInstance::TriggerAction(const FString& ActionType)
{
	PendingActionType = ActionType.ToLower();
	bHasPendingAction = true;
	if (PendingActionType == TEXT("downed"))
	{
		bDowned = true;
	}
}

void UIWCharacterAnimInstance::SetDowned(bool bInDowned)
{
	if (bDowned != bInDowned)
	{
		bDowned = bInDowned;
		if (bDowned)
		{
			TriggerAction(TEXT("downed"));
		}
		else
		{
			bPendingClipReset = true;
		}
	}
}

bool UIWCharacterAnimInstance::HasAnyClips() const
{
	return IdleAnim != nullptr || WalkAnim != nullptr || AttackMeleeAnim != nullptr || CastSpellAnim != nullptr;
}

UAnimSequence* UIWCharacterAnimInstance::ResolveBaseIdleSequence() const
{
	if (bInCombat && CombatIdleAnim)
	{
		return CombatIdleAnim.Get();
	}
	return IdleAnim.Get();
}

UAnimSequence* UIWCharacterAnimInstance::ResolveActionSequence(const FString& ActionType, bool& bOutLoop, float& OutBlendTime) const
{
	bOutLoop = false;
	if (ActionType.Contains(TEXT("bow")) || ActionType.Contains(TEXT("shoot")))
	{
		OutBlendTime = 0.10f;
		return ShootBowAnim ? ShootBowAnim.Get() : AttackMeleeAnim.Get();
	}
	if (ActionType.Contains(TEXT("cast")) || ActionType.Contains(TEXT("spell")))
	{
		OutBlendTime = 0.14f;
		return CastSpellAnim ? CastSpellAnim.Get() : AttackMeleeAnim.Get();
	}
	if (ActionType.Contains(TEXT("interact")) || ActionType.Contains(TEXT("parley")) || ActionType.Contains(TEXT("inspect")))
	{
		OutBlendTime = 0.15f;
		return InteractAnim ? InteractAnim.Get() : IdleFidget1Anim.Get();
	}
	if (ActionType.Contains(TEXT("hit")) || ActionType.Contains(TEXT("flinch")))
	{
		OutBlendTime = 0.06f;
		return HitFlinchAnim;
	}
	if (ActionType.Contains(TEXT("down")) || ActionType.Contains(TEXT("death")))
	{
		OutBlendTime = 0.14f;
		return DownedAnim;
	}
	OutBlendTime = 0.08f;
	return AttackMeleeAnim ? AttackMeleeAnim.Get() : CastSpellAnim.Get();
}
