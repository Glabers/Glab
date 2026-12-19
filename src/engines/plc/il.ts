import type { Contact, Program } from './program.ts'

const pad3 = (n: number) => String(n).padStart(3, '0')

function edgeNote(c: Contact): string {
  if (c.type === 'P') return '  (* RISING *)'
  if (c.type === 'N') return '  (* FALLING *)'
  return ''
}

/**
 * The program as IEC 61131-3 Instruction List. Branches are written as OR/ORN of their first
 * cell after the column they join, which matches the scan for branches starting at column 0.
 */
export function generateIL(program: Program): string {
  const lines = ['(* IEC 61131-3 Instruction List *)']
  program.rungs.forEach((r, ri) => {
    lines.push(`\n(* RUNG ${pad3(ri)}: ${r.comment} *)`)
    let first = true
    r.cols.forEach((c, ci) => {
      if (c.type === 'EMPTY') return
      const op = first ? (c.type === 'NC' ? 'LDN' : 'LD') : c.type === 'NC' ? 'ANDN' : 'AND'
      lines.push(`  ${op.padEnd(5)} ${c.tag}${edgeNote(c)}`)
      first = false
      for (const b of r.branches) {
        if (b.toCol !== ci) continue
        const bc = b.cells[0]
        if (!bc) continue
        lines.push(`  ${(bc.type === 'NC' ? 'ORN' : 'OR').padEnd(5)} ${bc.tag}`)
      }
    })
    const o = r.out
    switch (o.type) {
      case 'COIL':
        lines.push(`  ST    ${o.tag}`)
        break
      case 'NCOIL':
        lines.push(`  STN   ${o.tag}`)
        break
      case 'SET':
        lines.push(`  S     ${o.tag}`)
        break
      case 'RESET':
        lines.push(`  R     ${o.tag}`)
        break
      case 'TON':
      case 'TOF':
        lines.push(`  ${o.type}   ${o.tag}, PT:=T#${o.pt}s`)
        break
      case 'CTU':
        lines.push(`  CTU   ${o.tag}, PV:=${o.pv}`)
        break
    }
  })
  return lines.join('\n')
}
