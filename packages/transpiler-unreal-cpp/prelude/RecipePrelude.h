// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Helpers for the C++ that Recipe writes: list access that cannot crash, maths with Recipe's rules, input, moving and path
// finding. Written by hand. `recipe build` puts a copy next to the generated files; do not edit the copy.
// Needs the modules Core, CoreUObject, Engine, InputCore and NavigationSystem in your .Build.cs.
#pragma once

#include <cmath>
#include <type_traits>

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "Components/TextRenderComponent.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Actor.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/PlayerInput.h"
#include "InputCoreTypes.h"
#include "Kismet/GameplayStatics.h"
#include "NavigationPath.h"
#include "NavigationSystem.h"

/** Goes up when generated code needs a newer prelude. */
#define RECIPE_PRELUDE_VERSION 2

DEFINE_LOG_CATEGORY_STATIC(LogRecipe, Log, All);

/** The way go_to is following, kept between frames so the path is not searched again every time. */
struct FRecipeWalk
{
	TArray<FVector> Points;
	FVector Goal = FVector::ZeroVector;
	double NextSearch = -1.0;
};

namespace Recipe
{
	constexpr double UnitsPerMeter = 100.0;

	/** Something went wrong in a way the game survives. Names the node, so the editor can find it. */
	inline void Problem(const TCHAR* Node, const FString& What)
	{
		UE_LOG(LogRecipe, Error, TEXT("%s [%s]"), *What, Node);
	}

	// ---------------------------------------------------------------- empty values and actors

	/** What a value is before it is set: 0, "", an empty list, nothing. */
	template <typename T>
	T Empty()
	{
		if constexpr (std::is_same_v<T, FVector>) { return FVector::ZeroVector; }
		else if constexpr (std::is_same_v<T, FVector2D>) { return FVector2D::ZeroVector; }
		else { return T(); }
	}

	/** How an item comes out of a list: actors as plain pointers, everything else as it is. */
	template <typename T> struct TOut { using Type = T; };
	template <> struct TOut<TObjectPtr<AActor>> { using Type = AActor*; };

	/** The actor if it still exists; otherwise reports it and gives none. */
	inline AActor* Alive(AActor* Actor, const TCHAR* Node)
	{
		if (IsValid(Actor)) { return Actor; }
		Problem(Node, TEXT("This actor no longer exists."));
		return nullptr;
	}
	inline FVector Pos(AActor* Actor, const TCHAR* Node)
	{
		const AActor* Found = Alive(Actor, Node);
		return Found ? Found->GetActorLocation() : FVector::ZeroVector;
	}
	inline FVector Forward(AActor* Actor, const TCHAR* Node)
	{
		const AActor* Found = Alive(Actor, Node);
		return Found ? Found->GetActorForwardVector() : FVector::ZeroVector;
	}
	inline FString NameOf(AActor* Actor, const TCHAR* Node)
	{
		const AActor* Found = Alive(Actor, Node);
		return Found ? Found->GetActorNameOrLabel() : FString();
	}
	inline bool HasTag(AActor* Actor, const FString& Tag, const TCHAR* Node)
	{
		const AActor* Found = Alive(Actor, Node);
		return Found && Found->ActorHasTag(FName(*Tag));
	}
	inline void Teleport(AActor* Actor, const FVector& Place)
	{
		Actor->SetActorLocation(Place, false, nullptr, ETeleportType::TeleportPhysics);
	}
	inline void Destroy(AActor* Actor)
	{
		if (IsValid(Actor)) { Actor->Destroy(); }
	}
	/** On the text component of an actor. One without gets a text above it. */
	inline void SetText(AActor* Actor, const FString& Text)
	{
		if (!IsValid(Actor)) { return; }
		UTextRenderComponent* Sign = Actor->FindComponentByClass<UTextRenderComponent>();
		if (!Sign)
		{
			Sign = NewObject<UTextRenderComponent>(Actor);
			Sign->SetupAttachment(Actor->GetRootComponent());
			Sign->SetRelativeLocation(FVector(0.0, 0.0, 120.0));
			Sign->SetHorizontalAlignment(EHTA_Center);
			Sign->SetWorldSize(40.0f);
			Sign->RegisterComponent();
		}
		Sign->SetText(FText::FromString(Text));
	}
	inline void SetVisible(AActor* Actor, bool bVisible)
	{
		if (IsValid(Actor)) { Actor->SetActorHiddenInGame(!bVisible); }
	}
	inline void RestartLevel(const UActorComponent* Script)
	{
		// The whole path of the level, without what Unreal adds to it while playing in the editor.
		UGameplayStatics::OpenLevel(Script, FName(*UWorld::RemovePIEPrefix(Script->GetOutermost()->GetName())));
	}

