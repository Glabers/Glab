import { describe, expect, it } from 'vitest'
import { holeAt, holePos, panTarget } from './geometry'

/** Camera position for a yaw, as the scene computes it (pitch does not matter for the ground direction). */
const cameraDir = (yaw: number) => ({ x: Math.sin(yaw), z: Math.cos(yaw) })

describe('camera pan', () => {
  it.each([0, Math.PI / 2, Math.PI, -2.4])('stays relative to the view after rotating (yaw %f)', (yaw) => {
    const from = { x: 0, z: 0 }
    // Screen right as seen from the camera at this yaw.
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }
    const toCamera = cameraDir(yaw)
    const dragRight = panTarget(from, yaw, 14.5, 100, 0)
    // The target moves against screen-right (so the bench follows the pointer), and not toward or away from the camera.
    expect(dragRight.x * right.x + dragRight.z * right.z).toBeLessThan(0)
    expect(Math.abs(dragRight.x * toCamera.x + dragRight.z * toCamera.z)).toBeLessThan(1e-9)
    const dragDown = panTarget(from, yaw, 14.5, 0, 100)
    // Dragging down moves the target away from the camera.
    expect(dragDown.x * toCamera.x + dragDown.z * toCamera.z).toBeLessThan(0)
  })
})

describe('hole picking', () => {
  it('finds the nearest hole and nothing between rows', () => {
    const p = holePos(7, 'c')
    expect(holeAt(p.x + 0.05, p.z - 0.05)).toEqual({ col: 7, row: 'c' })
    expect(holeAt(holePos(7, 'e').x, 0)).toBeNull()
  })
})
