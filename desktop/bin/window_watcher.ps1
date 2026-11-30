[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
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

$sb = New-Object System.Text.StringBuilder 1024
$lastOutput = ""

while ($true) {
    try {
        $hwnd = [Win32Active]::GetForegroundWindow()
        if ($hwnd -ne [IntPtr]::Zero) {
            $sb.Clear() | Out-Null
            [Win32Active]::GetWindowText($hwnd, $sb, 1024) | Out-Null
            $title = $sb.ToString().Trim()

            $procId = [uint32]0
            [Win32Active]::GetWindowThreadProcessId($hwnd, [ref]$procId) | Out-Null
            $procName = ""
            if ($procId -gt 0) {
                try {
                    $p = [System.Diagnostics.Process]::GetProcessById($procId)
                    $procName = $p.ProcessName
                } catch {}
            }

            $full = if ($title -and $procName) {
                "$title - $procName"
            } elseif ($title) {
                $title
            } else {
                $procName
            }

            if ($full -and ($full -ne $lastOutput -or $lastOutput -eq "")) {
                $lastOutput = $full
                [Console]::Out.WriteLine($full)
                [Console]::Out.Flush()
            }
        }
    } catch {}
    [System.Threading.Thread]::Sleep(500)
}
