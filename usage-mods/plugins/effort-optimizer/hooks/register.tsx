// Effort Optimizer: Haiku reads each prompt (with Claude's last reply) and picks the effort it needs. The prompt
// is held, a Switch or Keep dialog appears, Switch runs the real /effort so the picker shows the change, then the
// prompt goes through. The switch goes through /effort, never a hidden per-request change.
import type { EngineInterface, Register, SessionMessage } from 'claude-code'

import type { Band, Level } from '../types'

const NAME = 'effort-optimizer'
const TITLE = 'Effort Optimizer'
const BAND = { plugin: 'effort-optimizer', key: 'band' } as const
const OVERRIDE = { plugin: 'effort-optimizer', key: 'override' } as const

const LEVELS: readonly Level[] = ['low', 'medium', 'high', 'xhigh', 'max']
const NAMES: Record<Level, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
const SHORT: Record<Level, string> = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max' }
const JUDGE = 'claude-haiku-5-5'
const APPLIED_MS = 15_000
// How long to wait for the first request after a switch before saying the picker did not follow.
const CONFIRM_MS = 4000

const ACCENT = '#d97757'
const GOOD = '#16a34a'
const BAD = '#dc2626'

type Mode = 'suggest' | 'auto'
type Pick = { level: Level; why: string }

// Module variables reset on a reload; the band and the override live in $.state.
let home = ''
let base = ''
let sid = ''
let enabled = true
let mode: Mode = 'suggest'
let nextId = 1
// The level the main chat's last request ran at, as the engine sent it.
let seen: Level | '' = ''
// A /effort this mod ran, waiting for the next request to show whether the picker followed.
let expected: { level: Level; from: Level | ''; why: string } | null = null
// Fallback: the level for the held prompt's turn when /effort did not take.
let turnLevel: Level | null = null
// The prompts waiting for their check, newest wins.
let gen = 0
// Prompt origins skipped so far, logged once each, so a smoke test shows why nothing happened.
const skippedOrigins = new Set<string>()

// ---------- small helpers ----------

async function findBase($: EngineInterface) {
  home = ((await $.env.get('HOME').catch(() => undefined)) ?? '').trim()
  const set = ((await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) ?? '').trim()
  base = `${set ? set.replace(/^~(?=\/|$)/, home) : `${home}/.claude`}/usage-mods`
}

async function log($: EngineInterface, line: string) {
  try {
    const stamp = new Date(await $.clock.now()).toISOString()
    await $.process.run(['/bin/sh', '-c', 'mkdir -p "$(dirname "$1")" && cat >> "$1"', 'sh', `${base}/${NAME}.log`], { stdin: `${stamp} ${sid.slice(0, 8)} ${line}\n` })
  } catch {
    // Nowhere left to report it.
  }
}

function asLevel(v: unknown): Level | '' {
  if (typeof v !== 'string') return ''
  const t = v.toLowerCase().replace(/[^a-z]/g, '')
  const n = t === 'extrahigh' ? 'xhigh' : t
  return (LEVELS as readonly string[]).includes(n) ? (n as Level) : ''
}

async function setBand($: EngineInterface, b: Band | null) {
  await $.state.set(BAND, b)
}

async function getBand($: EngineInterface): Promise<Band | null> {
  const { value } = await $.state.get(BAND)
  return value ?? null
}

async function showBand($: EngineInterface, b: Omit<Band, 'id'>) {
  const id = nextId++
  await setBand($, { ...b, id })
  if (b.phase === 'applied' || b.phase === 'request') {
    $.clock.after(APPLIED_MS, () => {
      void getBand($)
        .then(now => (now && now.id === id && now.phase !== 'info' ? setBand($, null) : undefined))
        .catch(() => undefined)
    })
  }
}

function lastReply(rows: readonly SessionMessage[]) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]!
    if (r.role === 'assistant' && r.text.trim()) return r.text.trim().slice(0, 1200)
  }
  return ''
}

