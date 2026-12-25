$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
node build.cjs
if ($LASTEXITCODE) {throw 'Signing failed'}
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Write-RunnerZip([string]$Filename,[hashtable]$Contents) {
    $target = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "../downloads/$Filename"))
    $stream = [System.IO.File]::Open($target, [System.IO.FileMode]::Create)
    $archive = [System.IO.Compression.ZipArchive]::new($stream,[System.IO.Compression.ZipArchiveMode]::Create)
    try{
        foreach ($key in $Contents.Keys) {
            $file = (Resolve-Path -LiteralPath $Contents[$key]).Path
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file,$key)
        }
    } finally { $archive.Dispose();$stream.Dispose() }
}
$package = @{'native/bundled.json'='../downloads/qa-runner-v1.json'}
$package['update-windows.cmd'] = 'update-windows.cmd'
foreach ($file in 'README.txt','install.cmd','uninstall.cmd','setup.cjs','native/host.cjs','native/release.cjs','chrome/manifest.json','chrome/worker.js','chrome/open.js','chrome/open.html','chrome/workbench.js','chrome/qa16.png','chrome/qa32.png','chrome/qa48.png','chrome/qa128.png') {
    $package[$file] = $file
}
Write-RunnerZip 'roistat-qa-runner.zip' $package
$classic = @{}
foreach ($file in 'server.cjs','source.cjs','reporter.cjs','environment.cjs','start.cmd','routing.js','panel.js','scenarios.js') { $classic[$file]="../runner/$file" }
foreach ($file in 'theme.js','autotests.html','autotests.css','theme.css','style.css') { $classic[$file]="../$file" }
Write-RunnerZip 'qa-test-runner.zip' $classic
