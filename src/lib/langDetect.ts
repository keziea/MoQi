/**
 * 离线语种识别（渲染层）。
 *
 * 策略：先看文字系统（汉字 / 假名 / 谚文 / 阿拉伯字母 / 西里尔字母 / 天城文 …），
 * 命中即给出最可能的 NLLB 语言代码；拉丁字母、西里尔字母等再用 franc（字符三元组）
 * 细分英语 / 法语 / 德语 / 西班牙语 / 葡萄牙语 / 意大利语 / 荷兰语等。
 * 短句或辨认把握不足时返回一个合理默认值并标 `confident: false`，界面会提示可手动改源语言。
 */
import { francAll } from 'franc';

const ISO_TO_NLLB: Record<string, string> = {
  eng: 'eng_Latn',
  fra: 'fra_Latn',
  deu: 'deu_Latn',
  spa: 'spa_Latn',
  por: 'por_Latn',
  ita: 'ita_Latn',
  nld: 'nld_Latn',
  swe: 'swe_Latn',
  dan: 'dan_Latn',
  nob: 'nob_Latn',
  nno: 'nno_Latn',
  fin: 'fin_Latn',
  isl: 'isl_Latn',
  est: 'est_Latn',
  lav: 'lvs_Latn',
  lit: 'lit_Latn',
  pol: 'pol_Latn',
  ces: 'ces_Latn',
  slk: 'slk_Latn',
  hun: 'hun_Latn',
  ron: 'ron_Latn',
  hrv: 'hrv_Latn',
  slv: 'slv_Latn',
  bos: 'bos_Latn',
  sqi: 'als_Latn',
  tur: 'tur_Latn',
  cat: 'cat_Latn',
  glg: 'glg_Latn',
  eus: 'eus_Latn',
  cym: 'cym_Latn',
  gle: 'gle_Latn',
  gla: 'gla_Latn',
  mlt: 'mlt_Latn',
  hat: 'hat_Latn',
  afr: 'afr_Latn',
  epo: 'epo_Latn',
  ltz: 'ltz_Latn',
  fry: 'fry_Latn',
  roh: 'roh_Latn',
  cor: 'cor_Latn',
  bre: 'bre_Latn',
  oci: 'oci_Latn',
  scn: 'scn_Latn',
  lmo: 'lmo_Latn',
  lij: 'lij_Latn',
  vec: 'vec_Latn',
  fur: 'fur_Latn',
  srd: 'srd_Latn',
  ast: 'ast_Latn',
  mri: 'mri_Latn',
  smo: 'smo_Latn',
  ton: 'ton_Latn',
  fij: 'fij_Latn',
  haw: 'haw_Latn',
  ind: 'ind_Latn',
  zsm: 'zsm_Latn',
  msa: 'zsm_Latn',
  jav: 'jav_Latn',
  sun: 'sun_Latn',
  tgl: 'tgl_Latn',
  ceb: 'ceb_Latn',
  ilo: 'ilo_Latn',
  war: 'war_Latn',
  pam: 'pam_Latn',
  min: 'min_Latn',
  bug: 'bug_Latn',
  ban: 'ban_Latn',
  ace: 'ace_Latn',
  bjn: 'bjn_Latn',
  mad: 'mad_Latn',
  vie: 'vie_Latn',
  swh: 'swh_Latn',
  som: 'som_Latn',
  hau: 'hau_Latn',
  yor: 'yor_Latn',
  ibo: 'ibo_Latn',
  zul: 'zul_Latn',
  xho: 'xho_Latn',
  sna: 'sna_Latn',
  sot: 'sot_Latn',
  tsn: 'tsn_Latn',
  tso: 'tso_Latn',
  ven: 'ven_Latn',
  nso: 'nso_Latn',
  ssw: 'ssw_Latn',
  nya: 'nya_Latn',
  tum: 'tum_Latn',
  umb: 'umb_Latn',
  kin: 'kin_Latn',
  lug: 'lug_Latn',
  kik: 'kik_Latn',
  luo: 'luo_Latn',
  lin: 'lin_Latn',
  kon: 'kon_Latn',
  wol: 'wol_Latn',
  fuv: 'fuv_Latn',
  sag: 'sag_Latn',
  ewe: 'ewe_Latn',
  twi: 'twi_Latn',
  aka: 'aka_Latn',
  bam: 'bam_Latn',
  fon: 'fon_Latn',
  tpi: 'tpi_Latn',
  plt: 'plt_Latn',
  quy: 'quy_Latn',
  grn: 'grn_Latn',
  ayr: 'ayr_Latn',
  quz: 'quz_Latn',
  rus: 'rus_Cyrl',
  ukr: 'ukr_Cyrl',
  bel: 'bel_Cyrl',
  bul: 'bul_Cyrl',
  srp: 'srp_Cyrl',
  mkd: 'mkd_Cyrl',
  kaz: 'kaz_Cyrl',
  kir: 'kir_Cyrl',
  tgk: 'tgk_Cyrl',
  tuk: 'tuk_Latn',
  uzb: 'uzn_Latn',
  azj: 'azj_Latn',
  azb: 'azb_Arab',
  bak: 'bak_Cyrl',
  tat: 'tat_Cyrl',
  crh: 'crh_Latn',
  kaa: 'kaa_Latn',
  arb: 'arb_Arab',
  arz: 'arz_Arab',
  ary: 'ary_Arab',
  apc: 'apc_Arab',
  ajp: 'ajp_Arab',
  acm: 'acm_Arab',
  aeb: 'aeb_Arab',
  acq: 'acq_Arab',
  ars: 'ars_Arab',
  pes: 'pes_Arab',
  prs: 'prs_Arab',
  urd: 'urd_Arab',
  pnb: 'pnb_Arab',
  pbt: 'pbt_Arab',
  ckb: 'ckb_Arab',
  kmr: 'kmr_Latn',
  uig: 'uig_Arab',
  snd: 'snd_Arab',
  kas: 'kas_Arab',
  hin: 'hin_Deva',
  mar: 'mar_Deva',
  npi: 'npi_Deva',
  san: 'san_Deva',
  mai: 'mai_Deva',
  bho: 'bho_Deva',
  awa: 'awa_Deva',
  mag: 'mag_Deva',
  hne: 'hne_Deva',
  ben: 'ben_Beng',
  asm: 'asm_Beng',
  sat: 'sat_Beng',
  mni: 'mni_Beng',
  tam: 'tam_Taml',
  tel: 'tel_Telu',
  guj: 'guj_Gujr',
  kan: 'kan_Knda',
  mal: 'mal_Mlym',
  pan: 'pan_Guru',
  sin: 'sin_Sinh',
  ori: 'ory_Orya',
  mya: 'mya_Mymr',
  shn: 'shn_Mymr',
  khm: 'khm_Khmr',
  lao: 'lao_Laoo',
  tha: 'tha_Thai',
  dzo: 'dzo_Tibt',
  bod: 'bod_Tibt',
  ell: 'ell_Grek',
  heb: 'heb_Hebr',
  yid: 'ydd_Hebr',
  hye: 'hye_Armn',
  kat: 'kat_Geor',
  amh: 'amh_Ethi',
  tir: 'tir_Ethi',
  gaz: 'gaz_Ethi',
  jpn: 'jpn_Jpan',
  kor: 'kor_Hang',
  cmn: 'zho_Hans',
  zho: 'zho_Hans',
  yue: 'yue_Hant',
};

