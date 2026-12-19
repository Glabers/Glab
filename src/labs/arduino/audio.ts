import type * as arduino from '../../engines/arduino'

/** A steady voltage on the buzzer (no tone) plays at this pitch, like an active piezo buzzer. */
const DC_BUZZ_HZ = 2300
const VOLUME = 0.04

/**
 * Buzzer sound through WebAudio. One square-wave oscillator runs while sound is on; silence is gain 0, so frames
 * don't start and stop nodes. The context is created on the user's click (browsers block audio before that).
 */
export class BuzzerAudio {
  private ctx: AudioContext | null = null
  private osc: OscillatorNode | null = null
  private gain: GainNode | null = null
  private playing = 0

  enable(): boolean {
    if (this.ctx) return true
    const Ctor = typeof window !== 'undefined' ? window.AudioContext : undefined
    if (!Ctor) return false
    try {
      this.ctx = new Ctor()
      this.osc = this.ctx.createOscillator()
      this.gain = this.ctx.createGain()
      this.osc.type = 'square'
      this.gain.gain.value = 0
      this.osc.connect(this.gain).connect(this.ctx.destination)
      this.osc.start()
      return true
    } catch {
      this.disable()
      return false
    }
  }

  /** Follows the first sounding buzzer in the snapshot. */
  update(snap: arduino.SimSnapshot) {
    if (!this.ctx || !this.osc || !this.gain) return
    let hz = 0
    for (const p of Object.values(snap.parts)) {
      if (p.buzzer?.sounding) {
        hz = p.buzzer.frequencyHz && p.buzzer.frequencyHz > 20 ? p.buzzer.frequencyHz : DC_BUZZ_HZ
        break
      }
    }
    if (hz === this.playing) return
    this.playing = hz
    const t = this.ctx.currentTime
    if (hz > 0) this.osc.frequency.setValueAtTime(Math.min(hz, 20_000), t)
    this.gain.gain.setTargetAtTime(hz > 0 ? VOLUME : 0, t, 0.005)
  }

  disable() {
    try {
      this.osc?.stop()
      void this.ctx?.close()
    } catch {
      // already stopped or closed
    }
    this.ctx = null
    this.osc = null
    this.gain = null
    this.playing = 0
  }
}
