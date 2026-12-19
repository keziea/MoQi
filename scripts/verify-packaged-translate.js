/**
 * 打包产物离线翻译验证：用 win-unpacked 里的主进程依赖（transformers + onnxruntime-node）
 * 加载离线翻译模型真实翻译，证明「装好的软件不联网也能翻」。
 *
 * 新版分发架构：安装包里只带运行库（约 100MB 以内），850MB 的模型以 14 个 .gzpart 分片
 * 上传到 Gitee 发行版；软件首次启动（联网时）自动下载装到 Data/translate-model。
 * 所以这里从命令行指定的目录（默认项目根 translate-model/，或解包后的 Data/translate-model）加载模型。
 *
 * 运行：node scripts/verify-packaged-translate.js <win-unpacked 目录> [模型目录]
 */
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const UNPACKED = process.argv[2] ? path.resolve(process.argv[2]) : '';
if (!UNPACKED || !fs.existsSync(UNPACKED)) {
  console.error('用法：node scripts/verify-packaged-translate.js <win-unpacked 目录> [模型目录]');
  process.exit(1);
}
const MODEL_DIR = path.resolve(process.argv[3] || path.join(ROOT, 'translate-model'));
const APP_DIR = path.join(UNPACKED, 'resources', 'app');

let ok = true;
const check = (cond, label, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${label}${detail ? ` :: ${detail}` : ''}`);
  if (!cond) ok = false;
};

// ───── 1. 运行库在安装包里，且只保留 Windows x64 需要的部分 ─────
const tf = path.join(APP_DIR, 'node_modules', '@huggingface', 'transformers', 'dist', 'transformers.node.cjs');
check(fs.existsSync(tf), 'transformers 主进程入口在安装包里', tf);
const ortDir = path.join(APP_DIR, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v3', 'win32', 'x64');
for (const f of ['onnxruntime.dll', 'onnxruntime_binding.node']) {
  check(fs.existsSync(path.join(ortDir, f)), `ONNX 运行库 ${f}`);
}
check(
  !fs.existsSync(path.join(APP_DIR, 'node_modules', 'onnxruntime-web')),
  'onnxruntime-web（~90MB，用不到）没有进安装包'
);
check(
  !fs.existsSync(path.join(APP_DIR, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v3', 'darwin')),
  'onnxruntime 其它平台库（~150MB）没有进安装包'
);

// ───── 2. 模型文件（来自分片下载或本地 translate-model/） ─────
for (const f of ['config.json', 'tokenizer.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']) {
  const p = path.join(MODEL_DIR, f);
  const exists = fs.existsSync(p);
  check(exists, `离线模型文件 ${f}`, exists ? `${(fs.statSync(p).size / 1048576).toFixed(1)} MB` : '缺失');
}

// ───── 3. 用打包后的 transformers + onnxruntime 真实翻译（子进程里跑，避免污染本进程） ─────
const runner = `
const path = require('path');
const APP = ${JSON.stringify(APP_DIR)};
const MODEL_DIR = ${JSON.stringify(MODEL_DIR)};
(async () => {
  const { env, pipeline } = require(path.join(APP, 'node_modules/@huggingface/transformers/dist/transformers.node.cjs'));
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.localModelPath = path.dirname(MODEL_DIR);
  const t = await pipeline('translation', path.basename(MODEL_DIR), { dtype: 'q8' });
  const cases = [
    ['eng_Latn', 'Offline translation works right after installation.'],
    ['jpn_Jpan', 'インストール後すぐにオフラインで翻訳できます。'],
    ['fra_Latn', 'La traduction hors ligne fonctionne dès l installation.'],
  ];
  let bad = 0;
  for (const [from, text] of cases) {
    const r = await t(text, { src_lang: from, tgt_lang: 'zho_Hans', max_new_tokens: 160, num_beams: 1, do_sample: false, repetition_penalty: 1.1 });
    const out = String(r?.[0]?.translation_text ?? '').trim();
    const good = out.length > 0 && /[\\u4e00-\\u9fff]/.test(out);
    console.log((good ? 'PASS' : 'FAIL') + ' 打包产物翻译 ' + from + ' :: ' + out);
    if (!good) bad++;
  }
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAIL 打包产物翻译异常 :: ' + (e && e.message)); process.exit(1); });
`;

const res = spawnSync(process.execPath, ['-e', runner], {
  cwd: APP_DIR,
  encoding: 'utf8',
  timeout: 10 * 60 * 1000,
});
process.stdout.write(res.stdout || '');
if (res.stderr) process.stderr.write(res.stderr.split('\n').slice(-6).join('\n') + '\n');
if (res.status !== 0) ok = false;

console.log(ok ? '\nRESULT: ALL PASS' : '\nRESULT: FAILED');
process.exit(ok ? 0 : 1);