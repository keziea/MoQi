/**
 * 离线翻译服务（主进程）。
 *
 * 引擎：NLLB-200 distilled 600M（ONNX int8 量化，约 895MB），经 @huggingface/transformers
 * 在本机 CPU 上推理；支持 202 种语言 → 中文（简体）/ 任意语言互译。
 * 全程不联网：模型文件位于 resources/translate-model（安装版内置）或 Data/translate-model
 * （绿色版 / 精简版按需下载的离线翻译包）。
 *
 * 关键设计：
 *   · 首次调用才加载模型（约几秒），之后常驻本进程，重复查询走缓存；
 *   · 长文本按句号/换行切成 ≤240 字的小段依次翻译，保持段落结构；
 *   · 请求串行排队，避免同一会话并发 generate；进度通过 translate:progress 推给界面；
 *   · 精简版没有模型时 translate:status 返回 installed:false，界面引导下载离线翻译包。
 */
import { app, ipcMain, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { paths } from './store/paths';
import { TRANSLATE_LANGS, TARGET_LANG } from '../shared/translateLangs';
import { TRANSLATE_PACK } from '../shared/translatePack';

/** 判空目录：必须存在的模型文件（下载后解压/校验也以此为准） */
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

export interface TranslateStatus {
  /** 模型文件齐全可加载 */
  installed: boolean;
  /** 已加载完成，可直接翻译 */
  ready: boolean;
  /** 正在首次加载模型 */
  loading: boolean;
  /** 最近一次错误（加载/推理） */
  error: string | null;
  /** 模型随安装包内置（true）还是位于 Data（下载的离线包） */
  bundled: boolean;
  /** 是否提供可在软件内下载的离线翻译包 */
  canDownload: boolean;
  /** 是否正在后台下载离线翻译包（首次启动自动安装 / 面板里点下载） */
  downloading: boolean;
  /** 离线包下载进度（0–100；未在下载时为 null） */
  downloadPercent: number | null;
  /** 当前模型所在目录（仅调试/关于面板用） */
  modelDir: string;
}

export interface TranslateRequest {
  text: string;
  /** 源语言代码；留空或 auto 时由主进程按文字系统兜底识别 */
  from?: string;
  /** 目标语言代码；缺省 zho_Hans */
  to?: string;
}

export interface TranslateResponse {
  ok: boolean;
  text: string;
  from: string;
  to: string;
  /** 是否自动识别了源语言（请求里没给） */
  detected: boolean;
  cached: boolean;
  elapsedMs: number;
  error?: string;
}

const LANG_CODES = new Set(TRANSLATE_LANGS.map((l) => l.code));

function isModelReady(dir: string): boolean {
  try {
    for (const f of MODEL_FILES) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (!st.isFile() || st.size < 100) return false;
    }
    const enc = fs.statSync(path.join(dir, 'onnx', 'encoder_model_quantized.onnx'));
    const dec = fs.statSync(path.join(dir, 'onnx', 'decoder_model_merged_quantized.onnx'));
    return enc.size > 100 * 1024 * 1024 && dec.size > 100 * 1024 * 1024;
  } catch {
    return false;
  }
}

function candidateDirs(): { dir: string; bundled: boolean }[] {
  const out: { dir: string; bundled: boolean }[] = [];
  const envDir = process.env.MOQI_TRANSLATE_MODEL;
  if (envDir) out.push({ dir: path.resolve(envDir), bundled: true });
  if (app.isPackaged) out.push({ dir: path.join(process.resourcesPath, 'translate-model'), bundled: true });
  out.push({ dir: path.join(app.getAppPath(), 'translate-model'), bundled: true });
  try {
    out.push({ dir: path.join(paths.data(), 'translate-model'), bundled: false });
  } catch {
    /* 路径尚未初始化（测试早期） */
  }
  // 兼容绿色版：程序目录下 Data/translate-model 与单根 <容器>/Data 一致，paths.data 已覆盖
  return out;
}

function locateModel(): { dir: string; bundled: boolean } | null {
  for (const c of candidateDirs()) {
    if (isModelReady(c.dir)) return c;
  }
  return null;
}

// ─────────────────────────────── 模型加载 ───────────────────────────────

