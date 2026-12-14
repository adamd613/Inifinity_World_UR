#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "IWGameMode.generated.h"

/**
 * Default Baldur's Gate 3-style tactical GameMode for Infinity World UE5.
 * Assigns AIWTacticalCameraPawn and AIWPlayerController.
 */
UCLASS()
class INFINITYWORLDUE_API AIWGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AIWGameMode();
};
