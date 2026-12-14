using UnrealBuildTool;

public class InfinityWorldUE : ModuleRules
{
	public InfinityWorldUE(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;

		PublicDependencyModuleNames.AddRange(new string[]
		{
			"Core",
			"CoreUObject",
			"Engine",
			"InputCore",
			"EnhancedInput",
			"HTTP",
			"Json",
			"JsonUtilities",
			"Niagara",
			"UMG",
			"Slate",
			"SlateCore"
		});
	}
}
