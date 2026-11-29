$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$target = 'x86_64-pc-windows-msvc'
$project = Split-Path -Parent $PSScriptRoot

Push-Location -LiteralPath $PSScriptRoot
try {
    $version = (Get-Content -Encoding utf8 -Raw -LiteralPath 'src-tauri/tauri.conf.json' | ConvertFrom-Json).version
    $metadata = cargo metadata --format-version 1 --no-deps --locked --manifest-path src-tauri/Cargo.toml
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the Cargo build directory.' }
    $targetDirectory = ($metadata | ConvertFrom-Json).target_directory

    npm.cmd run tauri -- build --no-bundle --target $target --ci -- --locked
    if ($LASTEXITCODE -ne 0) { throw 'The Windows release build failed.' }

    $executable = Join-Path $targetDirectory "$target/release/rift-ledger.exe"
    $readme = Join-Path $project 'README.md'
    $output = Join-Path $project 'release'
    $archive = Join-Path $output "rift-ledger-$version-windows-x64.zip"
    New-Item -ItemType Directory -Path $output -Force | Out-Null
    try {
        Compress-Archive -LiteralPath $executable, $readme -DestinationPath $archive -Force
    } catch {
        if ($_.FullyQualifiedErrorId -notlike 'CompressArchiveUnauthorizedAccessError,*') { throw }
        Start-Sleep -Seconds 2
        Compress-Archive -LiteralPath $executable, $readme -DestinationPath $archive -Force
    }
    Get-Item -LiteralPath $archive
} finally {
    Pop-Location
}
