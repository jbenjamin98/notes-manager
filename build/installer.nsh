; Friendlier words for the installer. Included by electron-builder (nsis.include).

!macro customHeader
  ShowInstDetails show
  ShowUninstDetails show
  !define MUI_WELCOMEPAGE_TITLE "Welcome, star-gazer"
  !define MUI_WELCOMEPAGE_TEXT "You are about to give your notes a night sky.$\r$\n$\r$\nNote Manager keeps your notes as plain files on this computer, links every person, company and project it finds, and shows how it all connects.$\r$\n$\r$\nNo admin rights, no account, nothing leaves your machine unless you ask it to.$\r$\n$\r$\nClick Install to light the first star."
  !define MUI_FINISHPAGE_TITLE "Lift-off complete"
  !define MUI_FINISHPAGE_TEXT "Note Manager is installed and your notes have a new home.$\r$\n$\r$\nTip: press Ctrl+Shift+Space from anywhere to capture a task without leaving what you are doing."
  !define MUI_FINISHPAGE_RUN_TEXT "Open Note Manager and meet the stars"
!macroend

!macro customInstall
  DetailPrint "Charting the night sky..."
  Sleep 250
  DetailPrint "Teaching your notes to find each other..."
  Sleep 250
  DetailPrint "Politely asking the Tuesday meeting to stay in one place..."
  Sleep 250
  DetailPrint "Lighting the first star. Welcome."
!macroend

; Uninstalling asks what to do with the data; keeping it is the default. Upgrades (isUpdated) and
; silent uninstalls never ask and never remove anything.
!macro customUnInstall
  ${ifNot} ${isUpdated}
  ${andIfNot} ${Silent}
    InitPluginsDir
    File "/oname=$PLUGINSDIR\uninstall-data.ps1" "${BUILD_RESOURCES_DIR}\uninstall-data.ps1"
    StrCpy $R8 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "$PLUGINSDIR\uninstall-data.ps1"'
    nsExec::ExecToStack '$R8 -PrintVault'
    Pop $R0
    Pop $R7
    StrCpy $R9 ""

    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your settings, saved sign-ins, AI key and search index?$\r$\n$\r$\nChoose No to keep them for the next install." /SD IDNO IDNO +2
    StrCpy $R9 "-AppData"

    MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Also remove your notes?$\r$\n$\r$\nThe notes, inbox, attachments and system folders in:$\r$\n$R7$\r$\nwill be moved to the Recycle Bin.$\r$\n$\r$\nChoose No to keep your notes." /SD IDNO IDNO +2
    StrCpy $R9 "$R9 -Notes"

    ${if} $R9 != ""
      nsExec::ExecToLog '$R8 $R9'
      Pop $R0
      ${if} $R0 != 0
        MessageBox MB_OK|MB_ICONEXCLAMATION "Some data could not be removed. Your notes folder is:$\r$\n$R7$\r$\nSettings are in:$\r$\n$APPDATA\notes-manager" /SD IDOK
      ${endIf}
    ${endIf}
  ${endIf}
  DetailPrint "Only what you asked for is leaving."
!macroend
