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

	if (IWInst->bPendingClipReset)
	{
		IWInst->bPendingClipReset = false;
		bOneShotActive = false;
		if (IWInst->bDowned && IWInst->DownedAnim)
		{
			BeginCrossfade(IWInst->DownedAnim, false, 1.0f, 0.15f, IWInst->DownedAnim->GetPlayLength());
		}
		else if (IWInst->IdleAnim)
		{
			const float Len = FMath::Max(0.05f, IWInst->IdleAnim->GetPlayLength());
			BeginCrossfade(IWInst->IdleAnim, true, 1.0f, 0.05f, FMath::Fmod(IWInst->PendingInitialIdleTime, Len));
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
	else if (IWInst->bMoving)
	{
		float MoveRate = 1.0f;
		if (UAnimSequence* MoveSeq = IWInst->ResolveLocomotionSequence(MoveRate))
		{
			bOneShotActive = false;
			BeginCrossfade(MoveSeq, true, MoveRate, 0.16f, 0.0f);
		}
	}
	else if (!bOneShotActive)
	{
		IWInst->NextFidgetCountdown -= DeltaSeconds;
		const bool bPlayingFidget =
			(CurrentSequence == IWInst->IdleFidget1Anim && IWInst->IdleFidget1Anim != nullptr) ||
			(CurrentSequence == IWInst->IdleFidget2Anim && IWInst->IdleFidget2Anim != nullptr);

		if (bPlayingFidget && CurrentSequence)
		{
			const float Len = FMath::Max(0.05f, CurrentSequence->GetPlayLength());
			if (CurrentTime >= Len - 0.12f && IWInst->IdleAnim)
			{
				BeginCrossfade(IWInst->IdleAnim, true, 1.0f, 0.25f, 0.0f);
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
		else if (IWInst->IdleAnim && CurrentSequence != IWInst->IdleAnim && !bPlayingFidget)
		{
			BeginCrossfade(IWInst->IdleAnim, true, 1.0f, 0.22f, 0.0f);
		}
	}
	else
	{
		// Return smoothly to walk/idle once a combat or interaction clip finishes
		if (CurrentSequence)
		{
			const float Len = FMath::Max(0.05f, CurrentSequence->GetPlayLength());
			if (CurrentTime >= Len - 0.10f)
			{
				bOneShotActive = false;
				float MoveRate = 1.0f;
				UAnimSequence* NextBase = IWInst->ResolveLocomotionSequence(MoveRate);
				if (NextBase)
				{
					BeginCrossfade(NextBase, true, MoveRate, 0.20f, 0.0f);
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

void UIWCharacterAnimInstance::SetMoving(bool bInMoving, float SpeedCmPerSec)
{
	bMoving = bInMoving;
	CurrentMoveSpeed = SpeedCmPerSec;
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

UAnimSequence* UIWCharacterAnimInstance::ResolveLocomotionSequence(float& OutPlayRate) const
{
	if (bMoving)
	{
		if (CurrentMoveSpeed > 420.0f && RunAnim)
		{
			OutPlayRate = 1.08f;
			return RunAnim;
		}
		if (WalkAnim)
		{
			OutPlayRate = 1.15f;
			return WalkAnim;
		}
	}
	OutPlayRate = 1.0f;
	return IdleAnim;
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
