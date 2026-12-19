import type { ArduinoScene, SceneHandlers } from './ArduinoScene'

export type { ScenePick, PinInfo, SceneHandlers } from './ArduinoScene'

/** The part of ArduinoScene the lab uses; tests replace the scene with a fake through this module. */
export type SceneApi = Pick<ArduinoScene, 'setItems' | 'setSelection' | 'setWireMode' | 'setWireStart' | 'update' | 'resetCamera' | 'frame' | 'dispose'>

/** Loads three.js and the scene in their own chunk, only when the 3D view mounts. Rejects if they can't load or WebGL is missing. */
export async function createScene(host: HTMLElement, handlers: SceneHandlers): Promise<SceneApi> {
  const { ArduinoScene } = await import('./ArduinoScene')
  return new ArduinoScene(host, handlers)
}