const SCRIPT_FALLBACK: { test: RegExp; code: string }[] = [
  { test: /[\u3040-\u30ff\u31f0-\u31ff]/, code: 'jpn_Jpan' }, // 假名
  { test: /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/, code: 'kor_Hang' }, // 谚文
  { test: /[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/, code: 'arb_Arab' },
  { test: /[\u0400-\u04ff\u0500-\u052f]/, code: 'rus_Cyrl' },
  { test: /[\u0590-\u05ff]/, code: 'heb_Hebr' },
  { test: /[\u0900-\u097f]/, code: 'hin_Deva' },
  { test: /[\u0980-\u09ff]/, code: 'ben_Beng' },
  { test: /[\u0b80-\u0bff]/, code: 'tam_Taml' },
  { test: /[\u0c00-\u0c7f]/, code: 'tel_Telu' },
  { test: /[\u0a80-\u0aff]/, code: 'guj_Gujr' },
  { test: /[\u0c80-\u0cff]/, code: 'kan_Knda' },
  { test: /[\u0d00-\u0d7f]/, code: 'mal_Mlym' },
  { test: /[\u0a00-\u0a7f]/, code: 'pan_Guru' },
  { test: /[\u0d80-\u0dff]/, code: 'sin_Sinh' },
  { test: /[\u0b00-\u0b7f]/, code: 'ory_Orya' },
  { test: /[\u1000-\u109f]/, code: 'mya_Mymr' },
  { test: /[\u1780-\u17ff]/, code: 'khm_Khmr' },
  { test: /[\u0e80-\u0eff]/, code: 'lao_Laoo' },
  { test: /[\u0e00-\u0e7f]/, code: 'tha_Thai' },
  { test: /[\u0f00-\u0fff]/, code: 'bod_Tibt' },
  { test: /[\u0370-\u03ff\u1f00-\u1fff]/, code: 'ell_Grek' },
  { test: /[\u0530-\u058f]/, code: 'hye_Armn' },
  { test: /[\u10a0-\u10ff\u1c90-\u1cbf]/, code: 'kat_Geor' },
  { test: /[\u1200-\u137f]/, code: 'amh_Ethi' },
];

/** 拉丁字母语种识别候选（franc 的 ISO 639-3 代码） */
const LATIN_ISO = [
  'eng', 'fra', 'deu', 'spa', 'por', 'ita', 'nld', 'swe', 'dan', 'nob', 'fin', 'isl', 'est',
  'lav', 'lit', 'pol', 'ces', 'slk', 'hun', 'ron', 'hrv', 'slv', 'bos', 'sqi', 'tur', 'cat',
  'glg', 'eus', 'cym', 'gle', 'gla', 'mlt', 'afr', 'epo', 'ltz', 'oci', 'scn', 'lmo', 'lij',
  'vec', 'srd', 'ind', 'zsm', 'jav', 'sun', 'tgl', 'ceb', 'ilo', 'war', 'vie', 'swh', 'som',
  'hau', 'yor', 'ibo', 'zul', 'xho', 'sna', 'sot', 'tsn', 'tso', 'nya', 'umb', 'kin', 'lug',
  'luo', 'lin', 'wol', 'ewe', 'twi', 'aka', 'bam', 'tpi', 'hat',
];

/** 西里尔字母语种识别候选 */
const CYRL_ISO = ['rus', 'ukr', 'bel', 'bul', 'srp', 'mkd', 'kaz', 'kir', 'tgk', 'bak', 'tat'];

/** 阿拉伯字母语种识别候选（franc 支持有限，主要靠特征字母） */
const ARAB_SCRIPT_SPECIAL: { test: RegExp; code: string }[] = [
  { test: /[ٹڈڑںےھ]/, code: 'urd_Arab' },
  { test: /[پچژگکی]/, code: 'pes_Arab' },
];

function countScript(text: string, re: RegExp): number {
  let n = 0;
  for (const ch of text) if (re.test(ch)) n++;
  return n;
}

function detectLatin(text: string): { code: string; confident: boolean } {
  if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(text)) {
    return { code: 'vie_Latn', confident: true };
  }
  try {
    const res = francAll(text, { only: LATIN_ISO, minLength: 4 }) as [string, number][];
    const top = res[0];
    if (top && ISO_TO_NLLB[top[0]]) {
      return { code: ISO_TO_NLLB[top[0]], confident: top[1] >= 0.45 };
    }
  } catch {
    /* ignore */
  }
  return { code: 'eng_Latn', confident: false };
}

