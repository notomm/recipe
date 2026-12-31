// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

#pragma once

#include "Containers/Ticker.h"
#include "CoreMinimal.h"
#include "HAL/PlatformProcess.h"

class FJsonObject;

/**
 * Runs the Recipe compiler in the background (Resources/recipe.mjs, with Node.js) and asks it things. Only this computer can
 * reach it, and it ends when the editor ends.
 */
class FRecipeService
{
public:
	using FAnswer = TFunction<void(const TSharedPtr<FJsonObject>&)>;

	~FRecipeService() { Stop(); }

	void Start();
	void Stop();
	bool IsReady() const { return Port > 0; }
	/** Why it does not run, in words for the user. Empty when all is well. */
	const FText& Trouble() const { return Problem; }

	/** Asks one thing. The answer comes later, on the game thread; it is null when something went wrong. */
	void Ask(const TSharedRef<FJsonObject>& Question, FAnswer Answer);
	/** The page with the nodes. */
	FString Page() const;

private:
	bool Look(float DeltaTime);
	/** Answers every waiting question with "no". */
	void GiveUp();
	static FString FindNode();
	FString ReadyFile() const;

	FProcHandle Process;
	FTSTicker::FDelegateHandle Ticker;
	int32 Port = 0;
	FString Token;
	FText Problem;
	double Since = 0.0;
	/** Questions from before it was ready. */
	TArray<TPair<TSharedRef<FJsonObject>, FAnswer>> Waiting;
};
