!macro customInit
  ; Terminate any running instance of the application before files are replaced
  DetailPrint "Terminating running instances of ${APP_EXECUTABLE_FILENAME}..."
  nsExec::Exec 'taskkill /f /im "${APP_EXECUTABLE_FILENAME}" /t'
  nsExec::Exec 'taskkill /f /im wscript.exe'
  Sleep 1000
!macroend

!macro customUnInstall
  DetailPrint "Terminating running instances of ${APP_EXECUTABLE_FILENAME} before uninstall..."
  nsExec::Exec 'taskkill /f /im "${APP_EXECUTABLE_FILENAME}" /t'
  nsExec::Exec 'taskkill /f /im wscript.exe'
  Sleep 1000
!macroend
