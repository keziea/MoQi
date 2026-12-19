; 由 scripts/gen-names.js 生成，不要手改。改名字请改 package.json → moqi。
!define APP_NAME_EN "moqi-reader"
!define CONTAINER_DIR_NAME "MoQiReader"
!define PROGRAM_DIR_NAME "Program"
!define DATA_DIR_NAME "Data"
!define LEGACY_DATA_DIR_NAME "MoQiData"
!define INSTALL_REG_GUID "ad56980e-f1cf-5b28-88a0-67add999321c"
; electron-builder 安装记录：HKCU\Software\<GUID> → InstallLocation（= <根>\Program）
!define /ifndef MOQI_EB_INSTALL_KEY "Software\ad56980e-f1cf-5b28-88a0-67add999321c"
; 卸载项：HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\<GUID> → DisplayVersion
!define /ifndef MOQI_EB_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\ad56980e-f1cf-5b28-88a0-67add999321c"
; 墨栖自己的安装位置指针（v0.13 起写入；卸载时清掉）
!define /ifndef MOQI_OWN_REG_KEY "Software\MoQi\Install"
