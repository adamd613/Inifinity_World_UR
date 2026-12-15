#include "IWPlayerController.h"
#include "InfinityWorldUE.h"
#include "IWGameBridgeSubsystem.h"
#include "IWSceneBuilderActor.h"
#include "IWTacticalCameraPawn.h"
#include "SIWGameHudWidget.h"
#include "EngineUtils.h"
#include "Engine/World.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Kismet/GameplayStatics.h"
#include "Widgets/SWeakWidget.h"
#include "UnrealClient.h"
#include "Misc/CommandLine.h"
#include "Misc/Paths.h"
#include "TimerManager.h"
#include "HAL/PlatformMisc.h"

AIWPlayerController::AIWPlayerController()
{
	bShowMouseCursor = true;
	bEnableClickEvents = true;
	bEnableMouseOverEvents = true;
	DefaultMouseCursor = EMouseCursor::Default;
}

void AIWPlayerController::BeginPlay()
{
	Super::BeginPlay();

	FInputModeGameAndUI InputMode;
	InputMode.SetHideCursorDuringCapture(false);
	InputMode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
	SetInputMode(InputMode);

	if (!IsLocalController()) return;

	if (UGameInstance* GI = GetGameInstance())
	{
		if (UIWGameBridgeSubsystem* Bridge = GI->GetSubsystem<UIWGameBridgeSubsystem>())
		{
			Bridge->OnSceneBlueprintLoaded.AddDynamic(this, &AIWPlayerController::HandleSceneLoaded);
			Bridge->OnEntitiesUpdated.AddDynamic(this, &AIWPlayerController::HandleEntitiesUpdated);
			Bridge->OnDMNarrationReceived.AddDynamic(this, &AIWPlayerController::HandleDMNarration);
			Bridge->OnChoicesUpdated.AddDynamic(this, &AIWPlayerController::HandleChoicesUpdated);
			Bridge->OnStatusMessage.AddDynamic(this, &AIWPlayerController::HandleStatusMessage);
			Bridge->OnSelectedHeroChanged.AddDynamic(this, &AIWPlayerController::HandleSelectedHeroChanged);
			Bridge->OnHealthChecked.AddDynamic(this, &AIWPlayerController::HandleHealthChecked);
			Bridge->OnDiceRollReceived.AddDynamic(this, &AIWPlayerController::HandleDiceRollReceived);
			Bridge->OnPremiseGenerated.AddDynamic(this, &AIWPlayerController::HandlePremiseGenerated);
			Bridge->OnTacticalQueryUpdated.AddDynamic(this, &AIWPlayerController::HandleTacticalQueryUpdated);
			Bridge->OnXpAwarded.AddDynamic(this, &AIWPlayerController::HandleXpAwarded);
			Bridge->OnFleeAssessmentReceived.AddDynamic(this, &AIWPlayerController::HandleFleeAssessmentReceived);
			Bridge->OnLevelUpOptionsReceived.AddDynamic(this, &AIWPlayerController::HandleLevelUpOptionsReceived);
			Bridge->OnCombatLogReceived.AddDynamic(this, &AIWPlayerController::HandleCombatLogReceived);

			if (GEngine && GEngine->GameViewport)
			{
				HudWidget = SNew(SIWGameHudWidget).Bridge(Bridge);
				HudContainerWidget = SNew(SWeakWidget).PossiblyNullContent(HudWidget.ToSharedRef());
				GEngine->GameViewport->AddViewportWidgetContent(HudContainerWidget.ToSharedRef(), 10);
			}

			if (FParse::Param(FCommandLine::Get(), TEXT("IWAutoTest")))
			{
				UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] START"));
				TWeakObjectPtr<AIWPlayerController> WeakThis(this);
				TWeakObjectPtr<UIWGameBridgeSubsystem> WeakBridge(Bridge);

				FTimerHandle T1, T2, T3, TWalkStart, TWalk1, TWalk2, TWalk3, TWalk4, T4, T5, T5bOpen, T5bShot, TDiceStart, TDiceShot, T6, T7, T8;
				GetWorldTimerManager().SetTimer(T1, FTimerDelegate::CreateLambda([]()
				{
					const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_01_Landing.png");
					FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_1 %s"), *ShotPath);
				}), 2.5f, false);

				GetWorldTimerManager().SetTimer(T2, FTimerDelegate::CreateLambda([WeakThis, WeakBridge]()
				{
					if (WeakBridge.IsValid())
					{
						WeakBridge->LoadSampleCryptOffline();
					}
					if (WeakThis.IsValid() && WeakThis->HudWidget.IsValid())
					{
						WeakThis->HudWidget->SetHudMode(EIWHudMode::Playing);
						WeakThis->HudWidget->RefreshAll();
					}
				}), 3.0f, false);

				GetWorldTimerManager().SetTimer(T3, FTimerDelegate::CreateLambda([WeakThis]()
				{
					if (WeakThis.IsValid())
					{
						if (AIWSceneBuilderActor* Builder = WeakThis->GetSceneBuilder())
						{
							int32 Checked = 0, Upright = 0;
							float MaxAttach = 0.0f;
							Builder->RunAnimationUprightAudit(Checked, Upright, MaxAttach);
						}
					}
					const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_02_Playing.png");
					FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_2 %s"), *ShotPath);
				}), 7.0f, false);

				// Locomotion audit: trigger a 5-tile walkable path and verify smooth stride + upright posture mid-walk
				struct FLocoAuditState
				{
					FString HeroId;
					FVector PrevLoc = FVector::ZeroVector;
					double PrevTimeSec = 0.0;
					bool bHasPrev = false;
					float MaxStepDistCm = 0.0f;
					float PeakSpeed = 0.0f;
					float WorstYawErrDeg = 0.0f;
					int32 MidWalkChecked = 0;
					int32 MidWalkUpright = 0;
				};
				TSharedRef<FLocoAuditState> LocoAudit = MakeShared<FLocoAuditState>();

				GetWorldTimerManager().SetTimer(TWalkStart, FTimerDelegate::CreateLambda([WeakThis, WeakBridge, LocoAudit]()
				{
					if (!WeakThis.IsValid() || !WeakBridge.IsValid()) return;
					AIWSceneBuilderActor* Builder = WeakThis->GetSceneBuilder();
					if (!Builder) return;

					const FIWSceneBlueprint& Scene = WeakBridge->CurrentScene;
					const FString& HeroId = WeakBridge->SelectedHeroId;
					const FIWEntity* HeroEnt = WeakBridge->FindEntityById(HeroId);
					if (!HeroEnt || Scene.Width <= 0 || Scene.Depth <= 0) return;

					LocoAudit->HeroId = HeroId;
					Builder->GetEntityWorldLocation(HeroId, LocoAudit->PrevLoc);
					LocoAudit->PrevTimeSec = WeakThis->GetWorld() ? WeakThis->GetWorld()->GetTimeSeconds() : 7.1;
					LocoAudit->bHasPrev = true;

					auto IsFree = [&](int32 X, int32 Z) -> bool
					{
						if (X < 0 || Z < 0 || X >= Scene.Width || Z >= Scene.Depth) return false;
						for (const FIWObstacle& Obs : Scene.Obstacles)
						{
							if (X >= Obs.X && X < Obs.X + FMath::Max(1, Obs.W) &&
								Z >= Obs.Z && Z < Obs.Z + FMath::Max(1, Obs.D))
							{
								return false;
							}
						}
						for (const FIWEntity& Ent : WeakBridge->CurrentEntities)
						{
							if (Ent.Hp > 0 && Ent.Id != HeroId && Ent.X == X && Ent.Z == Z) return false;
						}
						return true;
					};

					// BFS up to distance 5 picking an L-shaped corner path when available
					TArray<FIWGridPoint> Queue;
					TMap<FIntPoint, FIntPoint> ParentMap;
					TMap<FIntPoint, int32> DistMap;
					const FIntPoint StartPt(HeroEnt->X, HeroEnt->Z);
					FIWGridPoint StartGP; StartGP.X = StartPt.X; StartGP.Z = StartPt.Y;
					Queue.Add(StartGP);
					DistMap.Add(StartPt, 0);

					FIntPoint BestDest = StartPt;
					int32 BestScore = -1;
					const int32 DX[4] = {1, 0, -1, 0};
					const int32 DZ[4] = {0, 1, 0, -1};

					for (int32 q = 0; q < Queue.Num(); ++q)
					{
						const FIntPoint Cur(Queue[q].X, Queue[q].Z);
						const int32 CurDist = DistMap[Cur];
						const int32 TurnBonus = (FMath::Abs(Cur.X - StartPt.X) > 0 && FMath::Abs(Cur.Y - StartPt.Y) > 0) ? 10 : 0;
						const int32 Score = CurDist * 10 + TurnBonus;
						if (CurDist >= 3 && CurDist <= 5 && Score > BestScore)
						{
							BestScore = Score;
							BestDest = Cur;
						}
						if (CurDist >= 5) continue;
						for (int32 d = 0; d < 4; ++d)
						{
							const FIntPoint Nxt(Cur.X + DX[d], Cur.Y + DZ[d]);
							if (!DistMap.Contains(Nxt) && IsFree(Nxt.X, Nxt.Y))
							{
								DistMap.Add(Nxt, CurDist + 1);
								ParentMap.Add(Nxt, Cur);
								FIWGridPoint NxtGP; NxtGP.X = Nxt.X; NxtGP.Z = Nxt.Y;
								Queue.Add(NxtGP);
							}
						}
					}

					TArray<FIWGridPoint> PathCells;
					if (BestDest != StartPt)
					{
						for (FIntPoint Cur = BestDest; Cur != StartPt; Cur = ParentMap[Cur])
						{
							FIWGridPoint GP; GP.X = Cur.X; GP.Z = Cur.Y;
							PathCells.Insert(GP, 0);
						}
						PathCells.Insert(StartGP, 0);
						Builder->TriggerTestPathWalk(HeroId, PathCells);
					}
				}), 7.1f, false);

				auto SampleWalkLambda = [WeakThis, LocoAudit](bool bTakeMidWalkShot)
				{
					if (!WeakThis.IsValid()) return;
					AIWSceneBuilderActor* Builder = WeakThis->GetSceneBuilder();
					if (!Builder || LocoAudit->HeroId.IsEmpty()) return;

					FVector CurLoc = FVector::ZeroVector;
					const double NowSec = WeakThis->GetWorld() ? WeakThis->GetWorld()->GetTimeSeconds() : 0.0;
					if (Builder->GetEntityWorldLocation(LocoAudit->HeroId, CurLoc) && LocoAudit->bHasPrev)
					{
						const float Dt = FMath::Max(0.03f, static_cast<float>(NowSec - LocoAudit->PrevTimeSec));
						const float FrameEquivJump = (FVector::Dist(LocoAudit->PrevLoc, CurLoc) / Dt) / 30.0f;
						LocoAudit->MaxStepDistCm = FMath::Max(LocoAudit->MaxStepDistCm, FrameEquivJump);
						LocoAudit->PrevLoc = CurLoc;
						LocoAudit->PrevTimeSec = NowSec;
					}
					float Speed = 0.0f, YawErr = 0.0f;
					bool bIsMoving = false;
					if (Builder->GetEntityLocomotionSample(LocoAudit->HeroId, Speed, YawErr, bIsMoving) && bIsMoving)
					{
						LocoAudit->PeakSpeed = FMath::Max(LocoAudit->PeakSpeed, Speed);
						LocoAudit->WorstYawErrDeg = FMath::Max(LocoAudit->WorstYawErrDeg, YawErr);
					}
					if (bTakeMidWalkShot)
					{
						int32 Checked = 0, Upright = 0;
						float MaxAttach = 0.0f;
						Builder->RunAnimationUprightAudit(Checked, Upright, MaxAttach);
						LocoAudit->MidWalkChecked = Checked;
						LocoAudit->MidWalkUpright = Upright;
						const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_02b_MidWalk.png");
						FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
						UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_2B %s"), *ShotPath);
					}
				};

				GetWorldTimerManager().SetTimer(TWalk1, FTimerDelegate::CreateLambda([SampleWalkLambda]() { SampleWalkLambda(false); }), 7.35f, false);
				GetWorldTimerManager().SetTimer(TWalk2, FTimerDelegate::CreateLambda([SampleWalkLambda]() { SampleWalkLambda(false); }), 7.65f, false);
				GetWorldTimerManager().SetTimer(TWalk3, FTimerDelegate::CreateLambda([SampleWalkLambda]() { SampleWalkLambda(true); }), 7.85f, false);
				GetWorldTimerManager().SetTimer(TWalk4, FTimerDelegate::CreateLambda([SampleWalkLambda, LocoAudit]()
				{
					SampleWalkLambda(false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] LOCOMOTION MaxJumpCm=%.1f PeakSpeed=%.1f YawErrDeg=%.1f MidWalkUpright=%d/%d"),
						LocoAudit->MaxStepDistCm,
						LocoAudit->PeakSpeed,
						LocoAudit->WorstYawErrDeg,
						LocoAudit->MidWalkUpright,
						LocoAudit->MidWalkChecked);
				}), 8.25f, false);

				FTimerHandle TCampEnter, TCampAudit, TCampLeave, TReturnAudit;
				GetWorldTimerManager().SetTimer(TCampEnter, FTimerDelegate::CreateLambda([WeakBridge]()
				{
					if (WeakBridge.IsValid())
					{
						WeakBridge->GoToCampSanctuary(false);
					}
				}), 8.4f, false);

				GetWorldTimerManager().SetTimer(TCampAudit, FTimerDelegate::CreateLambda([WeakThis, WeakBridge]()
				{
					if (!WeakThis.IsValid() || !WeakBridge.IsValid()) return;
					int32 Party = 0, Enemies = 0, Npcs = 0;
					if (AIWSceneBuilderActor* Builder = WeakThis->GetSceneBuilder())
					{
						Builder->CountRenderedEntitiesByFaction(Party, Enemies, Npcs);
					}
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] CAMP_AUDIT IsCamp=%d Party=%d Enemies=%d Npcs=%d"),
						WeakBridge->CurrentScene.bIsCamp ? 1 : 0, Party, Enemies, Npcs);
					const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_02c_Camp.png");
					FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_2C %s"), *ShotPath);
				}), 10.4f, false);

				GetWorldTimerManager().SetTimer(TCampLeave, FTimerDelegate::CreateLambda([WeakBridge]()
				{
					if (WeakBridge.IsValid())
					{
						WeakBridge->LeaveCampSanctuary();
					}
				}), 10.6f, false);

				GetWorldTimerManager().SetTimer(TReturnAudit, FTimerDelegate::CreateLambda([WeakThis, WeakBridge]()
				{
					if (!WeakThis.IsValid() || !WeakBridge.IsValid()) return;
					int32 Party = 0, Enemies = 0, Npcs = 0;
					if (AIWSceneBuilderActor* Builder = WeakThis->GetSceneBuilder())
					{
						Builder->CountRenderedEntitiesByFaction(Party, Enemies, Npcs);
					}
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] RETURN_AUDIT IsCamp=%d Party=%d Enemies=%d Npcs=%d"),
						WeakBridge->CurrentScene.bIsCamp ? 1 : 0, Party, Enemies, Npcs);
				}), 12.4f, false);

				GetWorldTimerManager().SetTimer(T4, FTimerDelegate::CreateLambda([WeakThis]()
				{
					if (WeakThis.IsValid() && WeakThis->HudWidget.IsValid())
					{
						WeakThis->HudWidget->ToggleDrawerTab(EIWDrawerTab::Character);
						WeakThis->HudWidget->ToggleSkillsDrawer();
						WeakThis->HudWidget->ToggleCombatLog(true);
					}
				}), 12.8f, false);

				GetWorldTimerManager().SetTimer(T5, FTimerDelegate::CreateLambda([]()
				{
					const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_03_SheetAndSkills.png");
					FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_3 %s"), *ShotPath);
				}), 13.8f, false);

				GetWorldTimerManager().SetTimer(T5bOpen, FTimerDelegate::CreateLambda([WeakThis, WeakBridge]()
				{
					if (WeakThis.IsValid() && WeakThis->HudWidget.IsValid())
					{
						WeakThis->HudWidget->ToggleDrawerTab(EIWDrawerTab::Quests);
						WeakThis->HudWidget->SetJournalSubTab(EIWJournalSubTab::Quests);
					}
					if (WeakBridge.IsValid())
					{
						int32 EquipSlots = 0;
						int32 ActiveParty = 0;
						for (const FIWEntity& E : WeakBridge->CurrentEntities)
						{
							if (E.Faction == TEXT("party"))
							{
								++ActiveParty;
								if (E.Id == WeakBridge->SelectedHeroId) EquipSlots = E.Equipment.Num();
							}
						}
						UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] PHASE3_AUDIT EquipSlots=%d ActiveParty=%d CampRoster=%d JournalQuests=%d CombatLog=%d"),
							EquipSlots, ActiveParty, WeakBridge->CampCompanions.Num(), WeakBridge->ActiveQuests.Num(), WeakBridge->CombatLogHistory.Num());
					}
				}), 14.3f, false);

				GetWorldTimerManager().SetTimer(T5bShot, FTimerDelegate::CreateLambda([]()
				{
					const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_03b_Journal.png");
					FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_3B %s"), *ShotPath);
				}), 15.1f, false);

				GetWorldTimerManager().SetTimer(TDiceStart, FTimerDelegate::CreateLambda([WeakThis]()
				{
					if (WeakThis.IsValid() && WeakThis->HudWidget.IsValid())
					{
						WeakThis->HudWidget->CloseActiveOverlayOrDrawer();
						FIWRollRecord SampleRoll;
						SampleRoll.Kind = TEXT("check");
						SampleRoll.Label = TEXT("Perception Check");
						SampleRoll.ActorName = TEXT("Brannoc Ironvow");
						SampleRoll.Sides = 20;
						SampleRoll.DieResult = 17;
						SampleRoll.Modifier = 3;
						SampleRoll.Total = 20;
						SampleRoll.DC = 14;
						SampleRoll.bHasDC = true;
						SampleRoll.bSuccess = true;
						SampleRoll.bCritical = false;
						WeakThis->HudWidget->ShowDiceRollBanner(SampleRoll);
					}
				}), 15.4f, false);

				GetWorldTimerManager().SetTimer(TDiceShot, FTimerDelegate::CreateLambda([]()
				{
					const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_03c_DiceRoll.png");
					FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_3C %s"), *ShotPath);
				}), 16.7f, false);

				GetWorldTimerManager().SetTimer(T6, FTimerDelegate::CreateLambda([WeakThis]()
				{
					if (WeakThis.IsValid() && WeakThis->HudWidget.IsValid())
					{
						WeakThis->HudWidget->CloseActiveOverlayOrDrawer();
						WeakThis->HudWidget->SetHudMode(EIWHudMode::ForgeAdventure);
					}
				}), 17.2f, false);

				GetWorldTimerManager().SetTimer(T7, FTimerDelegate::CreateLambda([]()
				{
					const FString ShotPath = FPaths::ProjectSavedDir() / TEXT("Screenshots/IWAutoTest_04_Forge.png");
					FScreenshotRequest::RequestScreenshot(ShotPath, true, false);
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] SHOT_4 %s"), *ShotPath);
				}), 18.2f, false);

				GetWorldTimerManager().SetTimer(T8, FTimerDelegate::CreateLambda([]()
				{
					UE_LOG(LogInfinityWorld, Display, TEXT("[IWAutoTest] COMPLETE"));
					FPlatformMisc::RequestExit(false);
				}), 19.6f, false);
			}
		}
	}
}

