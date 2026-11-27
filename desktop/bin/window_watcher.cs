using System;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

class WindowWatcher {
    [DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    static void Main(string[] args) {
        Console.OutputEncoding = Encoding.UTF8;
        string lastOutput = "";
        StringBuilder sb = new StringBuilder(1024);

        // One-shot mode if "--once" passed
        bool once = args.Length > 0 && args[0] == "--once";

        do {
            try {
                IntPtr hwnd = GetForegroundWindow();
                if (hwnd != IntPtr.Zero) {
                    sb.Clear();
                    GetWindowText(hwnd, sb, 1024);
                    string title = sb.ToString().Trim();

                    uint procId = 0;
                    GetWindowThreadProcessId(hwnd, out procId);
                    string procName = "";
                    if (procId > 0) {
                        try {
                            using (var proc = Process.GetProcessById((int)procId)) {
                                procName = proc.ProcessName;
                            }
                        } catch {}
                    }

                    string full;
                    if (!string.IsNullOrEmpty(title) && !string.IsNullOrEmpty(procName)) {
                        full = title + " - " + procName;
                    } else if (!string.IsNullOrEmpty(title)) {
                        full = title;
                    } else {
                        full = procName;
                    }

                    if (full != lastOutput || once) {
                        lastOutput = full;
                        Console.WriteLine(full);
                        Console.Out.Flush();
                    }
                }
            } catch {}

            if (once) break;
            Thread.Sleep(500);
        } while (true);
    }
}
