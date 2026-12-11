import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { CacheEntry } from '../types'

const last = atom({ plugin: 'mod-cache-watch', key: 'last' } as const, null)
const tick = atom({ plugin: 'mod-cache-watch', key: 'tick' } as const, 0)
const warnedAt = atom({ plugin: 'mod-cache-watch', key: 'warnedAt' } as const, 0)
const isHidden = atom({ plugin: 'mod-cache-watch', key: 'isHidden' } as const, false)

const MIN = 60_000
const TTL_5M = 5 * MIN
const TTL_1H = 60 * MIN
const WARN_MS = 5 * MIN

/**
 * USD per million tokens: base input and cache read. Cache writes cost
 * 1.25x base input (5-minute entry) or 2x base input (1-hour entry).
 * First-party API list prices, 2026-11; partner platforms differ.
 */
const PRICES: { match: string; input: number; read: number }[] = [
  { match: 'fable-5-2', input: 8, read: 0.2 },
  { match: 'mythos-5-2', input: 8, read: 0.2 },
  { match: 'opus-5-5', input: 4, read: 0.2 },
  { match: 'sonnet-5-5', input: 2, read: 0.1 },
  { match: 'haiku-5-5', input: 0.1, read: 0.01 },
]

const priceOf = (model: string) => PRICES.find(p => model.includes(p.match)) ?? null

const usd = (n: number) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`)

const clockText = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

const kTokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))

/** Cost of the next request's cached prefix: if still cached (read) and if expired (rewrite). */
const costs = (entry: CacheEntry) => {
  const price = priceOf(entry.model)
  if (price === null) return null
  const writeRate = price.input * (entry.ttlMs === TTL_1H ? 2 : 1.25)
  return {
    read: (entry.tokens * price.read) / 1e6,
    rewrite: (entry.tokens * writeRate) / 1e6,
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mod-cache-watch',
      description: 'Show or hide the prompt cache status band',
    })

    const result = await next(e)

    $.clock.every(1000, () => {
      void (async () => {
        const now = await $.clock.now()
        await update($, tick, () => now)

        const entry = await read($, last)
        if (entry === null) return
        const left = entry.at + entry.ttlMs - now
        const warned = await read($, warnedAt)

        if (left > 0 && left <= WARN_MS && warned !== entry.at) {
          await update($, warnedAt, () => entry.at)
          const c = costs(entry)
          const extra = c ? ` If it expires, the next request costs ~${usd(c.rewrite)} instead of ~${usd(c.read)}.` : ''
          const text = `Prompt cache expires in ${clockText(left)}. Send a request to keep it warm.${extra}`
          $.ui.toast(text, { timeoutMs: 15_000 })
          void $.ui.notify(text, { title: 'Prompt cache expiring soon' })
        }

        if (left <= 0 && warned !== -entry.at) {
          await update($, warnedAt, () => -entry.at)
          $.ui.toast('Prompt cache expired. The next request rewrites the whole cache.', { timeoutMs: 10_000 })
        }
      })()
    })

    return result
  })

  on('command.run', { command: 'mod-cache-watch' }, async $ => {
    const isNowHidden = await update($, isHidden, hidden => !hidden)

    return { text: isNowHidden ? 'Cache status band hidden. Run /mod-cache-watch to show it.' : 'Cache status band shown.' }
  })

  on('turn.step', async function*($, e, next) {
    const sentAt = await $.clock.now()
    const result = yield* next(e)

    // Only the main thread's cache; subagents keep entries of their own.
    if (e.agentId !== undefined) return result

    const usage = result.usage
    if (usage === null) return result

    const tokens = usage.cache_read_input_tokens + usage.cache_creation_input_tokens
    if (tokens === 0) return result

    const previous = await read($, last)
    let ttlMs: number
    let isTtlGuessed = false
    if ((usage.ephemeral_1h_input_tokens ?? 0) > 0) {
      ttlMs = TTL_1H
    } else if ((usage.ephemeral_5m_input_tokens ?? 0) > 0) {
      ttlMs = TTL_5M
    } else {
      // A read alone does not report the lifetime: keep the last known one.
      ttlMs = previous?.ttlMs ?? TTL_5M
      isTtlGuessed = previous === null || previous.isTtlGuessed
    }

    const entry: CacheEntry = { at: sentAt, ttlMs, isTtlGuessed, tokens, model: usage.model }
    await update($, last, () => entry)

    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const entry = await read($, last)
    if (e.props.hasSurvey || entry === null || (await read($, isHidden))) {
      return next(e)
    }

    const now = (await read($, tick)) || (await $.clock.now())
    const left = entry.at + entry.ttlMs - now
    const isActive = left > 0
    const isWarning = isActive && left <= WARN_MS
    const c = costs(entry)
    const ttlLabel = `${entry.ttlMs === TTL_1H ? '1h' : '5m'}${entry.isTtlGuessed ? '?' : ''}`

    const { Box, Button, Text } = $.ui.resolve(e)

    const status = isActive
      ? `${isWarning ? '⚠ ' : '● '}Cache active · ${clockText(left)} left (TTL ${ttlLabel})`
      : '○ Cache expired'
    const price = c
      ? isActive
        ? ` · ${kTokens(entry.tokens)} tokens · keep: ~${usd(c.read)} · if expired: ~${usd(c.rewrite)}`
        : ` · next request rewrites ${kTokens(entry.tokens)} tokens: ~${usd(c.rewrite)}`
      : ` · ${kTokens(entry.tokens)} tokens · no price for ${entry.model}`

    return (
      <Box>
        <Text color={isActive ? (isWarning ? 'warning' : 'success') : 'error'} bold={isWarning}>
          {status}
        </Text>
        <Text dimColor>
          {price} (estimate){' '}
        </Text>
        <Button key="hide" label="Hide"onPress={() => update($, isHidden, () => true)} />
      </Box>
    )
  })
}
