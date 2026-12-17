import { buildCommit } from '@/shared/config';
import { responseHeaders } from './unavailable-api';
import { readStageConfiguration } from '@/shared/api/index.server';

// Это liveness frontend, не готовность API, БД или генерации.
export function health() {
  if (process.env.FNF_SERVER_MODE === 'stage' && !readStageConfiguration())
    return Response.json(
      { ok: false },
      { status: 503, headers: responseHeaders },
    );
  return Response.json(
    { ok: true, commit: buildCommit() },
    { headers: responseHeaders },
  );
}
