param(
    [string]$targetPlaka,
    [string]$targetSeri,
    [string]$targetTc
)

# ============================================================================
# CRITICAL / DO NOT MODIFY WITHOUT EXPLICIT USER APPROVAL
# AGENTS.md PROTOCOL (RULE #7): potus-transfer.ps1 otomasyon ve AutoIt/UIA aktarım
# mantıkları dondurulmuştur. Değişiklik öncesi kullanıcı onayı ZORUNLUDUR.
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
    $potusProc = Get-Process Potus -ErrorAction SilentlyContinue
    if (-not $potusProc) {
        $potusProc = Get-Process "Potus Sigortacı" -ErrorAction SilentlyContinue
    }
    if ($potusProc) {
        Write-Output '{"success":false,"error":"NOT_ELEVATED"}'
        exit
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
}
"@

Add-Type -TypeDefinition $code -Language CSharp

$null = Register-AutoIt

# Initialize AutoIt COM Control
try {
    $autoit = New-Object -ComObject "AutoItX3.Control"
    $null = $autoit.Opt("WinTitleMatchMode", 2)
} catch {
    Write-Output '{"success":false,"error":"AUTOIT_NOT_AVAILABLE"}'
    exit
}

# --- 1. Find Potus window ---
$parent = [Win32Helper]::FindWindowContaining("Potus Sigortac")
if ($parent -eq [IntPtr]::Zero) {
    Write-Output '{"success":false,"error":"POTUS_NOT_FOUND"}'
    exit
}

$winTitle = "Potus Sigortac"
$shouldActivateWindow = $true

# --- 1b. Read current screen inputs ---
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
    "WindowsForms10.EDIT.app.0.213697a_r6_ad1"
)

