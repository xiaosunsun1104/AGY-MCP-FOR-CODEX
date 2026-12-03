$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^[0-9]+\.[0-9]+\.[0-9]+$') { throw 'A three-part version is required for the Windows installer.' }

$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The Windows .NET Framework C# compiler was not found.' }
$output = Join-Path $root 'dist\windows-release'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$fileBase = "AGY-MCP-FOR-CODEX-v$version-windows"
$zip = Join-Path $output "$fileBase.zip"
$exe = Join-Path $output "$fileBase-setup.exe"
$temporaryZip = Join-Path $output ([Guid]::NewGuid().ToString('N') + '.zip')
$versionFile = Join-Path $output ([Guid]::NewGuid().ToString('N') + '.cs')

$files = @(
    '.agents/plugins/marketplace.json',
    'plugin/.codex-plugin/plugin.json',
    'plugin/.mcp.json',
    'plugin/server.mjs',
    'README.md',
    'README.en.md',
    'LICENSE',
    'THIRD_PARTY_NOTICES.md'
)

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
try {
    $archive = [IO.Compression.ZipFile]::Open($temporaryZip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($relative in $files) {
            $source = Join-Path $root $relative
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $archive, $source, $relative, [IO.Compression.CompressionLevel]::Optimal
            ) | Out-Null
        }
    } finally {
        $archive.Dispose()
    }

    "[assembly: System.Reflection.AssemblyVersion(""$version.0"")]" | Set-Content -LiteralPath $versionFile -Encoding ASCII
    $setupSource = Join-Path $PSScriptRoot 'WindowsSetup.cs'
    $compilerArgs = @(
        '/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', '/codepage:65001',
        "/r:$(Join-Path $framework 'System.IO.Compression.dll')",
        "/r:$(Join-Path $framework 'System.Windows.Forms.dll')",
        "/resource:$temporaryZip,SetupPayload.zip", "/out:$exe", $versionFile, $setupSource
    )
    & $compiler @compilerArgs
    if ($LASTEXITCODE -ne 0) { throw 'The Windows installer build failed.' }
    Move-Item -LiteralPath $temporaryZip -Destination $zip -Force

    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $checksums = foreach ($asset in $zip,$exe) {
            $stream = [IO.File]::OpenRead($asset)
            try {
                $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
                "$hash  $(Split-Path -Leaf $asset)"
            } finally { $stream.Dispose() }
        }
        $checksums | Set-Content -LiteralPath (Join-Path $output 'SHA256SUMS.txt') -Encoding ASCII
    } finally { $sha.Dispose() }
    Get-Item -LiteralPath $zip,$exe | Select-Object Name,Length
} finally {
    foreach ($temporary in $temporaryZip,$versionFile) {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    }
}
