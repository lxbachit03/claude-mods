/**
 * mod-subagent-router, harness build 0.4.0: based on Nhật Anh AI's usage mods 0.1.0.
 *
 * Harness changes: it routes only a subagent whose model nobody chose (no Agent
 * `model`, a built-in agent type, not a teammate, fork or resume), so a model
 * the caller or the harness set is never overridden; Haiku judges by default;
 * logs use $.fs (no /bin/sh); data goes to ~/.claude/usage-mods-harness/; the
 * pane opens only on /mod-subagent-router and closes on /mod-subagent-router pane off.
 *
 * Contains modified MIT-licensed code; the license and change notes are in
 * LICENSE.
 *
 * Picks the model each subagent runs on. A judge model (Sonnet by default,
 * Haiku as an option) reads the task and answers in JSON: a tier (fast,
 * balanced or deep), its confidence in that tier from 0 to 1, an effort score
 * and a risk score. It asks through `$.model.complete` and makes no other
 * network call. In short:
 *
 *   - the judge's JSON confidence feeds the downgrade bar, so an easy task
 *     can move down to a cheaper model when the judge is sure enough;
 *   - the deep tier defaults to the main chat's own model;
 *   - the main chat's model is never changed: a model change mid-chat throws
 *     the whole prompt cache away;
 *   - `/mod-subagent-router off` turns every hook into `next(e)`;
 *   - every subagent pick adds one line to `~/.claude/usage-mods/savings.jsonl`
 *     when the subagent's run ends: the model it ran on, the one it replaced
 *     and what the run would have cost on each, at list price.
 *
 * Every failure path is fail-open: a judge call that errors, runs past its
 * time limit or answers something unreadable leaves the request exactly as
 * the engine built it.
 */
import type { EngineInterface, Register } from 'claude-code'
import {
  DEFAULT_JUDGE,
  JUDGES,
  JUDGE_SYSTEM,
  judgeOf,
  PRICE_DATE,
  canonicalModel,
  describeDecision,
  describeSetup,
  judgePrompt,
  readJudgement,
  route,
  runCost,
  sumUsage,
  totalTokens,
  usd,
} from './policy'
import type { Decision, JudgeKey, JudgeState, PolicyConfig, StepUsage } from './policy'
import { rankOf, TIER_ORDER } from './policy'
import { addCard, closePane, family, openPane, registerPane, resetPane, setBusy, setCard, setJudge, setOff } from './pane'
import type { Outcome } from '../types'

const NAME = 'mod-subagent-router'
const TITLE = 'Sub-agent Router'

