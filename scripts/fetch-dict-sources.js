/**
 * 下载构建全字库词典所需的开放数据源（只在开发/构建时联网，软件运行时依旧离线）。
 *
 * 用法：node scripts/fetch-dict-sources.js
 * 默认存到系统临时目录下 moqi-dict-sources/；可用 MOQI_DICT_DIR 指定目录。
 *
 * 数据源与许可：
 *   - word.json        pwxcoo/chinese-xinhua（MIT）
 *   - XDHYCD7th.txt    CNMan/XDHYCD7th（社区校对版；商用请自行确认授权）
 *   - jieba.txt        fxsjy/jieba（MIT）
 *   - Unihan.zip       unicode.org Unihan 数据库（Unicode License）
 *   - kx_full.xlsx     samsonhoi/kangxi-dictionary（MIT，《康熙字典》原文）
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const https = require('node:https');

const DIR = process.env.MOQI_DICT_DIR || path.join(os.tmpdir(), 'moqi-dict-sources');
const FILES = {
  'word.json': 'https://raw.githubusercontent.com/pwxcoo/chinese-xinhua/master/data/word.json',
  'XDHYCD7th.txt': 'https://raw.githubusercontent.com/CNMan/XDHYCD7th/master/XDHYCD7th.txt',
  'jieba.txt': 'https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt',
  'Unihan.zip': 'https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip',
  'kx_full.xlsx': 'https://raw.githubusercontent.com/samsonhoi/kangxi-dictionary/main/kx_full.xlsx',
};

function download(url, dest, depth = 0) {
  return new Promise((resolve, reject) => {
    if (depth > 5) return reject(new Error('too many redirects'));
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 moqi-dict' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return download(new URL(res.headers.location, url).toString(), dest, depth + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`${url} -> HTTP ${res.statusCode}`));
      }
      const tmp = `${dest}.part`;
      const out = fs.createWriteStream(tmp);
      let bytes = 0;
      res.on('data', (d) => {
        bytes += d.length;
        out.write(d);
      });
      res.on('end', () => {
        out.end(() => {
          fs.renameSync(tmp, dest);
          resolve(bytes);
        });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(180000, () => req.destroy(new Error(`timeout: ${url}`)));
  });
}

(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  console.log(`[fetch-dict] 数据源目录：${DIR}`);
  for (const [name, url] of Object.entries(FILES)) {
    const dest = path.join(DIR, name);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) {
      console.log(`  · ${name} 已存在（${(fs.statSync(dest).size / 1048576).toFixed(1)} MB），跳过`);
      continue;
    }
    process.stdout.write(`  · 下载 ${name}… `);
    const bytes = await download(url, dest);
    console.log(`${(bytes / 1048576).toFixed(1)} MB`);
  }
  console.log('[fetch-dict] 完成。接下来运行 node scripts/build-dict.js');
})().catch((err) => {
  console.error('\n[fetch-dict] 失败：', err.message);
  process.exit(1);
});
