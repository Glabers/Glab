import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import { en as analogEn } from '../labs/analog/i18n/en'
import { he as analogHe } from '../labs/analog/i18n/he'
import { en as arduinoEn } from '../labs/arduino/i18n/en'
import { he as arduinoHe } from '../labs/arduino/i18n/he'
import { en as controlEn } from '../labs/control/i18n/en'
import { he as controlHe } from '../labs/control/i18n/he'
import { en as digitalEn } from '../labs/digital/i18n/en'
import { he as digitalHe } from '../labs/digital/i18n/he'
import { en as plcEn } from '../labs/plc/i18n/en'
import { he as plcHe } from '../labs/plc/i18n/he'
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
    resources: {
      // Each lab keeps its strings in src/labs/<lab>/i18n/ (namespace = lab id), so labs never edit the same file.
      he: { translation: he, analog: analogHe, digital: digitalHe, control: controlHe, arduino: arduinoHe, plc: plcHe },
      en: { translation: en, analog: analogEn, digital: digitalEn, control: controlEn, arduino: arduinoEn, plc: plcEn },
    },
    ns: ['translation', 'analog', 'digital', 'control', 'arduino', 'plc'],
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

export function currentLanguage(): Language {
  const lng = i18n.resolvedLanguage
  return lng === 'en' || lng === 'he' ? lng : DEFAULT_LANGUAGE
}

export default i18n