void AIWPlayerController::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	if (GEngine && GEngine->GameViewport && HudContainerWidget.IsValid())
	{
		GEngine->GameViewport->RemoveViewportWidgetContent(HudContainerWidget.ToSharedRef());
	}
	HudContainerWidget.Reset();
	HudWidget.Reset();

	if (UGameInstance* GI = GetGameInstance())
	{
		if (UIWGameBridgeSubsystem* Bridge = GI->GetSubsystem<UIWGameBridgeSubsystem>())
		{
			Bridge->OnSceneBlueprintLoaded.RemoveDynamic(this, &AIWPlayerController::HandleSceneLoaded);
			Bridge->OnEntitiesUpdated.RemoveDynamic(this, &AIWPlayerController::HandleEntitiesUpdated);
			Bridge->OnDMNarrationReceived.RemoveDynamic(this, &AIWPlayerController::HandleDMNarration);
			Bridge->OnChoicesUpdated.RemoveDynamic(this, &AIWPlayerController::HandleChoicesUpdated);
			Bridge->OnStatusMessage.RemoveDynamic(this, &AIWPlayerController::HandleStatusMessage);
			Bridge->OnSelectedHeroChanged.RemoveDynamic(this, &AIWPlayerController::HandleSelectedHeroChanged);
			Bridge->OnHealthChecked.RemoveDynamic(this, &AIWPlayerController::HandleHealthChecked);
			Bridge->OnDiceRollReceived.RemoveDynamic(this, &AIWPlayerController::HandleDiceRollReceived);
			Bridge->OnPremiseGenerated.RemoveDynamic(this, &AIWPlayerController::HandlePremiseGenerated);
			Bridge->OnTacticalQueryUpdated.RemoveDynamic(this, &AIWPlayerController::HandleTacticalQueryUpdated);
			Bridge->OnXpAwarded.RemoveDynamic(this, &AIWPlayerController::HandleXpAwarded);
			Bridge->OnFleeAssessmentReceived.RemoveDynamic(this, &AIWPlayerController::HandleFleeAssessmentReceived);
			Bridge->OnLevelUpOptionsReceived.RemoveDynamic(this, &AIWPlayerController::HandleLevelUpOptionsReceived);
			Bridge->OnCombatLogReceived.RemoveDynamic(this, &AIWPlayerController::HandleCombatLogReceived);
		}
	}

	Super::EndPlay(EndPlayReason);
}

