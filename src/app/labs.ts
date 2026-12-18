import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

export type LabId = 'analog' | 'digital' | 'control' | 'arduino' | 'plc'

export interface LabEntry {
  id: LabId
  icon: string
  Page: LazyExoticComponent<ComponentType>
}

export const LABS: readonly LabEntry[] = [
  { id: 'analog', icon: '⚡', Page: lazy(() => import('../labs/analog')) },
  { id: 'digital', icon: '🔢', Page: lazy(() => import('../labs/digital')) },
  { id: 'control', icon: '🎛️', Page: lazy(() => import('../labs/control')) },
  { id: 'arduino', icon: '🧊', Page: lazy(() => import('../labs/arduino')) },
  { id: 'plc', icon: '🏭', Page: lazy(() => import('../labs/plc')) },
]

export const DEFAULT_LAB: LabId = 'analog'
