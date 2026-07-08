param(
    [string]$exePath,
    [string]$username,
    [string]$password
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

# Initialize AutoIt COM Control
try {
    $autoit = New-Object -ComObject "AutoItX3.Control"
    $null = $autoit.Opt("WinTitleMatchMode", 2)
} catch {
    Write-Output '{"success":false,"error":"AUTOIT_NOT_AVAILABLE"}'
    exit
}

# Helper function to check if Potus updater is active
function Is-PotusUpdaterActive {
    param([string]$workingDir)
    
    # Check 1: Is there an Updater/Update process running from the Potus directory or path?
    $updaterProc = Get-Process | Where-Object {
        ($_.Name -like "*Updater*" -or $_.Name -like "*Update*") -and
        ($_.Path -like "*potus*" -or $_.Path -like "*Potus*" -or ($workingDir -and $_.Path -like "$workingDir*"))
    }
    if ($updaterProc) { return $true }
    
    # Check 2: Check for any window with updater titles and verify their process path/name
    $updaterKeywords = @("Güncel", "Guncel", "Update", "Kurulum", "Setup", "Yükle", "Yukle")
    foreach ($keyword in $updaterKeywords) {
        $exists = $autoit.WinExists($keyword)
        if ($exists -eq 1) {
            $pid = $autoit.WinGetProcess($keyword)
            if ($pid -and $pid -ne 0) {
                $p = Get-Process -Id $pid -ErrorAction SilentlyContinue
                if ($p) {
                    if ($p.Name -like "*potus*" -or $p.Name -like "*Potus*" -or $p.Path -like "*potus*" -or $p.Path -like "*Potus*" -or ($workingDir -and $p.Path -like "$workingDir*")) {
                        return $true
                    }
                }
            }
        }
    }
    
    return $false
}

# Start process if not running
$procName = "PotusDesktop"
$proc = Get-Process -Name $procName -ErrorAction SilentlyContinue
$workingDir = Split-Path $exePath -Parent

if (-not $proc) {
    # Check if Updater is running (updating)
    if (Is-PotusUpdaterActive -workingDir $workingDir) {
        Write-Output '{"success":true,"updaterRunning":true}'
        exit
    }

    [Console]::Error.WriteLine("Starting Potus from path: $exePath")
    try {
        Start-Process -FilePath $exePath -WorkingDirectory $workingDir -ErrorAction Stop
    } catch {
        [Console]::Error.WriteLine("Failed to start process: $_")
        Write-Output '{"success":false,"error":"FAILED_TO_START_PROCESS","details":"Failed to start process: $_"}'
        exit
    }
    
    # Wait for process to start
    $started = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 500
        $proc = Get-Process -Name $procName -ErrorAction SilentlyContinue
        if ($proc) { $started = $true; break }
        
        # Check if Updater started instead
        if (Is-PotusUpdaterActive -workingDir $workingDir) {
            Write-Output '{"success":true,"updaterRunning":true}'
            exit
        }
    }
    
    if (-not $started) {
        Write-Output '{"success":false,"error":"FAILED_TO_START_PROCESS"}'
        exit
    }
}

# Wait for window handle of the process
$hwndHex = ""
for ($i = 0; $i -lt 30; $i++) {
    $proc = Get-Process -Name $procName -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($proc) {
        $proc.Refresh()
        $handle = $proc.MainWindowHandle
        if ($handle -and $handle -ne 0) {
            $hwndHex = "0x" + $handle.ToString("X").PadLeft(16, "0")
            break
        }
    }
    Start-Sleep -Milliseconds 500
}

# Check if this is the updater window or if updater process is running (with a short delay loop to avoid race conditions)
$isUpdater = $false
for ($i = 0; $i -lt 6; $i++) {
    if (Is-PotusUpdaterActive -workingDir $workingDir) {
        $isUpdater = $true
        break
    }
    Start-Sleep -Milliseconds 500
}

if ($isUpdater) {
    Write-Output '{"success":true,"updaterRunning":true}'
    exit
}

# Wait for login window
$title = "Potus Sistemi Giri"
for ($i = 0; $i -lt 30; $i++) {
    if ($autoit.WinExists("Potus Sistemi Giri") -eq 1) {
        $title = "Potus Sistemi Giri"
        break
    }
    if ($autoit.WinExists("Potus Sistem Giri") -eq 1) {
        $title = "Potus Sistem Giri"
        break
    }
    
    # If the main window already exists, then we are logged in!
    $existsMain = $autoit.WinExists("Potus Sigortac")
    if ($existsMain -eq 1) {
        Write-Output '{"success":true,"alreadyLoggedIn":true}'
        exit
    }
    
    Start-Sleep -Milliseconds 500
}

$existsFinal = $autoit.WinExists($title)
if ($existsFinal -ne 1) {
    Write-Output '{"success":false,"error":"LOGIN_WINDOW_NOT_FOUND"}'
    exit
}

# Compile Win32 Helper to locate controls dynamically
$code = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;

