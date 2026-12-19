/**
 * 下载离线翻译模型（NLLB-200 distilled 600M，ONNX int8 量化）到 translate-model/。
 *
 * 模型来源：https://huggingface.co/Xenova/nllb-200-distilled-600M （MIT / CC-BY-NC-4.0，见原仓库）
 * 国内直连 huggingface.co 不通时自动改走镜像 https://hf-mirror.com。
 * 共 8 个文件、约 853MB；已存在且大小一致的文件会跳过（可断点续传式重跑）。
 *
 * 用法：
 *   node scripts/fetch-translate-model.js            # 下载（国内自动走镜像）
 *   node scripts/fetch-translate-model.js --mirror   # 强制走 hf-mirror.com
 *
 * 下载完成后：
 *   node scripts/build-translate-pack.js             # 切分片 + 生成 shared/translatePack.ts
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { pipeline } = require('node:stream/promises');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'translate-model');
const REPO = 'Xenova/nllb-200-distilled-600M';
const FORCE_MIRROR = process.argv.includes('--mirror');
const BASES = FORCE_MIRROR
  ? ['https://hf-mirror.com']
  : ['https://huggingface.co', 'https://hf-mirror.com'];

/** 与 electron/translate.ts 的 MODEL_FILES / build-translate-pack.js 的 FILES 保持一致 */
const FILES = [
  { rel: 'config.json', size: 873 },
  { rel: 'generation_config.json', size: 189 },
  { rel: 'tokenizer_config.json', size: 544 },
  { rel: 'special_tokens_map.json', size: 3548 },
  { rel: 'sentencepiece.bpe.model', size: 4852054 },
  { rel: 'tokenizer.json', size: 17331224 },
  { rel: 'onnx/encoder_model_quantized.onnx', size: 419120483 },
  { rel: 'onnx/decoder_model_merged_quantized.onnx', size: 475505771 },
];

function get(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'moqi-fetch-model' }, timeout: 30000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 6) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          resolve(get(next, redirects + 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        resolve(res);
      })
      .on('timeout', function () {
        this.destroy(new Error('timeout'));
      })
      .on('error', reject);
  });
}

async function download(rel, size) {
  const dest = path.join(OUT_DIR, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest) && fs.statSync(dest).size === size) {
    console.log(`  已存在，跳过 ${rel}`);
    return;
  }
  let lastErr = null;
  for (const base of BASES) {
    const url = `${base}/${REPO}/resolve/main/${rel}`;
    try {
      const res = await get(url);
      const tmp = `${dest}.dlpart`;
      const total = Number(res.headers['content-length']) || size;
      let done = 0;
      let lastPrint = 0;
      res.on('data', (c) => {
        done += c.length;
        const pct = Math.floor((done / total) * 100);
        if (pct >= lastPrint + 20) {
          lastPrint = pct;
          process.stdout.write(`  ${rel} ${pct}% (${(done / 1048576).toFixed(1)}/${(total / 1048576).toFixed(1)} MB)\n`);
        }
      });
      await pipeline(res, fs.createWriteStream(tmp));
      if (fs.statSync(tmp).size !== size) throw new Error(`大小不符：${fs.statSync(tmp).size} != ${size}`);
      fs.renameSync(tmp, dest);
      console.log(`  完成 ${rel}（${(size / 1048576).toFixed(1)} MB）`);
      return;
    } catch (err) {
      lastErr = err;
      console.log(`  ${base} 失败（${err.message}），尝试下一个来源…`);
    }
  }
  throw new Error(`下载失败 ${rel}：${lastErr ? lastErr.message : '未知错误'}`);
}

(async () => {
  console.log(`\n▸ 下载离线翻译模型 ${REPO} → translate-model/`);
  for (const f of FILES) await download(f.rel, f.size);
  console.log('\n✓ 模型就绪。下一步：node scripts/build-translate-pack.js\n');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});