using UnrealBuildTool;
using System.Collections.Generic;

public class InfinityWorldUETarget : TargetRules
{
	public InfinityWorldUETarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.V8;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
		ExtraModuleNames.Add("InfinityWorldUE");
	}
}
