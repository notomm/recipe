// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

#include "RecipeService.h"

#include "Dom/JsonObject.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformMisc.h"
#include "HttpModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "RecipeSettings.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

#define LOCTEXT_NAMESPACE "Recipe"

FString FRecipeService::ReadyFile() const
{
	return FPaths::ConvertRelativePathToFull(FPaths::ProjectIntermediateDir() / TEXT("Recipe/service.json"));
}

/** node.exe from the settings, the usual places, or the PATH. Empty when there is none. */
FString FRecipeService::FindNode()
{
	TArray<FString> Places;
	const FString Chosen = GetDefault<URecipeSettings>()->NodePath.FilePath;
	if (!Chosen.IsEmpty()) Places.Add(Chosen);
#if PLATFORM_WINDOWS
	const FString Name = TEXT("node.exe");
	Places.Add(FPlatformMisc::GetEnvironmentVariable(TEXT("ProgramFiles")) / TEXT("nodejs") / Name);
	Places.Add(FPlatformMisc::GetEnvironmentVariable(TEXT("LOCALAPPDATA")) / TEXT("Programs/nodejs") / Name);
#else
	const FString Name = TEXT("node");
	Places.Append({TEXT("/usr/local/bin/node"), TEXT("/opt/homebrew/bin/node"), TEXT("/usr/bin/node")});
#endif
	TArray<FString> Folders;
	FPlatformMisc::GetEnvironmentVariable(TEXT("PATH")).ParseIntoArray(Folders, FPlatformMisc::GetPathVarDelimiter());
	for (const FString& Folder : Folders) Places.Add(Folder / Name);
	for (const FString& Place : Places)
		if (FPaths::FileExists(Place)) return Place;
	return FString();
}

void FRecipeService::Start()
{
	if (Process.IsValid() && FPlatformProcess::IsProcRunning(Process)) return;
	Port = 0;
	const FString Node = FindNode();
	if (Node.IsEmpty())
	{
		Problem = LOCTEXT("NoNode", "Recipe needs Node.js 22 or newer. Install it from nodejs.org and start Unreal again. If it is installed: Editor Preferences > Plugins > Recipe > Node Path.");
		GiveUp();
		return;
	}
	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("Recipe"));
	const FString Script = FPaths::ConvertRelativePathToFull(Plugin->GetBaseDir() / TEXT("Resources/recipe.mjs")), Ready = ReadyFile();
	FString Root = FPaths::ConvertRelativePathToFull(FPaths::ProjectDir());
	Root.RemoveFromEnd(TEXT("/"));
	IFileManager::Get().MakeDirectory(*FPaths::GetPath(Ready), true);
	IFileManager::Get().Delete(*Ready, false, true, true);
	const FString Args = FString::Printf(TEXT("\"%s\" serve \"--root=%s\" \"--ready=%s\" --parent=%u"), *Script, *Root, *Ready, FPlatformProcess::GetCurrentProcessId());
	Process = FPlatformProcess::CreateProc(*Node, *Args, true, true, true, nullptr, 0, *Root, nullptr);
	Since = FPlatformTime::Seconds();
	Problem = Process.IsValid() ? LOCTEXT("Starting", "The Recipe compiler is starting.") : LOCTEXT("NoStart", "The Recipe compiler could not be started.");
	if (!Process.IsValid()) return GiveUp();
	if (!Ticker.IsValid()) Ticker = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateRaw(this, &FRecipeService::Look), 0.1f);
}

/** Waits for the file in which the compiler says where it is. */
bool FRecipeService::Look(float)
{
	FString Text;
	TSharedPtr<FJsonObject> Said;
	if (FFileHelper::LoadFileToString(Text, *ReadyFile()) && FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Said) && Said.IsValid())
	{
		Port = static_cast<int32>(Said->GetNumberField(TEXT("port")));
		Token = Said->GetStringField(TEXT("token"));
		Problem = FText::GetEmpty();
		Ticker.Reset();
		TArray<TPair<TSharedRef<FJsonObject>, FAnswer>> Now = MoveTemp(Waiting);
		Waiting.Empty();
		for (auto& Question : Now) Ask(Question.Key, MoveTemp(Question.Value));
		return false;
	}
	if (FPlatformTime::Seconds() - Since < 15.0) return true;
	Problem = LOCTEXT("NoAnswer", "The Recipe compiler does not answer.");
	Ticker.Reset();
	GiveUp();
	return false;
}

void FRecipeService::GiveUp()
{
	// Taken out first: an answer may ask something new.
	const TArray<TPair<TSharedRef<FJsonObject>, FAnswer>> Now = MoveTemp(Waiting);
	Waiting.Empty();
	for (const auto& Question : Now) Question.Value(nullptr);
}

void FRecipeService::Stop()
{
	if (Ticker.IsValid()) FTSTicker::GetCoreTicker().RemoveTicker(Ticker);
	Ticker.Reset();
	if (Process.IsValid())
	{
		FPlatformProcess::TerminateProc(Process, true);
		FPlatformProcess::CloseProc(Process);
	}
	Port = 0;
	Waiting.Empty();
}

void FRecipeService::Ask(const TSharedRef<FJsonObject>& Question, FAnswer Answer)
{
	if (!IsReady() || !FPlatformProcess::IsProcRunning(Process))
	{
		Waiting.Emplace(Question, MoveTemp(Answer));
		Start();
		return;
	}
	FString Body;
	FJsonSerializer::Serialize(Question, TJsonWriterFactory<>::Create(&Body));
	const TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(FString::Printf(TEXT("http://127.0.0.1:%d/api"), Port));
	Request->SetVerb(TEXT("POST"));
	Request->SetHeader(TEXT("x-recipe-token"), Token);
	Request->SetHeader(TEXT("Content-Type"), TEXT("application/json"));
	Request->SetContentAsString(Body);
	Request->OnProcessRequestComplete().BindLambda([Answer = MoveTemp(Answer)](FHttpRequestPtr, FHttpResponsePtr Response, bool bWorked)
	{
		TSharedPtr<FJsonObject> Said;
		if (bWorked && Response.IsValid()) FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Response->GetContentAsString()), Said);
		Answer(Said);
	});
	Request->ProcessRequest();
}

FString FRecipeService::Page() const
{
	const URecipeSettings* Settings = GetDefault<URecipeSettings>();
	return FString::Printf(TEXT("http://127.0.0.1:%d/?token=%s&look=%s&names=%s"), Port, *Token, Settings->bKitchenStyle ? TEXT("kitchen") : TEXT("unreal"), Settings->bBlueprintNames ? TEXT("blueprint") : TEXT("recipe"));
}

#undef LOCTEXT_NAMESPACE
