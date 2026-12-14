import { buildCommit } from '@/shared/config';
import { responseHeaders } from './unavailable-api';

// Это liveness frontend, не готовность API, БД или генерации.
export function health() {
  return Response.json(
    { ok: true, commit: buildCommit() },
    { headers: responseHeaders },
  );
}
