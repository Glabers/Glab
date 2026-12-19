import type { Workspace } from './store'

export interface Point {
  x: number
  y: number
}

/** Axis-aligned rectangle in world units; (x, y) is the minimum corner. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface Camera {
  /** World point shown at the centre of the view. */
  x: number
  y: number
  zoom: number
}

export interface WorkspaceItem {
  readonly id: string
  readonly type: string
}

/** A lab's board. Treated as immutable: every change produces a new Doc, unchanged items are shared. */
export interface Doc<I extends WorkspaceItem> {
  readonly items: readonly I[]
}

export interface DrawInfo<I extends WorkspaceItem> {
  zoom: number
  selected: boolean
  hovered: boolean
  /** Seconds since the page loaded, for animations. */
  time: number
  byId: ReadonlyMap<string, I>
  sim: SimView
}

/** Toolbar simulation state as a lab's draw code sees it. */
export interface SimView {
  running: boolean
  speed: number
  showFlow: boolean
  electronFlow: boolean
}

export interface ToolDef {
  id: string
  icon: string
  /** Already translated by the lab. */
  label: string
  group?: string
  /** KeyboardEvent.code that picks this tool, e.g. 'KeyW'. Layout independent, so it works on a Hebrew keyboard. */
  key?: string
}

/** A primary-button press on the board, offered to the lab before the workspace selects, moves, pans or places. */
export interface PressContext<I extends WorkspaceItem> {
  ws: Workspace<I>
  /** World point under the pointer, not snapped. */
  world: Point
  /** Palette tool picked, or 'select'. */
  tool: string
  pointerType: string
  shift: boolean
  /** Camera zoom, to turn screen-pixel pick radii into world units. */
  zoom: number
  /** Repaints the canvas, for drawing state kept outside the board (a wire being dragged out). */
  redraw(): void
}

/** The rest of a press the lab claimed. A second finger, Escape, a lost pointer or window blur call cancel instead of up. */
export interface PressHandler {
  move(world: Point): void
  up(world: Point): void
  cancel(): void
}

/** Everything the workspace needs to know about a lab's items. */
export interface LabAdapter<I extends WorkspaceItem> {
  labId: string
  /** World-space bounding box, used for box select, fit and the default hit test. */
  bounds(item: I, byId: ReadonlyMap<string, I>): Rect
  /** Defaults to "point inside bounds grown by tolerance". */
  hitTest?(item: I, p: Point, tolerance: number, byId: ReadonlyMap<string, I>): boolean
  /** Lower layers draw first and are hit-tested last (wires under parts). Default 0. */
  layer?(item: I): number
  /** Ids this item points at (a wire's ends). It is deleted with them, and copied only together with all of them. */
  refs?(item: I): readonly string[]
  /** Items that only follow others (connections) return the item unchanged. */
  translate(item: I, dx: number, dy: number): I
  rotate?(item: I): I
  /** Copy of the item with a new id and every reference passed through mapRef. */
  withIds(item: I, id: string, mapRef: (oldId: string) => string): I
  /** Builds a new item for the palette tool at a grid-snapped point. */
  create?(toolId: string, at: Point, id: string): I | null
  /** Click without dragging (toggle a switch). Return null when nothing changes. */
  activate?(item: I): I | null
  /** Claims a press for the lab's own gesture (drawing a wire, dragging from a port): return a handler, or null to leave it to the workspace. */
  press?(ctx: PressContext<I>): PressHandler | null
  draw(ctx: CanvasRenderingContext2D, item: I, info: DrawInfo<I>): void
  /** Validates items read from a saved file. Return null to reject the file. */
  parseItems(data: unknown): I[] | null
}
