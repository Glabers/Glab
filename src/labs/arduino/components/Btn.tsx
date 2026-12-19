import type { ButtonHTMLAttributes } from 'react'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: string
  label: string
  tone?: 'emerald' | 'cyan' | 'amber' | 'rose' | 'purple'
}

/** Icon + label in the workspace button style; on phones the toolbar hides the label but keeps it as the name. */
export function Btn({ icon, label, tone, className, ...rest }: Props) {
  return (
    <button type="button" className={`ws-btn${tone ? ` ws-btn-${tone}` : ''}${className ? ` ${className}` : ''}`} {...rest}>
      <span aria-hidden="true">{icon}</span>
      <span className="ws-btn-label">{label}</span>
    </button>
  )
}
