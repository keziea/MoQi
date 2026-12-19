/**
 * 生成「固定英文名」的两个投影文件，保证安装器与运行时用同一份名字。
 *
 * 真相在 package.json → moqi：
 *   appNameEn      包名 / 旧版 %APPDATA% 配置目录名
 *   containerDir   新布局容器名：<父目录>\MoQiReader
 *   programDir     容器内的程序目录：MoQiReader\Program
 *   dataDir        容器内的数据目录：MoQiReader\Data
 *   legacyDataDir  v0.7 及以前的默认数据目录名：%APPDATA%\MoQiData
 *
 * 产出：
 *   build/folder-names.nsh        → NSIS !define
 *   shared/names.generated.ts     → 主进程 / 渲染层 import
 *
 * 用法：node scripts/gen-names.js（已挂在 npm run build 前面）
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const names = pkg.moqi || {};

/**
 * electron-builder 的 NSIS 安装器会把安装位置写进 HKCU\Software\<GUID>\InstallLocation
 * （GUID = UUID v5(appId, 50e065bc-3134-11e6-9bab-38c9862bdaf3)）。
 * 这里用同一算法算出同一个 GUID，让安装器能读回上一次装在哪、以及卸载页/自有指针共用。
 */
function electronBuilderNsGuid(appId) {
  const ns = Buffer.from('50e065bc313411e69bab38c9862bdaf3', 'hex');
  const hash = crypto.createHash('sha1').update(ns).update(appId, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const installRegGuid = electronBuilderNsGuid(pkg.build?.appId || 'com.moqi.reader');

const appNameEn = names.appNameEn || pkg.name;
const containerDir = names.containerDir || 'MoQiReader';
const programDir = names.programDir || 'Program';
const dataDir = names.dataDir || 'Data';
const legacyDataDir = names.legacyDataDir || 'MoQiData';

const valid = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
for (const [key, value] of Object.entries({
  appNameEn,
  containerDir,
  programDir,
  dataDir,
  legacyDataDir,
})) {
  if (!valid.test(value)) {
    throw new Error(`moqi.${key} 只能是英文/数字/._-：${value}`);
  }
}

const header = '/* eslint-disable */\n// 由 scripts/gen-names.js 生成，不要手改。改名字请改 package.json → moqi。\n';

const nsh = `; 由 scripts/gen-names.js 生成，不要手改。改名字请改 package.json → moqi。
!define APP_NAME_EN "${appNameEn}"
!define CONTAINER_DIR_NAME "${containerDir}"
!define PROGRAM_DIR_NAME "${programDir}"
!define DATA_DIR_NAME "${dataDir}"
!define LEGACY_DATA_DIR_NAME "${legacyDataDir}"
!define INSTALL_REG_GUID "${installRegGuid}"
; electron-builder 安装记录：HKCU\\Software\\<GUID> → InstallLocation（= <根>\\Program）
!define /ifndef MOQI_EB_INSTALL_KEY "Software\\${installRegGuid}"
; 卸载项：HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\<GUID> → DisplayVersion
!define /ifndef MOQI_EB_UNINSTALL_KEY "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${installRegGuid}"
; 墨栖自己的安装位置指针（v0.13 起写入；卸载时清掉）
!define /ifndef MOQI_OWN_REG_KEY "Software\\MoQi\\Install"
`;

const ts = `${header}export const APP_NAME_EN = '${appNameEn}';
export const CONTAINER_DIR_NAME = '${containerDir}';
export const PROGRAM_DIR_NAME = '${programDir}';
export const DATA_DIR_NAME = '${dataDir}';
export const LEGACY_DATA_DIR_NAME = '${legacyDataDir}';
`;

fs.mkdirSync(path.join(ROOT, 'build'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'shared'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'build', 'folder-names.nsh'), nsh, 'utf8');
fs.writeFileSync(path.join(ROOT, 'shared', 'names.generated.ts'), ts, 'utf8');

console.log(
  `  names: app=${appNameEn} container=${containerDir} program=${programDir} data=${dataDir} legacy=${legacyDataDir} guid=${installRegGuid}`
);