void AIWPlayerController::SetupInputComponent()
{
	Super::SetupInputComponent();
	if (InputComponent)
	{
		InputComponent->BindAction(TEXT("IW_SelectOrMove"), IE_Pressed, this, &AIWPlayerController::HandleSelectOrMove);
		InputComponent->BindKey(EKeys::C, IE_Pressed, this, &AIWPlayerController::HandleHotkeySheet);
		InputComponent->BindKey(EKeys::I, IE_Pressed, this, &AIWPlayerController::HandleHotkeyBag);
		InputComponent->BindKey(EKeys::J, IE_Pressed, this, &AIWPlayerController::HandleHotkeyQuests);
		InputComponent->BindKey(EKeys::M, IE_Pressed, this, &AIWPlayerController::HandleHotkeyWorldMap);
		InputComponent->BindKey(EKeys::K, IE_Pressed, this, &AIWPlayerController::HandleHotkeySkills);
		InputComponent->BindKey(EKeys::Escape, IE_Pressed, this, &AIWPlayerController::HandleHotkeyEscape);
		InputComponent->BindKey(EKeys::RightMouseButton, IE_Pressed, this, &AIWPlayerController::HandleRightClick);
	}
}

void AIWPlayerController::HandleHotkeySheet()
{
	if (HudWidget.IsValid() && !HudWidget->IsTextInputFocused())
	{
		HudWidget->ToggleDrawerTab(EIWDrawerTab::Character);
	}
}

