import { useCopy } from '@/shared/lib/i18n';
import { Faq } from '@/shared/ui/faq';

import { kitCopy } from '../config/messages';
import { PreviewSection } from './preview-section';

export function FaqPreview() {
  const t = useCopy(kitCopy);
  const short = (
    <Faq.Item
      value="read"
      question={t('faqRead')}
      answer={t('faqReadAnswer')}
    />
  );
  const long = (
    <Faq.Item
      value="balance"
      question={t('faqBalance')}
      answer={t('faqBalanceAnswer')}
    />
  );
  return (
    <PreviewSection id="faq" title={t('faq')} description={t('faqHint')}>
      <div className="max-w-[736px] bg-surface">
        <Faq.Root defaultValue={['read']}>
          <div className="[&>div]:border-t [&>div]:border-border [&>div]:py-5">
            {short}
            {long}
          </div>
        </Faq.Root>
      </div>
      <div className="flex flex-wrap gap-8">
        <div className="w-full max-w-[350px]">
          <Faq.Root multiple>
            <div className="flex flex-col gap-6">
              {short}
              {long}
            </div>
          </Faq.Root>
        </div>
        <div className="w-full max-w-[220px]">
          <Faq.Root defaultValue={['balance']}>{long}</Faq.Root>
        </div>
      </div>
    </PreviewSection>
  );
}
