import { circuitEn } from '../../circuit-common/i18n/en'
import type { Messages } from './he'

export const en: Messages = {
  title: 'Digital systems',
  ...circuitEn,
  groups: {
    control: 'Control and wiring',
    gates: 'Logic gates',
    sequential: 'Sequential and combinational',
    helpers: 'Analog helper parts',
  },
  legend: '🔵 logic HIGH (1) · ⚫ logic LOW (0) · ▸ signal flow',
  analyzer: {
    title: '📈 Logic analyzer',
    view: '📈 Logic analyzer',
    waiting: 'Waiting for digital signals...',
    channels: 'Channels',
    high: '1 (HIGH)',
    low: '0 (LOW)',
    plot: 'Timing diagram of the signals',
  },
  truth: {
    title: '📋 Truth table',
    view: '📋 Truth table',
    generate: '⚡ Generate truth table',
    empty: 'Press "⚡ Generate truth table" to work out every input combination and its outputs.',
    noInputs: 'The board has no logic inputs. Add a logic input to generate a truth table.',
    noOutputs: 'The board has no output lamps. Add an output lamp to generate a truth table.',
    sequential: 'This circuit is sequential (flip-flop, latch, 555 or clock): every row starts from the state stored when the table was generated, with clocks frozen. The results depend on that state.',
    unsettled: 'Rows marked ⚠ did not settle (oscillation or a long delay).',
    ignored: 'Only the first 5 inputs were used; {{count}} more stayed at their current level.',
    unsettledRow: 'Not settled',
  },
}
