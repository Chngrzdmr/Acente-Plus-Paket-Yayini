[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

# Load UI Automation Assemblies
if (-not ([System.Management.Automation.PSTypeName]'System.Windows.Automation.AutomationElement').Type) {
    try {
        Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop
        Add-Type -AssemblyName UIAutomationTypes -ErrorAction Stop
    }
    catch {
        $wpfPath = "$env:windir\Microsoft.NET\Framework\v4.0.30319\WPF"
        if ([IntPtr]::Size -eq 8) { $wpfPath = "$env:windir\Microsoft.NET\Framework64\v4.0.30319\WPF" }
        if (Test-Path "$wpfPath\UIAutomationTypes.dll") { [void][System.Reflection.Assembly]::LoadFile("$wpfPath\UIAutomationTypes.dll") }
        if (Test-Path "$wpfPath\UIAutomationClient.dll") { [void][System.Reflection.Assembly]::LoadFile("$wpfPath\UIAutomationClient.dll") }
    }
}

$clickerExePath = "$env:TEMP\UiaClicker.exe"
if (-not (Test-Path $clickerExePath)) {
    $csharpSource = @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

public class Program {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, uint dwData, UIntPtr dwExtraInfo);

    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;

    public static int Main(string[] args) {
        string targetButtonName = args.Length > 0 ? args[0] : "Egm Sorgula";
        IntPtr hwnd = IntPtr.Zero;
        EnumWindows((h, l) => {
            var sb = new StringBuilder(512);
            GetWindowText(h, sb, 512);
            if (sb.ToString().IndexOf("Sorgulama Ekran", StringComparison.OrdinalIgnoreCase) >= 0 || sb.ToString().IndexOf("Veri Y", StringComparison.OrdinalIgnoreCase) >= 0) {
                hwnd = h;
                return false;
            }
            return true;
        }, IntPtr.Zero);

        if (hwnd == IntPtr.Zero) return 1;
        AutomationElement targetWindow = AutomationElement.FromHandle(hwnd);
        if (targetWindow == null) return 2;

        Condition cond = new PropertyCondition(AutomationElement.NameProperty, targetButtonName);
        AutomationElement btn = targetWindow.FindFirst(TreeScope.Descendants, cond);
        if (btn == null) {
            AutomationElementCollection all = targetWindow.FindAll(TreeScope.Descendants, Condition.TrueCondition);
            foreach (AutomationElement item in all) {
                try {
                    if (item.Current.Name.ToLower().Contains(targetButtonName.ToLower())) {
                        btn = item;
                        break;
                    }
                } catch {}
            }
        }
        if (btn == null) return 3;

        object patternObj;
        if (btn.TryGetCurrentPattern(InvokePattern.Pattern, out patternObj)) {
            ((InvokePattern)patternObj).Invoke();
            return 0;
        }
        System.Windows.Rect rect = btn.Current.BoundingRectangle;
        if (rect != System.Windows.Rect.Empty && rect.Width > 0) {
            int cx = (int)(rect.Left + rect.Width / 2);
            int cy = (int)(rect.Top + rect.Height / 2);
            SetCursorPos(cx, cy);
            mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
            Thread.Sleep(30);
            mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
            return 0;
        }
        return 4;
    }
}
"@
    try {
        $srcPath = Join-Path $env:TEMP "UiaClicker.cs"
        Set-Content -Path $srcPath -Value $csharpSource -Encoding UTF8
        $cscPath = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
        if (-not (Test-Path $cscPath)) { $cscPath = "$env:SystemRoot\Microsoft.NET\Framework\v4.0.30319\csc.exe" }
        $wpfPath = "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\WPF"
        if (-not (Test-Path $wpfPath)) { $wpfPath = "$env:SystemRoot\Microsoft.NET\Framework\v4.0.30319\WPF" }
        & $cscPath /target:exe /out:$clickerExePath /lib:$wpfPath /reference:UIAutomationClient.dll, UIAutomationTypes.dll, WindowsBase.dll $srcPath | Out-Null
        Remove-Item -Path $srcPath -ErrorAction SilentlyContinue
    }
    catch {}
}
 
if (Test-Path $clickerExePath) {
    & $clickerExePath "Egm Sorgula" "Sorgulama Ekran" | Out-Null
    Write-Output '{"success":true}'
}
else {
    Write-Output '{"success":false,"error":"CLICKER_NOT_FOUND"}'
}
