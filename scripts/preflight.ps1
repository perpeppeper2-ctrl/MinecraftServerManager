<#
.SYNOPSIS
    Phase 0 read-only preflight inspection script for Minecraft Server Manager.
.DESCRIPTION
    Checks Windows OS, CPU, RAM, GPU, disks, dev toolchains, Java, WebView2,
    MSVC Build Tools, Minecraft launchers, ports, and workspace write access.
    Does NOT modify the system, install software, disable security features,
    or collect secrets/tokens/credentials.
.OUTPUTS
    reports/preflight-report.txt
    reports/preflight-report.json
#>
[CmdletBinding()]
param(
    [string]$OutputDir = '',
    [int[]]$ServerPorts = @(25565, 25575)
)

$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
    $OutputDir = Join-Path (Split-Path -Parent $scriptDir) 'reports'
}

function Get-ToolInfo {
    param(
        [string]$CommandName,
        [string[]]$VersionArgs = @('--version')
    )
    $cmd = Get-Command $CommandName -ErrorAction SilentlyContinue
    if (-not $cmd) {
        return [ordered]@{
            name    = $CommandName
            found   = $false
            path    = $null
            version = $null
        }
    }

    $ver = $null
    try {
        $prevPref = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        $raw = & $CommandName @VersionArgs 2>&1 | Out-String
        $ErrorActionPreference = $prevPref
        $ver = ($raw -split "`r?`n" | Where-Object { $_.Trim() -ne '' } | Select-Object -First 1)
        if ($ver) { $ver = $ver.Trim() }
    } catch {
        $ver = 'Unavailable'
    }

    return [ordered]@{
        name    = $CommandName
        found   = $true
        path    = $cmd.Source
        version = $ver
    }
}

function Get-WebView2Info {
    $keys = @(
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
        'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
        'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
    )
    foreach ($k in $keys) {
        if (Test-Path $k) {
            $props = Get-ItemProperty -Path $k -ErrorAction SilentlyContinue
            if ($props -and $props.pv) {
                return [ordered]@{
                    found   = $true
                    version = $props.pv
                    name    = $props.name
                }
            }
        }
    }
    return [ordered]@{
        found   = $false
        version = $null
        name    = $null
    }
}

function Get-MsvcInfo {
    $vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
    $sdkRoot = "${env:ProgramFiles(x86)}\Windows Kits\10\Include"
    $sdkVersions = @()
    if (Test-Path $sdkRoot) {
        $sdkVersions = @(Get-ChildItem -Path $sdkRoot -Directory -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name)
    }

    $vcFound = $false
    $displayName = $null
    $installVersion = $null
    $installPath = $null
    $clPath = $null

    if (Test-Path $vswhere) {
        $raw = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -format json 2>$null
        if ($raw) {
            $parsed = $raw | ConvertFrom-Json
            if ($parsed -is [array] -and $parsed.Count -gt 0) { $parsed = $parsed[0] }
            if ($parsed -and $parsed.installationPath) {
                $vcFound = $true
                $displayName = $parsed.displayName
                $installVersion = $parsed.installationVersion
                $installPath = $parsed.installationPath
                $cl = Get-ChildItem -Path (Join-Path $installPath 'VC\Tools\MSVC') -Filter 'cl.exe' -Recurse -ErrorAction SilentlyContinue |
                    Where-Object { $_.FullName -match 'Hostx64\\x64\\cl\.exe' } |
                    Select-Object -First 1
                if ($cl) { $clPath = $cl.FullName }
            }
        }
    }

    return [ordered]@{
        found           = ($vcFound -and $sdkVersions.Count -gt 0)
        displayName     = $displayName
        installVersion  = $installVersion
        installPath     = $installPath
        clExe           = $clPath
        windowsSdkList  = $sdkVersions
    }
}

