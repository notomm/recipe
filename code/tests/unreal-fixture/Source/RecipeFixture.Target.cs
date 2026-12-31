// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

using UnrealBuildTool;

public class RecipeFixtureTarget : TargetRules
{
	public RecipeFixtureTarget(TargetInfo Target) : base(Target)
	{
		Type = TargetType.Game;
		DefaultBuildSettings = BuildSettingsVersion.Latest;
		IncludeOrderVersion = EngineIncludeOrderVersion.Latest;
		ExtraModuleNames.Add("RecipeFixture");
	}
}
