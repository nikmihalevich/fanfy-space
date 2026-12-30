import { useEffect, useRef } from 'react';
import { useCopy } from '@/shared/lib/i18n';
import { readerCopy } from '../config/messages';

export function ChapterText({ body }: { body: string }) {
  const t = useCopy(readerCopy);
  const text = useRef<HTMLDivElement>(null);
  const progress = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const chapter = text.current;
    const bar = progress.current;
    if (!chapter || !bar || typeof ResizeObserver === 'undefined') return;

    const update = () => {
      const { top, height } = chapter.getBoundingClientRect();
      const distance = Math.round(height - window.innerHeight);
      bar.hidden = distance <= 0;
      if (bar.hidden) return;
      const fraction = Math.min(1, Math.max(0, Math.round(-top) / distance));
      bar.style.transform = `scaleX(${fraction})`;
      bar.setAttribute('aria-valuenow', String(Math.floor(fraction * 100)));
    };

    const observer = new ResizeObserver(update);
    observer.observe(chapter);
    observer.observe(document.body);
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [body]);

  return (
    <div
      ref={text}
      className="text-lg leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-wrap"
    >
      <div
        ref={progress}
        hidden
        role="progressbar"
        aria-label={t('progress')}
        aria-valuenow={0}
        className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[3px] origin-left bg-accent-solid motion-safe:transition-transform motion-safe:duration-100 motion-safe:ease-out"
      />
      {body}
    </div>
  );
}