// Four questions. Stop at the first yes.
function judgePrompt(text: string, reply: string, now: Level | '') {
  return `Pick the effort level an AI assistant should use for one prompt. Effort is how long it works on its own, how much it reads and checks, and how many decisions it makes without asking. It is not how smart it is.

Go through these four questions in order and stop at the first yes:

1. Is this quick, or will the person go back and forth on it? Then low. Examples: brainstorming, a quick rewrite, sorting or tagging, a short summary, a rough first draft, a small tweak, a simple question.
2. Would a hidden mistake cost money, a client, trust or a wrong decision? Then high. Examples: checking numbers across sources, open-ended analysis with no set path, reviewing a contract for risk, fact-checking, going through long documents, checking work done at a lower level.
3. Is the person handing over a long, hard and critical job and walking away? All three must be true. Then xhigh. Answer max only if the prompt asks for the deepest possible work and says it is critical.
4. Anything else is medium: everyday writing, repurposing content, meeting notes with decisions and next steps, a standard report, quick research before a call. Not sure: medium.

A long task is not high by itself. Rule-following work stays low or medium.
A prompt that has the assistant change files, code or data, or run a job of many steps, is never low.
If the prompt only approves or answers a question (yes, go ahead, option 2), judge the work it starts: Claude's last reply says what that is.

The level the chat is on now: ${now || 'unknown'}

Claude's last reply (start):
<reply>
${reply || '(none, this is the first prompt)'}
</reply>

The new prompt:
<prompt>
${text.slice(0, 4000)}
</prompt>

Answer with JSON only: {"level": "low|medium|high|xhigh|max", "why": "the reason in under 12 plain words"}`
}

