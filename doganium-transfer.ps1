param(
    [string]$targetPlaka,
    [string]$targetSeri,
    [string]$targetTc
)

# ============================================================================
# CRITICAL / DO NOT MODIFY WITHOUT EXPLICIT USER APPROVAL
# AGENTS.md PROTOCOL (RULE #4 & #7): doganium-transfer.ps1 içerisindeki editCount, INSTANCE
# tespit, Win32, AutoIt ve UIA fallback mantıkları dondurulmuştur. Değişiklik öncesi kullanıcı onayı ZORUNLUDUR.
# ============================================================================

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

# Check elevation
$isElevated = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isElevated) {
    $doganiumProc = Get-Process Doganium.FormUI -ErrorAction SilentlyContinue
    if ($doganiumProc) {
        Write-Output '{"success":false,"error":"NOT_ELEVATED"}'
        exit
    }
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

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, StringBuilder lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    public const uint WM_GETTEXT = 0x000D;
    public const int SW_RESTORE = 9;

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

    public static string GetClass(IntPtr hWnd) {
        var sb = new StringBuilder(256);
        GetClassName(hWnd, sb, 256);
        return sb.ToString();
    }

    public static string GetText(IntPtr hWnd) {
        var sb = new StringBuilder(4096);
        SendMessage(hWnd, WM_GETTEXT, (IntPtr)4096, sb);
        return sb.ToString();
    }

    public static List<IntPtr> GetTopWindows() {
        var result = new List<IntPtr>();
        EnumWindows(new EnumWindowsProc((hWnd, lParam) => {
            result.Add(hWnd);
            return true;
        }), IntPtr.Zero);
        return result;
    }
}
"@

Add-Type -TypeDefinition $code -Language CSharp -ErrorAction SilentlyContinue

$null = Register-AutoIt

# Initialize AutoIt COM Control
try {
    $autoit = New-Object -ComObject "AutoItX3.Control"
    $null = $autoit.Opt("WinTitleMatchMode", 2)
} catch {
    Write-Output '{"success":false,"error":"AUTOIT_NOT_AVAILABLE"}'
    exit
}

# --- 1. Find Doganium Windows (Do not activate yet) ---
$parent = [Win32Helper]::FindWindowContaining("Sorgulama Ekran")
if ($parent -eq [IntPtr]::Zero) {
    Write-Output '{"success":false,"error":"DOGANIUM_NOT_FOUND"}'
    exit
}

$winTitle = "Sorgulama Ekran"
$parentTitle = "Veri Y"

# Capture baseline windows for the Doganium process to exclude them from preloader detection
$global:baselinePreloaders = @{}
$topWindows = [Win32Helper]::GetTopWindows()
foreach ($hwnd in $topWindows) {
    if ([Win32Helper]::IsWindowVisible($hwnd)) {
        $cls = [Win32Helper]::GetClass($hwnd)
        if ($cls -like "WindowsForms10.Window.0.app.0.*") {
            $global:baselinePreloaders[$hwnd.ToString()] = $true
        }
    }
}
[Console]::Error.WriteLine("Captured $($global:baselinePreloaders.Count) baseline preloader-class windows.")


