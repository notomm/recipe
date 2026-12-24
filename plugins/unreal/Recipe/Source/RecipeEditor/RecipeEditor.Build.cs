// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

using UnrealBuildTool;

public class RecipeEditor : ModuleRules
{
	public RecipeEditor(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "DeveloperSettings" });
		PrivateDependencyModuleNames.AddRange(new[]
		{
			"DirectoryWatcher", "HTTP", "InputCore", "Json", "MessageLog", "Projects", "Slate", "SlateCore", "ToolMenus", "UnrealEd", "WebBrowser", "WorkspaceMenuStructure",
		});
		if (Target.bWithLiveCoding) PrivateIncludePathModuleNames.Add("LiveCoding");
	}
}