$activeClass = $null
foreach ($cls in $candidateClasses) {
    if ($classGroups.ContainsKey($cls) -and $classGroups[$cls].Count -ge 12) {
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

if ($activeClass) {
    $controls = $classGroups[$activeClass]
    function Get-ByInstance([int]$instance) {
        $idx = $instance - 1
        if ($idx -ge 0 -and $idx -lt $controls.Count) {
            return [Win32Helper]::GetText($controls[$idx])
        }
        return ""
    }
    
    function Trigger-TcTab {
        $tcLocator = "[CLASS:$activeClass; INSTANCE:16]"
        $plakaLocator = "[CLASS:$activeClass; INSTANCE:15]"
        
        [Console]::Error.WriteLine("Triggering focus transition on TC to fetch birth date...")
        
        # Temporarily bring Potus window to the foreground to trigger the .NET Validating/Leave focus events
        $originalForeground = [Win32Helper]::GetForegroundWindow()
        $potusParent = [Win32Helper]::FindWindowContaining("Potus Sigortac")
        
        if ($potusParent -ne [IntPtr]::Zero) {
            [Console]::Error.WriteLine("Activating Potus parent window for focus validation...")
            if ([Win32Helper]::IsIconic($potusParent)) {
                [void][Win32Helper]::ShowWindow($potusParent, 9) # SW_RESTORE
                Start-Sleep -Milliseconds 150
            }
            [void][Win32Helper]::SetForegroundWindow($potusParent)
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
        
        # Wait for the birth date (Doğum Tarihi) field to be populated (instance 13 in Potus)
        for ($i = 0; $i -lt 15; $i++) {
            Start-Sleep -Milliseconds 200
            $dob = Get-ByInstance 13
            if ($dob.Trim().Length -gt 5) {
                [Console]::Error.WriteLine("Birth Date populated successfully: $dob")
                break
            }
        }
        
        # Restore the original foreground window
        if ($originalForeground -ne [IntPtr]::Zero -and $originalForeground -ne $potusParent) {
            [void][Win32Helper]::SetForegroundWindow($originalForeground)
        }
    }
    
    $screenTc      = Get-ByInstance 16
    $screenPlaka   = Get-ByInstance 15
    $screenSeri    = Get-ByInstance 14
    
    $cleanTargetPlaka = ($targetPlaka -replace '[^a-zA-Z0-9]', '').ToLower()
    $cleanTargetTc = ($targetTc -replace '[^0-9]', '')
    $cleanTargetSeri = ($targetSeri -replace '[^a-zA-Z0-9]', '').ToLower()

    $cleanScreenPlaka = ($screenPlaka -replace '[^a-zA-Z0-9]', '').ToLower()
    $cleanScreenTc = ($screenTc -replace '[^0-9]', '')
    $cleanScreenSeri = ($screenSeri -replace '[^a-zA-Z0-9]', '').ToLower()
    
    $isAlreadyEqual = ($cleanScreenTc -eq $cleanTargetTc -and $cleanScreenPlaka -eq $cleanTargetPlaka -and $cleanScreenSeri -eq $cleanTargetSeri)
    $isTcAndPlakaEqualButSeriDifferent = ($cleanScreenTc -eq $cleanTargetTc -and $cleanScreenPlaka -eq $cleanTargetPlaka -and $cleanScreenSeri -ne $cleanTargetSeri)
    
    if ($isAlreadyEqual) {
        [Console]::Error.WriteLine("Potus inputs already match target data exactly. Returning current data without bringing app to foreground.")
        $loadedMotor = Get-ByInstance 29
        $loadedSasi  = Get-ByInstance 30
        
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
        [Console]::Error.WriteLine("Potus TC and Plaka match, but Document Number is different. Writing Document Number only...")
        $seriLocator = "[CLASS:$activeClass; INSTANCE:14]"
        $null = $autoit.ControlSetText($winTitle, "", $seriLocator, $targetSeri)
        Start-Sleep -Milliseconds 200
        
        # Trigger focus transition on TC to fetch birth date if empty
        $dob = Get-ByInstance 13
        if (($dob -replace '[^0-9]', '') -eq "") {
            Trigger-TcTab
            # Re-check to avoid clicking EGM query with an empty DOB which pops up a modal error
            $dob = Get-ByInstance 13
            if (($dob -replace '[^0-9]', '') -eq "") {
                Write-Output '{"success":false,"error":"BIRTH_DATE_NOT_LOADED"}'
                exit
            }
        }
        
        # Click "DrpEgmSorgu" to execute EGM Query
        $null = $autoit.ControlClick($winTitle, "", "[NAME:DrpEgmSorgu]")
        
        # Poll and verify motor & chassis numbers
        $egmSuccess = $false
        $loadedSasi = ""
        $loadedMotor = ""
        
        $shouldActivateWindow = $false
        for ($i = 0; $i -lt 15; $i++) {
            Start-Sleep -Seconds 1
            $loadedMotor = Get-ByInstance 29
            $loadedSasi  = Get-ByInstance 30
            if ($loadedSasi.Length -gt 5 -and $loadedMotor.Length -gt 5) {
                $egmSuccess = $true
                break
            }
        }
        
        $result = [ordered]@{
            success     = $true
            egmSuccess  = $egmSuccess
            tc          = $screenTc
            plaka       = $screenPlaka
            belgeNo     = $targetSeri
            motorNo     = $loadedMotor
            sasiNo      = $loadedSasi
        }
        Write-Output ($result | ConvertTo-Json -Compress)
        exit
    }
}


$isAlreadyEmpty = ($screenTc.Trim() -eq "" -and $screenPlaka.Trim() -eq "" -and $screenSeri.Trim() -eq "")

# --- 2. Click "Yeni Teklif Al" button if not already empty ---
if (-not $isAlreadyEmpty) {
    [Console]::Error.WriteLine("Potus inputs have different existing data. Triggering 'Yeni Teklif Al'...")
    $null = $autoit.ControlClick($winTitle, "", "[NAME:BtnYeniTeklifAl]")

    # --- 3. Wait for progressPanel1 to disappear ---
    [Console]::Error.WriteLine("Waiting for Potus loading panel to appear...")
    $appeared = $false
    for ($i = 0; $i -lt 15; $i++) {
        Start-Sleep -Milliseconds 100
        $isVisible = $autoit.ControlCommand($winTitle, "", "[NAME:progressPanel1]", "IsVisible", "")
        if ($isVisible -eq "1") {
            $appeared = $true
            [Console]::Error.WriteLine("Potus loading panel appeared.")
            break
        }
    }

    $loadingGone = $false
    if ($appeared) {
        [Console]::Error.WriteLine("Waiting for Potus loading panel to disappear...")
        for ($i = 0; $i -lt 40; $i++) {
            Start-Sleep -Milliseconds 150
            $isVisible = $autoit.ControlCommand($winTitle, "", "[NAME:progressPanel1]", "IsVisible", "")
            if ($isVisible -ne "1") {
                $loadingGone = $true
                [Console]::Error.WriteLine("Potus loading panel disappeared.")
                break
            }
        }
    } else {
        [Console]::Error.WriteLine("No loading panel detected. Proceeding with safety delay.")
        Start-Sleep -Milliseconds 1000
        $loadingGone = $true
    }

    # Add a short safety delay to let the UI settle completely and clear textboxes
    Start-Sleep -Milliseconds 400

    if (-not $loadingGone) {
        Write-Output '{"success":false,"error":"LOADING_PANEL_TIMEOUT"}'
        exit
    }
} else {
    [Console]::Error.WriteLine("Potus inputs are already empty. Skipping 'Yeni Teklif Al' and loading panel wait.")
}

# Now, write T.C., trigger birth date, write Plaka and Seri directly (no BtnQr clipboard paste)
$tcLocator = "[CLASS:$activeClass; INSTANCE:16]"
$plakaLocator = "[CLASS:$activeClass; INSTANCE:15]"
$seriLocator = "[CLASS:$activeClass; INSTANCE:14]"

[Console]::Error.WriteLine("Writing TC to field...")
$null = $autoit.ControlSetText($winTitle, "", $tcLocator, $targetTc)
Start-Sleep -Milliseconds 200

# Trigger focus transition on TC to fetch birth date if empty
$dob = Get-ByInstance 13
if (($dob -replace '[^0-9]', '') -eq "") {
    Trigger-TcTab
}

[Console]::Error.WriteLine("Writing Plaka and Seri to fields...")
$null = $autoit.ControlSetText($winTitle, "", $plakaLocator, $targetPlaka)
Start-Sleep -Milliseconds 200
$null = $autoit.ControlSetText($winTitle, "", $seriLocator, $targetSeri)
Start-Sleep -Milliseconds 200

# Refresh/update screen variables
$screenTc      = Get-ByInstance 16
$screenPlaka   = Get-ByInstance 15
$screenSeri    = Get-ByInstance 14

$cleanScreenPlaka = ($screenPlaka -replace '[^a-zA-Z0-9]', '').ToLower()
$cleanTargetPlaka = ($targetPlaka -replace '[^a-zA-Z0-9]', '').ToLower()

$cleanScreenTc = ($screenTc -replace '[^0-9]', '')
$cleanTargetTc = ($targetTc -replace '[^0-9]', '')

$cleanScreenSeri = ($screenSeri -replace '[^a-zA-Z0-9]', '').ToLower()
$cleanTargetSeri = ($targetSeri -replace '[^a-zA-Z0-9]', '').ToLower()

# Verification logic
if ($cleanScreenPlaka -ne $cleanTargetPlaka -or $cleanScreenTc -ne $cleanTargetTc -or $cleanScreenSeri -ne $cleanTargetSeri) {
    $errDetail = "Ekrandaki Veri: Plaka='$screenPlaka', TC='$screenTc', Seri='$screenSeri' | Hedef: Plaka='$targetPlaka', TC='$targetTc', Seri='$targetSeri'"
    Write-Output ("{`"success`":false,`"error`":`"DATA_MISMATCH`",`"details`":`"" + $errDetail + "`"}")
    exit
}

# --- 6. Click "DrpEgmSorgu" to execute EGM Query if DOB is populated ---
$dob = Get-ByInstance 13
$egmSuccess = $false
$loadedSasi = ""
$loadedMotor = ""

if (($dob -replace '[^0-9]', '') -ne "") {
    [Console]::Error.WriteLine("Birth date found ($dob). Triggering EGM query...")
    $null = $autoit.ControlClick($winTitle, "", "[NAME:DrpEgmSorgu]")

    # --- 7. Poll and verify motor & chassis numbers ---
    for ($i = 0; $i -lt 15; $i++) {
        Start-Sleep -Seconds 1
        $loadedMotor = Get-ByInstance 29
        $loadedSasi  = Get-ByInstance 30
        if ($loadedSasi.Length -gt 5 -and $loadedMotor.Length -gt 5) {
            $egmSuccess = $true
            break
        }
    }

    # --- 7.5 Re-verify 3 info fields match target data after EGM query ---
    $finalTc = Get-ByInstance 16
    $finalPlaka = Get-ByInstance 15
    $finalSeri = Get-ByInstance 14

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

# --- 8. Bring Potus to foreground at the very end when all work is finished ---
if ($shouldActivateWindow) {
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
