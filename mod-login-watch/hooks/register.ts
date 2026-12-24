import type { EngineInterface, Register } from 'claude-code'

import { describe, parse } from './reading'
import type { Reading } from './reading'

const CHECK_MS = 6 * 60 * 60 * 1000
const MAX_LOSSES = 50
const UNKNOWN = 'không rõ'

type Loss = { at: string; endsAt: string }
/** The `record` key of `$.store`, shared by every session on this machine. */
type LoginRecord = {
  state: 'in' | 'out' | 'other'
  checkedAt: string
  /** The earliest end this check read. */
  endsAt: string
  /** The last date read for this login, kept when a later check cannot read one. */
  knownEndsAt: string
  losses: Loss[]
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    // On a timer, so the first prompt does not wait for the command.
    $.clock.after(1, () => void check($, e.isInteractive))
    $.clock.every(CHECK_MS, () => void check($, e.isInteractive))

    return result
  })
}

async function check($: EngineInterface, isInteractive: boolean): Promise<void> {
  try {
    const now = await $.clock.now()
    const reading = await readLogin($, now)
    const { line, isUrgent } = describe(reading, now)
    if (isInteractive) $.ui.status(line)
    await record($, reading, now)

    if (isInteractive && line !== undefined && isUrgent && (await claimToday($, now))) {
      $.ui.toast(line, { timeoutMs: 15_000 })
      await $.ui.notify(line, { title: 'Claude Code' })
    }
  } catch (error) {
    $.ui.log(`check failed: ${error instanceof Error ? error.message : 'error'}`, { to: 'debug' })
  }
}

async function readLogin($: EngineInterface, now: number): Promise<Reading> {
  try {
    const json = await $.process.run(['claude', 'auth', 'status', '--json'])
    const text = await $.process.run(['claude', 'auth', 'status', '--text'])

    return parse(json.stdout, text.stdout, now)
  } catch {
    return { state: 'unknown' }
  }
}

/** Keeps the state, and adds a loss when a login that was there is gone. */
async function record($: EngineInterface, reading: Reading, now: number): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { value, version } = await $.store.get('record', { isVersioned: true })
    const { isSet } = await $.store.set('record', nextRecord(value as LoginRecord | undefined, reading, now), {
      ifVersion: version,
    })

    if (isSet) return
  }
}

function nextRecord(before: LoginRecord | undefined, reading: Reading, now: number): LoginRecord {
  const checkedAt = new Date(now).toISOString()
  // An unreadable status is no evidence of a lost login: the state stays.
  const state = reading.state === 'unknown' ? (before?.state ?? 'other') : reading.state
  const endsAt = reading.state === 'in' && reading.from !== null ? new Date(reading.from).toISOString() : UNKNOWN
  const isNewLogin = state === 'in' && before?.state === 'out'
  const known = isNewLogin ? UNKNOWN : (before?.knownEndsAt ?? UNKNOWN)
  const losses = before?.losses ?? []
  const isLost = before?.state === 'in' && state === 'out'

  return {
    state,
    checkedAt,
    endsAt,
    knownEndsAt: endsAt === UNKNOWN ? known : endsAt,
    losses: isLost ? [...losses, { at: checkedAt, endsAt: known }].slice(-MAX_LOSSES) : losses,
  }
}

/** True for one session a day on this machine. */
async function claimToday($: EngineInterface, now: number): Promise<boolean> {
  const date = new Date(now)
  const today = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
  const { value, version } = await $.store.get('notifiedOn', { isVersioned: true })

  if (value === today) return false

  return (await $.store.set('notifiedOn', today, { ifVersion: version })).isSet
}
