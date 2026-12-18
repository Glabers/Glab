import { useTranslation } from 'react-i18next'
import type { LabId } from './labs'

export function LabPlaceholder({ lab }: { lab: LabId }) {
  const { t } = useTranslation()

  return (
    <section className="lab-placeholder" aria-labelledby={`lab-${lab}-title`}>
      <h2 id={`lab-${lab}-title`}>{t(`labs.${lab}`)}</h2>
      <p>{t('placeholder.comingSoon')}</p>
    </section>
  )
}
