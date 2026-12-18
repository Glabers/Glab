import { useTranslation } from 'react-i18next'
import { currentLanguage } from '../i18n'

export function LanguageSwitcher() {
  const { t, i18n } = useTranslation()
  const next = currentLanguage() === 'he' ? 'en' : 'he'

  return (
    <button
      type="button"
      className="lang-switch"
      aria-label={t('language.switchLabel')}
      lang={next}
      onClick={() => void i18n.changeLanguage(next)}
    >
      {t('language.switchTo')}
    </button>
  )
}
