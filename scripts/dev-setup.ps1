<#
.SYNOPSIS
    Read-only developer environment check and installation guidance.
.DESCRIPTION
    Checks required tools for Minecraft Server Manager and prints official download
    links for anything missing. Does NOT download or install software silently.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$portableJava = Join-Path $repoRoot 'tools\jdk-21\bin\java.exe'

$checks = @(
    @{ Name = 'Git';   Cmd = 'git';   Args = @('--version'); Url = 'https://git-scm.com/downloads/win' },
    @{ Name = 'Node';  Cmd = 'node';  Args = @('--version'); Url = 'https://nodejs.org/' },
    @{ Name = 'npm';   Cmd = 'npm';   Args = @('--version'); Url = 'https://nodejs.org/' },
    @{ Name = 'Rust';  Cmd = 'rustc'; Args = @('--version'); Url = 'https://rustup.rs/' },
    @{ Name = 'Cargo'; Cmd = 'cargo'; Args = @('--version'); Url = 'https://rustup.rs/' }
)

Write-Output '=== Minecraft Server Manager - Dev Setup Check ==='
$missing = 0
foreach ($c in $checks) {
    $found = Get-Command $c.Cmd -ErrorAction SilentlyContinue
    if ($found) {
        $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
        $ver = (& $c.Cmd @($c.Args) 2>&1 | Select-Object -First 1)
        $ErrorActionPreference = $prev
        Write-Output "[OK]      $($c.Name.PadRight(8)) : $ver"
    } else {
        Write-Output "[MISSING] $($c.Name.PadRight(8)) : Install from $($c.Url)"
        $missing++
    }
}

$javaCmd = Get-Command java -ErrorAction SilentlyContinue
if ($javaCmd) {
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    $jVer = (& java -version 2>&1 | Select-Object -First 1)
    $ErrorActionPreference = $prev
    Write-Output "[OK]      Java     : $jVer ($($javaCmd.Source))"
} elseif (Test-Path $portableJava) {
    $prev = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    $jVer = (& $portableJava -version 2>&1 | Select-Object -First 1)
    $ErrorActionPreference = $prev
    Write-Output "[OK]      Java     : $jVer (portable: $portableJava)"
} else {
    Write-Output '[MISSING] Java 21  : Install from https://adoptium.net/temurin/releases/?version=21'
    $missing++
}

if ($missing -gt 0) {
    Write-Output "Result: $missing item(s) missing. Follow docs/setup/installation-checklist.md"
    exit 1
}
Write-Output 'Result: All core tools detected.'
exit 0
