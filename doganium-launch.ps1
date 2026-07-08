param(
    [string]$exePath,
    [string]$username,
    [string]$password,
    [string]$secret,
    [string]$totpCode
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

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
    
    # Check 1: Is there an Updater/Update process running from the Doganium directory or path?
    $updaterProc = Get-Process | Where-Object {
        ($_.Name -like "*Updater*" -or $_.Name -like "*Update*") -and
        ($_.Path -like "*doganium*" -or $_.Path -like "*doğanium*" -or ($workingDir -and $_.Path -like "$workingDir*"))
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
                    if ($p.Name -like "*doganium*" -or $p.Name -like "*doğanium*" -or $p.Path -like "*doganium*" -or $p.Path -like "*doğanium*" -or ($workingDir -and $p.Path -like "$workingDir*")) {
                        return $true
                    }
                }
            }
        }
    }
    
    return $false
}

# If Doganium process is already running, kill it first to ensure a clean start
$procName = "Doganium.FormUI"
$proc = Get-Process -Name $procName -ErrorAction SilentlyContinue
$workingDir = Split-Path $exePath -Parent

if ($proc) {
    [Console]::Error.WriteLine("Closing existing Doganium process for clean restart...")
    Stop-Process -Name $procName -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1.5
}

# Check if Updater is running (updating)
if (Is-DoganiumUpdaterActive -workingDir $workingDir) {
    Write-Output '{"success":true,"updaterRunning":true}'
    exit
}

[Console]::Error.WriteLine("Starting Doganium from path: $exePath")
try {
    Start-Process -FilePath $exePath -WorkingDirectory $workingDir -ErrorAction Stop
}
catch {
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
    if (Is-DoganiumUpdaterActive -workingDir $workingDir) {
        Write-Output '{"success":true,"updaterRunning":true}'
        exit
    }
}

if (-not $started) {
    Write-Output '{"success":false,"error":"FAILED_TO_START_PROCESS"}'
    exit
}

# Wait for window handle of the process
$hwndHex = ""
$procName = "Doganium.FormUI"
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

Write-Output '{"type":"log","message":"Doğanium giriş penceresine gidiliyor..."}'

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

# 4. Kullanıcı adı kutusuna gidip mevcut değeri oku ve eşleştir
Write-Output '{"type":"log","message":"Kullanıcı adı kutusuna gidiliyor..."}'
[Win32AutomationHelper]::SendBackgroundClick($chromeHwnd, $clickUserX, $clickUserY)
Start-Sleep -Milliseconds 300
[System.Windows.Forms.SendKeys]::SendWait("^a")
Start-Sleep -Milliseconds 100
[System.Windows.Forms.SendKeys]::SendWait("^c")
Start-Sleep -Milliseconds 150

$currentInBox = ""
try {
    $currentInBox = [System.Windows.Forms.Clipboard]::GetText().Trim()
} catch {}

$needsPasswordUpdate = $false

if ($username) {
    # Eğer kutudaki isim ile istenen kullanıcı adı uyuşmuyorsa yeni bilgileri yaz
    if ($currentInBox.ToLower() -ne $username.Trim().ToLower()) {
        Write-Output '{"type":"log","message":"Farklı kullanıcı seçildi, yeni bilgiler giriliyor..."}'
        Send-TextViaClipboard -text $username
        Start-Sleep -Milliseconds 200
        $needsPasswordUpdate = $true
    } else {
        Write-Output '{"type":"log","message":"Kullanıcı adı eşleşti, kayıtlı bilgilerle devam ediliyor..."}'
    }
}

# Eğer kullanıcı değişmişse Şifre kutusuna da gidip şifreyi güncelle
if ($needsPasswordUpdate -and $password) {
    Write-Output '{"type":"log","message":"Şifre kutusuna gidiliyor..."}'
    [Win32AutomationHelper]::SendBackgroundClick($chromeHwnd, $clickPassX, $clickPassY)
    Start-Sleep -Milliseconds 300
    [System.Windows.Forms.SendKeys]::SendWait("^a")
    Start-Sleep -Milliseconds 100
    Send-TextViaClipboard -text $password
    Start-Sleep -Milliseconds 200
}

# Giriş yapmak ve 2FA ekranına geçmek için Enter'a bas
[System.Windows.Forms.SendKeys]::SendWait("{ENTER}")

# 5. 2FA Ekranına geçişi bekle, TOTP süresini kontrol et ve taze kod gir
$totpEntered = $false
if ($secret -or $totpCode) {
    Write-Output '{"type":"log","message":"2FA ekranı bekleniyor ve kod kontrol ediliyor..."}'
    Start-Sleep -Seconds 3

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
        Start-Sleep -Milliseconds 200
        [System.Windows.Forms.SendKeys]::SendWait("{TAB}")
        Start-Sleep -Milliseconds 150
        [System.Windows.Forms.SendKeys]::SendWait("{TAB}")
        Start-Sleep -Milliseconds 200

        [System.Windows.Forms.SendKeys]::SendWait("^a")
        Start-Sleep -Milliseconds 100
        Send-TextViaClipboard -text $codeToUse
        Start-Sleep -Milliseconds 200
        [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
        $totpEntered = $true
    }
}

Write-Output "{\`"success\`":true,\`"totpEntered\`":$($totpEntered.ToString().ToLower())}"