	// ---------------------------------------------------------------- values as text

	/** At most 3 decimals, no trailing zeros: the same in every engine. */
	inline FString Show(double Value)
	{
		const double Scaled = Value * 1000.0;
		const double Rounded = (Scaled < 0.0 ? -FMath::FloorToDouble(-Scaled + 0.5) : FMath::FloorToDouble(Scaled + 0.5)) / 1000.0;
		FString Text = FString::Printf(TEXT("%.3f"), Rounded);
		while (Text.EndsWith(TEXT("0"))) { Text.LeftChopInline(1); }
		if (Text.EndsWith(TEXT("."))) { Text.LeftChopInline(1); }
		return Text.Equals(TEXT("-0")) ? FString(TEXT("0")) : Text;
	}
	inline FString Show(int32 Value) { return FString::Printf(TEXT("%d"), Value); }
	inline FString Show(bool Value) { return Value ? FString(TEXT("true")) : FString(TEXT("false")); }
	inline FString Show(const FString& Value) { return Value; }
	inline FString Show(const FVector2D& Value) { return FString::Printf(TEXT("(%s, %s)"), *Show(Value.X), *Show(Value.Y)); }
	inline FString Show(const FVector& Value) { return FString::Printf(TEXT("(%s, %s, %s)"), *Show(Value.X), *Show(Value.Y), *Show(Value.Z)); }
	inline FString Show(AActor* Value) { return IsValid(Value) ? Value->GetActorNameOrLabel() : FString(TEXT("none")); }
	inline FString Show(const TObjectPtr<AActor>& Value) { return Show(Value.Get()); }
	/** Enums: the generated header has a RecipeShow for each. */
	template <typename T, typename = std::enable_if_t<std::is_enum_v<T>>>
	FString Show(T Value) { return RecipeShow(Value); }
	template <typename T> FString Show(const TOptional<T>& Value);
	template <typename T> FString Show(const TArray<T>& Items);
	template <typename K, typename V> FString Show(const TMap<K, V>& Entries);
	template <typename T>
	FString Show(const TOptional<T>& Value) { return Value.IsSet() ? Show(Value.GetValue()) : FString(TEXT("none")); }
	template <typename T>
	FString Show(const TArray<T>& Items)
	{
		FString Text = TEXT("list(");
		for (int32 Index = 0; Index < Items.Num(); ++Index) { Text += (Index ? FString(TEXT(", ")) : FString()) + Show(Items[Index]); }
		return Text + TEXT(")");
	}
	template <typename K, typename V>
	FString Show(const TMap<K, V>& Entries)
	{
		FString Text = TEXT("dictionary(");
		bool bFirst = true;
		for (const auto& Pair : Entries)
		{
			Text += (bFirst ? FString() : FString(TEXT(", "))) + Show(Pair.Key) + TEXT(": ") + Show(Pair.Value);
			bFirst = false;
		}
		return Text + TEXT(")");
	}
	inline int32 Length(const FString& Text)
	{
		// Characters outside the basic plane take two TCHARs on Windows, and count as one here.
		int32 Count = 0;
		for (const TCHAR Char : Text) { if ((static_cast<uint32>(Char) & 0xFC00u) != 0xDC00u) { ++Count; } }
		return Count;
	}

	/** Capitals count, and every text contains the empty one. */
	inline bool Contains(const FString& Text, const FString& Part) { return Part.IsEmpty() || Text.Contains(Part, ESearchCase::CaseSensitive); }

	// ---------------------------------------------------------------- equality

