; The installer. It is the only way Crate Engine is handed out, and updates run it too.
; Everything goes in for one person, so Windows never asks for an administrator.
Unicode true
SetCompressor /SOLID lzma
!include MUI2.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!include Sections.nsh
!ifndef VERSION
  !error "VERSION is missing"
!endif
!define NAME "Crate Engine"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\CrateEngine"
!define WV "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"

Name "${NAME}"
OutFile "..\Crate-Engine-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\${NAME}"
InstallDirRegKey HKCU "Software\${NAME}" "Dir"
RequestExecutionLevel user
ManifestDPIAware true
BrandingText "${NAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "head.bmp"
!define MUI_HEADERIMAGE_RIGHT
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Crate Engine ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Build your own 3D games by dragging things in, then hand them out as one .exe.$\r$\n$\r$\nThis also checks for the tools Crate Engine needs and gets the ones you don't have.$\r$\n$\r$\nPress Next to start."
!define MUI_COMPONENTSPAGE_SMALLDESC
!define MUI_COMPONENTSPAGE_TEXT_TOP "Pick what to install. The gray item is always included."
!define MUI_FINISHPAGE_TITLE "Crate Engine is ready"
!define MUI_FINISHPAGE_TEXT "Find it in the Start menu. It keeps itself up to date from now on."
!define MUI_FINISHPAGE_RUN "$INSTDIR\CrateEngine.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Crate Engine now"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Var Update
Var Reopen
Var Tries

!macro IsOpen out ; is a Crate Engine window open?
  System::Call 'kernel32::OpenMutexW(i 0x00100000, i 0, w "CrateEngineOpen") p .s'
  Pop ${out}
  ${If} ${out} P<> 0
    System::Call 'kernel32::CloseHandle(p ${out})'
    StrCpy ${out} 1
  ${Else}
    StrCpy ${out} 0
  ${EndIf}
!macroend

Section "Crate Engine and WebView2" SecApp
  SectionIn RO
  ; an update starts while the old window is still closing
  StrCpy $Tries 0
  ${Do}
    !insertmacro IsOpen $0
    ${If} $0 = 0
      ${ExitDo}
    ${EndIf}
    IntOp $Tries $Tries + 1
    ${If} ${Silent}
      ${If} $Tries > 160
        SetErrorLevel 3
        Abort "Crate Engine is still open"
      ${EndIf}
      Sleep 250
    ${Else}
      MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "Crate Engine is open. Close it, then press Retry." IDRETRY again
      Abort "Crate Engine is still open"
      again:
    ${EndIf}
  ${Loop}
  SetOutPath "$INSTDIR"
  ; a chat app may still be using the old file. Windows lets it be renamed, and the app clears it out later
  StrCpy $1 ""
  ${If} ${FileExists} "$INSTDIR\CrateEngine.exe"
    System::Call 'kernel32::GetTickCount() i .r0'
    StrCpy $1 "$INSTDIR\CrateEngine-old-$0.exe"
    ClearErrors
    Rename "$INSTDIR\CrateEngine.exe" "$1"
    ${If} ${Errors}
      StrCpy $1 ""
    ${EndIf}
  ${EndIf}
  ClearErrors
  SetOverwrite try
  File "..\CrateEngine.exe"
  ${If} ${Errors}
    ${If} $1 != ""
      Delete "$INSTDIR\CrateEngine.exe"
      Rename "$1" "$INSTDIR\CrateEngine.exe"
    ${EndIf}
    SetErrorLevel 2
    Abort "Windows wouldn't let the new files in. The version you had is still there"
  ${EndIf}
  SetOverwrite on
  ${If} $1 != ""
    Delete "$1"
  ${EndIf}
  File "..\READ ME.txt"
  File "..\GUIDE FOR CLAUDE.md"
  File /oname=Licenses.txt "..\web\licenses.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\${NAME}" "Dir" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\CrateEngine.exe"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Goilath-Grouper"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $2 $3
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" "$0"
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\CrateEngine.exe"

  ; WebView2 draws the window. Windows 11 has it; some Windows 10 PCs don't
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\${WV}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\${WV}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    DetailPrint "Getting Microsoft WebView2, which draws the window"
    SetOutPath "$PLUGINSDIR"
    File "MicrosoftEdgeWebview2Setup.exe"
    ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $0
    SetOutPath "$INSTDIR"
    ${If} $0 <> 0
      DetailPrint "WebView2 didn't install (error $0). Crate Engine will open in Edge instead"
    ${EndIf}
  ${Else}
    DetailPrint "Microsoft WebView2 $0 is already here"
  ${EndIf}
