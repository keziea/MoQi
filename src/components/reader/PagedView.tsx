import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import type { Block, Book, Chapter, Settings } from '@shared/models';
import type { NoteRangeInput } from '@/lib/anchor';
import {
  layoutSignature,
  loadPageCounts,
  pagesCacheKey,
  savePageCounts,
  type PaginationModel,
} from '@/lib/paginate';
import {
  findTopAnchorPaged,
  isBlockOnPage as isBlockOnPageDom,
  pageForAnchor,
} from '@/lib/pageDom';
import { SegmentContent } from './SegmentContent';

export interface PageInfo {
  /** 0 起全局页序号（全部页数已知时精确；否则为估算） */
  page: number;
  total: number;
  pageExact: boolean;
  totalExact: boolean;
  chapterId: string;
  blockId: string;
  /** 页顶第一个可见字符在 block 内的偏移 */
  offset: number;
  ratio: number;
  /** 所在段下标与段内页序号（用于判断真实翻页，而不是估算总页数变化） */
  seg: number;
  pageInSeg: number;
}

export interface PagedHandle {
  next: () => void;
  prev: () => void;
  goToPage: (page: number, animate?: boolean) => void;
  goToBlock: (
    chapterId: string,
    blockId?: string,
    opts?: { breathe?: boolean; animate?: boolean; offset?: number }
  ) => void;
  getPosition: () => { page: number; total: number };
  /** 某个段落是否在当前页（跨页段落只要有一段在当前页就算） */
  isBlockOnPage: (blockId: string) => boolean;
  /** 当前挂载的正文流根节点（划词范围提取用） */
  getBody: () => HTMLElement | null;
  relayout: () => void;
}

interface Props {
  book: Book;
  settings: Settings;
  pagination: PaginationModel;
  rangesMap: Map<string, NoteRangeInput[]>;
  markedBlockId?: string | null;
  focusedBlockId?: string | null;
  lensBlockId?: string | null;
  onBlockClick: (block: Block, chapter: Chapter, rect: DOMRect) => void;
  onNoteClick: (noteId: string) => void;
  onImageClick: (src: string) => void;
  onCharClick?: (block: Block, e: React.MouseEvent) => void;
  initialBlockId?: string;
  initialOffset?: number;
  initialPage?: number;
  initialChapterId?: string;
  /** 面板打开时为 false，滚轮不再翻页 */
  enabled: boolean;
  blockChars: Map<string, number>;
  totalChars: number;
  onPageChange: (info: PageInfo) => void;
}

interface PendingTarget {
  kind: 'block' | 'page' | 'end';
  blockId?: string;
  chapterId?: string;
  offset?: number;
  page?: number;
  breathe?: boolean;
  /** 重排 / 续读的开场落点：锚点行不在新页第一行时，插列断定相把它顶到页顶 */
  phase?: boolean;
}

/** 锚点定相：当前段里在锚点字符处插一个临时列断（docs/05 §2.3） */
interface PhaseBreak {
  seg: number;
  blockId: string;
  offset: number;
}

interface RenderState {
  seg: number;
  epoch: number;
}