# --- Helper Function for UI Automation + AutoIt Hybrid Click ---
# --- Compile/Locate UIA Clicker Binary ---
# --- Compile/Locate UIA Clicker Binary ---
$clickerExePath = Join-Path $env:TEMP "UiaClicker_v7.exe"
if (-not (Test-Path $clickerExePath)) {
    $csharpSource = @"
using System;
using System.Windows.Automation;
using System.Threading;
using System.Runtime.InteropServices;
using System.Text;

public class Program {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    public const int SW_RESTORE = 9;

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int x, int y);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("gdi32.dll")]
    public static extern int GetDeviceCaps(IntPtr hdc, int nIndex);

    [DllImport("user32.dll")]
    public static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    public const int LOGPIXELSX = 88;
    public const int LOGPIXELSY = 90;

    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;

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

    public static void GetDpiScale(out float scaleX, out float scaleY) {
        IntPtr hdc = GetDC(IntPtr.Zero);
        int dpiX = GetDeviceCaps(hdc, LOGPIXELSX);
        int dpiY = GetDeviceCaps(hdc, LOGPIXELSY);
        ReleaseDC(IntPtr.Zero, hdc);
        scaleX = (float)dpiX / 96.0f;
        scaleY = (float)dpiY / 96.0f;
    }

    [STAThread]
    public static int Main(string[] args) {
        // Enable DPI awareness first to ensure coordinates are accurate
        try { SetProcessDPIAware(); } catch {}

        if (args.Length == 0) {
            Console.WriteLine("Error: Button name argument missing.");
            return 1;
        }
        string targetButtonName = args[0];
        string mainAppTitlePart = args.Length > 1 ? args[1] : "Doğanium Veri Yönetim Sistemi";
        
        Console.WriteLine("UiaClicker: Starting search for button '{0}'...", targetButtonName);
        
        try {
            AutomationElement targetWindow = null;
            
            // Step 1: Find active "Sorgulama Ekranı" child window handle first
            IntPtr hwnd = FindWindowContaining("Sorgulama Ekran");
            if (hwnd == IntPtr.Zero) {
                // Fallback to main MDI Parent window
                hwnd = FindWindowContaining(mainAppTitlePart);
            }
            
            if (hwnd != IntPtr.Zero) {
                targetWindow = AutomationElement.FromHandle(hwnd);
                Console.WriteLine("Target Window found by HWND (0x{0:X}): '{1}'", hwnd.ToInt64(), targetWindow.Current.Name);
            }
            
            if (targetWindow == null) {
                Console.WriteLine("Error: Target window not found.");
                return 2;
            }

            // Restore window if minimized
            if (IsIconic(hwnd)) {
                ShowWindow(hwnd, SW_RESTORE);
                Thread.Sleep(150);
            }

            // Capture current active foreground window
            IntPtr originalForeground = GetForegroundWindow();

            // Bring window to foreground using the target window handle
            bool fg = SetForegroundWindow(hwnd);
            Console.WriteLine("SetForegroundWindow returned: {0}", fg);
            Thread.Sleep(50); // Wait for focus switch
            
            // Search button inside the target window (Sorgulama Ekranı or main)
            Condition cond = new PropertyCondition(AutomationElement.NameProperty, targetButtonName);
            AutomationElement btn = targetWindow.FindFirst(TreeScope.Descendants, cond);
            
            if (btn == null) {
                Console.WriteLine("Button '{0}' not found with exact match. Trying contains search...", targetButtonName);
                AutomationElementCollection all = targetWindow.FindAll(TreeScope.Descendants, Condition.TrueCondition);
                foreach (AutomationElement item in all) {
                    try {
                        string itemName = item.Current.Name;
                        if (itemName.ToLower().Contains(targetButtonName.ToLower())) {
                            btn = item;
                            Console.WriteLine("Found button via contains: '{0}' (ControlType: {1})", itemName, item.Current.ControlType.ProgrammaticName);
                            break;
                        }
                    } catch {}
                }
            }
            
            if (btn == null) {
                Console.WriteLine("Error: Button '{0}' not found in target window.", targetButtonName);
                return 3;
            }
            
            Console.WriteLine("Button Element Details:");
            Console.WriteLine("  Name: '{0}'", btn.Current.Name);
            Console.WriteLine("  ControlType: {0}", btn.Current.ControlType.ProgrammaticName);
            Console.WriteLine("  AutomationId: '{0}'", btn.Current.AutomationId);
            Console.WriteLine("  NativeWindowHandle: {0} (0x{1})", btn.Current.NativeWindowHandle, btn.Current.NativeWindowHandle.ToString("X"));
            
            System.Windows.Rect rect = btn.Current.BoundingRectangle;
            Console.WriteLine("  BoundingRectangle: Left={0}, Top={1}, Width={2}, Height={3}", rect.Left, rect.Top, rect.Width, rect.Height);

            // SetFocus omitted for speed (physical click handles activation)

            // Path 1: Try Invoke Pattern (Skip for QRCode label)
            object patternObj;
            if (!targetButtonName.Equals("QRCode", StringComparison.OrdinalIgnoreCase) && btn.TryGetCurrentPattern(InvokePattern.Pattern, out patternObj)) {
                InvokePattern ip = (InvokePattern)patternObj;
                Console.WriteLine("  Method: Trying InvokePattern...");
                ip.Invoke();
                if (originalForeground != IntPtr.Zero && originalForeground != hwnd) {
                    SetForegroundWindow(originalForeground);
                }
                Console.WriteLine("Success: Clicked via InvokePattern.");
                return 0;
            }
            
            // Path 2: Try Toggle Pattern (Skip for QRCode label)
            if (!targetButtonName.Equals("QRCode", StringComparison.OrdinalIgnoreCase) && btn.TryGetCurrentPattern(TogglePattern.Pattern, out patternObj)) {
                TogglePattern tp = (TogglePattern)patternObj;
                Console.WriteLine("  Method: Trying TogglePattern...");
                tp.Toggle();
                if (originalForeground != IntPtr.Zero && originalForeground != hwnd) {
                    SetForegroundWindow(originalForeground);
                }
                Console.WriteLine("Success: Clicked via TogglePattern.");
                return 0;
            }
            
            // Path 3: Try Coordinate Click (Primary fallback for custom Pane buttons)
            if (rect != System.Windows.Rect.Empty && rect.Width > 0 && rect.Height > 0) {
                int cx = (int)(rect.Left + rect.Width / 2);
                int cy = (int)(rect.Top + rect.Height / 2);

                if (targetButtonName.Equals("QRCode", StringComparison.OrdinalIgnoreCase)) {
                    // Special case: "QRCode" is the text label directly below the actual button.
                    // The actual button is at 38x34 size and sits exactly above it.
                    cy = (int)(rect.Top - 25);
                    Console.WriteLine("  Special Case 'QRCode': Adjusted Y from {0} to {1} (above label Top)", rect.Top + rect.Height/2, cy);
                }
                
                Console.WriteLine("  Method: Trying Physical Coordinate Click (Instant Jump-Click-Back)...");
                Console.WriteLine("  Target Physical Coords: {0}, {1}", cx, cy);

                POINT oldPos;
                GetCursorPos(out oldPos);

                // Instant move, click (30ms hold), and restore
                bool moveOk = SetCursorPos(cx, cy);
                mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
                Thread.Sleep(30);
                mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
                SetCursorPos(oldPos.X, oldPos.Y);
                
                // Restore original foreground window instantly so user isn't interrupted
                if (originalForeground != IntPtr.Zero && originalForeground != hwnd) {
                    SetForegroundWindow(originalForeground);
                }
                
                Console.WriteLine("Success: Click simulated at physical {0}, {1} (Move status: {2}). Cursor restored to {3}, {4}.", cx, cy, moveOk, oldPos.X, oldPos.Y);
                return 0;
            }
            
            Console.WriteLine("Error: All click methods failed. Button doesn't support patterns and has no coordinates.");
            return 4;
        } catch (Exception ex) {
            Console.WriteLine("Exception: " + ex.Message);
            Console.WriteLine(ex.StackTrace);
            return 99;
        }
    }
}
"@
    try {
        $srcPath = Join-Path $env:TEMP "UiaClicker.cs"
        Set-Content -Path $srcPath -Value $csharpSource -Encoding UTF8
        
        $cscPath = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
        if (-not (Test-Path $cscPath)) {
            $cscPath = "$env:SystemRoot\Microsoft.NET\Framework\v4.0.30319\csc.exe"
        }
        
        $wpfPath = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\WPF"
        if (-not (Test-Path $wpfPath)) {
            $wpfPath = "$env:SystemRoot\Microsoft.NET\Framework\v4.0.30319\WPF"
        }
        
        & $cscPath /target:exe /out:$clickerExePath /lib:$wpfPath /reference:UIAutomationClient.dll,UIAutomationTypes.dll,WindowsBase.dll $srcPath | Out-Null
        Remove-Item -Path $srcPath -ErrorAction SilentlyContinue
    } catch {}
}