void AIWPlayerController::HandleHotkeyBag()
{
	if (HudWidget.IsValid() && !HudWidget->IsTextInputFocused())
	{
		HudWidget->ToggleDrawerTab(EIWDrawerTab::Inventory);
	}
}

void AIWPlayerController::HandleHotkeyQuests()
{
	if (HudWidget.IsValid() && !HudWidget->IsTextInputFocused())
	{
		HudWidget->ToggleDrawerTab(EIWDrawerTab::Quests);
	}
}

void AIWPlayerController::HandleHotkeyWorldMap()
{
	if (HudWidget.IsValid() && !HudWidget->IsTextInputFocused())
	{
		HudWidget->ToggleWorldMap();
	}
}

void AIWPlayerController::HandleHotkeySkills()
{
	if (HudWidget.IsValid() && !HudWidget->IsTextInputFocused())
	{
		HudWidget->ToggleSkillsDrawer();
	}
}

void AIWPlayerController::HandleHotkeyEscape()
{
	if (UGameInstance* GI = GetGameInstance())
	{
		if (UIWGameBridgeSubsystem* Bridge = GI->GetSubsystem<UIWGameBridgeSubsystem>())
		{
			if (!Bridge->ArmedAbilityId.IsEmpty())
			{
				Bridge->ClearArmedAbility();
				if (HudWidget.IsValid()) HudWidget->RefreshAll();
				return;
			}
		}
	}
	if (HudWidget.IsValid())
	{
		HudWidget->CloseActiveOverlayOrDrawer();
	}
}

