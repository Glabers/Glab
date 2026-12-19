import type { WorkspaceApi } from '../../workspace'
import type { ControlItem } from './model'

/**
 * Records a whole-board change as one undo step without clearing the chosen preset (ws.setItems would). Used for edits
 * that touch several items at once: a new line that replaces another, a summing junction changing its inputs.
 */
export function commitItems(ws: WorkspaceApi<ControlItem>, items: readonly ControlItem[]): boolean {
  if (ws.busy()) return false
  ws.beginTransient()
  ws.setTransient({ items })
  ws.endTransient(true)
  return true
}
