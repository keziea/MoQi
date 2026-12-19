/**
 * electron-builder 的 afterPack 钩子：把图标和产品信息写进 exe。
 *
 * 为什么不用 electron-builder 自带的 signAndEditExecutable：
 * 它依赖 winCodeSign 缓存包，包里含 macOS 的符号链接，普通 Windows 账户
 * 解压时会报「客户端没有所需的特权」并反复重试，导致打包直接失败。
 *
 * 这里改成打包后自己调 rcedit（缓存里本来就有），只做两件事：
 * 换图标、写产品名/版本/公司/版权。不做任何签名。
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));

function findRcedit() {
  const cacheRoot = path.join(
    process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local'),
    'electron-builder',
    'Cache',
    'winCodeSign'
  );
  if (!fs.existsSync(cacheRoot)) return null;

  const dirs = fs.readdirSync(cacheRoot);
  // 优先找最新的那批缓存（名字是数字哈希，按修改时间排更靠谱）
  const scored = dirs
    .map((name) => {
      const full = path.join(cacheRoot, name);
      const rcedit = path.join(full, 'rcedit-x64.exe');
      if (!fs.existsSync(rcedit)) return null;
      return { rcedit, mtime: fs.statSync(full).mtimeMs };
    })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);

  return scored.length ? scored[0].rcedit : null;
}

/**
 * 为安装包瘦身（Gitee 单附件上限 100MB）：
 *   · transformers 的 sharp 图片库（libvips DLL 约 19MB）只有图像任务才会用到，
 *     翻译用不上。删掉真 sharp 和 @img，放一个一被调用就报错的空壳，
 *     这样 transformers.node.cjs 顶层 require('sharp') 照常成功，离线翻译不受影响。
 *   · onnxruntime 的 DirectML.dll（约 18MB）只有 GPU 直连推理才用，CPU 推理不需要，
 *     由 electron-builder.yml 的 files 过滤排除。
 */
function pruneForSize(outDir) {
  const nm = path.join(outDir, 'resources', 'app', 'node_modules');
  const sharpDir = path.join(nm, 'sharp');
  const imgDir = path.join(nm, '@img');
  if (!fs.existsSync(sharpDir)) return 0;
  let saved = 0;
  const dirSize = (p) => {
    let s = 0;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      const f = path.join(p, e.name);
      s += e.isDirectory() ? dirSize(f) : fs.statSync(f).size;
    }
    return s;
  };
  saved += dirSize(sharpDir);
  if (fs.existsSync(imgDir)) saved += dirSize(imgDir);
  fs.rmSync(sharpDir, { recursive: true, force: true });
  fs.rmSync(imgDir, { recursive: true, force: true });
  fs.mkdirSync(sharpDir, { recursive: true });
  fs.writeFileSync(
    path.join(sharpDir, 'package.json'),
    JSON.stringify({ name: 'sharp', version: '0.34.1', main: 'index.js' }, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(sharpDir, 'index.js'),
    '// 墨栖：安装包里移除了 sharp 图片库（约 19MB，翻译与阅读都用不到），仅保留空壳让 require 成功。\nmodule.exports = function sharp() { throw new Error("当前版本未包含图片处理组件 sharp"); };\nmodule.exports.cache = function () {};\n',
    'utf8'
  );
  console.log(`[after-pack] 移除 sharp / @img 图片库，安装包减小约 ${(saved / 1048576).toFixed(1)}MB`);
  return saved;
}

exports.default = async function afterPack(context) {
  const outDir = context.appOutDir;
  pruneForSize(outDir);
  const candidates = fs
    .readdirSync(outDir)
    .filter((n) => n.toLowerCase().endsWith('.exe') && !n.startsWith('__'));

  if (!candidates.length) {
    console.warn('[after-pack] 没找到可执行文件，跳过');
    return;
  }

  const exe = path.join(outDir, candidates[0]);
  const rcedit = findRcedit();
  if (!rcedit) {
    console.warn('[after-pack] 没找到 rcedit，图标不会写入');
    return;
  }

  const icon = path.join(ROOT, 'build', 'icon.ico');
  if (!fs.existsSync(icon)) {
    console.warn('[after-pack] 缺少 build/icon.ico');
    return;
  }

  const version = pkg.version;
  const args = [
    exe,
    '--set-icon',
    icon,
    '--set-file-version',
    `${version}.0`,
    '--set-product-version',
    version,
    '--set-version-string',
    'ProductName',
    '墨栖',
    '--set-version-string',
    'FileDescription',
    '墨栖 · 中文阅读器',
    '--set-version-string',
    'CompanyName',
    'Moqi',
    '--set-version-string',
    'LegalCopyright',
    'Copyright © 2026 Moqi',
    '--set-version-string',
    'OriginalFilename',
    '墨栖.exe',
  ];

  execFileSync(rcedit, args, { stdio: 'inherit' });
  console.log(`[after-pack] 图标与产品信息已写入 ${path.basename(exe)}（v${version}）`);
};
