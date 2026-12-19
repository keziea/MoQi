/**
 * 由翻译模型分词器里的语言标记生成共享语言目录（shared/translateLangs.ts）。
 * 运行：node scripts/gen-translate-langs.js
 * 前置：translate-model/tokenizer.json 已由 scripts/fetch-translate-model.js 下载。
 * 生成物入库（纯文本、体积小）；改名/补名只需改本脚本里的 OVERRIDES 再重跑。
 */
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');

const SCRIPT_ZH = {
  Hans: '简体',
  Hant: '繁體',
  Latn: '拉丁字母',
  Cyrl: '西里尔字母',
  Arab: '阿拉伯字母',
  Deva: '天城文',
  Beng: '孟加拉文',
  Grek: '希腊字母',
  Hebr: '希伯来字母',
  Jpan: '日文',
  Hang: '谚文',
  Thai: '泰文',
  Taml: '泰米尔文',
  Telu: '泰卢固文',
  Mymr: '缅甸文',
  Khmr: '高棉文',
  Laoo: '老挝文',
  Geor: '格鲁吉亚文',
  Armn: '亚美尼亚文',
  Ethi: '埃塞俄比亚文',
  Tibt: '藏文',
  Guru: '古木基文',
  Gujr: '古吉拉特文',
  Knda: '卡纳达文',
  Mlym: '马拉雅拉姆文',
  Orya: '奥里亚文',
  Sinh: '僧伽罗文',
  Tfng: '提非纳文',
};

const OVERRIDES = {
  acm_Arab: '伊拉克阿拉伯语',
  acq_Arab: '亚丁阿拉伯语',
  aeb_Arab: '突尼斯阿拉伯语',
  ajp_Arab: '南黎凡特阿拉伯语',
  apc_Arab: '北黎凡特阿拉伯语',
  ary_Arab: '摩洛哥阿拉伯语',
  arz_Arab: '埃及阿拉伯语',
  azb_Arab: '南阿塞拜疆语',
  bjn_Arab: '班查尔语（阿拉伯字母）',
  bjn_Latn: '班查尔语',
  cjk_Latn: '乔奎语',
  fuv_Latn: '尼日利亚富拉语',
  hne_Deva: '恰蒂斯加尔印地语',
  kbp_Latn: '卡比耶语',
  ltg_Latn: '拉特加莱语',
  pbt_Arab: '南普什图语',
  quy_Latn: '阿亚库乔克丘亚语',
  taq_Latn: '塔马舍克语',
  taq_Tfng: '塔马舍克语（提非纳文）',
  zho_Hans: '中文（简体）',
  zho_Hant: '中文（繁體）',
  yue_Hant: '粤语',
  arb_Arab: '阿拉伯语',
  pes_Arab: '波斯语',
  prs_Arab: '达里语',
  ckb_Arab: '中库尔德语',
  kmr_Latn: '北库尔德语',
  uig_Arab: '维吾尔语',
  snd_Arab: '信德语',
  urd_Arab: '乌尔都语',
  kas_Arab: '克什米尔语（阿拉伯字母）',
  kas_Deva: '克什米尔语（天城文）',
  knc_Arab: '中卡努里语（阿拉伯字母）',
  knc_Latn: '中卡努里语',
  taq_Latn: '塔马舍克语',
  taq_Tfng: '塔马舍克语（提非纳文）',
  srp_Cyrl: '塞尔维亚语（西里尔字母）',
  nob_Latn: '挪威语（书面）',
  nno_Latn: '挪威语（新挪威语）',
  zsm_Latn: '马来语',
  ind_Latn: '印度尼西亚语',
  swh_Latn: '斯瓦希里语',
  als_Latn: '阿尔巴尼亚语（托斯克）',
  lim_Latn: '林堡语',
  lus_Latn: '米佐语',
  plt_Latn: '马达加斯加语',
  npi_Deva: '尼泊尔语',
  mai_Deva: '迈蒂利语',
  mag_Deva: '摩揭陀语',
  awa_Deva: '阿瓦德语',
  bho_Deva: '博杰普尔语',
  hne_Deva: '恰蒂斯加尔印地语',
  san_Deva: '梵语',
  ayr_Latn: '艾马拉语',
  quy_Latn: '阿亚库乔克丘亚语',
  grn_Latn: '瓜拉尼语',
  ydd_Hebr: '意第绪语',
  kab_Latn: '卡拜尔语',
  tzm_Tfng: '塔马齐格特语',
  shn_Mymr: '掸语',
  sat_Beng: '桑塔利语',
  mni_Beng: '曼尼普尔语',
  tgl_Latn: '他加禄语',
  ceb_Latn: '宿务语',
  ilo_Latn: '伊洛卡诺语',
  war_Latn: '瓦瑞语',
  pap_Latn: '帕皮阿门托语',
  kea_Latn: '佛得角克里奥尔语',
  tpi_Latn: '托克皮辛语',
  srd_Latn: '撒丁语',
  scn_Latn: '西西里语',
  lmo_Latn: '伦巴第语',
  lij_Latn: '利古里亚语',
  vec_Latn: '威尼斯语',
  fur_Latn: '弗留利语',
  ltg_Latn: '拉特加莱语',
  szl_Latn: '西里西亚语',
  crh_Latn: '克里米亚鞑靼语',
  oci_Latn: '奥克语',
  epo_Latn: '世界语',
};

