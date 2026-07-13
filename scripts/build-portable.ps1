param(
  [switch]$SkipArchive
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$releaseRoot = Join-Path $projectRoot "release"
$target = Join-Path $releaseRoot "FocusFarm-win32-x64"
$archive = Join-Path $releaseRoot "FocusFarm-portable.zip"
$electronDist = Join-Path $projectRoot "node_modules\electron\dist"

$projectFull = [System.IO.Path]::GetFullPath($projectRoot).TrimEnd('\')
$releaseFull = [System.IO.Path]::GetFullPath($releaseRoot).TrimEnd('\')
$targetFull = [System.IO.Path]::GetFullPath($target).TrimEnd('\')
if (-not $releaseFull.StartsWith($projectFull, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Release directory escaped the project root."
}
if (-not $targetFull.StartsWith($releaseFull, [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Portable target escaped the release directory."
}
if (-not (Test-Path -LiteralPath (Join-Path $electronDist "electron.exe"))) {
  throw "Electron runtime is missing. Run install-focus-farm.cmd first."
}

if (Test-Path -LiteralPath $targetFull) {
  Remove-Item -LiteralPath $targetFull -Recurse -Force
}
New-Item -ItemType Directory -Path $targetFull | Out-Null
Copy-Item -Path (Join-Path $electronDist "*") -Destination $targetFull -Recurse -Force

$electronExe = Join-Path $targetFull "electron.exe"
$focusExe = Join-Path $targetFull "FocusFarm.exe"
if (Test-Path -LiteralPath $focusExe) { Remove-Item -LiteralPath $focusExe -Force }
Move-Item -LiteralPath $electronExe -Destination $focusExe

$appRoot = Join-Path $targetFull "resources\app"
New-Item -ItemType Directory -Path $appRoot | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot "packaging\package.json") -Destination (Join-Path $appRoot "package.json") -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "electron") -Destination $appRoot -Recurse -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "desktop-farm") -Destination $appRoot -Recurse -Force
Copy-Item -LiteralPath (Join-Path $projectRoot "README.md") -Destination (Join-Path $targetFull "README.md") -Force

if (-not $SkipArchive) {
  if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
  Compress-Archive -LiteralPath $targetFull -DestinationPath $archive -CompressionLevel Optimal
}

Write-Output "Portable app: $focusExe"
if (-not $SkipArchive) { Write-Output "Archive: $archive" }
