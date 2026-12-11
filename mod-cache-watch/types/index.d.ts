export type CacheEntry = {
  /** When the request that last wrote or read the cache was sent ($.clock.now() ms). */
  at: number
  /** Cache lifetime counted from `at`. */
  ttlMs: number
  /** True when the lifetime was not reported and was carried over or assumed. */
  isTtlGuessed: boolean
  /** Prefix size in the cache: read + written tokens of that request. */
  tokens: number
  /** Model id that answered. */
  model: string
}

declare module 'claude-code' {
  interface PluginState {
    'mod-cache-watch': {
      last: CacheEntry | null
      tick: number
      warnedAt: number
      isHidden: boolean
    }
  }
}
