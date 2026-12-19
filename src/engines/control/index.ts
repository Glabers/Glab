export type * from './types.ts'
export {
  BLOCK_DEFAULTS,
  BLOCK_TYPES,
  IMPULSE_WIDTH,
  RAMP_SLOPE_PER_AMP,
  blockFrequencyResponse,
  blockToTf,
  createBlock,
  inputCount,
  isBlockType,
  isNonlinear,
  isSource,
  outputCount,
  padeDelay,
} from './blocks.ts'
export {
  cDiv,
  cMul,
  parseCoefficients,
  polyAdd,
  polyClean,
  polyDegree,
  polyEval,
  polyEvalComplex,
  polyMul,
  polyScale,
  polySub,
  polyToString,
  ratAdd,
  ratDiv,
  ratEvalComplex,
  ratMul,
  ratNormalize,
  ratSub,
} from './poly.ts'
export { findRoots } from './roots.ts'
export { analyzeDiagram, classifyStability, logspace } from './analysis.ts'
export type { AnalysisOptions, BodeData, ControlAnalysis, Stability } from './analysis.ts'
export { simulateDiagram, sourceValue, stepMetrics } from './simulate.ts'
export type { SimulationOptions, SimulationResult, StepMetrics } from './simulate.ts'
export { LIVE_DISTURBANCE_DURATION, LiveSimulator } from './live.ts'
export type { LiveHistory, LiveOptions } from './live.ts'
export { CONTROL_PRESETS } from './presets.ts'
export type { ControlPreset, PresetLayout } from './presets.ts'