	/** FString's own == ignores capitals. Recipe's does not. */
	inline bool Same(const FString& A, const FString& B) { return A.Equals(B, ESearchCase::CaseSensitive); }
	/** An actor that was destroyed counts as none. */
	inline bool Same(const AActor* A, const AActor* B) { return (IsValid(A) ? A : nullptr) == (IsValid(B) ? B : nullptr); }
	inline bool Same(const TObjectPtr<AActor>& A, const AActor* B) { return Same(A.Get(), B); }
	template <typename A, typename B, typename = std::enable_if_t<(std::is_arithmetic_v<A> || std::is_enum_v<A>) && (std::is_arithmetic_v<B> || std::is_enum_v<B>)>>
	bool Same(A First, B Second) { return First == Second; }
	inline bool Same(const FVector& A, const FVector& B) { return A == B; }
	inline bool Same(const FVector2D& A, const FVector2D& B) { return A == B; }
	template <typename A, typename B> bool Same(const TOptional<A>& First, const TOptional<B>& Second);
	template <typename A, typename B> bool Same(const TOptional<A>& First, const B& Second);
	template <typename A, typename B> bool Same(const A& First, const TOptional<B>& Second);
	template <typename T>
	bool Same(const TArray<T>& A, const TArray<T>& B)
	{
		if (A.Num() != B.Num()) { return false; }
		for (int32 Index = 0; Index < A.Num(); ++Index) { if (!Same(A[Index], B[Index])) { return false; } }
		return true;
	}
	template <typename A, typename B>
	bool Same(const TOptional<A>& First, const TOptional<B>& Second) { return First.IsSet() == Second.IsSet() && (!First.IsSet() || Same(First.GetValue(), Second.GetValue())); }
	template <typename A, typename B>
	bool Same(const TOptional<A>& First, const B& Second) { return First.IsSet() && Same(First.GetValue(), Second); }
	template <typename A, typename B>
	bool Same(const A& First, const TOptional<B>& Second) { return Second.IsSet() && Same(First, Second.GetValue()); }

	// ---------------------------------------------------------------- something or nothing

	template <typename F>
	AActor* ActorOr(AActor* Actor, F&& Otherwise) { return IsValid(Actor) ? Actor : Otherwise(); }
	template <typename R, typename T, typename F>
	R ValueOr(const TOptional<T>& Value, F&& Otherwise)
	{
		if (Value.IsSet()) { return R(Value.GetValue()); }
		return Otherwise();
	}
	inline TOptional<double> ToFloat(const TOptional<int32>& Value) { return Value.IsSet() ? TOptional<double>(static_cast<double>(Value.GetValue())) : TOptional<double>(); }

	// ---------------------------------------------------------------- lists and dictionaries

	/** The item at a position, or null. `First` is where the list starts counting: 1, or 0 for an array. */
	template <typename T>
	T* Slot(TArray<T>& Items, int32 Position, int32 First, const TCHAR* Node)
	{
		if (Items.IsValidIndex(Position - First)) { return &Items[Position - First]; }
		Problem(Node, FString::Printf(TEXT("There is no item %d in this list, which has %d."), Position, Items.Num()));
		return nullptr;
	}
	/** Reads an item. Outside the list it reports the problem and gives the empty value, so the game goes on. */
	template <typename T>
	typename TOut<T>::Type At(const TArray<T>& Items, int32 Position, int32 First, const TCHAR* Node)
	{
		if (Items.IsValidIndex(Position - First)) { return Items[Position - First]; }
		Problem(Node, FString::Printf(TEXT("There is no item %d in this list, which has %d."), Position, Items.Num()));
		return Empty<typename TOut<T>::Type>();
	}
	template <typename T>
	typename TOut<T>::Type Last(const TArray<T>& Items, const TCHAR* Node) { return At(Items, Items.Num(), 1, Node); }
	template <typename T>
	typename TOut<T>::Type Pick(const TArray<T>& Items, const TCHAR* Node) { return At(Items, Items.Num() > 0 ? FMath::RandRange(1, Items.Num()) : 1, 1, Node); }