void AIWPlayerController::HandleRightClick()
{
	if (!HudWidget.IsValid() || !HudWidget->IsGameplayHudActive())
	{
		return;
	}
	UGameInstance* GI = GetGameInstance();
	UIWGameBridgeSubsystem* Bridge = GI ? GI->GetSubsystem<UIWGameBridgeSubsystem>() : nullptr;
	AIWSceneBuilderActor* Builder = GetSceneBuilder();
	if (!Bridge || !Builder || Bridge->CurrentScene.Id.IsEmpty())
	{
		return;
	}

	if (!Bridge->ArmedAbilityId.IsEmpty())
	{
		Bridge->ClearArmedAbility();
		HudWidget->RefreshAll();
		return;
	}

	int32 CellX = 0, CellZ = 0;
	FVector HitLoc = FVector::ZeroVector;
	if (!RaycastCursorToGridCell(CellX, CellZ, HitLoc))
	{
		HudWidget->HideQuickInteractPopover();
		return;
	}

	FIWEntity HitEnt;
	if (Builder->FindEntityAtCell(CellX, CellZ, HitEnt) && HitEnt.Faction != TEXT("party"))
	{
		FIWQuickInteractContext Ctx;
		Ctx.bValid = true;
		Ctx.Kind = (HitEnt.Faction == TEXT("enemy") || HitEnt.bIsHostile) ? TEXT("enemy") : TEXT("npc");
		Ctx.TargetId = HitEnt.Id;
		Ctx.Title = HitEnt.Name;
		Ctx.Subtitle = FString::Printf(TEXT("Lv %d %s · HP %d/%d · AC %d"), FMath::Max(1, HitEnt.Level), *HitEnt.Archetype, HitEnt.Hp, HitEnt.MaxHp, HitEnt.Defense);
		Ctx.CellX = CellX;
		Ctx.CellZ = CellZ;
		HudWidget->ShowQuickInteractPopover(Ctx);
		return;
	}

	FIWInteractable HitObj;
	if (Builder->FindInteractableAtCell(CellX, CellZ, HitObj))
	{
		FIWQuickInteractContext Ctx;
		Ctx.bValid = true;
		Ctx.Kind = TEXT("interactable");
		Ctx.TargetId = HitObj.Id;
		Ctx.Title = HitObj.Name.IsEmpty() ? HitObj.Type : HitObj.Name;
		Ctx.Subtitle = HitObj.Description;
		Ctx.CellX = CellX;
		Ctx.CellZ = CellZ;
		Ctx.InteractableType = HitObj.Type;
		Ctx.InteractableState = HitObj.State;
		HudWidget->ShowQuickInteractPopover(Ctx);
		return;
	}

	HudWidget->HideQuickInteractPopover();
}

