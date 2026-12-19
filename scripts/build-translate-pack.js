/**
 * 生成离线翻译包（Gitee 发行版分片附件）与 shared/translatePack.ts 清单。
 *
 * 为什么要分片：
 *   Gitee 发行版单个附件上限 100MB、单仓库附件总容量 1GB；而离线翻译模型
 *   （NLLB-200 distilled 600M，ONNX int8）原始约 870MB，单个 Setup 装不下、也传不上去。
 *   所以模型按文件 gzip 后切成 ≤92MB 的 .gzpart 分片，作为发行版附件上传；
 *   软件在「首次启动（联网时）」或翻译面板里一键下载分片 → 拼回 .gz → 解压 → 校验 SHA-256
 *   → 落到 Data/translate-model，之后全程离线可用。
 *
 * 用法：
 *   node scripts/build-translate-pack.js              # 生成 release/translate-pack/ 与清单
 *   node scripts/build-translate-pack.js --dry-run    # 只算分片与清单，不真压缩（调试用）
 *
 * 产物：
 *   release/translate-pack/<asset>        分片文件（上传到 Gitee 发行版）
 *   release/translate-pack/manifest.json  分片清单（发布脚本读取）
 *   shared/translatePack.ts               渲染层 / 主进程共用的下载清单
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { Transform } = require('node:stream');

const ROOT = path.resolve(__dirname, '..');
const { version } = require(path.join(ROOT, 'package.json'));
const TAG = `v${version}`;
const MODEL_DIR = path.join(ROOT, 'translate-model');
const OUT_DIR = path.join(ROOT, 'release', 'translate-pack');
const BASE_URL = `https://gitee.com/azs_A/MoQi/releases/download/${TAG}/`;
/** 单个分片上限：92MB，给 Gitee 100MB 的单附件上限留余量 */
const MAX_PART = 92 * 1024 * 1024;

/** 与 electron/translate.ts 的 MODEL_FILES 保持一致；alias 用于生成简短的附件名 */
const FILES = [
  { rel: 'config.json', alias: 'cfg' },
  { rel: 'generation_config.json', alias: 'gen' },
  { rel: 'tokenizer_config.json', alias: 'tkc' },
  { rel: 'special_tokens_map.json', alias: 'stm' },
  { rel: 'sentencepiece.bpe.model', alias: 'spm' },
  { rel: 'tokenizer.json', alias: 'tok' },
  { rel: 'onnx/encoder_model_quantized.onnx', alias: 'enc' },
  { rel: 'onnx/decoder_model_merged_quantized.onnx', alias: 'dec' },
];

const DRY = process.argv.includes('--dry-run');
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

/** 把 src 文件 gzip 后切成若干分片写盘；返回 { parts, sha256, packedSize } */
async function packFile(src, alias) {
  const hash = crypto.createHash('sha256');
  const input = fs.createReadStream(src);
  const gz = zlib.createGzip({ level: 9 });
  const tee = new Transform({
    transform(chunk, _enc, cb) {
      hash.update(chunk);
      cb(null, chunk);
    },
  });
  input.pipe(tee).pipe(gz);

  const parts = [];
  let partIndex = 0;
  let partBytes = 0;
  let partOut = null;
  let packed = 0;
  const openPart = () => {
    partBytes = 0;
    const asset = `tr-${version}-${alias}-${String(partIndex + 1).padStart(2, '0')}.gzpart`;
    partOut = fs.createWriteStream(path.join(OUT_DIR, asset));
    parts.push({ asset, size: 0 });
  };
  const closePart = async () => {
    if (!partOut) return;
    const out = partOut;
    partOut = null;
    await new Promise((resolve, reject) => {
      out.once('error', reject);
      out.end(resolve);
    });
    partIndex++;
    partBytes = 0;
  };

  for await (const chunk of gz) {
    let buf = chunk;
    while (buf.length) {
      if (!partOut) openPart();
      const room = MAX_PART - partBytes;
      const take = Math.min(room, buf.length);
      const slice = buf.subarray(0, take);
      packed += take;
      partBytes += take;
      parts[parts.length - 1].size += take;
      const ok = partOut.write(slice);
      buf = buf.subarray(take);
      if (partBytes >= MAX_PART) await closePart();
      else if (!ok) await new Promise((resolve) => partOut?.once('drain', resolve));
    }
  }
  await closePart();
  return { parts, sha256: hash.digest('hex'), packedSize: packed };
}

