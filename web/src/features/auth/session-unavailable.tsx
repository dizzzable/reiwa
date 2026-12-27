import { useTranslation } from 'react-i18next'
import { LoadErrorCard } from '@/components/ui/load-error-card'
import { reloadPage } from './leave-page'

/** Retain this exact route and retry with a fresh query cache and account gates. */
export function SessionUnavailable() {
  const { t } = useTranslation()
  return (
    <main className="flex h-dvh items-center justify-center overflow-y-auto bg-(--brand-bg-primary) px-5">
      <LoadErrorCard
        className="max-w-sm"
        title={t('readFailure.session')}
        body={t('readFailure.sessionHint')}
        retryLabel={t('common.retry')}
        onRetry={reloadPage}
      />
    </main>
  )
}
