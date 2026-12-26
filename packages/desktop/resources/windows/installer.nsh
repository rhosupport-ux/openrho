; electron-builder names a one-click per-user install directory after the package name, which every
; channel shares, so OpenRho, OpenRho Beta and OpenRho Dev all installed into one "@openrhodesktop"
; directory and each channel's installer and uninstaller replaced or deleted the others' files.
; Each channel now installs into a directory named after its app ID, like its data directory.
; Only the installer moves, and NSIS rejects a variable that the uninstaller build never sets.
!ifndef BUILD_UNINSTALLER
  Var /GLOBAL sharedInstallDir
!endif

; Rho, the orb, is this program started with --orb and has its own entry in the Start menu. A preview channel's entry
; carries its name, so it does not take the place of OpenRho's.
!if "${PRODUCT_NAME}" == "OpenRho"
  !define ORB_SHORTCUT "Rho"
!else
  !define ORB_SHORTCUT "Rho (${PRODUCT_NAME})"
!endif

!macro customInit
  StrCpy $sharedInstallDir ""
  ${StdUtils.GetParentPath} $R0 $INSTDIR
  ${If} $INSTDIR == "$R0\${APP_FILENAME}"
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      StrCpy $sharedInstallDir $INSTDIR
      ; The old uninstaller would delete every channel's files from the shared directory, so the
      ; install skips it and removes only this channel's files afterwards. The install writes the
      ; uninstall entry again for the new directory.
      DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
      !ifdef UNINSTALL_REGISTRY_KEY_2
        DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
      !endif
    ${EndIf}
    StrCpy $INSTDIR "$R0\${APP_ID}"
  ${EndIf}
!macroend

!macro customInstall
  ; Chromium's sandbox needs read/execute access to the installed runtime files.
  ; https://github.com/electron/electron/issues/49143#issuecomment-3618354787
  nsExec::ExecToLog '"$SYSDIR\icacls.exe" "$INSTDIR" /grant "*S-1-15-2-2:(OI)(CI)(RX)"'
  Pop $0
  !insertmacro leaveSharedInstall
  CreateShortCut "$SMPROGRAMS\${ORB_SHORTCUT}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--orb" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
!macroend

; Removes this channel's files from the shared directory, and the directory with the files every
; channel shared once no other channel's uninstaller is left in it. A taskbar pin still starts the
; old executable, so it is pointed at the new one.
!macro leaveSharedInstall
  ${If} $sharedInstallDir != ""
    Delete "$sharedInstallDir\${APP_EXECUTABLE_FILENAME}"
    Delete "$sharedInstallDir\${UNINSTALL_FILENAME}"
    !insertmacro removeStagedUpdates $sharedInstallDir
    FindFirst $R0 $R1 "$sharedInstallDir\Uninstall *.exe"
    FindClose $R0
    ${If} $R1 == ""
      RMDir /r $sharedInstallDir
    ${EndIf}
    ${If} ${FileExists} "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk"
      CreateShortCut "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
      WinShell::SetLnkAUMI "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "${APP_ID}"
    ${EndIf}
  ${EndIf}
!macroend

; An update runs the old uninstaller with --updated and must leave the running background service and its program
; alone. Only a person removing the app gets here past isUpdated.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    !insertmacro removeStagedUpdates $INSTDIR
    ; The program of the background service lies in a folder other programs of ours may use too
    ; (src/main/service/engine-place.ts). It goes with the last of them; a copy in the app's own data always goes.
    !insertmacro leaveEngine
    ; The orb's entry in the Start menu, and its own "Start with Windows" (src/main/service/orb-login.ts).
    Delete "$SMPROGRAMS\${ORB_SHORTCUT}.lnk"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}.orb"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}.orb"
    ; "Start with Windows" (src/main/service/phone.ts), and the switch Task Manager keeps beside it.
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    !insertmacro removeServiceProgram "$APPDATA\${APP_ID}\cli"
    ; The updater's copy of this installer, and an update it has downloaded.
    !ifdef APP_INSTALLER_STORE_FILE
      Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
      ${StdUtils.GetParentPath} $R8 "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
      ${If} $R8 != ""
        RMDir /r "$R8\pending"
        RMDir $R8
      ${EndIf}
    !endif
  ${EndIf}
!macroend

