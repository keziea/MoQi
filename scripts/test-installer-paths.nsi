; 安装器路径逻辑测试（v0.8 单输入布局）。
; 由 scripts/test-installer-paths.js 传 ROOT / OUT / RESULT 三个 !define。
; 只验证 installer.nsh 里的纯路径函数，不显示界面。

Unicode true
Name "Moqi installer path test"
OutFile "${OUT}"
RequestExecutionLevel user

!addincludedir "${ROOT}\build"
!define PRODUCT_NAME "墨栖"
!define PRODUCT_FILENAME "墨栖"
; 覆盖安装检测测试用独立的注册表键，绝不碰真实安装记录
!define MOQI_OWN_REG_KEY "Software\MoQiTest\Install"
!define MOQI_EB_INSTALL_KEY "Software\MoQiTest\EbInstall"
!define MOQI_EB_UNINSTALL_KEY "Software\MoQiTest\EbUninstall"
!include "${ROOT}\build\installer.nsh"

Section
  FileOpen $9 "${RESULT}" w

  ; ── 只选一个上级，自动补 MoQiReader ──
  StrCpy $0 "D:\"
  Call MoqiJoinContainer
  FileWrite $9 "join_drive=$2$\r$\n"

  StrCpy $0 "D:"
  Call MoqiJoinContainer
  FileWrite $9 "join_drive_no_slash=$2$\r$\n"

  StrCpy $0 "D:\Apps"
  Call MoqiJoinContainer
  FileWrite $9 "join_parent=$2$\r$\n"

  StrCpy $0 "D:\Apps\MoQiReader"
  Call MoqiJoinContainer
  FileWrite $9 "join_already_named=$2$\r$\n"

  StrCpy $0 "E:\Backups"
  Call MoqiJoinContainer
  FileWrite $9 "join_backups=$2$\r$\n"

  ; ── 路径合法性 ──
  StrCpy $R0 "D:\Apps\MoQiReader"
  Call MoqiCheckPath
  FileWrite $9 "path_normal=$R2$\r$\n"

  StrCpy $R0 "D:\a<b"
  Call MoqiCheckPath
  FileWrite $9 "path_illegal=$R2$\r$\n"

  StrCpy $R0 "D:\"
  StrCpy $R7 "0"
  moqiLongLoop:
    StrCpy $R0 "$R0a"
    IntOp $R7 $R7 + 1
    ${If} $R7 < 238
      Goto moqiLongLoop
    ${EndIf}
  Call MoqiCheckPath
  FileWrite $9 "path_too_long=$R2$\r$\n"

  ; ── 受保护目录 ──
  StrCpy $R0 "$PROGRAMFILES\Moqi"
  Call MoqiProtectedCheck
  FileWrite $9 "protected_program_files=$R1$\r$\n"

  StrCpy $R0 "D:\Apps"
  Call MoqiProtectedCheck
  FileWrite $9 "protected_normal=$R1$\r$\n"

  ; ── 目录是否为空 ──
  RMDir /r "$TEMP\moqi-nsis-empty"
  RMDir /r "$TEMP\moqi-nsis-sub"
  RMDir /r "$TEMP\moqi-nsis-file"
  CreateDirectory "$TEMP\moqi-nsis-empty"
  CreateDirectory "$TEMP\moqi-nsis-sub\child"
  CreateDirectory "$TEMP\moqi-nsis-file"
  FileOpen $8 "$TEMP\moqi-nsis-file\a.txt" w
  FileWrite $8 "x"
  FileClose $8

  StrCpy $R0 "$TEMP\moqi-nsis-empty"
  Call MoqiDirHasEntries
  FileWrite $9 "entries_empty=$R2$\r$\n"

  StrCpy $R0 "$TEMP\moqi-nsis-sub"
  Call MoqiDirHasEntries
  FileWrite $9 "entries_empty_child=$R2$\r$\n"

  StrCpy $R0 "$TEMP\moqi-nsis-file"
  Call MoqiDirHasEntries
  FileWrite $9 "entries_file=$R2$\r$\n"

  RMDir /r "$TEMP\moqi-nsis-missing"
  StrCpy $R0 "$TEMP\moqi-nsis-missing"
  Call MoqiDirHasEntries
  FileWrite $9 "entries_missing=$R2$\r$\n"

  ; ── 覆盖安装：InstallLocation → 旧版根目录 ──
  StrCpy $R0 "E:\MoQiReader\Program"
  Call MoqiRootFromLocation
  FileWrite $9 "loc_program=$R1$\r$\n"

  StrCpy $R0 "E:\MoQiReader\Program\"
  Call MoqiRootFromLocation
  FileWrite $9 "loc_program_slash=$R1$\r$\n"

  StrCpy $R0 "D:\Apps\MoQiReader"
  Call MoqiRootFromLocation
  FileWrite $9 "loc_root=$R1$\r$\n"

  StrCpy $R0 "D:\Apps"
  Call MoqiRootFromLocation
  FileWrite $9 "loc_parent=$R1$\r$\n"

  ; ── 覆盖安装：识别旧版装在哪 ──
  DeleteRegKey HKCU "Software\MoQiTest"

  ; 1) 什么记录都没有 → 空
  Call MoqiDetectOldInstall
  FileWrite $9 "old_none=[$R3]$\r$\n"
  FileWrite $9 "old_none_ver=[$R4]$\r$\n"

  ; 造两个假旧安装
  RMDir /r "$TEMP\moqi-old"
  RMDir /r "$TEMP\moqi-old2"
  CreateDirectory "$TEMP\moqi-old\Program"
  FileOpen $8 "$TEMP\moqi-old\Program\${PRODUCT_FILENAME}.exe" w
  FileWrite $8 "x"
  FileClose $8
  CreateDirectory "$TEMP\moqi-old2\${PROGRAM_DIR_NAME}"
  FileOpen $8 "$TEMP\moqi-old2\${PROGRAM_DIR_NAME}\${PRODUCT_FILENAME}.exe" w
  FileWrite $8 "x"
  FileClose $8

  ; 2) 只有 electron-builder 安装记录（v0.13 之前的版本）→ 推出根目录与版本号
  WriteRegStr HKCU "Software\MoQiTest\EbInstall" "InstallLocation" "$TEMP\moqi-old\Program"
  WriteRegStr HKCU "Software\MoQiTest\EbUninstall" "DisplayVersion" "0.12.0"
  Call MoqiDetectOldInstall
  FileWrite $9 "old_eb_root=$R3$\r$\n"
  FileWrite $9 "old_eb_ver=$R4$\r$\n"

  ; 3) InstallLocation 指向的目录里没有墨栖程序（已被删）→ 忽略
  DeleteRegKey HKCU "Software\MoQiTest\EbInstall"
  WriteRegStr HKCU "Software\MoQiTest\EbInstall" "InstallLocation" "$TEMP\moqi-old-missing\Program"
  Call MoqiDetectOldInstall
  FileWrite $9 "old_stale=[$R3]$\r$\n"

  ; 4) 墨栖自己的指针优先于 electron-builder 记录，且容忍末尾反斜杠
  WriteRegStr HKCU "Software\MoQiTest\EbInstall" "InstallLocation" "$TEMP\moqi-old\Program"
  WriteRegStr HKCU "Software\MoQiTest\Install" "Root" "$TEMP\moqi-old2\"
  WriteRegStr HKCU "Software\MoQiTest\Install" "Version" "0.13.0"
  Call MoqiDetectOldInstall
  FileWrite $9 "old_own_root=$R3$\r$\n"
  FileWrite $9 "old_own_ver=$R4$\r$\n"

  ; 5) 自有指针失效（目录没了）→ 退回 electron-builder 记录
  DeleteRegKey HKCU "Software\MoQiTest\Install"
  WriteRegStr HKCU "Software\MoQiTest\Install" "Root" "$TEMP\moqi-gone"
  WriteRegStr HKCU "Software\MoQiTest\Install" "Version" "0.13.0"
  Call MoqiDetectOldInstall
  FileWrite $9 "old_fallback_root=$R3$\r$\n"
  FileWrite $9 "old_fallback_ver=$R4$\r$\n"

  ; 清理：测试键 + 假旧安装
  DeleteRegKey HKCU "Software\MoQiTest"
  RMDir /r "$TEMP\moqi-old"
  RMDir /r "$TEMP\moqi-old2"

  FileClose $9
SectionEnd
