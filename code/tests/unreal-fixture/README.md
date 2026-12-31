# Unreal fixture project

The smallest C++ project for Unreal Engine 5. [`tools/unreal-compile-check.ps1`](../../tools/unreal-compile-check.ps1) copies it to a temporary folder, lets Recipe write the C++ for the samples and the conformance scripts into it, and compiles it with every Unreal Engine 5 it finds:

```powershell
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1
```

`Source/RecipeFixture/RecipeFixture.Build.cs` shows the modules your own project needs.