function Get-DoganiumControlHwnd {
    param(
        [string]$buttonName
    )
    try {
        $hwnd = $parent
        if ($hwnd -eq [IntPtr]::Zero) {
            $hwnd = [Win32Helper]::FindWindowContaining("Sorgulama Ekran")
        }
        if ($hwnd -eq [IntPtr]::Zero) {
            $hwnd = [Win32Helper]::FindWindowContaining("Veri Y")
        }
        if ($hwnd -eq [IntPtr]::Zero) {
            return [IntPtr]::Zero
        }

        $aeParent = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
        if ($null -eq $aeParent) {
            return [IntPtr]::Zero
        }

        # Search by exact name first
        $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $buttonName)
        $aeBtn = $aeParent.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)

        # Fallback to contains search
        if ($null -eq $aeBtn) {
            $all = $aeParent.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
            foreach ($item in $all) {
                try {
                    $name = $item.Current.Name
                    if ($name -and $name.ToLower().Contains($buttonName.ToLower())) {
                        $aeBtn = $item
                        break
                    }
                } catch {}
            }
        }

        # SPECIAL CASE: QRCode button is actually a sibling control situated right above the "QRCode" label
        if ($aeBtn -ne $null -and $buttonName -eq "QRCode") {
            [Console]::Error.WriteLine("Resolving parent and siblings for QRCode label to find actual button...")
            $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
            $parentEl = $walker.GetParent($aeBtn)
            if ($parentEl) {
                $sibling = $walker.GetFirstChild($parentEl)
                $labelRect = $aeBtn.Current.BoundingRectangle
                while ($sibling) {
                    $sibHwnd = $sibling.Current.NativeWindowHandle
                    if ($sibHwnd -ne $aeBtn.Current.NativeWindowHandle) {
                        $sibRect = $sibling.Current.BoundingRectangle
                        $dx = [Math]::Abs($sibRect.Left - $labelRect.Left)
                        $dy = $labelRect.Top - $sibRect.Bottom
                        if ($dx -lt 15 -and $dy -ge -5 -and $dy -lt 20) {
                            [Console]::Error.WriteLine("Found actual QRCode button sibling! HWND: $sibHwnd")
                            return [IntPtr]$sibHwnd
                        }
                    }
                    $sibling = $walker.GetNextSibling($sibling)
                }
            }
        }

        if ($aeBtn -ne $null) {
            return [IntPtr]$aeBtn.Current.NativeWindowHandle
        }
    } catch {
        [Console]::Error.WriteLine("Error resolving control handle for '$buttonName': $_")
    }
    return [IntPtr]::Zero
}

