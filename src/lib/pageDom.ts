/**
 * v0.10 页内锚点工具（纯 DOM 几何，不依赖 React）。
 *
 * 核心概念：一个 block 在分页多列布局里可能横跨多页。只用 blockId 定位
 * 只能回到「这段开始的那一页」；把 (blockId, offset) 精确到段内字符，
 * 才能回到「这一页顶上的那一行」。见 docs/05 §2.3。
 */

export interface TopAnchor {
  chapterId: string;
  blockId: string;
  /** 页顶第一个可见字符在 block.text 中的偏移 */
  offset: number;
}

export interface PageRange {
  start: number;
  end: number;
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function isExcluded(parent: Element | null, root: HTMLElement): boolean {
  if (!parent) return true;
  const skip = parent.closest('.mark-bar, .mark-pin, .sr-only');
  return !!skip && root.contains(skip);
}

/** 按阅读顺序收集 block 内参与正文的文本节点（排除书签图形与仅屏幕阅读器文本） */
export function textNodesOf(el: HTMLElement): Text[] {
  const out: Text[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n: Node | null = walker.nextNode();
  while (n) {
    const t = n as Text;
    if (t.data && !isExcluded(t.parentElement, el)) out.push(t);
    n = walker.nextNode();
  }
  return out;
}

export function textLengthOf(el: HTMLElement): number {
  const nodes = textNodesOf(el);
  let n = 0;
  for (const t of nodes) n += t.data.length;
  return n;
}

/** 段内第 offset 个字符的屏幕矩形（越界自动夹到首/尾字符） */
export function charRect(el: HTMLElement, offset: number): DOMRect | null {
  const nodes = textNodesOf(el);
  let total = 0;
  for (const t of nodes) total += t.data.length;
  if (total === 0) return el.getBoundingClientRect();
  const target = clamp(Math.floor(offset), 0, total - 1);
  let acc = 0;
  for (const t of nodes) {
    const len = t.data.length;
    if (target < acc + len) {
      const local = target - acc;
      try {
        const r = document.createRange();
        r.setStart(t, local);
        r.setEnd(t, local + 1);
        const rects = r.getClientRects();
        const rect = rects.length ? rects[0] : r.getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) return rect;
      } catch {
        /* 落到下一个字符再试 */
      }
    }
    acc += len;
  }
  return null;
}

function flowLeft(flow: HTMLElement): number {
  return flow.getBoundingClientRect().left;
}

/** 某个 block 元素在分页流里占据的页范围（含首尾页） */
export function elementPageRange(el: Element, flow: HTMLElement, pageWidth: number): PageRange | null {
  if (pageWidth <= 0) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  const left = r.left - flowLeft(flow);
  const right = r.right - flowLeft(flow);
  const start = Math.floor(left / pageWidth + 0.01);
  const end = Math.max(start, Math.ceil(right / pageWidth - 0.01) - 1);
  return { start: Math.max(0, start), end: Math.max(start, end) };
}

/** 段内第 offset 个字符位于第几页（0 起） */
export function pageOfChar(el: HTMLElement, offset: number, flow: HTMLElement, pageWidth: number): number {
  const rect = charRect(el, offset);
  if (!rect || pageWidth <= 0) return 0;
  const x = rect.left - flowLeft(flow);
  return Math.max(0, Math.floor(x / pageWidth + 0.01));
}

/**
 * 一个横跨多页的 block：找出它在 targetPage 上的第一个字符偏移。
 * 用二分查找，O(log 字数) 次测量。
 */
export function findOffsetOnPage(
  el: HTMLElement,
  targetPage: number,
  flow: HTMLElement,
  pageWidth: number
): number {
  const len = textLengthOf(el);
  if (len === 0) return 0;
  if (pageOfChar(el, 0, flow, pageWidth) >= targetPage) return 0;
  let lo = 0;
  let hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pageOfChar(el, mid, flow, pageWidth) >= targetPage) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** 页顶（该页第一个可见字符）的锚点：按文档顺序找第一个覆盖当前页的 block */
export function findTopAnchorPaged(
  flow: HTMLElement,
  page: number,
  pageWidth: number
): TopAnchor | null {
  if (pageWidth <= 0) return null;
  const els = flow.querySelectorAll<HTMLElement>('[data-block-id]');
  let fallback: TopAnchor | null = null;
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    const range = elementPageRange(el, flow, pageWidth);
    if (!range) continue;
    const blockId = el.dataset.blockId ?? '';
    if (!blockId) continue;
    const chapterId =
      el.closest('[data-chapter-id]')?.getAttribute('data-chapter-id') ?? blockId.split('#')[0];
    if (range.start <= page && page <= range.end) {
      const offset = range.start < page ? findOffsetOnPage(el, page, flow, pageWidth) : 0;
      return { chapterId, blockId, offset };
    }
    if (range.start <= page) fallback = { chapterId, blockId, offset: 0 };
  }
  return fallback;
}