; Takes this app out of the engine folder's list of users, and removes the folder when no other installed program is left.
; users\<app id>.path holds a program's path as UTF-16 without a mark in front; one whose program is gone does not count.
!macro leaveEngine
  ${StdUtils.GetParentPath} $R8 $INSTDIR
  StrCpy $R8 "$R8\ai.rhobear.engine"
  Delete "$R8\users\${APP_ID}.json"
  Delete "$R8\users\${APP_ID}.path"
  StrCpy $2 ""
  FindFirst $R9 $R7 "$R8\users\*.path"
  ${DoWhile} $R7 != ""
    ClearErrors
    FileOpen $3 "$R8\users\$R7" r
    ${IfNot} ${Errors}
      FileReadUTF16LE $3 $4
      FileClose $3
      ${If} $4 != ""
      ${AndIf} ${FileExists} "$4"
        StrCpy $2 "used"
      ${EndIf}
    ${EndIf}
    FindNext $R9 $R7
  ${Loop}
  FindClose $R9
  ${If} $2 == ""
    ; No other installed program of ours is left: the command in the terminal goes with the folder.
    !insertmacro removeCommandPath "$R8\bin"
    !insertmacro removeServiceProgram "$R8"
  ${EndIf}
!macroend

; The app puts the folder of the rho.cmd command link on the person's own PATH (src/main/service/command-link.ts).
; The uninstaller takes it out again. PowerShell does the whole read and write: NSIS strings stop at 1,024 signs, and a
; long PATH must never be cut. Entries such as %USERPROFILE%\bin stay as written. The PATH stays inside PowerShell;
; only the short folder name crosses over.
!macro removeCommandPath FOLDER
  InitPluginsDir
  FileOpen $0 "$PLUGINSDIR\openrho-command-path.ps1" w
  FileWrite $0 "$$folder = $$env:OPENRHO_COMMAND_FOLDER$\r$\n"
  FileWrite $0 "if (-not $$folder) { exit 0 }$\r$\n"
  FileWrite $0 "$$ErrorActionPreference = 'Stop'$\r$\n"
  FileWrite $0 "$$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $$true)$\r$\n"
  FileWrite $0 "$$path = $$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)$\r$\n"
  FileWrite $0 "if (-not $$path) { exit 0 }$\r$\n"
  FileWrite $0 "$$keep = @($$path -split ';' | Where-Object { $$_ -eq '' -or [Environment]::ExpandEnvironmentVariables($$_).TrimEnd('\','/') -ne $$folder.TrimEnd('\','/') })$\r$\n"
  FileWrite $0 "$$next = $$keep -join ';'$\r$\n"
  FileWrite $0 "if ($$next -eq $$path) { exit 0 }$\r$\n"
  FileWrite $0 "if ($$next) { $$key.SetValue('Path', $$next, [Microsoft.Win32.RegistryValueKind]::ExpandString) } else { $$key.DeleteValue('Path', $$false) }$\r$\n"
  FileWrite $0 "[Environment]::SetEnvironmentVariable('OPENRHO_PATH_CHANGED', $$null, 'User')$\r$\n"
  FileClose $0
  System::Call 'kernel32::SetEnvironmentVariable(t "OPENRHO_COMMAND_FOLDER", t "${FOLDER}")'
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\openrho-command-path.ps1"'
  Pop $0
!macroend

; The background service outlives the app, and Windows does not delete a running program: stop it, then remove it. A
; stopped process can hold its file a moment longer, so this tries for up to 10 s.
!macro removeServiceProgram DIR
  StrCpy $1 0
  ${DoWhile} ${FileExists} "${DIR}\*.*"
    !insertmacro stopProcessesIn "${DIR}"
    RMDir /r "${DIR}"
    IntOp $1 $1 + 1
    ${If} $1 >= 50
      ${ExitDo}
    ${EndIf}
    Sleep 200
  ${Loop}
!macroend

; Stops every process whose program lies under DIR.
!macro stopProcessesIn DIR
  System::Call "kernel32::CreateToolhelp32Snapshot(i 2, i 0) p .R0"
  ${If} $R0 <> -1
    ; PROCESSENTRY32W for the 32-bit uninstaller: nine 4-byte fields, then WCHAR szExeFile[260].
    System::Alloc 556
    Pop $R1
    System::Call "*$R1(i 556)"
    StrLen $R6 "${DIR}\"
    System::Call "kernel32::Process32FirstW(p R0, p R1) i .R2"
    ${DoWhile} $R2 != 0
      System::Call "*$R1(i, i, i .R3)"
      ; PROCESS_QUERY_LIMITED_INFORMATION and PROCESS_TERMINATE.
      System::Call "kernel32::OpenProcess(i 0x1001, i 0, i R3) p .R4"
      ${If} $R4 != 0
        StrCpy $R5 ""
        System::Call "kernel32::QueryFullProcessImageNameW(p R4, i 0, w .R5, *i ${NSIS_MAX_STRLEN}) i .R7"
        StrCpy $R5 $R5 $R6
        ${If} $R7 != 0
        ${AndIf} $R5 == "${DIR}\"
          System::Call "kernel32::TerminateProcess(p R4, i 1)"
        ${EndIf}
        System::Call "kernel32::CloseHandle(p R4)"
      ${EndIf}
      System::Call "kernel32::Process32NextW(p R0, p R1) i .R2"
    ${Loop}
    System::Free $R1
    System::Call "kernel32::CloseHandle(p R0)"
  ${EndIf}