function Get-DoganiumPreloader {
    # Get all top-level windows
    $topWindows = [Win32Helper]::GetTopWindows()
    foreach ($hwnd in $topWindows) {
        if ([Win32Helper]::IsWindowVisible($hwnd)) {
            $cls = [Win32Helper]::GetClass($hwnd)
            $title = [Win32Helper]::GetText($hwnd)
            # Match DevExpress Wait Form: visible, class starts with WindowsForms10.Window.0.app.0., title is empty/wait, AND NOT IN BASELINE
            if ($cls -like "WindowsForms10.Window.0.app.0.*" -and ($title.Trim() -eq "" -or $title -like "*Bekle*" -or $title -like "*Lütfen*")) {
                if (-not $global:baselinePreloaders.ContainsKey($hwnd.ToString())) {
                    return $hwnd
                }
            }
        }
    }
    return [IntPtr]::Zero
}

function Click-DoganiumButton {
    param(
        [string]$buttonName,
        [string]$fallbackLocator,
        [switch]$forceControlClick
    )
    
    # Layer 1: Try dynamic handle lookup + background ControlClick
    $targetHwnd = Get-DoganiumControlHwnd -buttonName $buttonName
    if ($targetHwnd -ne [IntPtr]::Zero) {
        [Console]::Error.WriteLine("Resolved HWND for '$buttonName': $targetHwnd")
        # Try ControlClick using the HWND handle
        $res = $autoit.ControlClick($winTitle, "", $targetHwnd)
        if ($res -eq 1) {
            [Console]::Error.WriteLine("ControlClick (dynamic HWND) succeeded for $buttonName")
            return $true
        }
    }
    
    # Layer 2: Fallback to AutoIt ControlClick with hardcoded locator
    [Console]::Error.WriteLine("Dynamic HWND click failed or not found. Trying fallback locator: $fallbackLocator")
    $res = $autoit.ControlClick($winTitle, "", $fallbackLocator)
    if ($res -eq 1) {
        [Console]::Error.WriteLine("ControlClick (fallback locator) succeeded for $buttonName")
        return $true
    }
    
    # Layer 3: Fallback to compiled UiaClicker binary if ControlClick fails
    if (-not $forceControlClick -and (Test-Path $clickerExePath)) {
        [Console]::Error.WriteLine("ControlClick failed. Falling back to UiaClicker for $buttonName")
        $output = & $clickerExePath $buttonName "Doğanium Veri" 2>&1
        $logMsg = "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] Button: $buttonName`nOutput:`n$output`n--------------------------------`n"
        $logMsg | Out-File -FilePath "$env:TEMP\UiaClicker.log" -Append -Encoding UTF8
        [Console]::Error.WriteLine("UiaClicker: $buttonName -> ExitCode=$LASTEXITCODE`n$output")
        if ($LASTEXITCODE -eq 0) {
            return $true
        }
    }
    
    return $false
}