	template <typename T, typename V>
	int32 IndexOf(const TArray<T>& Items, const V& Item)
	{
		for (int32 Index = 0; Index < Items.Num(); ++Index) { if (Same(Items[Index], Item)) { return Index; } }
		return INDEX_NONE;
	}
	template <typename T, typename V>
	bool Has(const TArray<T>& Items, const V& Item) { return IndexOf(Items, Item) != INDEX_NONE; }
	template <typename T, typename V>
	TOptional<int32> Find(const TArray<T>& Items, const V& Item, int32 First)
	{
		const int32 Index = IndexOf(Items, Item);
		return Index == INDEX_NONE ? TOptional<int32>() : TOptional<int32>(Index + First);
	}
	template <typename T, typename V>
	void Insert(TArray<T>& Items, const V& Item, int32 Position, int32 First, const TCHAR* Node)
	{
		if (Position - First == Items.Num() || Items.IsValidIndex(Position - First)) { Items.Insert(T(Item), Position - First); return; }
		Problem(Node, FString::Printf(TEXT("There is no item %d in this list, which has %d."), Position, Items.Num()));
	}
	template <typename T, typename V>
	void Remove(TArray<T>& Items, const V& Item)
	{
		const int32 Index = IndexOf(Items, Item);
		if (Index != INDEX_NONE) { Items.RemoveAt(Index); }
	}
	template <typename T>
	void RemoveAt(TArray<T>& Items, int32 Position, int32 First, const TCHAR* Node)
	{
		if (Slot(Items, Position, First, Node)) { Items.RemoveAt(Position - First); }
	}
	template <typename T>
	void Sort(TArray<T>& Items) { Items.Sort(); }
	inline void Sort(TArray<FString>& Items)
	{
		Items.Sort([](const FString& A, const FString& B) { return A.Compare(B, ESearchCase::CaseSensitive) < 0; });
	}
	template <typename T>
	void Reverse(TArray<T>& Items) { for (int32 A = 0, B = Items.Num() - 1; A < B; ++A, --B) { Items.Swap(A, B); } }
	template <typename T>
	void Shuffle(TArray<T>& Items) { for (int32 Index = Items.Num() - 1; Index > 0; --Index) { Items.Swap(Index, FMath::RandRange(0, Index)); } }
	inline FString Join(const TArray<FString>& Items, const FString& Between) { return FString::Join(Items, *Between); }
	/** Events hand actors to Blueprint as plain pointers. */
	inline TArray<AActor*> Plain(const TArray<TObjectPtr<AActor>>& Items)
	{
		TArray<AActor*> Out;
		for (const TObjectPtr<AActor>& Item : Items) { Out.Add(Item.Get()); }
		return Out;
	}

	template <typename K, typename V, typename Q>
	auto Look(const TMap<K, V>& Entries, const Q& Key)
	{
		const V* Found = Entries.Find(Key);
		if constexpr (std::is_same_v<V, TObjectPtr<AActor>>) { return Found ? Found->Get() : static_cast<AActor*>(nullptr); }
		else { return Found ? TOptional<V>(*Found) : TOptional<V>(); }
	}
	/** The entry to write to. A new one starts empty, so counting up works from the first time. */
	template <typename K, typename V, typename Q>
	V& Entry(TMap<K, V>& Entries, const Q& Key)
	{
		if (V* Found = Entries.Find(Key)) { return *Found; }
		return Entries.Add(Key, Empty<V>());
	}
	template <typename K, typename V>
	TArray<K> Keys(const TMap<K, V>& Entries) { TArray<K> Out; for (const auto& Pair : Entries) { Out.Add(Pair.Key); } return Out; }
	template <typename K, typename V>
	TArray<V> Values(const TMap<K, V>& Entries) { TArray<V> Out; for (const auto& Pair : Entries) { Out.Add(Pair.Value); } return Out; }

	// ---------------------------------------------------------------- numbers