function readPick(text: string): Pick | null {
  const m = /\{[\s\S]*\}/.exec(text)
  if (!m) return null
  try {
    const j = JSON.parse(m[0]) as { level?: unknown; why?: unknown }
    const level = asLevel(j.level)
    if (!level) return null
    const why = (typeof j.why === 'string' ? j.why : '').replace(/\s*[—–]\s*/g, ', ').replace(/\s+/g, ' ').trim().replace(/^["'\s]+|["'\s.]+$/g, '')
    return { level, why: why.slice(0, 90) }
  } catch {
    return null
  }
}

async function judge($: EngineInterface, text: string, now: Level | ''): Promise<Pick | null> {
  let reply = ''
  try {
    const rows = await $.session.messages()
    if (Array.isArray(rows)) reply = lastReply(rows as readonly SessionMessage[])
  } catch {
    // The prompt alone still gets a pick.
  }
  const r = await $.model.complete({ model: JUDGE, prompt: judgePrompt(text, reply, now), maxTokens: 120, effort: 'low', timeoutMs: 15_000 })
  if (!r.isAnswered) {
    await log($, `judge gave no answer: ${r.reason}`)
    return null
  }
  return readPick(r.text)
}

// Remembers the person's own level before this mod first changes it, so the next session can put it back:
// a typed /effort is saved as the default for later sessions.
async function rememberBaseline($: EngineInterface, from: Level | '') {
  if (!from) return
  if ((await $.store.get('dirty')) === true) return
  await $.store.set('baseline', from)
}

// Runs the real /effort, the same path as typing it. Falls back to this turn's requests when it is refused.
async function switchTo($: EngineInterface, p: Pick, from: Level | '') {
  await rememberBaseline($, from)
  try {
    await $.command.run({ command: 'effort', args: p.level })
    await $.store.set('dirty', true)
    expected = { level: p.level, from, why: p.why }
    await log($, `ran /effort ${p.level} (was ${from || 'unknown'})`)
    // If no request shows up soon (or it shows the old level), turn.step falls back for that turn.
  } catch (err) {
    await log($, `/effort ${p.level} refused, setting it per request: ${String(err)}`)
    turnLevel = p.level
    await $.state.set(OVERRIDE, p.level)
    await showBand($, { phase: 'request', level: p.level, from, why: p.why, note: 'The /effort command was refused, so the mod sets the level on this message only.' })
  }
}

// The held prompt goes in as the person's own words.
async function release($: EngineInterface, text: string) {
  try {
    await $.prompt.submit({ text, asUser: true })
  } catch (err) {
    await log($, `could not send the held prompt: ${String(err)}`)
    await $.prompt.fill({ text, mode: 'replace' }).catch(() => undefined)
    $.ui.toast(`${TITLE}: your prompt could not be sent, so it is back in the box. Press Enter to send it.`)
  }
}

async function decide($: EngineInterface, text: string, mine: number) {
  const now = seen || asLevel(await $.store.get('baseline'))
  let pick: Pick | null = null
  try {
    await showBand($, { phase: 'checking', level: now || 'medium', from: now, why: '', note: '' })
    pick = await judge($, text, now)
  } catch (err) {
    await log($, `check failed: ${String(err)}`)
  }
  try {
    if (mine !== gen) return
    await setBand($, null)
    if (!pick || pick.level === now) return
    if (mode === 'auto') {
      await switchTo($, pick, now)
      return
    }
    const go = `Switch to ${NAMES[pick.level]}`
    const auto = 'Switch, and pick by itself from now'
    const keep = now ? `Keep ${NAMES[now]}` : 'Keep it as it is'
    let answer = ''
    try {
      answer = await $.ui.ask(`This looks like a ${NAMES[pick.level]} effort task${pick.why ? `: ${pick.why}` : ''}. Switch before Claude starts?`, { options: [go, auto, keep], header: 'Effort' })
    } catch {
      return // Dismissed: keep the level, send the prompt.
    }
    if (answer === auto) {
      mode = 'auto'
      await $.store.set('mode', mode)
    }
    if (answer === go || answer === auto) await switchTo($, pick, now)
  } finally {
    await release($, text)
  }
}

// ---------- hooks ----------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await findBase($)
    sid = await $.session.id()
    enabled = (await $.store.get('enabled')) !== false
    mode = (await $.store.get('mode')) === 'auto' ? 'auto' : 'suggest'
    await $.command.register({
      name: NAME,
      description: 'Effort Optimizer. suggest: ask before switching. auto: switch by itself. off / on. restore: put your own level back now',
      argumentHint: '[suggest | auto | off | on | restore]',
    })
    // A /effort this mod ran last session was saved as the default: put the person's own level back.
    const dirty = (await $.store.get('dirty')) === true
    const baseline = asLevel(await $.store.get('baseline'))
    if (dirty && baseline) {
      $.clock.after(300, () => {
        void $.command
          .run({ command: 'effort', args: baseline })
          .then(async () => {
            await $.store.set('dirty', false)
            await log($, `session start: put the effort back to ${baseline}`)
          })
          .catch(err => log($, `session start: could not put the effort back to ${baseline}: ${String(err)}`))
      })
    }
    return next(e)
  })

  // A /effort the person types is their choice: it becomes the level to come back to.
  on('command.run', { command: 'effort' }, async ($, e, next) => {
    const result = await next(e)
    if (e.origin.kind !== 'plugin') {
      const level = asLevel(e.args.trim())
      if (level) {
        await $.store.set('baseline', level)
        await $.store.set('dirty', false)
        seen = level
      }
    }
    return result
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    if (!enabled) return next(e)
    if (e.origin.kind !== 'composer' && e.origin.kind !== 'bridge') {
      if (e.origin.kind !== 'plugin' && !skippedOrigins.has(e.origin.kind)) {
        skippedOrigins.add(e.origin.kind)
        await log($, `skipped a prompt from origin ${e.origin.kind} (only typed prompts are checked)`)
      }
      return next(e)
    }
    if (e.command || e.isMeta || e.turnId || e.attachments?.length) return next(e)
    const text = e.text.trim()
    // Skipped: slash commands, one-word replies, and @file mentions (a re-sent prompt would not expand them).
    if (!text || text.startsWith('/') || text.split(/\s+/).length <= 1 || /(^|\s)@\S/.test(text)) return next(e)
    gen += 1
    const mine = gen
    await log($, `holding a typed prompt (origin ${e.origin.kind}) for the effort check`)
    turnLevel = null
    await $.state.set(OVERRIDE, null)
    $.clock.after(1, () => {
      void decide($, text, mine).catch(async err => {
        await log($, `decide failed: ${String(err)}`)
        await release($, text)
      })
    })
    return { drop: `${TITLE}: checking which effort this needs. Your prompt goes in right after.` }
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined || typeof e.effort !== 'string') return yield* next(e)
    const sent = asLevel(e.effort)
    if (expected && e.index === 0) {
      const x = expected
      expected = null
      if (sent === x.level) {
        await log($, `picker followed: the request ran at ${sent}`)
        await showBand($, { phase: 'applied', level: x.level, from: x.from, why: x.why, note: '' })
      } else {
        await log($, `picker did not follow (request at ${e.effort}, wanted ${x.level}), setting it per request`)
        turnLevel = x.level
        await $.state.set(OVERRIDE, x.level)
        await showBand($, { phase: 'request', level: x.level, from: x.from, why: x.why, note: '' })
      }
    }
    if (sent) seen = sent
    if (!turnLevel || turnLevel === e.effort) return yield* next(e)
    return yield* next({ ...e, effort: turnLevel })
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && turnLevel) {
      turnLevel = null
      await $.state.set(OVERRIDE, null)
    }
    return next(e)
  })

  on('command.run', { command: NAME }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'auto' || arg === 'suggest') {
      mode = arg
      enabled = true
      await $.store.set('mode', mode)
      await $.store.set('enabled', true)
      return { text: mode === 'auto' ? `${TITLE}: auto. Each prompt gets the level it needs, switched by itself.` : `${TITLE}: suggest. When a prompt needs another level, a dialog asks before switching.` }
    }
    if (arg === 'off' || arg === 'on') {
      enabled = arg === 'on'
      await $.store.set('enabled', enabled)
      if (!enabled) await setBand($, null)
      return { text: enabled ? `${TITLE} is on (${mode}).` : `${TITLE} is off. Type /effort-optimizer on to turn it back on.` }
    }
    if (arg === 'restore') {
      const baseline = asLevel(await $.store.get('baseline'))
      if (!baseline) return { text: `${TITLE}: no level of yours is saved yet.` }
      $.clock.after(1, () => {
        void $.command.run({ command: 'effort', args: baseline }).then(() => $.store.set('dirty', false)).catch(() => undefined)
      })
      return { text: `${TITLE}: putting your own level back: ${NAMES[baseline]}.` }
    }
    const baseline = asLevel(await $.store.get('baseline'))
    return {
      text: [
        `${TITLE} is ${enabled ? 'on' : 'off'}, mode: ${mode}. The check runs on ${JUDGE}.`,
        `This chat runs at: ${seen ? NAMES[seen] : 'unknown until the next message'}${turnLevel ? ` (this message: ${NAMES[turnLevel]}, set per request)` : ''}.`,
        `Your own level, put back at the next session start: ${baseline ? NAMES[baseline] : 'not saved yet'}.`,
        'Type /effort-optimizer suggest, auto, off, on or restore.',
      ].join('\n'),
    }
  })

  on('ui.press', { plugin: NAME }, async ($, e) => {
    const b = await getBand($)
    if (e.element === 'info' && b) await setBand($, { ...b, phase: 'info' })
    if (e.element === 'close') await setBand($, null)
    return { element: e.element }
  })

  // Fallback only: when the picker did not follow, the footer slot names the level the mod really sends.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const { value } = await $.state.get(OVERRIDE)
    if (!enabled || !value) return next(e)
    const label = `Effort ${SHORT[value]}`
    if (e.surface === 'desktop' || e.surface === 'vscode') {
      const { Text } = $.ui.resolve(e)
      return <Text color={ACCENT}>{label}</Text>
    }
    return next({ ...e, props: { ...e.props, modes: [...e.props.modes, label] } })
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!enabled || e.props.hasSurvey) return next(e)
    const b = await getBand($)
    if (!b) return next(e)
    const rest = await next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const noop = () => undefined

    if (b.phase === 'checking') {
      return (
        <Box flexDirection="column">
          {rest}
          <Text>
            <Text color={ACCENT}>●</Text>
            <Text dimColor> Haiku is checking which effort this prompt needs…</Text>
          </Text>
        </Box>
      )
    }

    if (b.phase === 'info') {
      return (
        <Box flexDirection="column">
          {rest}
          <Text>
            <Text color={ACCENT}>ⓘ</Text>
            <Text bold> How the Effort Optimizer switched</Text>
          </Text>
          <Text dimColor>It ran /effort {b.level} for you, the same as typing it, so the effort picker shows the new level.</Text>
          <Text dimColor>A typed /effort is also saved for later sessions, so the mod puts your own level ({b.from ? NAMES[b.from] : 'the one you started with'}) back when the next session starts.</Text>
          <Text dimColor>Changing effort keeps the chat's cache. Changing the model would not.</Text>
          <Box flexDirection="row" gap={1}>
            <Button key="close" label="Got it" role="dismiss" onPress={noop} />
          </Box>
        </Box>
      )
    }

    const viaPicker = b.phase === 'applied'
    return (
      <Box flexDirection="column">
        {rest}
        <Box flexDirection="row" gap={1}>
          <Text wrap="truncate-end">
            <Text color={viaPicker ? GOOD : ACCENT}>{viaPicker ? '✓' : '●'}</Text>
            <Text> Effort set to </Text>
            <Text bold>{NAMES[b.level]}</Text>
            {b.from ? <Text dimColor> (was {NAMES[b.from]})</Text> : null}
            {viaPicker ? null : <Text dimColor> for this message only; the picker still shows {b.from ? NAMES[b.from] : 'your level'}</Text>}
            {b.why ? <Text dimColor> · {b.why}</Text> : null}
          </Text>
          {viaPicker ? <Button key="info" label="ⓘ Learn more" variant="secondary" onPress={noop} /> : null}
        </Box>
        {b.note ? <Text color={BAD}>{b.note}</Text> : null}
      </Box>
    )
  })
}
