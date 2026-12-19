import { BufferGeometry, GridHelper, Material } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ArduinoScene, type SceneHandlers } from './ArduinoScene'

// No WebGL in jsdom: the renderer is a stand-in; everything else is real three.js.
const renderers = vi.hoisted(() => [] as { dispose: ReturnType<typeof vi.fn>; forceContextLoss: ReturnType<typeof vi.fn> }[])

vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>()
  class FakeRenderer {
    domElement = Object.assign(document.createElement('canvas'), { setPointerCapture() {} })
    capabilities = { getMaxAnisotropy: () => 1 }
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose = vi.fn()
    forceContextLoss = vi.fn()
    constructor() {
      renderers.push(this)
    }
  }
  return { ...three, WebGLRenderer: FakeRenderer }
})

function handlers(): SceneHandlers {
  return { onClick: vi.fn(), onHover: vi.fn(), onButton: vi.fn() }
}

function build() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const h = handlers()
  const scene = new ArduinoScene(host, h)
  const canvas = host.querySelector('canvas')!
  return { scene, h, canvas, host }
}

function press(canvas: HTMLCanvasElement, button: number, opts: PointerEventInit = {}) {
  const init = { pointerId: 1, button, clientX: 50, clientY: 50, pointerType: 'mouse', bubbles: true, ...opts }
  canvas.dispatchEvent(new PointerEvent('pointerdown', init))
  canvas.dispatchEvent(new PointerEvent('pointerup', init))
}

afterEach(() => {
  document.body.innerHTML = ''
  renderers.length = 0
  vi.restoreAllMocks()
})

describe('ArduinoScene clicks', () => {
  it('a left click without dragging is a click', () => {
    const { scene, h, canvas } = build()
    press(canvas, 0)
    expect(h.onClick).toHaveBeenCalledTimes(1)
    scene.dispose()
  })

  it('a right or middle click without dragging selects nothing', () => {
    const { scene, h, canvas } = build()
    press(canvas, 2)
    press(canvas, 1)
    expect(h.onClick).not.toHaveBeenCalled()
    scene.dispose()
  })
})

describe('ArduinoScene dispose', () => {
  it('frees the floor grid and drops the WebGL context', () => {
    const geo = vi.spyOn(BufferGeometry.prototype, 'dispose')
    const mat = vi.spyOn(Material.prototype, 'dispose')
    const { scene, host } = build()
    let grid: GridHelper | undefined
    ;(scene as unknown as { scene: { traverse(f: (o: unknown) => void): void } }).scene.traverse((o) => {
      if (o instanceof GridHelper) grid = o
    })
    expect(grid).toBeDefined()
    scene.dispose()
    expect(geo.mock.contexts).toContain(grid!.geometry)
    expect(mat.mock.contexts).toContain(grid!.material)
    const r = renderers[0]
    expect(r.dispose).toHaveBeenCalled()
    expect(r.forceContextLoss).toHaveBeenCalled()
    expect(r.forceContextLoss.mock.invocationCallOrder[0]).toBeGreaterThan(r.dispose.mock.invocationCallOrder[0])
    expect(host.querySelector('canvas')).toBeNull()
  })
})