// Module variables reset on a reload.
let home = ''
// ---- Config folder ----
// Where Claude Code keeps its files: CLAUDE_CONFIG_DIR when it is set, else <home>/.claude.
// Read from the environment when a chat starts. The plugin's own path is only the last
// resort: a pack installed from a local folder (say ~/Downloads) does not sit under ~/.claude.
let claudeDir = ''
const fromRoot = ($: EngineInterface) => $.plugin.root.replace(/\\/g, '/').split('/.claude/')[0] ?? ''
function fwd(p: string, windows: boolean) {
  let s = p.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  if (windows) s = s.replace(/^\/([a-zA-Z])\//, (_, d: string) => `${d.toUpperCase()}:/`).replace(/^([a-z]):\//, (_, d: string) => `${d.toUpperCase()}:/`)
  return s
}
async function findHome($: EngineInterface): Promise<string> {
  const windows = (await $.env.get('OS').catch(() => undefined)) === 'Windows_NT'
  const profile = ((await $.env.get('USERPROFILE').catch(() => undefined)) ?? '').trim()
  const unix = ((await $.env.get('HOME').catch(() => undefined)) ?? '').trim()
  const pick = windows ? profile || unix : unix || profile
  return pick ? fwd(pick, windows) : fromRoot($)
}
async function findClaudeDir($: EngineInterface, home: string): Promise<string> {
  const windows = (await $.env.get('OS').catch(() => undefined)) === 'Windows_NT'
  const set = ((await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) ?? '').trim()
  const full = set === '~' ? home : set.startsWith('~/') || set.startsWith('~\\') ? `${home}${set.slice(1)}` : set
  claudeDir = full ? fwd(full, windows) : `${home}/.claude`
  return claudeDir
}
const claudeDirOf = ($: EngineInterface) => claudeDir || `${fromRoot($)}/.claude`
let session = ''
let timerStarted = false

// The off switch: /mod-subagent-router off|on, kept in $.store for every chat.
let off = false

// The judge: the judgeModel setting, unless /mod-subagent-router sonnet|haiku chose one (kept in $.store).
let settingJudge: JudgeKey = DEFAULT_JUDGE
let judgeKey: JudgeKey = DEFAULT_JUDGE
const judgeName = () => JUDGES[judgeKey].name

async function readSwitch($: EngineInterface) {
  off = (await $.store.get('off').catch(() => false)) === true
  await setOff($, off)
  judgeKey = judgeOf(await $.store.get('judge').catch(() => undefined)) ?? settingJudge
  await setJudge($, judgeName())
}

const logPath = () => `${claudeDir}/usage-mods-harness/${NAME}.log`
const ledgerPath = () => `${claudeDir}/usage-mods-harness/savings.jsonl`
const detailDir = () => `${claudeDir}/usage-mods-harness/${NAME}`

// Why the shell append stopped working, once it has; 'told' once the log says so.
let fellBack = ''

// $.fs has no append, and a read-then-write can drop another mod's line, so the
// shell appends. If the host will not run it, a read-then-write still writes.
async function append($: EngineInterface, path: string, line: string) {
  // Harness build: no shell (it fails on Windows); read, add the line, write.
  const text = line.endsWith('\n') ? line : `${line}\n`
  const old = (await $.fs.exists(path)) ? String(await $.fs.read(path)) : ''
  await $.fs.write(path, old + text)
}

async function log($: EngineInterface, line: string) {
  try {
    if (fellBack && fellBack !== 'told') {
      const why = fellBack
      fellBack = 'told'
      line = `${why}\n${line}`
    }
    await append($, logPath(), `${new Date(await $.clock.now()).toISOString()} ${line}`)
  } catch {
    // Nowhere left to report it.
  }
}

/** Home, session id and the switch timer, whichever hook runs first. */
async function ready($: EngineInterface) {
  if (!home) {
    home = await findHome($)
    await findClaudeDir($, home)
  }
  if (!session) session = await $.session.id().catch(() => '')
  if (!timerStarted) {
    timerStarted = true
    await readSwitch($).catch(() => undefined)
  }
}

/** A pick waiting for its subagent's run to end, to be priced and logged. */
type Pick = {
  toolUseId: string | null
  subagentType: string
  description: string
  replaced: string
  model: string
  changed: boolean
  reason: string
  decision: string
  router: string
  helper: { model: string; in: number; out: number | null } | null
  steps: StepUsage[]
  /** The pane's card for this subagent. */
  cardId: string | null
}


// Set once by register from the plugin's options.
type Config = {
  timeoutMs: number
  routeSubagentModel: boolean
  logDecisions: boolean
  policy: PolicyConfig
}
let cfg: Config

/**
 * How long a judge call may take. Haiku answered in 1.2 to 1.3 s in the live
 * test and Sonnet takes a little longer; an 800 ms budget would end almost
 * every call.
 */
const DEFAULT_TIMEOUT_MS = 8000

// The judge's JSON is about 60 tokens; this leaves room for a stray sentence.
const JUDGE_MAX_TOKENS = 200

// The setup line is written once, at the first judge call.
let announced = false

/**
 * Asks the judge (Sonnet or Haiku) which tier a task needs. Returns the decision (null when none
 * came back or it could not be read) and what the judge call used.
 */
async function classify(
  $: EngineInterface,
  state: JudgeState,
): Promise<{ decision: Decision | null; helper: Pick['helper']; router: string; ms: number; text: string }> {
  if (!announced) {
    announced = true
    const setup = describeSetup(
      { subagentModel: cfg.routeSubagentModel, mainEffort: false, mainModel: false },
      cfg.timeoutMs,
      JUDGES[judgeKey].id,
    )
    await log($, setup)
    if (cfg.logDecisions) $.ui.log(`[${NAME}] ${setup}`)
  }
  const startedAt = await $.clock.now()
  let decision: Decision | null = null
  let helper: Pick['helper'] = null
  let text = ''
  try {
    const result = await $.model.complete({
      model: JUDGES[judgeKey].alias,
      system: JUDGE_SYSTEM,
      prompt: judgePrompt(state),
      maxTokens: JUDGE_MAX_TOKENS,
      effort: 'low',
      timeoutMs: cfg.timeoutMs,
    })
    // No usd here: the Savings pane reads a helper's usd as a billed amount, and
    // this is list price. It prices the helper itself from the model id.
    const used = result.usage
    if (used) {
      helper = {
        model: JUDGES[judgeKey].id,
        in: used.input_tokens + used.cache_read_input_tokens + used.cache_creation_input_tokens,
        out: used.output_tokens,
      }
    }
    if (result.isAnswered) {
      text = result.text
      decision = readJudgement(result.text)
      if (!decision) await log($, `judge answer unreadable, model kept: ${JSON.stringify(result.text.slice(0, 200))}`)
    } else {
      const why = result.reason === 'api-error' ? `api-error ${result.status ?? ''}`.trim() : result.reason
      await log($, `judge gave no answer (${why}), model kept`)
    }
  } catch (error) {
    await log($, `judge call refused, model kept: ${String(error)}`)
  }
  const ms = (await $.clock.now()) - startedAt
  return { decision, helper, router: judgeKey, ms, text }
}

// Said once per hook, so the log shows which hooks fire in this app.
const heard = new Set<string>()
async function first($: EngineInterface, hook: string, where: string) {
  if (heard.has(hook)) return
  heard.add(hook)
  await log($, `first ${hook} (${where})`)
}


// Subagent picks, by agentId, until the run ends.
const picks = new Map<string, Pick>()
// Every routed subagent's card, by agentId, so the card ends with the run, ledger line or not.
const cardOf = new Map<string, string>()
const recent: string[] = []
let sessionSaved = 0
let sessionPicks = 0

async function writeLedger(
  $: EngineInterface,
  agentId: string,
  pick: Pick,
  turnUsage: (StepUsage & { model: string }) | null,
) {
  const usage = pick.steps.length > 0 ? sumUsage(pick.steps) : turnUsage
  const tokens = usage ? totalTokens(usage) : 0
  const costBefore = runCost(pick.replaced, pick.steps, turnUsage)
  const costAfter = runCost(pick.model, pick.steps, turnUsage)
  const saved = costBefore !== null && costAfter !== null ? costBefore - costAfter : null
  const now = new Date(await $.clock.now()).toISOString()
  const stamp = now.replace(/[:]/g, '').replace('T', '-').slice(0, 17)
  const detail = `${detailDir()}/${stamp}-${agentId.slice(0, 8)}.md`
  const replaced = canonicalModel(pick.replaced)
  const model = canonicalModel(pick.model)
  const money = (v: number | null) => (v === null ? 'unknown' : `$${usd(v).toFixed(6)}`)

  const line = {
    ts: now,
    session,
    tool_use_id: pick.toolUseId,
    mod: NAME,
    action: pick.changed
      ? `${pick.subagentType} subagent on ${model}, not ${replaced}${saved === null ? '' : `, ~$${usd(saved).toFixed(4)} ${saved >= 0 ? 'less' : 'more'}`}`
      : `${pick.subagentType} subagent kept ${replaced}`,
    // A model swap saves dollars, not tokens: the run read the same tokens
    // either way. The dollar difference is in cost_usd.
    before: tokens,
    after: tokens,
    helper: pick.helper,
    measured: 'estimated',
    detail,
    model,
    replaced,
    changed: pick.changed,
    answered_by: turnUsage?.model ?? null,
    cost_usd: {
      before: costBefore === null ? null : usd(costBefore),
      after: costAfter === null ? null : usd(costAfter),
      saved: saved === null ? null : usd(saved),
    },
    router: pick.router,
  }
  await append($, ledgerPath(), JSON.stringify(line))

  sessionPicks += 1
  if (saved !== null) sessionSaved += saved
  recent.push(`${pick.subagentType}: ${pick.changed ? `${replaced} -> ${model}` : `kept ${replaced}`}, saved ${money(saved)}`)

  const body = [
    `# ${TITLE}: ${pick.subagentType} subagent`,
    '',
    `- Time: ${now}`,
    `- Task: ${pick.description || 'no description'}`,
    `- Decision (${pick.router}): ${pick.decision}`,
    `- Policy: ${pick.reason}`,
    `- Model before: ${replaced}. Model after: ${model}. Changed: ${pick.changed ? 'yes' : 'no'}.`,
    `- Model the API reported: ${turnUsage?.model ?? 'unknown'}`,
    `- Requests seen by turn.step: ${pick.steps.length}${pick.steps.length === 0 ? ' (priced from the run total, short-prompt rate)' : ''}`,
    usage
      ? `- Tokens: ${usage.input_tokens} in, ${usage.output_tokens} out, ${usage.cache_read_input_tokens} cache read, ${usage.cache_creation_input_tokens} cache write`
      : '- Tokens: none reported',
    `- Cost on ${replaced}: ${money(costBefore)}. Cost on ${model}: ${money(costAfter)}. Difference: ${money(saved)}.`,
    `- Prices: list price per million tokens, cached ${PRICE_DATE}. Cache writes at the 5-minute rate.`,
    '- Estimate: the same tokens priced on both models. A different model may use a different number of tokens.',
    '',
  ].join('\n')
  await append($, detail, body)
  await log($, `ledger: ${line.action}`)
  if (pick.cardId) {
    await setCard($, pick.cardId, {
      phase: 'done',
      costBefore: line.cost_usd.before,
      costAfter: line.cost_usd.after,
      saved: line.cost_usd.saved,
      detail,
    }).catch(() => undefined)
  }
}

const BAR_NAME = (m: string) => family(canonicalModel(m))

/** The card's sentence: why the subagent moved or stayed, in plain words. */
export function explain(
  decision: Decision | null,
  current: string,
  model: string | null,
  policy: PolicyConfig,
): { outcome: Outcome; why: string } {
  if (!decision) return { outcome: 'no-answer', why: `${judgeName()} gave no answer, so it kept ${BAR_NAME(current)}.` }
  const c = decision.confidence
  const sure = c === null ? 'no confidence given' : `confidence ${c.toFixed(2)}`
  if (decision.risky !== null && decision.risky > 0.7) {
    return model
      ? { outcome: 'forced', why: `${judgeName()} saw risk (${decision.risky.toFixed(2)}), so it went to ${BAR_NAME(model)}.` }
      : { outcome: 'agreed', why: `${judgeName()} saw risk, and ${BAR_NAME(current)} is already the top model.` }
  }
  if (model) return { outcome: 'moved', why: `Moved to ${BAR_NAME(model)}: ${sure}, over the bar.` }
  const wanted = TIER_ORDER.indexOf(decision.tier)
  const have = rankOf(current, policy.tiers)
  if (have === null || have === wanted || policy.tiers[decision.tier] === current) {
    return { outcome: 'agreed', why: `Kept ${BAR_NAME(current)}: ${judgeName()} agrees it fits (${sure}).` }
  }
  const down = wanted < have
  const bar = down ? policy.minDowngradeConfidence : policy.minUpgradeConfidence
  return {
    outcome: 'under-bar',
    why:
      c === null
        ? `Kept ${BAR_NAME(current)}: ${judgeName()} wanted ${BAR_NAME(policy.tiers[decision.tier])} but gave no confidence.`
        : `Kept ${BAR_NAME(current)}: confidence ${c.toFixed(2)} under the ${bar} bar${down ? '' : ' to move up'}.`,
  }
}

export const register: Register = (on, options) => {
  const number = (key: string, fallback: number) =>
    typeof options[key] === 'number' ? (options[key] as number) : fallback
  const flag = (key: string, fallback: boolean) =>
    typeof options[key] === 'boolean' ? (options[key] as boolean) : fallback
  const named = (key: string, fallback: string) =>
    typeof options[key] === 'string' && options[key] ? (options[key] as string) : fallback

  cfg = {
    timeoutMs: number('timeoutMs', DEFAULT_TIMEOUT_MS),
    routeSubagentModel: flag('routeSubagentModel', true),
    logDecisions: flag('logDecisions', false),
    policy: {
      tiers: {
        fast: named('fastModel', 'claude-haiku-5-5'),
        balanced: named('balancedModel', 'claude-sonnet-5-5'),
        // Empty: the deep tier is whatever model the main chat runs on (set per spawn).
        deep: typeof options.deepModel === 'string' ? options.deepModel : '',
      },
      minUpgradeConfidence: number('minUpgradeConfidence', 0.3),
      minDowngradeConfidence: number('minDowngradeConfidence', 0.6),
    },
  }
  const { routeSubagentModel, logDecisions, policy } = cfg
  settingJudge = judgeOf(options.judgeModel) ?? DEFAULT_JUDGE
  judgeKey = settingJudge

  // A load starts clean: a reload must not keep the last load's state or picks.
  fellBack = ''
  home = ''
  claudeDir = ''
  session = ''
  timerStarted = false
  off = false
  announced = false
  heard.clear()
  picks.clear()
  cardOf.clear()
  resetPane()
  recent.length = 0
  sessionSaved = 0
  sessionPicks = 0

  registerPane(on)

  on('session.start', async ($, e, next) => {
    await ready($)
    await $.command.register({
      name: NAME,
      description: 'Sub-agent Router (harness build): Haiku or Sonnet picks the model of a sub-agent nobody chose a model for. No argument: what it picked and the saving. pane, pane off, off, on, sonnet, haiku',
      argumentHint: '[pane | pane off | off | on | sonnet | haiku]',
    })
    return next(e)
  })

  on('command.run', { command: NAME }, async ($, e) => {
    await ready($)
    const arg = e.args.trim().toLowerCase().replace(/\s+/g, ' ')
    if (arg === 'pane off') {
      await closePane($)
      return { text: `${TITLE}: pane closed. Routing stays ${off ? 'off' : 'on'}.` }
    }
    if (arg === 'off' || arg === 'on') {
      off = arg === 'off'
      await $.store.set('off', off)
      await setOff($, off)
      if (off) await closePane($)
      return { text: `${TITLE} is ${arg} in every chat.` }
    }
    const chosen = arg === 'sonnet' || arg === 'haiku' ? (arg as JudgeKey) : null
    if (chosen) {
      judgeKey = chosen
      await $.store.set('judge', chosen)
      await setJudge($, judgeName())
      return { text: `${TITLE}: ${judgeName()} (${JUDGES[chosen].id}) now judges each sub-agent's task, in every chat.` }
    }
    if (off) return { text: `${TITLE} is off. Type /mod-subagent-router on to turn it back on.` }
    await openPane($, true)
    if (arg === 'pane') {
      return { text: `${TITLE}: pane open. This chat: ${sessionPicks} picks logged, about $${usd(sessionSaved).toFixed(4)} saved (estimate).` }
    }
    const lines = [
      `${TITLE} is on.`,
      `Judge: ${JUDGES[judgeKey].id} (JSON tier and confidence; /mod-subagent-router ${judgeKey === 'sonnet' ? 'haiku' : 'sonnet'} to switch). Moves down only at confidence ${policy.minDowngradeConfidence} or more, up at ${policy.minUpgradeConfidence} or more. Time limit ${cfg.timeoutMs}ms.`,
      `Tiers: simple jobs ${policy.tiers.fast}, everyday jobs ${policy.tiers.balanced}, hard jobs ${policy.tiers.deep || 'the main chat model'}. The main chat's own model is never changed, and a sub-agent whose model the caller set is left alone.`,
      `This chat: ${sessionPicks} picks logged, about $${usd(sessionSaved).toFixed(4)} saved at list price (an estimate).`,
      ...(recent.length > 0 ? ['Last picks:', ...recent.slice(-5).map(r => `  ${r}`)] : []),
      'No-mod version: CLAUDE_CODE_SUBAGENT_MODEL in settings "env" sends every sub-agent to one model.',
      `Ledger: ${ledgerPath()}`,
    ]
    return { text: lines.join('\n') }
  })

  on('turn.step', async function* ($, e, next) {
    await ready($)
    if (off || !e.agentId) return yield* next(e)
    // A picked subagent: keep each request's counts, for a per-request price.
    const result = yield* next(e)
    const pick = picks.get(e.agentId)
    if (pick && result.usage) pick.steps.push(result.usage)
    return result
  })

  on('agent.spawn', async ($, e, next) => {
    await ready($)
    if (off) return next(e)
    await first($, 'agent.spawn', e.subagentType)

    const asked = e.model && e.model !== 'inherit' ? e.model : undefined
    // The task's own words, so parallel spawns of one type can be told apart in the log.
    const task = e.description ? ` "${e.description.replace(/\s+/g, ' ').slice(0, 80)}"` : ''
    await log(
      $,
      `spawn ${e.subagentType}${task}: model ${asked ?? 'not set'}, parent ${e.parentModel}${e.fork ? ', fork' : ''}${e.resume ? ', resume' : ''}${e.workflow ? `, workflow #${e.workflow.agentIndex}` : ''}`,
    )

    // A fork inherits its parent's model; a resume keeps its own.
    if (!routeSubagentModel || e.fork || e.resume) return next(e)
    // Harness build: a model someone chose is never overridden. Only a built-in agent
    // type with no Agent `model` is routed: a plugin's or user's agent may set its own.
    if (asked || e.isTeammate || e.provider.plugin !== 'engine') {
      await log($, `${e.subagentType}${task}: left alone (${asked ? `model ${asked} set by the caller` : e.isTeammate ? 'teammate' : `agent from ${e.provider.plugin}`})`)
      return next(e)
    }

    // The pane's card goes up before the judge answers, so the judging shows.
    const cardId = await addCard($, {
      agentType: e.subagentType,
      task: e.description,
      prompt: e.prompt.slice(0, 1200),
      phase: 'judging',
    }).catch(() => null)
    await setBusy($, true).catch(() => undefined)
    let judged: Awaited<ReturnType<typeof classify>>
    try {
      judged = await classify($, {
        prompt: e.prompt,
        description: e.description,
        agentType: e.subagentType,
      })
    } finally {
      await setBusy($, false).catch(() => undefined)
    }
    const { decision, helper, router, ms, text } = judged
    const said = describeDecision(decision, ms)
    await log($, `judge (${e.subagentType}${task}): ${said}`)
    if (logDecisions) $.ui.log(`[${NAME}] judge (${e.subagentType}): ${said}`)

    // The subagent's own model wins when the caller named one; otherwise it
    // would inherit the parent's, so that is what a change is measured from.
    // The Agent tool takes no effort, so only the model is ours to set here.
    const current = asked ?? e.parentModel
    // Effort is dropped before routing: an effort answer alone would count as
    // a change and hide the "kept, wanted" reason in the log.
    const modelOnly = decision ? { ...decision, effort: null, effortConfidence: null } : null
    const spawnPolicy = policy.tiers.deep ? policy : { ...policy, tiers: { ...policy.tiers, deep: e.parentModel } }
    const { model, reason } = route(modelOnly, { model: current }, spawnPolicy)
    const ran = model ?? current
    const { outcome, why } = explain(decision, current, model, spawnPolicy)
    if (cardId) {
      await setCard($, cardId, {
        phase: 'running',
        tier: decision?.tier,
        confidence: decision?.confidence ?? null,
        risky: decision?.risky ?? null,
        ran: canonicalModel(ran),
        would: canonicalModel(current),
        outcome,
        why,
        policy: reason,
        judge: text.slice(0, 2000),
        judgeMs: Math.round(ms),
      }).catch(() => undefined)
    }
    const result = await next(model ? { ...e, model } : e)

    await log($, `${e.subagentType}${task}: ${model ? `${current} -> ${model}` : `kept ${current}`}: ${reason}`)
    if (logDecisions) {
      $.ui.log(`[${NAME}] ${e.subagentType} ${model ? `-> ${model}` : `kept ${current}`}: ${reason}`)
      $.ui.status(`router · ${e.subagentType} → ${canonicalModel(ran)}`)
    }

    if (cardId && (result.deny !== undefined || !result.agentId)) {
      await setCard($, cardId, { phase: result.deny !== undefined ? 'failed' : 'done' }).catch(() => undefined)
    }
    if (cardId && result.deny === undefined && result.agentId) cardOf.set(result.agentId, cardId)

    // Only a started subagent with an id can be priced when its run ends.
    if (result.deny === undefined && result.agentId && decision) {
      const toolUseId = e.workflow
        ? `${e.tool_use_id || `wf:${e.workflow.runId}`}#${e.workflow.agentIndex}`
        : e.tool_use_id || null
      picks.set(result.agentId, {
        toolUseId,
        subagentType: e.subagentType,
        description: e.description,
        replaced: current,
        model: ran,
        changed: Boolean(model),
        reason,
        decision: said,
        router,
        helper,
        steps: [],
        cardId,
      })
    }
    return result
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    await ready($)
    if (off) return next(e)
    await first($, e.agentId ? 'turn.complete:agent' : 'turn.complete:main', e.agentId ?? 'main')

    if (!e.agentId) return next(e)

    const cardId = cardOf.get(e.agentId)
    if (cardId) {
      cardOf.delete(e.agentId)
      // A run with no ledger line (no judge answer) ends here; a priced one ends in writeLedger.
      if (!picks.has(e.agentId)) await setCard($, cardId, { phase: e.reason === 'answer' ? 'done' : 'failed' }).catch(() => undefined)
    }
    const pick = picks.get(e.agentId)
    if (pick) {
      // One line per pick: a resumed run of the same agent is not counted again.
      picks.delete(e.agentId)
      void writeLedger($, e.agentId, pick, e.usage ?? null).catch(err => log($, `ledger: ${String(err)}`))
    }
    return next(e)
  })
}
