On Error Resume Next

Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

strLocalAppData = WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
strAppData = WshShell.ExpandEnvironmentStrings("%APPDATA%")
strExe = strLocalAppData & "\Programs\sr-track\SR TRACK.exe"
strConfig = strAppData & "\sr-track\steady_rabbit_config.json"
strAppDataDir = strAppData & "\sr-track"

' Never lock the installation folder as CWD during NSIS updates
If fso.FolderExists(strAppDataDir) Then
    WshShell.CurrentDirectory = strAppDataDir
End If

' Ensure strictly 1 supervisor instance runs
Set objWMIService = GetObject("winmgmts:\\.\root\cimv2")
Set colWscript = objWMIService.ExecQuery("SELECT * FROM Win32_Process WHERE Name = 'wscript.exe'")
wscriptCount = 0
For Each p In colWscript
    If InStr(LCase(p.CommandLine), "supervisor.vbs") > 0 Then
        wscriptCount = wscriptCount + 1
    End If
Next
If wscriptCount > 1 Then
    WScript.Quit
End If

updatingCycles = 0

Do
    WScript.Sleep 3000

    dayOfWeek = Weekday(Date)
    isWeekday = (dayOfWeek <> 1 And dayOfWeek <> 7)

    ' Check if user is on break or update is in progress
    isOnBreak = False
    isUpdating = False
    If fso.FileExists(strConfig) Then
        Set file = fso.OpenTextFile(strConfig, 1)
        If Err.Number = 0 Then
            content = file.ReadAll
            file.Close
            If InStr(content, """isOnBreak"":true") > 0 Then
                isOnBreak = True
            End If
            If InStr(content, """isUpdating"":true") > 0 Then
                isUpdating = True
            End If
        End If
        Err.Clear
    End If

    If isUpdating Then
        updatingCycles = updatingCycles + 1
    Else
        updatingCycles = 0
    End If

    ' Check if NSIS installer is actively executing before attempting recovery
    setupRunning = False
    If isUpdating And updatingCycles > 10 Then
        Set colSetup = objWMIService.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name = 'SR-TRACK-Setup.exe'")
        If Err.Number = 0 Then
            For Each sp In colSetup
                setupRunning = True
                Exit For
            Next
        End If
        Err.Clear
        If setupRunning Then
            updatingCycles = 10
        End If
    End If

    ' Pause up to ~45s while installer swaps SR TRACK.exe, then recover automatically if it stayed closed
    allowRevive = False
    If isUpdating And updatingCycles > 15 And Not setupRunning And Not isOnBreak Then
        allowRevive = True
    ElseIf isWeekday And Not isOnBreak And Not isUpdating Then
        allowRevive = True
    End If

    If allowRevive Then
        Set objWMIService = GetObject("winmgmts:\\.\root\cimv2")
        Set colProcesses = objWMIService.ExecQuery("SELECT * FROM Win32_Process WHERE Name = 'SR TRACK.exe'")

        If Err.Number = 0 Then
            mainProcCount = 0
            For Each p In colProcesses
                If InStr(LCase(p.CommandLine), "--type=") = 0 Then
                    mainProcCount = mainProcCount + 1
                End If
            Next

            If mainProcCount = 0 Then
                If fso.FileExists(strExe) Then
                    WshShell.Run """" & strExe & """ --hidden", 0, False
                    updatingCycles = 0
                    WScript.Sleep 5000
                End If
            Else
                updatingCycles = 0
            End If
        End If
        Err.Clear
    End If
Loop
