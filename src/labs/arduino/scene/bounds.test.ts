import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Sprite } from 'three'
import { describe, expect, it } from 'vitest'
import { partBox } from './bounds'

describe('partBox', () => {
  it('measures a freshly built, moved part with nested groups where it stands', () => {
    const part = new Group()
    const dial = new Group()
    dial.position.set(0, 0.5, 0)
    dial.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()))
    part.add(dial)
    part.position.set(5, 0, -2)
    const box = partBox(part, 0)
    expect(box.min.x).toBeCloseTo(4.5)
    expect(box.max.x).toBeCloseTo(5.5)
    expect(box.min.y).toBeCloseTo(0)
    expect(box.max.y).toBeCloseTo(1)
    expect(box.min.z).toBeCloseTo(-2.5)
  })

  it('leaves sprites out and adds the padding', () => {
    const part = new Group()
    part.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()))
    const glow = new Sprite()
    glow.scale.set(10, 10, 1)
    part.add(glow)
    const box = partBox(part, 0.1)
    expect(box.max.x).toBeCloseTo(0.6)
    expect(box.min.y).toBeCloseTo(-0.6)
  })
})