# --- Helper to get controls, instances and text values in one go ---
function Get-DoğanşumInputs {
    $children = [Win32Helper]::GetAllChildWindows($parent)
    $classGroups = @{}
    foreach ($hWnd in $children) {
        $cls = [Win32Helper]::GetClass($hWnd)
        if ($cls -like "WindowsForms10.EDIT.app.0.*") {
            if (-not $classGroups.ContainsKey($cls)) {
                $classGroups[$cls] = [System.Collections.Generic.List[IntPtr]]::new()
            }
            $classGroups[$cls].Add($hWnd)
        }
    }

    $candidateClasses = @(
        "WindowsForms10.EDIT.app.0.fb11c8_r7_ad1",
        "WindowsForms10.EDIT.app.0.338574f_r8_ad1",
        "WindowsForms10.EDIT.app.0.338574f_r7_ad1"
    )

    $activeClass = $null
    foreach ($cls in $candidateClasses) {
        if ($classGroups.ContainsKey($cls) -and $classGroups[$cls].Count -ge 28) {
            $activeClass = $cls
            break
        }
    }

    if (-not $activeClass) {
        $best = $null
        $bestCount = 0
        foreach ($kvp in $classGroups.GetEnumerator()) {
            if ($kvp.Value.Count -gt $bestCount) {
                $bestCount = $kvp.Value.Count
                $best = $kvp.Key
            }
        }
        $activeClass = $best
    }

    if (-not $activeClass) {
        return $null
    }

    $localControls = $classGroups[$activeClass]
    
    $readText = {
        param([int]$instance)
        $idx = $instance - 1
        if ($idx -ge 0 -and $idx -lt $localControls.Count) {
            return [Win32Helper]::GetText($localControls[$idx])
        }
        return ""
    }

    if ($localControls.Count -le 40) {
        $localInstances = @(14, 15, 12, 13, 3, 5, 9, 11, 6, 21, 10, 7, 4, 20, 19, 1, 1, 1, 1, 1)
    } else {
        $localInstances = @(29, 30, 27, 28, 18, 20, 24, 26, 21, 36, 25, 22, 19, 35, 34, 10, 46, 39, 50, 43)
        $tcVal = &$readText $localInstances[0]
        if ($tcVal.Length -gt 0 -and $tcVal.Length -lt 10) {
            $localInstances = @(28, 29, 27, 30, 18, 20, 24, 26, 21, 36, 25, 22, 19, 35, 34, 10, 46, 39, 50, 43)
        }
    }

    $tcVal = &$readText $localInstances[0]
    $plakaVal = &$readText $localInstances[1]
    $seriVal = &$readText $localInstances[2]

    return [ordered]@{
        controls  = $localControls
        instances = $localInstances
        tc        = $tcVal
        plaka     = $plakaVal
        seri      = $seriVal
        activeClass = $activeClass
    }
}

# --- 2. Read inputs first to see if they already match or are empty ---
$inputs = Get-DoğanşumInputs
if ($null -eq $inputs) {
    Write-Output '{"success":false,"error":"EDIT_CONTROLS_NOT_FOUND"}'
    exit
}

$screenTc      = $inputs.tc
$screenPlaka   = $inputs.plaka
$screenSeri    = $inputs.seri
$controls      = $inputs.controls
$instances     = $inputs.instances
$activeClass   = $inputs.activeClass

function Get-ByInstance([int]$instance) {
    $idx = $instance - 1
    if ($idx -ge 0 -and $idx -lt $controls.Count) {
        return [Win32Helper]::GetText($controls[$idx])
    }
    return ""
}

