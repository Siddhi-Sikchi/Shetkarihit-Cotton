import { useI18n } from '@/i18n';

export default function Splash() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 text-center" role="status" aria-live="polite">
      <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-[28px] bg-[#143D24] shadow-lg">
        <img src="/icon-192.png" alt="" className="h-16 w-16" />
      </div>
      <p className="text-body font-medium text-ink-muted">{t('app.welcomeTo')}</p>
      <h1 className="mt-1 text-display text-leaf">{t('app.name')}</h1>
      <p className="mt-3 text-body text-ink-muted">{t('app.tagline')}</p>
      <div className="mt-8 h-1 w-24 overflow-hidden rounded-pill bg-raised" aria-hidden="true">
        <div className="h-full w-1/3 animate-pulse rounded-pill bg-leaf" />
      </div>
    </div>
  );
}
