// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

#pragma once

#include "CoreMinimal.h"
#include "Engine/DeveloperSettings.h"
#include "Engine/EngineTypes.h"
#include "RecipeSettings.generated.h"

/** Edit > Editor Preferences > Plugins > Recipe. */
UCLASS(config = EditorPerProjectUserSettings, meta = (DisplayName = "Recipe"))
class URecipeSettings : public UDeveloperSettings
{
	GENERATED_BODY()

public:
	virtual FName GetContainerName() const override { return TEXT("Editor"); }
	virtual FName GetCategoryName() const override { return TEXT("Plugins"); }

	/** Turn the scripts into C++, and compile it with Live Coding, every time a .recp file is saved. */
	UPROPERTY(config, EditAnywhere, Category = "Building")
	bool bRebuildOnSave = true;

	/** Where the C++ goes, from the project folder. Empty: Source/<Module>/Recipe. */
	UPROPERTY(config, EditAnywhere, Category = "Building")
	FString OutputFolder;

	/** Recipe needs Node.js. Only fill this in if it is not found by itself. */
	UPROPERTY(config, EditAnywhere, Category = "Building", meta = (FilePathFilter = "exe"))
	FFilePath NodePath;

	/** Draw the nodes in the style of the Kitchen Suite instead of Unreal's. */
	UPROPERTY(config, EditAnywhere, Category = "Nodes")
	bool bKitchenStyle = false;

	/** Call the nodes what Blueprint calls them. */
	UPROPERTY(config, EditAnywhere, Category = "Nodes")
	bool bBlueprintNames = false;
};
