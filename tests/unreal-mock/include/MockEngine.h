// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Stand-ins for the world, actors, input and navigation. See CoreMinimal.h.
#pragma once

#include "CoreMinimal.h"

#include <map>
#include <set>

struct FKey { std::string Name; bool operator<(const FKey& O) const { return Name < O.Name; } };
struct EKeys
{
#define MOCK_KEY(N) static inline const FKey N{ #N };
	MOCK_KEY(A) MOCK_KEY(D) MOCK_KEY(W) MOCK_KEY(S) MOCK_KEY(Left) MOCK_KEY(Right) MOCK_KEY(Up) MOCK_KEY(Down) MOCK_KEY(SpaceBar) MOCK_KEY(LeftMouseButton)
	MOCK_KEY(Gamepad_LeftStick_Left) MOCK_KEY(Gamepad_LeftStick_Right) MOCK_KEY(Gamepad_LeftStick_Up) MOCK_KEY(Gamepad_LeftStick_Down) MOCK_KEY(Gamepad_DPad_Left) MOCK_KEY(Gamepad_DPad_Right)
	MOCK_KEY(Gamepad_DPad_Up) MOCK_KEY(Gamepad_DPad_Down) MOCK_KEY(Gamepad_FaceButton_Bottom) MOCK_KEY(Gamepad_RightTrigger)
};
struct FInputActionKeyMapping { FKey Key; };
class UPlayerInput { public: const TArray<FInputActionKeyMapping>& GetKeysForAction(FName) const { static const TArray<FInputActionKeyMapping> None; return None; } };
class APlayerController
{
public:
	TObjectPtr<UPlayerInput> PlayerInput = new UPlayerInput();
	std::set<FKey> Down, Pressed, Released;
	bool IsInputKeyDown(FKey K) const { return Down.count(K) > 0; }
	bool WasInputKeyJustPressed(FKey K) const { return Pressed.count(K) > 0; }
	bool WasInputKeyJustReleased(FKey K) const { return Released.count(K) > 0; }
};

class UWorld
{
public:
	std::vector<AActor*> Actors;
	APlayerController Controller;
	double Time = 0.0, Delta = 0.0;
	int32 Restarts = 0;
	static FString RemovePIEPrefix(const FString& Name) { return Name; }
	double GetTimeSeconds() const { return Time; }
	double GetDeltaSeconds() const { return Delta; }
	APlayerController* GetFirstPlayerController() const { return const_cast<APlayerController*>(&Controller); }
};

enum class ETeleportType { None, TeleportPhysics };
struct FHitResult { bool bBlockingHit = false; float Time = 1.0f; FVector Normal = FVector::ZeroVector; };
class UActorComponent;
struct FMockOverlap
{
	std::vector<std::function<void(AActor*, AActor*)>> Listeners;
	template <typename C> void AddDynamic(C* Object, void (C::*Method)(AActor*, AActor*)) { Listeners.push_back([Object, Method](AActor* A, AActor* B) { (Object->*Method)(A, B); }); }
};
struct FText { FString Text; static FText FromString(const FString& In) { return { In }; } };
class USceneComponent : public UObject {};
enum EHorizTextAligment { EHTA_Center };
class UTextRenderComponent : public USceneComponent
{
public:
	FText Text;
	AActor* Actor = nullptr;
	void SetupAttachment(USceneComponent*) {}
	void SetRelativeLocation(const FVector&) {}
	void SetHorizontalAlignment(EHorizTextAligment) {}
	void SetWorldSize(float) {}
	void RegisterComponent();
	void SetText(const FText& In) { Text = In; }
};
class AActor : public UObject
{
	FVector Location = FVector::ZeroVector;
	FVector Front = FVector::ForwardVector;
public:
	UWorld* World = nullptr;
	FString Label;
	std::vector<FName> Tags;
	bool bGone = false, bHidden = false;
	UTextRenderComponent* Sign = nullptr;
	template <typename T> T* FindComponentByClass() const { return Sign; }
	USceneComponent* GetRootComponent() const { return nullptr; }
	void SetActorHiddenInGame(bool bNew) { bHidden = bNew; }
	FMockOverlap OnActorBeginOverlap, OnActorEndOverlap;
	FVector GetActorLocation() const { return Location; }
	FVector GetActorForwardVector() const { return Front; }
	FString GetActorNameOrLabel() const { return Label; }
	bool ActorHasTag(FName Tag) const { return std::find(Tags.begin(), Tags.end(), Tag) != Tags.end(); }
	bool SetActorLocation(const FVector& To, bool = false, FHitResult* = nullptr, ETeleportType = ETeleportType::None) { Location = To; return true; }
	void AddActorWorldOffset(const FVector& By, bool = false, FHitResult* = nullptr, ETeleportType = ETeleportType::None) { Location += By; }
	bool SetActorRotation(FRotator R) { Front = FVector(std::cos(R.Yaw), std::sin(R.Yaw), 0.0); return true; }
	bool Destroy() { bGone = true; return true; }
	UWorld* GetWorld() const { return World; }
};
inline void UTextRenderComponent::RegisterComponent() { Actor->Sign = this; }
template <typename T> T* NewObject(AActor* Outer) { T* New = new T(); New->Actor = Outer; return New; }
inline bool IsValid(const AActor* Actor) { return Actor && !Actor->bGone; }

template <typename T>
class TActorIterator
{
	UWorld* World;
	std::size_t At = 0;
public:
	explicit TActorIterator(UWorld* In) : World(In) {}
	explicit operator bool() const { return At < World->Actors.size(); }
	TActorIterator& operator++() { ++At; return *this; }
	T* operator*() const { return World->Actors[At]; }
	T* operator->() const { return World->Actors[At]; }
};

enum ELevelTick { LEVELTICK_All };
namespace EEndPlayReason { enum Type { Destroyed }; }
struct FActorComponentTickFunction { bool bCanEverTick = false; };
class UActorComponent : public UObject
{
public:
	AActor* OwnerActor = nullptr;
	FActorComponentTickFunction PrimaryComponentTick;
	AActor* GetOwner() const { return OwnerActor; }
	UWorld* GetWorld() const { return OwnerActor ? OwnerActor->World : nullptr; }
	virtual void TickComponent(float, ELevelTick, FActorComponentTickFunction*) {}
	// Protected in Unreal; open here so the test can play engine.
	virtual void BeginPlay() {}
	virtual void EndPlay(const EEndPlayReason::Type) {}
};

class UGameplayStatics
{
public:
	static void OpenLevel(const UActorComponent* Context, FName) { ++Context->GetWorld()->Restarts; }
};

class UNavigationPath { public: TArray<FVector> PathPoints; bool IsValid() const { return true; } bool IsPartial() const { return false; } };
/** An open field: every way is a straight line. */
class UNavigationSystemV1
{
public:
	static UNavigationPath* FindPathToLocationSynchronously(UWorld*, const FVector& From, const FVector& Goal, AActor* = nullptr) { static UNavigationPath Path; Path.PathPoints = { From, Goal }; return &Path; }
};
