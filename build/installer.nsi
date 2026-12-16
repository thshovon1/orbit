; Orbit for Windows installer (NSIS 3, Modern UI 2).
; Built by scripts/build-win.mjs:
;   makensis -DVERSION=1.0.0 -DSRC=<release/win-unpacked> -DOUTFILE=<release/Orbit-Setup-1.0.0-x64.exe> build/installer.nsi
;
; Per-user install (no administrator needed) to %LOCALAPPDATA%\Programs\Orbit, like VS Code's
; user installer. The uninstaller is written at install time. Silent: Orbit-Setup.exe /S

Unicode true
ManifestDPIAware true
ManifestSupportedOS Win10
SetCompressor /SOLID lzma
SetCompressorDictSize 64
RequestExecutionLevel user

!ifndef VERSION
  !error "Pass -DVERSION=x.y.z"
!endif
!ifndef SRC
  !error "Pass -DSRC=<path to win-unpacked>"
!endif
!ifndef OUTFILE
  !define OUTFILE "Orbit-Setup-${VERSION}-x64.exe"
!endif

!define APP_NAME "Orbit"
!define APP_LONG "Orbit - Android Device Studio"
!define APP_EXE "Orbit.exe"
!define APP_ID "dev.orbit.studio"
!define PUBLISHER "Orbit contributors"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"

Name "${APP_NAME}"
Caption "${APP_LONG} ${VERSION} Setup"
BrandingText "${APP_NAME} ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${APP_NAME}"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_LONG} Setup"
VIAddVersionKey "CompanyName" "${PUBLISHER}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 ${PUBLISHER}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"

!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"

; ---------------------------------------------------------------- look
!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "installer-sidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "installer-sidebar.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "installer-header.bmp"
!define MUI_HEADERIMAGE_UNBITMAP "installer-header.bmp"
!define MUI_ABORTWARNING
!define MUI_COMPONENTSPAGE_NODESC

!define MUI_WELCOMEPAGE_TITLE "Welcome to Orbit"
!define MUI_WELCOMEPAGE_TEXT "Orbit is an Android device studio: mirror your phone with sound, use its cameras as a webcam, manage apps and files, read logs, open a shell, flash with fastboot, and fix USB drivers.$\r$\n$\r$\nOrbit installs for your Windows account only and doesn't need administrator rights. Installing a USB driver later will ask for permission separately.$\r$\n$\r$\nClick Next to continue."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Start Orbit"
!define MUI_FINISHPAGE_LINK "Phone not showing up? Open Drivers && setup in Orbit."
!define MUI_FINISHPAGE_LINK_LOCATION "https://developer.android.com/studio/debug/dev-options"

; ---------------------------------------------------------------- pages
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE EnsureOwnFolder
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; ---------------------------------------------------------------- helpers
; Files of a running Orbit are locked: ask the user to close it rather than half-updating.
!macro WaitForClose UN
Function ${UN}WaitForClose
  retry:
  IfFileExists "$INSTDIR\${APP_EXE}" 0 done
  ClearErrors
  FileOpen $0 "$INSTDIR\${APP_EXE}" a
  IfErrors locked
  FileClose $0
  Goto done
  locked:
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Orbit is running. Close it, then click Retry." /SD IDCANCEL IDRETRY retry
  Abort
  done:
FunctionEnd
!macroend
!insertmacro WaitForClose ""
!insertmacro WaitForClose "un."

; The uninstaller removes $INSTDIR recursively, so it must be a folder of Orbit's own: a typed
; "D:\" or "C:\Users\me\Documents" becomes "...\Orbit" (also for silent installs with /D=).
Function EnsureOwnFolder
  Push $0
  StrCpy $0 "$INSTDIR" 1 -1
  ${If} $0 == "\"
    StrCpy $INSTDIR "$INSTDIR" -1
  ${EndIf}
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "${APP_NAME}"
    StrCpy $INSTDIR "$INSTDIR\${APP_NAME}"
  ${EndIf}
  Pop $0
FunctionEnd

; Give a shortcut ($R0) the AppUserModelID Orbit sets at runtime (app.setAppUserModelId), so the
; Start menu entry, a pinned taskbar icon and the running window are one taskbar button. NSIS has no
; command for it; this is the COM recipe from NSIS's own Include\Win\COM.nsh (System plugin):
; IPersistFile::Load -> IPropertyStore::SetValue(PKEY_AppUserModel_ID) -> Commit -> IPersistFile::Save.
; Best effort: any failure leaves an ordinary, working shortcut.
Function SetShortcutAppId
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IPersistFile} r0 ""
  ${If} $0 P<> 0
    ${IPersistFile::Load} $0 '("$R0",${STGM_READWRITE}).r1'
    ${If} $1 = 0
      ${IUnknown::QueryInterface} $0 '("${IID_IPropertyStore}",.r1)'
      ${If} $1 P<> 0
        System::Call '*${SYSSTRUCT_PROPERTYKEY}(${PKEY_AppUserModel_ID})p.r2'
        System::Call '*(&w64 "${APP_ID}")p.r4'
        System::Call '*(&i2 ${VT_LPWSTR}, &i6 0, p r4, &i8 0)p.r3' ; PROPVARIANT { VT_LPWSTR, pwszVal }
        ${IPropertyStore::SetValue} $1 '($2,$3).r5'
        ${If} $5 = 0
          ${IPropertyStore::Commit} $1 '().r5'
          ${If} $5 = 0
            ${IPersistFile::Save} $0 '(n,1)'
          ${EndIf}
        ${EndIf}
        ${IUnknown::Release} $1 ""
        System::Free $2
        System::Free $3
        System::Free $4
      ${EndIf}
    ${EndIf}
    ${IUnknown::Release} $0 ""
  ${EndIf}
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Orbit needs 64-bit Windows 10 or newer." /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Orbit needs Windows 10 or newer." /SD IDOK
    Abort
  ${EndIf}
  Call EnsureOwnFolder
FunctionEnd

; ---------------------------------------------------------------- install
Section "Orbit (required)" SecApp
  SectionIn RO
  Call WaitForClose
  ; replace the previous version's app files; settings live in %APPDATA%\Orbit and are kept
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"

  WriteUninstaller "$INSTDIR\Uninstall Orbit.exe"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0 SW_SHOWNORMAL "" "${APP_LONG}"
  StrCpy $R0 "$SMPROGRAMS\${APP_NAME}.lnk"
  Call SetShortcutAppId

  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_LONG}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall Orbit.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall Orbit.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Desktop shortcut" SecDesktop
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0 SW_SHOWNORMAL "" "${APP_LONG}"
  StrCpy $R0 "$DESKTOP\${APP_NAME}.lnk"
  Call SetShortcutAppId
SectionEnd

; ---------------------------------------------------------------- uninstall
Section "Uninstall"
  Call un.WaitForClose
  ; an adb server started from Orbit's own copy of platform-tools would keep files locked
  IfFileExists "$APPDATA\${APP_NAME}\platform-tools\platform-tools\adb.exe" 0 +2
    nsExec::Exec '"$APPDATA\${APP_NAME}\platform-tools\platform-tools\adb.exe" kill-server'

  Delete "$SMPROGRAMS\${APP_NAME}.lnk"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"

  MessageBox MB_YESNO|MB_ICONQUESTION "Also remove Orbit's settings, saved device keys and downloaded tools (adb, USB driver)?" /SD IDNO IDNO keep
    RMDir /r "$APPDATA\${APP_NAME}"
  keep:
SectionEnd
