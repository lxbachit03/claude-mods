import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const END = Date.parse('2027-01-19')
const LATER = '2027-01-22T09:44:48.824Z'
const RANGE = `Login method: Claude Team account\nSign-in ends: between 2027-01-19 and 2027-01-22 (${LATER})\n`

const IN = {
  json: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', storedClaudeAiLogin: true, loginExpiresAt: LATER, email: 'me@example.com' }),
  text: RANGE,
}
const OUT = { json: JSON.stringify({ loggedIn: false, authMethod: 'none' }), text: 'Not logged in.' }
const NO_DATE = {
  json: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', storedClaudeAiLogin: true }),
  text: 'Login method: Claude Team account',
}
const RENEWED = {
  json: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', storedClaudeAiLogin: true, loginExpiresAt: '2027-02-20T00:00:00.000Z' }),
  text: 'Sign-in ends: between 2027-02-17 and 2027-02-20 (2027-02-20T00:00:00.000Z)',
}

/** The engine beneath the mod: a clock, a store and a scripted `claude auth status`. */
function world(on: On, now: number, entries: Record<string, unknown> = {}) {
  const clock = mock.clock(on, { now })
  // These see what is written; mock.store, beneath them, keeps it.
  const store = new Map<string, unknown>()
  for (const key of ['record', 'notifiedOn']) {
    on('store.set', { key }, ($, e, next) => {
      store.set(e.key, e.value)
      return next(e)
    })
  }
  mock.store(on, entries)
  const seen = {
    auth: IN as { json: string; text: string } | 'fails',
    status: undefined as string | undefined,
    statusCalls: 0,
    toasts: [] as string[],
    notices: [] as string[],
    argv: [] as string[],
  }
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('process.run', ($, e) => {
    seen.argv.push(e.argv.join(' '))
    if (seen.auth === 'fails') return { deny: 'cannot start' }
    const stdout = e.argv.includes('--text') ? seen.auth.text : seen.auth.json
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.status', ($, e) => {
    seen.status = e.text
    seen.statusCalls += 1
    return { value: undefined }
  })
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.notify', ($, e) => {
    seen.notices.push(e.text)
    return { value: { isSent: true, channel: 'client' } }
  })
  return { clock, store, seen }
}

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const

for (const [days, line, alerts] of [
  [8, undefined, 0],
  [7, 'Login claude.ai còn 7 ngày · chạy /login', 0],
  [3, 'Login claude.ai còn 3 ngày · chạy /login', 1],
] as const) {
  test(`${days} days before the earlier date`, async ($, on) => {
    const { clock, seen } = world(on, END - days * DAY - 1)
    await $.session.start(START)
    await clock.advance(1)
    expect(seen.statusCalls).toBe(1)
    expect(seen.status).toBe(line)
    expect(seen.toasts.length).toBe(alerts)
    expect(seen.notices.length).toBe(alerts)
  })
}

test('between the two dates it may end any day', async ($, on) => {
  const { clock, seen } = world(on, END + DAY)
  seen.auth = { ...IN, text: 'Sign-in ends: any day now, by 2027-01-22 (' + LATER + ')' }
  await $.session.start(START)
  await clock.advance(1)
  expect(seen.status).toBe('Login claude.ai có thể hết hạn bất kỳ lúc nào · chạy /login')
  expect(seen.notices.length).toBe(1)
})

test('an ended login', async ($, on) => {
  const { clock, seen } = world(on, Date.parse(LATER) + DAY)
  await $.session.start(START)
  await clock.advance(1)
  expect(seen.status).toBe('Login claude.ai đã hết hạn · chạy /login')
  expect(seen.notices.length).toBe(1)
})

test('no date is said and recorded as unknown', async ($, on) => {
  const { clock, store, seen } = world(on, END)
  seen.auth = NO_DATE
  await $.session.start(START)
  await clock.advance(1)
  expect(seen.status).toBe('Login claude.ai: không rõ ngày hết hạn')
  expect(seen.notices.length).toBe(0)
  expect(store.get('record')).toEqual(expect.objectContaining({ state: 'in', endsAt: 'không rõ' }))
})

test('a new login clears the warning at the next check', async ($, on) => {
  const { clock, seen } = world(on, END - 5 * DAY)
  await $.session.start(START)
  await clock.advance(1)
  expect(seen.status).toBe('Login claude.ai còn 5 ngày · chạy /login')
  seen.auth = RENEWED
  await clock.advance(6 * HOUR)
  expect(seen.statusCalls).toBe(2)
  expect(seen.status).toBeUndefined()
})

test('one alert a day, and again the next day', async ($, on) => {
  const { clock, seen } = world(on, new Date(2027, 0, 17, 1).getTime())
  await $.session.start(START)
  await clock.advance(1)
  await clock.advance(6 * HOUR)
  expect(seen.statusCalls).toBe(2)
  expect(seen.toasts.length).toBe(1)
  expect(seen.notices.length).toBe(1)
  await clock.advance(24 * HOUR)
  expect(seen.notices.length).toBe(2)
})

test('another session that alerted today keeps this one quiet', async ($, on) => {
  const { clock, seen } = world(on, new Date(2027, 0, 17, 1).getTime(), { notifiedOn: '2027-1-17' })
  await $.session.start(START)
  await clock.advance(1)
  expect(seen.status).toMatch(/chạy \/login/)
  expect(seen.notices.length).toBe(0)
})

test('a lost login is recorded once, with the known date and nothing personal', async ($, on) => {
  const { clock, store, seen } = world(on, END - 10 * DAY)
  await $.session.start(START)
  await clock.advance(1)
  seen.auth = 'fails'
  await clock.advance(6 * HOUR)
  expect((store.get('record') as { losses: unknown[] }).losses).toEqual([])
  seen.auth = OUT
  await clock.advance(6 * HOUR)
  await clock.advance(6 * HOUR)
  expect((store.get('record') as { losses: unknown[] }).losses).toEqual([
    { at: new Date(END - 10 * DAY + 12 * HOUR).toISOString(), endsAt: '2027-01-19T00:00:00.000Z' },
  ])
  expect(JSON.stringify([...store])).not.toMatch(/example\.com/)
})

test('a run with nobody at the prompt records, and alerts nobody', async ($, on) => {
  const { clock, store, seen } = world(on, END - DAY)
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await clock.advance(1)
  expect(store.has('record')).toBe(true)
  expect(store.has('notifiedOn')).toBe(false)
  expect(seen.statusCalls).toBe(0)
  expect(seen.argv).toEqual(['claude auth status --json', 'claude auth status --text'])
})
