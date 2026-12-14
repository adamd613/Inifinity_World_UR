using UnrealBuildTool;
using System.Collections.Generic;

public class InfinityWorldUEEditorTarget : TargetRules
{
	public InfinityWorldUEEditorTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Editor;
		DefaultBuildSettings = BuildSettingsVersion.V8;
		IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_9;
		ExtraModuleNames.Add("InfinityWorldUE");
	}
}
