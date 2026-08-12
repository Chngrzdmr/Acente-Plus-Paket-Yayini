[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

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

    public const uint WM_GETTEXT = 0x000D;

    // Find window whose title contains the given substring
    public static IntPtr FindWindowContaining(string substring) {
        IntPtr found = IntPtr.Zero;
        EnumWindows(new EnumWindowsProc((hWnd, lParam) => {
            var sb = new StringBuilder(512);
            GetWindowText(hWnd, sb, 512);
            if (sb.ToString().IndexOf(substring, StringComparison.OrdinalIgnoreCase) >= 0) {
                found = hWnd;
                return false; // stop enumerating
            }
            return true;
        }), IntPtr.Zero);
        return found;
    }

    // Get all direct+indirect child windows, in enumeration order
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

    // Get class name of a window
    public static string GetClass(IntPtr hWnd) {
        var sb = new StringBuilder(256);
        GetClassName(hWnd, sb, 256);
        return sb.ToString();
    }

    // Get window text via WM_GETTEXT
    public static string GetText(IntPtr hWnd) {
        var sb = new StringBuilder(4096);
        SendMessage(hWnd, WM_GETTEXT, (IntPtr)4096, sb);
        return sb.ToString();
    }
}
"@

Add-Type -TypeDefinition $code -Language CSharp

# --- 1. Find parent window ---
$parent = [Win32Helper]::FindWindowContaining("Sorgulama Ekran")
if ($parent -eq [IntPtr]::Zero) {
    Write-Output '{"error":"DOGANIUM_NOT_FOUND"}'
    exit
}

# --- 2. Collect all child controls ---
$children = [Win32Helper]::GetAllChildWindows($parent)

# Build a dict: className -> ordered list of hWnds  (mirrors AutoIt INSTANCE counting)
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

if ($classGroups.Count -eq 0) {
    Write-Output '{"error":"EDIT_CONTROLS_NOT_FOUND"}'
    exit
}

# --- 3. Determine correct class name (same 3-attempt logic as WinForms) ---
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

# Fallback: pick the EDIT class with the most controls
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
    Write-Output '{"error":"EDIT_CONTROLS_NOT_FOUND"}'
    exit
}

$controls = $classGroups[$activeClass]   # 0-based List; AutoIt INSTANCE is 1-based

# Helper: get text by AutoIt INSTANCE number (1-based)
function Get-ByInstance([int]$instance) {
    $idx = $instance - 1
    if ($idx -ge 0 -and $idx -lt $controls.Count) {
        return [Win32Helper]::GetText($controls[$idx])
    }
    return ""
}

# --- 4. Dynamic instance set selection based on control count (<= 40 vs > 40) ---
# CRITICAL / DO NOT REMOVE:
# EDIT kontrol sayısına göre sekme durumunu tespit et (<= 40 vs > 40)
# "Kasko Teminat Bilgileri" sekmesine tıklanmamışsa EDIT sayısı <= 40, tıklanmışsa > 40 olur.

if ($controls.Count -le 40) {
    # Sekmeye basılmadığı durum (<= 40 kontrol)
    # Canlı sistemden doğrulanmış INSTANCE haritası:
    # tc: 14, plaka: 15, belgeNo: 12, dogumT: 13, kullanimCinsi (Araç Cinsi): 3, marka: 5, model: 9, aracYil (Model Yılı): 11, tescilT: 6, adSoyad: 21, motorNo: 10, sasiNo: 7, yakitTip: 4, ilIlce: 20
    $instances = @(14, 15, 12, 13, 3, 5, 9, 11, 6, 21, 10, 7, 4, 20, 23, 10, 35, 28, 39, 32)
    $tc = Get-ByInstance $instances[0]
    if ($tc.Length -gt 0 -and $tc.Length -lt 10) {
        $instances = @(13, 14, 12, 12, 3, 5, 9, 11, 6, 21, 10, 7, 4, 20, 23, 10, 35, 28, 39, 32)
        $tc = Get-ByInstance $instances[0]
    }
} else {
    # Sekmeye basıldığı durum (> 40 kontrol)
    # Eşleşme düzeltmesi: motorNo (25) ve sasiNo (22) yer değiştirildi.
    $instances = @(29, 30, 27, 28, 18, 20, 24, 26, 21, 36, 25, 22, 19, 35, 34, 10, 46, 39, 50, 43)
    $tc = Get-ByInstance $instances[0]
    if ($tc.Length -gt 0 -and $tc.Length -lt 10) {
        $instances = @(28, 29, 27, 30, 18, 20, 24, 26, 21, 36, 25, 22, 19, 35, 34, 10, 46, 39, 50, 43)
        $tc = Get-ByInstance $instances[0]
    }
}

