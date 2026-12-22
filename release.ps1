param([Parameter(Mandatory)][string]$Version)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$name = "Greyline-$Version-win-x64"
$out = Join-Path $root "release\$name"
$zip = "$out.zip"
$packages = Join-Path $env:USERPROFILE '.nuget\packages'

if (-not (Test-Path "$root\wireproxy.exe")) { throw 'Put wireproxy.exe next to Wallpaper.csproj first (https://github.com/windtf/wireproxy/releases)' }
Remove-Item $out, $zip -Recurse -Force -ErrorAction SilentlyContinue

dotnet publish "$root\Wallpaper.csproj" -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true -p:DebugType=None -p:Channel=release -p:Version=$Version -o $out
if ($LASTEXITCODE) { throw 'Publish failed' }
if (-not (Test-Path "$out\SteamKit2.dll")) { throw 'SteamKit2.dll ended up inside the exe, it has to stay a separate file' }
if (-not (Test-Path "$out\wireproxy.exe")) { throw 'wireproxy.exe ended up inside the exe' }
if (-not (Test-Path "$out\vencord\setup.ps1")) { throw 'The vencord folder is missing from the release' }
$packed = Get-ChildItem "$root\globe" -Recurse -File | Where-Object { -not (Test-Path ($out + $_.FullName.Substring($root.Length))) }
if ($packed) { throw "These globe files ended up inside the exe: $($packed.Name -join ', ')" }
Remove-Item "$out\*.xml"

$notes = [Text.StringBuilder]::new()
function Add-Notice($title, $text) {
    [void]$notes.AppendLine($title).AppendLine('-' * $title.Length).AppendLine($text.Trim()).AppendLine().AppendLine()
}

[void]$notes.AppendLine("Greyline $Version includes the software below. Thanks to everyone who made it.").AppendLine().AppendLine()

$assets = Get-Content "$root\obj\project.assets.json" -Raw | ConvertFrom-Json
foreach ($library in $assets.libraries.PSObject.Properties | Where-Object { $_.Value.type -eq 'package' -and $_.Name -notlike 'Microsoft.NET.ILLink.Tasks/*' }) {
    $id, $ver = $library.Name -split '/'
    $dir = Join-Path $packages "$($id.ToLower())\$ver"
    $spec = [xml](Get-Content (Get-ChildItem $dir -Filter *.nuspec)[0].FullName)
    $meta = $spec.package.metadata
    $file = Get-ChildItem $dir -File | Where-Object { $_.Name -match '^licen[cs]e(\.(txt|md))?$' } | Select-Object -First 1
    $text = if ($file) { Get-Content $file.FullName -Raw }
        elseif ($meta.license.'#text' -eq 'MIT') { "$($meta.copyright)`n`n" + (Get-Content "$root\licenses\MIT.txt" -Raw) }
        else { "$($meta.copyright)`n`nLicensed under $($meta.license.'#text'). The Apache License 2.0 text is at the end of this file." }
    if (Test-Path "$dir\NOTICE.txt") { $text += "`n`n" + (Get-Content "$dir\NOTICE.txt" -Raw) }
    $source = if ($meta.repository.url) { $meta.repository.url } else { $meta.projectUrl }
    if ($id -eq 'SteamKit2') { $text += "`n`nSteamKit2.dll ships as its own file next to Greyline.exe, so you can swap in a build of your own. Source code: $source" }
    else { $text += "`n`nSource: $source" }
    Add-Notice "$id $ver" $text
}

foreach ($pack in 'microsoft.netcore.app.runtime.win-x64', 'microsoft.windowsdesktop.app.runtime.win-x64') {
    $dir = Get-ChildItem "$packages\$pack" | Sort-Object { [version]$_.Name } | Select-Object -Last 1
    $text = (Get-ChildItem $dir.FullName -File | Where-Object { $_.Name -match '^(licen[cs]e|third-party-notices)' } | ForEach-Object { Get-Content $_.FullName -Raw }) -join "`n`n"
    Add-Notice "$pack $($dir.Name)" $text
}

Add-Notice 'hls.js' (Get-Content "$root\licenses\hls.js.txt" -Raw)
Add-Notice 'lottie-web' (Get-Content "$root\licenses\lottie-web.txt" -Raw)
Add-Notice 'wireproxy' (Get-Content "$root\licenses\wireproxy.txt" -Raw)
Add-Notice 'Apache License 2.0' (Get-Content "$root\licenses\Apache-2.0.txt" -Raw)

[IO.File]::WriteAllText("$out\THIRD-PARTY-NOTICES.txt", $notes.ToString().Replace("`r`n", "`n").Replace("`n", "`r`n"))
Copy-Item "$root\README.md" $out
if (Test-Path "$root\LICENSE") { Copy-Item "$root\LICENSE" "$out\LICENSE.txt" }

Compress-Archive -Path "$out\*" -DestinationPath $zip
Remove-Item "$root\obj" -Recurse -Force -ErrorAction SilentlyContinue

$size = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host "Built $zip ($size MB)"
Write-Host "SHA256 $((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower())"
Write-Host "Publish it with: gh release create v$Version `"$zip`" --title `"Greyline $Version`" --notes `"...`""