function detectCyrl(text: string): { code: string; confident: boolean } {
  try {
    const res = francAll(text, { only: CYRL_ISO, minLength: 4 }) as [string, number][];
    const top = res[0];
    if (top && ISO_TO_NLLB[top[0]]) {
      return { code: ISO_TO_NLLB[top[0]], confident: top[1] >= 0.45 };
    }
  } catch {
    /* ignore */
  }
  return { code: 'rus_Cyrl', confident: false };
}

export interface DetectResult {
  code: string;
  confident: boolean;
}

/** 识别一段文本最可能使用的语言，返回 NLLB 代码 */
export function detectLanguage(text: string): DetectResult {
  const s = String(text || '').trim();
  if (!s) return { code: 'eng_Latn', confident: false };

  const han = countScript(s, /[\u3400-\u9fff\uf900-\ufaff]/);
  const kana = countScript(s, /[\u3040-\u30ff]/);
  const hangul = countScript(s, /[\uac00-\ud7af]/);
  const latin = countScript(s, /[A-Za-z\u00c0-\u024f\u1e00-\u1eff]/);
  const cyrl = countScript(s, /[\u0400-\u04ff\u0500-\u052f]/);
  const arab = countScript(s, /[\u0600-\u06ff\u0750-\u077f]/);

  // 日文一定夹着汉字；先看假名
  if (kana > 0) return { code: 'jpn_Jpan', confident: true };
  if (hangul > 0) return { code: 'kor_Hang', confident: true };

  // 中英混排（例如「【英语】The weather…」）按「哪种文字占多数」判断，
  // 不要因为夹了几个汉字就把整段当中文、直接原样返回。
  const dominant = [
    { name: 'han', n: han },
    { name: 'latin', n: latin },
    { name: 'cyrl', n: cyrl },
    { name: 'arab', n: arab },
  ].sort((a, b) => b.n - a.n)[0];
  if (dominant.n > 0) {
    if (dominant.name === 'han') {
      const traditional = /[們這個說為國學書與發會過來時實點體現門問間無]/.test(s);
      return { code: traditional ? 'zho_Hant' : 'zho_Hans', confident: false };
    }
    if (dominant.name === 'arab') {
      for (const rule of ARAB_SCRIPT_SPECIAL) {
        if (rule.test.test(s)) return { code: rule.code, confident: true };
      }
      return { code: 'arb_Arab', confident: true };
    }
    if (dominant.name === 'cyrl') return detectCyrl(s);
    if (dominant.name === 'latin') return detectLatin(s);
  }
  for (const rule of SCRIPT_FALLBACK) {
    if (rule.test.test(s)) return { code: rule.code, confident: true };
  }
  return { code: 'eng_Latn', confident: false };
}
