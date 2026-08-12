param(
    [string]$exePath,
    [string]$username,
    [string]$password,
    [string]$secret,
    [string]$totpCode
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

$null = Register-AutoIt

# Initialize AutoIt COM Control
try {
    $autoit = New-Object -ComObject "AutoItX3.Control"
    $null = $autoit.Opt("WinTitleMatchMode", 2)
}
catch {
    Write-Output '{"success":false,"error":"AUTOIT_NOT_AVAILABLE"}'
    exit
}

# Helper function to check if Doganium updater is active
function Is-DoganiumUpdaterActive {
    param([string]$workingDir)
    
    $cleanWDir = if ($workingDir) { $workingDir.TrimEnd('\', '/') } else { $null }

    # Check 1: Is there an Updater/Update process running from the Doganium directory or anywhere?
    $updaterProcs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -like "*Updater*" -or $_.Name -like "*Update*" -or $_.Name -eq "Updater" -or $_.Name -eq "DoganiumUpdater"
    }
    if ($updaterProcs) {
        foreach ($up in $updaterProcs) {
            if ($up.Name -like "*AcentePlus*" -or $up.Name -like "*electron*") { continue }
            if (-not $up.Path) { return $true }
            $pDir = (Split-Path $up.Path -Parent).TrimEnd('\', '/')
            if (-not $cleanWDir -or $pDir.Equals($cleanWDir, [System.StringComparison]::OrdinalIgnoreCase) -or $pDir.ToLower().Contains("doganium") -or $pDir.ToLower().Contains("doğanium")) {
                return $true
            }
        }
    }
    
    # Check 2: Check for any window with updater titles
    $updaterKeywords = @("Güncel", "Guncel", "Update", "Kurulum", "Setup", "Yükle", "Yukle")
    foreach ($keyword in $updaterKeywords) {
        $exists = $autoit.WinExists($keyword)
        if ($exists -eq 1) {
            $pId = $autoit.WinGetProcess($keyword)
            if ($pId -and $pId -ne 0) {
                $p = Get-Process -Id $pId -ErrorAction SilentlyContinue
                if ($p) {
                    if (-not $p.Path) { return $true }
                    $pDir = (Split-Path $p.Path -Parent).TrimEnd('\', '/')
                    if (-not $cleanWDir -or $pDir.Equals($cleanWDir, [System.StringComparison]::OrdinalIgnoreCase) -or $pDir.ToLower().Contains("doganium")) {
                        return $true
                    }
                }
            } else {
                return $true
            }
        }
    }
    
    return $false
}

# If Doganium process for this EXACT instance (Copy 1 vs Copy 2) is already running, kill it first to ensure a clean start
$procName = "Doganium.FormUI"
$workingDir = Split-Path $exePath -Parent
$cleanWorkingDir = $workingDir.TrimEnd('\', '/')
$isTargetCopy2 = $cleanWorkingDir.EndsWith("2")

$existingProcs = Get-Process -Name $procName -ErrorAction SilentlyContinue
if ($existingProcs) {
    foreach ($p in $existingProcs) {
        try {
            if ($p.Path) {
                $pPathLower = $p.Path.ToLower()
                $pIsCopy2 = $pPathLower.EndsWith("2\doganium.formui.exe") -or $pPathLower.Contains("teklif2\") -or $pPathLower.Contains("doganium2\")
                if ($isTargetCopy2 -eq $pIsCopy2) {
                    [Console]::Error.WriteLine("Closing existing Doganium process (PID: $($p.Id)) in target directory...")
                    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
                }
            } else {
                # If path property access is restricted due to permissions, stop process if only 1 instance
                [Console]::Error.WriteLine("Closing existing Doganium process (PID: $($p.Id))...")
                Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            }
        } catch {}
    }
    Start-Sleep -Seconds 1.5
}

# Check if Updater is running (updating)
if (Is-DoganiumUpdaterActive -workingDir $workingDir) {
    Write-Output '{"success":true,"updaterRunning":true}'
    exit
}

[Console]::Error.WriteLine("Starting Doganium from path: $exePath")
$launchedProc = $null
try {
    $launchedProc = Start-Process -FilePath $exePath -WorkingDirectory $workingDir -PassThru -ErrorAction Stop
}
catch {
    [Console]::Error.WriteLine("Failed to start process: $_")
    Write-Output '{"success":false,"error":"FAILED_TO_START_PROCESS","details":"Failed to start process: $_"}'
    exit
}

$targetPid = 0
if ($launchedProc) { $targetPid = $launchedProc.Id }

# Wait for window handle of the SPECIFIC launched process
$hwndHex = ""
$procName = "Doganium.FormUI"
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500

    if ($targetPid -gt 0) {
        $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
        if ($proc) {
            $proc.Refresh()
            $handle = $proc.MainWindowHandle
            if ($handle -and $handle -ne 0) {
                $hwndHex = "0x" + $handle.ToString("X").PadLeft(16, "0")
                break
            }
        }
    }

    # Fallback if PID lookup didn't yield handle yet
    if ($hwndHex -eq "") {
        $procs = Get-Process -Name $procName -ErrorAction SilentlyContinue
        if ($procs) {
            # Pick the most recently started process matching workingDir
            $matchingProc = $procs | Where-Object { -not $_.Path -or $_.Path.StartsWith($workingDir, [System.StringComparison]::OrdinalIgnoreCase) } | Sort-Object StartTime -Descending | Select-Object -First 1
            if ($matchingProc) {
                $matchingProc.Refresh()
                $handle = $matchingProc.MainWindowHandle
                if ($handle -and $handle -ne 0) {
                    $hwndHex = "0x" + $handle.ToString("X").PadLeft(16, "0")
                    $targetPid = $matchingProc.Id
                    break
                }
            }
        }
    }

    # Check if Updater started instead
    if (Is-DoganiumUpdaterActive -workingDir $workingDir) {
        Write-Output '{"success":true,"updaterRunning":true}'
        exit
    }
}

if ($hwndHex -eq "") {
    Write-Output '{"success":false,"error":"WINDOW_NOT_FOUND"}'
    exit
}

$title = "[HANDLE:$hwndHex]"

# Check if this is the updater window or if updater process is running (with a short delay loop to avoid race conditions)
$isUpdater = $false
for ($i = 0; $i -lt 6; $i++) {
    if (Is-DoganiumUpdaterActive -workingDir $workingDir) {
        $isUpdater = $true
        break
    }
    Start-Sleep -Milliseconds 500
}

if ($isUpdater) {
    Write-Output '{"success":true,"updaterRunning":true}'
    exit
}

# Load Windows Forms and Drawing
Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.Drawing -ErrorAction SilentlyContinue

# Compile Win32 Automation Helper
$code = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;

public class Win32AutomationHelper {
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr hwndParent, EnumChildProc lpEnumFunc, IntPtr lParam);
    
    public delegate bool EnumChildProc(IntPtr hWnd, IntPtr lParam);

    public const uint WM_LBUTTONDOWN = 0x0201;
    public const uint WM_LBUTTONUP = 0x0202;

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public static List<IntPtr> GetChildren(IntPtr parent) {
        var list = new List<IntPtr>();
        EnumChildWindows(parent, (hWnd, lParam) => {
            list.Add(hWnd);
            return true;
        }, IntPtr.Zero);
        return list;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    public static string GetClass(IntPtr hWnd) {
        var sb = new StringBuilder(256);
        GetClassName(hWnd, sb, 256);
        return sb.ToString();
    }

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern uint GetDpiForSystem();

    [DllImport("user32.dll")]
    public static extern IntPtr GetDesktopWindow();

    [DllImport("user32.dll")]
    public static extern uint GetDpiForWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);

    [DllImport("shcore.dll")]
    public static extern int GetDpiForMonitor(IntPtr hmonitor, int dpiType, out uint dpiX, out uint dpiY);

    [DllImport("user32.dll")]
    public static extern IntPtr GetDC(IntPtr hwnd);

    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);

    [DllImport("gdi32.dll")]
    public static extern uint GetPixel(IntPtr hdc, int nXPos, int nYPos);

    [DllImport("user32.dll")]
    public static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);

    public static bool IsLoginScreenLoaded(IntPtr parentHwnd, IntPtr chromeHwnd) {
        IntPtr targetHwnd = parentHwnd != IntPtr.Zero ? parentHwnd : chromeHwnd;
        if (targetHwnd == IntPtr.Zero) return false;

        RECT rect;
        if (!GetWindowRect(targetHwnd, out rect)) return false;

        int width = rect.Right - rect.Left;
        int height = rect.Bottom - rect.Top;
        if (width <= 100 || height <= 100) return false;

        try {
            int checkX1 = rect.Left + (int)(width * 0.65);
            int checkY1 = rect.Top + (int)(height * 0.50);
            int checkX2 = rect.Left + (int)(width * 0.75);
            int checkY2 = rect.Top + (int)(height * 0.35);

            if (checkX1 < 0 || checkY1 < 0) return false;

            using (System.Drawing.Bitmap bmp = new System.Drawing.Bitmap(2, 1)) {
                using (System.Drawing.Graphics g = System.Drawing.Graphics.FromImage(bmp)) {
                    g.CopyFromScreen(checkX1, checkY1, 0, 0, new System.Drawing.Size(1, 1), System.Drawing.CopyPixelOperation.SourceCopy);
                    g.CopyFromScreen(checkX2, checkY2, 1, 0, new System.Drawing.Size(1, 1), System.Drawing.CopyPixelOperation.SourceCopy);
                }
                System.Drawing.Color c1 = bmp.GetPixel(0, 0);
                System.Drawing.Color c2 = bmp.GetPixel(1, 0);

                // Dark blue theme in loaded login screen (R < 120, B > 40)
                bool isDark1 = (c1.R < 120 && c1.B > 40);
                bool isDark2 = (c2.R < 120 && c2.B > 40);

                return isDark1 || isDark2;
            }
        } catch {
            return false;
        }
    }

    public static float GetDpiScale(IntPtr parentHwnd, IntPtr chromeHwnd) {
        try { SetProcessDPIAware(); } catch {}
        try {
            uint dpi = GetDpiForSystem();
            if (dpi >= 96) return (float)dpi / 96.0f;
        } catch {}
        try {
            uint dpi = GetDpiForWindow(GetDesktopWindow());
            if (dpi >= 96) return (float)dpi / 96.0f;
        } catch {}
        try {
            IntPtr monitor = MonitorFromWindow(parentHwnd, 2);
            uint dpiX, dpiY;
            if (GetDpiForMonitor(monitor, 0, out dpiX, out dpiY) == 0 && dpiX >= 96) {
                return (float)dpiX / 96.0f;
            }
        } catch {}
        try {
            using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop")) {
                if (key != null) {
                    object val = key.GetValue("LogPixels");
                    if (val != null) {
                        int lp = Convert.ToInt32(val);
                        if (lp >= 96) return (float)lp / 96.0f;
                    }
                }
            }
        } catch {}
        return 1.0f;
    }

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int nIndex);

    public static void GetPhysicalScreenSize(out int width, out int height) {
        try { SetProcessDPIAware(); } catch {}
        width = GetSystemMetrics(0);
        height = GetSystemMetrics(1);
    }

    public static void SendBackgroundClick(IntPtr hWnd, int x, int y) {
        IntPtr lParam = (IntPtr)((y << 16) | (x & 0xFFFF));
        PostMessage(hWnd, WM_LBUTTONDOWN, (IntPtr)1, lParam);
        System.Threading.Thread.Sleep(50);
        PostMessage(hWnd, WM_LBUTTONUP, IntPtr.Zero, lParam);
    }
}
'@
Add-Type -TypeDefinition $code -ReferencedAssemblies "System.Drawing", "System.Windows.Forms" -ErrorAction Stop

