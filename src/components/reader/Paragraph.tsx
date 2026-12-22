import { memo, type ReactNode } from 'react';
import type { Block } from '@shared/models';
import { buildSegments, type NoteRangeInput } from '@/lib/anchor';

interface Props {
  block: Block;
  marked: boolean;
  ranges: NoteRangeInput[];
  onClick?: (block: Block, rect: DOMRect) => void;
  onNoteClick?: (noteId: string) => void;
  onImageClick?: (src: string) => void;
  /** 这一段正被页面操作坞选中 */
  focused?: boolean;
  /** 查字模式：点字而不是点段 */
  lens?: boolean;
  onCharClick?: (block: Block, e: React.MouseEvent) => void;
  paged?: boolean;
  /**
   * 锚点定相：把段内第 breakAt 个字符那一行顶成新页第一行（见 docs/05 §2.3）。
   * 0 = 段首（块级 break-before: column）；0 < breakAt < 段长 = 段内零高列断。
   */
  breakAt?: number;
}

const TAGS: Record<string, keyof JSX.IntrinsicElements> = {
  p: 'p',
  h1: 'h2',
  h2: 'h2',
  h3: 'h3',
  h4: 'h4',
  h5: 'h4',
  quote: 'p',
  caption: 'p',
  list: 'p',
};

const CLASSES: Record<string, string> = {
  p: 'blk blk-p',
  h1: 'blk blk-h2',
  h2: 'blk blk-h2',
  h3: 'blk blk-h3',
  h4: 'blk blk-h4',
  h5: 'blk blk-h4',
  quote: 'blk blk-quote',
  caption: 'blk blk-caption',
  list: 'blk blk-list',
  code: 'blk blk-quote',
};

export const Paragraph = memo(function Paragraph({
  block,
  marked,
  ranges,
  onClick,
  onNoteClick,
  onImageClick,
  focused = false,
  lens = false,
  onCharClick,
  paged = false,
  breakAt,
}: Props) {
  if (block.type === 'hr') {
    return <div className="blk-hr" role="separator" />;
  }

  if (block.type === 'img') {
    return (
      <figure
        id={block.id}
        data-block-id={block.id}
        data-phase-break={breakAt === 0 ? '1' : undefined}
        className="blk-img"
        style={{ marginBottom: 'var(--reader-para-gap)' }}
      >
        {block.src ? (
          <img
            src={block.src}
            alt={block.alt ?? ''}
            loading={paged ? 'eager' : 'lazy'}
            draggable={false}
            onClick={() => onImageClick?.(block.src!)}
          />
        ) : (
          <div className="img-placeholder">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="3.2" y="5" width="17.6" height="14" rx="2" />
              <circle cx="8.6" cy="10" r="1.5" />
              <path d="m4.4 17.6 4.6-4.6 3.6 3.6 3-3 4.2 4.2" />
            </svg>
            <span>插图</span>
          </div>
        )}
      </figure>
    );
  }

  const segments = buildSegments(block.html, block.text, ranges);
  const Tag = (TAGS[block.type] ?? 'p') as keyof JSX.IntrinsicElements;
  const cls = CLASSES[block.type] ?? 'blk blk-p';

  const renderPiece = (seg: (typeof segments)[number], text: string, key: string): ReactNode => {
    let node: ReactNode = text;
    if (seg.em) node = <em>{node}</em>;
    if (seg.strong) node = <strong>{node}</strong>;

    for (const n of seg.notes) {
      const inner = node;
      node = (
        <span
          className="hl"
          data-color={n.color}
          data-kind={n.kind ?? 'selection'}
          data-note-id={n.id}
          onClick={(e) => {
            // 查字模式下，高亮上的字也要能查；冒泡交给段落处理
            if (lens) return;
            e.stopPropagation();
            onNoteClick?.(n.id);
          }}
        >
          {inner}
        </span>
      );
    }
    return <span key={key}>{node}</span>;
  };

  // 锚点定相：breakAt 落在段中（0 < breakAt < 段长）→ 在那里插一个零高列断；
  // breakAt === 0 → 块级 break-before（保留首行缩进）；越界 → 不做。
  const totalText = segments.reduce((n, s) => n + s.text.length, 0);
  const cut = breakAt != null && breakAt > 0 && breakAt < totalText ? Math.floor(breakAt) : -1;
  const content: ReactNode[] = [];
  if (cut < 0) {
    segments.forEach((seg, i) => content.push(renderPiece(seg, seg.text, String(i))));
  } else {
    let cursor = 0;
    let placed = false;
    segments.forEach((seg, i) => {
      const start = cursor;
      const end = start + seg.text.length;
      cursor = end;
      if (!placed && cut <= start) {
        content.push(<span key="phase-break" className="phase-break" aria-hidden />);
        placed = true;
      }
      if (!placed && cut > start && cut < end) {
        const at = cut - start;
        content.push(renderPiece(seg, seg.text.slice(0, at), `${i}a`));
        content.push(<span key="phase-break" className="phase-break" aria-hidden />);
        content.push(renderPiece(seg, seg.text.slice(at), `${i}b`));
        placed = true;
        return;
      }
      content.push(renderPiece(seg, seg.text, String(i)));
    });
    if (!placed) content.push(<span key="phase-break" className="phase-break" aria-hidden />);
  }

  return (
    <Tag
      id={block.id}
      data-block-id={block.id}
      data-phase-break={breakAt === 0 ? '1' : undefined}
      className={`${cls}${marked ? ' marked' : ''}${focused ? ' blk-focus' : ''}${lens ? ' blk-lens' : ''}`}
      onClick={(e: React.MouseEvent) => {
        // 高亮内部点击已 stopPropagation
        if (lens) {
          onCharClick?.(block, e);
          return;
        }
        onClick?.(block, (e.currentTarget as HTMLElement).getBoundingClientRect());
      }}
    >
      {content}
      {marked && (
        <>
          <span className="mark-bar" aria-hidden />
          <svg className="mark-pin" viewBox="0 0 13 17" fill="currentColor" aria-hidden>
            <path d="M1 1.7A1.7 1.7 0 0 1 2.7 0h7.6A1.7 1.7 0 0 1 12 1.7V17L6.5 13.1 1 17V1.7Z" />
          </svg>
        </>
      )}
      {marked && <span className="sr-only">已标记为读到此处</span>}
    </Tag>
  );
});