function Trigger-TcTab {
    $tcLocator = "[CLASS:$activeClass; INSTANCE:$($instances[0])]"
    $plakaLocator = "[CLASS:$activeClass; INSTANCE:$($instances[1])]"
    
    [Console]::Error.WriteLine("Triggering focus transition on TC to fetch birth date...")
    
    # Temporarily bring Doğanium window to the foreground to trigger the .NET Validating/Leave focus events
    $originalForeground = [Win32Helper]::GetForegroundWindow()
    $doganiumParent = [Win32Helper]::FindWindowContaining("Sorgulama Ekran")
    if ($doganiumParent -eq [IntPtr]::Zero) {
        $doganiumParent = [Win32Helper]::FindWindowContaining("Veri Y")
    }
    
    if ($doganiumParent -ne [IntPtr]::Zero) {
        [Console]::Error.WriteLine("Activating Doganium parent window for focus validation...")
        if ([Win32Helper]::IsIconic($doganiumParent)) {
            [void][Win32Helper]::ShowWindow($doganiumParent, 9) # SW_RESTORE
            Start-Sleep -Milliseconds 150
        }
        [void][Win32Helper]::SetForegroundWindow($doganiumParent)
        Start-Sleep -Milliseconds 250
    }
    
    # Click and focus TC
    $null = $autoit.ControlClick($winTitle, "", $tcLocator)
    Start-Sleep -Milliseconds 200
    $null = $autoit.ControlFocus($winTitle, "", $tcLocator)
    Start-Sleep -Milliseconds 200
    
    # Focus and click Plaka to trigger Leave/Validating on TC
    $null = $autoit.ControlFocus($winTitle, "", $plakaLocator)
    Start-Sleep -Milliseconds 200
    $null = $autoit.ControlClick($winTitle, "", $plakaLocator)
    Start-Sleep -Milliseconds 200
    
    # Send Tab as fallback
    $null = $autoit.ControlSend($winTitle, "", $tcLocator, "{TAB}")
    
    # Wait for the birth date (Doğum Tarihi) field to be populated
    [Console]::Error.WriteLine("Waiting for Birth Date control to be populated...")
    for ($i = 0; $i -lt 15; $i++) {
        Start-Sleep -Milliseconds 200
        $dob = Get-ByInstance $instances[3]
        if ($dob.Trim().Length -gt 5) {
            [Console]::Error.WriteLine("Birth Date populated successfully: $dob")
            break
        }
    }
    
    # Restore the original foreground window
    if ($originalForeground -ne [IntPtr]::Zero -and $originalForeground -ne $doganiumParent) {
        [void][Win32Helper]::SetForegroundWindow($originalForeground)
    }
}

$shouldActivateWindow = $true

# Clean up target values to match exactly
$cleanTargetPlaka = ($targetPlaka -replace '[^a-zA-Z0-9]', '').ToLower()
$cleanTargetTc = ($targetTc -replace '[^0-9]', '')
$cleanTargetSeri = ($targetSeri -replace '[^a-zA-Z0-9]', '').ToLower()

$cleanScreenPlaka = ($screenPlaka -replace '[^a-zA-Z0-9]', '').ToLower()
$cleanScreenTc = ($screenTc -replace '[^0-9]', '')
$cleanScreenSeri = ($screenSeri -replace '[^a-zA-Z0-9]', '').ToLower()

$isAlreadyEqual = ($cleanScreenTc -eq $cleanTargetTc -and $cleanScreenPlaka -eq $cleanTargetPlaka -and $cleanScreenSeri -eq $cleanTargetSeri)
$isTcAndPlakaEqualButSeriDifferent = ($cleanScreenTc -eq $cleanTargetTc -and $cleanScreenPlaka -eq $cleanTargetPlaka -and $cleanScreenSeri -ne $cleanTargetSeri)
$isAlreadyEmpty = ($screenTc.Trim() -eq "" -and $screenPlaka.Trim() -eq "" -and $screenSeri.Trim() -eq "")

