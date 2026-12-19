/**
 * 汉字 IDS（表意描述序列）拆字解析。
 *
 * 字词库 v3 把 cjkvi-ids 的拆字串（如 `⿰亻木`、`⿱龍龖`）存在 `structure` 字段。
 * 这里把前缀式 IDS 解析成小树，并生成：
 *   · layout   —— 顶层结构名（左右结构 / 上下结构 / 左中右结构 …）
 *   · expr     —— 人话表达式（`亻 + 木`、`(龍 + 龍) + 龍`）
 *   · parts    —— 去重后的部件字（用于可点击的字形芯片）
 */

export interface IdsOpInfo {
  name: string;
  arity: number;
}

export const IDS_OPS: Record<string, IdsOpInfo> = {
  '⿰': { name: '左右结构', arity: 2 },
  '⿱': { name: '上下结构', arity: 2 },
  '⿲': { name: '左中右结构', arity: 3 },
  '⿳': { name: '上中下结构', arity: 3 },
  '⿴': { name: '全包围结构', arity: 2 },
  '⿵': { name: '上三包围结构', arity: 2 },
  '⿶': { name: '下三包围结构', arity: 2 },
  '⿷': { name: '左三包围结构', arity: 2 },
  '⿸': { name: '左上包围结构', arity: 2 },
  '⿹': { name: '右上包围结构', arity: 2 },
  '⿺': { name: '左下包围结构', arity: 2 },
  '⿻': { name: '镶嵌结构', arity: 2 },
};

export type IdsNode =
  | { kind: 'char'; ch: string }
  | { kind: 'op'; op: string; name: string; parts: IdsNode[] };

export interface IdsSummary {
  /** 原始 IDS 串 */
  raw: string;
  /** 顶层结构名（如「上下结构」）；顶层不是运算符时为空 */
  layout: string;
  /** 人话表达式，如 `(龍 + 龍) + 龍` */
  expr: string;
  /** 顶层部件在表达式里的展示用文本（无效时为空） */
  parts: string[];
  /** 去重后的部件字符（按出现顺序；只保留单个汉字/字符，最多 8 个） */
  components: string[];
}

const HAN_RE = /^[\u3007\u3400-\u9fff\uf900-\ufaff]$|^[\u{20000}-\u{3ffff}]$/u;

/** 解析前缀式 IDS；非法/不认识时返回 null */
export function parseIds(ids: string): IdsNode | null {
  const s = String(ids || '').trim();
  if (!s) return null;
  let i = 0;
  const parse = (depth: number): IdsNode | null => {
    if (depth > 16 || i >= s.length) return null;
    const ch = s[i];
    const op = IDS_OPS[ch];
    if (!op) {
      // 普通部件：单个码点（可能是扩展区汉字，占 2 个 UTF-16 码元）
      const cp = s.codePointAt(i);
      if (cp === undefined) return null;
      const token = String.fromCodePoint(cp);
      i += token.length;
      return { kind: 'char', ch: token };
    }
    i += 1;
    const parts: IdsNode[] = [];
    for (let k = 0; k < op.arity; k++) {
      const node = parse(depth + 1);
      if (!node) return null;
      parts.push(node);
    }
    return { kind: 'op', op: ch, name: op.name, parts };
  };
  const root = parse(0);
  if (!root || i !== s.length) return null;
  return root;
}

function exprOf(node: IdsNode, top = false): string {
  if (node.kind === 'char') return node.ch;
  const inner = node.parts.map((p) => exprOf(p, false)).join(' + ');
  return top ? inner : `(${inner})`;
}

/** 拆字摘要：给字词卡直接展示用；解析失败时返回降级结果（expr 为原文） */
export function summarizeIds(ids: string): IdsSummary | null {
  const raw = String(ids || '').trim();
  if (!raw || raw.length < 2) return null;
  const root = parseIds(raw);
  const components: string[] = [];
  const walk = (n: IdsNode) => {
    if (n.kind === 'char') {
      if (HAN_RE.test(n.ch) && !components.includes(n.ch) && components.length < 8) {
        components.push(n.ch);
      }
      return;
    }
    n.parts.forEach(walk);
  };
  if (!root) {
    return { raw, layout: '', expr: raw, parts: [], components: [] };
  }
  walk(root);
  const parts = root.kind === 'op' ? root.parts.map((p) => (p.kind === 'char' ? p.ch : exprOf(p, true))) : [raw];
  return {
    raw,
    layout: root.kind === 'op' ? root.name : '',
    expr: exprOf(root, true),
    parts,
    components,
  };
}
