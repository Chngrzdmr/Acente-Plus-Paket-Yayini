param(
    [string]$appType,
    [string]$locator,
    [int]$methodIndex
)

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

# Load UI Automation Assemblies with failsafe fallback
if (-not ([System.Management.Automation.PSTypeName]'System.Windows.Automation.AutomationElement').Type) {
    try {
        Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop
        Add-Type -AssemblyName UIAutomationTypes -ErrorAction Stop
    } catch {
        $wpfPath = "$env:windir\Microsoft.NET\Framework\v4.0.30319\WPF"
        if ([IntPtr]::Size -eq 8) { $wpfPath = "$env:windir\Microsoft.NET\Framework64\v4.0.30319\WPF" }
        if (Test-Path "$wpfPath\UIAutomationTypes.dll") { [void][System.Reflection.Assembly]::LoadFile("$wpfPath\UIAutomationTypes.dll") }
        if (Test-Path "$wpfPath\UIAutomationClient.dll") { [void][System.Reflection.Assembly]::LoadFile("$wpfPath\UIAutomationClient.dll") }
    }
}

Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.Drawing -ErrorAction SilentlyContinue

$code = @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
using System.Threading;

public class Win32Helper {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr hwndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")]
    public static extern IntPtr GetParent(IntPtr hWnd);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern IntPtr GetDC(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
    [DllImport("gdi32.dll")]
    public static extern int GetDeviceCaps(IntPtr hdc, int nIndex);

    public const int LOGPIXELSX = 88;
    public const int LOGPIXELSY = 90;

    public const uint WM_MOUSEMOVE     = 0x0200;
    public const uint WM_LBUTTONDOWN   = 0x0201;
    public const uint WM_LBUTTONUP     = 0x0202;

    public static IntPtr FindWindowContaining(string substring) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(new EnumWindowsProc((hWnd, lParam) => {
            var sb = new StringBuilder(512);
            GetWindowText(hWnd, sb, 512);
            if (sb.ToString().IndexOf(substring, StringComparison.OrdinalIgnoreCase) >= 0) {
                found = hWnd;
                return false;
            }
            return true;
        }), IntPtr.Zero);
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

    public static string GetText(IntPtr hWnd) {
        var sb = new StringBuilder(512);
        GetWindowText(hWnd, sb, 512);
        return sb.ToString();
    }

    public static void SendBackgroundClick(IntPtr hWnd, int x, int y) {
        IntPtr lParam = (IntPtr)((y << 16) | (x & 0xFFFF));
        SendMessage(hWnd, WM_MOUSEMOVE, IntPtr.Zero, lParam);
        Thread.Sleep(50);
        SendMessage(hWnd, WM_LBUTTONDOWN, (IntPtr)1, lParam);
        Thread.Sleep(100);
        SendMessage(hWnd, WM_LBUTTONUP, IntPtr.Zero, lParam);
    }

    public static void GetDpiScale(out float scaleX, out float scaleY) {
        IntPtr hdc = GetDC(IntPtr.Zero);
        int dpiX = GetDeviceCaps(hdc, LOGPIXELSX);
        int dpiY = GetDeviceCaps(hdc, LOGPIXELSY);
        ReleaseDC(IntPtr.Zero, hdc);
        scaleX = (float)dpiX / 96.0f;
        scaleY = (float)dpiY / 96.0f;
    }
}
"@

Add-Type -TypeDefinition $code -Language CSharp -ErrorAction SilentlyContinue

$null = Register-AutoIt

try {
    $autoit = New-Object -ComObject "AutoItX3.Control"
} catch {
    Write-Output '{"success":false,"error":"AUTOIT_NOT_AVAILABLE"}'
    exit
}

$null = $autoit.Opt("WinTitleMatchMode", 2)
$winTitle = if ($appType -eq "Potus") { "Potus Sigortac" } else { "Sorgulama Ekran" }

$parent = [Win32Helper]::FindWindowContaining($winTitle)
if ($parent -eq [IntPtr]::Zero) {
    # If Sorgulama Ekran is hidden/minimized, check for main MDI Parent window
    $parent = [Win32Helper]::FindWindowContaining("Veri Y")
}

if ($parent -eq [IntPtr]::Zero) {
    Write-Output '{"success":false,"error":"WINDOW_NOT_FOUND"}'
    exit
}

# 1. Resolve Control Handle dynamically or fallback
$targetHwnd = [IntPtr]::Zero

if ($appType -eq "Doganium" -and ($locator -like "*INSTANCE:88*" -or $locator -eq "")) {
    # Dynamically search by name using UIA
    try {
        $root = [System.Windows.Automation.AutomationElement]::RootElement
        $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
        $mainWindow = $null
        foreach ($w in $windows) {
            $name = $w.Current.Name
            if ($name -like "*Veri*Sistemi*" -or $name -like "*Veri*Y*netim*") {
                $mainWindow = $w
                break
            }
        }
        if ($mainWindow -ne $null) {
            $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, "Yeni Teklif Al")
            $btn = $mainWindow.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
            if ($btn -ne $null) {
                $targetHwnd = [IntPtr]$btn.Current.NativeWindowHandle
            }
        }
    } catch {}
} elseif ($appType -eq "Potus") {
    # Try by Name BtnYeniTeklifAl for Potus
    $parentHex = "0x" + $parent.ToString("X").PadLeft(16, "0")
    $hwndHex = $autoit.ControlGetHandle("[HANDLE:$parentHex]", "", "[NAME:BtnYeniTeklifAl]")
    if ($hwndHex -and $hwndHex -ne "00000000") {
        $targetHwnd = [IntPtr][Convert]::ToInt64($hwndHex, 16)
    }
}

