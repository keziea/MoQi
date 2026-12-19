/**
 * 离线全字库词典。
 *
 * 数据来自 scripts/build-dict.js 生成的内置词库（v3）：
 *   · 13,000+ 现代汉语词典字词 + 新华字典字条；
 *   · Unicode Unihan：覆盖 10 万+ 汉字（含扩展 A–J）的读音、部首、笔画、英文释义、异体与多语言读音；
 *   · 《康熙字典》原文摘要：补足现代词典没有的 3.5 万+ 生僻字/异体字中文释义；
 *   · cjkvi-ids 字形拆解：8.7 万字的 IDS 部件结构（字词卡展示「拆字」与可点部件）；
 *   · 5.4 万条现代汉语词语 + 2.6 万条成语。
 * 体积较大，所以用动态 import：只有第一次查字时才加载这一块。不联网、不上传任何查询。
 */

export interface DictMisc {
  label: string;
  value: string;
}

export interface DictChar {
  char: string;
  /** 全部普通话读音；第一个是最常用读音（可能为空：极少数扩展区字暂无通行读音） */
  readings: string[];
  radical: string;
  strokes: number;
  /** 字形拆解 IDS（cjkvi-ids，如 `⿰亻木`）；没有拆字数据时为空 */
  structure: string;
  /** 分条现代释义 */
  senses: string[];
  /** 组词（最多 8 个） */
  words: string[];
  /** Unihan 英文释义 */
  en: string;
  /** 关联字形：繁体 / 简体 / 异体 / 形近 */
  variants: string[];
  /** 其他语言读音与反切（粤语 / 日语 / 韩语 / 越南语 / 反切） */
  misc: DictMisc[];
  /** 《康熙字典》摘要（仅当现代释义缺失时提供） */
  kangxi: string;
  /** Unicode 码位，例如 U+20BB7 */
  codepoint: string;
  /** 数据源里只有 Unicode 基础字形资料（理论兜底，正常不会出现） */
  skeleton: boolean;
}

export interface DictWord {
  word: string;
  /** 词典标注的整词读音；没收录时为空 */
  pinyin: string;
  senses: string[];
  chars: DictChar[];
  /** 词典是否收录 */
  found: boolean;
}

export type LookupResult =
  | { kind: 'char'; char: DictChar }
  | { kind: 'word'; word: DictWord };

/** 紧凑存储：减少 JSON 体积，加载后在内存里展开 */
type RawChar = [
  string, // readings: 读音用 | 分隔
  string, // radical
  number, // strokes
  string, // structure: 字形拆解 IDS（cjkvi-ids）
  string, // senses: 用 \n 分隔
  string?, // en: Unihan 英文释义
  string?, // variants: 用 | 分隔
  string?, // misc: 粤:..|日:..|韩:..|越:..|反切:..
  string?, // kangxi: 《康熙字典》摘要
];

interface RawDict {
  v: number;
  chars: Record<string, RawChar>;
  words: Record<string, [string, string]>;
}

let cache: RawDict | null = null;
let pending: Promise<RawDict> | null = null;
let wordIndex: Map<string, string[]> | null = null;

const HAN_CHAR = /^\p{Script=Han}$/u;

export function isHanChar(ch: string): boolean {
  return ch === '〇' || HAN_CHAR.test(ch);
}

export function codepointOf(ch: string): string {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return '';
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function preloadDict(): void {
  void getDict().catch(() => {});
}

/** 同步取某字第一个读音（词典已加载后可用；给拆字部件的小注音用） */
export function quickReadingOf(ch: string): string {
  const t = cache?.chars[ch];
  if (!t) return '';
  return String(t[0] ?? '').split('|')[0] || '';
}

/** 同步判断某字是否在词库中（不触发加载） */
export function hasCharSync(ch: string): boolean {
  return !!cache?.chars[ch];
}

export function getDict(): Promise<RawDict> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = import('@/assets/dict/dict.json')
      .then((mod) => {
        cache = (mod.default ?? mod) as unknown as RawDict;
        return cache;
      })
      .catch((err) => {
        pending = null;
        throw err;
      });
  }
  return pending;
}

function splitSenses(text: string): string[] {
  return text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/^\d+[.、．]\s*/, ''))
    .filter(Boolean);
}

