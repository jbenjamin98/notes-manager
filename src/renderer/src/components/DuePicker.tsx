import { useState } from 'react'
import { duePresets, todayIso } from '../format'

/**
 * Due date choices: Today, Tomorrow, End of week, 7 days, or a custom date. The chosen one is
 * highlighted; "No date" clears it. `dark` is for the 3D world's panels.
 */
export default function DuePicker({
  value,
  onChange,
  dark = false,
  allowClear = true
}: {
  value: string | null | undefined
  onChange: (due: string | null) => void
  dark?: boolean
  allowClear?: boolean
}): React.JSX.Element {
  const presets = duePresets(todayIso())
  const hit = presets.find((p) => p.date === value)
  const [custom, setCustom] = useState(false)
  const showCustom = custom || (!!value && !hit)
  const chip = (on: boolean): string =>
    `rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
      dark
        ? on
          ? 'border-sky-400 bg-sky-500/60 text-white'
          : 'border-white/25 text-white/75 hover:bg-white/10'
        : on
          ? 'border-accent bg-accent/15 text-accent'
          : 'border-line text-muted hover:bg-hover hover:text-fg'
    }`
  return (
    <div role="group" aria-label="Due date" className="flex flex-wrap items-center gap-1.5">
      {presets.map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={hit?.id === p.id}
          title={p.date}
          className={chip(hit?.id === p.id)}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setCustom(false)
            onChange(p.date)
          }}
        >
          {p.label}
        </button>
      ))}
      <button
        type="button"
        aria-pressed={showCustom}
        className={chip(showCustom)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setCustom(true)}
      >
        Custom
      </button>
      {showCustom && (
        <input
          type="date"
          aria-label="Custom due date"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value || null)}
          className={`rounded-md border px-1.5 py-0.5 text-xs ${dark ? 'border-white/25 bg-black/40 text-white' : 'border-line bg-field'}`}
        />
      )}
      {allowClear && value && (
        <button
          type="button"
          className={`text-xs ${dark ? 'text-white/60 hover:text-white' : 'text-muted hover:text-fg'}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setCustom(false)
            onChange(null)
          }}
        >
          No date
        </button>
      )}
    </div>
  )
}