	template <typename T>
	T Div(const T& A, double B, const TCHAR* Node)
	{
		if (B != 0.0) { return A / B; }
		Problem(Node, TEXT("Divided by zero. The result is 0."));
		return Empty<T>();
	}
	inline double Div(int32 A, double B, const TCHAR* Node) { return Div(static_cast<double>(A), B, Node); }
	/** The rest takes the sign of the divisor, so -1 % 4 is 3 and counting backwards wraps around. */
	inline int32 Mod(int32 A, int32 B, const TCHAR* Node)
	{
		if (B == 0) { Problem(Node, TEXT("Divided by zero. The result is 0.")); return 0; }
		if (B == -1) { return 0; }
		const int32 Rest = A % B;
		return Rest != 0 && (Rest < 0) != (B < 0) ? Rest + B : Rest;
	}
	inline double Mod(double A, double B, const TCHAR* Node)
	{
		if (B == 0.0) { Problem(Node, TEXT("Divided by zero. The result is 0.")); return 0.0; }
		const double Rest = std::fmod(A, B);
		return Rest != 0.0 && (Rest < 0.0) != (B < 0.0) ? Rest + B : Rest;
	}
	template <typename T>
	T Clamp(T Value, T Low, T High) { return FMath::Min<T>(FMath::Max<T>(Value, Low), High); }
	inline int32 Sign(double Value) { return Value > 0.0 ? 1 : Value < 0.0 ? -1 : 0; }
	/** Halves go away from zero. */
	inline int32 Round(double Value) { return Value < 0.0 ? -FMath::FloorToInt32(-Value + 0.5) : FMath::FloorToInt32(Value + 0.5); }
	inline double Rand(double Low, double High) { return Low + (High - Low) * static_cast<double>(FMath::FRand()); }
	inline int32 RandInt(int32 Low, int32 High) { return High <= Low ? Low : FMath::RandRange(Low, High); }
	inline bool Chance(double P) { return P >= 1.0 || (P > 0.0 && static_cast<double>(FMath::FRand()) < P); }

	/** How often `for i in From to To step Step` runs. */
	inline int32 Rounds(double From, double To, double Step, const TCHAR* Node)
	{
		if (Step == 0.0) { Problem(Node, TEXT("A step of 0 would never finish, so the loop was skipped.")); return 0; }
		return FMath::Max<int32>(0, FMath::FloorToInt32((To - From) / Step + 1e-9) + 1);
	}
	/** Stops a while loop that would freeze the editor. */
	inline bool TooLong(int32 Count, const TCHAR* Node)
	{
		if (Count < 1000000) { return false; }
		Problem(Node, TEXT("This loop ran 1000000 times, so it was stopped."));
		return true;
	}

	// ---------------------------------------------------------------- vectors

	inline double Dist(const FVector& A, const FVector& B) { return (B - A).Size(); }
	inline double Dist(const FVector2D& A, const FVector2D& B) { return (B - A).Size(); }
	inline double Dot(const FVector& A, const FVector& B) { return FVector::DotProduct(A, B); }
	inline double Dot(const FVector2D& A, const FVector2D& B) { return FVector2D::DotProduct(A, B); }
	template <typename V>
	V Direction(const V& Value) { const double Span = Value.Size(); return Span > 1e-8 ? Value * (1.0 / Span) : Empty<V>(); }
	template <typename V>
	double AngleBetween(const V& A, const V& B)
	{
		const double Lengths = A.Size() * B.Size();
		return Lengths > 0.0 ? FMath::RadiansToDegrees(FMath::Acos(Clamp<double>(Dot(A, B) / Lengths, -1.0, 1.0))) : 0.0;
	}
	template <typename T>
	T Lerp(const T& A, const T& B, double Amount) { return A + (B - A) * Amount; }
	inline double MoveTo(double From, double Goal, double Distance)
	{
		const double Step = FMath::Max<double>(0.0, Distance);
		return FMath::Abs(Goal - From) <= Step ? Goal : From + (Goal > From ? Step : -Step);
	}
	template <typename V>
	V MoveTo(const V& From, const V& Goal, double Distance)
	{
		const V Way = Goal - From;
		const double Span = Way.Size(), Step = FMath::Max<double>(0.0, Distance);
		return Span <= Step || Span == 0.0 ? Goal : From + Way * (Step / Span);
	}
	template <typename T>
	T SmoothTo(const T& From, const T& Goal, double Speed, double Seconds) { return From + (Goal - From) * (1.0 - FMath::Exp(-Speed * Seconds)); }

