export type CardPhase = 'working' | 'done' | 'failed'

/** One hand-off to the helper model, as the pane shows it. */
export type Card = {
  id: string
  /** The chat it happened in. */
  session: string
  /** The Nth note for the same path in this chat (1 for the first); absent on cards from before 0.9.6. */
  nth?: number
  /** 'file' (a Read) or 'connector' (an mcp__ tool). */
  part: 'file' | 'connector'
  /** File name or tool name. */
  label: string
  /** Full path or full tool name. */
  where: string
  /** Helper model's short name: Haiku or Sonnet. */
  helper: string
  phase: CardPhase
  /** The live line: "Haiku is reading 2 parts: 1 of 2 done", "Done", the failure. */
  state: string
  /** Estimated tokens Claude would have read. */
  before: number
  /** Estimated tokens Claude got instead; null until done. */
  after: number | null
  requests: number
  /** Helper cost at list price, an estimate; null when unknown. */
  usd: number | null
  startedAt: number
  endedAt: number
  /** The exact text Claude got, for "Show the notes". */
  notes: string
  /** Where the full connector result was saved, or ''. */
  full: string
}

declare module 'claude-code' {
  interface PluginState {
    'mod-read-router': {
      cards: Card[]
      /** The card whose notes are open, or ''. */
      open: string
      /** The mascot's picture number while a helper writes notes. */
      frame: number
    }
  }
}