/** 把 (blockId, offset) 换算成页号；block 不在当前流里返回 null */
export function pageForAnchor(
  flow: HTMLElement,
  blockId: string | undefined,
  offset: number | undefined,
  pageWidth: number,
  totalPages: number
): number | null {
  if (!blockId || pageWidth <= 0) return null;
  const el = document.getElementById(blockId) as HTMLElement | null;
  if (!el || !flow.contains(el)) return null;
  const range = elementPageRange(el, flow, pageWidth);
  if (!range) return null;
  let page = range.start;
  if (offset && offset > 0) {
    const p = pageOfChar(el, offset, flow, pageWidth);
    page = clamp(p, range.start, range.end);
  }
  return clamp(page, 0, Math.max(0, totalPages - 1));
}

/** 某个 block 在分页流里是否与当前页有交集 */
export function isBlockOnPage(
  flow: HTMLElement,
  blockId: string,
  page: number,
  pageWidth: number
): boolean {
  const el = document.getElementById(blockId) as HTMLElement | null;
  if (!el || !flow.contains(el)) return false;
  const range = elementPageRange(el, flow, pageWidth);
  if (!range) return false;
  return page >= range.start && page <= range.end;
}

/**
 * 滚动模式：视口里 y 坐标以下的第一行第一个字符。
 * predicate: 字符底部 > y（即行在搜索线下方）。
 */
export function offsetAtViewportY(el: HTMLElement, y: number): { offset: number; rect: DOMRect | null } {
  const len = textLengthOf(el);
  if (len === 0) return { offset: 0, rect: null };
  const r0 = charRect(el, 0);
  if (r0 && r0.bottom > y) return { offset: 0, rect: r0 };
  let lo = 0;
  let hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const r = charRect(el, mid);
    if (r && r.bottom > y) hi = mid;
    else lo = mid + 1;
  }
  return { offset: lo, rect: charRect(el, lo) };
}

/** 找到当前可见的第一个 block（滚动模式），并给出页顶锚点 */
export function findTopAnchorScroll(body: HTMLElement, y: number): { anchor: TopAnchor; rect: DOMRect } | null {
  const els = body.querySelectorAll<HTMLElement>('[data-block-id]');
  let last: { el: HTMLElement; rect: DOMRect } | null = null;
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    last = { el, rect: r };
    if (r.bottom <= y) continue;
    const blockId = el.dataset.blockId ?? '';
    if (!blockId) continue;
    const chapterId =
      el.closest('[data-chapter-id]')?.getAttribute('data-chapter-id') ?? blockId.split('#')[0];
    if (r.top >= y) {
      return { anchor: { chapterId, blockId, offset: 0 }, rect: r };
    }
    const { offset, rect } = offsetAtViewportY(el, y);
    return {
      anchor: { chapterId, blockId, offset },
      rect: rect ?? r,
    };
  }
  if (last) {
    const blockId = last.el.dataset.blockId ?? '';
    if (blockId) {
      return {
        anchor: {
          chapterId:
            last.el.closest('[data-chapter-id]')?.getAttribute('data-chapter-id') ??
            blockId.split('#')[0],
          blockId,
          offset: 0,
        },
        rect: last.rect,
      };
    }
  }
  return null;
}
