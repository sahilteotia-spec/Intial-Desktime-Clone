On Error Resume Next

Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

strLocalAppData = WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
strAppData = WshShell.ExpandEnvironmentStrings("%APPDATA%")
strExe = strLocalAppData & "\Programs\sr-track\SR TRACK.exe"
strConfig = strAppData & "\sr-track\steady_rabbit_config.json"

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

Do
    WScript.Sleep 3000

    ' 1. Do not revive on weekends: Sunday = 1, Saturday = 7
    dayOfWeek = Weekday(Date)
    If dayOfWeek <> 1 And dayOfWeek <> 7 Then

        ' 2. Check if user is on 30m break or update is in progress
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

        If Not isOnBreak And Not isUpdating Then
            ' 3. Query running processes for SR TRACK.exe
            Set objWMIService = GetObject("winmgmts:\\.\root\cimv2")
            Set colProcesses = objWMIService.ExecQuery("SELECT * FROM Win32_Process WHERE Name = 'SR TRACK.exe'")

            If Err.Number = 0 Then
                If colProcesses.Count = 0 Then
                    If fso.FileExists(strExe) Then
                        WshShell.Run """" & strExe & """", 1, False
                        WScript.Sleep 5000
                    End If
                End If
            End If
            Err.Clear
        End If

    End If
Loop
