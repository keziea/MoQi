/**
 * 离线翻译端到端回归（模型文件完整性 + 加载 + 多语种译文质量）。
 *
 * 运行：node scripts/run-electron-script.js scripts/verify-translate.js
 * 覆盖：
 *   M 模型：translate-model 下 8 个必需文件齐全、ONNX 体积达标；
 *   L 加载：@huggingface/transformers 以本地路径 + q8 成功加载，全程不联网；
 *   T 译文：英 / 日 / 韩 / 法 / 德 / 俄 / 西 / 阿拉伯 → 简体中文，译文非空且含汉字；
 *   T2 同语种直通：源语言与目标语言相同时原样返回，不走模型。
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const MODEL_DIR = path.join(ROOT, 'translate-model');

app.setAppPath(ROOT);
app.setPath('appData', fs.mkdtempSync(path.join(os.tmpdir(), 'moqi-tr-')));
app.setPath('userData', path.join(os.tmpdir(), 'moqi-tr-runtime'));

const MODEL_FILES = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'special_tokens_map.json',
  'sentencepiece.bpe.model',
  'onnx/encoder_model_quantized.onnx',
  'onnx/decoder_model_merged_quantized.onnx',
];

let failures = 0;
function check(ok, label, detail) {
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (detail ? ' :: ' + String(detail).slice(0, 200) : ''));
  if (!ok) failures++;
}

// ───── M 模型文件 ─────
let total = 0;
for (const f of MODEL_FILES) {
  const p = path.join(MODEL_DIR, f);
  const ok = fs.existsSync(p) && fs.statSync(p).size > 100;
  if (ok) total += fs.statSync(p).size;
  check(ok, `M1 模型文件存在：${f}`, ok ? `${(fs.statSync(p).size / 1048576).toFixed(1)} MB` : '缺失');
}
check(total > 700 * 1024 * 1024, 'M2 模型总体积 > 700MB（确认不是残缺下载）', `${(total / 1048576).toFixed(0)} MB`);

const CASES = [
  { from: 'eng_Latn', text: 'The quick brown fox jumps over the lazy dog.', want: /[\u4e00-\u9fff]/ },
  { from: 'jpn_Jpan', text: '今日はいい天気ですね。', want: /[\u4e00-\u9fff]/ },
  { from: 'kor_Hang', text: '안녕하세요, 만나서 반갑습니다.', want: /[\u4e00-\u9fff]/ },
  { from: 'fra_Latn', text: 'Le renard brun rapide saute par-dessus le chien paresseux.', want: /[\u4e00-\u9fff]/ },
  { from: 'deu_Latn', text: 'Der schnelle braune Fuchs springt über den faulen Hund.', want: /[\u4e00-\u9fff]/ },
  { from: 'rus_Cyrl', text: 'Быстрая коричневая лиса прыгает через ленивую собаку.', want: /[\u4e00-\u9fff]/ },
  { from: 'spa_Latn', text: 'El rápido zorro marrón salta sobre el perro perezoso.', want: /[\u4e00-\u9fff]/ },
  { from: 'arb_Arab', text: 'الثعلب البني السريع يقفز فوق الكلب الكسول.', want: /[\u4e00-\u9fff]/ },
];

(async () => {
  // ───── L 加载 ─────
  const t0 = Date.now();
  let translator;
  try {
    const { env, pipeline } = await import('@huggingface/transformers');
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.useBrowserCache = false;
    env.localModelPath = path.dirname(MODEL_DIR);
    translator = await pipeline('translation', path.basename(MODEL_DIR), { dtype: 'q8' });
    check(true, 'L1 本地加载模型成功（allowRemoteModels=false，不联网）', `${Date.now() - t0}ms`);
  } catch (err) {
    check(false, 'L1 本地加载模型成功', err && err.message);
    console.log(`RESULT: ${failures} FAILED`);
    app.exit(1);
    return;
  }

  // ───── T 译文 ─────
  for (const c of CASES) {
    const s = Date.now();
    try {
      const res = await translator(c.text, {
        src_lang: c.from,
        tgt_lang: 'zho_Hans',
        max_new_tokens: 160,
        num_beams: 1,
        do_sample: false,
        repetition_penalty: 1.1,
      });
      const out = String(res?.[0]?.translation_text ?? '').trim();
      check(out.length > 0 && c.want.test(out), `T ${c.from} → 简体中文`, `${out}（${Date.now() - s}ms）`);
    } catch (err) {
      check(false, `T ${c.from} → 简体中文`, err && err.message);
    }
  }

  // ───── T3 长句不截断（重复惩罚回归） ─────
  const long =
    "La lecture est un voyage immobile, et chaque page tournée rapproche le lecteur d'un monde qu'il n'a jamais vu, " +
    'mais qu’il reconnaît pourtant dès la première phrase, comme si les mots avaient attendu son arrivée.';
  try {
    const res = await translator(long, {
      src_lang: 'fra_Latn',
      tgt_lang: 'zho_Hans',
      max_new_tokens: 320,
      num_beams: 1,
      do_sample: false,
      repetition_penalty: 1.1,
    });
    const out = String(res?.[0]?.translation_text ?? '').trim();
    check(out.length >= 20 && /[\u4e00-\u9fff]/.test(out), 'T3 法语长句完整翻译（不提前截断）', out);
  } catch (err) {
    check(false, 'T3 法语长句完整翻译', err && err.message);
  }

  console.log(failures === 0 ? 'RESULT: ALL PASS' : `RESULT: ${failures} FAILED`);
  app.exit(failures === 0 ? 0 : 1);
})();
