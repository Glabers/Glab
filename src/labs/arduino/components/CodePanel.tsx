import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import type { ArduinoLab } from '../lab'

const SNIPPETS = [
  { label: 'pinMode', code: 'pinMode(13, OUTPUT);' },
  { label: 'digitalWrite', code: 'digitalWrite(13, HIGH);' },
  { label: 'digitalRead', code: 'digitalRead(2)' },
  { label: 'PWM', code: 'analogWrite(9, 128);' },
  { label: 'analogRead', code: 'analogRead(A0)' },
  { label: 'delay', code: 'delay(500);' },
  { label: 'Serial', code: 'Serial.println("OK");' },
] as const

const LINE_PX = 18

export function CodePanel({ lab }: { lab: ArduinoLab }) {
  const { t } = useTranslation('arduino')
  const code = useStore(lab.store, (s) => s.code)
  const error = useStore(lab.store, (s) => s.error)
  const editor = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const cursor = useRef<number | null>(null)
  const lines = code.split('\n').length

  const insert = (snippet: string) => {
    const ta = editor.current
    const start = ta?.selectionStart ?? code.length
    const end = ta?.selectionEnd ?? code.length
    cursor.current = start + snippet.length
    lab.setCode(code.slice(0, start) + snippet + code.slice(end))
  }

  // A controlled textarea moves the caret to the end on a new value; put it after the inserted snippet.
  useLayoutEffect(() => {
    const ta = editor.current
    if (!ta || cursor.current === null) return
    ta.focus()
    ta.selectionStart = ta.selectionEnd = cursor.current
    cursor.current = null
  }, [code])

  const goToLine = (line: number) => {
    const ta = editor.current
    if (!ta) return
    const all = ta.value.split('\n')
    const n = Math.min(Math.max(1, line), all.length)
    const start = all.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0)
    ta.focus()
    ta.setSelectionRange(start, start + all[n - 1].length)
    ta.scrollTop = Math.max(0, (n - 3) * LINE_PX)
  }

  return (
    <div className="ard-code">
      <div className="ard-snippets" role="group" aria-label={t('editor.snippets')}>
        {SNIPPETS.map((s) => (
          <button key={s.label} type="button" className="ws-btn ard-snippet" title={s.code} onClick={() => insert(s.code)}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="ard-editor-wrap">
        <div className="ard-gutter mono" ref={gutter} aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => (
            <div key={i} className={error?.line === i + 1 ? 'is-error' : undefined}>
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={editor}
          className="ard-editor"
          aria-label={t('editor.label')}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap="off"
          dir="ltr"
          value={code}
          onChange={(e) => lab.setCode(e.currentTarget.value)}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop
          }}
        />
      </div>
      {error && (
        <button type="button" className="ard-error-bar" title={t('error.goTo')} onClick={() => goToLine(error.line)} role="alert">
          <b>{error.kind === 'compile' ? t('error.compile') : t('error.runtime')}</b>
          {' · '}
          <span>{error.column ? t('error.atColumn', { line: error.line, column: error.column }) : t('error.at', { line: error.line })}</span>
          {': '}
          <bdi dir="ltr" className="mono">
            {error.message}
          </bdi>
        </button>
      )}
      <SerialMonitor lab={lab} />
    </div>
  )
}

function SerialMonitor({ lab }: { lab: ArduinoLab }) {
  const { t } = useTranslation('arduino')
  const text = useStore(lab.store, (s) => s.serialText)
  const dropped = useStore(lab.store, (s) => s.serialDropped)
  const log = useRef<HTMLPreElement>(null)
  const pinned = useRef(true)

  useLayoutEffect(() => {
    const el = log.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [text])

  return (
    <section className="ard-serial" aria-label={t('serial.heading')}>
      <div className="ard-serial-head">
        <span>📟 {t('serial.heading')}</span>
        <button type="button" className="ws-btn ard-small" onClick={lab.clearSerial}>
          {t('serial.clear')}
        </button>
      </div>
      <pre
        ref={log}
        className="ard-serial-log mono"
        data-testid="serial-log"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
      >
        {dropped > 0 && (
          <span className="ard-serial-trim">
            {t('serial.trimmed', { count: dropped })}
            {'\n'}
          </span>
        )}
        {text}
      </pre>
    </section>
  )
}