!macroend

; The stock check starts Windows PowerShell up to five times per installer and again in the old
; uninstaller, about 1.2 s each. This walks the process list in-process instead and keeps the stock
; behaviour: stop every process whose image lives under $INSTDIR. An update gives the quitting app
; 10 s to exit on its own; a manual install asks first, then stops it at once.
!macro customCheckAppRunning
  System::Call "kernel32::GetCurrentProcessId() i .R9"
  ; $R8 is the tick count after which processes still running are terminated.
  System::Call "kernel32::GetTickCount() i .R8"
  IntOp $R8 $R8 + 10000
  StrCpy $0 ""

  ${Do}
    System::Call "kernel32::GetTickCount() i .r1"
    IntOp $1 $1 - $R8
    StrCpy $R7 0
    System::Call "kernel32::CreateToolhelp32Snapshot(i 2, i 0) p .R0"
    ${If} $R0 <> -1
      ; PROCESSENTRY32W for the 32-bit installer: nine 4-byte fields, then WCHAR szExeFile[260].
      System::Alloc 556
      Pop $R1
      System::Call "*$R1(i 556)"
      System::Call "kernel32::Process32FirstW(p R0, p R1) i .R2"
      ${DoWhile} $R2 != 0
        System::Call "*$R1(i, i, i .R3)"
        ${If} $R3 != $R9
          System::Call "kernel32::OpenProcess(i 0x1000, i 0, i R3) p .R4"
          ${If} $R4 != 0
            System::Call "kernel32::QueryFullProcessImageNameW(p R4, i 0, w .R5, *i ${NSIS_MAX_STRLEN}) i .R6"
            System::Call "kernel32::CloseHandle(p R4)"
            ${If} $R6 != 0
              ; A channel leaving the shared directory stops its own app there, but not the others'.
              StrCpy $2 0
              !ifndef BUILD_UNINSTALLER
                ${If} $sharedInstallDir != ""
                ${AndIf} $R5 == "$sharedInstallDir\${APP_EXECUTABLE_FILENAME}"
                  StrCpy $2 1
                ${EndIf}
              !endif
              StrLen $R6 "$INSTDIR\"
              StrCpy $R5 $R5 $R6
              ${If} $R5 == "$INSTDIR\"
                StrCpy $2 1
              ${EndIf}
              ${If} $2 == 1
                IntOp $R7 $R7 + 1
                ${If} $1 >= 0
                  System::Call "kernel32::OpenProcess(i 1, i 0, i R3) p .R4"
                  ${If} $R4 != 0
                    System::Call "kernel32::TerminateProcess(p R4, i 1)"
                    System::Call "kernel32::CloseHandle(p R4)"
                  ${EndIf}
                ${EndIf}
              ${EndIf}
            ${EndIf}
          ${EndIf}
        ${EndIf}
        System::Call "kernel32::Process32NextW(p R0, p R1) i .R2"
      ${Loop}
      System::Free $R1
      System::Call "kernel32::CloseHandle(p R0)"
    ${EndIf}

    ${If} $R7 == 0
      ${ExitDo}
    ${EndIf}

    ${If} $0 == ""
      StrCpy $0 "running"
      ${IfNot} ${isUpdated}
        ${If} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDCANCEL`
          Quit
        ${EndIf}
        System::Call "kernel32::GetTickCount() i .R8"
      ${EndIf}
      DetailPrint "$(appClosing)"
      !ifmacrodef setInstallStatus
        !insertmacro setInstallStatus "$(appClosing)"
      !endif
    ${ElseIf} $1 >= 8000
      ; A stopped program can stay in the list for some seconds on a slow computer. 2 s asked people for nothing.
      ${If} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDCANCEL`
        Quit
      ${EndIf}
      System::Call "kernel32::GetTickCount() i .R8"
    ${EndIf}

    !ifmacrodef advanceInstallProgress
      !insertmacro advanceInstallProgress 300 5400
    !endif
    Sleep 100
  ${Loop}
!macroend

