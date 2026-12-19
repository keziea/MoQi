import { memo } from 'react';
import type { Block, Book, Chapter } from '@shared/models';
import type { NoteRangeInput } from '@/lib/anchor';
import type { Segment } from '@/lib/paginate';
import { Paragraph } from './Paragraph';

interface Props {
  book: Book;
  segment: Segment;
  rangesMap: Map<string, NoteRangeInput[]>;
  markedBlockId?: string | null;
  focusedBlockId?: string | null;
  lensBlockId?: string | null;
  onBlockClick: (block: Block, chapter: Chapter, rect: DOMRect) => void;
  onNoteClick: (noteId: string) => void;
  onImageClick: (src: string) => void;
  onCharClick?: (block: Block, e: React.MouseEvent) => void;
  totalChars: number;
  paged?: boolean;
}

/**
 * 单段正文：章标题 + 连续的块切片。
 * 分页、离屏测量、滚动虚拟化三处共用，保证渲染结果完全一致。
 */
export const SegmentContent = memo(function SegmentContent({
  book,
  segment,
  rangesMap,
  markedBlockId,
  focusedBlockId,
  lensBlockId,
  onBlockClick,
  onNoteClick,
  onImageClick,
  onCharClick,
  totalChars,
  paged = false,
}: Props) {
  const lastChapterIndex = book.chapters.length - 1;
  return (
    <>
      {segment.pieces.map((piece, pi) => {
        const ch = book.chapters[piece.chapterIndex];
        if (!ch) return null;
        const withSep = piece.withTitle && piece.level !== 1 && (segment.index > 0 || pi > 0);
        const isLastPiece =
          piece.chapterIndex === lastChapterIndex && piece.to >= ch.blocks.length && pi === segment.pieces.length - 1;
        const slice = piece.to > piece.from ? ch.blocks.slice(piece.from, piece.to) : [];
        return (
          <section
            key={`${piece.chapterId}:${piece.from}:${pi}`}
            className="chapter-block"
            data-chapter-id={ch.id}
            data-level={piece.withTitle ? ch.level : undefined}
            data-head={piece.withTitle ? '1' : '0'}
            data-sep={withSep ? '1' : undefined}
          >
            {piece.withTitle && (
              <h2
                className="chapter-title"
                id={`${ch.id}#title`}
                data-block-id={`${ch.id}#title`}
              >
                {ch.title}
              </h2>
            )}
            {slice.map((b) => (
              <Paragraph
                key={b.id}
                block={b}
                marked={markedBlockId === b.id}
                ranges={rangesMap.get(b.id) ?? []}
                focused={focusedBlockId === b.id}
                lens={lensBlockId === b.id}
                onCharClick={onCharClick}
                onClick={(block, rect) => onBlockClick(block, ch, rect)}
                onNoteClick={onNoteClick}
                onImageClick={onImageClick}
                paged={paged}
              />
            ))}
            {!paged && isLastPiece && (
              <div className="chapter-end">全书完 · 共 {(totalChars / 10000).toFixed(1)} 万字</div>
            )}
          </section>
        );
      })}
    </>
  );
});
