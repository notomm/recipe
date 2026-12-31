// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// The Recipe menu in the toolbar, building on save, the list of mistakes, and the tab with the nodes.
#include "Brushes/SlateImageBrush.h"
#include "CoreMinimal.h"
#include "DirectoryWatcherModule.h"
#include "Dom/JsonObject.h"
#include "Dom/JsonValue.h"
#include "Framework/Application/SlateApplication.h"
#include "Framework/Docking/TabManager.h"
#include "Framework/Notifications/NotificationManager.h"
#include "HAL/FileManager.h"
#include "HAL/PlatformProcess.h"
#include "IDirectoryWatcher.h"
#include "IMessageLogListing.h"
#include "Interfaces/IPluginManager.h"
#include "Logging/MessageLog.h"
#include "Logging/TokenizedMessage.h"
#include "MessageLogInitializationOptions.h"
#include "MessageLogModule.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"
#include "RecipeService.h"
#include "RecipeSettings.h"
#include "SWebBrowser.h"
#include "Styling/AppStyle.h"
#include "Styling/SlateStyle.h"
#include "Styling/SlateStyleRegistry.h"
#include "ToolMenus.h"
#include "Widgets/Docking/SDockTab.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Notifications/SNotificationList.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Text/STextBlock.h"
#include "WorkspaceMenuStructure.h"
#include "WorkspaceMenuStructureModule.h"

#if WITH_LIVE_CODING
#include "ILiveCodingModule.h"
#endif

#define LOCTEXT_NAMESPACE "Recipe"

static const FName NodesTab(TEXT("RecipeNodes"));
static const FName LogName(TEXT("Recipe"));

class FRecipeEditorModule : public IModuleInterface
{
public:
	virtual void StartupModule() override
	{
		if (IsRunningCommandlet()) return;
		AddStyle();
		FMessageLogInitializationOptions Options;
		Options.bShowPages = false;
		Options.bAllowClear = true;
		FModuleManager::LoadModuleChecked<FMessageLogModule>("MessageLog").RegisterLogListing(LogName, LOCTEXT("Log", "Recipe"), Options);

		FGlobalTabmanager::Get()->RegisterNomadTabSpawner(NodesTab, FOnSpawnTab::CreateRaw(this, &FRecipeEditorModule::SpawnNodes))
			.SetDisplayName(LOCTEXT("Nodes", "Recipe"))
			.SetTooltipText(LOCTEXT("NodesTip", "Your scripts as text and as nodes"))
			.SetGroup(WorkspaceMenu::GetMenuStructure().GetToolsCategory())
			.SetIcon(Mark());
		UToolMenus::RegisterStartupCallback(FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FRecipeEditorModule::AddMenus));

		if (IDirectoryWatcher* Watcher = FModuleManager::LoadModuleChecked<FDirectoryWatcherModule>("DirectoryWatcher").Get())
			Watcher->RegisterDirectoryChangedCallback_Handle(Watched(), IDirectoryWatcher::FDirectoryChanged::CreateRaw(this, &FRecipeEditorModule::OnFilesChanged), Watching);
		if (HasScripts()) Service.Start();
	}

	virtual void ShutdownModule() override
	{
		if (Waiting.IsValid()) FTSTicker::GetCoreTicker().RemoveTicker(Waiting);
		Service.Stop();
		if (Watching.IsValid())
			if (FDirectoryWatcherModule* Module = FModuleManager::GetModulePtr<FDirectoryWatcherModule>("DirectoryWatcher"))
				if (IDirectoryWatcher* Watcher = Module->Get()) Watcher->UnregisterDirectoryChangedCallback_Handle(Watched(), Watching);
		if (UObjectInitialized())
		{
			UToolMenus::UnRegisterStartupCallback(this);
			UToolMenus::UnregisterOwner(this);
		}
		if (FSlateApplication::IsInitialized()) FGlobalTabmanager::Get()->UnregisterNomadTabSpawner(NodesTab);
		if (Style.IsValid()) FSlateStyleRegistry::UnRegisterSlateStyle(*Style);
		Style.Reset();
	}