function renderPackTs(manifest) {
  return `/**
 * 离线翻译包清单（首发版在软件内自动下载离线翻译模型用）——
 * 由 scripts/build-translate-pack.js 生成，请勿手改。
 *
 * files 为空表示当前构建没有把分片上传到发行版；完整版把模型随安装包内置时不需要它。
 */
export interface PackPart {
  asset: string;
  size: number;
}

export interface PackFile {
  /** 解压/下载完成后相对模型目录的路径，例如 onnx/encoder_model_quantized.onnx */
  path: string;
  label?: string;
  /** direct：单个原始文件直接下载；gz-parts：先下载若干 .gzpart 分片、拼接、解压 */
  kind: 'direct' | 'gz-parts';
  /** direct 用：Gitee 附件名 */
  asset?: string;
  /** direct 用：原始字节数 */
  size?: number;
  /** gz-parts 用：分片列表 */
  parts?: PackPart[];
  /** gz-parts 用：全部分片合计压缩后字节数 */
  packedSize?: number;
  /** 该文件之前所有文件的字节数（用于下载进度） */
  offset?: number;
  /** 最终文件（direct 为原始文件；gz-parts 为解压后文件）的 SHA-256（小写 hex） */
  sha256?: string;
}

export interface TranslatePack {
  version: string;
  /** 发行版附件下载前缀，例如 https://gitee.com/azs_A/MoQi/releases/download/v0.12.0/ */
  baseUrl: string;
  /** 全部文件的下载字节总和 */
  totalBytes: number;
  files: PackFile[];
}

export const TRANSLATE_PACK: TranslatePack = ${JSON.stringify(manifest.pack, null, 2)};
`;
}

(async () => {
  if (!fs.existsSync(MODEL_DIR)) {
    console.error(`找不到模型目录：${MODEL_DIR}`);
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // 清掉上次生成的分片（只清 tr-* 与 manifest.json）
  for (const f of fs.readdirSync(OUT_DIR)) {
    if (/^tr-.*\.gzpart$/.test(f) || f === 'manifest.json') fs.rmSync(path.join(OUT_DIR, f), { force: true });
  }

  console.log(`\n▸ 生成离线翻译包分片（${TAG}，单分片上限 ${mb(MAX_PART)}）`);
  const packFiles = [];
  const assets = [];
  let offset = 0;
  let totalBytes = 0;
  for (const f of FILES) {
    const src = path.join(MODEL_DIR, f.rel);
    if (!fs.existsSync(src)) {
      console.error(`缺少模型文件：${src}`);
      process.exit(1);
    }
    const size = fs.statSync(src).size;
    let packed;
    if (DRY) {
      // 调试：按 0.767 的实测压缩率估算分片数
      const est = Math.round(size * 0.767);
      const n = Math.max(1, Math.ceil(est / MAX_PART));
      packed = {
        parts: Array.from({ length: n }, (_, i) => ({ asset: `tr-${version}-${f.alias}-${String(i + 1).padStart(2, '0')}.gzpart`, size: Math.round(est / n) })),
        sha256: 'dry-run',
        packedSize: est,
      };
    } else {
      packed = await packFile(src, f.alias);
    }
    for (const part of packed.parts) assets.push({ asset: part.asset, size: part.size, path: path.join(OUT_DIR, part.asset) });
    packFiles.push({
      path: f.rel,
      label: f.rel.split('/').pop(),
      kind: 'gz-parts',
      parts: packed.parts,
      packedSize: packed.packedSize,
      offset,
      sha256: packed.sha256,
    });
    offset += packed.packedSize;
    totalBytes += packed.packedSize;
    console.log(
      `  ${f.rel}  ${mb(size)} → ${mb(packed.packedSize)}（${packed.parts.length} 片）` +
        (DRY ? ' [dry-run]' : ` sha256=${packed.sha256.slice(0, 12)}…`)
    );
  }

  const manifest = {
    version: TAG,
    baseUrl: BASE_URL,
    totalBytes,
    files: packFiles,
    assets,
    pack: { version: TAG, baseUrl: BASE_URL, totalBytes, files: packFiles },
  };
  if (!DRY) {
    fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    fs.writeFileSync(path.join(ROOT, 'shared', 'translatePack.ts'), renderPackTs(manifest), 'utf8');
  }
  console.log(`\n  合计 ${mb(totalBytes)} · ${assets.length} 个分片`);
  const biggest = assets.reduce((m, a) => Math.max(m, a.size), 0);
  console.log(`  最大分片 ${mb(biggest)}（上限 100MB / 个）`);
  if (!DRY) {
    console.log(`  清单：shared/translatePack.ts`);
    console.log(`  分片：release/translate-pack/（${assets.length} 个文件 + manifest.json）\n`);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});