export const INPUT_TAGS = ['I0.0', 'I0.1', 'I0.2', 'I0.3', 'I0.4', 'I0.5', 'I0.6', 'I0.7'] as const
export const OUTPUT_TAGS = ['Q0.0', 'Q0.1', 'Q0.2', 'Q0.3', 'Q0.4', 'Q0.5', 'Q0.6', 'Q0.7'] as const
export const MEMORY_TAGS = ['M0.0', 'M0.1', 'M0.2', 'M0.3'] as const
export const TIMER_TAGS = ['T0', 'T1', 'T2', 'T3'] as const
export const COUNTER_TAGS = ['C0', 'C1', 'C2', 'C3'] as const

export type InputTag = (typeof INPUT_TAGS)[number]
export type OutputTag = (typeof OUTPUT_TAGS)[number]
export type MemoryTag = (typeof MEMORY_TAGS)[number]
export type TimerTag = (typeof TIMER_TAGS)[number]
export type CounterTag = (typeof COUNTER_TAGS)[number]
export type Tag = InputTag | OutputTag | MemoryTag | TimerTag | CounterTag

export const ALL_TAGS: readonly Tag[] = [
  ...INPUT_TAGS,
  ...OUTPUT_TAGS,
  ...MEMORY_TAGS,
  ...TIMER_TAGS,
  ...COUNTER_TAGS,
]

export type TagKind = 'input' | 'output' | 'memory' | 'timer' | 'counter'

export function isTag(value: string): value is Tag {
  return (ALL_TAGS as readonly string[]).includes(value)
}

export function tagKind(tag: Tag): TagKind {
  switch (tag[0]) {
    case 'I':
      return 'input'
    case 'Q':
      return 'output'
    case 'M':
      return 'memory'
    case 'T':
      return 'timer'
    default:
      return 'counter'
  }
}

export function isTimerTag(tag: Tag): tag is TimerTag {
  return tagKind(tag) === 'timer'
}

export function isCounterTag(tag: Tag): tag is CounterTag {
  return tagKind(tag) === 'counter'
}
