// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

using UnrealBuildTool;

public class RecipeFixture : ModuleRules
{
	public RecipeFixture(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		// Every file on its own: a missing include cannot hide behind another file.
		bUseUnity = false;
		// These five are what the C++ made by Recipe needs.
		PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "InputCore", "NavigationSystem" });
	}
}
