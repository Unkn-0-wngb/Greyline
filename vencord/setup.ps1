param([Parameter(Mandatory)][string]$Plugin, [string]$Source)

$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Greyline - Discord setup'
$injected = [bool]$Source

function Say($text, $colour = 'Gray') { Write-Host $text -ForegroundColor $colour }

function Stop-Setup($text) {
    Say "`n$text" Red
    Read-Host "`nPress Enter to close"
    exit 1
}

function Test-Tool($name) { [bool](Get-Command $name -ErrorAction SilentlyContinue) }

function Update-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

function Get-Tool($name, $id, $why) {
    if (Test-Tool $name) { return }
    Say "`n$why" Yellow
    if (-not (Test-Tool winget)) { Stop-Setup "Install it from the link above, then run this again." }
    if ((Read-Host "Install it now with winget? (y/n)") -notmatch '^y') { Stop-Setup "Setup needs $name to carry on." }
    winget install --id $id -e --source winget
    Update-Path
    if (-not (Test-Tool $name)) { Stop-Setup "$name still can't be found. Restart your PC, then run this again." }
}

Say 'Greyline - Discord setup' Cyan
Say 'This builds Vencord with the GreylineNotify plugin, so your DMs, mentions and calls show up on the wallpaper.'
Say 'It only touches your Vencord folder and, if Vencord isn''t set up yet, adds Vencord to Discord.'

Get-Tool git 'Git.Git' 'Git is needed to download Vencord. https://git-scm.com/download/win'
Get-Tool node 'OpenJS.NodeJS.LTS' 'Node.js 22 or newer is needed to build Vencord. https://nodejs.org'

$major = [int]((node --version).TrimStart('v').Split('.')[0])
if ($major -lt 22) { Stop-Setup "Node.js $(node --version) is too old. Install version 22 or newer from https://nodejs.org, then run this again." }

if (-not (Test-Tool pnpm)) {
    Say "`nInstalling pnpm, the package manager Vencord uses" Cyan
    npm install -g pnpm
    Update-Path
    if (-not (Test-Tool pnpm)) { Stop-Setup 'pnpm still can''t be found. Close this window and run setup again.' }
}

if (-not $Source) {
    $Source = Join-Path $env:USERPROFILE 'Vencord'
    if (Test-Path (Join-Path $Source 'package.json')) {
        Say "`nUsing the Vencord folder at $Source" Cyan
    } elseif (Test-Path $Source) {
        Stop-Setup "$Source already exists but isn't a Vencord folder. Move or rename it, then run this again."
    } else {
        Say "`nDownloading Vencord to $Source" Cyan
        git clone https://github.com/Vendicated/Vencord.git $Source
        if ($LASTEXITCODE) { Stop-Setup 'Vencord couldn''t be downloaded. Check your connection and try again.' }
    }
}

$plugins = Join-Path $Source 'src\userplugins'
$target = Join-Path $plugins 'greylineNotify'
Say "`nAdding GreylineNotify" Cyan
New-Item -ItemType Directory $target -Force | Out-Null
Copy-Item (Join-Path $Plugin '*') $target -Force

$old = Join-Path $plugins 'wallpaperNotify'
if (Test-Path $old) {
    $kept = Join-Path $Source 'wallpaperNotify.old'
    if (Test-Path $kept) { Remove-Item $old -Recurse -Force } else { Move-Item $old $kept }
    Say 'Moved the old WallpaperNotify plugin out of the way, GreylineNotify replaces it.'
}

Push-Location $Source
try {
    Say "`nInstalling Vencord's packages" Cyan
    pnpm install --frozen-lockfile
    if ($LASTEXITCODE) { Stop-Setup 'Installing packages failed. The messages above say why.' }

    Say "`nBuilding Vencord" Cyan
    pnpm build
    if ($LASTEXITCODE) { Stop-Setup 'The build failed. The messages above say why.' }

    if (-not $injected) {
        Say "`nAdding Vencord to Discord. The Vencord installer may ask which Discord to patch." Cyan
        pnpm inject
        if ($LASTEXITCODE) { Stop-Setup 'Vencord couldn''t be added to Discord. The messages above say why.' }
    }
} finally {
    Pop-Location
}

Say "`nAll done." Green
Say 'Quit Discord fully (right-click its icon by the clock, then Quit Discord) and open it again.'
Say 'Greyline links up on its own. If it doesn''t, check GreylineNotify is on in Discord > Settings > Vencord > Plugins.'
Read-Host "`nPress Enter to close"
