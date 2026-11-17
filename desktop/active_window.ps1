Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Win32Active {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
}
'@ -ErrorAction SilentlyContinue

$hwnd = [Win32Active]::GetForegroundWindow()
if ($hwnd -eq [IntPtr]::Zero) {
    [Console]::Out.Write("")
    exit
}

$sb = New-Object System.Text.StringBuilder 512
[Win32Active]::GetWindowText($hwnd, $sb, 512) | Out-Null
$title = $sb.ToString().Trim()

$procId = [uint32]0
[Win32Active]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
$procName = ""
if ($procId -gt 0) {
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($proc) {
        $procName = $proc.ProcessName
    }
}

if ($title -and $procName) {
    [Console]::Out.Write("$title - $procName")
} elseif ($title) {
    [Console]::Out.Write($title)
} elseif ($procName) {
    [Console]::Out.Write($procName)
} else {
    [Console]::Out.Write("")
}