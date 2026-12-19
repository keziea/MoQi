/**
 * 生成内置全字库词典（离线）：
 *
 * 数据源（均为开放数据，详细许可见 src/assets/dict/README.md）：
 *   - 单字基础/现代释义：pwxcoo/chinese-xinhua word.json（MIT）
 *   - 现代词语/单字释义：CNMan/XDHYCD7th XDHYCD7th.txt（社区校对，见 README 许可提示）
 *   - 词频：fxsjy/jieba dict.txt（MIT，用于词语排序与筛选）
 *   - 全 Unicode 汉字：unicode.org Unihan.zip（Unicode License）
 *       · kMandarin / kHanyuPinyin / kXHC1983 → 普通话读音
 *       · kRSUnicode / kTotalStrokes → 部首（214 康熙部首）与笔画
 *       · kDefinition → 英文释义
 *       · kSimplifiedVariant / kTraditionalVariant → 关联字形
 *       · kCantonese / kJapaneseOn / kJapaneseKun / kKorean / kVietnamese / kFanqie → 其他语言读音与反切
 *   - 古典释义：samsonhoi/kangxi-dictionary kx_full.xlsx（MIT，《康熙字典》原文，48,709 字）
 *
 * 输出：src/assets/dict/dict.json（v2）
 * 结构：
 *   chars[字] = [读音(用|分隔), 部首, 笔画, 结构(预留), 现代释义(用\n分隔),
 *                英文释义, 关联字形(用|分隔), 其他读音(粤:..|日:..|韩:..|越:..|反切:..),
 *                《康熙字典》摘要]
 *   words[词] = [拼音, 释义(用\n分隔)]
 *
 * 用法：
 *   node scripts/build-dict.js
 * 可用环境变量指定源文件（默认在系统临时目录 moqi-dict-sources/ 下）：
 *   MOQI_DICT_DIR / MOQI_DICT_WORD / MOQI_DICT_MODERN / MOQI_DICT_FREQ / MOQI_DICT_UNIHAN / MOQI_DICT_KANGXI
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const JSZip = require('jszip');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = process.env.MOQI_DICT_DIR || path.join(os.tmpdir(), 'moqi-dict-sources');
const WORD_SRC = process.env.MOQI_DICT_WORD || path.join(SRC_DIR, 'word.json');
const MODERN_SRC = process.env.MOQI_DICT_MODERN || path.join(SRC_DIR, 'XDHYCD7th.txt');
const FREQ_SRC = process.env.MOQI_DICT_FREQ || path.join(SRC_DIR, 'jieba.txt');
const UNIHAN_SRC = process.env.MOQI_DICT_UNIHAN || path.join(SRC_DIR, 'Unihan.zip');
const KANGXI_SRC = process.env.MOQI_DICT_KANGXI || path.join(SRC_DIR, 'kx_full.xlsx');
const CI_SRC = process.env.MOQI_DICT_CI || path.join(SRC_DIR, 'ci.json');
const IDIOM_SRC = process.env.MOQI_DICT_IDIOM || path.join(SRC_DIR, 'idiom.json');
const IDS_SRC = process.env.MOQI_DICT_IDS || path.join(SRC_DIR, 'ids.txt');
const OUT_DIR = path.join(ROOT, 'src', 'assets', 'dict');
const OUT = path.join(OUT_DIR, 'dict.json');

const MAX_SENSES = 6;
const MAX_CHAR_CHARS = Number(process.env.MOQI_DICT_CHAR_MAX || 320);
const MAX_WORD_CHARS = Number(process.env.MOQI_DICT_WORD_MAX || 120);
const MAX_WORDS = Number(process.env.MOQI_DICT_WORDS || 65000);
const MAX_KANGXI_CHARS = Number(process.env.MOQI_DICT_KANGXI_MAX || 160);
const MAX_EN_CHARS = Number(process.env.MOQI_DICT_EN_MAX || 240);

const HAN = /^[\u3007\u3400-\u9fff\uf900-\ufaff]$|^[\u{20000}-\u{3ffff}]$/u;
const isHan = (s) => !!s && HAN.test(s);

function fail(msg) {
  console.error(`\n[build-dict] ${msg}\n`);
  process.exit(1);
}

function requireFile(file, label) {
  if (!fs.existsSync(file)) {
    fail(
      `找不到${label}：${file}\n` +
        `请把开放数据源放到 ${SRC_DIR}，或设置对应的环境变量（见脚本头部注释 / src/assets/dict/README.md）。`
    );
  }
}

async function main() {
const t0 = Date.now();
for (const [file, label] of [
  [WORD_SRC, '单字数据 word.json'],
  [MODERN_SRC, '现代汉语词典 XDHYCD7th.txt'],
  [UNIHAN_SRC, 'Unihan.zip'],
  [KANGXI_SRC, '康熙字典 kx_full.xlsx'],
]) {
  requireFile(file, label);
}

// ══════════════════════════ 1. 现代汉语词典 / 单字 ══════════════════════════

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 解析《现代汉语词典》第 7 版全文 TXT（CNMan/XDHYCD7th）。 */
function parseXdhYcd(text) {
  const map = new Map();
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const w = cur.head.trim();
    if (w) {
      let pinyin = cur.pinyin
        .replace(/ɡ/g, 'g')
        .replace(/[•·]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      let body = cur.text
        .replace(/〈[^〉]{1,10}〉/g, ' ')
        .replace(/＜[^＞]{1,6}＞/g, ' ')
        .replace(/另见[^。]*[。]?/g, ' ')
        .replace(/见\d+页[^。\n]*[。]?/g, ' ')
        .replace(/（[－—–-]{1,3}）/g, ' ')
        .replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰]/g, ' ')
        .replace(/[❶❷❸❹❺❻❼❽❾❿⓫⓬⓭⓮⓯⓰⓱⓲⓳⓴]/g, '\n')
        .replace(/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/g, '\n')
        .replace(/～/g, w)
        .replace(/[｜◇]/g, '；')
        .replace(/[ \t]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{2,}/g, '\n');
      const senses = body
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const prev = map.get(w);
      if (prev) {
        if (pinyin && !prev.pinyin.includes(pinyin)) {
          prev.pinyin = prev.pinyin ? `${prev.pinyin} / ${pinyin}` : pinyin;
        }
        prev.senses.push(...senses);
      } else {
        map.set(w, { w, pinyin, senses });
      }
    }
    cur = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^【([^】]{1,16})】(.*)$/);
    if (m) {
      flush();
      const head = m[1].trim();
      let rest = m[2].trim();
      rest = rest.replace(/^[¹²³⁴⁵⁶⁷⁸⁹⁰\s]+/, '');
      // 读音：有的条目写成（fēn•fù）这种全角括号、有的直接写 Àoyùnhuì（带大写声调字母），
      // 还可能是「（分付）（fēn•fù）」连续两对括号——先逐对剥括号，只把「整段都是拉丁字母」的当读音；
      // （方）（口）这类标注照旧剥掉不读音。
      let pinyin = '';
      for (let k = 0; k < 3; k++) {
        const tm = rest.match(/^（([^）]{1,24})）/);
        if (!tm) break;
        const inner = tm[1].trim();
        if (!pinyin && /^[\p{Script=Latin}\s•·]+$/u.test(inner)) pinyin = inner;
        rest = rest.slice(tm[0].length).trim();
      }
      if (!pinyin) {
        const pm = rest.match(/^([\p{Script=Latin}•·\s]+)/u);
        if (pm && /\p{Script=Latin}/u.test(pm[1])) {
          pinyin = pm[1].trim();
          rest = rest.slice(pm[1].length).trim();
        }
      }
      cur = { head, pinyin, text: rest };
    } else if (cur) {
      cur.text += ` ${line}`;
    }
  }
  flush();
  return [...map.values()].map((x) => ({
    word: x.w,
    pinyin: x.pinyin,
    explanation: x.senses.join('\n'),
  }));
}

