import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import type { he as analogHe } from '../labs/analog/i18n/he'
import type { he as arduinoHe } from '../labs/arduino/i18n/he'
import type { he as controlHe } from '../labs/control/i18n/he'
import type { he as digitalHe } from '../labs/digital/i18n/he'
import type { he as plcHe } from '../labs/plc/i18n/he'
import { en } from './locales/en'
import { he, type Messages } from './locales/he'

export const LANGUAGES = ['he', 'en'] as const
export type Language = (typeof LANGUAGES)[number]
export const DEFAULT_LANGUAGE: Language = 'he'
const STORAGE_KEY = 'glab.lang'

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: {
      translation: Messages
      analog: typeof analogHe
      digital: typeof digitalHe
      control: typeof controlHe
      arduino: typeof arduinoHe
      plc: typeof plcHe
    }
  }
}

function applyDocumentLanguage(lng: string) {
  const root = document.documentElement
  root.lang = lng
  root.dir = i18n.dir(lng)
}

i18n.on('languageChanged', applyDocumentLanguage)

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    // Each lab keeps its strings in src/labs/<lab>/i18n/ (namespace = lab id) and adds them with addLabStrings when
    // its code loads, so they ship in the lab's lazy chunk rather than the entry chunk.
    resources: { he: { translation: he }, en: { translation: en } },
    ns: ['translation'],
    defaultNS: 'translation',
    supportedLngs: [...LANGUAGES],
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    fallbackLng: DEFAULT_LANGUAGE,
    initAsync: false,
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: STORAGE_KEY,
      caches: ['localStorage'],
    },
  })

export type LabNamespace = 'analog' | 'digital' | 'control' | 'arduino' | 'plc'

/** Registers a lab's he and en strings; called by the lab's i18n module, once per namespace. */
export function addLabStrings(ns: LabNamespace, heStrings: object, enStrings: object) {
  if (!i18n.hasResourceBundle('he', ns)) i18n.addResourceBundle('he', ns, heStrings)
  if (!i18n.hasResourceBundle('en', ns)) i18n.addResourceBundle('en', ns, enStrings)
}

export function currentLanguage(): Language {
  const lng = i18n.resolvedLanguage
  return lng === 'en' || lng === 'he' ? lng : DEFAULT_LANGUAGE
}

export default i18n
