; What a Windows update shows (electron-builder reads this file by itself; see its templates/nsis).
;
; The app starts its installer silently, and installing takes a few minutes, so an update used to look like a crash
; (Tolu, 23 Dec 2026). An update now opens a small window that says what is happening, asks nothing and closes by
; itself. This is the new version's installer, so it works from any older version too. A first install is unchanged.

!macro customInit
  ${if} ${isUpdated}
    SetSilent normal
  ${endif}
!macroend

; "For everyone or only me?" was answered at the first install.
!macro customInstallMode
  ${if} ${isUpdated}
    ${if} $hasPerMachineInstallation == "1"
      StrCpy $isForceMachineInstall "1"
    ${else}
      StrCpy $isForceCurrentInstall "1"
    ${endif}
  ${endif}
!macroend

; The page that installs. Defined right before it, so this belongs to that page only.
!macro customPageAfterChangeDir
  Function showUpdate
    ${ifNot} ${isUpdated}
      Return
    ${endif}
    !insertmacro MUI_HEADER_TEXT "Updating ${PRODUCT_NAME}" "This takes a few minutes."
    ; Nothing to press: it closes by itself.
    GetDlgItem $0 $HWNDPARENT 1
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 2
    ShowWindow $0 ${SW_HIDE}
    GetDlgItem $0 $HWNDPARENT 3
    ShowWindow $0 ${SW_HIDE}
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $1 $0 1006
    SendMessage $1 ${WM_SETTEXT} 0 "STR:Installing the new version..."
    SendMessage $1 ${WM_GETFONT} 0 0 $3
    ; Nearly all the time goes into one step the installer cannot measure, so the bar keeps moving instead of filling:
    ; PBS_MARQUEE on GWL_STYLE, then PBM_SETMARQUEE.
    GetDlgItem $2 $0 1004
    System::Call 'user32::GetWindowLong(p r2, i -16) i .r4'
    IntOp $4 $4 | 0x08
    System::Call 'user32::SetWindowLong(p r2, i -16, i r4)'
    SendMessage $2 0x40A 1 30
    ; Two lines under the bar, in the same font.
    System::Call '*(i, i, i, i) p .r4'
    System::Call 'user32::GetWindowRect(p r2, p r4)'
    System::Call 'user32::MapWindowPoints(p 0, p r0, p r4, i 2)'
    System::Call '*$4(i .r5, i .r6, i .r7, i .r8)'
    System::Free $4
    IntOp $7 $7 - $5
    IntOp $9 $8 - $6
    IntOp $8 $8 + $9
    IntOp $9 $9 * 4
    ${if} ${isForceRun}
      StrCpy $4 "${PRODUCT_NAME} opens again when this is done.$\r$\nYour jobs, messages and settings are kept."
    ${else}
      StrCpy $4 "Your jobs, messages and settings are kept."
    ${endif}
    System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t r4, i 0x50000000, i r5, i r8, i r7, i r9, p r0, p 0, p 0, p 0) p .r2'
    SendMessage $2 ${WM_SETFONT} $3 1
  FunctionEnd
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW showUpdate
!macroend

; The last page (Finish, with "Run") is for a first install.
!macro customFinishPage
  Function StartApp
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_FINISH
!macroend

; "Restart to update" opens the app again; an update installed on quitting does not. The template opens it only after a
; silent install.
!macro customInstall
  ${if} ${isUpdated}
  ${andIf} ${isForceRun}
    ${ifNot} ${Silent}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${endif}
  ${endif}
!macroend