AIWSceneBuilderActor* AIWPlayerController::GetSceneBuilder() const
{
	if (CachedSceneBuilder.IsValid())
	{
		return CachedSceneBuilder.Get();
	}
	if (UWorld* World = GetWorld())
	{
		AIWSceneBuilderActor* Found = Cast<AIWSceneBuilderActor>(UGameplayStatics::GetActorOfClass(World, AIWSceneBuilderActor::StaticClass()));
		const_cast<AIWPlayerController*>(this)->CachedSceneBuilder = Found;
		return Found;
	}
	return nullptr;
}

bool AIWPlayerController::RaycastCursorToGridCell(int32& OutCellX, int32& OutCellZ, FVector& OutHitLocation) const
{
	FHitResult Hit;
	if (GetHitResultUnderCursorByChannel(UEngineTypes::ConvertToTraceType(ECC_Visibility), true, Hit))
	{
		OutHitLocation = Hit.ImpactPoint;
		OutCellX = FMath::FloorToInt(Hit.ImpactPoint.X / CellSizeCm);
		OutCellZ = FMath::FloorToInt(Hit.ImpactPoint.Y / CellSizeCm);
		return true;
	}
	return false;
}

void AIWPlayerController::PlayerTick(float DeltaTime)
{
	Super::PlayerTick(DeltaTime);

	if (!IsLocalController() || (HudWidget.IsValid() && HudWidget->IsCreatorOpen()))
	{
		return;
	}

	AIWSceneBuilderActor* Builder = GetSceneBuilder();
	if (!Builder) return;

	int32 CellX = 0;
	int32 CellZ = 0;
	FVector HitLoc = FVector::ZeroVector;
	if (RaycastCursorToGridCell(CellX, CellZ, HitLoc))
	{
		if (CellX != LastHoveredX || CellZ != LastHoveredZ)
		{
			LastHoveredX = CellX;
			LastHoveredZ = CellZ;
			Builder->UpdateHoverTile(CellX, CellZ, true);

			if (UGameInstance* GI = GetGameInstance())
			{
				if (UIWGameBridgeSubsystem* Bridge = GI->GetSubsystem<UIWGameBridgeSubsystem>())
				{
					Bridge->RequestTacticalQuery(CellX, CellZ);
				}
			}

			if (HudWidget.IsValid())
			{
				FIWEntity HoveredEnt;
				FIWInteractable HoveredObj;
				FIWExit HoveredExit;
				if (Builder->FindEntityAtCell(CellX, CellZ, HoveredEnt))
				{
					if (HoveredEnt.Faction == TEXT("enemy"))
					{
						HudWidget->SetStatusBanner(FString::Printf(TEXT("Click to ATTACK %s (%d/%d HP) at (%d, %d)"), *HoveredEnt.Name, HoveredEnt.Hp, HoveredEnt.MaxHp, CellX, CellZ));
					}
					else if (HoveredEnt.Faction == TEXT("npc"))
					{
						HudWidget->SetStatusBanner(FString::Printf(TEXT("Click to SPEAK with %s at (%d, %d)"), *HoveredEnt.Name, CellX, CellZ));
					}
					else
					{
						HudWidget->SetStatusBanner(FString::Printf(TEXT("Click to SELECT %s (%s)"), *HoveredEnt.Name, *HoveredEnt.Archetype));
					}
				}
				else if (Builder->FindExitAtCell(CellX, CellZ, HoveredExit))
				{
					const FString ExitLabel = HoveredExit.Label.IsEmpty() ? TEXT("Passage") : HoveredExit.Label;
					const FString DestLabel = HoveredExit.LeadsTo.IsEmpty() ? TEXT("Next Area") : HoveredExit.LeadsTo;
					HudWidget->SetStatusBanner(HoveredExit.bLocked
						? FString::Printf(TEXT("[LOCKED] Click to inspect exit '%s' -> %s at (%d, %d)"), *ExitLabel, *DestLabel, CellX, CellZ)
						: FString::Printf(TEXT("Click to TRAVEL via '%s' -> %s at (%d, %d)"), *ExitLabel, *DestLabel, CellX, CellZ));
				}
				else if (Builder->FindInteractableAtCell(CellX, CellZ, HoveredObj))
				{
					const FString ObjLabel = HoveredObj.Name.IsEmpty() ? HoveredObj.Type : HoveredObj.Name;
					HudWidget->SetStatusBanner(FString::Printf(TEXT("Click to INTERACT with %s at (%d, %d)"), *ObjLabel, CellX, CellZ));
				}
			}
		}
	}
	else if (LastHoveredX != -1 || LastHoveredZ != -1)
	{
		LastHoveredX = -1;
		LastHoveredZ = -1;
		Builder->UpdateHoverTile(0, 0, false);
	}
}

