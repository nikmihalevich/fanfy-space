import { useEffect, useState } from 'react';
import { Check, Copy, AlertCircle } from 'lucide-react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { label, t } from '../config/labels';

export function Status({ status }: { status?: string }) {
  if (!status) return null;
  const negative = [
    'blocked',
    'failed',
    'withdrawn',
    'deleted',
    'purged',
  ].includes(status);
  return (
    <Badge
      variant={
        negative
          ? 'destructive'
          : ['active', 'succeeded', 'public'].includes(status)
            ? 'accent'
            : 'default'
      }
    >
      {status === 'failed' ? t('operationFailed') : label(status)}
    </Badge>
  );
}

export function useCopyId() {
  const [copied, setCopied] = useState('');
  const [result, setResult] = useState<'copied' | 'copyError'>();
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(undefined), 2000);
    return () => clearTimeout(timer);
  }, [result, copied]);
  async function copy(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setResult('copied');
    } catch {
      setResult('copyError');
    }
    setCopied(id);
  }
  return { copy, copied, result };
}

export function CopyId({ id }: { id: string }) {
  const feedback = useCopyId();
  return <CopyButton id={id} feedback={feedback} />;
}
export function CopyButton({
  id,
  feedback,
}: {
  id: string;
  feedback: ReturnType<typeof useCopyId>;
}) {
  const result = feedback.copied === id ? feedback.result : undefined;
  const Icon = result === 'copied' ? Check : result ? AlertCircle : Copy;
  return (
    <Button
      variant="ghost"
      className="size-11 shrink-0 px-0 text-muted-foreground hover:text-foreground"
      aria-label={`${t('copy')} ${id}`}
      title={t(result ?? 'copy')}
      onClick={() => void feedback.copy(id)}
    >
      <Icon
        aria-hidden
        size={16}
        className={result === 'copyError' ? 'text-destructive' : undefined}
      />
      <span role="status" className="sr-only">
        {result && t(result)}
      </span>
    </Button>
  );
}
