/** Dark plot area with a grid, as the prototype's dock graphs. Returns the inner box. */
export function plotGrid(ctx: CanvasRenderingContext2D, w: number, h: number, padL: number, padR: number, padT: number, padB: number, rows: number, cols: number) {
  ctx.fillStyle = '#060a14'
  ctx.fillRect(0, 0, w, h)
  const pw = Math.max(10, w - padL - padR)
  const ph = Math.max(10, h - padT - padB)
  ctx.strokeStyle = '#141f33'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let i = 0; i <= rows; i++) {
    const y = padT + (ph * i) / rows
    ctx.moveTo(padL, y)
    ctx.lineTo(padL + pw, y)
  }
  for (let i = 0; i <= cols; i++) {
    const x = padL + (pw * i) / cols
    ctx.moveTo(x, padT)
    ctx.lineTo(x, padT + ph)
  }
  ctx.stroke()
  ctx.strokeStyle = '#22304a'
  ctx.strokeRect(padL, padT, pw, ph)
  return { padL, padT, padR, padB, pw, ph }
}

export function formatTimeShort(t: number): string {
  if (!Number.isFinite(t)) return '0s'
  if (Math.abs(t) < 1) return `${(t * 1000).toFixed(0)}ms`
  return `${t.toFixed(2)}s`
}
