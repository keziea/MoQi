import type { Book, Settings } from '@shared/models';

/**
 * v0.10 分段器：把整本书切成很小的渲染段。
 *
 * 规则（见 docs/05 §2.3）：
 *  · 一级章（level === 1）独立分段；章内小节（level 2/3…）跟随所在章连续排
 *  · 单段预算：最多 SEG_MAX_BLOCKS 块 或 SEG_MAX_CHARS 字
 *  · 超预算章在预算处切开：第一段带标题，后续段只带正文（withTitle = false）
 *  · 每个 block 只属于一个段：blockId → segmentIndex
 */

export const SEG_MAX_BLOCKS = 80;
export const SEG_MAX_CHARS = 6000;
export const PAGES_CACHE_PREFIX = 'moqi:pages:v1:';

export interface SegmentPiece {
  chapterIndex: number;
  chapterId: string;
  title: string;
  level: number;
  /** 本章 blocks 的切片 [from, to) */
  from: number;
  to: number;
  /** 这一段是否渲染章标题 */
  withTitle: boolean;
}

export interface Segment {
  index: number;
  pieces: SegmentPiece[];
  blocks: number;
  chars: number;
  /** 第一段是否从本书开头连续（用于滚动模式的章间分隔线） */
  firstBlockId: string;
}

export interface PaginationModel {
  segments: Segment[];
  /** blockId（含 `${chapterId}#title`）→ 段下标 */
  blockSeg: Map<string, number>;
  /** chapterId → 本章第一段下标 */
  chapterSeg: Map<string, number>;
  segCount: number;
  totalBlocks: number;
}

function isHeading(type: string): boolean {
  return type === 'h1' || type === 'h2' || type === 'h3' || type === 'h4';
}

function blockChars(b: { text: string }): number {
  return b.text.length;
}

function finalize(pieces: SegmentPiece[], index: number, firstBlockId: string, blocks: number, chars: number): Segment {
  return { index, pieces, blocks, chars, firstBlockId };
}

export function buildPagination(book: Book): PaginationModel {
  const segments: Segment[] = [];
  const blockSeg = new Map<string, number>();
  const chapterSeg = new Map<string, number>();

  let pieces: SegmentPiece[] = [];
  let segBlocks = 0;
  let segChars = 0;

  const flush = () => {
    if (!pieces.length) return;
    // 侧信道：firstBlockId 由第一段的第一个 piece 推导
    const firstPiece = pieces[0];
    const ch = book.chapters[firstPiece.chapterIndex];
    const firstBlockId = firstPiece.withTitle
      ? `${ch.id}#title`
      : ch.blocks[firstPiece.from]?.id ?? `${ch.id}#0`;
    segments.push(finalize(pieces, segments.length, firstBlockId, segBlocks, segChars));
    pieces = [];
    segBlocks = 0;
    segChars = 0;
  };

  let totalBlocks = 0;
  for (let ci = 0; ci < book.chapters.length; ci++) {
    const ch = book.chapters[ci];
    totalBlocks += ch.blocks.length;

    const blocks = ch.blocks;
    if (blocks.length === 0) {
      if (segBlocks + 1 > SEG_MAX_BLOCKS) flush();
      if (pieces.length === 0) chapterSeg.set(ch.id, segments.length);
      pieces.push({
        chapterIndex: ci,
        chapterId: ch.id,
        title: ch.title,
        level: ch.level,
        from: 0,
        to: 0,
        withTitle: true,
      });
      segBlocks += 1;
      continue;
    }

    let from = 0;
    let first = true;
    while (from < blocks.length) {
      // 当前段剩余预算
      const blockBudget = SEG_MAX_BLOCKS - segBlocks - (pieces.length ? 0 : 0);
      const charBudget = SEG_MAX_CHARS - segChars;

      let to = from;
      let chars = 0;
      // 至少取 1 块；若当前段连 1 块都放不下，先收段
      if (pieces.length > 0 && (blockBudget <= 0 || (charBudget <= 0 && blocks[from].text.length > 0))) {
        flush();
        continue;
      }
      while (to < blocks.length && to - from < Math.max(1, SEG_MAX_BLOCKS - segBlocks)) {
        const len = blockChars(blocks[to]);
        if (to > from && chars + len > Math.max(1, SEG_MAX_CHARS - segChars)) break;
        chars += len;
        to++;
      }
      if (to === from) to = from + 1;

      // 不让段尾停在孤立小标题上（小标题必须和下一段正文同页）
      if (to < blocks.length && to - from > 1 && isHeading(blocks[to - 1].type)) {
        to -= 1;
        chars -= blockChars(blocks[to]);
      }

      if (pieces.length === 0) chapterSeg.set(ch.id, segments.length);
      // 同一段内同一章继续追加（例如上一轮为了不让小标题落单而收回）：合并成一个 piece
      const lastPiece = pieces[pieces.length - 1];
      if (
        lastPiece &&
        lastPiece.chapterIndex === ci &&
        lastPiece.chapterId === ch.id &&
        lastPiece.to === from &&
        !first
      ) {
        lastPiece.to = to;
        segBlocks += to - from;
        segChars += chars;
      } else {
        pieces.push({
          chapterIndex: ci,
          chapterId: ch.id,
          title: ch.title,
          level: ch.level,
          from,
          to,
          withTitle: first,
        });
        segBlocks += to - from;
        segChars += chars;
        if (first) segBlocks += 1; // 标题占一个块位
      }

      from = to;
      first = false;

      if (segBlocks >= SEG_MAX_BLOCKS || segChars >= SEG_MAX_CHARS) flush();
    }
  }
  flush();

  // 空书兜底：至少一段，便于渲染
  if (!segments.length) {
    segments.push({
      index: 0,
      pieces: [],
      blocks: 0,
      chars: 0,
      firstBlockId: '',
    });
  }

  // 建 blockId → segmentIndex 索引
  for (const seg of segments) {
    for (const piece of seg.pieces) {
      const ch = book.chapters[piece.chapterIndex];
      if (!ch) continue;
      if (piece.withTitle) {
        blockSeg.set(`${ch.id}#title`, seg.index);
      }
      for (let j = piece.from; j < piece.to; j++) {
        const b = ch.blocks[j];
        if (b) blockSeg.set(b.id, seg.index);
      }
    }
  }

  return {
    segments,
    blockSeg,
    chapterSeg,
    segCount: segments.length,
    totalBlocks,
  };
}

