import { useTranslation } from 'react-i18next'
import { DemoWorkspace } from '../../workspace/demo/DemoWorkspace'

// Shows the shared workspace on demo items until the analog lab's own parts plug in.
export default function AnalogLab() {
  const { t } = useTranslation()
  return <DemoWorkspace title={t('labs.analog')} />
}
