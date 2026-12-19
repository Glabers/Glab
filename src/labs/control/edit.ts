import type { WorkspaceApi } from '../../workspace'
import type { ControlItem } from './model'

/** One undo step for an edit that touches several items, without clearing the chosen preset as ws.setItems
 * would (a line that replaces another, a summing junction changing its inputs). */
export function commitItems(ws: WorkspaceApi<ControlItem>, items: readonly ControlItem[]): boolean {
  if (ws.busy()) return false
  ws.beginTransient()
  ws.setTransient({ items })
  ws.endTransient(true)
  return true
}