/** 排版签名：字号/行距/字体/版心/段距/缩进 + 视口宽高 + 分段结构。任何一项变了页数都要重算 */
export function layoutSignature(
  book: Book,
  settings: Settings,
  width: number,
  height: number,
  segCount: number
): string {
  const s = settings;
  return [
    book.meta.id,
    book.meta.totalChars,
    segCount,
    Math.round(width * 100) / 100,
    Math.round(height * 100) / 100,
    s.fontSize,
    s.lineHeight,
    s.fontFamily,
    s.letterSpacing,
    s.measure,
    s.paraGap,
    s.indent ? 1 : 0,
  ].join('|');
}

export function pagesCacheKey(signature: string): string {
  return `${PAGES_CACHE_PREFIX}${signature}`;
}

export function loadPageCounts(signature: string, segCount: number): number[] | null {
  try {
    const raw = localStorage.getItem(pagesCacheKey(signature));
    if (!raw) return null;
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr) || arr.length !== segCount) return null;
    const out = arr.map((n) => (typeof n === 'number' && n > 0 ? Math.round(n) : 0));
    return out.some((n) => n > 0) ? out : null;
  } catch {
    return null;
  }
}

export function savePageCounts(signature: string, counts: number[]): void {
  try {
    localStorage.setItem(pagesCacheKey(signature), JSON.stringify(counts));
  } catch {
    /* 存储满/不可用不影响阅读 */
  }
}

/** 粗略估算一段在滚动模式下的高度（只用于占位，挂载后会用实测值替换） */
export function estimateSegmentHeight(
  seg: Segment,
  settings: Settings,
  contentWidth: number
): number {
  const fontSize = settings.fontSize;
  const lineH = fontSize * settings.lineHeight;
  const colW = Math.max(200, Math.min(settings.measure * fontSize, contentWidth));
  const charsPerLine = Math.max(8, Math.floor(colW / fontSize));
  const lines = seg.chars / charsPerLine;
  const gap = settings.paraGap * fontSize * Math.max(0, seg.blocks - 1);
  const titleCount = seg.pieces.filter((p) => p.withTitle).length;
  const titleH = titleCount * (fontSize * 1.3 * 1.5 + fontSize * 2.2);
  return Math.max(160, Math.ceil(lines * lineH + gap + titleH + 48));
}