void AIWPlayerController::HandleSelectOrMove()
{
	if (FParse::Param(FCommandLine::Get(), TEXT("IWAutoTest")))
	{
		return;
	}
	if (HudWidget.IsValid() && HudWidget->IsCreatorOpen())
	{
		return;
	}
	if (HudWidget.IsValid())
	{
		HudWidget->HideQuickInteractPopover();
	}

	int32 CellX = 0;
	int32 CellZ = 0;
	FVector HitLoc = FVector::ZeroVector;
	if (!RaycastCursorToGridCell(CellX, CellZ, HitLoc))
	{
		return;
	}

	OnGridCellClicked.Broadcast(CellX, CellZ);

	UGameInstance* GI = GetGameInstance();
	UIWGameBridgeSubsystem* Bridge = GI ? GI->GetSubsystem<UIWGameBridgeSubsystem>() : nullptr;
	AIWSceneBuilderActor* Builder = GetSceneBuilder();
	if (!Bridge || !Builder || Bridge->CurrentScene.Id.IsEmpty())
	{
		return;
	}

	FIWEntity HitEnt;
	if (Builder->FindEntityAtCell(CellX, CellZ, HitEnt))
	{
		if (HitEnt.Faction == TEXT("party"))
		{
			if (!Bridge->ArmedAbilityId.IsEmpty())
			{
				if (HudWidget.IsValid())
				{
					HudWidget->AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("Using %s on %s!"), *Bridge->ArmedAbilityId, *HitEnt.Name), FLinearColor(0.42f, 0.92f, 0.62f, 1.0f));
				}
				Bridge->AttackEntity(HitEnt);
			}
			else
			{
				Bridge->SelectHero(HitEnt.Id);
			}
		}
		else if (HitEnt.Faction == TEXT("enemy") || HitEnt.bIsHostile)
		{
			if (HudWidget.IsValid())
			{
				HudWidget->AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("Attacking %s at (%d, %d)!"), *HitEnt.Name, CellX, CellZ), FLinearColor(0.95f, 0.55f, 0.50f, 1.0f));
			}
			Bridge->AttackEntity(HitEnt);
		}
		else
		{
			if (HudWidget.IsValid())
			{
				HudWidget->AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("Speaking with %s..."), *HitEnt.Name), FLinearColor(0.95f, 0.82f, 0.45f, 1.0f));
			}
			Bridge->TalkToEntity(HitEnt);
		}
		return;
	}

	FIWExit HitExit;
	if (Builder->FindExitAtCell(CellX, CellZ, HitExit))
	{
		const FString Label = HitExit.Label.IsEmpty() ? TEXT("Passage") : HitExit.Label;
		const FString Dest = HitExit.LeadsTo.IsEmpty() ? TEXT("the next chamber") : HitExit.LeadsTo;
		if (HudWidget.IsValid())
		{
			HudWidget->AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("Travelling via %s -> %s..."), *Label, *Dest), FLinearColor(0.45f, 0.92f, 0.85f, 1.0f));
		}
		Bridge->TravelThroughExit(HitExit);
		return;
	}

	FIWInteractable HitObj;
	if (Builder->FindInteractableAtCell(CellX, CellZ, HitObj))
	{
		const FString Label = HitObj.Name.IsEmpty() ? HitObj.Type : HitObj.Name;
		if (HudWidget.IsValid())
		{
			HudWidget->AppendLogEntry(TEXT("Tactical"), FString::Printf(TEXT("Interacting with %s..."), *Label), FLinearColor(0.75f, 0.88f, 0.98f, 1.0f));
		}
		Bridge->InteractWithObject(HitObj);
		return;
	}

	Bridge->MoveSelectedHeroToCell(CellX, CellZ);
}