type Translator = (
  text: string,
  opts: Record<string, unknown>
) => Promise<Array<{ translation_text?: string }>>;

let translator: Translator | null = null;
let translatorDir = '';
let loading: Promise<Translator> | null = null;
let loadError: string | null = null;
let ready = false;
let lastStatusError: string | null = null;

function sendProgress(payload: Record<string, unknown>): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue;
    try {
      w.webContents.send('translate:progress', payload);
    } catch {
      /* ignore */
    }
  }
}

async function loadTranslator(): Promise<Translator> {
  if (translator && ready) return translator;
  if (loading) return loading;
  const found = locateModel();
  if (!found) {
    throw new Error('离线翻译模型未安装');
  }
  loadError = null;
  sendProgress({ phase: 'loading', percent: null });
  loading = (async () => {
    // TS commonjs 下动态 import 会走 require；@huggingface/transformers 提供 CJS 入口
    const mod = (await import('@huggingface/transformers')) as unknown as {
      env: Record<string, unknown>;
      pipeline: (task: string, model: string, opts?: Record<string, unknown>) => Promise<Translator>;
    };
    const { env, pipeline } = mod;
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.useBrowserCache = false;
    env.localModelPath = path.dirname(found.dir);
    const t = await pipeline('translation', path.basename(found.dir), { dtype: 'q8' });
    translator = t;
    translatorDir = found.dir;
    ready = true;
    sendProgress({ phase: 'ready', percent: null });
    return t;
  })();
  try {
    return await loading;
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
    lastStatusError = `翻译模型加载失败：${loadError}`;
    loading = null;
    throw err;
  }
}

// ─────────────────────────────── 语言与分段 ───────────────────────────────

function detectScriptLanguage(text: string): string {
  const s = text || '';
  if (/[\u3040-\u30ff]/.test(s)) return 'jpn_Jpan';
  if (/[\uac00-\ud7af\u1100-\u11ff]/.test(s)) return 'kor_Hang';
  if (/[\u3400-\u9fff\uf900-\ufaff]/.test(s)) return 'zho_Hans';
  if (/[\u0600-\u06ff\u0750-\u077f]/.test(s)) return 'arb_Arab';
  if (/[\u0400-\u04ff\u0500-\u052f]/.test(s)) return 'rus_Cyrl';
  if (/[\u0590-\u05ff]/.test(s)) return 'heb_Hebr';
  if (/[\u0900-\u097f]/.test(s)) return 'hin_Deva';
  if (/[\u0370-\u03ff\u1f00-\u1fff]/.test(s)) return 'ell_Grek';
  if (/[\u0e00-\u0e7f]/.test(s)) return 'tha_Thai';
  if (/[\uac00-\ud7af]/.test(s)) return 'kor_Hang';
  return 'eng_Latn';
}

function normalizeLang(input: string | undefined, fallback: string): string {
  const v = String(input || '').trim();
  if (v && v !== 'auto' && LANG_CODES.has(v)) return v;
  return fallback;
}

const MAX_CHUNK = 240;