function normalizeMarks(s) {
  return s
    .replace(/[⒈⒉⒊⒋⒌⒍⒎⒏⒐⒑⒒⒓⒔⒕⒖⒗⒘⒙⒚⒛]/g, '\n')
    .replace(/[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/g, '\n')
    .replace(/\r/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n');
}

function isNoise(line) {
  if (!line) return true;
  if (/--《|。--|——《/.test(line)) return true;
  if (/^【(引证|出处|详细解释|更多)】/.test(line)) return true;
  if (/^[（(]?(象形|指事|会意|形声|转注|假借)[。，,）)]/.test(line)) return true;
  return false;
}

function cleanLine(line) {
  return line
    .replace(/^\s*\d+[.、．]\s*/, '')
    .replace(/^\s*[·・]\s*/, '')
    .replace(/（图[^）]*$/g, '')
    .replace(/（[^）]{0,3}$/g, '')
    .replace(/[；，、,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripHead(line, ch) {
  const re = new RegExp(
    `^\\s*${escapeRe(ch)}(?:[（(][^）)]{1,8}[）)])?\\s*[·・]?[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüê]+\\s*`
  );
  return line.replace(re, '').trim();
}

function modernStart(text, ch) {
  const head = new RegExp(
    `^\\s*${escapeRe(ch)}(?:[（(][^）)]{1,8}[）)])?\\s*[·a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüê]+`,
    'i'
  );
  const idx = text.search(/[⒈①]/);
  const lines = text.split('\n');
  if (idx >= 0) {
    let pos = 0;
    let last = -1;
    for (let i = 0; i < lines.length; i++) {
      if (pos >= idx) break;
      if (head.test(lines[i])) last = pos;
      pos += lines[i].length + 1;
    }
    if (last >= 0) return last;
    return Math.max(0, text.lastIndexOf('\n', idx) + 1);
  }
  let pos = 0;
  for (const line of lines) {
    if (head.test(line)) return pos;
    pos += line.length + 1;
  }
  return 0;
}

function extractReadings(text, ch, fallback) {
  const re = new RegExp(
    `(?:^|\\n)\\s*${escapeRe(ch)}(?:[（(][^）)]{1,8}[）)])?\\s*[·・]?([a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüê]+)`,
    'g'
  );
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const r = m[1].toLowerCase().replace(/ɡ/g, 'g').replace(/·/g, '');
    if (!r || r.length > 12) continue;
    if (!out.includes(r)) out.push(r);
  }
  if (fallback) {
    const f = String(fallback).toLowerCase().replace(/ɡ/g, 'g').trim();
    const i = out.indexOf(f);
    if (i > 0) {
      out.splice(i, 1);
      out.unshift(f);
    } else if (i < 0 && f) {
      out.unshift(f);
    }
  }
  return out.slice(0, 5);
}

function classicSenses(text, ch, start) {
  const head = new RegExp(`^\\s*${escapeRe(ch)}\\s*$`);
  const out = [];
  for (const raw of text.slice(0, start).split('\n')) {
    const line = cleanLine(raw);
    if (!line || head.test(line)) continue;
    if (isNoise(line)) continue;
    if (/^[（(]/.test(line)) continue;
    if (/^又如/.test(line)) continue;
    if (line.length < 2 || line.length > 60) continue;
    if (/^见/.test(line)) continue;
    out.push(line);
  }
  return out.slice(-2);
}

function extractSenses(text, ch) {
  const start = modernStart(text, ch);
  const body = normalizeMarks(text.slice(start));
  const head = new RegExp(
    `^\\s*${escapeRe(ch)}(?:[（(][^）)]{1,8}[）)])?\\s*[·a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüê]+\\s*$`,
    'i'
  );
  const lines = body
    .split('\n')
    .map(cleanLine)
    .filter((l) => !isNoise(l))
    .filter((l) => l && !head.test(l) && l !== ch)
    .map((l) => stripHead(l, ch))
    .filter(Boolean)
    .filter((l) => !/^见[^，。]{1,8}[。;；]?$/.test(l));
  const senses = [];
  let used = 0;
  for (const line of lines) {
    if (senses.length >= MAX_SENSES) break;
    if (used + line.length > MAX_CHAR_CHARS && senses.length > 0) break;
    senses.push(line.length > 120 ? `${line.slice(0, 120)}…` : line);
    used += line.length;
  }
  if (used < 50) {
    const extra = classicSenses(text, ch, start).filter((l) => !senses.includes(l));
    if (extra.length) senses.unshift(...extra);
  }
  if (senses.length === 0) {
    const fallback = cleanLine(text).slice(0, 90);
    if (fallback) senses.push(fallback);
  }
  return senses.slice(0, MAX_SENSES);
}

console.log('[build-dict] 读取现代汉语词典 / 新华字典 / 词频…');
const modernData = parseXdhYcd(fs.readFileSync(MODERN_SRC, 'utf8'));
const wordData = JSON.parse(fs.readFileSync(WORD_SRC, 'utf8'));
let freq = new Map();
if (fs.existsSync(FREQ_SRC)) {
  for (const line of fs.readFileSync(FREQ_SRC, 'utf8').split('\n')) {
    const [w, f] = line.trim().split(/\s+/);
    if (w && f) freq.set(w, Number(f) || 0);
  }
}
console.log(`[build-dict] 现代词典 ${modernData.length} 条，新华字条 ${wordData.length} 条，词频 ${freq.size} 条`);

const modernChars = new Map();
for (const e of modernData) {
  if (e.word && e.word.length === 1) {
    modernChars.set(e.word, {
      pinyin: e.pinyin,
      senses: String(e.explanation || '').split('\n').filter(Boolean),
    });
  }
}

// ══════════════════════════ 2. Unihan 全汉字基础信息 ══════════════════════════

/** 214 个康熙部首 */
const RADICALS = (
  '一丨丶丿乙亅二亠人儿入八冂冖冫几凵刀力勹匕匚匸十卜卩厂厶又' +
  '口囗土士夂夊夕大女子宀寸小尢尸屮山巛工己巾干幺广廴廾弋弓彐彡彳' +
  '心戈戶手支攴文斗斤方无日曰月木欠止歹殳毋比毛氏气水火爪父爻爿片牙' +
  '牛犬玄玉瓜瓦甘生用田疋疒癶白皮皿目矛矢石示禸禾穴立竹米糸缶网羊羽' +
  '老而耒耳聿肉臣自至臼舌舛舟艮色艸虍虫血行衣襾見角言谷豆豕豸貝赤走' +
  '足身車辛辰辵邑酉采里金長門阜隶隹雨青非面革韋韭音頁風飛食首香馬骨' +
  '高髟鬥鬯鬲鬼魚鳥鹵鹿麥麻黃黍黑黹黽鼎鼓鼠鼻齊齒龍龜龠'
);
const radicalAt = (num) => RADICALS[num - 1] || '';

function unihanCode(token) {
  const m = String(token).match(/U\+([0-9A-Fa-f]+)/);
  if (!m) return '';
  const cp = parseInt(m[1], 16);
  if (cp < 0 || cp > 0x10ffff) return '';
  return String.fromCodePoint(cp);
}

function pinyinTokens(value) {
  const out = [];
  for (const part of String(value).split(/[\s,;:]+/)) {
    const p = part.trim().toLowerCase().replace(/ɡ/g, 'g');
    if (!p) continue;
    if (/^[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüêɿʅ]+$/.test(p) && p.length <= 16) out.push(p);
  }
  return out;
}

function pinyinFromHanyu(value) {
  // kHanyuPinyin: 10001.010:yī 10001.020:yí → yī, yí
  const out = [];
  for (const seg of String(value).split(/\s+/)) {
    const idx = seg.indexOf(':');
    const py = idx >= 0 ? seg.slice(idx + 1) : '';
    for (const p of pinyinTokens(py)) if (!out.includes(p)) out.push(p);
  }
  return out;
}

function capFloat(s, max, ellipsis = '…') {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  if (!str) return '';
  return str.length > max ? str.slice(0, max) + ellipsis : str;
}

console.log('[build-dict] 解析 Unihan.zip…');
const uni = new Map(); // char -> info
{
  const zip = await JSZip.loadAsync(fs.readFileSync(UNIHAN_SRC));
  const ensure = (ch) => {
    let x = uni.get(ch);
    if (!x) {
      x = { readings: [], radical: '', strokes: 0, en: '', variants: [], misc: {}, raw: {} };
      uni.set(ch, x);
    }
    return x;
  };
  const scan = async (fileName, wanted) => {
    const f = zip.file(fileName);
    if (!f) return;
    const txt = await f.async('string');
    for (const line of txt.split('\n')) {
      if (!line || line[0] === '#') continue;
      const m = line.match(/^U\+([0-9A-Fa-f]+)\s+(k\w+)\s+(.*)$/);
      if (!m) continue;
      const key = m[2];
      if (!wanted.includes(key)) continue;
      const ch = String.fromCodePoint(parseInt(m[1], 16));
      const x = ensure(ch);
      x.raw[key] = (x.raw[key] ? x.raw[key] + ' ' : '') + m[3].trim();
    }
  };
  await scan('Unihan_IRGSources.txt', ['kRSUnicode', 'kTotalStrokes', 'kCompatibilityVariant']);
  await scan('Unihan_Readings.txt', [
    'kMandarin',
    'kTGHZ2013',
    'kHanyuPinyin',
    'kXHC1983',
    'kHanyuPinlu',
    'kCantonese',
    'kJapaneseOn',
    'kJapaneseKun',
    'kKorean',
    'kVietnamese',
    'kDefinition',
    'kFanqie',
    'kJapanese',
  ]);
  await scan('Unihan_Variants.txt', ['kSimplifiedVariant', 'kTraditionalVariant', 'kZVariant', 'kSpoofingVariant']);

  for (const [ch, x] of uni) {
    const raw = x.raw;
    // 读音：kMandarin 打头，再补 kTGHZ2013 / kXHC1983 / kHanyuPinyin / kHanyuPinlu 里的其他读法
    const merged = [];
    const pushAll = (arr) => {
      for (const r of arr) {
        const v = String(r || '').trim().toLowerCase().replace(/ɡ/g, 'g');
        if (v && !merged.includes(v)) merged.push(v);
      }
    };
    pushAll(pinyinTokens(raw.kMandarin || ''));
    for (const key of ['kTGHZ2013', 'kXHC1983', 'kHanyuPinyin', 'kHanyuPinlu']) {
      if (!raw[key]) continue;
      pushAll(pinyinTokens(raw[key]));
      pushAll(pinyinFromHanyu(raw[key]));
    }
    x.readings = merged.slice(0, 5);

    if (raw.kRSUnicode) {
      const m = raw.kRSUnicode.match(/(\d+)'?\.(\d+)/);
      if (m) x.radical = radicalAt(Number(m[1]));
    }
    if (raw.kTotalStrokes) {
      const n = Number(String(raw.kTotalStrokes).split(/\s+/)[0]);
      if (n > 0) x.strokes = n;
    }
    if (raw.kDefinition) x.en = capFloat(raw.kDefinition, MAX_EN_CHARS);

    const vars = [];
    for (const src of [raw.kSimplifiedVariant, raw.kTraditionalVariant, raw.kCompatibilityVariant, raw.kZVariant, raw.kSpoofingVariant]) {
      if (!src) continue;
      for (const token of String(src).split(/[\s,;]+/)) {
        const c = unihanCode(token);
        if (c && c !== ch && isHan(c) && !vars.includes(c)) vars.push(c);
      }
    }
    x.variants = vars.slice(0, 6);

    const misc = [];
    const add = (label, value) => {
      const v = capFloat(value, 80);
      if (v) misc.push([label, v]);
    };
    add('粤', raw.kCantonese);
    add('日', [raw.kJapaneseOn, raw.kJapaneseKun].filter(Boolean).join(' / ') || raw.kJapanese);
    add('韩', raw.kKorean);
    add('越', raw.kVietnamese);
    add('反切', raw.kFanqie);
    x.misc = misc;
  }
  console.log(`[build-dict] Unihan ${uni.size} 个汉字`);
}

// ══════════════════════════ 3. 康熙字典（MIT 数据） ══════════════════════════

function decodeXml(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function cleanKangxi(text) {
  let s = decodeXml(String(text || ''))
    .replace(/[\u3000\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  // 去掉「【唐韻】…切」这类纯音韵引文的开头，优先保留带「又 / 義 / 謂 / 曰 / 从 / 象形」的正文
  const first = s;
  if (s.length > MAX_KANGXI_CHARS) {
    let cut = s.slice(0, MAX_KANGXI_CHARS);
    const stop = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf(' '));
    if (stop > Math.floor(MAX_KANGXI_CHARS * 0.55)) cut = cut.slice(0, stop + 1);
    s = cut.trim() + '…';
  }
  return s || first.slice(0, 80);
}

console.log('[build-dict] 解析《康熙字典》xlsx…');
const kangxi = new Map(); // char -> { radical, strokes, text }
{
  const zip = await JSZip.loadAsync(fs.readFileSync(KANGXI_SRC));
  const ssXml = await zip.file('xl/sharedStrings.xml').async('string');
  const ss = [];
  for (const m of ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    let t = '';
    for (const tm of m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) t += tm[1];
    ss.push(decodeXml(t));
  }
  const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string');
  const rows = [];
  for (const rm of sheet.matchAll(/<row[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = {};
    for (const cm of rm[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*)>([\s\S]*?)<\/c>/g)) {
      const v = (cm[3].match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      const isStr = /t="s"/.test(cm[2]);
      cells[cm[1]] = isStr ? ss[Number(v)] || '' : decodeXml(v || '');
    }
    rows.push(cells);
  }
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const trad = String(r.A || '').trim();
    const simp = String(r.B || trad).trim();
    const radical = String(r.F || '').trim();
    const strokes = Number(r.G) || 0;
    const text = cleanKangxi(r.H || '');
    if (!text) continue;
    for (const ch of new Set([trad, simp])) {
      if (!ch || !isHan(ch)) continue;
      if (kangxi.has(ch)) continue;
      kangxi.set(ch, { radical, strokes, text });
    }
  }
  console.log(`[build-dict] 《康熙字典》${kangxi.size} 个字形有释义`);
}

// ══════════════════════════ 4. 合并单字 ══════════════════════════

/** 中间结构（输出时压成紧凑数组） */
const chars = new Map();

function ensureChar(ch) {
  let c = chars.get(ch);
  if (!c) {
    c = {
      char: ch,
      readings: [],
      radical: '',
      strokes: 0,
      structure: '',
      senses: [],
      en: '',
      variants: [],
      misc: [],
      kangxi: '',
    };
    chars.set(ch, c);
  }
  return c;
}

// 4.1 新华字典 + 现代汉语词典单字（保留原有现代释义质量）
for (const item of wordData) {
  const ch = item.word;
  if (!isHan(ch)) continue;
  const text = String(item.explanation || '');
  if (!text.trim()) continue;
  const modern = modernChars.get(ch);
  let readings = [];
  let senses = [];
  if (modern && modern.senses.length) {
    readings = modern.pinyin
      .split(' / ')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    senses = modern.senses
      .map(cleanLine)
      .filter(Boolean)
      .slice(0, MAX_SENSES)
      .map((s) => (s.length > 180 ? `${s.slice(0, 180)}…` : s));
  }
  if (readings.length === 0) {
    readings = extractReadings(text, ch, item.pinyin);
    const primary = String(item.pinyin || '')
      .toLowerCase()
      .replace(/ɡ/g, 'g')
      .trim();
    if (primary) {
      const i = readings.indexOf(primary);
      if (i > 0) {
        readings.splice(i, 1);
        readings.unshift(primary);
      } else if (i < 0) readings.unshift(primary);
    }
  }
  if (senses.length === 0) senses = extractSenses(text, ch);
  if (senses.length === 0) continue;
  const c = ensureChar(ch);
  c.readings = [...new Set(readings)].slice(0, 5);
  c.radical = String(item.radicals || '');
  c.strokes = Number(item.strokes) || 0;
  c.senses = senses.slice(0, MAX_SENSES);
}

// 4.2 合并 Unihan（所有 10 万+ 汉字：补读音/部首/笔画/英文释义/关联字形/多语言读音）
for (const [ch, u] of uni) {
  if (!isHan(ch)) continue;
  const c = ensureChar(ch);
  if (!c.readings.length && u.readings.length) c.readings = u.readings;
  if (!c.radical && u.radical) c.radical = u.radical;
  // 笔画以 Unihan 为准（新华字条偶有错笔，如「龘」标成 6 画）
  if (u.strokes) c.strokes = u.strokes;
  if (!c.en && u.en) c.en = u.en;
  if (u.variants.length) c.variants = [...new Set([...c.variants, ...u.variants])].slice(0, 6);
  if (u.misc.length) c.misc = u.misc;
}

// 4.3 合并《康熙字典》：现代释义缺失时补古典释义 + 部首/笔画
for (const [ch, k] of kangxi) {
  if (!isHan(ch)) continue;
  const c = ensureChar(ch);
  if (!c.radical && k.radical) c.radical = k.radical;
  if (!c.strokes && k.strokes) c.strokes = k.strokes;
  if (!c.senses.length && k.text && !c.kangxi) c.kangxi = k.text;
  // 康煕里有但 Unihan 未注音的极小可能：读音留空，前端用反切/提示兜底
}

// 4.3b 继承异体字的读音：没有通行读音、但关联字形有读音时直接沿用（如兼容区 / 异体字）
for (let pass = 0; pass < 2; pass++) {
  let changed = 0;
  for (const c of chars.values()) {
    if (c.readings.length) continue;
    for (const v of c.variants) {
      const vc = chars.get(v);
      if (vc && vc.readings.length) {
        c.readings = vc.readings.slice(0, 3);
        changed++;
        break;
      }
    }
  }
  if (!changed) break;
}

// 4.3c 字形拆解（cjkvi-ids，IDS 序列）：存入 structure 字段，字词卡可读成「⿰ 亻 木」
if (fs.existsSync(IDS_SRC)) {
  let withIds = 0;
  const OPERATORS = new Set([...'⿰⿱⿲⿳⿴⿵⿶⿷⿸⿹⿺⿻']);
  for (const line of fs.readFileSync(IDS_SRC, 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const parts = line.split('\t');
    const m = /^U\+([0-9A-Fa-f]+)/.exec(parts[0]);
    if (!m) continue;
    const ch = String.fromCodePoint(parseInt(m[1], 16));
    const c = chars.get(ch);
    if (!c || c.structure) continue;
    // 同一字可能有多种拆法：取第一个干净的（无 [GJT] 注记、无 ② 等占位符、长度合理）
    let ids = '';
    for (let i = 2; i < parts.length; i++) {
      const raw = String(parts[i] || '').trim();
      const clean = raw.replace(/\[[^\]]*\]/g, '').trim();
      if (!clean || clean.length < 2 || clean.length > 12) continue;
      if (/[\s\u2460-\u24ff?？]/.test(clean)) continue;
      // 必须由 IDS 运算符开头，或至少包含一个运算符
      if (!OPERATORS.has(clean[0])) continue;
      ids = clean;
      break;
    }
    if (!ids) continue;
    c.structure = ids;
    withIds++;
  }
  console.log(`[build-dict] 字形拆解 IDS ${withIds} 个字`);
} else {
  console.warn(`[build-dict] 未找到 ${IDS_SRC}，跳过字形拆解（可用 node scripts/fetch-dict-sources.js 下载）`);
}

// 4.4 常见但不在以上数据里的 〇
if (!chars.has('〇')) {
  const c = ensureChar('〇');
  c.readings = ['líng'];
  c.radical = '一';
  c.strokes = 1;
  c.senses = ['同「零」，数目的空位；也表示没有。'];
}

// 4.5 组装紧凑 JSON
function charTuple(c) {
  const arr = [
    c.readings.join('|'),
    c.radical || '',
    c.strokes || 0,
    c.structure || '',
    c.senses.join('\n'),
  ];
  while (arr.length < 9) arr.push('');
  arr[5] = c.en || '';
  arr[6] = c.variants.join('|');
  arr[7] = c.misc.map(([k, v]) => `${k}:${v}`).join('|');
  arr[8] = c.kangxi || '';
  while (arr.length > 5 && !arr[arr.length - 1]) arr.pop();
  return arr;
}

// ══════════════════════════ 5. 词语 ══════════════════════════

console.log('[build-dict] 生成词语表…');
const candidates = [];
for (const item of modernData) {
  const w = item.word;
  if (!w || w.length < 2 || w.length > 8) continue;
  if (![...w].every((c) => isHan(c))) continue;
  const def = String(item.explanation || '').trim();
  if (!def) continue;
  candidates.push({
    w,
    def,
    pinyin: String(item.pinyin || ''),
    f: freq.get(w) ?? 0,
  });
}
candidates.sort((a, b) => {
  if (b.f - a.f) return b.f - a.f;
  if (a.w.length - b.w.length) return a.w.length - b.w.length;
  return a.def.length - b.def.length;
});

const words = {};
let wordCount = 0;
for (const item of candidates) {
  if (wordCount >= MAX_WORDS) break;
  const lines = normalizeMarks(item.def)
    .split('\n')
    .map(cleanLine)
    .filter((l) => l && !isNoise(l))
    .slice(0, 3);
  if (!lines.length) continue;
  let text = lines.join('\n');
  if (text.length > MAX_WORD_CHARS) text = `${text.slice(0, MAX_WORD_CHARS)}…`;
  words[item.w] = [item.pinyin, text];
  wordCount += 1;
}

// 5.1b 兜底：词典没标读音的常用词（多来自词频表补录），用逐字最常用读音拼出整词拼音
let composedPinyin = 0;
for (const [w, t] of Object.entries(words)) {
  if (t[0]) continue;
  const cs = [...w].map((ch) => chars.get(ch)?.readings?.[0] || '');
  if (cs.every(Boolean)) {
    t[0] = cs.join('');
    composedPinyin += 1;
  }
}
if (composedPinyin) console.log(`[build-dict] 逐字拼出词语读音 ${composedPinyin} 条`);

// 5.2 成语词典（chinese-xinhua idiom.json）：补进词语表，带拼音、释义、出处
let idiomCount = 0;
if (fs.existsSync(IDIOM_SRC)) {
  try {
    const idioms = JSON.parse(fs.readFileSync(IDIOM_SRC, 'utf8'));
    for (const it of idioms) {
      const w = String(it.word || '').trim();
      if (!w || w.length < 2 || w.length > 8) continue;
      if (![...w].every((c) => isHan(c))) continue;
      if (words[w]) continue;
      const py = String(it.pinyin || '').trim();
      const lines = [];
      const ex = String(it.explanation || '').replace(/\s+/g, ' ').trim();
      if (ex) lines.push(ex);
      const from = String(it.derivation || '').replace(/\s+/g, ' ').trim();
      if (from) lines.push(`出处：${from.replace(/^[“"「『]+|[”"」』]+$/g, '').slice(0, 80)}`);
      if (!lines.length) continue;
      let text = lines.join('\n');
      if (text.length > MAX_WORD_CHARS + 30) text = `${text.slice(0, MAX_WORD_CHARS + 30)}…`;
      words[w] = [py, text];
      idiomCount += 1;
    }
  } catch (err) {
    console.warn('[build-dict] 解析 idiom.json 失败：', err.message);
  }
  console.log(`[build-dict] 成语 ${idiomCount} 条`);
} else {
  console.warn(`[build-dict] 未找到 ${IDIOM_SRC}，跳过成语表`);
}

// ══════════════════════════ 6. 输出 ══════════════════════════

fs.mkdirSync(OUT_DIR, { recursive: true });
const charsOut = {};
for (const [ch, c] of chars) charsOut[ch] = charTuple(c);
const payload = { v: 3, chars: charsOut, words };
const json = JSON.stringify(payload);
fs.writeFileSync(OUT, json, 'utf8');
const gz = zlib.gzipSync(Buffer.from(json)).length;
const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;

let withModern = 0;
let withKangxi = 0;
let withEn = 0;
let withReading = 0;
let withRadical = 0;
let withStrokes = 0;
let withIds = 0;
let totalReadings = 0;
for (const c of chars.values()) {
  if (c.senses.length) withModern++;
  if (c.kangxi) withKangxi++;
  if (c.en) withEn++;
  if (c.readings.length) withReading++;
  if (c.radical) withRadical++;
  if (c.strokes) withStrokes++;
  if (c.structure) withIds++;
  totalReadings += c.readings.length;
}

console.log(`[build-dict] 汉字 ${chars.size} 个（现代释义 ${withModern} / 康熙释义 ${withKangxi} / 英文释义 ${withEn}）`);
console.log(`[build-dict] 覆盖：有读音 ${withReading} · 有部首 ${withRadical} · 有笔画 ${withStrokes} · 有拆字 ${withIds}`);
console.log(`[build-dict] 词语 ${Object.keys(words).length} 条（现代 ${wordCount} + 成语 ${idiomCount}）`);
console.log(`[build-dict] 输出 ${path.relative(ROOT, OUT)} · ${mb(Buffer.byteLength(json))}（gzip ${mb(gz)}）`);
console.log(`[build-dict] 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);

for (const sample of ['和', '的', '爨', '龟', '行', '魑', '龘', '㐀', '𠮷', '𪚥']) {
  const c = chars.get(sample);
  if (!c) continue;
  console.log(
    `  ${sample} [${c.readings.join(' / ') || '—'}] 部首 ${c.radical || '—'} ${c.strokes || '—'}画 拆字 ${c.structure || '—'} · ` +
      `${(c.senses[0] || c.kangxi || c.en || '无释义').slice(0, 64)}`
  );
}
if (words['认真']) console.log(`  认真 [${words['认真'][0]}] ${words['认真'][1].slice(0, 50)}`);

}
main().catch((err) => {
  console.error('[build-dict] 失败：', err && err.stack ? err.stack : err);
  process.exit(1);
});
