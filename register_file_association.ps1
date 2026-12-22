# Register .tsheet (primary) and .tbook double-click file association for the current Windows user (no Admin required).
param(
    [string]$ExePath = "$PSScriptRoot\src-tauri\target\release\tensorsheet.exe"
)

$resolvedExe = Resolve-Path -LiteralPath $ExePath -ErrorAction Stop
$exeStr = $resolvedExe.Path

$progId = "TensorSheet.Workbook"
$classesRoot = "HKCU:\Software\Classes"

New-Item -Path "$classesRoot\$progId" -Force | Out-Null
Set-ItemProperty -Path "$classesRoot\$progId" -Name "(Default)" -Value "TensorSheet Workbook"

New-Item -Path "$classesRoot\$progId\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$classesRoot\$progId\DefaultIcon" -Name "(Default)" -Value "`"$exeStr`",0"

New-Item -Path "$classesRoot\$progId\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$classesRoot\$progId\shell\open\command" -Name "(Default)" -Value "`"$exeStr`" `"%1`""

foreach ($ext in @(".tsheet", ".tbook")) {
    New-Item -Path "$classesRoot\$ext" -Force | Out-Null
    Set-ItemProperty -Path "$classesRoot\$ext" -Name "(Default)" -Value $progId
    New-Item -Path "$classesRoot\$ext\OpenWithProgids" -Force | Out-Null
    Set-ItemProperty -Path "$classesRoot\$ext\OpenWithProgids" -Name $progId -Value ([byte[]]@())
}

# Notify Windows Explorer to refresh file associations & icons immediately
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class ShellNotify {
    [DllImport("shell32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@
[ShellNotify]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host "Registered .tsheet and .tbook -> $exeStr" -ForegroundColor Green
Write-Host "You can now double-click any .tsheet file to open it directly in TensorSheet." -ForegroundColor Cyan
