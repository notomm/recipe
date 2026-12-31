// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Recipe names to Unreal names: jump_speed becomes JumpSpeed, a bool on_floor becomes bOnFloor. Unreal treats a local variable
// with the name of a member as an error, so every name of a class is handed out here, once.

/** Members a component inherits, and words that mean something to C++, Unreal's macros or its header tool. */
const TAKEN = [
  // C++ and macros
  'TRUE', 'FALSE', 'TEXT', 'NULL', 'PI', 'TWO_PI', 'HALF_PI', 'Super', 'ThisClass', 'check', 'ensure', 'verify', 'checkf', 'IN', 'OUT', 'DELETE', 'ERROR', 'UPDATE', 'DEFAULT', 'IDENTITY',
  // types used by the generated code
  'Recipe', 'FString', 'FVector', 'FVector2D', 'AActor', 'UObject', 'TArray', 'TMap', 'TOptional', 'FMath',
  // UObject and UActorComponent
  'AddTickPrerequisiteActor', 'AddTickPrerequisiteComponent', 'Activate', 'Archetype', 'AssetUserData', 'BeginDestroy', 'BeginPlay', 'Class', 'CanCreateInCurrentContext', 'ComponentHasTag', 'ComponentTags',
  'ConditionalBeginDestroy', 'CreationMethod', 'Deactivate', 'DestroyComponent', 'EndPlay', 'ExecuteUbergraph', 'GetArchetype', 'GetClass', 'GetComponentTickInterval', 'GetFName', 'GetFullName', 'GetLifetimeReplicatedProps',
  'GetName', 'GetOuter', 'GetOwner', 'GetOwnerRole', 'GetPathName', 'GetWorld', 'HasBegunPlay', 'HasBeenInitialized', 'InitializeComponent', 'IsA', 'IsActive', 'IsBeingDestroyed', 'IsComponentTickEnabled', 'IsRegistered',
  'IsValidLowLevel', 'MarkPackageDirty', 'Modify', 'Name', 'OnActivated', 'OnComponentActivated', 'OnComponentDeactivated', 'OnRegister', 'OnUnregister', 'Outer', 'Owner', 'OwnerPrivate', 'PostEditChangeProperty', 'PostInitProperties', 'PostLoad',
  'PrimaryComponentTick', 'ReceiveBeginPlay', 'ReceiveEndPlay', 'ReceiveTick', 'RegisterComponent', 'Rename', 'Serialize', 'SetActive', 'SetAutoActivate', 'SetComponentTickEnabled', 'SetComponentTickInterval', 'SetIsReplicated', 'SetTickGroup',
  'TickComponent', 'ToggleActive', 'UCSSerializationIndex', 'UninitializeComponent', 'UnregisterComponent', 'World', 'WorldPrivate', 'DeltaTime', 'TickType', 'ThisTickFunction', 'EndPlayReason',
  // names of the generated code itself
  'RecipeWalk', 'RecipeStart', 'RecipeTick', 'RecipeEnd', 'RecipeOverlap', 'RecipeOverlapEnd',
];

export const pascal = (name: string): string => {
  const words = name.split('_').filter(Boolean).map((w) => w[0]!.toUpperCase() + (w.length > 1 && w === w.toUpperCase() ? w.slice(1).toLowerCase() : w.slice(1)));
  const out = words.join('');
  return !out ? 'Value' : /^[0-9]/.test(out) ? `N${out}` : out;
};

/** Hands out names that differ even when only capitals are compared, because Unreal's own names (FName) do not see capitals. */
export class Names {
  private readonly used: Set<string>;
  constructor(parent?: Names) { this.used = parent ? new Set(parent.used) : new Set(TAKEN.map((n) => n.toLowerCase())); }
  take(wanted: string): string {
    let name = wanted;
    for (let i = 2; this.used.has(name.toLowerCase()); i++) name = `${wanted}${i}`;
    this.used.add(name.toLowerCase());
    return name;
  }
}
