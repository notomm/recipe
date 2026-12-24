# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

<#
.SYNOPSIS
Compiles the C++ that Recipe writes, the editor plugin and the sample game with the real Unreal Engine 5.

.DESCRIPTION
Finds the installed Unreal Engine 5 versions, copies tests\unreal-fixture to a temporary folder, writes the C++ for the samples
and the conformance scripts into it, and compiles it with Unreal's own build tool. The editor does not open. Nothing in the
repository or in the engine is changed.

Needs: Node 22.18 or newer, Unreal Engine 5, and Visual Studio with "Desktop development with C++".

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools\unreal-compile-check.ps1 -Engine D:\UE_5.6
#>
param(
    # Engine folders to use instead of the installed ones: each has a folder called Engine in it.
    [string[]]$Engine = @(),
    # Only show which engines were found.
    [switch]$List,
    # Start from nothing instead of continuing after the last run.
    [switch]$Clean
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$homeFolder = [Environment]::GetFolderPath('UserProfile')
$work = Join-Path ([IO.Path]::GetTempPath()) 'RecipeFixture'

function Find-Engines {
    $found = @()
    $launcher = 'HKLM:\SOFTWARE\EpicGames\Unreal Engine'
    if (Test-Path $launcher) {
        foreach ($key in Get-ChildItem $launcher) {
            $folder = (Get-ItemProperty $key.PSPath).InstalledDirectory
            if ($folder) { $found += $folder }
        }
    }
    # Engines built from source.
    $builds = 'HKCU:\SOFTWARE\Epic Games\Unreal Engine\Builds'
    if (Test-Path $builds) {
        $item = Get-Item $builds
        foreach ($name in $item.GetValueNames()) { $found += [string]$item.GetValue($name) }
    }
    # The Epic Games Launcher keeps its own list.
    if ($env:ProgramData) {
        $dat = Join-Path $env:ProgramData 'Epic\UnrealEngineLauncher\LauncherInstalled.dat'
        if (Test-Path $dat) {
            foreach ($app in (Get-Content $dat -Raw | ConvertFrom-Json).InstallationList) {
                if ($app.AppName -like 'UE_5*') { $found += $app.InstallLocation }
            }
        }
    }
    return $found
}

function Get-EngineVersion([string]$folder) {
    $file = Join-Path $folder 'Engine/Build/Build.version'
    if (-not (Test-Path $file)) { return $null }
    $v = Get-Content $file -Raw | ConvertFrom-Json
    return [pscustomobject]@{ Folder = $folder; Major = [int]$v.MajorVersion; Name = "$($v.MajorVersion).$($v.MinorVersion).$($v.PatchVersion)"; Sort = [version]"$($v.MajorVersion).$($v.MinorVersion).$($v.PatchVersion)" }
}

# With -File, a list arrives as one text.
$Engine = @($Engine | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
if ($Engine.Count) { $folders = $Engine } else { $folders = Find-Engines }
$seen = @{}
$engines = @()
foreach ($folder in $folders) {
    $full = $folder.Replace('/', [IO.Path]::DirectorySeparatorChar).TrimEnd('\', '/')
    if ($seen.ContainsKey($full.ToLower())) { continue }
    $seen[$full.ToLower()] = $true
    $version = Get-EngineVersion $full
    if ($null -eq $version) { if ($Engine.Count) { Write-Host "Not an Unreal Engine folder: $folder" -ForegroundColor Yellow }; continue }
    if ($version.Major -ne 5) { continue }
    $engines += $version
}
$engines = @($engines | Sort-Object Sort)
if (-not $engines.Count) {
    Write-Host 'No Unreal Engine 5 found. If it is installed, say where: -Engine D:\UE_5.6' -ForegroundColor Red
    exit 2
}
Write-Host "Found Unreal Engine $(($engines | ForEach-Object { $_.Name }) -join ', ')"
if ($List) { exit 0 }

# ---- Recipe itself
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host 'Node is not installed (nodejs.org, version 22.18 or newer).' -ForegroundColor Red; exit 2 }
if (-not (Test-Path (Join-Path $repo 'node_modules'))) { Write-Host 'Run this first, in the Recipe folder: npm.cmd ci' -ForegroundColor Red; exit 2 }
Push-Location $repo
try {
    & node (Join-Path $repo 'node_modules/typescript/bin/tsc') -b
    if ($LASTEXITCODE -eq 0) { & node (Join-Path $repo 'tools/bundle.mjs') }
    if ($LASTEXITCODE -ne 0) { Write-Host 'Recipe itself does not build.' -ForegroundColor Red; exit 2 }

    # ---- The project: scripts and sources are always fresh, compiled files stay for the next run
    if ($Clean -and (Test-Path $work)) { Remove-Item $work -Recurse -Force }
    foreach ($old in 'Source', 'Scripts', 'Plugins/Recipe/Source') { $path = Join-Path $work $old; if (Test-Path $path) { Remove-Item $path -Recurse -Force } }
    New-Item -ItemType Directory -Force $work | Out-Null
    Copy-Item (Join-Path $repo 'tests/unreal-fixture/*') $work -Recurse -Force
    # The editor plugin is compiled along with the project.
    $plugin = New-Item -ItemType Directory -Force (Join-Path $work 'Plugins/Recipe')
    Copy-Item (Join-Path $repo 'plugins/unreal/Recipe/*') $plugin.FullName -Recurse -Force
    Copy-Item (Join-Path $repo 'packages/cli/dist/recipe.mjs') (Join-Path $plugin.FullName 'Resources') -Force
    $scripts = New-Item -ItemType Directory -Force (Join-Path $work 'Scripts')
    Get-ChildItem (Join-Path $repo 'samples'), (Join-Path $repo 'tests/conformance') -Recurse -File | Where-Object { $_.Name -like '*.recp' -or $_.Name -like '*.recp.ir.json' } | Copy-Item -Destination $scripts.FullName
    $generated = Join-Path $work 'Source/RecipeFixture/Recipe'
    # Warnings from the conformance scripts are meant to be there, so only a failure is shown.
    $ErrorActionPreference = 'Continue'
    $said = & node (Join-Path $repo 'packages/cli/dist/main.js') build --target=unreal "--out=$generated" $scripts.FullName 2>&1 | ForEach-Object { "$_" }
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    if ($code -ne 0) { $said | Write-Host; Write-Host 'Recipe could not write the C++.' -ForegroundColor Red; exit 2 }
}
finally { Pop-Location }
# ---- The sample game, as it is in the repository
$gameWork = Join-Path ([IO.Path]::GetTempPath()) 'RecipeGame'
if ($Clean -and (Test-Path $gameWork)) { Remove-Item $gameWork -Recurse -Force }
$old = Join-Path $gameWork 'Source'; if (Test-Path $old) { Remove-Item $old -Recurse -Force }
New-Item -ItemType Directory -Force $gameWork | Out-Null
Copy-Item (Join-Path $repo 'samples/game/unreal/*') $gameWork -Recurse -Force
Write-Host "Wrote the C++ for $(@(Get-ChildItem $generated -Filter '*Recipe.cpp').Count) scripts, and added the editor plugin"

# ---- Compile
$jobs = @(
    [pscustomobject]@{ Name = 'scripts and editor plugin'; Target = 'RecipeFixtureEditor'; Work = $work; Project = Join-Path $work 'RecipeFixture.uproject' }
    [pscustomobject]@{ Name = 'sample game'; Target = 'MidnightSnackEditor'; Work = $gameWork; Project = Join-Path $gameWork 'MidnightSnack.uproject' }
)
$failed = 0
$results = @()
foreach ($e in $engines) { foreach ($job in $jobs) {
    Write-Host ''
    Write-Host "Unreal Engine $($e.Name), $($job.Name): compiling (the first time takes a few minutes) ..."
    $log = Join-Path $work "compile-$($e.Name)-$($job.Target).log"
    $tool = Join-Path $e.Folder 'Engine/Build/BatchFiles/Build.bat'
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $ErrorActionPreference = 'Continue'
    & $tool $job.Target Win64 Development "-Project=$($job.Project)" -WaitMutex -NoHotReloadFromIDE 2>&1 | ForEach-Object { "$_" } | Set-Content $log -Encoding UTF8
    $code = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
    $clock.Stop()

    # Without the folders of this computer, so the output can be shared.
    $lines = @(Get-Content $log -Encoding UTF8 | ForEach-Object { $_ -ireplace [regex]::Escape($job.Work), '.' -ireplace [regex]::Escape($e.Folder), 'UE' -ireplace [regex]::Escape($homeFolder), '%USERPROFILE%' })
    $errors = @($lines | Where-Object { $_ -match '\berror\b\s*[A-Z]*\d*\s*:|^\s*(ERROR|UnrealBuildTool.*Exception)|fatal error|\bError: ' } | Select-Object -Unique)
    $warnings = @($lines | Where-Object { $_ -match '\bwarning\b' -and $_ -match 'Recipe[\\/]|MidnightSnack[\\/]' } | Select-Object -Unique)
    if ($code -eq 0) {
        Write-Host "PASS  Unreal Engine $($e.Name), $($job.Name)  ($([int]$clock.Elapsed.TotalSeconds) s, $($warnings.Count) warnings in Recipe's files)" -ForegroundColor Green
        $warnings | Select-Object -First 10 | ForEach-Object { Write-Host "      $_" }
        if ($job.Work -eq $work -and -not (Get-ChildItem (Join-Path $work 'Plugins/Recipe/Binaries') -Recurse -Filter '*RecipeEditor*.dll' -ErrorAction SilentlyContinue)) {
            Write-Host '      But the editor plugin was not compiled along with it. Please report this.' -ForegroundColor Yellow
        }
        $results += "PASS  $($e.Name), $($job.Name)"
    }
    else {
        $failed++
        Write-Host "FAIL  Unreal Engine $($e.Name), $($job.Name)  (exit code $code)" -ForegroundColor Red
        if (-not $errors.Count) { $errors = @($lines | Select-Object -Last 20) }
        $errors | Select-Object -First 20 | ForEach-Object { Write-Host "      $_" }
        if ($errors.Count -gt 20) { Write-Host "      ... and $($errors.Count - 20) more" }
        $results += "FAIL  $($e.Name), $($job.Name)"
        if ($lines -match 'Could not find NetFxSDK') {
            Write-Host ''
            Write-Host "      This is not about Recipe: a part of Microsoft's tools is missing, so nothing was compiled." -ForegroundColor Yellow
            Write-Host "      Open 'Visual Studio Installer', press Modify, then 'Individual components', and tick"
            Write-Host "      '.NET Framework 4.8 SDK'. Then run this again."
        }
        $sdk = $lines | Where-Object { $_ -match 'Sdk: not found|SDK validation failed|Windows SDK must be installed|No available Windows SDKs|Visual (Studio|C\+\+).*(not found|must be installed)' }
        if ($sdk) {
            $wanted = [regex]::Match(($lines -join ' '), 'Required version ([\d.]+)').Groups[1].Value.TrimEnd('.')
            Write-Host ''
            Write-Host "      This is not about Recipe: Unreal did not find Microsoft's tools for C++, so nothing was compiled." -ForegroundColor Yellow
            Write-Host "      Open 'Visual Studio Installer', press Modify, tick 'Desktop development with C++', and on the right"
            Write-Host "      'Windows 11 SDK$(if ($wanted) { " ($wanted)" })'. Then run this again."
        }
    }
} }
Write-Host ''
Write-Host 'Result'
$results | ForEach-Object { Write-Host "  $_" }
Write-Host 'Full output: compile-*.log in the folder RecipeFixture of your temporary folder (%TEMP%)'
if ($failed) { exit 1 } else { exit 0 }
