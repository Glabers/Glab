import type { Tag } from './tags.ts'

export const PLANT_MODES = ['motor', 'tank', 'traffic', 'conveyor', 'stardelta'] as const
export type PlantMode = (typeof PLANT_MODES)[number]

export interface PlantState {
  /** Tank fill, 0-100 %. */
  tankLevel: number
  /** Motor shaft angle in radians (motor and star-delta). */
  motorAngle: number
  /** Box position along the conveyor, 0-100 %. */
  boxPos: number
}

export const initialPlant = (): PlantState => ({ tankLevel: 25, motorAngle: 0, boxPos: 0 })

export const TANK_FILL_RATE = 28
export const TANK_DRAIN_RATE = 11
export const TANK_LOW_LEVEL = 22
export const TANK_HIGH_LEVEL = 90
export const CONVEYOR_SPEED = 42
export const CONVEYOR_SENSOR_FROM = 44
export const CONVEYOR_SENSOR_TO = 60
export const MOTOR_SPEED = 7.5
export const STAR_SPEED = 4.5
export const DELTA_SPEED = 10

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export interface PlantStepResult {
  plant: PlantState
  /** Sensor inputs the plant drives this scan (only when auto sensors are on). */
  sensors: Partial<Record<Tag, boolean>>
}

/** Advance the plant by dt seconds from the outputs of the previous scan. */
export function stepPlant(
  mode: PlantMode,
  plant: PlantState,
  tags: Readonly<Record<Tag, boolean>>,
  dt: number,
  autoSensors: boolean,
): PlantStepResult {
  const next = { ...plant }
  const sensors: Partial<Record<Tag, boolean>> = {}
  switch (mode) {
    case 'tank':
      next.tankLevel = clamp(
        plant.tankLevel + (tags['Q0.0'] ? dt * TANK_FILL_RATE : -dt * TANK_DRAIN_RATE),
        0,
        100,
      )
      if (autoSensors) {
        sensors['I0.0'] = next.tankLevel > TANK_LOW_LEVEL
        sensors['I0.1'] = next.tankLevel >= TANK_HIGH_LEVEL
      }
      break
    case 'conveyor':
      if (tags['Q0.0']) {
        next.boxPos = (plant.boxPos + dt * CONVEYOR_SPEED) % 100
        if (autoSensors) {
          sensors['I0.0'] = next.boxPos >= CONVEYOR_SENSOR_FROM && next.boxPos <= CONVEYOR_SENSOR_TO
        }
      } else if (autoSensors) {
        sensors['I0.0'] = false
      }
      break
    case 'motor':
      if (tags['Q0.0']) next.motorAngle = plant.motorAngle + dt * MOTOR_SPEED
      break
    case 'stardelta': {
      const speed =
        tags['Q0.0'] && tags['Q0.2'] ? DELTA_SPEED : tags['Q0.0'] && tags['Q0.1'] ? STAR_SPEED : 0
      next.motorAngle = plant.motorAngle + dt * speed
      break
    }
    case 'traffic':
      break
  }
  return { plant: next, sensors }
}
