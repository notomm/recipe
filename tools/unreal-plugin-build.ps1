# SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
# SPDX-License-Identifier: MIT

<#
.SYNOPSIS
Builds the Unreal plugin for one engine version, as the zip for a release.

.DESCRIPTION
Run "npm run package" first. The zip ends up in dist-release.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools\unreal-plugin-build.ps1 -Engine "C:\Program Files\Epic Games\UE_5.9"
#>
param([Parameter(Mandatory = $true)][string]$Engine)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$out = Join-Path $repo 'dist-release'
$source = @(Get-ChildItem $out -Filter 'recipe-unreal-plugin-*-source.zip' -ErrorAction SilentlyContinue)[0]
if (-not $source) { Write-Host 'Run "npm run package" first.' -ForegroundColor Red; exit 2 }
$engineVersion = Get-Content (Join-Path $Engine 'Engine/Build/Build.version') -Raw | ConvertFrom-Json
$short = "$($engineVersion.MajorVersion).$($engineVersion.MinorVersion)"
$work = Join-Path ([IO.Path]::GetTempPath()) 'RecipePlugin'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
Expand-Archive $source.FullName (Join-Path $work 'source')
$uat = Join-Path $Engine 'Engine/Build/BatchFiles/RunUAT.bat'
& $uat BuildPlugin "-Plugin=$(Join-Path $work 'source/Recipe/Recipe.uplugin')" "-Package=$(Join-Path $work 'Recipe')" -Rocket
if ($LASTEXITCODE -ne 0) { Write-Host 'The plugin does not compile. The messages are above.' -ForegroundColor Red; exit 1 }
$zip = Join-Path $out ($source.Name -replace '-source\.zip$', "-ue$short.zip")
if (Test-Path $zip) { Remove-Item $zip }
Remove-Item (Join-Path $work 'Recipe/Intermediate') -Recurse -Force -ErrorAction SilentlyContinue
Compress-Archive (Join-Path $work 'Recipe') $zip
Write-Host "Made dist-release/$(Split-Path -Leaf $zip)" -ForegroundColor Green
