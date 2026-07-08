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

    // Get all child windows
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

    // Get class name
    public static string GetClass(IntPtr hWnd) {
        var sb = new StringBuilder(256);
        GetClassName(hWnd, sb, 256);
        return sb.ToString();
    }

    // Get text via WM_GETTEXT
    public static string GetText(IntPtr hWnd) {
        var sb = new StringBuilder(4096);
        SendMessage(hWnd, WM_GETTEXT, (IntPtr)4096, sb);
        return sb.ToString();
    }
}
"@

Add-Type -TypeDefinition $code -Language CSharp

# --- 1. Find parent window ---
$parent = [Win32Helper]::FindWindowContaining("Potus Sigortac")
if ($parent -eq [IntPtr]::Zero) {
    Write-Output '{"error":"POTUS_NOT_FOUND"}'
    exit
}

# --- 2. Collect child controls ---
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

if ($classGroups.Count -eq 0) {
    Write-Output '{"error":"EDIT_CONTROLS_NOT_FOUND"}'
    exit
}

# --- 3. Determine active class name ---
$candidateClasses = @(
    "WindowsForms10.EDIT.app.0.213697a_r6_ad1"
)

$activeClass = $null
foreach ($cls in $candidateClasses) {
    if ($classGroups.ContainsKey($cls) -and $classGroups[$cls].Count -ge 12) {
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

$controls = $classGroups[$activeClass]

# Helper: get text by AutoIt INSTANCE number (1-based)
function Get-ByInstance([int]$instance) {
    $idx = $instance - 1
    if ($idx -ge 0 -and $idx -lt $controls.Count) {
        return [Win32Helper]::GetText($controls[$idx])
    }
    return ""
}

# --- 4. Read fields ---
# Mappings from user selection
$tc             = Get-ByInstance 16
$plaka          = Get-ByInstance 15
$belgeNo        = Get-ByInstance 14
$dogumT         = Get-ByInstance 13
$kullanimCinsi  = Get-ByInstance 24
$marka          = Get-ByInstance 26
$model          = Get-ByInstance 25
$aracYil        = Get-ByInstance 31
$adSoyad        = Get-ByInstance 10
$motorNo        = Get-ByInstance 29
$sasiNo         = Get-ByInstance 30
$yakitTip       = Get-ByInstance 27
$il             = Get-ByInstance 9
$ilce           = Get-ByInstance 8
$adresKodu      = Get-ByInstance 11
$aracKodu       = Get-ByInstance 28

# Combine İl and İlçe to match the application's "ilIlce" field format
$ilIlce = ""
if ($il -and $ilce) {
    $ilIlce = "$il / $ilce"
} elseif ($il) {
    $ilIlce = $il
} else {
    $ilIlce = $ilce
}

# Tescil Tarihi: Try UI Automation named control, fallback to instance 28
$tescilT = ""
try {
    Add-Type -AssemblyName UIAutomationClient
    $parentAE = [System.Windows.Automation.AutomationElement]::FromHandle($parent)
    $condition = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
        "TxtTescilTarih"
    )
    $tescilEl = $parentAE.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
    if ($tescilEl) {
        $valPattern = $null
        if ($tescilEl.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)) {
            $tescilT = $valPattern.Current.Value
        }
        if (-not $tescilT) {
            $tescilT = $tescilEl.Current.Name
        }
    }
} catch {
    # Ignore UIAutomation load errors, proceed to fallback
}

if (-not $tescilT) {
    $tescilT = Get-ByInstance 33
}

# --- 5. Return JSON ---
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
    aracKodu       = $aracKodu
}

Write-Output ($result | ConvertTo-Json -Compress)