	// Unreal: X forward, Y right, Z up.
	inline FVector Flat(const FVector& Value) { return FVector(Value.X, Value.Y, 0.0); }
	inline FVector FromGround(const FVector2D& Value) { return FVector(Value.Y, Value.X, 0.0); }
	inline FVector2D ToGround(const FVector& Value) { return FVector2D(Value.Y, Value.X); }

	// ---------------------------------------------------------------- the world

	inline void Log(const UActorComponent* Self, const FString& Text)
	{
		(void)Self;
		UE_LOG(LogRecipe, Display, TEXT("%s"), *Text);
	}
	inline double Time(const UActorComponent* Self) { const UWorld* World = Self->GetWorld(); return World ? World->GetTimeSeconds() : 0.0; }
	inline double FrameTime(const UActorComponent* Self) { const UWorld* World = Self->GetWorld(); return World ? World->GetDeltaSeconds() : 0.0; }
	inline TArray<TObjectPtr<AActor>> FindActors(const UActorComponent* Self, const FString& Tag)
	{
		TArray<TObjectPtr<AActor>> Out;
		const FName Wanted(*Tag);
		if (UWorld* World = Self->GetWorld())
		{
			for (TActorIterator<AActor> It(World); It; ++It) { if (IsValid(*It) && It->ActorHasTag(Wanted)) { Out.Add(*It); } }
		}
		return Out;
	}
	inline AActor* FindActor(const UActorComponent* Self, const FString& Tag)
	{
		const FName Wanted(*Tag);
		if (UWorld* World = Self->GetWorld())
		{
			for (TActorIterator<AActor> It(World); It; ++It) { if (IsValid(*It) && It->ActorHasTag(Wanted)) { return *It; } }
		}
		return nullptr;
	}

	// ---------------------------------------------------------------- input
	// An action is a name from Project Settings > Input > Action Mappings. The usual names work without any set-up.

	inline TArray<FKey> KeysFor(const APlayerController* Controller, const FString& Action)
	{
		TArray<FKey> Buttons;
		if (Controller->PlayerInput)
		{
			for (const FInputActionKeyMapping& Mapping : Controller->PlayerInput->GetKeysForAction(FName(*Action))) { Buttons.Add(Mapping.Key); }
		}
		if (Buttons.Num() > 0) { return Buttons; }
		if (Action.Equals(TEXT("left"))) { Buttons = { EKeys::A, EKeys::Left, EKeys::Gamepad_LeftStick_Left, EKeys::Gamepad_DPad_Left }; }
		else if (Action.Equals(TEXT("right"))) { Buttons = { EKeys::D, EKeys::Right, EKeys::Gamepad_LeftStick_Right, EKeys::Gamepad_DPad_Right }; }
		else if (Action.Equals(TEXT("forward"))) { Buttons = { EKeys::W, EKeys::Up, EKeys::Gamepad_LeftStick_Up, EKeys::Gamepad_DPad_Up }; }
		else if (Action.Equals(TEXT("back"))) { Buttons = { EKeys::S, EKeys::Down, EKeys::Gamepad_LeftStick_Down, EKeys::Gamepad_DPad_Down }; }
		else if (Action.Equals(TEXT("jump"))) { Buttons = { EKeys::SpaceBar, EKeys::Gamepad_FaceButton_Bottom }; }
		else if (Action.Equals(TEXT("fire"))) { Buttons = { EKeys::LeftMouseButton, EKeys::Gamepad_RightTrigger }; }
		return Buttons;
	}
	inline APlayerController* Player(const UActorComponent* Self) { const UWorld* World = Self->GetWorld(); return World ? World->GetFirstPlayerController() : nullptr; }
	inline bool InputHeld(const UActorComponent* Self, const FString& Action)
	{
		const APlayerController* From = Player(Self);
		if (!From) { return false; }
		for (const FKey& Key : KeysFor(From, Action)) { if (From->IsInputKeyDown(Key)) { return true; } }
		return false;
	}
	inline bool InputPressed(const UActorComponent* Self, const FString& Action)
	{
		const APlayerController* From = Player(Self);
		if (!From) { return false; }
		for (const FKey& Key : KeysFor(From, Action)) { if (From->WasInputKeyJustPressed(Key)) { return true; } }
		return false;
	}
	inline bool InputReleased(const UActorComponent* Self, const FString& Action)
	{
		const APlayerController* From = Player(Self);
		if (!From) { return false; }
		for (const FKey& Key : KeysFor(From, Action)) { if (From->WasInputKeyJustReleased(Key)) { return true; } }
		return false;
	}
	inline double InputAxis(const UActorComponent* Self, const FString& Minus, const FString& Plus)
	{
		return (InputHeld(Self, Plus) ? 1.0 : 0.0) - (InputHeld(Self, Minus) ? 1.0 : 0.0);
	}
	inline FVector2D InputDirection(const UActorComponent* Self, const FString& Left, const FString& Right, const FString& Back, const FString& Front)
	{
		const FVector2D Wish(InputAxis(Self, Left, Right), InputAxis(Self, Back, Front));
		return Wish.Size() > 1.0 ? Direction(Wish) : Wish;
	}