void AIWPlayerController::HandleSceneLoaded(const FIWSceneBlueprint& Blueprint)
{
	if (AIWTacticalCameraPawn* CamPawn = Cast<AIWTacticalCameraPawn>(GetPawn()))
	{
		CamPawn->SetAutoOrbitDiorama(false);
	}
	if (HudWidget.IsValid())
	{
		HudWidget->SetHudMode(EIWHudMode::Playing);
		HudWidget->RefreshAll();
	}
}

void AIWPlayerController::HandleEntitiesUpdated(const TArray<FIWEntity>& Entities)
{
	if (HudWidget.IsValid())
	{
		HudWidget->RefreshAll();
	}
}

void AIWPlayerController::HandleDMNarration(const FString& Narration)
{
	if (HudWidget.IsValid())
	{
		HudWidget->AppendLogEntry(TEXT("Dungeon Master"), Narration, FLinearColor(0.95f, 0.88f, 0.70f, 1.0f));
		HudWidget->RefreshAll();
	}
}

void AIWPlayerController::HandleChoicesUpdated(const TArray<FString>& Choices)
{
	if (HudWidget.IsValid())
	{
		HudWidget->RefreshAll();
	}
}

void AIWPlayerController::HandleStatusMessage(const FString& Status)
{
	if (HudWidget.IsValid())
	{
		HudWidget->SetStatusBanner(Status);
	}
}

void AIWPlayerController::HandleSelectedHeroChanged(const FString& HeroId)
{
	if (HudWidget.IsValid())
	{
		HudWidget->RefreshAll();
	}
}

void AIWPlayerController::HandleHealthChecked(bool bOk, const FString& RawResponse)
{
	if (HudWidget.IsValid())
	{
		HudWidget->SetHealthStatus(bOk);
	}
}

void AIWPlayerController::HandleDiceRollReceived(const FIWRollRecord& Roll)
{
	if (HudWidget.IsValid())
	{
		HudWidget->ShowDiceRollBanner(Roll);
	}
}

void AIWPlayerController::HandlePremiseGenerated(const FString& Title, const FString& Text, const FString& Theme)
{
	if (HudWidget.IsValid())
	{
		HudWidget->HandlePremiseGenerated(Title, Text, Theme);
	}
}

void AIWPlayerController::HandleTacticalQueryUpdated(const TArray<FIWGridPoint>& ReachableCells, const TArray<FIWGridPoint>& PathCells, const TArray<FIWGridPoint>& RangeCells, const TArray<FIWGridPoint>& AoECells, const FIWTacticalHoverPreview& HoverPreview)
{
	if (HudWidget.IsValid())
	{
		HudWidget->UpdateTacticalHover(HoverPreview);
	}
}

void AIWPlayerController::HandleXpAwarded(int32 XpAmount, const TArray<FString>& LevelUpReadyIds)
{
	if (HudWidget.IsValid())
	{
		HudWidget->ShowXpToast(XpAmount, LevelUpReadyIds);
	}
}

void AIWPlayerController::HandleFleeAssessmentReceived(const FIWFleeAssessment& Assessment)
{
	if (HudWidget.IsValid())
	{
		HudWidget->ShowFleeModal(Assessment);
	}
}

void AIWPlayerController::HandleLevelUpOptionsReceived(const FIWLevelUpOptions& Options)
{
	if (HudWidget.IsValid())
	{
		HudWidget->ShowLevelUpModal(Options);
	}
}

void AIWPlayerController::HandleCombatLogReceived(const FIWCombatLogEntry& Entry)
{
	if (HudWidget.IsValid())
	{
		HudWidget->AppendCombatLogEntry(Entry);
	}
}