private:
	/** Recipe's own mark, for the button in the toolbar and the tab. */
	void AddStyle()
	{
		const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("Recipe"));
		if (!Plugin.IsValid()) return;
		Style = MakeShared<FSlateStyleSet>(FName(TEXT("RecipeStyle")));
		Style->Set("Recipe.Mark", new FSlateVectorImageBrush(Plugin->GetBaseDir() / TEXT("Resources/Mark.svg"), FVector2D(16.0, 16.0)));
		FSlateStyleRegistry::RegisterSlateStyle(*Style);
	}
	FSlateIcon Mark() const
	{
		return Style.IsValid() ? FSlateIcon(Style->GetStyleSetName(), "Recipe.Mark") : FSlateIcon(FAppStyle::GetAppStyleSetName(), "GraphEditor.EventGraph_16x");
	}

	static FString Watched() { return FPaths::ConvertRelativePathToFull(FPaths::ProjectDir()); }

	static bool HasScripts()
	{
		TArray<FString> Found;
		IFileManager::Get().FindFilesRecursive(Found, *Watched(), TEXT("*.recp"), true, false);
		return Found.Num() > 0;
	}

	// ---------------------------------------------------------------- the menu

	void AddMenus()
	{
		FToolMenuOwnerScoped Owner(this);
		UToolMenu* Bar = UToolMenus::Get()->ExtendMenu("LevelEditor.LevelEditorToolBar.PlayToolBar");
		FToolMenuSection& Section = Bar->FindOrAddSection("Recipe");
		FToolMenuEntry Entry = FToolMenuEntry::InitComboButton("RecipeMenu", FUIAction(), FNewToolMenuDelegate::CreateRaw(this, &FRecipeEditorModule::FillMenu),
			LOCTEXT("Menu", "Recipe"), LOCTEXT("MenuTip", "Game scripts as text and as nodes"), Mark());
		// With its name next to the picture.
		Entry.StyleNameOverride = "CalloutToolbar";
		Section.AddEntry(Entry);
		FillMenu(UToolMenus::Get()->ExtendMenu("LevelEditor.MainMenu.Tools"));
	}

	void FillMenu(UToolMenu* Menu)
	{
		FToolMenuSection& Section = Menu->FindOrAddSection("Recipe", LOCTEXT("Section", "Recipe"));
		Section.AddMenuEntry("RecipeOpen", LOCTEXT("Open", "Open Scripts and Nodes"), LOCTEXT("OpenTip", "Your .recp files as text and as nodes, side by side"), Mark(),
			FUIAction(FExecuteAction::CreateLambda([] { FGlobalTabmanager::Get()->TryInvokeTab(NodesTab); })));
		Section.AddMenuEntry("RecipeBuild", LOCTEXT("Build", "Build Scripts"), LOCTEXT("BuildTip", "Turns all scripts into C++ and compiles it with Live Coding"), FSlateIcon(FAppStyle::GetAppStyleSetName(), "LevelEditor.Recompile"),
			FUIAction(FExecuteAction::CreateRaw(this, &FRecipeEditorModule::Build, true)));
		Section.AddMenuEntry("RecipeNew", LOCTEXT("New", "New Script"), LOCTEXT("NewTip", "Makes a script in the folder Scripts of your project"), FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Plus"),
			FUIAction(FExecuteAction::CreateRaw(this, &FRecipeEditorModule::NewScript)));
		Section.AddMenuEntry("RecipeLog", LOCTEXT("Mistakes", "Show Mistakes"), LOCTEXT("MistakesTip", "What is wrong in your scripts"), FSlateIcon(FAppStyle::GetAppStyleSetName(), "Icons.Warning"),
			FUIAction(FExecuteAction::CreateLambda([] { FModuleManager::LoadModuleChecked<FMessageLogModule>("MessageLog").OpenMessageLog(LogName); })));
		Section.AddMenuEntry("RecipeOnSave", LOCTEXT("OnSave", "Rebuild on Save"), LOCTEXT("OnSaveTip", "Build every time a .recp file is saved, in any editor"), FSlateIcon(),
			FUIAction(FExecuteAction::CreateLambda([] { URecipeSettings* Settings = GetMutableDefault<URecipeSettings>(); Settings->bRebuildOnSave = !Settings->bRebuildOnSave; Settings->SaveConfig(); }),
				FCanExecuteAction(), FIsActionChecked::CreateLambda([] { return GetDefault<URecipeSettings>()->bRebuildOnSave; })), EUserInterfaceActionType::ToggleButton);
	}

	void NewScript()
	{
		const FString Folder = Watched() / TEXT("Scripts");
		FString Name = TEXT("NewScript");
		for (int32 Number = 2; FPaths::FileExists(Folder / Name + TEXT(".recp")); ++Number) Name = FString::Printf(TEXT("NewScript%d"), Number);
		FFileHelper::SaveStringToFile(FString::Printf(TEXT("script %s\n\non start\n    log(\"Hello\")\n"), *Name), *(Folder / Name + TEXT(".recp")), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
		Open(TEXT("Scripts/") + Name + TEXT(".recp"), 0);
	}

	// ---------------------------------------------------------------- building

	void OnFilesChanged(const TArray<FFileChangeData>& Changes)
	{
		const bool bScript = Changes.ContainsByPredicate([](const FFileChangeData& Change) { return Change.Filename.EndsWith(TEXT(".recp")); });
		if (!bScript || !GetDefault<URecipeSettings>()->bRebuildOnSave || Waiting.IsValid()) return;
		// Some editors save in several steps, so wait a moment.
		Waiting = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([this](float) { Waiting.Reset(); Build(false); return false; }), 0.4f);
	}

	static void Tell(const FText& Text, bool bGood)
	{
		FNotificationInfo Info(Text);
		Info.ExpireDuration = bGood ? 3.0f : 7.0f;
		if (!bGood) Info.Hyperlink = FSimpleDelegate::CreateLambda([] { FModuleManager::LoadModuleChecked<FMessageLogModule>("MessageLog").OpenMessageLog(LogName); });
		if (!bGood) Info.HyperlinkText = LOCTEXT("Show", "Show");
		if (const TSharedPtr<SNotificationItem> Item = FSlateNotificationManager::Get().AddNotification(Info)) Item->SetCompletionState(bGood ? SNotificationItem::CS_Success : SNotificationItem::CS_Fail);
	}

	/** The .Build.cs of the project, or empty for a project without C++. */
	static FString FindRules()
	{
		TArray<FString> Found;
		IFileManager::Get().FindFilesRecursive(Found, *(Watched() / TEXT("Source")), TEXT("*.Build.cs"), true, false);
		return Found.Num() ? Found[0] : FString();
	}

	/** `bAsked`: by the user, so also say when there was nothing to do. */
	void Build(bool bAsked)
	{
		const FString Rules = FindRules();
		if (Rules.IsEmpty())
		{
			FMessageLog(LogName).Error(LOCTEXT("NoCode", "This project has no C++ yet, and Recipe writes C++. Choose Tools > New C++ Class… once (any class will do), then build again."));
			Tell(LOCTEXT("NoCodeShort", "Recipe: this project has no C++ yet."), false);
			return;
		}
		const TSharedRef<FJsonObject> Question = MakeShared<FJsonObject>();
		Question->SetStringField(TEXT("do"), TEXT("build"));
		Question->SetStringField(TEXT("target"), TEXT("unreal"));
		if (!GetDefault<URecipeSettings>()->OutputFolder.IsEmpty()) Question->SetStringField(TEXT("out"), GetDefault<URecipeSettings>()->OutputFolder);
		Service.Ask(Question, [this, bAsked, Rules](const TSharedPtr<FJsonObject>& Said)
		{
			if (!Said.IsValid())
			{
				FMessageLog(LogName).Error(Service.Trouble().IsEmpty() ? LOCTEXT("Silent", "The Recipe compiler did not answer.") : Service.Trouble());
				return Tell(LOCTEXT("SilentShort", "Recipe could not build."), false);
			}
			bool bGood = false;
			Said->TryGetBoolField(TEXT("ok"), bGood);
			const TArray<TSharedPtr<FJsonValue>>* Changed = nullptr;
			const bool bChanged = Said->TryGetArrayField(TEXT("changed"), Changed) && Changed->Num() > 0;
			ShowMistakes(*Said);
			CheckRules(Rules);
			if (!bGood) return Tell(LOCTEXT("Bad", "Recipe: some scripts have mistakes."), false);
			if (bChanged && Compile()) Tell(LOCTEXT("Compiling", "Recipe: built. Live Coding compiles it now."), true);
			else if (bChanged) Tell(LOCTEXT("Built", "Recipe: built. Live Coding is off, so close Unreal and compile the project."), true);
			else if (bAsked) Tell(LOCTEXT("Same", "Recipe: everything is up to date."), true);
		});
	}

	static bool Compile()
	{
#if WITH_LIVE_CODING
		if (ILiveCodingModule* LiveCoding = FModuleManager::GetModulePtr<ILiveCodingModule>(LIVE_CODING_MODULE_NAME))
			if (LiveCoding->IsEnabledForSession() || LiveCoding->IsEnabledByDefault())
			{
				LiveCoding->EnableForSession(true);
				LiveCoding->Compile();
				return true;
			}
#endif
		return false;
	}

	/** The C++ from Recipe uses these modules. Without them the project does not compile, and Unreal's message does not say why. */
	static void CheckRules(const FString& Rules)
	{
		FString Text;
		if (!FFileHelper::LoadFileToString(Text, *Rules)) return;
		TArray<FString> Missing;
		for (const TCHAR* Name : {TEXT("InputCore"), TEXT("NavigationSystem")})
			if (!Text.Contains(FString::Printf(TEXT("\"%s\""), Name))) Missing.Add(FString::Printf(TEXT("\"%s\""), Name));
		if (Missing.Num())
			FMessageLog(LogName).Warning(FText::Format(LOCTEXT("Rules", "Add {0} to PublicDependencyModuleNames in {1}. The C++ from Recipe needs it."), FText::FromString(FString::Join(Missing, TEXT(", "))), FText::FromString(FPaths::GetCleanFilename(Rules))));
	}

	/** Fills the list. What was changed by hand comes from the build, the rest from a check of every script. */
	void ShowMistakes(const FJsonObject& Built)
	{
		FModuleManager::LoadModuleChecked<FMessageLogModule>("MessageLog").GetLogListing(LogName)->ClearMessages();
		const TArray<TSharedPtr<FJsonValue>>* Lines = nullptr;
		if (Built.TryGetArrayField(TEXT("lines"), Lines))
			for (const TSharedPtr<FJsonValue>& Line : *Lines)
			{
				const FString Text = Line->AsObject()->GetStringField(TEXT("text"));
				if (Text.Contains(TEXT("was changed by hand")) || Text.Contains(TEXT("was not made by Recipe"))) FMessageLog(LogName).Warning(FText::FromString(Text));
			}
		const TSharedRef<FJsonObject> Question = MakeShared<FJsonObject>();
		Question->SetStringField(TEXT("do"), TEXT("check"));
		Service.Ask(Question, [this](const TSharedPtr<FJsonObject>& Said)
		{
			const TArray<TSharedPtr<FJsonValue>>* Files = nullptr;
			if (!Said.IsValid() || !Said->TryGetArrayField(TEXT("files"), Files)) return;
			for (const TSharedPtr<FJsonValue>& File : *Files)
			{
				const FString Path = File->AsObject()->GetStringField(TEXT("path"));
				for (const TSharedPtr<FJsonValue>& Value : File->AsObject()->GetArrayField(TEXT("problems")))
				{
					const TSharedPtr<FJsonObject> One = Value->AsObject();
					const int32 Line = static_cast<int32>(One->GetNumberField(TEXT("line")));
					const TSharedRef<FTokenizedMessage> Message = FTokenizedMessage::Create(One->GetBoolField(TEXT("error")) ? EMessageSeverity::Error : EMessageSeverity::Warning);
					Message->AddToken(FActionToken::Create(FText::FromString(FString::Printf(TEXT("%s, line %d"), *Path, Line + 1)), LOCTEXT("Go", "Open this script"), FOnActionTokenExecuted::CreateLambda([this, Path, Line] { Open(Path, Line); })));
					Message->AddToken(FTextToken::Create(FText::FromString(One->GetStringField(TEXT("text")))));
					FMessageLog(LogName).AddMessage(Message);
				}
			}
		});
	}

	// ---------------------------------------------------------------- the tab with the nodes

	void Open(const FString& Path, int32 Line)
	{
		Goal = FString::Printf(TEXT("&file=%s&line=%d"), *Path.Replace(TEXT("%"), TEXT("%25")).Replace(TEXT("&"), TEXT("%26")).Replace(TEXT("#"), TEXT("%23")).Replace(TEXT(" "), TEXT("%20")), Line);
		if (Browser.IsValid() && Service.IsReady()) Browser.Pin()->LoadURL(Service.Page() + Goal);
		FGlobalTabmanager::Get()->TryInvokeTab(NodesTab);
	}

	TSharedRef<SDockTab> SpawnNodes(const FSpawnTabArgs&)
	{
		const TSharedRef<SDockTab> Tab = SNew(SDockTab).TabRole(ETabRole::NomadTab);
		const TSharedRef<SBox> Room = SNew(SBox).HAlign(HAlign_Center).VAlign(VAlign_Center)[SNew(STextBlock).Text(LOCTEXT("Wait", "The Recipe compiler is starting…"))];
		Tab->SetContent(Room);
		const TWeakPtr<SBox> Weak = Room;
		// Any question will do: the answer says that it runs.
		const TSharedRef<FJsonObject> Question = MakeShared<FJsonObject>();
		Question->SetStringField(TEXT("do"), TEXT("list"));
		Service.Ask(Question, [this, Weak](const TSharedPtr<FJsonObject>& Said)
		{
			const TSharedPtr<SBox> Here = Weak.Pin();
			if (!Here.IsValid()) return;
			if (!Said.IsValid())
			{
				Here->SetContent(SNew(STextBlock).AutoWrapText(true).Text(Service.Trouble()));
				return;
			}
			const TSharedRef<SWebBrowser> View = SNew(SWebBrowser).InitialURL(Service.Page() + Goal).ShowControls(false).ShowAddressBar(false).ShowErrorMessage(true);
			Browser = View;
			Here->SetHAlign(HAlign_Fill);
			Here->SetVAlign(VAlign_Fill);
			Here->SetContent(SNew(SVerticalBox)
				+ SVerticalBox::Slot().FillHeight(1.0f)[View]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Right).Padding(4.0f)
				[
					SNew(SButton).Text(LOCTEXT("Outside", "Open in Your Web Browser")).OnClicked_Lambda([this]
					{
						FPlatformProcess::LaunchURL(*Service.Page(), nullptr, nullptr);
						return FReply::Handled();
					})
				]);
		});
		return Tab;
	}

	FRecipeService Service;
	TSharedPtr<FSlateStyleSet> Style;
	FDelegateHandle Watching;
	FTSTicker::FDelegateHandle Waiting;
	TWeakPtr<SWebBrowser> Browser;
	/** Which script and line the tab opens. */
	FString Goal;
};

IMPLEMENT_MODULE(FRecipeEditorModule, RecipeEditor)

#undef LOCTEXT_NAMESPACE
