import { BookOpen, CloudCheck, Gift, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useCopy } from '@/shared/lib/i18n';
import {
  useGoogleLoginAvailable,
  useLocalLoginAvailable,
} from '@/shared/lib/session-events';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { Notice } from '@/shared/ui/notice';
import { guestLoginCopy } from '../config/guest-login-copy';
import { GoogleLoginButton } from './google-login';

const benefits = [
  [Gift, 'gift', 'first'],
  [CloudCheck, 'save', 'drafts'],
  [BookOpen, 'continue', 'chapters'],
] as const;

export function GuestLoginDialog({
  open,
  onOpenChange,
  title,
  warning,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  warning?: string;
}) {
  const t = useCopy(guestLoginCopy);
  const google = useGoogleLoginAvailable();
  const local = useLocalLoginAvailable();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={title}
        leading={<Sparkles aria-hidden className="size-5" />}
      >
        <div className="space-y-4">
          {benefits.map(([Icon, name, detail]) => (
            <div key={name} className="flex items-start gap-3">
              <span className="rounded-full bg-muted p-2">
                <Icon aria-hidden className="size-5" />
              </span>
              <div>
                <p className="font-medium">{t(name)}</p>
                <p className="text-sm text-muted-foreground">{t(detail)}</p>
              </div>
            </div>
          ))}
          {warning && (
            <p className="rounded-lg bg-muted p-3 text-sm">{warning}</p>
          )}
        </div>
        <div className="flex flex-col gap-2">
          {google ? (
            <GoogleLoginButton />
          ) : local ? (
            <Link href="/dev/login/" className={buttonVariants()}>
              {t('login')}
            </Link>
          ) : (
            <Notice>{t('offline')}</Notice>
          )}
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('notNow')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
