// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "KitchenGameMode.generated.h"

class UMaterialInterface;
class UPrimitiveComponent;
class UStaticMesh;
class UStaticMeshComponent;
class UTextRenderComponent;

/**
 * Stands in for the level: puts the furniture, the lights, the camera and the texts where they belong. An Unreal level is a file
 * that only Unreal can write, so this one is built from Level.h when the game starts. Everything the game does is in the scripts.
 */
UCLASS()
class MIDNIGHTSNACK_API AKitchenGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AKitchenGameMode();
	virtual void StartPlay() override;

private:
	/** An empty actor at a cell of the kitchen, in metres above the floor. */
	AActor* Put(const FString& Name, FVector2D Cell, double Height, FName Tag = NAME_None);
	/** One shape of an actor. Place and size are in metres: forward, right, up. */
	UStaticMeshComponent* Shape(AActor* Actor, UStaticMesh* Mesh, const FVector& Place, const FVector& Size, const FLinearColor& Colour);
	/** The invisible part that stops others or notices them. It becomes the root, which is what moves. */
	UPrimitiveComponent* Body(AActor* Actor, UPrimitiveComponent* Component, FName Profile);
	UTextRenderComponent* Text(AActor* Actor, double Size, const FColor& Colour);
	/** The script as a component. */
	template <typename T>
	T* Script(AActor* Actor);

	void BuildRoom();
	void BuildCamera();

	UPROPERTY() TObjectPtr<UStaticMesh> Cube;
	UPROPERTY() TObjectPtr<UStaticMesh> Ball;
	UPROPERTY() TObjectPtr<UStaticMesh> Cone;
	UPROPERTY() TObjectPtr<UMaterialInterface> Paint;
};