function Get-LaunchersInfo {
    $results = [ordered]@{}

    $uninstallPaths = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    $uninstallEntries = @(Get-ItemProperty $uninstallPaths -ErrorAction SilentlyContinue)

    # Prism Launcher
    $prismUninstall = $uninstallEntries | Where-Object { $_.DisplayName -match 'Prism Launcher' } | Select-Object -First 1
    $prismCandidates = @(
        $(if ($prismUninstall -and $prismUninstall.InstallLocation) { Join-Path $prismUninstall.InstallLocation 'prismlauncher.exe' }),
        "$env:LOCALAPPDATA\Programs\PrismLauncher\prismlauncher.exe",
        "$env:ProgramFiles\PrismLauncher\prismlauncher.exe"
    ) | Where-Object { $_ } | Select-Object -Unique
    $prismExe = $prismCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    $prismData = "$env:APPDATA\PrismLauncher"
    $results['prism'] = [ordered]@{
        detected     = [bool]$prismExe
        version      = if ($prismUninstall) { $prismUninstall.DisplayVersion } else { $null }
        exePath      = $prismExe
        dataDirFound = (Test-Path $prismData)
        dataDir      = if (Test-Path $prismData) { $prismData } else { $null }
    }

    # Official Minecraft Launcher (MSIX)
    $mcPkg = Get-AppxPackage -Name 'Microsoft.4297127D64EC6' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $mcPkg) {
        $mcPkg = Get-AppxPackage -Name '*Minecraft*' -ErrorAction SilentlyContinue | Select-Object -First 1
    }
    $mcDir = "$env:APPDATA\.minecraft"
    $results['official'] = [ordered]@{
        detected     = [bool]$mcPkg
        version      = if ($mcPkg) { [string]$mcPkg.Version } else { $null }
        packageName  = if ($mcPkg) { $mcPkg.Name } else { $null }
        dataDirFound = (Test-Path $mcDir)
        dataDir      = if (Test-Path $mcDir) { $mcDir } else { $null }
    }

    # Other launchers (read-only path checks)
    $otherChecks = [ordered]@{
        modrinth   = @("$env:LOCALAPPDATA\Programs\Modrinth App\Modrinth App.exe", "$env:APPDATA\ModrinthApp")
        atlauncher = @("$env:APPDATA\ATLauncher")
        multimc    = @("$env:LOCALAPPDATA\Programs\MultiMC\MultiMC.exe")
        gdlauncher = @("$env:LOCALAPPDATA\Programs\gdlauncher_carbon\gdlauncher.exe")
        horizon    = @("$env:LOCALAPPDATA\Horizon", "$env:ProgramFiles\Horizon")
    }
    foreach ($key in $otherChecks.Keys) {
        $foundPaths = @($otherChecks[$key] | Where-Object { Test-Path $_ })
        $results[$key] = [ordered]@{
            detected   = ($foundPaths.Count -gt 0)
            foundPaths = $foundPaths
        }
    }

    return $results
}

if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$ramModules = @(Get-CimInstance Win32_PhysicalMemory)
$totalRamBytes = ($ramModules | Measure-Object Capacity -Sum).Sum
$gpu = @(Get-CimInstance Win32_VideoController)
$physicalDisks = @(Get-PhysicalDisk | Select-Object FriendlyName, MediaType, BusType, @{N='sizeGB';E={[math]::Round($_.Size/1GB,2)}}, HealthStatus)
$drives = @(Get-PSDrive -PSProvider FileSystem | Where-Object { $null -ne $_.Free } | Select-Object Name, Root, @{N='usedGB';E={[math]::Round($_.Used/1GB,2)}}, @{N='freeGB';E={[math]::Round($_.Free/1GB,2)}}, @{N='totalGB';E={[math]::Round(($_.Used+$_.Free)/1GB,2)}})

$rustupDefault = $null
if (Get-Command rustup -ErrorAction SilentlyContinue) {
    $rustupOut = (& rustup show active-toolchain 2>&1 | Out-String).Trim()
    $rustupDefault = $rustupOut
}

