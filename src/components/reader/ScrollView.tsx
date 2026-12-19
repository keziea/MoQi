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
import type { Block, Book, Chapter, Settings } from '@shared/models';
import type { NoteRangeInput } from '@/lib/anchor';
import { estimateSegmentHeight, type PaginationModel } from '@/lib/paginate';
import { charRect, findTopAnchorScroll, type TopAnchor } from '@/lib/pageDom';
import { SegmentContent } from './SegmentContent';

export interface ScrollPositionInfo {
  chapterId: string;
  blockId: string;
  offset: number;
  /** 锚点字符顶部相对搜索线的偏移（≤ 0） */
  delta: number;
  ratio: number;
}

export interface ScrollHandle {
  goToBlock: (
    chapterId: string,
    blockId?: string,
    opts?: { breathe?: boolean; animate?: boolean; offset?: number }
  ) => void;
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
  initialChapterId?: string;
  blockChars: Map<string, number>;
  totalChars: number;
  onPositionChange: (info: ScrollPositionInfo) => void;
}

interface WindowState {
  start: number;
  end: number; // exclusive
  active: number;
}

interface PendingJump {
  seg: number;
  blockId?: string;
  chapterId?: string;
  offset: number;
  animate: boolean;
  breathe?: boolean;
  /** 打开书时的精确恢复：按 (blockId, offset) 对准搜索线 */
  restore?: boolean;
}

/** 阅读区搜索线：顶栏 52 + 上留白 76 附近的第一行 */
const SCROLL_SEARCH_Y = 116;

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/**
 * v0.10 分段虚拟滚动。
 * 只挂载当前段 ±1 段，上下用占位高度撑出整本书；已挂载段回写实测高度并补偿 scrollTop。
 */
