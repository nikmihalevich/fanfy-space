import { InfrastructureService } from '@fanfy/backend/infrastructure';
if (
  process.env.FNF_SERVER_QA !== '1' ||
  !process.send ||
  new URL(process.env.FNF_DATABASE_URL).pathname !== '/fanfy_next_qa'
)
  throw new Error('Только дочерний процесс QA');
const local = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (
    url !== 'https://polza.ai/api/v1/chat/completions' ||
    options.method !== 'POST' ||
    !options.headers.Authorization.startsWith('Bearer qa-')
  )
    throw new Error('Запрещённый адрес');
  return local(`http://127.0.0.1:${Number(process.env.QA_PORT)}/text`, {
    method: 'POST',
    redirect: 'error',
    signal: options.signal,
  });
};
// Барьер срабатывает после настоящего COMMIT и до возвращения управления процессору.
if (process.env.QA_STOP === 'claim') {
  const init = InfrastructureService.prototype.onModuleInit;
  InfrastructureService.prototype.onModuleInit = async function () {
    await init.call(this);
    const tx = this.database.$transaction.bind(this.database);
    this.database.$transaction = async (...args) => {
      const value = await tx(...args);
      if (value?.job?.id === process.env.QA_OPERATION) {
        process.send('claim');
        await new Promise(() => {});
      }
      return value;
    };
  };
}
