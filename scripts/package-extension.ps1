$ErrorActionPreference = "Stop"

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$dist = Join-Path $root "dist"
$manifestPath = Join-Path $dist "manifest.json"

if (!(Test-Path -LiteralPath $manifestPath)) {
  throw "dist\manifest.json was not found. Run npm run build before packaging."
}

$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
$safeName = ($manifest.name.ToLowerInvariant() -replace "[^a-z0-9]+", "-").Trim("-")
$version = $manifest.version
$packageDir = Join-Path $root "store-package"
$zipPath = Join-Path $packageDir "$safeName-$version.zip"

if (!(Test-Path -LiteralPath $packageDir)) {
  New-Item -ItemType Directory -Path $packageDir | Out-Null
}

if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

Compress-Archive -Path (Join-Path $dist "*") -DestinationPath $zipPath -CompressionLevel Optimal

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
try {
  $rootManifest = $zip.Entries | Where-Object { $_.FullName -eq "manifest.json" }
  if (!$rootManifest) {
    throw "Packaged ZIP does not contain manifest.json at the root."
  }

  $blockedEntries = $zip.Entries | Where-Object {
    $_.FullName -match '(^|/)(node_modules|src|store|scripts|\.git)(/|$)' -or
    $_.FullName -match '\.(map|ts|tsx)$'
  }

  if ($blockedEntries.Count -gt 0) {
    $names = ($blockedEntries | Select-Object -ExpandProperty FullName) -join ", "
    throw "Packaged ZIP contains files that should not be submitted: $names"
  }
}
finally {
  $zip.Dispose()
}

Write-Output "Created $zipPath"
