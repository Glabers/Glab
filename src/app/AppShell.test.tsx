import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import i18n from '../i18n'
import { routes } from './routes'

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

afterEach(async () => {
  await i18n.changeLanguage('he')
})

describe('AppShell', () => {
  it('starts in Hebrew, right-to-left, on the analog lab', async () => {
    await i18n.changeLanguage('he')
    const router = renderAt('/')

    expect(await screen.findByRole('heading', { level: 2, name: 'מעגלים חשמליים' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/analog')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(document.documentElement).toHaveAttribute('lang', 'he')
  })

  it('switches to English left-to-right and back', async () => {
    await i18n.changeLanguage('he')
    renderAt('/analog')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'החלפת שפה לאנגלית' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Electrical circuits' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(document.documentElement).toHaveAttribute('lang', 'en')
    expect(localStorage.getItem('glab.lang')).toBe('en')

    await user.click(screen.getByRole('button', { name: 'Switch language to Hebrew' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'מעגלים חשמליים' })).toBeInTheDocument()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
  })

  it('shows a tab for each of the five labs and opens the one clicked', async () => {
    await i18n.changeLanguage('en')
    const router = renderAt('/analog')
    const user = userEvent.setup()

    const nav = await screen.findByRole('navigation', { name: 'Labs' })
    expect(nav.querySelectorAll('a')).toHaveLength(5)

    await user.click(screen.getByRole('link', { name: /PLC ladder/ }))
    expect(await screen.findByRole('heading', { level: 2, name: 'PLC ladder' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/plc')
  })

  it('redirects unknown paths to the default lab', async () => {
    const router = renderAt('/no-such-lab')
    await screen.findByRole('heading', { level: 2 })
    expect(router.state.location.pathname).toBe('/analog')
  })
})