function splitLongSentence(sentence: string): string[] {
  if (sentence.length <= MAX_CHUNK) return [sentence];
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > MAX_CHUNK) {
    // 优先在逗号/分号/空格处断开
    const window = rest.slice(0, MAX_CHUNK);
    let cut = Math.max(
      window.lastIndexOf('，'),
      window.lastIndexOf(','),
      window.lastIndexOf('；'),
      window.lastIndexOf(';'),
      window.lastIndexOf('、'),
      window.lastIndexOf(' ')
    );
    if (cut < MAX_CHUNK * 0.45) cut = MAX_CHUNK - 1;
    out.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

/** 把一段正文按句末标点切成 ≤240 字的段（保持顺序）；换行由调用方保留 */
function chunkParagraph(paragraph: string): string[] {
  const p = paragraph.trim();
  if (!p) return [];
  if (p.length <= MAX_CHUNK) return [p];
  // 句末标点后切分（不丢标点）
  const sentences = p
    .split(/(?<=[。！？!?;；…])\s*|(?<=\.)\s+(?=[A-ZÄÖÜÀ-Ý\u4e00-\u9fff])/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const sen of sentences) {
    for (const piece of splitLongSentence(sen)) {
      if (!cur) cur = piece;
      else if (cur.length + 1 + piece.length <= MAX_CHUNK) cur = `${cur} ${piece}`.replace(/\s+(?=[，。！？、；：])/g, '');
      else {
        chunks.push(cur);
        cur = piece;
      }
    }
  }
  if (cur) chunks.push(cur);
  return chunks.length ? chunks : splitLongSentence(p);
}

// ─────────────────────────────── 译文润色 ───────────────────────────────

/**
 * NLLB 译成中文后常带半角标点（「今天很好,我们去散步.」），直接展示很别扭。
 * 统一换成全角标点，同时保护数字里的千分位逗号 / 小数点 / 时间冒号，以及英文缩写。
 */
function polishCjkPunctuation(text: string, to: string): string {
  if (!/^(zho|yue)/.test(to)) return text;
  const kSep = '\uE001'; // 数字之间的逗号
  const kDot = '\uE002'; // 小数点
  const kColon = '\uE003'; // 时间冒号
  let s = text
    .replace(/(\d),(\d)/g, `$1${kSep}$2`)
    .replace(/(\d)\.(\d)/g, `$1${kDot}$2`)
    .replace(/(\d):(\d)/g, `$1${kColon}$2`)
    .replace(/\.{3,}|…+/g, '……')
    .replace(/,\s*/g, '，')
    .replace(/;\s*/g, '；')
    .replace(/:\s*/g, '：')
    .replace(/\?\s*/g, '？')
    .replace(/!\s*/g, '！')
    // 句点：后面不是字母数字时当句号（U.S.A 这类缩写保留）
    .replace(/\.(?![A-Za-z0-9])/g, '。')
    // 全角标点前不留空格，句末标点后紧跟的空白去掉
    .replace(/[ \t]+(?=[，。；：？！、])/g, '')
    .replace(/([，。；：？！、])[ \t]+(?=[\u4e00-\u9fff])/g, '$1')
    .replace(new RegExp(kSep, 'g'), ',')
    .replace(new RegExp(kDot, 'g'), '.')
    .replace(new RegExp(kColon, 'g'), ':');
  // 成对的半角括号包着中文时换全角
  s = s.replace(/\(([^()]*[\u4e00-\u9fff][^()]*)\)/g, '（$1）');
  return s;
}

// ─────────────────────────────── 翻译执行 ───────────────────────────────

const cache = new Map<string, string>();
const CACHE_MAX = 300;
let queue: Promise<unknown> = Promise.resolve();

function cacheGet(key: string): string | undefined {
  const v = cache.get(key);
  if (v !== undefined) {
    cache.delete(key);
    cache.set(key, v);
  }
  return v;
}

function cacheSet(key: string, value: string): void {
  cache.set(key, value);
  while (cache.size > CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first === undefined) break;
    cache.delete(first);
  }
}