function splitList(text: string | undefined): string[] {
  if (!text) return [];
  return String(text)
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseMisc(text: string | undefined): DictMisc[] {
  if (!text) return [];
  const out: DictMisc[] = [];
  for (const part of String(text).split('|')) {
    const i = part.indexOf(':');
    if (i <= 0) continue;
    const label = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (label && value) out.push({ label, value });
  }
  return out;
}

/** 数据里完全没有的汉字（理论上 10 万+ 已全覆盖）：仍返回可展示的字形骨架，绝不报错 */
function skeletonChar(ch: string): DictChar {
  return {
    char: ch,
    readings: [],
    radical: '',
    strokes: 0,
    structure: '',
    senses: [],
    words: [],
    en: '',
    variants: [],
    misc: [],
    kangxi: '',
    codepoint: codepointOf(ch),
    skeleton: true,
  };
}

function charOf(raw: RawDict, ch: string): DictChar {
  const t = raw.chars[ch];
  if (!t) return skeletonChar(ch);
  return {
    char: ch,
    readings: splitList(String(t[0] ?? '')),
    radical: String(t[1] ?? ''),
    strokes: Number(t[2]) || 0,
    structure: String(t[3] ?? ''),
    senses: splitSenses(String(t[4] ?? '')),
    words: [],
    en: String(t[5] ?? '').trim(),
    variants: splitList(t[6]),
    misc: parseMisc(t[7]),
    kangxi: String(t[8] ?? '').trim(),
    codepoint: codepointOf(ch),
    skeleton: false,
  };
}

function buildWordIndex(raw: RawDict): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const w of Object.keys(raw.words)) {
    const len = [...w].length;
    if (len < 2 || len > 5) continue;
    for (const ch of new Set([...w])) {
      if (!raw.chars[ch]) continue;
      const arr = index.get(ch);
      if (!arr) index.set(ch, [w]);
      else if (arr.length < 160) arr.push(w);
    }
  }
  return index;
}

/** 组词：优先以该字开头，其次短的、常用的（词表本身按词频排序） */
function wordsFor(raw: RawDict, ch: string): string[] {
  if (!wordIndex) wordIndex = buildWordIndex(raw);
  const list = wordIndex.get(ch) ?? [];
  const scored = list
    .map((w, order) => {
      let score = 0;
      if (w.startsWith(ch)) score -= 4;
      if ([...w].length === 2) score -= 2;
      else if ([...w].length === 3) score -= 1;
      return { w, score, order };
    })
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, 8)
    .map((x) => x.w);
  return scored;
}

function normalizeChar(input: string): string {
  const cleaned = String(input || '').replace(/[\uFE00-\uFE0F]/g, '');
  return [...cleaned][0] ?? '';
}

export async function lookupChar(ch: string): Promise<DictChar | null> {
  const raw = await getDict();
  const c = normalizeChar(ch);
  if (!c) return null;
  if (!isHanChar(c) && !raw.chars[c]) return null;
  const entry = charOf(raw, c);
  entry.words = wordsFor(raw, c);
  return entry;
}

export async function lookupWord(word: string): Promise<DictWord> {
  const raw = await getDict();
  const chars: DictChar[] = [];
  for (const ch of [...word]) {
    if (!isHanChar(ch) && !raw.chars[ch]) continue;
    const c = charOf(raw, ch);
    c.words = wordsFor(raw, ch);
    chars.push(c);
  }
  const def = raw.words[word];
  return {
    word,
    pinyin: def?.[0] ?? '',
    senses: def ? splitSenses(def[1]) : [],
    chars,
    found: !!def,
  };
}

/** 一行摘要，给生字本用 */
export function briefOf(result: LookupResult): string {
  if (result.kind === 'char') {
    const c = result.char;
    const first = c.senses[0] || c.kangxi || c.en || '';
    if (first) return first.length > 42 ? `${first.slice(0, 42)}…` : first;
    if (c.structure) return '生僻字 · 可看拆字与部件读音';
    return c.readings.length ? '扩展区汉字（暂无通行释义）' : '扩展区汉字（资料仅收字形）';
  }
  const first = result.word.senses[0] ?? '';
  if (first) return first.length > 42 ? `${first.slice(0, 42)}…` : first;
  return result.word.found ? '（释义整理中）' : '词典暂未收录';
}

export function readingOf(result: LookupResult): string {
  if (result.kind === 'char') {
    const c = result.char;
    if (c.readings.length) return c.readings.join(' / ');
    const alt = c.misc.find((m) => m.label !== '反切');
    return alt ? `${alt.label} ${alt.value}` : '—';
  }
  if (result.word.pinyin) return result.word.pinyin;
  if (result.word.chars.some((c) => c.readings.length > 1)) return '多音字';
  const joined = result.word.chars.map((c) => c.readings[0] ?? '').join(' ').trim();
  return joined;
}