// 「常用」排前面（按用户查找频率）；其余按中文名排序
const COMMON = [
  'eng_Latn', 'jpn_Jpan', 'kor_Hang', 'fra_Latn', 'deu_Latn', 'spa_Latn', 'rus_Cyrl',
  'arb_Arab', 'por_Latn', 'ita_Latn', 'nld_Latn', 'tha_Thai', 'vie_Latn', 'ind_Latn',
  'zsm_Latn', 'tur_Latn', 'pol_Latn', 'ukr_Cyrl', 'hin_Deva', 'pes_Arab', 'heb_Hebr',
  'swe_Latn', 'fin_Latn', 'dan_Latn', 'nob_Latn', 'ces_Latn', 'ell_Grek', 'hun_Latn',
  'ron_Latn', 'bul_Cyrl', 'slk_Latn', 'hrv_Latn', 'srp_Cyrl', 'khm_Khmr', 'lao_Laoo',
  'mya_Mymr', 'ben_Beng', 'tam_Taml', 'urd_Arab', 'kaz_Cyrl', 'uzn_Latn', 'zho_Hant', 'yue_Hant',
];

const tok = JSON.parse(fs.readFileSync(path.join(ROOT, 'translate-model', 'tokenizer.json'), 'utf8'));
const codes = (tok.added_tokens || [])
  .map((t) => t.content)
  .filter((t) => /^[a-z]{3}_[A-Z][a-z]{2,3}$/.test(t));
const zhNames = new Intl.DisplayNames(['zh-CN'], { type: 'language', fallback: 'none' });
const enNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

const baseCounts = new Map();
for (const c of codes) {
  const b = c.split('_')[0];
  baseCounts.set(b, (baseCounts.get(b) || 0) + 1);
}
const entries = codes.map((code) => {
  const [base, script] = code.split('_');
  let zh = OVERRIDES[code];
  if (!zh) {
    let name = '';
    try {
      name = zhNames.of(base) || '';
    } catch {
      /* ignore */
    }
    if (!name) name = code;
    zh = name;
  }
  let en = '';
  try {
    en = enNames.of(base) || '';
  } catch {
    /* ignore */
  }
  return { code, zh, en: en || code };
});
const byCode = new Map(entries.map((e) => [e.code, e]));
const ordered = [];
for (const c of COMMON) if (byCode.has(c)) { ordered.push(byCode.get(c)); byCode.delete(c); }
const rest = [...byCode.values()].sort((a, b) => a.zh.localeCompare(b.zh, 'zh-CN'));
const all = [...ordered, ...rest];

const out = `/**
 * 离线翻译（NLLB-200）语言目录 —— 由 scripts/gen-translate-langs.js 生成，请勿手改。
 * 共 ${all.length} 个语言代码；前 ${COMMON.length} 个是「常用」，其余按中文名排序。
 * 名称来自 Intl.DisplayNames + 少量人工补名（古/小语种）。
 */
export interface TranslateLang {
  /** FLORES-200 / NLLB 语言代码，例如 eng_Latn */
  code: string;
  /** 中文名，例如 英语 */
  zh: string;
  /** 英文名（未收录时与 code 相同） */
  en: string;
}

export const TRANSLATE_LANGS: TranslateLang[] = ${JSON.stringify(all, null, 0)
  .replace(/\},\{/g, '},\n  {')
  .replace('[{', '[\n  {')
  .replace('}]', '},\n]')};

export const COMMON_LANG_COUNT = ${COMMON.length};

const BY_CODE = new Map(TRANSLATE_LANGS.map((l) => [l.code, l]));

export function langName(code: string): string {
  return BY_CODE.get(code)?.zh || code;
}

export function isKnownLang(code: string): boolean {
  return BY_CODE.has(code);
}

/** 目标语言：简体中文 */
export const TARGET_LANG = 'zho_Hans';
`;
fs.mkdirSync(path.join(ROOT, 'shared'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'shared', 'translateLangs.ts'), out, 'utf8');
console.log(`wrote shared/translateLangs.ts: ${all.length} languages (${COMMON.length} common)`);
console.log(all.slice(0, 12).map((l) => `${l.code}=${l.zh}`).join(' | '));
