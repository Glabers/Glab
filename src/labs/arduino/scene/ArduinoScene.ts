import {
  AdditiveBlending,
  Box3,
  Box3Helper,
  BoxGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three'
import { arduino } from '../../../engines'
import {
  BB_DEPTH,
  BB_ROW_Z,
  BB_TOP_Y,
  BB_WIDTH,
  BB_X0,
  holeAt,
  holePos,
  offBoardPins,
  PCB_CX,
  PCB_Y,
  refPos,
  servoBase,
  sonarBase,
  UNO_PIN_POS,
} from '../geometry'
import { isPart, isWire, type ArdItem, type BbRow, type PartItem, type PartType, type WireItem } from '../model'

export type PinInfo =
  | { kind: 'ard'; name: string }
  | { kind: 'bb'; col: number; row: BbRow }
  | { kind: 'comp'; partType: PartType; lead: string }

export type ScenePick =
  | { kind: 'pin'; ref: string; info: PinInfo }
  | { kind: 'part'; id: string }
  | { kind: 'wire'; id: string }
  | { kind: 'button'; id: string }
  | { kind: 'reset' }

export interface SceneHandlers {
  /** A click (press and release without dragging). */
  onClick(pick: ScenePick | null): void
  /** What the mouse is over, for the pin tooltip. */
  onHover(pick: ScenePick | null): void
  /** The push button's cap was pressed or released in the view. */
  onButton(id: string, pressed: boolean): void
}

const CAMERA_HOME = { yaw: 0.26, pitch: 0.72, dist: 14.5, target: new Vector3(0.2, 0, 0) }
const DRAG_PX = 4
const MIN_DIST = 6
const MAX_DIST = 34
/** Half the bench width (Uno + breadboard) the home view keeps in frame. */
const BENCH_HALF_WIDTH = 8.2
const LED_COLORS: Record<string, number> = { led_red: 0xef4444, led_green: 0x22c55e, led_yellow: 0xeab308, led_blue: 0x38bdf8 }
const SELECT_COLOR = 0x22d3ee

interface PartView {
  item: PartItem
  group: Group
  /** Materials owned by this part only (the rest are shared). */
  own: Material[]
  bulb?: MeshStandardMaterial
  halo?: Sprite
  cap?: Mesh
  dial?: Group
  horn?: Group
  ring?: MeshStandardMaterial
  pins: Mesh[]
}

interface WireView {
  item: WireItem
  mesh: Mesh<TubeGeometry, MeshStandardMaterial>
}

type Gesture =
  | { kind: 'orbit' | 'pan'; x: number; y: number; yaw: number; pitch: number; target: Vector3 }
  | { kind: 'pinch'; d0: number; dist0: number; mid0: { x: number; y: number }; target: Vector3 }
  | { kind: 'button'; id: string }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The 3D bench: Uno, breadboard, parts and wires. Driven by the lab: setItems on board changes, update per frame. */
export class ArduinoScene {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera: PerspectiveCamera
  private readonly raycaster = new Raycaster()
  private readonly ndc = new Vector2()
  private readonly cam = { ...CAMERA_HOME, target: CAMERA_HOME.target.clone() }
  private readonly geos = new Map<string, BufferGeometry>()
  private readonly mats = new Map<string, Material>()
  private readonly textures: Texture[] = []
  private readonly parts = new Map<string, PartView>()
  private readonly wires = new Map<string, WireView>()
  private readonly unoPins: Mesh[] = []
  private readonly boardSurface: Mesh
  private readonly resetCap: Mesh
  private readonly boardLeds: { l: MeshStandardMaterial; tx: MeshStandardMaterial; pwr: MeshStandardMaterial }
  private readonly hoverRing: Mesh
  private readonly startRing: Mesh
  private readonly haloTexture: CanvasTexture
  private highlight: Box3Helper | null = null
  private selection: ReadonlySet<string> = new Set()
  private wireMode = false
  private dirty = true
  private readonly pointers = new Map<number, { x: number; y: number }>()
  private gesture: Gesture | null = null
  private moved = false
  /** The student moved the camera; until then the home view refits when the view is resized. */
  private cameraTouched = false
  private readonly resizeObserver: ResizeObserver | null
  private readonly canvas: HTMLCanvasElement

  private readonly host: HTMLElement
  private readonly handlers: SceneHandlers

  constructor(host: HTMLElement, handlers: SceneHandlers) {
    this.host = host
    this.handlers = handlers
    this.renderer = new WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.canvas = this.renderer.domElement
    this.canvas.className = 'ard-canvas'
    host.appendChild(this.canvas)
    this.camera = new PerspectiveCamera(42, 1, 0.1, 120)
    this.scene.background = new Color(0x09101f)

    this.scene.add(new HemisphereLight(0xdbeafe, 0x1e293b, 2.4))
    const sun = new DirectionalLight(0xffffff, 2.2)
    sun.position.set(6, 14, 9)
    this.scene.add(sun)
    const rim = new DirectionalLight(0x38bdf8, 0.9)
    rim.position.set(-10, 6, -8)
    this.scene.add(rim)
    this.scene.add(new GridHelper(28, 28, 0x223354, 0x132038))

    this.haloTexture = this.texture(128, 128, (ctx, w, h) => {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
      g.addColorStop(0, 'rgba(255,255,255,1)')
      g.addColorStop(0.35, 'rgba(255,255,255,0.45)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    })

    const uno = this.buildUno()
    this.resetCap = uno.resetCap
    this.boardLeds = uno.leds
    this.boardSurface = this.buildBreadboard()

    const ringGeo = new RingGeometry(0.11, 0.17, 24)
    ringGeo.rotateX(-Math.PI / 2)
    this.geos.set('ring', ringGeo)
    this.hoverRing = new Mesh(ringGeo, this.mat('hover', () => new MeshBasicMaterial({ color: 0x22d3ee, side: DoubleSide })))
    this.startRing = new Mesh(ringGeo, this.mat('start', () => new MeshBasicMaterial({ color: 0x34d399, side: DoubleSide })))
    this.hoverRing.visible = false
    this.startRing.visible = false
    this.scene.add(this.hoverRing, this.startRing)

    this.applyCamera()
    this.resize()
    this.resizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.resize())
    this.resizeObserver?.observe(host)

    const c = this.canvas
    c.addEventListener('pointerdown', this.onPointerDown)
    c.addEventListener('pointermove', this.onPointerMove)
    c.addEventListener('pointerup', this.onPointerUp)
    c.addEventListener('pointercancel', this.onPointerCancel)
    c.addEventListener('lostpointercapture', this.onPointerCancel)
    c.addEventListener('pointerleave', this.onPointerLeave)
    c.addEventListener('wheel', this.onWheel, { passive: false })
    c.addEventListener('contextmenu', this.onContextMenu)
  }

  // ----- public API -----

  setItems(items: readonly ArdItem[]) {
    const partsById = new Map<string, PartItem>()
    for (const it of items) if (isPart(it)) partsById.set(it.id, it)
    const changed = new Set<string>()
    for (const [id, view] of this.parts) {
      if (partsById.get(id) !== view.item) {
        this.removePart(view)
        changed.add(id)
      }
    }
    for (const part of partsById.values()) {
      if (!this.parts.has(part.id)) {
        this.parts.set(part.id, this.buildPart(part))
        changed.add(part.id)
      }
    }
    const wireIds = new Set<string>()
    for (const it of items) {
      if (!isWire(it)) continue
      wireIds.add(it.id)
      const view = this.wires.get(it.id)
      const endsMoved = [it.from, it.to].some((r) => changed.has(/^comp:([^:]+):/.exec(r)?.[1] ?? ''))
      if (view && view.item === it && !endsMoved) continue
      if (view) this.removeWire(view)
      const built = this.buildWire(it, partsById)
      if (built) this.wires.set(it.id, built)
      else this.wires.delete(it.id)
    }
    for (const [id, view] of this.wires) if (!wireIds.has(id)) this.removeWire(view)
    this.applySelection()
    this.dirty = true
  }

  setSelection(selection: ReadonlySet<string>) {
    this.selection = selection
    this.applySelection()
  }

  setWireMode(on: boolean) {
    this.wireMode = on
    this.canvas.style.cursor = on ? 'crosshair' : ''
  }

  setWireStart(ref: string | null) {
    const pos = ref ? refPos(ref, this.partItems()) : null
    this.startRing.visible = pos !== null
    if (pos) this.startRing.position.set(pos.x, pos.y + 0.025, pos.z)
    this.dirty = true
  }

  /** Per-frame visuals from the engine snapshot; marks the view for redraw only when something visible changed. */
  update(snap: arduino.SimSnapshot) {
    const set = <T extends object, K extends keyof T>(o: T, k: K, v: T[K]) => {
      if (o[k] !== v) {
        o[k] = v
        this.dirty = true
      }
    }
    for (const view of this.parts.values()) {
      const s = snap.parts[view.item.id]
      if (view.bulb && view.halo) {
        const b = s?.led?.brightness ?? 0
        set(view.bulb, 'emissiveIntensity', 0.05 + b * 2.1)
        set(view.halo.material, 'opacity', b * 0.85)
        set(view.halo, 'visible', b > 0.01)
      }
      if (view.cap) set(view.cap.position, 'y', BB_TOP_Y + (s?.button?.pressed ? 0.25 : 0.32))
      if (view.dial) set(view.dial.rotation, 'y', (0.5 - (s?.pot?.value ?? 512) / 1023) * 4.5)
      if (view.horn) set(view.horn.rotation, 'y', (((s?.servo?.angle ?? 90) - 90) * Math.PI) / 180)
      if (view.ring) set(view.ring, 'emissiveIntensity', s?.buzzer?.sounding ? 1.5 : 0)
    }
    set(this.boardLeds.l, 'emissiveIntensity', 0.1 + snap.boardLeds.l * 1.6)
    set(this.boardLeds.tx, 'emissiveIntensity', snap.boardLeds.tx ? 1.8 : 0.05)
    set(this.boardLeds.pwr, 'emissiveIntensity', snap.boardLeds.power ? 1.1 : 0.12)
  }

  resetCamera() {
    this.cameraTouched = false
    Object.assign(this.cam, { yaw: CAMERA_HOME.yaw, pitch: CAMERA_HOME.pitch, dist: this.homeDist() })
    this.cam.target.copy(CAMERA_HOME.target)
    this.applyCamera()
  }

  /** Far enough back that the whole bench fits the view's width (tall phone views need more distance). */
  private homeDist(): number {
    const halfH = Math.tan(((this.camera.fov / 2) * Math.PI) / 180)
    const need = BENCH_HALF_WIDTH / (halfH * this.camera.aspect) + 2
    return clamp(Math.max(CAMERA_HOME.dist, need), MIN_DIST, MAX_DIST)
  }

  /** Draws if anything changed since the last frame. */
  frame() {
    if (!this.dirty) return
    this.dirty = false
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    const c = this.canvas
    c.removeEventListener('pointerdown', this.onPointerDown)
    c.removeEventListener('pointermove', this.onPointerMove)
    c.removeEventListener('pointerup', this.onPointerUp)
    c.removeEventListener('pointercancel', this.onPointerCancel)
    c.removeEventListener('lostpointercapture', this.onPointerCancel)
    c.removeEventListener('pointerleave', this.onPointerLeave)
    c.removeEventListener('wheel', this.onWheel)
    c.removeEventListener('contextmenu', this.onContextMenu)
    this.resizeObserver?.disconnect()
    if (this.gesture?.kind === 'button') this.handlers.onButton(this.gesture.id, false)
    for (const v of this.parts.values()) this.removePart(v)
    for (const v of this.wires.values()) this.removeWire(v)
    this.clearHighlight()
    for (const g of this.geos.values()) g.dispose()
    for (const m of this.mats.values()) m.dispose()
    for (const t of this.textures) t.dispose()
    this.renderer.dispose()
    c.remove()
  }

  // ----- camera and input -----

  private applyCamera() {
    const { yaw, pitch, dist, target } = this.cam
    this.camera.position.set(
      target.x + dist * Math.cos(pitch) * Math.sin(yaw),
      target.y + dist * Math.sin(pitch),
      target.z + dist * Math.cos(pitch) * Math.cos(yaw),
    )
    this.camera.lookAt(target)
    this.dirty = true
  }

  /** Pans along the ground relative to the current view, so dragging right always moves the bench right. */
  private panBy(from: Vector3, dx: number, dy: number) {
    const k = this.cam.dist * 0.0011
    const { yaw } = this.cam
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }
    const forward = { x: -Math.sin(yaw), z: -Math.cos(yaw) }
    this.cam.target.set(
      clamp(from.x - right.x * dx * k + forward.x * dy * k, -14, 14),
      from.y,
      clamp(from.z - right.z * dx * k + forward.z * dy * k, -10, 10),
    )
    this.applyCamera()
  }

  private resize() {
    const w = Math.max(40, this.host.clientWidth)
    const h = Math.max(40, this.host.clientHeight)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (!this.cameraTouched) this.resetCamera()
    this.dirty = true
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    this.canvas.setPointerCapture?.(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.hover(null)
    if (this.pointers.size === 2) {
      this.releaseButton()
      const [a, b] = [...this.pointers.values()]
      this.gesture = {
        kind: 'pinch',
        d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        dist0: this.cam.dist,
        mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        target: this.cam.target.clone(),
      }
      this.moved = true
      return
    }
    if (this.pointers.size > 2) return
    this.moved = false
    if (!this.wireMode && e.button === 0) {
      const hit = this.pick(e.clientX, e.clientY)
      if (hit?.kind === 'button') {
        this.gesture = { kind: 'button', id: hit.id }
        this.handlers.onButton(hit.id, true)
        return
      }
    }
    this.startDrag(e.clientX, e.clientY, e.shiftKey || e.button === 1 || e.button === 2)
  }

  private startDrag(x: number, y: number, pan: boolean) {
    this.gesture = { kind: pan ? 'pan' : 'orbit', x, y, yaw: this.cam.yaw, pitch: this.cam.pitch, target: this.cam.target.clone() }
  }

  private readonly onPointerMove = (e: PointerEvent) => {
    const tracked = this.pointers.get(e.pointerId)
    if (tracked) {
      tracked.x = e.clientX
      tracked.y = e.clientY
    }
    const g = this.gesture
    if (!g || !tracked) {
      if (e.pointerType === 'mouse' && this.pointers.size === 0) this.hover(this.pick(e.clientX, e.clientY))
      return
    }
    if (g.kind === 'orbit' || g.kind === 'pan') {
      const dx = e.clientX - g.x
      const dy = e.clientY - g.y
      if (Math.hypot(dx, dy) > DRAG_PX) this.moved = true
      if (!this.moved) return
      this.cameraTouched = true
      if (g.kind === 'pan') this.panBy(g.target, dx, dy)
      else {
        this.cam.yaw = g.yaw - dx * 0.008
        this.cam.pitch = clamp(g.pitch + dy * 0.007, 0.22, 1.48)
        this.applyCamera()
      }
    } else if (g.kind === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()]
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
      this.cameraTouched = true
      this.cam.dist = clamp((g.dist0 * g.d0) / d, MIN_DIST, MAX_DIST)
      this.panBy(g.target, (a.x + b.x) / 2 - g.mid0.x, (a.y + b.y) / 2 - g.mid0.y)
    }
  }

  private readonly onPointerUp = (e: PointerEvent) => {
    if (!this.pointers.has(e.pointerId)) return
    const g = this.gesture
    const click = this.pointers.size === 1 && (g?.kind === 'orbit' || g?.kind === 'pan') && !this.moved
    this.endPointer(e.pointerId)
    if (click) this.handlers.onClick(this.pick(e.clientX, e.clientY, this.wireMode))
  }

  private readonly onPointerCancel = (e: PointerEvent) => {
    if (this.pointers.has(e.pointerId)) this.endPointer(e.pointerId)
  }

  private readonly onPointerLeave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && this.pointers.size === 0) this.hover(null)
  }

  private endPointer(id: number) {
    this.pointers.delete(id)
    this.releaseButton()
    if (this.pointers.size === 1 && this.gesture?.kind === 'pinch') {
      // One finger left after a pinch keeps orbiting from where it is, without counting as a click.
      const [p] = [...this.pointers.values()]
      this.startDrag(p.x, p.y, false)
      this.moved = true
    } else if (this.pointers.size === 0) this.gesture = null
  }

  private releaseButton() {
    if (this.gesture?.kind !== 'button') return
    this.handlers.onButton(this.gesture.id, false)
    this.gesture = null
  }

  private readonly onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY
    this.cameraTouched = true
    this.cam.dist = clamp(this.cam.dist * Math.exp(dy * 0.0015), MIN_DIST, MAX_DIST)
    this.applyCamera()
  }

  private readonly onContextMenu = (e: Event) => e.preventDefault()

  private hover(hit: ScenePick | null) {
    const pos = hit?.kind === 'pin' ? refPos(hit.ref, this.partItems()) : null
    if (this.hoverRing.visible !== (pos !== null)) this.dirty = true
    this.hoverRing.visible = pos !== null
    if (pos) {
      this.hoverRing.position.set(pos.x, pos.y + 0.02, pos.z)
      this.dirty = true
    }
    if (!this.wireMode) this.canvas.style.cursor = hit && hit.kind !== 'pin' ? 'pointer' : ''
    this.handlers.onHover(hit)
  }

  // ----- picking -----

  private pick(clientX: number, clientY: number, pinsOnly = false): ScenePick | null {
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.ndc, this.camera)
    const compPins = [...this.parts.values()].flatMap((v) => v.pins)
    if (pinsOnly) {
      const pin = this.raycaster.intersectObjects([...this.unoPins, ...compPins], false)[0]
      if (pin) return pin.object.userData.pick as ScenePick
      const board = this.raycaster.intersectObject(this.boardSurface, false)[0]
      return board ? this.holePick(board.point) : null
    }
    const targets: Object3D[] = [
      ...this.unoPins,
      this.boardSurface,
      this.resetCap,
      ...[...this.parts.values()].map((v) => v.group),
      ...[...this.wires.values()].map((v) => v.mesh),
    ]
    for (const hit of this.raycaster.intersectObjects(targets, true)) {
      const ud = hit.object.userData
      if (ud.pick) return ud.pick as ScenePick
      if (hit.object === this.boardSurface) return this.holePick(hit.point)
    }
    return null
  }

  private holePick(p: Vector3): ScenePick | null {
    const h = holeAt(p.x, p.z)
    return h ? { kind: 'pin', ref: arduino.holeRef(h.col, h.row), info: { kind: 'bb', col: h.col, row: h.row } } : null
  }

  private partItems(): Map<string, PartItem> {
    return new Map([...this.parts].map(([id, v]) => [id, v.item]))
  }

  // ----- selection -----

  private applySelection() {
    this.clearHighlight()
    for (const v of this.wires.values()) v.mesh.material.emissive.setHex(this.selection.has(v.item.id) ? 0x0ea5e9 : 0x000000)
    for (const id of this.selection) {
      const view = this.parts.get(id)
      if (!view) continue
      const box = new Box3().setFromObject(view.group).expandByScalar(0.08)
      this.highlight = new Box3Helper(box, SELECT_COLOR)
      this.scene.add(this.highlight)
    }
    this.dirty = true
  }

  private clearHighlight() {
    if (!this.highlight) return
    this.scene.remove(this.highlight)
    this.highlight.geometry.dispose()
    ;(this.highlight.material as Material).dispose()
    this.highlight = null
  }

  // ----- shared resources -----

  private geo<T extends BufferGeometry>(key: string, make: () => T): T {
    let g = this.geos.get(key)
    if (!g) {
      g = make()
      this.geos.set(key, g)
    }
    return g as T
  }

  private mat<T extends Material>(key: string, make: () => T): T {
    let m = this.mats.get(key)
    if (!m) {
      m = make()
      this.mats.set(key, m)
    }
    return m as T
  }

  private std(color: number, extra: Partial<{ metalness: number; roughness: number }> = {}) {
    const { metalness = 0, roughness = 0.5 } = extra
    return this.mat(`std:${color}:${metalness}:${roughness}`, () => new MeshStandardMaterial({ color, metalness, roughness }))
  }

  private texture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): CanvasTexture {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')
    if (ctx) draw(ctx, w, h)
    const t = new CanvasTexture(c)
    t.colorSpace = SRGBColorSpace
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    this.textures.push(t)
    return t
  }

  private mesh(geo: BufferGeometry, mat: Material, x: number, y: number, z: number, parent: Object3D): Mesh {
    const m = new Mesh(geo, mat)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }

  // ----- static models -----

  private buildUno() {
    const g = new Group()
    g.position.set(PCB_CX, PCB_Y, 0)
    this.mesh(new BoxGeometry(6.6, 0.18, 5.1), this.std(0x007b83, { roughness: 0.48 }), 0, 0, 0, g)

    const silk = this.texture(1024, 792, (ctx, w, h) => {
      ctx.fillStyle = '#e2f1f2'
      ctx.font = 'bold 48px monospace'
      ctx.fillText('ARDUINO', 260, 345)
      ctx.font = 'bold 34px sans-serif'
      ctx.fillStyle = '#99f6e4'
      ctx.fillText('UNO R3 · 3D', 260, 395)
      ctx.font = 'bold 21px monospace'
      ctx.fillStyle = '#ffffff'
      ctx.textAlign = 'center'
      arduino.UNO_DIGITAL_HEADER.forEach((n, i) => ctx.fillText(n === 'GND1' ? 'GND' : n.slice(1), ((i * 0.34 - 2.38) / 6.6 + 0.5) * w, 108))
      arduino.UNO_POWER_HEADER.forEach((n, i) => {
        const gap = i >= 5 ? 0.55 : 0
        ctx.fillText(n.replace(/^GND\d$/, 'GND'), ((i * 0.34 - 1.95 + gap) / 6.6 + 0.5) * w, h - 85)
      })
    })
    const silkMesh = this.mesh(new PlaneGeometry(6.6, 5.1), new MeshBasicMaterial({ map: silk, transparent: true }), 0, 0.095, 0, g)
    silkMesh.rotation.x = -Math.PI / 2
    this.mats.set('silk', silkMesh.material as Material)

    this.mesh(new BoxGeometry(1.45, 0.9, 1.15), this.std(0xcbd5e1, { metalness: 0.8, roughness: 0.25 }), -2.95, 0.54, -0.95, g)
    this.mesh(new BoxGeometry(1.3, 0.82, 0.88), this.std(0x1e293b, { roughness: 0.6 }), -2.95, 0.5, 1.35, g)
    this.mesh(new BoxGeometry(2.6, 0.24, 0.68), this.std(0x111827), 0.6, 0.21, 0.72, g)
    this.mesh(new BoxGeometry(0.45, 0.14, 0.45), this.std(0x94a3b8), -2.7, 0.16, -2.05, g)
    const resetCap = this.mesh(new CylinderGeometry(0.14, 0.14, 0.14, 16), this.std(0xef4444), -2.7, 0.27, -2.05, g)
    resetCap.userData.pick = { kind: 'reset' } satisfies ScenePick

    const hdr = this.std(0x0f172a, { roughness: 0.7 })
    this.mesh(new BoxGeometry(5.2, 0.34, 0.32), hdr, 0, 0.25, -2.18, g)
    this.mesh(new BoxGeometry(4.45, 0.34, 0.32), hdr, 0.05, 0.25, 2.18, g)

    const smd = (x: number, z: number, color: number) => {
      const m = new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.1 })
      this.mats.set(`smd:${x}:${z}`, m)
      this.mesh(this.geo('smd', () => new BoxGeometry(0.18, 0.1, 0.12)), m, x, 0.13, z, g)
      return m
    }
    const leds = { l: smd(-0.9, -1.35, 0xfbbf24), tx: smd(-0.9, -0.95, 0xf59e0b), pwr: smd(1.9, -1.15, 0x22c55e) }
    this.scene.add(g)

    const pinGeo = this.geo('pin', () => new SphereGeometry(0.11, 10, 10))
    const pinMat = this.std(0xd4af37, { metalness: 0.65, roughness: 0.3 })
    for (const [name, p] of UNO_PIN_POS) {
      const m = this.mesh(pinGeo, pinMat, p.x, p.y + 0.04, p.z, this.scene)
      m.userData.pick = { kind: 'pin', ref: `ard:${name}`, info: { kind: 'ard', name } } satisfies ScenePick
      this.unoPins.push(m)
    }
    g.traverse((o) => {
      if (o instanceof Mesh && o.geometry !== this.geos.get('smd')) this.geos.set(`uno:${o.uuid}`, o.geometry)
    })
    return { resetCap, leds }
  }

  private buildBreadboard(): Mesh {
    const bodyGeo = this.geo('bb-body', () => new BoxGeometry(BB_WIDTH, BB_TOP_Y, BB_DEPTH))
    this.mesh(bodyGeo, this.std(0xe8edf4, { roughness: 0.68 }), BB_X0, BB_TOP_Y / 2, 0, this.scene)

    const tex = this.texture(1200, 740, (ctx, w, h) => {
      ctx.fillStyle = '#edf1f6'
      ctx.fillRect(0, 0, w, h)
      const toPx = (wx: number, wz: number) => ({ px: ((wx - BB_X0) / BB_WIDTH + 0.5) * w, py: (wz / BB_DEPTH + 0.5) * h })
      const stripe = (wz: number, color: string) => {
        ctx.fillStyle = color
        ctx.fillRect(28, toPx(BB_X0, wz).py - 3, w - 56, 6)
      }
      stripe(-2.3, '#ef4444')
      stripe(-1.68, '#2563eb')
      stripe(1.68, '#ef4444')
      stripe(2.3, '#2563eb')
      ctx.fillStyle = '#cbd5e1'
      ctx.fillRect(28, toPx(0, -0.17).py, w - 56, toPx(0, 0.17).py - toPx(0, -0.17).py)
      ctx.font = 'bold 18px monospace'
      ctx.textAlign = 'center'
      for (let c = 1; c <= arduino.BB_COLS; c++) {
        for (const r of arduino.BB_ROWS) {
          const hp = holePos(c, r)
          const { px, py } = toPx(hp.x, hp.z)
          ctx.fillStyle = '#1e293b'
          ctx.fillRect(px - 6, py - 6, 12, 12)
        }
        if (c === 1 || c % 5 === 0) {
          ctx.fillStyle = '#64748b'
          ctx.fillText(String(c), toPx(holePos(c, 'a').x, 0).px, 118)
        }
      }
      ctx.font = 'bold 20px monospace'
      ctx.fillStyle = '#ef4444'
      ctx.fillText('+', 16, toPx(0, BB_ROW_Z['top+']).py + 7)
      ctx.fillText('+', 16, toPx(0, BB_ROW_Z['bot+']).py + 7)
      ctx.fillStyle = '#2563eb'
      ctx.fillText('−', 16, toPx(0, BB_ROW_Z['top-']).py + 7)
      ctx.fillText('−', 16, toPx(0, BB_ROW_Z['bot-']).py + 7)
    })
    const top = this.mesh(
      this.geo('bb-top', () => new PlaneGeometry(BB_WIDTH, BB_DEPTH)),
      this.mat('bb-top', () => new MeshBasicMaterial({ map: tex })),
      BB_X0,
      BB_TOP_Y + 0.003,
      0,
      this.scene,
    )
    top.rotation.x = -Math.PI / 2
    return top
  }

  // ----- parts and wires -----

  private buildPart(item: PartItem): PartView {
    const g = new Group()
    const view: PartView = { item, group: g, own: [], pins: [] }
    const metal = this.std(0xcbd5e1, { metalness: 0.85, roughness: 0.25 })
    const y = BB_TOP_Y
    const col = item.col ?? 1
    const row = item.row ?? arduino.PART_LAYOUT[item.type].row

    if (item.type in LED_COLORS) {
      const color = LED_COLORS[item.type]
      const a = holePos(col, row)
      const c = holePos(col + 1, row)
      const mx = (a.x + c.x) / 2
      const lead = this.geo('led-lead', () => new CylinderGeometry(0.025, 0.025, 0.55, 8))
      this.mesh(lead, metal, a.x, y + 0.26, a.z, g)
      this.mesh(lead, metal, c.x, y + 0.24, a.z, g)
      const bulb = new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.05, transparent: true, opacity: 0.88, roughness: 0.2 })
      view.own.push(bulb)
      view.bulb = bulb
      this.mesh(this.geo('led-base', () => new CylinderGeometry(0.21, 0.23, 0.34, 18)), bulb, mx, y + 0.62, a.z, g)
      this.mesh(this.geo('led-dome', () => new SphereGeometry(0.21, 18, 14)), bulb, mx, y + 0.79, a.z, g)
      const haloMat = new SpriteMaterial({ map: this.haloTexture, color, blending: AdditiveBlending, transparent: true, opacity: 0, depthWrite: false })
      view.own.push(haloMat)
      const halo = new Sprite(haloMat)
      halo.scale.set(1.5, 1.5, 1)
      halo.position.set(mx, y + 0.75, a.z)
      halo.visible = false
      halo.raycast = () => {}
      g.add(halo)
      view.halo = halo
    } else if (item.type === 'resistor') {
      const p1 = holePos(col, row)
      const p2 = holePos(col + 3, row)
      const mx = (p1.x + p2.x) / 2
      const h = this.mesh(this.geo('res-lead', () => new CylinderGeometry(0.024, 0.024, Math.abs(p2.x - p1.x), 8)), metal, mx, y + 0.22, p1.z, g)
      h.rotation.z = Math.PI / 2
      for (const lx of [p1.x, p2.x]) this.mesh(this.geo('res-leg', () => new CylinderGeometry(0.024, 0.024, 0.24, 8)), metal, lx, y + 0.11, p1.z, g)
      const body = this.mesh(this.geo('res-body', () => new CylinderGeometry(0.11, 0.11, 0.56, 16)), this.std(0xe7d3a7, { roughness: 0.6 }), mx, y + 0.22, p1.z, g)
      body.rotation.z = Math.PI / 2
      for (const [ox, color] of [[-0.17, 0xef4444], [-0.06, 0xef4444], [0.05, 0x78350f], [0.18, 0xd4af37]]) {
        const band = this.mesh(this.geo('res-band', () => new CylinderGeometry(0.116, 0.116, 0.045, 16)), this.std(color), mx + ox, y + 0.22, p1.z, g)
        band.rotation.z = Math.PI / 2
      }
    } else if (item.type === 'button') {
      const mx = holePos(col, 'e').x
      this.mesh(this.geo('btn-base', () => new BoxGeometry(0.56, 0.26, 0.66)), this.std(0x1e293b), mx, y + 0.13, 0, g)
      const cap = this.mesh(this.geo('btn-cap', () => new CylinderGeometry(0.16, 0.18, 0.22, 16)), this.std(0x38bdf8, { roughness: 0.35 }), mx, y + 0.32, 0, g)
      cap.userData.pick = { kind: 'button', id: item.id } satisfies ScenePick
      view.cap = cap
    } else if (item.type === 'pot') {
      const p = holePos(col + 1, row)
      this.mesh(this.geo('pot-base', () => new BoxGeometry(0.76, 0.34, 0.66)), this.std(0x1d4ed8, { roughness: 0.45 }), p.x, y + 0.18, p.z, g)
      const dial = new Group()
      dial.position.set(p.x, y + 0.48, p.z)
      this.mesh(this.geo('pot-dial', () => new CylinderGeometry(0.22, 0.25, 0.3, 20)), this.std(0xe2e8f0, { roughness: 0.35 }), 0, 0, 0, dial)
      this.mesh(this.geo('pot-ptr', () => new BoxGeometry(0.05, 0.06, 0.2)), this.std(0xef4444), 0, 0.15, -0.09, dial)
      g.add(dial)
      view.dial = dial
    } else if (item.type === 'buzzer') {
      const p1 = holePos(col, row)
      const p2 = holePos(col + 2, row)
      const mx = (p1.x + p2.x) / 2
      this.mesh(this.geo('buz-drum', () => new CylinderGeometry(0.36, 0.36, 0.42, 22)), this.std(0x0f172a, { roughness: 0.45 }), mx, y + 0.24, p1.z, g)
      const ring = new MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xfbbf24, emissiveIntensity: 0 })
      view.own.push(ring)
      view.ring = ring
      this.mesh(this.geo('buz-ring', () => new CylinderGeometry(0.11, 0.11, 0.44, 16)), ring, mx, y + 0.24, p1.z, g)
    } else if (item.type === 'servo') {
      const { x, z } = servoBase(item.slot ?? 0)
      this.mesh(this.geo('srv-body', () => new BoxGeometry(1.6, 1.15, 0.85)), this.std(0x2563eb, { roughness: 0.4 }), x, 0.62, z, g)
      const horn = new Group()
      horn.position.set(x + 0.35, 1.28, z)
      this.mesh(this.geo('srv-hub', () => new CylinderGeometry(0.14, 0.14, 0.16, 16)), this.std(0xf8fafc, { roughness: 0.3 }), 0, 0, 0, horn)
      this.mesh(this.geo('srv-arm', () => new BoxGeometry(1.15, 0.14, 0.24)), this.std(0xf8fafc, { roughness: 0.3 }), 0.45, 0, 0, horn)
      g.add(horn)
      view.horn = horn
    } else if (item.type === 'ultrasonic') {
      const { x, z } = sonarBase(item.slot ?? 0)
      this.mesh(this.geo('us-pcb', () => new BoxGeometry(2.2, 0.95, 0.16)), this.std(0x0284c7), x, 0.62, z, g)
      for (const ox of [-0.58, 0.58]) {
        const eye = this.mesh(this.geo('us-eye', () => new CylinderGeometry(0.36, 0.36, 0.5, 20)), metal, x + ox, 0.66, z + 0.28, g)
        eye.rotation.x = Math.PI / 2
      }
    }

    g.traverse((o) => {
      if (o instanceof Mesh && !o.userData.pick) o.userData.pick = { kind: 'part', id: item.id } satisfies ScenePick
    })
    for (const pin of offBoardPins(item)) {
      const m = this.mesh(this.geo('pin', () => new SphereGeometry(0.11, 10, 10)), this.std(pin.color), pin.pos.x, pin.pos.y, pin.pos.z, g)
      m.userData.pick = {
        kind: 'pin',
        ref: `comp:${item.id}:${pin.name}`,
        info: { kind: 'comp', partType: item.type, lead: pin.name },
      } satisfies ScenePick
      view.pins.push(m)
    }
    this.scene.add(g)
    return view
  }

  private removePart(view: PartView) {
    this.scene.remove(view.group)
    for (const m of view.own) m.dispose()
    this.parts.delete(view.item.id)
  }

  private buildWire(w: WireItem, partsById: ReadonlyMap<string, PartItem>): WireView | null {
    const p1 = refPos(w.from, partsById)
    const p2 = refPos(w.to, partsById)
    if (!p1 || !p2) return null
    const dist = Math.hypot(p2.x - p1.x, p2.z - p1.z)
    const arc = Math.min(2.3, 0.75 + dist * 0.18)
    const curve = new CatmullRomCurve3([
      new Vector3(p1.x, p1.y, p1.z),
      new Vector3(p1.x, p1.y + arc * 0.65, p1.z),
      new Vector3((p1.x + p2.x) / 2, Math.max(p1.y, p2.y) + arc, (p1.z + p2.z) / 2),
      new Vector3(p2.x, p2.y + arc * 0.65, p2.z),
      new Vector3(p2.x, p2.y, p2.z),
    ])
    const mesh = new Mesh(new TubeGeometry(curve, 24, 0.055, 8, false), new MeshStandardMaterial({ color: new Color(w.color), roughness: 0.42, metalness: 0.1 }))
    mesh.userData.pick = { kind: 'wire', id: w.id } satisfies ScenePick
    this.scene.add(mesh)
    return { item: w, mesh }
  }

  private removeWire(view: WireView) {
    this.scene.remove(view.mesh)
    view.mesh.geometry.dispose()
    view.mesh.material.dispose()
    this.wires.delete(view.item.id)
  }
}
