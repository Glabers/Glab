import * as plc from '../../engines/plc'

const TAU = Math.PI * 2

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r)
  else ctx.rect(x, y, w, h)
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
}

/**
 * The plant view, drawn in CSS pixels (w x h). Labels are technical English in both languages, as
 * in the prototype. The output rack sits on the right of a wide view (in both languages) and is dropped when narrow.
 */
export function drawPlant(ctx: CanvasRenderingContext2D, w: number, h: number, mode: plc.PlantMode, st: plc.PlcState) {
  const tags = st.tags
  const plant = st.plant
  ctx.fillStyle = '#070c17'
  ctx.fillRect(0, 0, w, h)
  ctx.textBaseline = 'alphabetic'

  const showRack = w >= 420
  const rackW = 194
  const rackX = w - rackW - 16
  if (showRack) {
    ctx.fillStyle = '#111c30'
    ctx.strokeStyle = '#243249'
    ctx.lineWidth = 1.2
    roundRect(ctx, rackX, 14, rackW, h - 28, 8)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#94a3b8'
    ctx.font = 'bold 10px monospace'
    ctx.textAlign = 'center'
    ctx.fillText('PLC OUTPUT RACK (Q0.0–Q0.7)', rackX + rackW / 2, 30)
    plc.OUTPUT_TAGS.forEach((tag, i) => {
      const lx = rackX + 18 + i * 22
      const ly = h / 2 + 6
      const on = tags[tag]
      if (on) dot(ctx, lx, ly, 12, 'rgba(251,191,36,0.28)')
      dot(ctx, lx, ly, 7, on ? '#fbbf24' : '#263349')
      ctx.fillStyle = '#cbd5e1'
      ctx.font = '9px monospace'
      ctx.fillText(`Q${i}`, lx, ly + 19)
    })
  }

  const aw = Math.max(120, showRack ? rackX - 8 : w)
  ctx.textAlign = 'left'
  switch (mode) {
    case 'tank': {
      const tw = 96
      const tx = Math.max(12, aw / 2 - 48)
      const ty = 14
      const th = h - 28
      ctx.strokeStyle = '#475569'
      ctx.lineWidth = 2.5
      ctx.strokeRect(tx, ty, tw, th)
      const fillH = (plant.tankLevel / 100) * (th - 4)
      ctx.fillStyle = 'rgba(56, 189, 248, 0.72)'
      ctx.fillRect(tx + 2, ty + th - 2 - fillH, tw - 4, fillH)
      if (tags['Q0.0']) {
        ctx.fillStyle = '#7dd3fc'
        ctx.fillRect(tx + tw / 2 - 5, 0, 10, ty + th - fillH)
      }
      ctx.fillStyle = '#f8fafc'
      ctx.font = 'bold 13px monospace'
      ctx.textAlign = 'center'
      ctx.fillText(`${Math.round(plant.tankLevel)}%`, tx + tw / 2, h / 2 + 4)
      ctx.textAlign = 'left'
      ctx.font = '10px monospace'
      ctx.fillStyle = tags['I0.1'] ? '#34d399' : '#64748b'
      ctx.fillText('● LS2 HIGH (I0.1)', tx + tw + 12, ty + 16)
      ctx.fillStyle = tags['I0.0'] ? '#34d399' : '#f43f5e'
      ctx.fillText('● LS1 LOW  (I0.0)', tx + tw + 12, ty + th - 12)
      break
    }
    case 'traffic': {
      const cx = aw / 2
      const cy = h / 2
      ctx.fillStyle = '#1e293b'
      ctx.strokeStyle = '#475569'
      ctx.lineWidth = 2
      roundRect(ctx, cx - 88, cy - 30, 176, 60, 14)
      ctx.fill()
      ctx.stroke()
      const lamps = [
        { x: cx - 52, col: '#ef4444', on: tags['Q0.0'] },
        { x: cx, col: '#eab308', on: tags['Q0.1'] },
        { x: cx + 52, col: '#22c55e', on: tags['Q0.2'] },
      ]
      for (const lp of lamps) {
        if (lp.on) {
          ctx.globalAlpha = 0.28
          dot(ctx, lp.x, cy, 26, lp.col)
          ctx.globalAlpha = 1
        }
        ctx.fillStyle = lp.on ? lp.col : '#0f172a'
        ctx.strokeStyle = '#334155'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(lp.x, cy, 17, 0, TAU)
        ctx.fill()
        ctx.stroke()
      }
      break
    }
    case 'conveyor': {
      const x0 = 24
      const cw = Math.max(160, aw - 48)
      const cy = h / 2 + 12
      ctx.fillStyle = '#1e293b'
      ctx.strokeStyle = '#475569'
      ctx.lineWidth = 2
      roundRect(ctx, x0, cy, cw, 20, 10)
      ctx.fill()
      ctx.stroke()
      const bx = x0 + (plant.boxPos / 100) * (cw - 28)
      ctx.fillStyle = '#d97706'
      ctx.strokeStyle = '#fde68a'
      ctx.lineWidth = 1.5
      ctx.fillRect(bx, cy - 28, 28, 26)
      ctx.strokeRect(bx, cy - 28, 28, 26)
      const sx = x0 + cw * 0.52
      const sensor = tags['I0.0']
      ctx.fillStyle = sensor ? '#34d399' : '#ef4444'
      ctx.fillRect(sx - 4, 14, 8, 18)
      ctx.strokeStyle = sensor ? '#34d399' : 'rgba(239,68,68,0.4)'
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.moveTo(sx, 32)
      ctx.lineTo(sx, cy)
      ctx.stroke()
      ctx.setLineDash([])
      const ct = st.counters.C0
      ctx.fillStyle = '#e2e8f0'
      ctx.font = 'bold 12px monospace'
      ctx.fillText(`COUNT: ${ct.cv}/${ct.pv}`, x0, 26)
      break
    }
    case 'motor':
    case 'stardelta': {
      const mr = Math.min(44, h * 0.38)
      const mx = Math.max(mr + 12, aw * 0.3)
      const my = h / 2
      const on = tags['Q0.0']
      ctx.fillStyle = '#132036'
      ctx.strokeStyle = on ? '#10b981' : '#475569'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(mx, my, mr, 0, TAU)
      ctx.fill()
      ctx.stroke()
      ctx.save()
      ctx.translate(mx, my)
      ctx.rotate(plant.motorAngle)
      ctx.strokeStyle = on ? '#22d3ee' : '#64748b'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(-mr + 8, 0)
      ctx.lineTo(mr - 8, 0)
      ctx.moveTo(0, -mr + 8)
      ctx.lineTo(0, mr - 8)
      ctx.stroke()
      ctx.restore()
      ctx.font = 'bold 12px monospace'
      ctx.fillStyle = on ? '#34d399' : '#94a3b8'
      const text =
        mode === 'stardelta'
          ? tags['Q0.2']
            ? 'MODE: DELTA (Δ) FULL SPEED'
            : tags['Q0.1']
              ? 'MODE: STAR (Y) STARTING'
              : 'STOPPED'
          : on
            ? 'MOTOR: RUNNING'
            : tags['Q0.1']
              ? 'FAULT: OVERLOAD!'
              : 'MOTOR: STOPPED'
      ctx.fillText(text, mx + mr + 18, my - 6)
      ctx.fillStyle = '#94a3b8'
      ctx.font = '10.5px monospace'
      ctx.fillText(on ? 'KM1 = ON' : 'KM1 = OFF', mx + mr + 18, my + 14)
      break
    }
  }
}