export const ScrollView = memo(
  forwardRef<ScrollHandle, Props>(function ScrollView(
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
      initialChapterId,
      blockChars,
      totalChars,
      onPositionChange,
    },
    ref
  ) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const bodyRef = useRef<HTMLDivElement>(null);
    const segElsRef = useRef<Map<number, HTMLDivElement>>(new Map());

    const bookRef = useRef(book);
    const settingsRef = useRef(settings);
    const paginationRef = useRef(pagination);
    const onPosRef = useRef(onPositionChange);
    const blockCharsRef = useRef(blockChars);
    const totalCharsRef = useRef(totalChars);
    bookRef.current = book;
    settingsRef.current = settings;
    paginationRef.current = pagination;
    onPosRef.current = onPositionChange;
    blockCharsRef.current = blockChars;
    totalCharsRef.current = totalChars;

    const contentWidth = useCallback(() => {
      const s = settingsRef.current;
      const inner = Math.min(s.measure * s.fontSize, window.innerWidth);
      return Math.max(220, inner - 56);
    }, []);

    const makeEstimates = useCallback(() => {
      const pg = paginationRef.current;
      const cw = contentWidth();
      return pg.segments.map((seg) => estimateSegmentHeight(seg, settingsRef.current, cw));
    }, [contentWidth]);

    const initialActive = useCallback(() => {
      const pg = paginationRef.current;
      if (initialBlockId && pg.blockSeg.has(initialBlockId)) return pg.blockSeg.get(initialBlockId)!;
      if (initialChapterId && pg.chapterSeg.has(initialChapterId)) return pg.chapterSeg.get(initialChapterId)!;
      return 0;
    }, [initialBlockId, initialChapterId]);

    const heightsRef = useRef<number[]>([]);
    const buildPrefix = (h: number[]) => {
      const p = new Array(h.length + 1);
      p[0] = 0;
      for (let i = 0; i < h.length; i++) p[i + 1] = p[i] + h[i];
      return p;
    };
    if (heightsRef.current.length !== pagination.segCount) {
      heightsRef.current = makeEstimates();
    }
    const prefixRef = useRef<number[]>([]);
    if (prefixRef.current.length !== heightsRef.current.length + 1) {
      prefixRef.current = buildPrefix(heightsRef.current);
    }
    const rebuildPrefix = useCallback(() => {
      prefixRef.current = buildPrefix(heightsRef.current);
    }, []);

    const [win, setWin] = useState<WindowState>(() => {
      const active = initialActive();
      const n = pagination.segCount;
      return { start: Math.max(0, active - 1), end: Math.min(n, active + 2), active };
    });
    const winRef = useRef(win);
    winRef.current = win;
    const [tick, setTick] = useState(0);
    const [jumpNonce, setJumpNonce] = useState(0);

    const pendingJumpRef = useRef<PendingJump | null>(null);
    const initJumpRef = useRef(false);
    if (!initJumpRef.current) {
      initJumpRef.current = true;
      const seg = initialActive();
      const blockId =
        initialBlockId && pagination.blockSeg.has(initialBlockId)
          ? initialBlockId
          : pagination.segments[seg]?.firstBlockId;
      pendingJumpRef.current = {
        seg,
        blockId,
        chapterId: initialChapterId,
        offset: initialOffset ?? 0,
        animate: false,
        restore: true,
      };
    }

    const topSpacerRef = useRef(0);
    const anchorRef = useRef<TopAnchor | null>(null);
    const lastEmitRef = useRef('');
    const lastEmitAtRef = useRef(0);
    const scrollRafRef = useRef(0);
    const idleTimerRef = useRef(0);
    const roRef = useRef<ResizeObserver | null>(null);
    const mountedRef = useRef(true);

    const emitPosition = useCallback((info: ScrollPositionInfo, force = false) => {
      const sig = `${info.chapterId}|${info.blockId}|${info.offset}|${Math.round(info.delta)}`;
      const now = performance.now();
      if (!force && sig === lastEmitRef.current) return;
      if (!force && now - lastEmitAtRef.current < 90) return;
      lastEmitRef.current = sig;
      lastEmitAtRef.current = now;
      onPosRef.current(info);
    }, []);

    /** 从当前 DOM 求视口顶上方的锚点 */
    const readAnchor = useCallback((): { anchor: TopAnchor; delta: number; ratio: number } | null => {
      const container = scrollRef.current;
      const body = bodyRef.current;
      if (!container || !body) return null;
      const cr = container.getBoundingClientRect();
      const y = cr.top + SCROLL_SEARCH_Y;
      const hit = findTopAnchorScroll(body, y);
      if (!hit) return null;
      const base = blockCharsRef.current.get(hit.anchor.blockId);
      let ratio: number;
      if (base !== undefined && totalCharsRef.current > 0) {
        ratio = clamp((base + hit.anchor.offset) / totalCharsRef.current, 0, 1);
      } else {
        const pg = paginationRef.current;
        const segIdx = pg.blockSeg.get(hit.anchor.blockId) ?? 0;
        const charsBefore = pg.segments.slice(0, segIdx).reduce((s, x) => s + x.chars, 0);
        ratio = totalCharsRef.current > 0 ? clamp(charsBefore / totalCharsRef.current, 0, 1) : 0;
      }
      const delta = clamp(hit.rect.top - y, -200, 0);
      return { anchor: hit.anchor, delta, ratio };
    }, []);

    const reportPosition = useCallback(
      (force = false) => {
        const got = readAnchor();
        if (!got) return;
        anchorRef.current = got.anchor;
        emitPosition(
          {
            chapterId: got.anchor.chapterId,
            blockId: got.anchor.blockId,
            offset: got.anchor.offset,
            delta: got.delta,
            ratio: got.ratio,
          },
          force
        );
      },
      [emitPosition, readAnchor]
    );

    const findSegByScroll = useCallback((st: number): number => {
      const p = prefixRef.current;
      const n = p.length - 1;
      if (n <= 0) return 0;
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (p[mid + 1] <= st + 1) lo = mid + 1;
        else hi = mid;
      }
      return clamp(lo, 0, n - 1);
    }, []);

    // 量已挂载段的高度；高度变化时补偿 scrollTop，再处理待跳转
    const measureAndSettle = useCallback(() => {
      const container = scrollRef.current;
      const body = bodyRef.current;
      if (!container || !body) return;
      const w = winRef.current;
      const h = heightsRef.current;
      let changed = false;
      for (let i = w.start; i < w.end; i++) {
        const el = segElsRef.current.get(i);
        if (!el) continue;
        const measured = Math.round(el.getBoundingClientRect().height);
        if (measured > 0 && Math.abs(measured - h[i]) > 1) {
          h[i] = measured;
          changed = true;
        }
      }
      rebuildPrefix();
      const newTop = prefixRef.current[w.start] ?? 0;
      const deltaTop = newTop - topSpacerRef.current;
      if (changed || deltaTop !== 0) {
        if (deltaTop !== 0) container.scrollTop += deltaTop;
        topSpacerRef.current = newTop;
        if (changed) setTick((t) => t + 1);
      }
      // 待跳转（恢复/目录/搜索/换字号）
      const pending = pendingJumpRef.current;
      if (pending) {
        const el =
          (pending.blockId ? (document.getElementById(pending.blockId) as HTMLElement | null) : null) ??
          (pending.chapterId
            ? (document.getElementById(`ch-${pending.chapterId}`) as HTMLElement | null)
            : null);
        if (el && body.contains(el)) {
          pendingJumpRef.current = null;
          const cr = container.getBoundingClientRect();
          let topOfAnchor: number;
          if (pending.offset > 0) {
            const r = charRect(el, pending.offset);
            topOfAnchor = r ? r.top : el.getBoundingClientRect().top;
          } else {
            topOfAnchor = el.getBoundingClientRect().top;
          }
          const docTop = topOfAnchor - cr.top + container.scrollTop;
          const targetST = Math.max(0, docTop - SCROLL_SEARCH_Y);
          const maxST = Math.max(0, container.scrollHeight - container.clientHeight);
          const finalST = clamp(targetST, 0, maxST);
          if (pending.animate) {
            container.scrollTo({ top: finalST, behavior: 'smooth' });
          } else {
            container.scrollTop = finalST;
          }
          if (pending.breathe) {
            el.classList.remove('breathe');
            void el.offsetWidth;
            el.classList.add('breathe');
            window.setTimeout(() => el.classList.remove('breathe'), 1700);
          }
          // 平滑滚动时锚点稍后由 scroll 事件接管；立即恢复则马上汇报
          if (!pending.animate) {
            const got = readAnchor();
            if (got) {
              anchorRef.current = got.anchor;
              emitPosition(
                {
                  chapterId: got.anchor.chapterId,
                  blockId: got.anchor.blockId,
                  offset: got.anchor.offset,
                  delta: got.delta,
                  ratio: got.ratio,
                },
                true
              );
            }
          }
        }
      }
    }, [emitPosition, readAnchor, rebuildPrefix]);

    useLayoutEffect(() => {
      measureAndSettle();
      // DOM 内容变化（切段/重排）后都需要重新量
    });

    // 段内图片加载完成 → 重新量高度
    const onLoadCapture = useCallback(
      (e: React.SyntheticEvent) => {
        const t = e.target as HTMLElement | null;
        if (t && t.tagName === 'IMG') window.setTimeout(() => measureAndSettle(), 60);
      },
      [measureAndSettle]
    );

    // 滚动：rAF 节流；跨段切窗口；汇报位置
    const onScroll = useCallback(() => {
      if (scrollRafRef.current) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = 0;
        const container = scrollRef.current;
        if (!container) return;
        const st = container.scrollTop;
        const w = winRef.current;
        const seg = findSegByScroll(st);
        if (seg !== w.active) {
          const n = paginationRef.current.segCount;
          const nextWin = {
            start: Math.max(0, seg - 1),
            end: Math.min(n, seg + 2),
            active: seg,
          };
          winRef.current = nextWin;
          setWin((prev) =>
            prev.start === nextWin.start && prev.end === nextWin.end && prev.active === nextWin.active
              ? prev
              : nextWin
          );
        }
        reportPosition(false);
        // 滚动停下后强制汇报一次，确保关闭前位置是最新的
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current) reportPosition(true);
        }, 140);
      });
    }, [findSegByScroll, reportPosition]);

    // 字号/设置变化：按当前锚点重排
    const relayout = useCallback(() => {
      const anchor = anchorRef.current ?? readAnchor()?.anchor ?? null;
      const n = paginationRef.current.segCount;
      heightsRef.current = makeEstimates();
      rebuildPrefix();
      topSpacerRef.current = 0;
      if (anchor && paginationRef.current.blockSeg.has(anchor.blockId)) {
        const seg = paginationRef.current.blockSeg.get(anchor.blockId)!;
        pendingJumpRef.current = {
          seg,
          blockId: anchor.blockId,
          chapterId: anchor.chapterId,
          offset: anchor.offset,
          animate: false,
          restore: true,
        };
        const nextWin = { start: Math.max(0, seg - 1), end: Math.min(n, seg + 2), active: seg };
        winRef.current = nextWin;
        setWin(nextWin);
      } else {
        setTick((t) => t + 1);
      }
      setJumpNonce((v) => v + 1);
    }, [makeEstimates, readAnchor, rebuildPrefix]);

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
    useEffect(() => {
      if (prevTypoRef.current === typoKey) return;
      prevTypoRef.current = typoKey;
      relayout();
    }, [typoKey, relayout]);

    // 窗口尺寸变化：按锚点重排
    useEffect(() => {
      const container = scrollRef.current;
      if (!container) return;
      let lastW = container.clientWidth;
      let timer = 0;
      const ro = new ResizeObserver(() => {
        const w = container.clientWidth;
        if (Math.abs(w - lastW) < 1) return;
        lastW = w;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => relayout(), 160);
      });
      ro.observe(container);
      roRef.current = ro;
      return () => {
        ro.disconnect();
        window.clearTimeout(timer);
      };
    }, [relayout]);

    // 反向跳转 / 搜索 / 目录：由 Reader 调 goToBlock
    const goToBlock = useCallback(
      (chapterId: string, blockId?: string, opts?: { breathe?: boolean; animate?: boolean; offset?: number }) => {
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
        const n = pg.segCount;
        const nextWin = { start: Math.max(0, seg - 1), end: Math.min(n, seg + 2), active: seg };
        pendingJumpRef.current = {
          seg,
          blockId: targetBlock,
          chapterId,
          offset: opts?.offset ?? 0,
          animate: opts?.animate ?? true,
          breathe: opts?.breathe,
        };
        winRef.current = nextWin;
        setWin(nextWin);
        setJumpNonce((v) => v + 1);
      },
      []
    );

    useImperativeHandle(
      ref,
      () => ({
        goToBlock,
        getBody: () => bodyRef.current,
        relayout,
      }),
      [goToBlock, relayout]
    );

    useEffect(
      () => () => {
        mountedRef.current = false;
        cancelAnimationFrame(scrollRafRef.current);
        window.clearTimeout(idleTimerRef.current);
      },
      []
    );

    const heights = heightsRef.current;
    const topSpacer = prefixRef.current[win.start] ?? 0;
    const bottomSpacer = (prefixRef.current[heights.length] ?? 0) - (prefixRef.current[win.end] ?? 0);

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
        paged: false,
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

    const rendered: number[] = [];
    for (let i = win.start; i < win.end; i++) rendered.push(i);

    const isContinuation = (i: number) => {
      if (i <= 0) return false;
      const prev = pagination.segments[i - 1];
      const cur = pagination.segments[i];
      const prevLast = prev?.pieces[prev.pieces.length - 1];
      const curFirst = cur?.pieces[0];
      if (!prevLast || !curFirst) return false;
      return (
        prevLast.chapterIndex === curFirst.chapterIndex &&
        curFirst.from === prevLast.to &&
        !curFirst.withTitle
      );
    };

    return (
      <div ref={scrollRef} className="reader-scroll" onScroll={onScroll} tabIndex={-1}>
        <div className="reader-inner">
          <div ref={bodyRef} className={`reader-body fade-in${settings.indent ? '' : ' no-indent'}`} onLoadCapture={onLoadCapture}>
            <div aria-hidden style={{ height: Math.max(0, topSpacer), pointerEvents: 'none' }} />
            {rendered.map((i) => (
              <div
                key={i}
                className="reader-seg"
                data-cont={isContinuation(i) ? '1' : '0'}
                ref={(el) => {
                  if (el) segElsRef.current.set(i, el);
                  else segElsRef.current.delete(i);
                }}
              >
                <SegmentContent {...segContentProps} segment={pagination.segments[i]} />
              </div>
            ))}
            <div aria-hidden style={{ height: Math.max(0, bottomSpacer), pointerEvents: 'none' }} />
          </div>
        </div>
      </div>
    );
  })
);