async function doTranslate(req: TranslateRequest): Promise<TranslateResponse> {
  const t0 = Date.now();
  const raw = String(req?.text ?? '');
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const fallbackTo = TARGET_LANG;
  const to = normalizeLang(req?.to, fallbackTo);
  let from = String(req?.from || '').trim();
  let detected = false;
  if (!from || from === 'auto' || !LANG_CODES.has(from)) {
    from = detectScriptLanguage(text);
    detected = true;
  }
  if (!text) {
    return { ok: true, text: '', from, to, detected, cached: false, elapsedMs: 0 };
  }
  if (text.length > 30000) {
    return {
      ok: false,
      text: '',
      from,
      to,
      detected,
      cached: false,
      elapsedMs: Date.now() - t0,
      error: '一次最多翻译 3 万字，请分段再试',
    };
  }
  if (from === to) {
    return { ok: true, text, from, to, detected, cached: false, elapsedMs: Date.now() - t0 };
  }
  const key = `${from}>${to}\n${text}`;
  const hit = cacheGet(key);
  if (hit !== undefined) {
    return { ok: true, text: hit, from, to, detected, cached: true, elapsedMs: Date.now() - t0 };
  }

  const t = await loadTranslator();

  // 按换行分段；空行保留
  const lines = text.split('\n');
  const jobs: { lineIndex: number; chunks: string[] }[] = [];
  let total = 0;
  for (let i = 0; i < lines.length; i++) {
    const chunks = chunkParagraph(lines[i]);
    if (chunks.length) {
      jobs.push({ lineIndex: i, chunks });
      total += chunks.length;
    }
  }

  let done = 0;
  const outLines = lines.slice();
  let lastProgress = 0;
  for (const job of jobs) {
    const pieces: string[] = [];
    for (const chunk of job.chunks) {
      const maxNew = Math.min(512, Math.max(80, Math.ceil(chunk.length * 2.4)));
      const res = await t(chunk, {
        src_lang: from,
        tgt_lang: to,
        max_new_tokens: maxNew,
        num_beams: 1,
        do_sample: false,
        // NLLB 偶尔会在长句中间提前输出句号（法语长句实测只译出前半句）；
        // 轻微重复惩罚（1.1）能挡住这种退化，译文也更完整。
        repetition_penalty: 1.1,
      });
      const translated = String(res?.[0]?.translation_text ?? '').trim();
      pieces.push(translated || chunk);
      done += 1;
      const now = Date.now();
      if (now - lastProgress > 120 || done === total) {
        lastProgress = now;
        sendProgress({ phase: 'translate', done, total, percent: Math.round((done / Math.max(1, total)) * 100) });
      }
    }
    // 中文 / 日文等无需空格拼接；拉丁语系句子之间补空格
    const cjkTarget = /^(zho|yue|jpn)/.test(to);
    function joinPieces(list: string[]): string {
      if (list.length <= 1) return list[0] || '';
      if (cjkTarget) return list.join('');
      return list.join(' ');
    }
    outLines[job.lineIndex] = joinPieces(pieces);
  }
  const result = polishCjkPunctuation(
    outLines
      .map((l) => l.trimEnd())
      .join('\n')
      .trim(),
    to
  );
  cacheSet(key, result);
  sendProgress({ phase: 'done', percent: 100 });
  return { ok: true, text: result, from, to, detected, cached: false, elapsedMs: Date.now() - t0 };
}

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

// ─────────────────────────────── 离线翻译包下载 ───────────────────────────────

const PACK_DIR_NAME = 'translate-model';
const PACK_TMP_NAME = 'translate-model.part';

let packDownloading = false;
let packPercent: number | null = null;
let packError: string | null = null;

function sendPackProgress(payload: Record<string, unknown>): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed()) continue;
    try {
      w.webContents.send('translate:pack-progress', payload);
    } catch {
      /* ignore */
    }
  }
}

function downloadFile(
  url: string,
  dest: string,
  onProgress?: (received: number, total: number) => void,
  signal?: { aborted: boolean },
  redirects = 0
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('已取消'));
    if (redirects > 6) return reject(new Error('重定向次数过多'));
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'Mozilla/5.0 MoqiReader' }, timeout: 120000 },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, url).toString();
          return downloadFile(next, dest, onProgress, signal, redirects + 1).then(resolve, reject);
        }
        if (status !== 200) {
          res.resume();
          return reject(new Error(`下载失败 HTTP ${status}`));
        }
        const total = Number(res.headers['content-length']) || 0;
        let received = 0;
        const tmp = `${dest}.dl`;
        const out = fs.createWriteStream(tmp);
        let finished = false;
        res.on('data', (d: Buffer) => {
          if (signal?.aborted) {
            if (!finished) {
              finished = true;
              res.destroy();
              out.destroy();
              try {
                fs.rmSync(tmp, { force: true });
              } catch {
                /* ignore */
              }
              reject(new Error('已取消'));
            }
            return;
          }
          received += d.length;
          out.write(d);
          onProgress?.(received, total);
        });
        res.on('end', () => {
          if (finished) return;
          out.end(() => {
            finished = true;
            try {
              fs.renameSync(tmp, dest);
              resolve();
            } catch (e) {
              reject(e);
            }
          });
        });
        res.on('error', (e) => {
          if (finished) return;
          finished = true;
          try {
            out.destroy();
            fs.rmSync(tmp, { force: true });
          } catch {
            /* ignore */
          }
          reject(e);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('下载超时')));
    req.on('error', (e) => reject(e));
  });
}