	// ---------------------------------------------------------------- moving

	/** Stops at walls. What is left of the way is used to slide along them, so walking into a corner of a floor does not stick. */
	inline void Move(AActor* Actor, const FVector& By)
	{
		if (!IsValid(Actor)) { return; }
		FHitResult Hit;
		Actor->AddActorWorldOffset(By, true, &Hit);
		if (!Hit.bBlockingHit) { return; }
		const FVector Rest = By * (1.0 - static_cast<double>(Hit.Time)), Wall = Hit.Normal;
		Actor->AddActorWorldOffset(Rest - Wall * FVector::DotProduct(Rest, Wall), true);
	}
	inline void LookAt(AActor* Actor, const FVector& Target)
	{
		if (!IsValid(Actor)) { return; }
		const FVector Way = Flat(Target - Actor->GetActorLocation());
		if (Way.Size() > 1e-8) { Actor->SetActorRotation(Way.Rotation()); }
	}
	inline double DistanceTo(const AActor* Actor, const FVector& Target) { return IsValid(Actor) ? Flat(Target - Actor->GetActorLocation()).Size() / UnitsPerMeter : 0.0; }
	inline bool IsFacing(const AActor* Actor, const FVector& Target)
	{
		return IsValid(Actor) && AngleBetween(Flat(Actor->GetActorForwardVector()), Flat(Target - Actor->GetActorLocation())) <= 45.0 + 1e-9;
	}
	inline void GoToward(AActor* Actor, const FVector& Target, double Speed, double Seconds)
	{
		if (!IsValid(Actor)) { return; }
		const FVector Here = Actor->GetActorLocation();
		Move(Actor, MoveTo(Here, Here + Flat(Target - Here), Speed * UnitsPerMeter * Seconds) - Here);
	}
	inline void GoAwayFrom(AActor* Actor, const FVector& Target, double Speed, double Seconds)
	{
		if (IsValid(Actor)) { Move(Actor, Direction(Flat(Actor->GetActorLocation() - Target)) * (Speed * UnitsPerMeter * Seconds)); }
	}
	inline void WalkWithKeys(const UActorComponent* Self, const FString& Left, const FString& Right, const FString& Back, const FString& Front, double Speed)
	{
		Move(Self->GetOwner(), FromGround(InputDirection(Self, Left, Right, Back, Front)) * (Speed * UnitsPerMeter * FrameTime(Self)));
	}

