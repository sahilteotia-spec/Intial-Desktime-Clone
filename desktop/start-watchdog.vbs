' Steady Rabbit - Silent Watchdog Launcher (VBScript)
' Runs watchdog.js completely invisible without CMD or console windows.
Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

strScriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
strWatchdog = strScriptDir & "\watchdog.js"

' Check if Electron runner or Node is available
strCmd = "node """ & strWatchdog & """"
WshShell.Run strCmd, 0, False