# Fallback to standard AutoIt locator if dynamic find failed or custom locator is provided
if ($targetHwnd -eq [IntPtr]::Zero) {
    $hwndHex = $autoit.ControlGetHandle($winTitle, "", $locator)
    if ($hwndHex -and $hwndHex -ne "00000000") {
        $targetHwnd = [IntPtr][Convert]::ToInt64($hwndHex, 16)
    }
}

if ($targetHwnd -eq [IntPtr]::Zero) {
    Write-Output '{"success":false,"error":"CONTROL_NOT_FOUND"}'
    exit
}

# Activate window
$null = $autoit.WinSetState($winTitle, "", 9) # Restore
$null = $autoit.WinActivate($winTitle)
$null = $autoit.WinWaitActive($winTitle, "", 2)
Start-Sleep -Milliseconds 150

$resStatus = "FAIL"

switch ($methodIndex) {
    1 {
        # Yöntem 1: Arka Plan Tıklaması (ControlClick on handle with center offset)
        $res = $autoit.ControlClick($winTitle, "", $targetHwnd, "left", 1, 78, 18)
        if ($res -eq 1) { $resStatus = "OK" }
    }
    2 {
        # Yöntem 2: Arka Plan Klavye Tetiklemesi (Focus + Enter)
        $focusRes = $autoit.ControlFocus($winTitle, "", $targetHwnd)
        Start-Sleep -Milliseconds 150
        $res = $autoit.ControlSend($winTitle, "", $targetHwnd, "{ENTER}")
        if ($res -eq 1) { $resStatus = "OK" }
    }
    3 {
        # Yöntem 3: Fiziki Fare Tıklaması (DPI-Safe GetWindowRect + MouseClick)
        $scaleX = 1.0
        $scaleY = 1.0
        [Win32Helper]::GetDpiScale([ref]$scaleX, [ref]$scaleY)
        
        $rect = New-Object Win32Helper+RECT
        if ([Win32Helper]::GetWindowRect($targetHwnd, [ref]$rect)) {
            $physCenterX = ($rect.Left + $rect.Right) / 2
            $physCenterY = ($rect.Top + $rect.Bottom) / 2
            
            $logicalX = [int]($physCenterX / $scaleX)
            $logicalY = [int]($physCenterY / $scaleY)
            
            # Move and click
            $null = $autoit.MouseMove($logicalX, $logicalY, 10)
            Start-Sleep -Milliseconds 200
            $res = $autoit.MouseClick("left", $logicalX, $logicalY, 1, 10)
            if ($res -eq 1) { $resStatus = "OK" }
        }
    }
    4 {
        # Yöntem 4: Arka Plan Win32 SendMessage Click (MouseMove + LButtonDown + LButtonUp)
        [Win32Helper]::SendBackgroundClick($targetHwnd, 78, 18)
        $resStatus = "OK"
    }
    5 {
        # Yöntem 5: Arka Plan Parent SendMessage Click (Relative to parent)
        $parentHwnd = [Win32Helper]::GetParent($targetHwnd)
        if ($parentHwnd -ne [IntPtr]::Zero) {
            $rectChild = New-Object Win32Helper+RECT
            $rectParent = New-Object Win32Helper+RECT
            $null = [Win32Helper]::GetWindowRect($targetHwnd, [ref]$rectChild)
            $null = [Win32Helper]::GetWindowRect($parentHwnd, [ref]$rectParent)
            
            $childCenterX = ($rectChild.Left + $rectChild.Right) / 2
            $childCenterY = ($rectChild.Top + $rectChild.Bottom) / 2
            
            $parentX = [int]($childCenterX - $rectParent.Left)
            $parentY = [int]($childCenterY - $rectParent.Top)
            
            [Win32Helper]::SendBackgroundClick($parentHwnd, $parentX, $parentY)
            $resStatus = "OK"
        }
    }
}

$resultObj = [ordered]@{
    success = $true
    result  = $resStatus
}
Write-Output ($resultObj | ConvertTo-Json -Compress)
