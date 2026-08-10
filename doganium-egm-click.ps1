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