if ($isAlreadyEqual) {
    [Console]::Error.WriteLine("Doğanium inputs already match target data exactly. Returning current data without bringing app to foreground.")
    $loadedMotor = Get-ByInstance $instances[10]
    $loadedSasi  = Get-ByInstance $instances[11]
    
    $result = [ordered]@{
        success     = $true
        egmSuccess  = ($loadedSasi.Length -gt 5 -and $loadedMotor.Length -gt 5)
        tc          = $screenTc
        plaka       = $screenPlaka
        belgeNo     = $screenSeri
        motorNo     = $loadedMotor
        sasiNo      = $loadedSasi
    }
    Write-Output ($result | ConvertTo-Json -Compress)
    exit
} elseif ($isTcAndPlakaEqualButSeriDifferent) {
    [Console]::Error.WriteLine("Doğanium TC and Plaka match, but Document Number is different. Writing Document Number only...")
    $shouldActivateWindow = $false
    $seriLocator = "[CLASS:$activeClass; INSTANCE:$($instances[2])]"
    $null = $autoit.ControlSetText($winTitle, "", $seriLocator, $targetSeri)
    Start-Sleep -Milliseconds 200
    
    # Trigger focus transition on TC to fetch birth date if empty
    $dob = Get-ByInstance $instances[3]
    if (($dob -replace '[^0-9]', '') -eq "") {
        Trigger-TcTab
        # Re-check to avoid clicking EGM query with an empty DOB which pops up a modal error
        $dob = Get-ByInstance $instances[3]
        if (($dob -replace '[^0-9]', '') -eq "") {
            Write-Output '{"success":false,"error":"BIRTH_DATE_NOT_LOADED"}'
            exit
        }
    }
    
    # Refresh/update screen variables
    $screenSeri = Get-ByInstance $instances[2]
    $cleanScreenSeri = ($screenSeri -replace '[^a-zA-Z0-9]', '').ToLower()
} else {
    # If not already empty, click "Yeni Teklif Al" to clear the screen
    if (-not $isAlreadyEmpty) {
        [Console]::Error.WriteLine("Doğanium inputs have different existing data. Triggering 'Yeni Teklif Al'...")
        $clicked = Click-DoganiumButton -buttonName "Yeni Teklif Al" -fallbackLocator "[CLASS:WindowsForms10.Window.b.app.0.fb11c8_r6_ad1; INSTANCE:88]"
        if (-not $clicked) {
            Write-Output '{"success":false,"error":"CLICK_YENI_TEKLIF_AL_FAILED"}'
            exit
        }

        # Wait for preloader to disappear
        [Console]::Error.WriteLine("Waiting for preloader to appear...")
        $preloaderHwnd = [IntPtr]::Zero
        for ($i = 0; $i -lt 15; $i++) {
            Start-Sleep -Milliseconds 100
            $preloaderHwnd = Get-DoganiumPreloader
            if ($preloaderHwnd -ne [IntPtr]::Zero) {
                [Console]::Error.WriteLine("Preloader appeared (HWND: $preloaderHwnd).")
                break
            }
        }

        $preloaderDisappeared = $false
        if ($preloaderHwnd -ne [IntPtr]::Zero) {
            [Console]::Error.WriteLine("Waiting for preloader to disappear...")
            for ($i = 0; $i -lt 40; $i++) {
                Start-Sleep -Milliseconds 150
                $currentPreloader = Get-DoganiumPreloader
                if ($currentPreloader -eq [IntPtr]::Zero) {
                    [Console]::Error.WriteLine("Preloader disappeared successfully.")
                    $preloaderDisappeared = $true
                    break
                }
            }
        } else {
            # Fallback to general safety delay if no preloader window was captured
            [Console]::Error.WriteLine("No preloader detected. Proceeding with safety delay.")
            Start-Sleep -Milliseconds 1000
            $preloaderDisappeared = $true
        }

        # Add a short safety delay to let the UI settle and ensure textboxes are completely cleared
        Start-Sleep -Milliseconds 400

        if (-not $preloaderDisappeared) {
            Write-Output '{"success":false,"error":"PRELOADER_TIMEOUT"}'
            exit
        }
    } else {
        [Console]::Error.WriteLine("Doğanium inputs are already empty. Skipping 'Yeni Teklif Al' and preloader wait.")
    }

    # Now, write T.C., trigger birth date, write Plaka and Seri directly (no QRCode clipboard paste)
    $tcLocator = "[CLASS:$activeClass; INSTANCE:$($instances[0])]"
    $plakaLocator = "[CLASS:$activeClass; INSTANCE:$($instances[1])]"
    $seriLocator = "[CLASS:$activeClass; INSTANCE:$($instances[2])]"

    [Console]::Error.WriteLine("Writing TC to field...")
    $null = $autoit.ControlSetText($winTitle, "", $tcLocator, $targetTc)
    Start-Sleep -Milliseconds 200

    # Trigger focus transition on TC to fetch birth date if empty
    $dob = Get-ByInstance $instances[3]
    if (($dob -replace '[^0-9]', '') -eq "") {
        Trigger-TcTab
    }

    [Console]::Error.WriteLine("Writing Plaka and Seri to fields...")
    $null = $autoit.ControlSetText($winTitle, "", $plakaLocator, $targetPlaka)
    Start-Sleep -Milliseconds 200
    $null = $autoit.ControlSetText($winTitle, "", $seriLocator, $targetSeri)
    Start-Sleep -Milliseconds 200

    # Update screen variables for verification
    $inputs = Get-DoğanşumInputs
    if ($null -ne $inputs) {
        $screenTc      = $inputs.tc
        $screenPlaka   = $inputs.plaka
        $screenSeri    = $inputs.seri
        $cleanScreenPlaka = ($screenPlaka -replace '[^a-zA-Z0-9]', '').ToLower()
        $cleanScreenTc = ($screenTc -replace '[^0-9]', '')
        $cleanScreenSeri = ($screenSeri -replace '[^a-zA-Z0-9]', '').ToLower()
    }
}