	/** The points from here to there on the navigation mesh. Without a mesh or a way: empty. */
	inline TArray<FVector> NavPath(const UActorComponent* Self, const FVector& From, const FVector& Goal)
	{
		TArray<FVector> Points;
		if (UNavigationPath* Path = UNavigationSystemV1::FindPathToLocationSynchronously(Self->GetWorld(), From, Goal))
		{
			if (Path->IsValid() && !Path->IsPartial()) { for (int32 Index = 1; Index < Path->PathPoints.Num(); ++Index) { Points.Add(Path->PathPoints[Index]); } }
		}
		return Points;
	}
	/** Walks around obstacles. The way is searched again when the goal moved, at most four times a second. */
	inline bool GoTo(AActor* Actor, FRecipeWalk& Walk, const FVector& Goal, double Speed, double Seconds)
	{
		if (!IsValid(Actor)) { return false; }
		UWorld* World = Actor->GetWorld();
		const double Now = World ? World->GetTimeSeconds() : 0.0;
		if (Walk.NextSearch < 0.0 || (Now >= Walk.NextSearch && Dist(Walk.Goal, Goal) > 1.0))
		{
			Walk.Goal = Goal;
			Walk.NextSearch = Now + 0.25;
			Walk.Points.Empty();
			if (UNavigationPath* Path = World ? UNavigationSystemV1::FindPathToLocationSynchronously(World, Actor->GetActorLocation(), Goal, Actor) : nullptr)
			{
				if (Path->IsValid()) { for (int32 Index = 1; Index < Path->PathPoints.Num(); ++Index) { Walk.Points.Add(Path->PathPoints[Index]); } }
			}
			// No navigation mesh in this level: walk straight there.
			if (Walk.Points.Num() == 0) { Walk.Points.Add(Goal); }
		}
		double Left = Speed * UnitsPerMeter * Seconds;
		while (Left > 0.0 && Walk.Points.Num() > 0)
		{
			// Path points lie on the floor and an actor's position is its middle, so only the way along the ground counts.
			const FVector Here = Actor->GetActorLocation();
			const FVector Way = Flat(Walk.Points[0] - Here);
			const double Span = Way.Size();
			Move(Actor, Span <= Left ? Way : Way * (Left / Span));
			if (Span <= Left) { Walk.Points.RemoveAt(0); }
			Left -= Span;
		}
		const bool bThere = Flat(Goal - Actor->GetActorLocation()).Size() < 0.01 * UnitsPerMeter;
		if (bThere) { Walk.NextSearch = -1.0; }
		return bThere;
	}

	/**
	 * The shortest way over a grid whose cells start at (1, 1), moving in 4 directions. Neighbours are tried in the order right,
	 * left, forward, back, so every engine finds the same one among equally short ways.
	 */
	inline TArray<FVector2D> GridPath(const FVector2D& From, const FVector2D& Goal, const FVector2D& Size, const TArray<FVector2D>& Walls)
	{
		const int32 Width = Round(Size.X), Height = Round(Size.Y);
		const auto Cell = [Width, Height](const FVector2D& Where) -> int32
		{
			const int32 X = Round(Where.X), Y = Round(Where.Y);
			return X < 1 || Y < 1 || X > Width || Y > Height ? INDEX_NONE : (Y - 1) * Width + X - 1;
		};
		const int32 Start = Cell(From), End = Cell(Goal);
		TArray<FVector2D> Way;
		if (Start == INDEX_NONE || End == INDEX_NONE || Start == End) { return Way; }
		constexpr int32 Unseen = -2, Blocked = -3;
		TArray<int32> Came;
		Came.Init(Unseen, Width * Height);
		for (const FVector2D& Wall : Walls) { const int32 Where = Cell(Wall); if (Where != INDEX_NONE) { Came[Where] = Blocked; } }
		if (Came[End] == Blocked) { return Way; }
		Came[Start] = INDEX_NONE;
		TArray<int32> Queue;
		Queue.Add(Start);
		for (int32 Index = 0; Index < Queue.Num() && Came[End] == Unseen; ++Index)
		{
			const int32 Where = Queue[Index], X = Where % Width, Y = Where / Width;
			const int32 Next[4][2] = { { X + 1, Y }, { X - 1, Y }, { X, Y + 1 }, { X, Y - 1 } };
			for (const auto& Step : Next)
			{
				if (Step[0] < 0 || Step[1] < 0 || Step[0] >= Width || Step[1] >= Height) { continue; }
				const int32 To = Step[1] * Width + Step[0];
				if (Came[To] == Unseen) { Came[To] = Where; Queue.Add(To); }
			}
		}
		if (Came[End] == Unseen) { return Way; }
		for (int32 Where = End; Where != Start; Where = Came[Where]) { Way.Add(FVector2D(Where % Width + 1, Where / Width + 1)); }
		Reverse(Way);
		return Way;
	}
}
