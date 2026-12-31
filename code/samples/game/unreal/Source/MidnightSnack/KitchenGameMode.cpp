// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

#include "KitchenGameMode.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Components/BoxComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SphereComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/TextRenderComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/DirectionalLight.h"
#include "Engine/PointLight.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Level.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Recipe/CatRecipe.h"
#include "Recipe/CheeseRecipe.h"
#include "Recipe/GameRecipe.h"
#include "Recipe/HoleRecipe.h"
#include "Recipe/MouseRecipe.h"
#include "UObject/ConstructorHelpers.h"

AKitchenGameMode::AKitchenGameMode()
{
	static ConstructorHelpers::FObjectFinder<UStaticMesh> CubeMesh(TEXT("/Engine/BasicShapes/Cube.Cube"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> BallMesh(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> ConeMesh(TEXT("/Engine/BasicShapes/Cone.Cone"));
	static ConstructorHelpers::FObjectFinder<UMaterialInterface> BasicPaint(TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	Cube = CubeMesh.Object;
	Ball = BallMesh.Object;
	Cone = ConeMesh.Object;
	Paint = BasicPaint.Object;
	// The mouse is an actor like any other. The player only needs the keys.
	DefaultPawnClass = nullptr;
}

AActor* AKitchenGameMode::Put(const FString& Name, FVector2D Cell, double Height, FName Tag)
{
	AActor* Actor = GetWorld()->SpawnActor<AActor>();
	USceneComponent* Root = NewObject<USceneComponent>(Actor, TEXT("Root"));
	Actor->SetRootComponent(Root);
	Root->RegisterComponent();
	// Cells go right and forward; in Unreal that is Y and X.
	Actor->SetActorLocation(FVector(Cell.Y, Cell.X, Height) * 100.0);
	if (!Tag.IsNone()) { Actor->Tags.Add(Tag); }
#if WITH_EDITOR
	Actor->SetActorLabel(Name);
#endif
	return Actor;
}

UPrimitiveComponent* AKitchenGameMode::Body(AActor* Actor, UPrimitiveComponent* Component, FName Profile)
{
	const FVector Where = Actor->GetActorLocation();
	USceneComponent* Old = Actor->GetRootComponent();
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetCollisionProfileName(Profile);
	Component->SetGenerateOverlapEvents(true);
	Actor->SetRootComponent(Component);
	Component->SetWorldLocation(Where);
	Component->RegisterComponent();
	if (Old) { Old->DestroyComponent(); }
	return Component;
}

UStaticMeshComponent* AKitchenGameMode::Shape(AActor* Actor, UStaticMesh* Mesh, const FVector& Place, const FVector& Size, const FLinearColor& Colour)
{
	UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(Actor);
	Part->SetMobility(EComponentMobility::Movable);
	Part->SetupAttachment(Actor->GetRootComponent());
	Part->SetStaticMesh(Mesh);
	Part->SetRelativeLocation(Place * 100.0);
	// The basic shapes are one metre wide.
	Part->SetRelativeScale3D(Size);
	Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	UMaterialInstanceDynamic* Look = UMaterialInstanceDynamic::Create(Paint, Part);
	Look->SetVectorParameterValue(TEXT("Color"), Colour);
	Part->SetMaterial(0, Look);
	Part->RegisterComponent();
	return Part;
}

UTextRenderComponent* AKitchenGameMode::Text(AActor* Actor, double Size, const FColor& Colour)
{
	UTextRenderComponent* Sign = NewObject<UTextRenderComponent>(Actor);
	Sign->SetMobility(EComponentMobility::Movable);
	Sign->SetupAttachment(Actor->GetRootComponent());
	Sign->SetHorizontalAlignment(EHTA_Center);
	Sign->SetVerticalAlignment(EVRTA_TextCenter);
	Sign->SetWorldSize(static_cast<float>(Size));
	Sign->SetTextRenderColor(Colour);
	Sign->SetText(FText::GetEmpty());
	Sign->RegisterComponent();
	return Sign;
}

template <typename T>
T* AKitchenGameMode::Script(AActor* Actor)
{
	T* Component = NewObject<T>(Actor);
	Component->RegisterComponent();
	return Component;
}

void AKitchenGameMode::StartPlay()
{
	// Everything has to be there before the first script starts, and scripts start in Super::StartPlay.
	BuildRoom();
	BuildCamera();
	Script<UGameRecipe>(Put(TEXT("Rules"), FVector2D::ZeroVector, 0.0));
	Super::StartPlay();
}

void AKitchenGameMode::BuildRoom()
{
	const int32 Deep = UE_ARRAY_COUNT(GKitchen), Wide = FCString::Strlen(GKitchen[0]);
	const FLinearColor Woods[] = { FLinearColor(0.16f, 0.06f, 0.025f), FLinearColor(0.24f, 0.09f, 0.03f), FLinearColor(0.05f, 0.1f, 0.2f), FLinearColor(0.2f, 0.04f, 0.04f) };
	const FLinearColor Fur(0.5f, 0.5f, 0.6f), Pink(0.85f, 0.3f, 0.33f), Dark(0.004f, 0.004f, 0.008f), CatFur(0.75f, 0.2f, 0.02f), CatEye(0.4f, 1.0f, 0.1f);

	AActor* Floor = Put(TEXT("Tiles"), FVector2D::ZeroVector, 0.0);
	int32 Count = 0;
	for (int32 Row = 0; Row < Deep; ++Row)
	{
		for (int32 Column = 0; Column < Wide; ++Column)
		{
			// Cells start at (1, 1), at the near left corner.
			const FVector2D Cell(Column + 1, Deep - Row);
			const bool bOdd = (Row + Column) % 2 != 0;
			Shape(Floor, Cube, FVector(Cell.Y, Cell.X, -0.05), FVector(0.98, 0.98, 0.1), bOdd ? FLinearColor(0.1f, 0.1f, 0.13f) : FLinearColor(0.02f, 0.027f, 0.05f));

			const FString Number = FString::FromInt(++Count);
			switch (GKitchen[Row][Column])
			{
			case TEXT('#'):
			{
				const bool bNear = Row == Deep - 1, bRim = Row == 0 || bNear || Column == 0 || Column == Wide - 1;
				const double High = bRim ? (bNear ? 0.3 : 1.1) : 0.7 + (Row * 7 + Column * 3) % 4 * 0.12;
				AActor* Block = Put(TEXT("Block") + Number, Cell, 0.0, TEXT("wall"));
				UBoxComponent* Solid = NewObject<UBoxComponent>(Block);
				Solid->SetBoxExtent(FVector(50.0, 50.0, 140.0));
				Body(Block, Solid, UCollisionProfile::BlockAll_ProfileName);
				const double Side = bRim ? 1.0 : 0.94;
				Shape(Block, Cube, FVector(0.0, 0.0, High / 2.0), FVector(Side, Side, High), bRim ? FLinearColor(0.02f, 0.024f, 0.05f) : Woods[(Row * 5 + Column) % 4]);
				if (!bRim) { Shape(Block, Cube, FVector(0.0, 0.0, High + 0.025), FVector(1.0, 1.0, 0.05), FLinearColor(0.13f, 0.11f, 0.09f)); }
				break;
			}
			case TEXT('M'):
			{
				AActor* Mouse = Put(TEXT("Mouse"), Cell, 0.0, TEXT("player"));
				USphereComponent* Solid = NewObject<USphereComponent>(Mouse);
				Solid->SetSphereRadius(30.0f);
				Body(Mouse, Solid, UCollisionProfile::BlockAllDynamic_ProfileName);
				Shape(Mouse, Ball, FVector(-0.06, 0.0, 0.22), FVector(0.56, 0.36, 0.34), Fur);
				Shape(Mouse, Ball, FVector(0.24, 0.0, 0.28), FVector(0.32, 0.27, 0.26), Fur);
				Shape(Mouse, Ball, FVector(0.41, 0.0, 0.27), FVector(0.07), Pink);
				for (const double Side : { -1.0, 1.0 })
				{
					Shape(Mouse, Ball, FVector(0.18, Side * 0.138, 0.45), FVector(0.06, 0.2, 0.2), Pink);
					Shape(Mouse, Ball, FVector(0.36, Side * 0.09, 0.33), FVector(0.06), Dark);
				}
				Shape(Mouse, Cube, FVector(-0.5, 0.0, 0.14), FVector(0.42, 0.04, 0.04), Pink);
				Script<UMouseRecipe>(Mouse);
				break;
			}
			case TEXT('C'):
			{
				AActor* Cat = Put(TEXT("Cat") + Number, Cell, 0.0);
				Shape(Cat, Ball, FVector(-0.1, 0.0, 0.34), FVector(0.86, 0.5, 0.52), CatFur);
				Shape(Cat, Ball, FVector(0.32, 0.0, 0.58), FVector(0.44, 0.48, 0.44), CatFur);
				for (const double Side : { -1.0, 1.0 })
				{
					Shape(Cat, Cone, FVector(0.3, Side * 0.15, 0.83), FVector(0.12, 0.17, 0.24), CatFur);
					Shape(Cat, Ball, FVector(0.51, Side * 0.1, 0.63), FVector(0.06, 0.09, 0.1), CatEye);
				}
				Shape(Cat, Cube, FVector(-0.56, 0.0, 0.62), FVector(0.09, 0.09, 0.62), CatFur);
				UTextRenderComponent* Sign = Text(Cat, 90.0, FColor(255, 70, 50));
				Sign->SetRelativeLocation(FVector(0.0, 0.0, 145.0));
				// Always towards the camera, however the cat turns.
				Sign->SetUsingAbsoluteRotation(true);
				Sign->SetRelativeRotation(FRotator(57.0, 180.0, 0.0));
				Script<UCatRecipe>(Cat);
				break;
			}
			case TEXT('c'):
			case TEXT('g'):
			{
				const bool bGolden = GKitchen[Row][Column] == TEXT('g');
				AActor* Cheese = Put(TEXT("Cheese") + Number, Cell, 0.4, TEXT("cheese"));
				USphereComponent* Touch = NewObject<USphereComponent>(Cheese);
				Touch->SetSphereRadius(35.0f);
				Body(Cheese, Touch, TEXT("OverlapAllDynamic"));
				const double Size = bGolden ? 1.3 : 1.0;
				Shape(Cheese, Cone, FVector::ZeroVector, FVector(0.42, 0.42, 0.4) * Size, bGolden ? FLinearColor(1.0f, 0.75f, 0.15f) : FLinearColor(0.95f, 0.45f, 0.03f));
				UCheeseRecipe* Piece = Script<UCheeseRecipe>(Cheese);
				if (bGolden) { Piece->Points = 5; Piece->TurnSpeed = 200.0; }
				break;
			}
			case TEXT('H'):
			{
				AActor* Hole = Put(TEXT("Hole"), Cell, 0.0);
				USphereComponent* Touch = NewObject<USphereComponent>(Hole);
				Touch->SetSphereRadius(35.0f);
				Body(Hole, Touch, TEXT("OverlapAllDynamic"));
				Shape(Hole, Ball, FVector::ZeroVector, FVector(0.95, 0.95, 0.08), Dark);
				UTextRenderComponent* Sign = Text(Hole, 50.0, FColor(140, 255, 150));
				Sign->SetRelativeLocation(FVector(0.0, 0.0, 110.0));
				Sign->SetRelativeRotation(FRotator(57.0, 180.0, 0.0));
				Script<UHoleRecipe>(Hole);

				AActor* Door = Put(TEXT("Door"), Cell, 0.0, TEXT("door"));
				Door->Tags.Add(TEXT("wall"));
				UBoxComponent* Solid = NewObject<UBoxComponent>(Door);
				Solid->SetBoxExtent(FVector(50.0, 50.0, 140.0));
				Body(Door, Solid, UCollisionProfile::BlockAll_ProfileName);
				Shape(Door, Cube, FVector(0.0, 0.0, 0.3), FVector(0.4, 1.0, 0.6), Woods[3]);
				break;
			}
			default:
				break;
			}
		}
	}

	ADirectionalLight* Moon = GetWorld()->SpawnActor<ADirectionalLight>(FVector::ZeroVector, FRotator(-55.0, 35.0, 0.0));
	Moon->SetMobility(EComponentMobility::Movable);
	Moon->GetLightComponent()->SetIntensity(3.0f);
	Moon->GetLightComponent()->SetLightColor(FLinearColor(0.6f, 0.72f, 1.0f));
	ADirectionalLight* Fill = GetWorld()->SpawnActor<ADirectionalLight>(FVector::ZeroVector, FRotator(-70.0, -140.0, 0.0));
	Fill->SetMobility(EComponentMobility::Movable);
	Fill->GetLightComponent()->SetIntensity(1.2f);
	Fill->GetLightComponent()->SetLightColor(FLinearColor(0.4f, 0.5f, 1.0f));
	Fill->GetLightComponent()->SetCastShadows(false);
	const double Middle = (Wide + 1) / 2.0;
	for (const double Side : { -5.0, 0.0, 5.0 })
	{
		APointLight* Lamp = GetWorld()->SpawnActor<APointLight>(FVector((Deep + 1) / 2.0, Middle + Side, 4.2) * 100.0, FRotator::ZeroRotator);
		Lamp->SetMobility(EComponentMobility::Movable);
		Lamp->PointLightComponent->SetIntensityUnits(ELightUnits::Candelas);
		Lamp->PointLightComponent->SetIntensity(12.0f);
		Lamp->PointLightComponent->SetAttenuationRadius(800.0f);
		Lamp->PointLightComponent->SetLightColor(FLinearColor(1.0f, 0.6f, 0.3f));
		Lamp->PointLightComponent->SetCastShadows(false);
	}
}

void AKitchenGameMode::BuildCamera()
{
	const double Deep = UE_ARRAY_COUNT(GKitchen), Wide = FCString::Strlen(GKitchen[0]);
	ACameraActor* Camera = GetWorld()->SpawnActor<ACameraActor>(FVector((Deep + 1.0) / 2.0 - 8.1, (Wide + 1.0) / 2.0, 12.6) * 100.0, FRotator(-57.0, 0.0, 0.0));
	UCameraComponent* Lens = Camera->GetCameraComponent();
	// Unreal measures the angle from side to side: this is 46 degrees from top to bottom at 16:9.
	Lens->SetFieldOfView(74.0f);
	Lens->SetConstraintAspectRatio(true);
	Lens->SetAspectRatio(16.0f / 9.0f);

	// The texts hang in front of the camera, so they are always in the same place on the screen.
	const auto Hang = [this, Camera](const TCHAR* Name, FName Tag, double Up, double Away, bool bMessage)
	{
		AActor* Actor = Put(Name, FVector2D::ZeroVector, 0.0, Tag);
		if (bMessage) { Actor->Tags.Add(TEXT("message")); }
		Actor->GetRootComponent()->SetMobility(EComponentMobility::Movable);
		Actor->AttachToActor(Camera, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
		Actor->SetActorRelativeLocation(FVector(Away, 0.0, Up));
		Actor->SetActorRelativeRotation(FRotator(0.0, 180.0, 0.0));
		return Actor;
	};
	Text(Hang(TEXT("Status"), TEXT("status"), 186.0, 500.0, false), 22.0, FColor(255, 242, 210));
	Text(Hang(TEXT("Title"), TEXT("title"), 85.0, 500.0, true), 60.0, FColor(255, 204, 76));
	Text(Hang(TEXT("Words"), TEXT("words"), -12.0, 500.0, true), 22.0, FColor::White);
	Shape(Hang(TEXT("Panel"), TEXT("panel"), 18.0, 520.0, true), Cube, FVector::ZeroVector, FVector(0.01, 5.6, 2.4), FLinearColor(0.002f, 0.003f, 0.008f))->SetCastShadow(false);
	APointLight* Reading = GetWorld()->SpawnActor<APointLight>(Camera->GetActorLocation(), FRotator::ZeroRotator);
	Reading->SetMobility(EComponentMobility::Movable);
	Reading->PointLightComponent->SetIntensityUnits(ELightUnits::Candelas);
	Reading->PointLightComponent->SetIntensity(60.0f);
	Reading->PointLightComponent->SetAttenuationRadius(700.0f);
	Reading->PointLightComponent->SetCastShadows(false);

	if (APlayerController* Player = GetWorld()->GetFirstPlayerController())
	{
		Player->bAutoManageActiveCameraTarget = false;
		Player->SetViewTarget(Camera);
		Player->SetInputMode(FInputModeGameOnly());
	}
}
