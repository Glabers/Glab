import { ArduinoLabView } from './components/ArduinoLabView'
import { createArduinoLab, type ArduinoLab } from './lab'

// One lab per page session, so the board, code, Serial output and camera survive switching tabs.
const lab: ArduinoLab = createArduinoLab()

export default function ArduinoLabPage() {
  return <ArduinoLabView lab={lab} />
}
