export const sessionChangeEvent = 'fanfy:session-changed';
export function notifySessionChange() {
  window.dispatchEvent(new Event(sessionChangeEvent));
  // В канал попадает только сигнал перепроверки, не аккаунт, cookie или CSRF.
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(sessionChangeEvent);
    channel.postMessage('refresh');
    channel.close();
  }
}
