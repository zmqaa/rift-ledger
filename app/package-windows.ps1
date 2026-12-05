param([switch]$WithSnapshots)

$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
$target = 'x86_64-pc-windows-msvc'
$project = Split-Path -Parent $PSScriptRoot
$previousSnapshotOnly = $env:VITE_RIFT_SNAPSHOT_ONLY

Push-Location -LiteralPath $PSScriptRoot
try {
    if ($WithSnapshots) {
        $snapshotRoot = Join-Path $project 'snapshots'
        $env:VITE_RIFT_SNAPSHOT_ONLY = '1'
    }
    $version = (Get-Content -Encoding utf8 -Raw -LiteralPath 'src-tauri/tauri.conf.json' | ConvertFrom-Json).version
    $metadata = cargo metadata --format-version 1 --no-deps --locked --manifest-path src-tauri/Cargo.toml
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the Cargo build directory.' }
    $targetDirectory = ($metadata | ConvertFrom-Json).target_directory

    npm.cmd run tauri -- build --no-bundle --target $target --ci -- --locked
    if ($LASTEXITCODE -ne 0) { throw 'The Windows release build failed.' }

    $executable = Join-Path $targetDirectory "$target/release/rift-ledger.exe"
    $readme = Join-Path $project 'README.md'
    $output = Join-Path $project 'release'
    $suffix = if ($WithSnapshots) { '-offline-snapshots' } else { '' }
    $archive = Join-Path $output "rift-ledger-$version-windows-x64$suffix.zip"
    New-Item -ItemType Directory -Path $output -Force | Out-Null
    try {
        Compress-Archive -LiteralPath $executable, $readme -DestinationPath $archive -Force
    } catch {
        if ($_.FullyQualifiedErrorId -notlike 'CompressArchiveUnauthorizedAccessError,*') { throw }
        Start-Sleep -Seconds 2
        Compress-Archive -LiteralPath $executable, $readme -DestinationPath $archive -Force
    }
    if ($WithSnapshots) {
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $lockPath = Join-Path $snapshotRoot '.recent.lock'
        $snapshotLock = [System.IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'ReadWrite')
        try {
            $snapshotLock.Lock(0, 1)
            $indexPath = Join-Path $snapshotRoot 'players/index.json'
            $zip = [System.IO.Compression.ZipFile]::Open($archive, [System.IO.Compression.ZipArchiveMode]::Update)
            try {
                if (Test-Path -LiteralPath $indexPath -PathType Leaf) {
                    $index = Get-Content -LiteralPath $indexPath -Raw -Encoding utf8 | ConvertFrom-Json
                    if ($index.version -ne 1) { throw 'Unsupported snapshot index version.' }
                    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                        $zip, $indexPath, 'snapshots/players/index.json'
                    ) | Out-Null
                    foreach ($entry in $index.entries) {
                        if ($entry.file -cnotmatch '^player-[A-Za-z0-9-]+\.json$') {
                            throw 'Invalid player snapshot filename.'
                        }
                        $playerPath = Join-Path $snapshotRoot "players/$($entry.file)"
                        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                            $zip, $playerPath, "snapshots/players/$($entry.file)"
                        ) | Out-Null
                    }
                } else {
                    $legacyPath = Join-Path $snapshotRoot 'recent.json'
                    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                        $zip, $legacyPath, 'snapshots/recent.json'
                    ) | Out-Null
                }
            } finally {
                $zip.Dispose()
            }
        } finally {
            $snapshotLock.Dispose()
        }
    }
    Get-Item -LiteralPath $archive
} finally {
    $env:VITE_RIFT_SNAPSHOT_ONLY = $previousSnapshotOnly
    Pop-Location
}
