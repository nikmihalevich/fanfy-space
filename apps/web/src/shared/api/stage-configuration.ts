import { stageOrigins } from '@fanfy/api-contracts/stage';

export function readStageConfiguration() {
  if (
    process.env.NODE_ENV !== 'production' ||
    process.env.FNF_SERVER_MODE !== 'stage' ||
    process.env.FNF_DEV_LOGIN ||
    process.env.FNF_DEV_FIRST_CHAPTER ||
    process.env.FNF_SERVER_QA ||
    process.env.FNF_SEO_INDEXING === '1'
  )
    return null;
  return stageOrigins(
    process.env.FNF_AUTH_WEB_ORIGIN,
    process.env.FNF_INTERNAL_API_ORIGIN,
  );
}