interface ViewInfo {
  page: number;
  total: number;
  pageExact: boolean;
  totalExact: boolean;
  atEnd: boolean;
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

type IdleDeadline = { didTimeout: boolean; timeRemaining: () => number };
type IdleHandle = number;

function scheduleIdle(cb: (deadline: IdleDeadline) => void): IdleHandle {
  const w = window as unknown as {
    requestIdleCallback?: (cb: (deadline: IdleDeadline) => void, opts?: { timeout?: number }) => number;
    setTimeout: (cb: () => void, ms: number) => number;
  };
  if (typeof w.requestIdleCallback === 'function') {
    return w.requestIdleCallback(cb, { timeout: 240 });
  }
  return w.setTimeout(() => cb({ didTimeout: true, timeRemaining: () => 6 }), 16);
}

function cancelIdle(handle: IdleHandle): void {
  const w = window as unknown as {
    cancelIdleCallback?: (h: number) => void;
    clearTimeout: (h: number) => void;
  };
  if (typeof w.cancelIdleCallback === 'function') w.cancelIdleCallback(handle);
  else w.clearTimeout(handle);
}

/** 量一个多列容器的页数；按内容右缘裁掉尾部空列 */
function computePages(flow: HTMLElement, w: number): number {
  if (w <= 0) return 1;
  let total = Math.max(1, Math.round(flow.scrollWidth / w));
  if (total > 1) {
    const fr = flow.getBoundingClientRect();
    let maxRight = 0;
    const nodes = flow.querySelectorAll<HTMLElement>('[data-block-id], .blk-hr');
    for (let i = 0; i < nodes.length; i++) {
      const r = nodes[i].getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const right = r.right - fr.left;
      if (right > maxRight) maxRight = right;
    }
    if (maxRight > 0) {
      const contentPages = Math.max(1, Math.ceil((maxRight - 1) / w));
      if (contentPages < total) total = contentPages;
    }
  }
  return total;
}

/**
 * v0.10 分段分页引擎。
 *
 * 不再把整本书挂进多列流：每次只渲染当前段（≤120 块 / 9000 字）。
 * 其余段在离屏测量层里按空闲帧逐段量页数，并用 localStorage 按排版签名缓存。
 * 页顶锚点精确到 (blockId, offset)，跨页段落也能回到同一行。
 */
export const PagedView = memo(
  forwardRef<PagedHandle, Props>(function PagedView(
    {
      book,
      settings,
      pagination,
      rangesMap,
      markedBlockId,
      focusedBlockId,
      lensBlockId,
      onBlockClick,
      onNoteClick,
      onImageClick,
      onCharClick,
      initialBlockId,
      initialOffset,
      initialPage,
      initialChapterId,
      enabled,
      blockChars,
      totalChars,
      onPageChange,
    },
    ref
  ) {
    const clipRef = useRef<HTMLDivElement>(null);
    const flowRef = useRef<HTMLDivElement>(null);
    const measureFlowRef = useRef<HTMLDivElement>(null);

    const [render, setRender] = useState<RenderState>({ seg: -1, epoch: 0 });
    const [measureSeg, setMeasureSeg] = useState<number | null>(null);
    const [phase, setPhase] = useState<PhaseBreak | null>(null);
    const [ready, setReady] = useState(false);
    const [countsRev, setCountsRev] = useState(0);
    const [viewInfo, setViewInfo] = useState<ViewInfo>({
      page: 0,
      total: 0,
      pageExact: false,
      totalExact: false,
      atEnd: false,
    });

    // 最新 props 的镜像，供异步/事件回调读取
    const bookRef = useRef(book);
    const settingsRef = useRef(settings);
    const paginationRef = useRef(pagination);
    const enabledRef = useRef(enabled);
    const blockCharsRef = useRef(blockChars);
    const totalCharsRef = useRef(totalChars);
    const onPageChangeRef = useRef(onPageChange);
    bookRef.current = book;
    settingsRef.current = settings;
    paginationRef.current = pagination;
    enabledRef.current = enabled;
    blockCharsRef.current = blockChars;
    totalCharsRef.current = totalChars;
    onPageChangeRef.current = onPageChange;

    const initialRef = useRef({ blockId: initialBlockId, offset: initialOffset, page: initialPage, chapterId: initialChapterId });
    initialRef.current = {
      blockId: initialBlockId,
      offset: initialOffset,
      page: initialPage,
      chapterId: initialChapterId,
    };

    const readyRef = useRef(false);
    const segRef = useRef(-1);
    const widthRef = useRef(0);
    const heightRef = useRef(0);
    const signatureRef = useRef('');
    const segPagesRef = useRef<number[]>([]);
    const pageInSegRef = useRef(0);
    const anchorRef = useRef<{ chapterId: string; blockId: string; offset: number } | null>(null);
    const pendingRef = useRef<PendingTarget | null>(null);
    const phaseRef = useRef<PhaseBreak | null>(null);
    const earlyJumpRef = useRef<{ seg: number; target: PendingTarget } | null>(null);
    const animateNextRef = useRef(false);
    const lastEmitRef = useRef('');
    const syncingRef = useRef(false);
    const lastTurnAtRef = useRef(0);
    const reportRafRef = useRef(0);
    const flashTimerRef = useRef(0);
    const resizeTimerRef = useRef(0);
    const imgTimerRef = useRef(0);
    const measureQueueRef = useRef<number[]>([]);
    const measureRunningRef = useRef(false);
    const measureIdleRef = useRef<IdleHandle | null>(null);
    const lastCountsEmitRef = useRef(0);
    const mountedRef = useRef(true);

    // ── 页数统计 / 估算 ──

    const aggregate = useCallback((seg: number, pageInSeg: number) => {
      const counts = segPagesRef.current;
      const segs = paginationRef.current.segments;
      let knownChars = 0;
      let knownPages = 0;
      for (let i = 0; i < segs.length; i++) {
        if (counts[i] > 0) {
          knownChars += Math.max(1, segs[i].chars);
          knownPages += counts[i];
        }
      }
      const avg = knownPages > 0 ? Math.max(120, knownChars / knownPages) : 640;
      const estOf = (i: number) => Math.max(1, Math.ceil(Math.max(1, segs[i].chars) / avg));
      let before = 0;
      let allBefore = true;
      for (let i = 0; i < seg; i++) {
        if (counts[i] > 0) before += counts[i];
        else {
          allBefore = false;
          before += estOf(i);
        }
      }
      let total = 0;
      let all = true;
      for (let i = 0; i < segs.length; i++) {
        if (counts[i] > 0) total += counts[i];
        else {
          all = false;
          total += estOf(i);
        }
      }
      const page = before + pageInSeg;
      const totalExact = all && segs.length > 0;
      const pageExact = allBefore && (counts[seg] ?? 0) > 0;
      return {
        page,
        total: Math.max(page + 1, total),
        pageExact,
        totalExact,
      };
    }, []);

    const persistCounts = useCallback(() => {
      const sig = signatureRef.current;
      if (!sig) return;
      const ph = phaseRef.current;
      if (ph && segPagesRef.current[ph.seg] > 0) {
        // 定相版式的页数（可能比规范版式多一列）不写进缓存：该槽位记 0，下次按需重量
        const counts = segPagesRef.current.slice();
        counts[ph.seg] = 0;
        savePageCounts(sig, counts);
        return;
      }
      savePageCounts(sig, segPagesRef.current);
    }, []);

    const buildQueue = useCallback((activeSeg: number) => {
      const counts = segPagesRef.current;
      const n = paginationRef.current.segCount;
      const q: number[] = [];
      for (let d = 1; d < n; d++) {
        const a = activeSeg - d;
        const b = activeSeg + d;
        if (a >= 0 && !(counts[a] > 0)) q.push(a);
        if (b < n && !(counts[b] > 0)) q.push(b);
      }
      measureQueueRef.current = q;
    }, []);

    // ── 汇报当前页（节流到每次真正变化） ──

    const reportNow = useCallback(() => {
      if (!readyRef.current) return;
      const seg = segRef.current;
      const flow = flowRef.current;
      const clip = clipRef.current;
      const w = widthRef.current;
      const pageInSeg = pageInSegRef.current;
      const segs = paginationRef.current.segments;
      if (seg < 0 || !flow || !clip || w <= 0 || !segs[seg]) return;
      // 窗口正在拖大/最大化：几何与上次排版不一致，先别汇报，等重排落定（否则中间帧会把锚点覆盖错）
      const rectNow = clip.getBoundingClientRect();
      if (Math.abs(rectNow.width - w) > 0.5 || Math.abs(rectNow.height - heightRef.current) > 0.5) return;
      const anchor =
        findTopAnchorPaged(flow, pageInSeg, w) ??
        anchorRef.current ?? { chapterId: '', blockId: '', offset: 0 };
      if (anchor.blockId) {
        anchorRef.current = { chapterId: anchor.chapterId, blockId: anchor.blockId, offset: anchor.offset };
      }
      const agg = aggregate(seg, pageInSeg);
      const counts = segPagesRef.current;
      const activePages = counts[seg] > 0 ? counts[seg] : 1;
      const atEnd = seg === segs.length - 1 && pageInSeg >= activePages - 1;
      const base = anchor.blockId ? blockCharsRef.current.get(anchor.blockId) : undefined;
      let ratio: number;
      if (base !== undefined && totalCharsRef.current > 0) {
        ratio = clamp((base + (anchor.offset ?? 0)) / totalCharsRef.current, 0, 1);
      } else {
        ratio = agg.total > 0 ? clamp(agg.page / agg.total, 0, 1) : 0;
      }
      const info: PageInfo = {
        page: agg.page,
        total: agg.total,
        pageExact: agg.pageExact,
        totalExact: agg.totalExact,
        chapterId: anchor.chapterId,
        blockId: anchor.blockId,
        offset: anchor.offset,
        ratio,
        seg,
        pageInSeg,
      };
      const sig = `${seg}|${pageInSeg}|${agg.page}|${agg.total}|${agg.pageExact ? 1 : 0}|${agg.totalExact ? 1 : 0}|${anchor.blockId}|${anchor.offset}`;
      setViewInfo((prev) => {
        const next: ViewInfo = { page: agg.page, total: agg.total, pageExact: agg.pageExact, totalExact: agg.totalExact, atEnd };
        return prev.page === next.page &&
          prev.total === next.total &&
          prev.pageExact === next.pageExact &&
          prev.totalExact === next.totalExact &&
          prev.atEnd === next.atEnd
          ? prev
          : next;
      });
      if (sig === lastEmitRef.current) return;
      lastEmitRef.current = sig;
      onPageChangeRef.current(info);
    }, [aggregate]);

    const scheduleReport = useCallback(() => {
      cancelAnimationFrame(reportRafRef.current);
      reportRafRef.current = requestAnimationFrame(() => {
        reportRafRef.current = 0;
        reportNow();
      });
    }, [reportNow]);

    // ── 翻页 ──

    const flashPage = useCallback(() => {
      const clip = clipRef.current;
      if (!clip) return;
      clip.classList.remove('page-turn');
      void clip.offsetWidth;
      clip.classList.add('page-turn');
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => clip.classList.remove('page-turn'), 200);
    }, []);

    const applyPage = useCallback(
      (page: number, animate: boolean) => {
        const clip = clipRef.current;
        if (!clip) return;
        const seg = segRef.current;
        const pages = segPagesRef.current[seg] || 1;
        const next = clamp(Math.round(page), 0, Math.max(0, pages - 1));
        const changed = next !== pageInSegRef.current;
        pageInSegRef.current = next;
        syncingRef.current = true;
        clip.scrollLeft = next * widthRef.current;
        requestAnimationFrame(() => {
          syncingRef.current = false;
        });
        if (changed && animate) {
          flashPage();
          lastTurnAtRef.current = performance.now();
        }
        scheduleReport();
      },
      [flashPage, scheduleReport]
    );

    const breathe = useCallback((blockId?: string, chapterId?: string) => {
      const el = blockId
        ? document.getElementById(blockId)
        : chapterId
          ? document.getElementById(`ch-${chapterId}`)
          : null;
      if (!el) return;
      el.classList.add('breathe');
      window.setTimeout(() => el.classList.remove('breathe'), 1700);
    }, []);

    // ── 段挂载后的测量与落页 ──

    const onActiveMounted = useCallback(() => {
      const seg = render.seg;
      const clip = clipRef.current;
      const flow = flowRef.current;
      if (seg < 0 || !clip || !flow) return;
      const rect = clip.getBoundingClientRect();
      const w = rect.width;
      if (w <= 0) return;
      widthRef.current = w;
      heightRef.current = rect.height;
      segRef.current = seg;
      flow.style.columnWidth = `${w}px`;
      const cs = getComputedStyle(flow);
      const contentH = rect.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      flow.style.setProperty('--page-media-max', `${Math.max(160, Math.round(contentH * 0.6))}px`);

      const pages = computePages(flow, w);
      segPagesRef.current[seg] = pages;
      persistCounts();

      const pagesNow = segPagesRef.current[seg];
      const pending = pendingRef.current;
      pendingRef.current = null;
      let target = clamp(pageInSegRef.current, 0, pagesNow - 1);
      let animate = false;
      if (pending) {
        animate = animateNextRef.current;
        if (pending.kind === 'block') {
          const p = pageForAnchor(flow, pending.blockId, pending.offset, w, pagesNow);
          // 重排 / 续读落点：锚点不在新页第一行时，插列断把锚点那一行顶成新页第一行
          // （只在还没定相的这一趟做；定相后下一趟直接落页）
          if (pending.phase && !phaseRef.current && p != null && pending.blockId) {
            const want = pending.offset ?? 0;
            const top = findTopAnchorPaged(flow, p, w);
            // 页顶是章标题、锚点紧随其后（新书首段 / 章首续读）：标题和首段本来同处一页，不拆页
            const afterTitleOnly =
              !!top &&
              top.blockId !== pending.blockId &&
              (() => {
                const topEl = document.getElementById(top.blockId);
                const anchorEl = document.getElementById(pending.blockId);
                if (!topEl || !anchorEl || !topEl.classList.contains('chapter-title')) return false;
                const els = flow.querySelectorAll<HTMLElement>('[data-block-id]');
                let seenTop = false;
                for (let i = 0; i < els.length; i++) {
                  const el = els[i];
                  if (el === topEl) {
                    seenTop = true;
                    continue;
                  }
                  if (!seenTop) continue;
                  if (el === anchorEl) return true;
                  if (!el.classList.contains('chapter-title')) return false;
                }
                return false;
              })();
            if ((!top || top.blockId !== pending.blockId || top.offset !== want) && !afterTitleOnly) {
              pendingRef.current = pending;
              const next: PhaseBreak = { seg, blockId: pending.blockId, offset: want };
              phaseRef.current = next;
              setPhase(next);
              setRender((r) => ({ seg: r.seg, epoch: r.epoch + 1 }));
              return;
            }
          }
          target = p ?? target;
        } else if (pending.kind === 'page') {
          target = clamp(pending.page ?? 0, 0, pagesNow - 1);
        } else {
          target = pagesNow - 1;
        }
      }
      lastEmitRef.current = '';
      const wasReady = readyRef.current;
      readyRef.current = true;
      pageInSegRef.current = -1; // 强制把目标页当作变更，确保滚动位置与汇报都执行
      applyPage(target, wasReady && animate);
      if (pending?.breathe) {
        window.setTimeout(() => breathe(pending.blockId, pending.chapterId), 30);
      }
      if (!wasReady) setReady(true);
      lastEmitRef.current = '';
      scheduleReport();
      buildQueue(seg);
      // 触发后台测量（延后一帧，让当前页先画出来）
      requestAnimationFrame(() => {
        if (mountedRef.current) startMeasureLoop();
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [render.seg, render.epoch]);

    useLayoutEffect(() => {
      if (render.seg < 0) return;
      onActiveMounted();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [render.epoch]);

    // ── 初始化：等字体 → 读缓存 → 选首段与目标 ──

    const initialize = useCallback(() => {
      const clip = clipRef.current;
      if (!clip) return;
      const w = clip.getBoundingClientRect().width;
      const h = clip.getBoundingClientRect().height;
      if (w <= 0 || h <= 0) return;
      const pg = paginationRef.current;
      const bk = bookRef.current;
      const st = settingsRef.current;
      const sig = layoutSignature(bk, st, w, h, pg.segCount);
      signatureRef.current = sig;
      widthRef.current = w;
      heightRef.current = h;
      const cached = loadPageCounts(sig, pg.segCount);
      segPagesRef.current = cached && cached.length === pg.segCount ? cached.slice() : new Array(pg.segCount).fill(0);
      readyRef.current = false;
      segRef.current = -1;
      anchorRef.current = null;
      phaseRef.current = null;
      setPhase(null);
      pageInSegRef.current = 0;
      lastEmitRef.current = '';
      const init = initialRef.current;
      let seg = 0;
      let target: PendingTarget | null = null;
      const early = earlyJumpRef.current;
      if (early) {
        earlyJumpRef.current = null;
        seg = clamp(early.seg, 0, Math.max(0, pg.segCount - 1));
        target = early.target;
      } else if (init.blockId && pg.blockSeg.has(init.blockId)) {
        seg = pg.blockSeg.get(init.blockId)!;
        // 续读：锚点就是上次读到的那一行，按新窗口尺寸定相后仍当页第一行
        target = { kind: 'block', blockId: init.blockId, offset: init.offset ?? 0, phase: true };
      } else if (init.chapterId && pg.chapterSeg.has(init.chapterId)) {
        seg = pg.chapterSeg.get(init.chapterId)!;
        target = { kind: 'page', page: 0 };
      } else if (typeof init.page === 'number' && init.page > 0) {
        // 只有缓存里已经有全部页数时才用旧页码兜底
        const allKnown = segPagesRef.current.every((n) => n > 0);
        if (allKnown) {
          let acc = 0;
          for (let i = 0; i < pg.segCount; i++) {
            const p = segPagesRef.current[i];
            if (init.page < acc + p) {
              seg = i;
              target = { kind: 'page', page: init.page - acc };
              break;
            }
            acc += p;
          }
        }
        if (!target) target = { kind: 'page', page: 0 };
      } else {
        target = { kind: 'page', page: 0 };
      }
      pendingRef.current = target;
      animateNextRef.current = false;
      setMeasureSeg(null);
      measureQueueRef.current = [];
      measureRunningRef.current = false;
      setRender((r) => ({ seg, epoch: r.epoch + 1 }));
    }, []);

    useLayoutEffect(() => {
      mountedRef.current = true;
      let cancelled = false;
      let raf = 0;
      const run = () => {
        if (cancelled) return;
        raf = requestAnimationFrame(() => {
          if (!cancelled) initialize();
        });
      };
      if (typeof document !== 'undefined' && document.fonts) {
        document.fonts.ready.then(run).catch(run);
      } else {
        run();
      }
      return () => {
        cancelled = true;
        cancelAnimationFrame(raf);
      };
    }, [book.meta.id, pagination.segCount, initialize]);

    useEffect(
      () => () => {
        mountedRef.current = false;
        cancelAnimationFrame(reportRafRef.current);
        window.clearTimeout(flashTimerRef.current);
        window.clearTimeout(resizeTimerRef.current);
        window.clearTimeout(imgTimerRef.current);
        if (measureIdleRef.current != null) cancelIdle(measureIdleRef.current);
      },
      []
    );

    // ── 后台量页数（空闲帧，每轮最多占 ~5ms） ──

    const startMeasureLoop = useCallback(() => {
      if (measureRunningRef.current) return;
      if (!measureQueueRef.current.length) return;
      measureRunningRef.current = true;
      const step = (deadline: IdleDeadline) => {
        measureIdleRef.current = null;
        if (!mountedRef.current || !readyRef.current) {
          measureRunningRef.current = false;
          return;
        }
        // 用户正在连续翻页时先让路，保证高刷屏上的翻页帧
        if (performance.now() - lastTurnAtRef.current < 140) {
          measureIdleRef.current = scheduleIdle(step);
          return;
        }
        const start = performance.now();
        const budget = deadline.didTimeout ? 4 : Math.min(6, Math.max(2, deadline.timeRemaining() - 1));
        let measuredAny = false;
        let guard = 0;
        while (measureQueueRef.current.length && performance.now() - start < budget && guard < 8) {
          guard++;
          const seg = measureQueueRef.current.shift()!;
          if (seg === segRef.current || segPagesRef.current[seg] > 0) continue;
          if (!paginationRef.current.segments[seg]) continue;
          try {
            flushSync(() => setMeasureSeg(seg));
          } catch {
            setMeasureSeg(seg);
          }
          if (segPagesRef.current[seg] > 0) measuredAny = true;
        }
        const nowAfter = performance.now();
        const done = measureQueueRef.current.length === 0;
        if (measuredAny && (done || nowAfter - lastCountsEmitRef.current > 400)) {
          lastCountsEmitRef.current = nowAfter;
          persistCounts();
          setCountsRev((v) => v + 1);
        } else if (done && measuredAny) {
          persistCounts();
        }
        if (!done) {
          measureIdleRef.current = scheduleIdle(step);
        } else {
          persistCounts();
          lastCountsEmitRef.current = performance.now();
          setCountsRev((v) => v + 1);
          measureRunningRef.current = false;
        }
      };
      measureIdleRef.current = scheduleIdle(step);
    }, [persistCounts]);

    // 隐藏测量层：commit 后立刻量页数（同步布局，只有一小段）
    useLayoutEffect(() => {
      if (measureSeg == null) return;
      const flow = measureFlowRef.current;
      const w = widthRef.current;
      if (!flow || w <= 0) return;
      flow.style.columnWidth = `${w}px`;
      const contentH =
        heightRef.current -
        (parseFloat(getComputedStyle(flow).paddingTop) || 0) -
        (parseFloat(getComputedStyle(flow).paddingBottom) || 0);
      flow.style.setProperty('--page-media-max', `${Math.max(160, Math.round(contentH * 0.6))}px`);
      segPagesRef.current[measureSeg] = computePages(flow, w);
    }, [measureSeg]);

    // 页数缓存有更新 → 重新计算总页数/当前页序号
    useEffect(() => {
      if (readyRef.current) reportNow();
    }, [countsRev, reportNow]);

    // ── 重排（换字号 / 拉窗口）：保住 (blockId, offset) ──

    const resetForLayout = useCallback(() => {
      if (!readyRef.current) return;
      const clip = clipRef.current;
      const flow = flowRef.current;
      if (!clip || !flow) return;
      const rect = clip.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (w <= 0 || h <= 0) return;
      const sig = layoutSignature(bookRef.current, settingsRef.current, w, h, paginationRef.current.segCount);
      signatureRef.current = sig;
      widthRef.current = w;
      heightRef.current = h;
      const cached = loadPageCounts(sig, paginationRef.current.segCount);
      segPagesRef.current =
        cached && cached.length === paginationRef.current.segCount
          ? cached.slice()
          : new Array(paginationRef.current.segCount).fill(0);
      const anchor = anchorRef.current;
      const anchorSeg = anchor ? paginationRef.current.blockSeg.get(anchor.blockId) : undefined;
      if (anchor && anchor.blockId && anchorSeg === segRef.current) {
        // 锚点行按新格子定相：不落在新页第一行就插列断把它顶到页顶
        pendingRef.current = { kind: 'block', blockId: anchor.blockId, offset: anchor.offset, phase: true };
      } else if (anchor && anchor.blockId && anchorSeg !== undefined) {
        pendingRef.current = { kind: 'block', blockId: anchor.blockId, offset: anchor.offset };
      } else {
        pendingRef.current = { kind: 'page', page: pageInSegRef.current };
      }
      // 旧列断作废（旧段页数也不可信了），新锚点的定相在 onActiveMounted 里重新算
      const oldPhase = phaseRef.current;
      if (oldPhase && oldPhase.seg !== segRef.current && segPagesRef.current[oldPhase.seg] > 0) {
        segPagesRef.current[oldPhase.seg] = 0;
      }
      phaseRef.current = null;
      setPhase(null);
      animateNextRef.current = false;
      lastEmitRef.current = '';
      measureQueueRef.current = [];
      measureRunningRef.current = false;
      setMeasureSeg(null);
      setCountsRev((v) => v + 1);
      setRender((r) => (r.seg < 0 ? r : { seg: r.seg, epoch: r.epoch + 1 }));
    }, []);

    const typoKey = [
      settings.fontSize,
      settings.lineHeight,
      settings.measure,
      settings.fontFamily,
      settings.letterSpacing,
      settings.paraGap,
      settings.indent,
    ].join('|');
    const prevTypoRef = useRef(typoKey);
    useLayoutEffect(() => {
      if (prevTypoRef.current === typoKey) return;
      prevTypoRef.current = typoKey;
      resetForLayout();
    }, [typoKey, resetForLayout]);

    // 窗口尺寸变化 → 防抖重排
    useEffect(() => {
      const clip = clipRef.current;
      if (!clip) return;
      const ro = new ResizeObserver(() => {
        if (!readyRef.current) return;
        const r = clip.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        if (Math.abs(r.width - widthRef.current) < 0.5 && Math.abs(r.height - heightRef.current) < 0.5) return;
        window.clearTimeout(resizeTimerRef.current);
        resizeTimerRef.current = window.setTimeout(() => resetForLayout(), 130);
      });
      ro.observe(clip);
      return () => {
        ro.disconnect();
        window.clearTimeout(resizeTimerRef.current);
      };
    }, [resetForLayout]);

    // 图片加载完成会改变列高：丢掉旧页数，按锚点重排并重新量
    const onFlowLoadCapture = useCallback(
      (e: React.SyntheticEvent) => {
        const t = e.target as HTMLElement | null;
        if (!t || t.tagName !== 'IMG') return;
        window.clearTimeout(imgTimerRef.current);
        imgTimerRef.current = window.setTimeout(() => {
          if (!readyRef.current) return;
          const n = paginationRef.current.segCount;
          segPagesRef.current = new Array(n).fill(0);
          try {
            localStorage.removeItem(pagesCacheKey(signatureRef.current));
          } catch {
            /* ignore */
          }
          resetForLayout();
        }, 80);
      },
      [resetForLayout]
    );

    // 选区拖动到页边时浏览器可能自己滚，把状态追回来
    useEffect(() => {
      const clip = clipRef.current;
      if (!clip) return;
      const onScroll = () => {
        if (syncingRef.current || !readyRef.current) return;
        const w = widthRef.current;
        if (w <= 0) return;
        // 窗口几何已变、重排还没落定：此时的 scrollLeft 不代表页 —— 等 resetForLayout
        const r = clip.getBoundingClientRect();
        if (Math.abs(r.width - w) > 0.5 || Math.abs(r.height - heightRef.current) > 0.5) return;
        const seg = segRef.current;
        const pages = segPagesRef.current[seg] || 1;
        const p = clamp(Math.round(clip.scrollLeft / w), 0, Math.max(0, pages - 1));
        if (p === pageInSegRef.current) return;
        pageInSegRef.current = p;
        lastTurnAtRef.current = performance.now();
        scheduleReport();
      };
      clip.addEventListener('scroll', onScroll, { passive: true });
      return () => clip.removeEventListener('scroll', onScroll);
    }, [scheduleReport]);

    // ── 跨段/段内跳转 ──

    const jumpToSegment = useCallback(
      (seg: number, target: PendingTarget, animate: boolean) => {
        const pg = paginationRef.current;
        const nextSeg = clamp(seg, 0, Math.max(0, pg.segCount - 1));
        if (!readyRef.current) {
          pendingRef.current = target;
          animateNextRef.current = animate;
          return;
        }
        if (nextSeg === segRef.current) {
          const flow = flowRef.current;
          const w = widthRef.current;
          const pages = segPagesRef.current[nextSeg] || 1;
          let page = 0;
          if (target.kind === 'block') {
            page = (flow && pageForAnchor(flow, target.blockId, target.offset, w, pages)) ?? 0;
          } else if (target.kind === 'page') {
            page = target.page ?? 0;
          } else {
            page = pages - 1;
          }
          applyPage(page, animate);
          if (target.breathe) breathe(target.blockId, target.chapterId);
          return;
        }
        // 换段：撤掉旧段的临时列断，旧段页数（定相版式）作废按规范版式重量
        const ph = phaseRef.current;
        if (ph) {
          phaseRef.current = null;
          setPhase(null);
          if (segPagesRef.current[ph.seg] > 0) {
            segPagesRef.current[ph.seg] = 0;
            persistCounts();
          }
        }
        pendingRef.current = target;
        animateNextRef.current = animate;
        lastEmitRef.current = '';
        setRender((r) => ({ seg: nextSeg, epoch: r.epoch + 1 }));
      },
      [applyPage, breathe, persistCounts]
    );

    const next = useCallback(() => {
      const seg = segRef.current;
      if (!readyRef.current || seg < 0) return;
      const pages = segPagesRef.current[seg] || 1;
      if (pageInSegRef.current < pages - 1) {
        applyPage(pageInSegRef.current + 1, true);
      } else if (seg < paginationRef.current.segCount - 1) {
        jumpToSegment(seg + 1, { kind: 'page', page: 0 }, true);
      }
    }, [applyPage, jumpToSegment]);

    const prev = useCallback(() => {
      const seg = segRef.current;
      if (!readyRef.current || seg < 0) return;
      if (pageInSegRef.current > 0) {
        applyPage(pageInSegRef.current - 1, true);
      } else if (seg > 0) {
        jumpToSegment(seg - 1, { kind: 'end' }, true);
      }
    }, [applyPage, jumpToSegment]);

    const goToPage = useCallback(
      (page: number, animate = true) => {
        if (!readyRef.current) return;
        const pg = paginationRef.current;
        if (page <= 0) {
          jumpToSegment(0, { kind: 'page', page: 0, breathe: false }, animate);
          return;
        }
        const counts = segPagesRef.current;
        const allKnown = counts.length === pg.segCount && counts.every((n) => n > 0);
        if (allKnown) {
          const total = counts.reduce((s, n) => s + n, 0);
          const target = clamp(Math.round(page), 0, total - 1);
          let acc = 0;
          for (let i = 0; i < pg.segCount; i++) {
            if (target < acc + counts[i]) {
              jumpToSegment(i, { kind: 'page', page: target - acc }, animate);
              return;
            }
            acc += counts[i];
          }
        }
        if (page > 100000) {
          jumpToSegment(pg.segCount - 1, { kind: 'end' }, animate);
        }
      },
      [jumpToSegment]
    );

    const goToBlock = useCallback(
      (
        chapterId: string,
        blockId?: string,
        opts?: { breathe?: boolean; animate?: boolean; offset?: number }
      ) => {
        const pg = paginationRef.current;
        let seg: number | undefined = blockId ? pg.blockSeg.get(blockId) : undefined;
        let targetBlock = blockId;
        if (seg === undefined) {
          const cs = pg.chapterSeg.get(chapterId);
          if (cs !== undefined) {
            seg = cs;
            targetBlock = pg.segments[cs]?.firstBlockId;
          }
        }
        if (seg === undefined) {
          seg = 0;
          targetBlock = pg.segments[0]?.firstBlockId;
        }
        const target: PendingTarget = {
          kind: 'block',
          blockId: targetBlock,
          chapterId,
          offset: opts?.offset ?? 0,
          breathe: opts?.breathe,
        };
        if (!readyRef.current) {
          earlyJumpRef.current = { seg, target };
          return;
        }
        jumpToSegment(seg, target, opts?.animate ?? true);
      },
      [jumpToSegment]
    );

    useImperativeHandle(
      ref,
      () => ({
        next,
        prev,
        goToPage,
        goToBlock,
        getPosition: () => {
          const agg = aggregate(segRef.current, pageInSegRef.current);
          return { page: agg.page, total: agg.total };
        },
        isBlockOnPage: (blockId: string) => {
          const flow = flowRef.current;
          if (!flow || segRef.current < 0) return false;
          const seg = paginationRef.current.blockSeg.get(blockId);
          if (seg !== segRef.current) return false;
          return isBlockOnPageDom(flow, blockId, pageInSegRef.current, widthRef.current);
        },
        getBody: () => flowRef.current,
        relayout: () => resetForLayout(),
      }),
      [aggregate, goToBlock, goToPage, next, prev, resetForLayout]
    );

    // ── 滚轮 / 触控板翻页 ──

    useEffect(() => {
      const el = clipRef.current;
      if (!el) return;
      let acc = 0;
      let lastAt = 0;
      let lastFlip = 0;
      const onWheel = (e: WheelEvent) => {
        if (!enabledRef.current || e.ctrlKey) return;
        const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (!delta) return;
        let d = delta;
        if (e.deltaMode === 1) d *= 24;
        else if (e.deltaMode === 2) d *= el.clientHeight;
        e.preventDefault();
        const now = performance.now();
        if (now - lastAt > 200) acc = 0;
        lastAt = now;
        acc += d;
        if (Math.abs(acc) >= 28 && now - lastFlip > 130) {
          const dir = acc > 0 ? 1 : -1;
          acc = 0;
          lastFlip = now;
          if (dir > 0) next();
          else prev();
        }
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    }, [next, prev]);

    const activeSeg = render.seg >= 0 ? pagination.segments[render.seg] : null;
    const measureTarget = measureSeg != null ? pagination.segments[measureSeg] : null;
    const segContentProps = useMemo(
      () => ({
        book,
        rangesMap,
        markedBlockId,
        focusedBlockId,
        lensBlockId,
        onBlockClick,
        onNoteClick,
        onImageClick,
        onCharClick,
        totalChars,
        paged: true,
      }),
      [
        book,
        rangesMap,
        markedBlockId,
        focusedBlockId,
        lensBlockId,
        onBlockClick,
        onNoteClick,
        onImageClick,
        onCharClick,
        totalChars,
      ]
    );

    return (
      <div className="reader-paged" aria-label="正文">
        <div
          className={`reader-page-clip${ready ? ' is-ready' : ''}`}
          ref={clipRef}
          tabIndex={-1}
        >
          <div
            ref={flowRef}
            className="reader-page-flow reader-body"
            onLoadCapture={onFlowLoadCapture}
          >
            {activeSeg && <SegmentContent {...segContentProps} phase={phase} segment={activeSeg} />}
          </div>
        </div>

        {/* 离屏测量层：只用于量其它段的页数，不可见、不响应事件 */}
        <div className="reader-page-measure" aria-hidden="true">
          <div ref={measureFlowRef} className="reader-page-flow reader-body">
            {measureTarget && (
              <SegmentContent {...segContentProps} segment={measureTarget} />
            )}
          </div>
        </div>

        {/* 末页的「全书完」放在页面下留白里，不进入正文流，避免多出一张空白页 */}
        {ready && viewInfo.atEnd && (
          <div className="reader-the-end" aria-hidden="true">
            全书完 · 共 {(book.meta.totalChars / 10000).toFixed(1)} 万字
          </div>
        )}
      </div>
    );
  })
);