# Parse the hex handle to IntPtr
$parentHwnd = [IntPtr][Convert]::ToInt64($hwndHex, 16)

# Pencereyi mevcut boyutunu bozmadan öne getir
$null = $autoit.WinActivate("[HANDLE:$parentHwnd]")
Start-Sleep -Milliseconds 500

# Resolve the Chrome WebView child window handle
$children = [Win32AutomationHelper]::GetChildren($parentHwnd)
$chromeHwnd = [IntPtr]::Zero
foreach ($c in $children) {
    if ([Win32AutomationHelper]::GetClass($c) -eq "Chrome_RenderWidgetHostHWND") {
        $chromeHwnd = $c
        break
    }
}

if ($chromeHwnd -eq [IntPtr]::Zero) {
    Write-Output '{"success":false,"error":"CHROME_CONTROL_NOT_FOUND"}'
    exit
}

Write-Output '{"type":"log","message":"Doğanium giriş ekranının yüklenmesi bekleniyor (renk analizi ile takip ediliyor)..."}'

$isLoaded = $false
for ($wait = 1; $wait -le 60; $wait++) {
    if (Is-DoganiumUpdaterActive -workingDir $workingDir) {
        Write-Output '{"success":true,"updaterRunning":true}'
        exit
    }

    if ([Win32AutomationHelper]::IsLoginScreenLoaded($parentHwnd, $chromeHwnd)) {
        $isLoaded = $true
        Write-Output '{"type":"log","message":"✓ Giriş ekranı (lacivert panel) algılandı, hazır."}'
        break
    }

    if ($wait % 4 -eq 0) {
        Write-Output "{\`"type\`":\`"log\`",\`"message\`":\`"Ekran yükleniyor... ($([math]::Round($wait * 0.5)) sn)\`"} "
    }
    Start-Sleep -Milliseconds 500
}

# 400ms ek CefSharp event binding beklemesi
Start-Sleep -Milliseconds 400

# 1. Anlık Gerçek Fiziki Ekran Çözünürlüğünü ve DPI Ölçeğini Okuma
$dpiScale = [Win32AutomationHelper]::GetDpiScale($parentHwnd, $chromeHwnd)
if ($dpiScale -le 0) {
    try {
        $regDpi = (Get-ItemProperty -Path 'HKCU:\Control Panel\Desktop' -Name LogPixels -ErrorAction SilentlyContinue).LogPixels
        if ($regDpi -and $regDpi -gt 0) {
            $dpiScale = [float]$regDpi / 96.0
        }
    }
    catch {}
}
if ($dpiScale -le 0) { $dpiScale = 1.0 }

# Sanallaştırmasız Gerçek Fiziki Çözünürlük Hesabı
$physWidth = 0; $physHeight = 0
[Win32AutomationHelper]::GetPhysicalScreenSize([ref]$physWidth, [ref]$physHeight)
if ($physWidth -le 0) {
    $physWidth = [math]::Round([System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Width * $dpiScale)
    $physHeight = [math]::Round([System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Height * $dpiScale)
}
$screenWidth = $physWidth
$screenHeight = $physHeight

# 2. Çözünürlük Profilleri ve Dinamik Örüntü (İnterpolasyon) Algoritması
if ($screenHeight -eq 768 -and $screenWidth -eq 1366) {
    # 1366x768 Tam Eşleşme
    $baseUserX = 311; $baseUserY = 366; $basePassX = 311; $basePassY = 466; $yDpiFactor = 30
}
elseif ($screenHeight -eq 1080 -and $screenWidth -eq 1920) {
    # 1920x1080 Tam Eşleşme
    $baseUserX = 309; $baseUserY = 475; $basePassX = 309; $basePassY = 575; $yDpiFactor = 44
}
elseif ($screenHeight -eq 1440 -and $screenWidth -eq 1920) {
    # 1920x1440 Tam Eşleşme
    $baseUserX = 310; $baseUserY = 653; $basePassX = 310; $basePassY = 754; $yDpiFactor = 70
}
elseif ($screenHeight -eq 1600 -and $screenWidth -eq 2560) {
    # 2560x1600 Tam Eşleşme
    $baseUserX = 308; $baseUserY = 737; $basePassX = 308; $basePassY = 836; $yDpiFactor = 88
}
else {
    # Bilinmeyen Çözünürlükler İçin 4 Katmanlı Örüntü (İnterpolasyon)
    $baseUserX = 309
    if ($screenHeight -le 768) {
        $baseUserY = 366; $yDpiFactor = 30
    }
    elseif ($screenHeight -le 1080) {
        $ratio = ($screenHeight - 768) / (1080 - 768)
        $baseUserY = [math]::Round(366 + ($ratio * (475 - 366)))
        $yDpiFactor = [math]::Round(30 + ($ratio * 14))
    }
    elseif ($screenHeight -le 1440) {
        $ratio = ($screenHeight - 1080) / (1440 - 1080)
        $baseUserY = [math]::Round(475 + ($ratio * (653 - 475)))
        $yDpiFactor = [math]::Round(44 + ($ratio * 26))
    }
    else {
        $ratio = ($screenHeight - 1440) / (1600 - 1440)
        $baseUserY = [math]::Round(653 + ($ratio * (737 - 653)))
        $yDpiFactor = [math]::Round(70 + ($ratio * 18))
    }
    $basePassX = $baseUserX
    $basePassY = $baseUserY + 100
}

# 3. Gerçek CSS Esnek Düzenine Göre Milimetrik Tıklama Hesaplama
$clickUserX = $baseUserX
$clickUserY = [math]::Round($baseUserY - (($dpiScale - 1.0) * $yDpiFactor))

$clickPassX = $basePassX
$clickPassY = [math]::Round($basePassY - (($dpiScale - 1.0) * $yDpiFactor))

# Helper function to send text safely via clipboard
function Send-TextViaClipboard {
    param([string]$text)
    try {
        [System.Windows.Forms.Clipboard]::SetText($text)
        Start-Sleep -Milliseconds 100
        [System.Windows.Forms.SendKeys]::SendWait("^v")
    }
    catch {
        [System.Windows.Forms.SendKeys]::SendWait($text)
    }
}

# Helper function to generate fresh TOTP code directly from Secret
function Get-FreshTOTPCode {
    param([string]$secret)
    if (-not $secret) { return $null }
    try {
        $base32Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        $bits = ""
        foreach ($char in $secret.ToUpper().ToCharArray()) {
            $val = $base32Chars.IndexOf($char)
            if ($val -ge 0) {
                $bits += [Convert]::ToString($val, 2).PadLeft(5, '0')
            }
        }
        $bytes = New-Object byte[] ($bits.Length / 8)
        for ($i = 0; $i -lt $bytes.Length; $i++) {
            $bytes[$i] = [Convert]::ToByte($bits.Substring($i * 8, 8), 2)
        }
        
        $unixTime = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        $counter = [Math]::Floor($unixTime / 30)
        
        $counterBytes = [BitConverter]::GetBytes([long]$counter)
        if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($counterBytes) }
        
        $hmac = New-Object System.Security.Cryptography.HMACSHA1
        $hmac.Key = $bytes
        $hash = $hmac.ComputeHash($counterBytes)
        
        $offset = $hash[$hash.Length - 1] -band 0x0F
        $binary = (($hash[$offset] -band 0x7F) -shl 24) -bor
        (($hash[$offset + 1] -band 0xFF) -shl 16) -bor
        (($hash[$offset + 2] -band 0xFF) -shl 8) -bor
        ($hash[$offset + 3] -band 0xFF)
        
        $otp = $binary % 1000000
        return $otp.ToString().PadLeft(6, '0')
    }
    catch {
        return $null
    }
}

# Helper function to perform real physical DPI-safe mouse click on input fields (from test-click.ps1 Method 3)
function Perform-FocusClick {
    param([IntPtr]$parentHwnd, [IntPtr]$chromeHwnd, [int]$relX, [int]$relY)

    $null = $autoit.WinActivate("[HANDLE:$parentHwnd]")
    Start-Sleep -Milliseconds 200

    $dpiScale = [Win32AutomationHelper]::GetDpiScale($parentHwnd, $chromeHwnd)
    if ($dpiScale -le 0) { $dpiScale = 1.0 }

    # Convert physical window origin to AutoIt logical coordinates and add relative CSS offset
    $cRect = New-Object Win32AutomationHelper+RECT
    if ([Win32AutomationHelper]::GetWindowRect($chromeHwnd, [ref]$cRect) -and ($cRect.Right - $cRect.Left) -gt 100) {
        $logX = [int][math]::Round(($cRect.Left / $dpiScale) + $relX)
        $logY = [int][math]::Round(($cRect.Top / $dpiScale) + $relY)
    } else {
        $pRect = New-Object Win32AutomationHelper+RECT
        if ([Win32AutomationHelper]::GetWindowRect($parentHwnd, [ref]$pRect)) {
            $logX = [int][math]::Round((($pRect.Left + 8) / $dpiScale) + $relX)
            $logY = [int][math]::Round((($pRect.Top + 38) / $dpiScale) + $relY)
        } else {
            $logX = $relX
            $logY = $relY
        }
    }

    # Move mouse physically and click instantly (speed = 0)
    $null = $autoit.MouseMove($logX, $logY, 0)
    $null = $autoit.MouseClick("left", $logX, $logY, 1, 0)
    Start-Sleep -Milliseconds 150
}

# 4. Sol panonun üst alanına (boşluğa) tıklayıp TAB ile doğrudan E-Posta kutusuna geçiş
$null = $autoit.WinActivate("[HANDLE:$parentHwnd]")
Start-Sleep -Milliseconds 300

Write-Output '{"type":"log","message":"Kullanıcı adı kutusu kontrol ediliyor..."}'

try { [System.Windows.Forms.Clipboard]::Clear() } catch {}

# Sol panonun üst boşluğuna (300, 150) tıklayarak web tarayıcıya odak ver
Perform-FocusClick -parentHwnd $parentHwnd -chromeHwnd $chromeHwnd -relX 300 -relY 150
Start-Sleep -Milliseconds 200

# 1. TAB ile Doğrudan E-Posta kutusuna odaklan
[System.Windows.Forms.SendKeys]::SendWait("{TAB}")
Start-Sleep -Milliseconds 250

[System.Windows.Forms.SendKeys]::SendWait("^a")
Start-Sleep -Milliseconds 150
[System.Windows.Forms.SendKeys]::SendWait("^c")
Start-Sleep -Milliseconds 200

$copiedText = ""
try {
    $copiedText = [System.Windows.Forms.Clipboard]::GetText().Trim()
} catch {}

# 1. KONTROL: Kopyalanan metin e-posta / kullanıcı adı formatına uygun mu?
$isValidUsernameFormat = $false
if ($copiedText -ne "") {
    # Yeni satır içermemeli, uzunluğu <= 80 olmalı, tek kelime veya mail formatı (@ içeren) olmalı
    $hasNoNewlines = $copiedText -notmatch "\r|\n"
    $isReasonableLen = $copiedText.Length -le 80
    $isMailOrUser = ($copiedText -match "@") -or (($copiedText -split '\s+').Count -eq 1)

    if ($hasNoNewlines -and $isReasonableLen -and $isMailOrUser) {
        $isValidUsernameFormat = $true
    }
}

# 2. KONTROL: Eğer kopyalanan metin kullanıcı adı değil de sayfa gövdesi ise
if ($copiedText -ne "" -and -not $isValidUsernameFormat) {
    [Console]::Error.WriteLine("Geçersiz alan yakalandı: '$copiedText'. Güvenlik nedeniyle ESC basılıp otomasyon iptal ediliyor.")
    Write-Output '{"type":"log","message":"⚠️ Geçersiz alan algılandı. İşlem ESC ile iptal ediliyor..."}'
    [System.Windows.Forms.SendKeys]::SendWait("{ESC}")
    Start-Sleep -Milliseconds 500
    Write-Output '{"success":false,"error":"INVALID_LOGIN_FIELD_DETECTED","details":"Doğanium kullanıcı adı kutusu yerine geçersiz bir alan seçildi."}'
    exit
}

# 3. KONTROL: Kutudaki kullanıcı adı bizim gireceğimiz ile eşleşiyor mu?
$needsLogin = $true

if ($isValidUsernameFormat -and $username) {
    if ($copiedText.ToLower() -eq $username.Trim().ToLower()) {
        $logStr = '{"type":"log","message":"✓ Kullanıcı adı eşleşti (' + $username + '). Doğrudan Enter ile 2FA adımına geçiliyor..."}'
        Write-Output $logStr
        $needsLogin = $false
        [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
    }
}

if ($needsLogin) {
    Write-Output '{"type":"log","message":"Kullanıcı adı ve şifre giriliyor..."}'
    # E-Posta kutusuna kullanıcı adını yapıştır
    Send-TextViaClipboard -text $username
    Start-Sleep -Milliseconds 300

    # E-Posta kutusundan Şifre kutusuna geçmek için 2 kez TAB bas (aralarında 250ms bekleme ile)
    [System.Windows.Forms.SendKeys]::SendWait("{TAB}")
    Start-Sleep -Milliseconds 250
    [System.Windows.Forms.SendKeys]::SendWait("{TAB}")
    Start-Sleep -Milliseconds 300

    # Şifre kutusuna şifreyi yapıştır
    Send-TextViaClipboard -text $password
    Start-Sleep -Milliseconds 350

    # Enter ile 2FA adımına geç
    [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
}

# 5. 2FA Ekranına geçişi bekle, TOTP süresini kontrol et ve taze kod gir
$totpEntered = $false
if ($secret -or $totpCode) {
    Write-Output '{"type":"log","message":"2FA ekranı bekleniyor ve kod kontrol ediliyor..."}'
    Start-Sleep -Seconds 3.5

    # Re-activate window before 2FA interaction
    $null = $autoit.WinActivate("[HANDLE:$parentHwnd]")
    Start-Sleep -Milliseconds 300

    # Kalan saniye kontrolü (TOTP 30 saniyelik periyotlarla değişir)
    $unixTime = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $remainingSeconds = 30 - ($unixTime % 30)
    
    if ($remainingSeconds -le 4) {
        Write-Output '{"type":"log","message":"TOTP kodunun süresi dolmak üzere, taze kod bekleniyor..."}'
        Start-Sleep -Seconds ($remainingSeconds + 1)
    }

    # Güncel kodu al (secret varsa canlı üret, yoksa gönderileni kullan)
    $codeToUse = $totpCode
    if ($secret) {
        $freshCode = Get-FreshTOTPCode -secret $secret
        if ($freshCode) { $codeToUse = $freshCode }
    }

    if ($codeToUse) {
        # Chrome sol üst köşesine (5,5) tıklayıp 2 kez TAB ile doğrulama kutusuna geçiş
        [Win32AutomationHelper]::SendBackgroundClick($chromeHwnd, 5, 5)
        Start-Sleep -Milliseconds 350
        [System.Windows.Forms.SendKeys]::SendWait("{TAB}")
        Start-Sleep -Milliseconds 250
        [System.Windows.Forms.SendKeys]::SendWait("{TAB}")
        Start-Sleep -Milliseconds 350

        [System.Windows.Forms.SendKeys]::SendWait("^a")
        Start-Sleep -Milliseconds 150
        Send-TextViaClipboard -text $codeToUse
        Start-Sleep -Milliseconds 300
        [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
        $totpEntered = $true
    }
}

$procObj = Get-Process -Name $procName -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($workingDir, [System.StringComparison]::OrdinalIgnoreCase) } | Select-Object -First 1
$pidNum = 0
if ($procObj) { $pidNum = $procObj.Id }

$totpVal = if ($totpEntered) { "true" } else { "false" }
$outJson = '{"success":true,"pid":' + $pidNum + ',"totpEntered":' + $totpVal + '}'
Write-Output $outJson