# Verification logic
if ($cleanScreenPlaka -ne $cleanTargetPlaka -or $cleanScreenTc -ne $cleanTargetTc -or $cleanScreenSeri -ne $cleanTargetSeri) {
    $errDetail = "Ekrandaki Veri: Plaka='$screenPlaka', TC='$screenTc', Seri='$screenSeri' | Hedef: Plaka='$targetPlaka', TC='$targetTc', Seri='$targetSeri'"
    Write-Output ("{`"success`":false,`"error`":`"DATA_MISMATCH`",`"details`":`"" + $errDetail + "`"}")
    exit
}

# --- 6. Click "EGM Sorgulama" (Egm Sorgula) button if DOB is populated ---
$dob = Get-ByInstance $instances[3]
$egmSuccess = $false
$loadedSasi = ""
$loadedMotor = ""

if (($dob -replace '[^0-9]', '') -ne "") {
    [Console]::Error.WriteLine("Birth date found ($dob). Triggering EGM query...")
    $clicked = Click-DoganiumButton -buttonName "Egm Sorgula" -fallbackLocator "[CLASS:WindowsForms10.Window.b.app.0.fb11c8_r6_ad1; INSTANCE:5]" -forceControlClick:(-not $shouldActivateWindow)
    if (-not $clicked) {
        Write-Output '{"success":false,"error":"CLICK_EGM_SORGULAMA_FAILED"}'
        exit
    }

    # --- 7. Poll and verify motor & chassis numbers are loaded ---
    for ($i = 0; $i -lt 15; $i++) {
        Start-Sleep -Seconds 1
        $loadedMotor = Get-ByInstance $instances[10]
        $loadedSasi  = Get-ByInstance $instances[11]
        if ($loadedSasi.Length -gt 5 -and $loadedMotor.Length -gt 5) {
            $egmSuccess = $true
            break
        }
    }

    # --- 7.5 Re-verify 3 info fields match target data after EGM query ---
    $finalTc = Get-ByInstance $instances[0]
    $finalPlaka = Get-ByInstance $instances[1]
    $finalSeri = Get-ByInstance $instances[2]

    $cleanFinalTc = ($finalTc -replace '[^0-9]', '')
    $cleanFinalPlaka = ($finalPlaka -replace '[^a-zA-Z0-9]', '').ToLower()
    $cleanFinalSeri = ($finalSeri -replace '[^a-zA-Z0-9]', '').ToLower()

    if ($cleanFinalTc -ne $cleanTargetTc -or $cleanFinalPlaka -ne $cleanTargetPlaka -or $cleanFinalSeri -ne $cleanTargetSeri) {
        $errDetail = "EGM Sorgu Sonrası Veri Uyuşmazlığı: Plaka='$finalPlaka', TC='$finalTc', Seri='$finalSeri' | Hedef: Plaka='$targetPlaka', TC='$targetTc', Seri='$targetSeri'"
        Write-Output ("{`"success`":false,`"error`":`"DATA_MISMATCH_POST_EGM`",`"details`":`"" + $errDetail + "`"}")
        exit
    }
} else {
    # GELECEKTE YAPILACAK: Eğer doğum tarihi boş gelirse, kendi yerel veritabanımızdan veya sistemimizden
    # doğum tarihini çekip buraya yazacağız. Şimdilik boşsa EGM sorgusunu atlıyoruz ki hata vermesin.
    [Console]::Error.WriteLine("Birth date is empty. Skipping EGM Query to prevent application error.")
}

# --- 8. Bring Doganium to foreground at the very end when all work is finished ---
if ($shouldActivateWindow) {
    $exists = $autoit.WinExists($parentTitle, "")
    if ($exists -ne 0) {
        $null = $autoit.WinActivate($parentTitle)
    }
    $null = $autoit.WinActivate($winTitle)
}

$result = [ordered]@{
    success     = $true
    egmSuccess  = $egmSuccess
    tc          = $screenTc
    plaka       = $screenPlaka
    belgeNo     = $screenSeri
    motorNo     = $loadedMotor
    sasiNo      = $loadedSasi
}

Write-Output ($result | ConvertTo-Json -Compress)