function gunzipFile(src: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const input = fs.createReadStream(src);
    const gz = zlib.createGunzip();
    const out = fs.createWriteStream(`${dest}.gunzip`);
    input.on('error', reject);
    gz.on('error', reject);
    out.on('error', reject);
    out.on('finish', () => {
      try {
        fs.renameSync(`${dest}.gunzip`, dest);
        resolve();
      } catch (e) {
        reject(e);
      }
    });
    input.pipe(gz).pipe(out);
  });
}

function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('error', reject);
    s.on('data', (d) => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

const packAbort = { aborted: false };

/**
 * 下载离线翻译包（精简版 / 绿色版用）：按 shared/translatePack.ts 清单，
 * 从 Gitee 发行版附件逐一下载到 Data/translate-model.part，校验 SHA-256 后启用。
 */
async function downloadPack(): Promise<{ ok: boolean; error?: string }> {
  if (packDownloading) return { ok: true };
  if (locateModel()) return { ok: true };
  const pack = TRANSLATE_PACK;
  if (!pack || !pack.files?.length) {
    return { ok: false, error: '当前版本没有可下载的离线翻译包' };
  }
  packDownloading = true;
  packError = null;
  packPercent = 0;
  packAbort.aborted = false;
  const tmpRoot = path.join(paths.data(), PACK_TMP_NAME);
  const finalRoot = path.join(paths.data(), PACK_DIR_NAME);
  try {
    // 清理上次残留
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    fs.mkdirSync(tmpRoot, { recursive: true });
    const totalBytes =
      pack.files.reduce((s, f) => s + (f.kind === 'gz-parts' ? f.packedSize || 0 : f.size || 0), 0) || 1;
    let doneBytes = 0;
    const report = (extra?: Record<string, unknown>) => {
      const pct = Math.max(0, Math.min(100, Math.round((doneBytes / totalBytes) * 100)));
      packPercent = pct;
      sendPackProgress({ phase: 'download', percent: pct, doneBytes, totalBytes, ...extra });
    };
    report();
    for (const f of pack.files) {
      const rel = f.path;
      const target = path.join(tmpRoot, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (f.kind === 'direct') {
        const url = pack.baseUrl + encodeURIComponent(String(f.asset || ''));
        await downloadFile(
          url,
          target,
          (received) => {
            doneBytes = Math.min(totalBytes, (f.offset || 0) + received);
            report({ file: f.label || rel });
          },
          packAbort
        );
        doneBytes = Math.min(totalBytes, (f.offset || 0) + (f.size || 0));
        report();
        if (f.sha256) {
          const got = await sha256File(target);
          if (got !== f.sha256) throw new Error(`文件校验失败：${rel}`);
        }
      } else if (f.kind === 'gz-parts') {
        const gzTmp = path.join(tmpRoot, `${rel}.gz`);
        const partList = f.parts || [];
        const packedSize = f.packedSize || partList.reduce((s, p) => s + (p.size || 0), 0);
        const fd = fs.openSync(gzTmp, 'w');
        try {
          let priorBytes = 0;
          for (const part of partList) {
            const url = pack.baseUrl + encodeURIComponent(String(part.asset || ''));
            const partTmp = path.join(tmpRoot, `${part.asset}.dlpart`);
            const baseBytes = (f.offset || 0) + priorBytes;
            await downloadFile(
              url,
              partTmp,
              (received) => {
                doneBytes = Math.min(totalBytes, baseBytes + received);
                report({ file: f.label || rel });
              },
              packAbort
            );
            doneBytes = Math.min(totalBytes, baseBytes + (part.size || 0));
            report({ file: f.label || rel });
            // 追加到 .gz
            const buf = fs.readFileSync(partTmp);
            fs.writeSync(fd, buf, 0, buf.length, null);
            fs.rmSync(partTmp, { force: true });
            priorBytes += part.size || 0;
          }
        } finally {
          fs.closeSync(fd);
        }
        await gunzipFile(gzTmp, target);
        fs.rmSync(gzTmp, { force: true });
        if (f.sha256) {
          const got = await sha256File(target);
          if (got !== f.sha256) throw new Error(`文件校验失败：${rel}`);
        }
        doneBytes = Math.min(totalBytes, (f.offset || 0) + packedSize);
        report();
      }
    }
    // 校验齐全后原子替换
    try {
      fs.rmSync(finalRoot, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    fs.renameSync(tmpRoot, finalRoot);
    fs.writeFileSync(
      path.join(finalRoot, '.installed.json'),
      JSON.stringify({ version: pack.version, at: Date.now() }),
      'utf8'
    );
    packPercent = null;
    sendPackProgress({ phase: 'done', percent: 100 });
    return { ok: true };
  } catch (err) {
    const msg = packAbort.aborted ? '已取消下载' : err instanceof Error ? err.message : String(err);
    packError = msg;
    packPercent = null;
    sendPackProgress({ phase: 'error', percent: null, error: msg });
    return { ok: false, error: msg };
  } finally {
    packDownloading = false;
    try {
      if (!fs.existsSync(path.join(finalRoot, MODEL_FILES[0]))) {
        // 失败时清掉临时目录，节省磁盘
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      }
    } catch {
      /* ignore */
    }
  }
}

// ─────────────────────────────── 状态与 IPC ───────────────────────────────

function currentStatus(): TranslateStatus {
  const found = locateModel();
  return {
    installed: !!found,
    ready: ready && !!translator,
    loading: !!loading && !ready,
    error: lastStatusError,
    bundled: found?.bundled ?? true,
    canDownload: !found && !!TRANSLATE_PACK && TRANSLATE_PACK.files.length > 0,
    downloading: packDownloading,
    downloadPercent: packDownloading ? packPercent : null,
    modelDir: found?.dir || translatorDir || '',
  };
}

/** 安装完离线包后清掉旧的加载状态，下次翻译重新加载新模型 */
function resetTranslatorState(): void {
  translator = null;
  translatorDir = '';
  ready = false;
  loadError = null;
  lastStatusError = null;
  loading = null;
  cache.clear();
}

/**
 * 首次启动自动安装离线翻译包：
 * 安装包本身只有几十 MB（Gitee 单附件上限 100MB，装不下 870MB 的模型），
 * 所以只要本机还没有模型、且当前联网，就在后台安静地把离线包拉下来装好，
 * 装完即永久离线可用——用户不需要做任何设置。
 */
export function autoInstallOfflinePack(): boolean {
  try {
    if (locateModel()) return false;
    if (packDownloading) return false;
    if (!TRANSLATE_PACK || !TRANSLATE_PACK.files?.length) return false;
    void enqueue(() => downloadPack()).then((res) => {
      if (res.ok) resetTranslatorState();
    });
    return true;
  } catch {
    return false;
  }
}

export function registerTranslateIpc(): void {
  // 读一次状态并把错误清掉（避免错误一直挂着）
  ipcMain.handle('translate:status', () => {
    const st = currentStatus();
    if (loadError && st.ready) lastStatusError = null;
    return st;
  });

  ipcMain.handle('translate:warmup', async () => {
    if (!locateModel()) return { ok: false, error: '离线翻译模型未安装' };
    try {
      await loadTranslator();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('translate:text', async (_e, req: TranslateRequest) => {
    try {
      return await enqueue(() => doTranslate(req));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastStatusError = `翻译失败：${msg}`;
      return {
        ok: false,
        text: '',
        from: req?.from || '',
        to: req?.to || TARGET_LANG,
        detected: false,
        cached: false,
        elapsedMs: 0,
        error: msg,
      } satisfies TranslateResponse;
    }
  });

  ipcMain.handle('translate:downloadPack', async () => {
    if (packDownloading) return { ok: true };
    const res = await enqueue(() => downloadPack());
    if (res.ok) resetTranslatorState();
    return res;
  });

  ipcMain.handle('translate:cancelDownload', () => {
    if (packDownloading) packAbort.aborted = true;
    return true;
  });

  ipcMain.handle('translate:reset', async () => {
    if (packDownloading) return { ok: false };
    translator = null;
    translatorDir = '';
    ready = false;
    loadError = null;
    lastStatusError = null;
    loading = null;
    cache.clear();
    return { ok: true };
  });

  ipcMain.handle('translate:seen', () => {
    lastStatusError = null;
    return true;
  });
}

export { MODEL_FILES };
