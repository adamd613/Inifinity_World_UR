#include "IWGameMode.h"
#include "IWTacticalCameraPawn.h"
#include "IWPlayerController.h"

AIWGameMode::AIWGameMode()
{
	DefaultPawnClass = AIWTacticalCameraPawn::StaticClass();
	PlayerControllerClass = AIWPlayerController::StaticClass();
}
