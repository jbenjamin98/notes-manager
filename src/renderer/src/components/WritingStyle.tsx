import { useEffect, useState } from 'react'

/**
 * How the Co-Pilot writes: like you. It learns a short style guide from what you wrote yourself
 * (your notes, the email you sent, your chat messages) and uses it for every reply and draft.
 * The guide is plain text you can edit; the writing it learned from is read once and never stored.
 */
export default function WritingStyle(): React.JSX.Element {
  const [guide, setGuide] = useState('')
  const [saved, setSaved] = useState('')
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)
  const [exclude, setExclude] = useState<string[]>([])
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let alive = true
    void window.api.invoke('voice:get').then((r) => {
      if (!alive || !r.ok) return
      setGuide(r.data.guide)
      setSaved(r.data.guide)
      setUpdatedAt(r.data.updatedAt)
    })
    void window.api
      .invoke('settings:get')
      .then((r) => alive && r.ok && setExclude(r.data.assistant.styleExclude))
    return () => {
      alive = false
    }
  }, [])

  const saveExclude = async (next: string[]): Promise<void> => {
    setExclude(next)
    const cur = await window.api.invoke('settings:get')
    if (cur.ok)
      await window.api.invoke('settings:update', {
        assistant: { ...cur.data.assistant, styleExclude: next }
      })
  }

  const learn = async (): Promise<void> => {
    setBusy(true)
    setNote(null)
    const r = await window.api.invoke('voice:learn')
    setBusy(false)
    if (r.ok && r.data.ok) {
      setGuide(r.data.guide)
      setSaved(r.data.guide)
      setUpdatedAt(new Date().toISOString())
      const c = r.data.counts
      setNote({
        ok: true,
        text: `Learned from ${c.email} emails, ${c.chat} chat messages and ${c.notes} notes.`
      })
    } else setNote({ ok: false, text: r.ok ? r.data.message : 'Could not learn your style.' })
  }

  const save = async (): Promise<void> => {
    await window.api.invoke('voice:save', { guide })
    setSaved(guide)
    setNote({ ok: true, text: 'Saved. The Co-Pilot writes with this from now on.' })
  }

  const btn =
    'rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:bg-hover disabled:opacity-50'
  return (
    <div className="space-y-3" data-testid="writing-style">
      <p className="text-sm text-muted">
        The Co-Pilot is your avatar, and it writes the way you do. It learns your style from your
        own notes, the email you sent and your chat messages (read once, never stored), and adapts
        to the channel and who it is for. Edit the guide below any time; your edits are kept.
      </p>
      <textarea
        aria-label="Writing style guide"
        value={guide}
        onChange={(e) => setGuide(e.target.value)}
        maxLength={1800}
        rows={7}
        placeholder="Nothing learned yet. Press Learn From My Writing, or describe your style here: how formal, how long, how you open and sign off."
        className="w-full resize-y rounded-lg border border-line bg-field px-3 py-2 text-sm outline-none focus:border-accent"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn} disabled={busy} onClick={() => void learn()}>
          {busy ? 'Reading Your Writing…' : guide ? 'Learn Again' : 'Learn From My Writing'}
        </button>
        <button className={btn} disabled={busy || guide === saved} onClick={() => void save()}>
          Save Changes
        </button>
        {updatedAt && (
          <span className="text-xs text-muted">
            Updated {new Date(updatedAt).toLocaleDateString()}
          </span>
        )}
      </div>
      {note && (
        <p role="status" className={`text-xs ${note.ok ? 'text-muted' : 'text-danger'}`}>
          {note.text}
        </p>
      )}
      <div>
        <h4 className="text-sm font-semibold">Never learn from</h4>
        <p className="mb-1.5 text-xs text-muted">
          People, folders or words. Anything that mentions one is left out.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {exclude.map((x) => (
            <span
              key={x}
              className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-xs"
            >
              {x}
              <button
                aria-label={`Remove ${x}`}
                className="text-muted hover:text-fg"
                onClick={() => void saveExclude(exclude.filter((e) => e !== x))}
              >
                ✕
              </button>
            </span>
          ))}
        </div>
        <form
          className="mt-1.5 flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            const w = word.trim()
            if (w && !exclude.includes(w)) void saveExclude([...exclude, w])
            setWord('')
          }}
        >
          <input
            aria-label="Add a person, folder or word to leave out"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            maxLength={80}
            placeholder="Add one…"
            className="min-w-0 flex-1 rounded-lg border border-line bg-field px-3 py-1.5 text-sm outline-none focus:border-accent"
          />
          <button className={btn} disabled={!word.trim()}>
            Add
          </button>
        </form>
      </div>
    </div>
  )
}
