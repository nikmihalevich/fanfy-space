const local = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const { hostname } = new URL(url instanceof Request ? url.url : url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname))
    throw new Error('В QA доступен только локальный HTTP');
  return local(url, options);
};
