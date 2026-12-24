import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { rewriteCopy } from '../../config/rewrite-copy';
import type { CandidateDecisionModel } from '../../model/authoring/use-candidate-decision';

export function CandidateDecisionNotice({
  decision,
  settling,
  reload,
}: {
  decision: CandidateDecisionModel;
  settling: boolean;
  reload: () => void;
}) {
  const r = useCopy(rewriteCopy);
  if (decision.status === 'idle' && !settling) return null;
  return (
    <Notice role={decision.status === 'busy' || settling ? 'status' : 'alert'}>
      <p>
        {r(
          decision.status === 'busy' || settling
            ? 'deciding'
            : decision.status === 'storage'
              ? 'storage'
              : decision.status === 'conflict'
                ? 'decisionConflict'
                : 'decisionUnknown',
        )}
      </p>
      {decision.status === 'uncertain' && (
        <Button variant="outline" onClick={() => void decision.decide()}>
          {r(
            decision.pending?.choice === 'accept'
              ? 'confirmNew'
              : 'confirmCurrent',
          )}
        </Button>
      )}
      {decision.status === 'conflict' && (
        <Button variant="outline" onClick={reload}>
          {r('reload')}
        </Button>
      )}
    </Notice>
  );
}