# --- 5. Read all fields ---
$plaka         = Get-ByInstance $instances[1]
$belgeNo       = Get-ByInstance $instances[2]
$dogumT        = Get-ByInstance $instances[3]
$kullanimCinsi = Get-ByInstance $instances[4]
$marka         = Get-ByInstance $instances[5]
$model         = Get-ByInstance $instances[6]
$aracYil       = Get-ByInstance $instances[7]
$tescilT       = Get-ByInstance $instances[8]
$adSoyad       = Get-ByInstance $instances[9]
$motorNo       = Get-ByInstance $instances[10]
$sasiNo        = Get-ByInstance $instances[11]
$yakitTip      = Get-ByInstance $instances[12]
$ilIlce        = Get-ByInstance $instances[13]
$adresKodu     = Get-ByInstance $instances[14]

# --- 5.1. Smart Regex Fallback (Kasko butonuna basılsın ya da basılmasın %100 yakalama) ---
$allTexts = @()
foreach ($ctrl in $controls) {
    $t = [Win32Helper]::GetText($ctrl)
    if ($t) { $allTexts += $t.Trim() }
}

# TC Kimlik / Vergi No (10-11 hane rakam)
if (-not ($tc -match '^\d{10,11}$')) {
    $foundTc = $allTexts | Where-Object { $_ -match '^\d{10,11}$' } | Select-Object -First 1
    if ($foundTc) { $tc = $foundTc }
}

# Plaka (ör: 34ABC123 veya 34 AB 123)
if (-not ($plaka -match '^(0[1-9]|[1-7][0-9]|8[01])\s*[A-Za-z]{1,3}\s*\d{2,4}$')) {
    $foundPlaka = $allTexts | Where-Object { $_ -match '^(0[1-9]|[1-7][0-9]|8[01])\s*[A-Za-z]{1,3}\s*\d{2,4}$' } | Select-Object -First 1
    if ($foundPlaka) { $plaka = $foundPlaka }
}

# Ruhsat Seri/No (ör: AB123456 veya AA123456)
if (-not ($belgeNo -match '^[A-Za-z]{2}\s*\d{6}$')) {
    $foundBelge = $allTexts | Where-Object { $_ -match '^[A-Za-z]{2}\s*\d{6}$' } | Select-Object -First 1
    if ($foundBelge) { $belgeNo = $foundBelge }
}

# Şasi No Doğrulama ve Akıllı Tarama (4 haneli yıl veya geçersiz verileri temizle)
if ($sasiNo.Length -lt 6 -or $sasiNo -match '^\d{4}$') {
    $sasiNo = ""
}
# Permissive regex (Türk tescil verilerindeki O, I, Q ve Türkçe karakterleri (ör: TOFAŞ) destekler)
if ($sasiNo -eq "" -or -not ($sasiNo -match '^[A-Z0-9-ÇĞİÖŞÜçğiöşü]{6,18}$')) {
    $foundSasi = $allTexts | Where-Object { 
        $_ -match '^[A-Z0-9-ÇĞİÖŞÜçğiöşü]{6,18}$' -and 
        $_ -notmatch '^\d{4,11}$' -and 
        $_ -notmatch '^\d{2}\.\d{2}\.\d{4}$' -and
        $_ -notmatch '^(0[1-9]|[1-7][0-9]|8[01])\s*[A-Za-z]'
    } | Select-Object -First 1
    if ($foundSasi) { $sasiNo = $foundSasi }
}

# --- 6. Return JSON ---
$result = [ordered]@{
    success        = $true
    activeClass    = $activeClass
    controlCount   = $controls.Count
    tc             = $tc
    plaka          = $plaka
    belgeNo        = $belgeNo
    dogumT         = $dogumT
    kullanimCinsi  = $kullanimCinsi
    marka          = $marka
    model          = $model
    aracYil        = $aracYil
    tescilT        = $tescilT
    adSoyad        = $adSoyad
    motorNo        = $motorNo
    sasiNo         = $sasiNo
    yakitTip       = $yakitTip
    ilIlce         = $ilIlce
    adresKodu      = $adresKodu
}

Write-Output ($result | ConvertTo-Json -Compress)
