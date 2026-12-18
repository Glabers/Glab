import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet } from 'react-router'
import { LanguageSwitcher } from './LanguageSwitcher'
import { LABS } from './labs'
import './AppShell.css'

export function AppShell() {
  const { t } = useTranslation()

  return (
    <div className="shell">
      <header className="shell-header">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">⚡</span>
          <div className="brand-text">
            <h1>{t('app.name')}</h1>
            <p>{t('app.tagline')}</p>
          </div>
        </div>
        <LanguageSwitcher />
      </header>

      <nav className="lab-tabs" aria-label={t('nav.label')}>
        {LABS.map(({ id, icon }) => (
          <NavLink key={id} to={`/${id}`} className="lab-tab">
            <span aria-hidden="true">{icon}</span>
            <span className="lab-tab-label">{t(`labs.${id}`)}</span>
          </NavLink>
        ))}
      </nav>

      <main className="shell-main">
        <Suspense fallback={<p className="shell-loading">{t('app.loading')}</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}
