[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

# Helper function to find and register AutoItX3 DLL if COM object registration is missing
function Register-AutoIt {
    try {
        $test = New-Object -ComObject "AutoItX3.Control"
        if ($test) { return $true }
    } catch {}

    $dllPath = $null
    $folders = @(
        (Join-Path $PSScriptRoot "..\autoit"),
        (Join-Path $PSScriptRoot "assets\autoit"),
        (Join-Path $PSScriptRoot "extraResources\autoit"),
        (Join-Path $PSScriptRoot "..\extraResources\autoit")
    )
    
    $is64 = [IntPtr]::Size -eq 8
    foreach ($folder in $folders) {
        $dll = if ($is64) {
            Join-Path $folder "AutoItX3_x64.dll"
        } else {
            Join-Path $folder "AutoItX3.dll"
        }
        if (Test-Path $dll) {
            $dllPath = (Resolve-Path $dll).Path
            break
        }
    }

    if ($dllPath) {
        try {
            $clsid = "{1A671297-FA74-4422-80FA-6C5D8CE4DE04}"
            $progId = "AutoItX3.Control"
            $progIdVer = "AutoItX3.Control.1"

            # Helper to create key and set default value
            function Set-RegKey {
                param([string]$path, [string]$value)
                if (-not (Test-Path $path)) {
                    $null = New-Item -Path $path -Force
                }
                if ($value -ne $null) {
                    Set-Item -Path $path -Value $value
                }
            }

            # 1. Register ProgID
            Set-RegKey "HKCU:\Software\Classes\$progId" "AutoItX3 Class"
            Set-RegKey "HKCU:\Software\Classes\$progId\CLSID" $clsid
            Set-RegKey "HKCU:\Software\Classes\$progId\CurVer" $progIdVer

            # 2. Register ProgID Versioned
            Set-RegKey "HKCU:\Software\Classes\$progIdVer" "AutoItX3 Class"
            Set-RegKey "HKCU:\Software\Classes\$progIdVer\CLSID" $clsid

            # 3. Register CLSID
            $clsidPath = "HKCU:\Software\Classes\CLSID\$clsid"
            Set-RegKey $clsidPath "AutoItX3 Class"

            $inprocPath = Join-Path $clsidPath "InprocServer32"
            Set-RegKey $inprocPath $dllPath
            $null = New-ItemProperty -Path $inprocPath -Name "ThreadingModel" -Value "Apartment" -PropertyType String -Force

            Set-RegKey (Join-Path $clsidPath "ProgID") $progIdVer
            Set-RegKey (Join-Path $clsidPath "Programmable") ""
            Set-RegKey (Join-Path $clsidPath "TypeLib") "{F8937E53-D444-4E71-9275-35B64210CC3B}"
            Set-RegKey (Join-Path $clsidPath "VersionIndependentProgID") $progId

            # Verify per-user registration
            $test = New-Object -ComObject "AutoItX3.Control"
            if ($test) { return $true }
        } catch {
            # Fallback to system regsvr32 if per-user fails
        }
    }

    # Fallback to system regsvr32.exe registration
    $registeredAny = $false
    foreach ($folder in $folders) {
        $dll32 = Join-Path $folder "AutoItX3.dll"
        $dll64 = Join-Path $folder "AutoItX3_x64.dll"
        
        $resolvedFolder = if (Test-Path $folder) { (Resolve-Path $folder).Path } else { $null }
        if (-not $resolvedFolder) { continue }
        
        $registeredThisFolder = $false
        if (Test-Path $dll32) {
            $resolved32 = (Resolve-Path $dll32).Path
            $process32 = Start-Process -FilePath "regsvr32.exe" -ArgumentList "/s `"$resolved32`"" -WorkingDirectory $resolvedFolder -Wait -NoNewWindow -PassThru
            if ($process32.ExitCode -eq 0) { $registeredThisFolder = $true }
        }
        if (Test-Path $dll64) {
            $resolved64 = (Resolve-Path $dll64).Path
            $process64 = Start-Process -FilePath "regsvr32.exe" -ArgumentList "/s `"$resolved64`"" -WorkingDirectory $resolvedFolder -Wait -NoNewWindow -PassThru
            if ($process64.ExitCode -eq 0) { $registeredThisFolder = $true }
        }
        
        if ($registeredThisFolder) {
            $registeredAny = $true
            break
        }
    }

    if ($registeredAny) {
        try {
            $test = New-Object -ComObject "AutoItX3.Control"
            if ($test) { return $true }
        } catch {}
    }
    return $false
}

$code = @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;

public class Win32Helper {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr hwndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    public static IntPtr FindWindowContaining(string substring) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((hWnd, lParam) => {
            var sb = new StringBuilder(512);
            GetWindowText(hWnd, sb, 512);
            if (sb.ToString().IndexOf(substring, StringComparison.OrdinalIgnoreCase) >= 0) {
                found = hWnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    public static List<IntPtr> GetAllChildWindows(IntPtr parent) {
        var result = new List<IntPtr>();
        GCHandle h = GCHandle.Alloc(result);
        try {
            EnumChildWindows(parent, new EnumWindowsProc((hWnd, lParam) => {
                ((List<IntPtr>)GCHandle.FromIntPtr(lParam).Target).Add(hWnd);
                return true;
            }), GCHandle.ToIntPtr(h));
        } finally { if (h.IsAllocated) h.Free(); }
        return result;
    }

    public static string GetClass(IntPtr hWnd) {
        var sb = new StringBuilder(256);
        GetClassName(hWnd, sb, 256);
        return sb.ToString();
    }
}
"@
Add-Type -TypeDefinition $code -Language CSharp -ErrorAction SilentlyContinue

try {
    $parent = [Win32Helper]::FindWindowContaining("Sorgulama Ekran")
    if ($parent -eq [IntPtr]::Zero) {
        $parent = [Win32Helper]::FindWindowContaining("Veri Y")
    }

    if ($parent -eq [IntPtr]::Zero) {
        Write-Output '{"success":false,"error":"DOGANIUM_NOT_FOUND"}'
        exit
    }

    $children = [Win32Helper]::GetAllChildWindows($parent)
    
    # CRITICAL / DO NOT REMOVE:
    # 1. EDIT kontrol sayısına göre sekme durumunu tespit et (<= 40 vs > 40)
    # "Kasko Teminat Bilgileri" sekmesine tıklanmamışsa EDIT sayısı <= 40 (INSTANCE: 46), tıklanmışsa > 40 (INSTANCE: 5) olur.
    $editCount = 0
    $winBClass = "WindowsForms10.Window.b.app.0.fb11c8_r6_ad1"
    
    foreach ($hWnd in $children) {
        $cls = [Win32Helper]::GetClass($hWnd)
        if ($cls -like "WindowsForms10.EDIT.app.0.*") {
            $editCount++
        }
        if ($cls -like "WindowsForms10.Window.b.app.0.*") {
            $winBClass = $cls
        }
    }

    # 2. Sekme durumuna göre EGM Sorgula butonunun INSTANCE numarasını belirle
    # Kasko Teminat Bilgileri sekmesine tıklanmamışsa (<= 40) INSTANCE 46, tıklanmışsa (> 40) INSTANCE 5
    $targetInstances = @()
    if ($editCount -le 40) {
        $targetInstances = @(46, 44, 5)
    } else {
        $targetInstances = @(5, 46, 44)
    }

    $clicked = $false
    try {
        $null = Register-AutoIt
        $autoit = New-Object -ComObject "AutoItX3.Control"
        $null = $autoit.Opt("WinTitleMatchMode", 2)
        
        foreach ($inst in $targetInstances) {
            $locator1 = "[CLASS:$winBClass; INSTANCE:$inst]"
            $res = $autoit.ControlClick("Sorgulama Ekran", "", $locator1)
            if ($res -eq 1) {
                $clicked = $true
                break
            }
            
            $locator2 = "[CLASS:WindowsForms10.Window.b.app.0.fb11c8_r6_ad1; INSTANCE:$inst]"
            $res = $autoit.ControlClick("Sorgulama Ekran", "", $locator2)
            if ($res -eq 1) {
                $clicked = $true
                break
            }
        }
    } catch {}

    # 3. Fallback: Eğer AutoIt ile tıklanamadıysa UiaClicker kullan
    if (-not $clicked) {
        $clickerExePath = "$env:TEMP\UiaClicker.exe"
        if (Test-Path $clickerExePath) {
            & $clickerExePath "Egm Sorgula" "Sorgulama Ekran" | Out-Null
            $clicked = $true
        }
    }

    Write-Output "{\`"success\`":true,\`"editCount\`":$editCount,\`"clicked\`":$clicked}"
} catch {
    Write-Output "{\`"success\`":false,\`"error\`":\`"$_\`"}"
}

