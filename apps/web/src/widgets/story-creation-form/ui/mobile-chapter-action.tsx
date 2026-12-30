import { ArrowDown, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { formCopy } from '../config/messages';

export function MobileChapterAction({
  input,
  guest = false,
}: {
  input: CreationInput;
  guest?: boolean;
}) {
  const t = useCopy(formCopy);
  const anchor = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<number | null>(null);
  const ready = Boolean(
    input.title.trim() && input.fandom.trim() && input.world.trim(),
  );

  useEffect(() => {
    const target = anchor.current;
    if (!ready || !target || !window.matchMedia) return;
    const mobile = window.matchMedia('(width < 48rem) and (height >= 26rem)');
    const form = target.closest('form');
    const nav = document.getElementById('workspace-links');
    const viewport = window.visualViewport;
    const update = () => {
      if (!mobile.matches) return setOffset(null);
      // Экранная клавиатура уменьшает видимую область, но фокус может
      // остаться в поле и после её закрытия.
      if (viewport && window.innerHeight - viewport.height > 100)
        return setOffset(null);
      const bottom =
        nav && getComputedStyle(nav).position === 'fixed'
          ? nav.offsetHeight
          : 0;
      const edge = window.innerHeight - bottom;
      // У автора ориентир — начало настроек, чтобы панель не закрывала их
      // даже на экранах, где подтверждение не помещается целиком.
      setOffset(target.getBoundingClientRect().bottom > edge ? bottom : null);
    };
    const observer = new ResizeObserver(update);
    if (nav) observer.observe(nav);
    if (form) observer.observe(form);
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
    };
  }, [ready]);

  const floating = ready && offset !== null;
  function review() {
    const panel = anchor.current?.closest('aside');
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }
  return (
    <div ref={anchor} className={guest ? 'max-md:min-h-12' : 'absolute'}>
      {(guest || floating) && (
        <div
          className={
            floating
              ? 'fixed inset-x-0 z-20 border-t border-border bg-background px-4 py-2 motion-safe:transition-opacity motion-safe:starting:opacity-0'
              : undefined
          }
          style={
            floating
              ? { bottom: offset || 'env(safe-area-inset-bottom)' }
              : undefined
          }
        >
          <Button
            type={guest ? 'submit' : 'button'}
            onClick={guest ? undefined : review}
            className="w-full max-md:min-h-12"
            leadingIcon={guest ? <Sparkles /> : <ArrowDown />}
          >
            {t(guest ? 'create' : 'review')}
          </Button>
        </div>
      )}
    </div>
  );
}