; Staged updates. Once an update has downloaded, the running app starts its installer with --stage.
; That unpacks the app next to the install directory, as "<install dir>.update-<payload hash>",
; while the user keeps working. After the restart, the install renames that directory into place
; instead of decompressing 700 MB. Anything unexpected falls back to the normal extraction.
!macro removeStagedUpdates DIR
  RMDir /r "${DIR}.staging"
  ${StdUtils.GetParentPath} $R8 "${DIR}"
  FindFirst $R9 $R7 "${DIR}.update-*"
  ${DoWhile} $R7 != ""
    RMDir /r "$R8\$R7"
    FindNext $R9 $R7
  ${Loop}
  FindClose $R9
!macroend

!ifndef BUILD_UNINSTALLER
!ifdef APP_64 | APP_ARM64
  !ifdef APP_64 & APP_ARM64
    !error "Staged updates expect one architecture per installer"
  !endif
  !ifdef APP_ARM64
    !define STAGED_PACKAGE "${APP_ARM64}"
    !define STAGED_PACKAGE_HASH "${APP_ARM64_HASH}"
    !define STAGED_PACKAGE_SIZE "${APP_ARM64_UNPACKED_SIZE}"
  !else
    !define STAGED_PACKAGE "${APP_64}"
    !define STAGED_PACKAGE_HASH "${APP_64_HASH}"
    !define STAGED_PACKAGE_SIZE "${APP_64_UNPACKED_SIZE}"
  !endif

  ; Runs first in .onInit, before the single-instance check, and exits 0 only when this payload is staged.
  !macro preInit
    ${StdUtils.TestParameter} $R0 "stage"
    ${If} $R0 == "true"
      SetErrorLevel 2
      ReadRegStr $R1 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${If} $R1 != ""
      ${AndIf} ${FileExists} "$R1\${APP_EXECUTABLE_FILENAME}"
        ; Leave room for the staged copy and as much again, in MB.
        ${DriveSpace} "$R1" "/D=F /S=M" $R2
        IntOp $R3 ${STAGED_PACKAGE_SIZE} / 512
        ; Stage beside the directory the install will use, which customInit moves out of the shared one.
        ${StdUtils.GetParentPath} $R5 $R1
        ${If} $R1 == "$R5\${APP_FILENAME}"
          !insertmacro removeStagedUpdates $R1
          StrCpy $R1 "$R5\${APP_ID}"
        ${EndIf}
        StrCpy $R4 "${STAGED_PACKAGE_HASH}" 16
        ; The app stages its downloaded update again on every start until it installs. Staging renames the
        ; directory into place only once it is complete, so a copy of this payload is kept instead of unpacked again.
        ${If} ${FileExists} "$R1.update-$R4\${APP_EXECUTABLE_FILENAME}"
          SetErrorLevel 0
        ${ElseIf} $R2 > $R3
          !insertmacro removeStagedUpdates $R1
          InitPluginsDir
          ; Stored like the template's copy, so the installer keeps one copy of the payload.
          !ifdef COMPRESS
            SetCompress off
          !endif
          File /oname=$PLUGINSDIR\staged.7z "${STAGED_PACKAGE}"
          !ifdef COMPRESS
            SetCompress "${COMPRESS}"
          !endif
          ClearErrors
          SetOutPath "$R1.staging"
          ${IfNot} ${Errors}
            Nsis7z::Extract "$PLUGINSDIR\staged.7z"
            SetOutPath $PLUGINSDIR
            ClearErrors
            Rename "$R1.staging" "$R1.update-$R4"
            ${IfNot} ${Errors}
              SetErrorLevel 0
            ${EndIf}
          ${EndIf}
        ${EndIf}
      ${EndIf}
      Quit
    ${EndIf}
  !macroend

  ; Called by the patched app-builder-lib template in place of extraction. Sets $R0 to "installed"
  ; when it moved the staged app into the empty install directory.
  !macro customInstallStagedApp
    StrCpy $R0 ""
    StrCpy $R1 "${STAGED_PACKAGE_HASH}" 16
    ${If} ${FileExists} "$INSTDIR.update-$R1\${APP_EXECUTABLE_FILENAME}"
      !ifmacrodef setInstallStatus
        !insertmacro setInstallStatus "$(applyingStaged)"
      !endif
      SetOutPath $PLUGINSDIR
      ; Removes the directory only while it is empty, so the rename never mixes two versions.
      RMDir $INSTDIR
      ClearErrors
      Rename "$INSTDIR.update-$R1" $INSTDIR
      ${IfNot} ${Errors}
        StrCpy $R0 "installed"
        !ifmacrodef setInstallProgress
          !insertmacro setInstallProgress 22500
        !endif
      ${EndIf}
      SetOutPath $INSTDIR
    ${EndIf}
    !insertmacro removeStagedUpdates $INSTDIR
  !macroend
!endif
!endif