SectionEnd

Section "Desktop shortcut" SecDesk
  ${If} $Update = 0
    CreateShortcut "$DESKTOP\${NAME}.lnk" "$INSTDIR\CrateEngine.exe"
  ${EndIf}
SectionEnd

Section "LM Studio, for Ask AI" SecLM
  ${If} $Update = 0
    DetailPrint "Getting LM Studio. It's a big download, so this can take a few minutes"
    nsExec::ExecToLog '"$SYSDIR\cmd.exe" /c winget install --id ElementLabs.LMStudio --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity'
    Pop $0
    Call HasLM
    Pop $1
    ${If} $1 = 0
      DetailPrint "LM Studio didn't install (winget said $0)"
      ${IfNot} ${Silent}
        MessageBox MB_YESNO|MB_ICONINFORMATION "LM Studio couldn't be installed from here. Crate Engine itself is fine, and only Ask AI needs it.$\r$\n$\r$\nOpen LM Studio's download page?" IDNO skip
        ExecShell "open" "https://lmstudio.ai/download"
        skip:
      ${EndIf}
    ${EndIf}
  ${EndIf}
SectionEnd

Section -Reopen
  ${If} $Reopen = 1
    Exec '"$INSTDIR\CrateEngine.exe"'
  ${EndIf}
SectionEnd

LangString D_App 1033 "The engine and editor. It needs Microsoft WebView2 to draw its window, so that goes in too if this PC doesn't have it."
LangString D_Desk 1033 "Puts an icon on your desktop."
LangString D_LM 1033 "Runs the AI for Ask AI on your own PC. Free, and a download of several hundred MB. By picking it you accept its terms at lmstudio.ai/app-terms."
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecApp} $(D_App)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesk} $(D_Desk)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecLM} $(D_LM)
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Function HasLM ; pushes 1 if LM Studio is on this PC
  StrCpy $R0 0
  ${If} ${FileExists} "$LOCALAPPDATA\Programs\LM Studio\LM Studio.exe"
  ${OrIf} ${FileExists} "$PROGRAMFILES64\LM Studio\LM Studio.exe"
  ${OrIf} ${FileExists} "$PROFILE\.lmstudio\bin\lms.exe"
    StrCpy $R0 1
  ${EndIf}
  Push $R0
FunctionEnd

Function .onInit
  StrCpy $Update 0
  StrCpy $Reopen 0
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE=" $1
  ${IfNot} ${Errors}
    StrCpy $Update 1
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/RELAUNCH=" $1
  ${IfNot} ${Errors}
    StrCpy $Reopen 1
  ${EndIf}
  Call HasLM
  Pop $1
  ${If} $1 = 1 ; nothing to get
    !insertmacro UnselectSection ${SecLM}
    SectionSetText ${SecLM} "LM Studio (already on this PC)"
    SectionSetFlags ${SecLM} ${SF_RO}
  ${EndIf}
  ClearErrors
  ${GetOptions} $0 "/NOLM" $1 ; for tests
  ${IfNot} ${Errors}
    !insertmacro UnselectSection ${SecLM}
  ${EndIf}
FunctionEnd

Function un.onInit
  ${Do}
    !insertmacro IsOpen $0
    ${If} $0 = 0
      ${ExitDo}
    ${EndIf}
    ${If} ${Silent}
      SetErrorLevel 3
      Abort
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "Crate Engine is open. Close it, then press Retry." IDRETRY again
    Abort
    again:
  ${Loop}
FunctionEnd

Section "Uninstall"
  Delete "$INSTDIR\CrateEngine.exe"
  Delete "$INSTDIR\CrateEngine-old-*.exe"
  Delete "$INSTDIR\READ ME.txt"
  Delete "$INSTDIR\GUIDE FOR CLAUDE.md"
  Delete "$INSTDIR\Licenses.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$DESKTOP\${NAME}.lnk"
  RMDir /r "$APPDATA\${NAME}" ; settings and cache. Games stay in Documents
  DeleteRegKey HKCU "${UNKEY}"
  DeleteRegKey HKCU "Software\${NAME}"
  DetailPrint "Your games are still in Documents, in the Crate Engine folder"
SectionEnd