$tools = [ordered]@{
    git       = Get-ToolInfo 'git' @('--version')
    node      = Get-ToolInfo 'node' @('--version')
    npm       = Get-ToolInfo 'npm' @('--version')
    pnpm      = Get-ToolInfo 'pnpm' @('--version')
    rustc     = Get-ToolInfo 'rustc' @('--version')
    cargo     = Get-ToolInfo 'cargo' @('--version')
    rustup    = Get-ToolInfo 'rustup' @('--version')
    java      = Get-ToolInfo 'java' @('-version')
    javac     = Get-ToolInfo 'javac' @('-version')
    code      = Get-ToolInfo 'code' @('--version')
    winget    = Get-ToolInfo 'winget' @('--version')
    gh        = Get-ToolInfo 'gh' @('--version')
    sqlite3   = Get-ToolInfo 'sqlite3' @('--version')
    tailscale = Get-ToolInfo 'tailscale' @('version')
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$portableJavaExe = Join-Path $repoRoot 'tools\jdk-21\bin\java.exe'
$portableJavacExe = Join-Path $repoRoot 'tools\jdk-21\bin\javac.exe'

$javaSource = if ($tools.java.found) { 'system_path' } else { $null }
if (-not $tools.java.found -and (Test-Path $portableJavaExe)) {
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    $pVer = (& $portableJavaExe -version 2>&1 | Select-Object -First 1)
    $ErrorActionPreference = $prev
    $tools.java = [ordered]@{
        name    = 'java'
        found   = $true
        path    = $portableJavaExe
        version = ([string]$pVer).Trim()
    }
    $javaSource = 'portable_tools'
}
if (-not $tools.javac.found -and (Test-Path $portableJavacExe)) {
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    $pcVer = (& $portableJavacExe -version 2>&1 | Select-Object -First 1)
    $ErrorActionPreference = $prev
    $tools.javac = [ordered]@{
        name    = 'javac'
        found   = $true
        path    = $portableJavacExe
        version = ([string]$pcVer).Trim()
    }
}

$javaHomeSet = [bool]$env:JAVA_HOME
$javaMajor = $null
if ($tools.java.found -and $tools.java.version -match 'version "(\d+)') {
    $javaMajor = [int]$Matches[1]
}
$java21Ready = ($tools.java.found -and $javaMajor -ge 21)

$msvc = Get-MsvcInfo
$webview2 = Get-WebView2Info
$launchers = Get-LaunchersInfo

$ports = @()
foreach ($p in $ServerPorts) {
    $conns = @(Get-NetTCPConnection -LocalPort $p -ErrorAction SilentlyContinue)
    $ports += [ordered]@{
        port     = $p
        inUse    = ($conns.Count -gt 0)
        states   = @($conns | Select-Object -ExpandProperty State -Unique)
    }
}

# Write permission check on repo root (creates and removes a tiny probe file)
$writeOk = $false
try {
    $probe = Join-Path $repoRoot ".preflight-write-test-$PID.tmp"
    [System.IO.File]::WriteAllText($probe, 'ok')
    Remove-Item -Path $probe -Force
    $writeOk = $true
} catch {
    $writeOk = $false
}

$securityReadOnly = [ordered]@{
    firewallProfiles = @(Get-NetFirewallProfile -ErrorAction SilentlyContinue | ForEach-Object {
        [ordered]@{
            Name    = $_.Name
            Enabled = ([string]$_.Enabled -eq 'True' -or $_.Enabled -eq 1)
        }
    })
    defenderEnabled  = $null
    realTimeProt     = $null
}
try {
    $mp = Get-MpComputerStatus -ErrorAction Stop
    $securityReadOnly.defenderEnabled = $mp.AntivirusEnabled
    $securityReadOnly.realTimeProt = $mp.RealTimeProtectionEnabled
} catch {
    $securityReadOnly.defenderEnabled = 'Unavailable'
    $securityReadOnly.realTimeProt = 'Unavailable'
}

$missingRequired = @()
if (-not $tools.git.found) { $missingRequired += 'Git for Windows' }
if (-not $tools.node.found) { $missingRequired += 'Node.js LTS' }
if (-not $tools.npm.found) { $missingRequired += 'npm' }
if (-not $tools.rustc.found) { $missingRequired += 'Rust (rustc)' }
if (-not $tools.cargo.found) { $missingRequired += 'Cargo' }
if (-not $msvc.found) { $missingRequired += 'Microsoft C++ Build Tools (MSVC x64 + Windows SDK)' }
if (-not $webview2.found) { $missingRequired += 'Microsoft Edge WebView2 Runtime' }
if (-not $java21Ready) { $missingRequired += 'Java 21 LTS (system PATH / standalone JDK)' }

$missingOptional = @()
if (-not $tools.tailscale.found) { $missingOptional += 'Tailscale (Phase 6 - Remote Private Network)' }
if (-not $launchers.horizon.detected) { $missingOptional += 'Horizon Launcher (Phase 4 - Solo Play)' }
if (-not (Test-Path "$env:ProgramFiles\DB Browser for SQLite\DB Browser for SQLite.exe")) {
    $missingOptional += 'DB Browser for SQLite (optional dev GUI)'
}

$report = [ordered]@{
    generatedAt         = (Get-Date).ToString('o')
    phase               = 'Phase 0 - Preflight'
    readOnlyNote        = 'Read-only hardware and dependency inspection. No credentials, tokens, or personal files collected.'
    system              = [ordered]@{
        osCaption       = $os.Caption
        osVersion       = $os.Version
        osBuild         = $os.BuildNumber
        osArchitecture  = $os.OSArchitecture
        psVersion       = $PSVersionTable.PSVersion.ToString()
        repoRoot        = $repoRoot
        repoWritable    = $writeOk
    }
    hardware            = [ordered]@{
        cpuName         = $cpu.Name
        cpuCores        = $cpu.NumberOfCores
        cpuThreads      = $cpu.NumberOfLogicalProcessors
        cpuMaxClockMHz  = $cpu.MaxClockSpeed
        ramTotalGB      = [math]::Round($totalRamBytes / 1GB, 2)
        ramVisibleMB    = [math]::Round($os.TotalVisibleMemorySize / 1024, 0)
        ramFreeMB       = [math]::Round($os.FreePhysicalMemory / 1024, 0)
        ramModules      = @($ramModules | Select-Object @{N='gb';E={[math]::Round($_.Capacity/1GB,2)}}, Speed)
        gpus            = @($gpu | Select-Object Name, DriverVersion, @{N='vramMB';E={[math]::Round($_.AdapterRAM/1MB,0)}}, CurrentHorizontalResolution, CurrentVerticalResolution)
        physicalDisks   = $physicalDisks
        drives          = $drives
    }
    toolchain           = [ordered]@{
        tools           = $tools
        rustActive      = $rustupDefault
        javaHomeSet     = $javaHomeSet
        javaSource      = $javaSource
        javaMajor       = $javaMajor
        java21Ready     = $java21Ready
        msvc            = $msvc
        webview2        = $webview2
    }
    launchers           = $launchers
    ports               = $ports
    securityReadOnly    = $securityReadOnly
    readiness           = [ordered]@{
        phase1CoreReady = ($tools.git.found -and $tools.node.found -and $tools.npm.found -and $tools.rustc.found -and $tools.cargo.found -and $msvc.found -and $webview2.found)
        phase2JavaReady = $java21Ready
        phase0GatePass  = ($missingRequired.Count -eq 0)
        missingRequired = $missingRequired
        missingOptional = $missingOptional
    }
}

$jsonPath = Join-Path $OutputDir 'preflight-report.json'
$txtPath = Join-Path $OutputDir 'preflight-report.txt'

$report | ConvertTo-Json -Depth 8 | Set-Content -Path $jsonPath -Encoding UTF8

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('================================================================')
$lines.Add('Minecraft Server Manager - Phase 0 Preflight Report')
$lines.Add("Generated: $($report.generatedAt)")
$lines.Add('Mode: Read-only (no system modifications, no secrets collected)')
$lines.Add('================================================================')
$lines.Add('')
$lines.Add('[SYSTEM]')
$lines.Add("OS           : $($report.system.osCaption) (Build $($report.system.osBuild), $($report.system.osArchitecture))")
$lines.Add("PowerShell   : $($report.system.psVersion)")
$lines.Add("Repo Root    : $($report.system.repoRoot) (Writable: $($report.system.repoWritable))")
$lines.Add('')
$lines.Add('[HARDWARE]')
$lines.Add("CPU          : $($report.hardware.cpuName) ($($report.hardware.cpuCores)C / $($report.hardware.cpuThreads)T)")
$lines.Add("RAM          : $($report.hardware.ramTotalGB) GB total ($($report.hardware.ramFreeMB) MB free / $($report.hardware.ramVisibleMB) MB visible)")
foreach ($g in $report.hardware.gpus) {
    $lines.Add("GPU          : $($g.Name) | VRAM: $($g.vramMB) MB | Driver: $($g.DriverVersion) | $($g.CurrentHorizontalResolution)x$($g.CurrentVerticalResolution)")
}
foreach ($d in $report.hardware.physicalDisks) {
    $lines.Add("Disk         : $($d.FriendlyName) | $($d.MediaType) ($($d.BusType)) | $($d.sizeGB) GB | $($d.HealthStatus)")
}
foreach ($dr in $report.hardware.drives) {
    $lines.Add("Drive $($dr.Name):     : Free $($dr.freeGB) GB / Total $($dr.totalGB) GB (Used $($dr.usedGB) GB)")
}
$lines.Add('')
$lines.Add('[TOOLCHAIN]')
foreach ($k in $tools.Keys) {
    $t = $tools[$k]
    if ($t.found) {
        $lines.Add("  [OK]      $($t.name.PadRight(10)) : $($t.version) ($($t.path))")
    } else {
        $lines.Add("  [MISSING] $($t.name.PadRight(10)) : Not found in PATH")
    }
}
$lines.Add("  [INFO]    rustup active : $rustupDefault")
$lines.Add("  [INFO]    JAVA_HOME set : $javaHomeSet | Java Source: $(if ($javaSource) { $javaSource } else { 'none' })")
$lines.Add("  [$(if ($msvc.found) {'OK'} else {'MISSING'})]      MSVC C++      : $($msvc.displayName) ($($msvc.installVersion)) | cl.exe: $($msvc.clExe)")
$lines.Add("  [INFO]    Windows SDK   : $($msvc.windowsSdkList -join ', ')")
$lines.Add("  [$(if ($webview2.found) {'OK'} else {'MISSING'})]      WebView2      : $($webview2.version)")
$lines.Add('')
$lines.Add('[LAUNCHERS]')
foreach ($lk in $launchers.Keys) {
    $l = $launchers[$lk]
    $status = if ($l.detected) { 'DETECTED' } else { 'NOT FOUND' }
    $detail = ''
    if ($l.exePath) { $detail = " | $($l.exePath) (v$($l.version))" }
    elseif ($l.packageName) { $detail = " | MSIX $($l.packageName) (v$($l.version))" }
    elseif ($l.foundPaths -and $l.foundPaths.Count -gt 0) { $detail = " | $($l.foundPaths -join ', ')" }
    $lines.Add("  [$status] $lk$detail")
}
$lines.Add('')
$lines.Add('[PORTS]')
foreach ($pt in $ports) {
    $lines.Add("  Port $($pt.port) : $(if ($pt.inUse) { 'IN USE (' + ($pt.states -join ',') + ')' } else { 'AVAILABLE' })")
}
$lines.Add('')
$lines.Add('[SECURITY (READ-ONLY)]')
$lines.Add("  Defender Enabled : $($securityReadOnly.defenderEnabled) | Real-Time: $($securityReadOnly.realTimeProt)")
foreach ($fp in $securityReadOnly.firewallProfiles) {
    $lines.Add("  Firewall $($fp.Name.PadRight(8)) : Enabled=$($fp.Enabled)")
}
$lines.Add('')
$lines.Add('[READINESS SUMMARY]')
$lines.Add("  Phase 1 Core (Tauri/Rust/Node/Git/MSVC/WebView2) : $(if ($report.readiness.phase1CoreReady) {'READY'} else {'NOT READY'})")
$lines.Add("  Phase 2 Java 21 LTS (Standalone/PATH)            : $(if ($report.readiness.phase2JavaReady) {'READY'} else {'MISSING'})")
$lines.Add("  Phase 0 Full Gate Pass                           : $(if ($report.readiness.phase0GatePass) {'PASS'} else {'PARTIAL - ACTION REQUIRED'})")
if ($missingRequired.Count -gt 0) {
    $lines.Add('  Missing Required:')
    foreach ($m in $missingRequired) { $lines.Add("    - $m") }
}
if ($missingOptional.Count -gt 0) {
    $lines.Add('  Missing Optional (later phases):')
    foreach ($o in $missingOptional) { $lines.Add("    - $o") }
}
$lines.Add('================================================================')

$lines | Set-Content -Path $txtPath -Encoding UTF8

Write-Output "Preflight reports generated:"
Write-Output "  - $txtPath"
Write-Output "  - $jsonPath"
Write-Output "Phase 1 Core Ready: $($report.readiness.phase1CoreReady)"
Write-Output "Phase 2 Java 21 Ready: $($report.readiness.phase2JavaReady)"
Write-Output "Phase 0 Gate Pass: $($report.readiness.phase0GatePass)"