public class Win32Helper {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr hwndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, StringBuilder lParam);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, string lParam);

    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    public const uint WM_GETTEXT = 0x000D;
    public const uint WM_SETTEXT = 0x000C;
    public const uint BM_CLICK = 0x00F5;

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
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
}
'@

Add-Type -TypeDefinition $code -Language CSharp -ErrorAction SilentlyContinue

$null = $autoit.WinActivate($title)
Start-Sleep -Milliseconds 500

if ($username -and $password) {
    [Console]::Error.WriteLine("Resolving control handles dynamically...")
    $hwndHex = $autoit.WinGetHandle($title)
    $parentHwnd = [IntPtr][Convert]::ToInt64($hwndHex, 16)
    $children = [Win32Helper]::GetAllChildWindows($parentHwnd)
    
    $editControls = @()
    $loginButtonHwnd = [IntPtr]::Zero
    
    foreach ($child in $children) {
        $class = [Win32Helper]::GetClass($child)
        if ($class -like "WindowsForms10.EDIT.app.0.*") {
            $rect = New-Object Win32Helper+RECT
            $null = [Win32Helper]::GetWindowRect($child, [ref]$rect)
            $editControls += [PSCustomObject]@{
                Hwnd = $child
                Top = $rect.Top
            }
        }
        elseif ($class -like "WindowsForms10.BUTTON.app.0.*") {
            $text = [Win32Helper]::GetText($child)
            # Avoid Turkish encoding issues with "GİRİŞ" by checking that it is not the "Beni Hatırla" button
            if ($text -and $text -notlike "*Beni*" -and $text -notlike "*Hat*") {
                $loginButtonHwnd = $child
            }
        }
    }
    
    # Sort edit controls by Top coordinate (username is on top of password)
    $editControls = $editControls | Sort-Object Top
    
    if ($editControls.Count -ge 2 -and $loginButtonHwnd -ne [IntPtr]::Zero) {
        $userEditHwnd = $editControls[0].Hwnd
        $passEditHwnd = $editControls[1].Hwnd
        
        [Console]::Error.WriteLine("Checking current username...")
        $currentUsername = [Win32Helper]::GetText($userEditHwnd)
        if ($currentUsername) {
            $currentUsername = $currentUsername.Trim()
        }
        $targetUsername = $username.Trim()
        
        [Console]::Error.WriteLine("Current username in form: '$currentUsername', Target: '$targetUsername'")
        
        # Ensure window is active and focused before clicking
        $null = $autoit.WinActivate($title)
        Start-Sleep -Milliseconds 200
        
        if ($currentUsername -eq $targetUsername) {
            [Console]::Error.WriteLine("Username matches, clicking login directly.")
            # Simulate real mouse click with WM_LBUTTONDOWN/UP
            $lParam = [IntPtr]((15 -shl 16) -bor (30 -band 0xFFFF)) # click around the center of the button
            $null = [Win32Helper]::PostMessage($loginButtonHwnd, 0x0201, [IntPtr]1, $lParam)
            Start-Sleep -Milliseconds 50
            $null = [Win32Helper]::PostMessage($loginButtonHwnd, 0x0202, [IntPtr]0, $lParam)
            
            # Backup: BM_CLICK
            Start-Sleep -Milliseconds 50
            $null = [Win32Helper]::PostMessage($loginButtonHwnd, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
        } else {
            [Console]::Error.WriteLine("Username does not match, filling credentials...")
            $null = [Win32Helper]::SendMessage($userEditHwnd, 0x000C, [IntPtr]::Zero, $username)
            Start-Sleep -Milliseconds 200
            $null = [Win32Helper]::SendMessage($passEditHwnd, 0x000C, [IntPtr]::Zero, $password)
            Start-Sleep -Milliseconds 200
            
            # Simulate real mouse click with WM_LBUTTONDOWN/UP
            $lParam = [IntPtr]((15 -shl 16) -bor (30 -band 0xFFFF))
            $null = [Win32Helper]::PostMessage($loginButtonHwnd, 0x0201, [IntPtr]1, $lParam)
            Start-Sleep -Milliseconds 50
            $null = [Win32Helper]::PostMessage($loginButtonHwnd, 0x0202, [IntPtr]0, $lParam)
            
            # Backup: BM_CLICK
            Start-Sleep -Milliseconds 50
            $null = [Win32Helper]::PostMessage($loginButtonHwnd, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
        }
    } else {
        [Console]::Error.WriteLine("Could not resolve username/password/login controls dynamically.")
        [Console]::Error.WriteLine("Debug info - Edit controls count: $($editControls.Count)")
        [Console]::Error.WriteLine("Debug info - Login button HWND: $loginButtonHwnd")
        foreach ($child in $children) {
            $c = [Win32Helper]::GetClass($child)
            $t = [Win32Helper]::GetText($child)
            [Console]::Error.WriteLine("  Control HWND: $child, Class: $c, Text: '$t'")
        }
        Write-Output '{"success":false,"error":"CONTROLS_NOT_FOUND"}'
        exit
    }
}

Write-Output '{"success":true}'
