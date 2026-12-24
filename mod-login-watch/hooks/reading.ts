const DAY_MS = 24 * 60 * 60 * 1000

/** What `claude auth status` says about the claude.ai login. */
export type Reading =
  /** `from` and `to`: the earliest and latest end, in epoch ms; null when no date is known. */
  | { state: 'in'; from: number | null; to: number | null }
  | { state: 'out' }
  /** Another credential is active (API key, token, cloud provider). */
  | { state: 'other' }
  | { state: 'unknown' }

/**
 * Reads the JSON and the `--text` output. Only the text has the earlier date:
 *   Sign-in ends: between 2027-01-19 and 2027-01-22 (2027-01-22T09:44:48.824Z)
 *   Sign-in ends: any day now, by 2027-01-22 ...
 */
export function parse(json: string, text: string, now: number): Reading {
  let status: Record<string, unknown>

  try {
    status = JSON.parse(json)
  } catch {
    return { state: 'unknown' }
  }

  if (typeof status?.loggedIn !== 'boolean') return { state: 'unknown' }

  if (!status.loggedIn || status.authMethod !== 'claude.ai') {
    return { state: status.loggedIn && status.storedClaudeAiLogin === true ? 'other' : 'out' }
  }

  const line = /^Sign-in\b.*$/m.exec(text)?.[0] ?? ''
  const dates = (line.match(/\d{4}-\d{2}-\d{2}/g) ?? []).map(date => Date.parse(date)).filter(Number.isFinite)
  const exact = Date.parse(String(status.loginExpiresAt))
  const to = Number.isFinite(exact) ? exact : dates.length > 0 ? Math.max(...dates) : null
  const isDue = /any day now|may have ended/.test(line)
  const from = isDue ? Math.min(now, to ?? now) : dates.length > 0 ? Math.min(...dates) : to

  return { state: 'in', from, to }
}

/** The status line for a reading; undefined when there is nothing to say. */
export function describe(reading: Reading, now: number): { line: string | undefined; isUrgent: boolean } {
  if (reading.state === 'out' || reading.state === 'other') return { line: undefined, isUrgent: false }

  if (reading.state === 'unknown' || reading.from === null) {
    return { line: 'Login claude.ai: không rõ ngày hết hạn', isUrgent: false }
  }

  const left = reading.from - now

  if (left > 7 * DAY_MS) return { line: undefined, isUrgent: false }

  const isUrgent = left <= 3 * DAY_MS

  if (left > 0) return { line: `Login claude.ai còn ${Math.ceil(left / DAY_MS)} ngày · chạy /login`, isUrgent }

  return reading.to !== null && reading.to <= now
    ? { line: 'Login claude.ai đã hết hạn · chạy /login', isUrgent }
    : { line: 'Login claude.ai có thể hết hạn bất kỳ lúc nào · chạy /login', isUrgent }
}
