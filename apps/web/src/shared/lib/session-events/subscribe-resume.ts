import { sessionChangeEvent } from './session-events';

export function subscribeResume(resume: () => void, restore = resume) {
  // Одно переключение вкладки может дать несколько событий до первого кадра.
  let frame: number | undefined;
  function reset() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }
  function focus() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(reset);
    resume();
  }
  function visibility() {
    if (document.hidden) reset();
    else focus();
  }
  function show(event: PageTransitionEvent) {
    // Обычный pageshow после загрузки уже покрыт начальным запросом.
    if (event.persisted === false) return;
    if (restore === resume) return focus();
    reset();
    frame = requestAnimationFrame(reset);
    restore();
  }
  window.addEventListener('blur', reset);
  window.addEventListener('pagehide', reset);
  window.addEventListener('focus', focus);
  window.addEventListener('pageshow', show);
  document.addEventListener('visibilitychange', visibility);
  return () => {
    reset();
    window.removeEventListener('blur', reset);
    window.removeEventListener('pagehide', reset);
    window.removeEventListener('focus', focus);
    window.removeEventListener('pageshow', show);
    document.removeEventListener('visibilitychange', visibility);
  };
}

export function subscribeAccessCheck(check: () => void, resume = check) {
  const unsubscribe = subscribeResume(resume, check);
  // Смена сессии всегда прерывает текущую проверку, даже в том же кадре.
  const channel =
    typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(sessionChangeEvent)
      : null;
  if (channel) channel.onmessage = check;
  window.addEventListener(sessionChangeEvent, check);
  return () => {
    unsubscribe();
    channel?.close();
    window.removeEventListener(sessionChangeEvent, check);
  };
}
