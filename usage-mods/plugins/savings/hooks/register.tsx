// Savings: /savings opens a side pane with what the usage mods saved, read from the shared ledger they write
// (~/.claude/usage-mods/savings.jsonl). It never writes that file.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Ledger, Live, Row, Totals, View } from '../types'

const NAME = 'savings'
const PANE = 'savings'
const TITLE = 'Savings'
const READ_BYTES = 3_000_000
const SHOW_ROWS = 60

const ACCENT = '#d97757'
const GOOD = '#16a34a'
const BAD = '#dc2626'
const INFO = '#2563eb'

const ledgerAtom = atom({ plugin: 'savings', key: 'ledger' } as const, null)
const liveAtom = atom({ plugin: 'savings', key: 'live' } as const, null)
const viewAtom = atom({ plugin: 'savings', key: 'view' } as const, { filter: 'chat' } as View)

const MOD_NAMES: Record<string, string> = {
  'read-router': 'Read Router',
  'subagent-router': 'Sub-agent Router',
  'effort-optimizer': 'Effort Optimizer',
  'cache-clock': 'Cache Clock',
  handoff: 'Handoff',
}

let home = ''
let base = ''
let sid = ''
let model = ''
let polling = false

async function findBase($: EngineInterface) {
  home = ((await $.env.get('HOME').catch(() => undefined)) ?? '').trim()
  const set = ((await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined)) ?? '').trim()
  base = `${set ? set.replace(/^~(?=\/|$)/, home) : `${home}/.claude`}/usage-mods`
}

// List input price per million tokens (claude-api skill, cached 2026-11-03).
function inputPrice(m: string) {
  const id = m.toLowerCase()
  if (id.includes('haiku')) return 0.1
  if (id.includes('sonnet')) return 2
  if (id.includes('fable') || id.includes('mythos')) return 8
  return 4
}
function helperPrice(m: string, inTok: number, outTok: number) {
  const id = m.toLowerCase()
  if (id.includes('haiku')) return (inTok * 0.1 + outTok * 0.5) / 1e6
  if (id.includes('sonnet')) return (inTok * 2 + outTok * 10) / 1e6
  if (id.includes('opus')) return (inTok * 4 + outTok * 20) / 1e6
  return null
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const fmt = (n: number) => (Math.abs(n) >= 10_000 ? `${Math.round(n / 1000)}k` : Math.round(n).toLocaleString('en-US'))
const money = (x: number) => `${x < 0 ? '-' : ''}$${Math.abs(x) < 0.01 && x !== 0 ? Math.abs(x).toFixed(4) : Math.abs(x).toFixed(2)}`
const localDay = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1))}…`)

function toRow(j: Record<string, unknown>, i: number): Row | null {
  const mod = typeof j.mod === 'string' ? j.mod : ''
  const ms = Date.parse(String(j.ts ?? ''))
  if (!mod || !Number.isFinite(ms)) return null
  const helper = (j.helper && typeof j.helper === 'object' ? j.helper : null) as Record<string, unknown> | null
  const helperModel = typeof helper?.model === 'string' ? helper.model : ''
  const cost = (j.cost_usd && typeof j.cost_usd === 'object' ? j.cost_usd : null) as Record<string, unknown> | null
  return {
    key: `${String(j.tool_use_id ?? '')}|${i}`,
    ms,
    session: typeof j.session === 'string' ? j.session : '',
    mod,
    part: typeof j.part === 'string' ? j.part : '',
    action: typeof j.action === 'string' ? j.action : '',
    before: num(j.before),
    after: num(j.after),
    helperModel,
    helperUsd: helper ? helperPrice(helperModel, num(helper.in), num(helper.out)) : null,
    usdSaved: cost && typeof cost.saved === 'number' ? cost.saved : null,
  }
}

const empty = (): Totals => ({ actions: 0, before: 0, after: 0, saved: 0, helperUsd: 0, usdSaved: 0, valueUsd: 0 })

// A saved input token would have been written to the cache once (1-hour write, 2x input) and read again on
// every later message; this counts the write only, so it is a floor.
function add(t: Totals, r: Row) {
  t.actions += 1
  t.helperUsd += r.helperUsd ?? 0
  if (r.usdSaved !== null) t.usdSaved += r.usdSaved
  else {
    t.before += r.before
    t.after += r.after
    t.saved += r.before - r.after
    t.valueUsd += ((r.before - r.after) * inputPrice(model) * 2) / 1e6
  }
}

async function loadLedger($: EngineInterface): Promise<Ledger> {
  const path = `${base}/savings.jsonl`
  const day = localDay(await $.clock.now())
  const out: Ledger = { rows: [], today: empty(), chat: empty(), chats: 0, day, model: model || 'claude-opus-5-5', error: '' }
  try {
    if (!(await $.fs.exists(path))) return out
    const { size } = await $.fs.stat(path)
    const offset = Math.max(0, size - READ_BYTES)
    const text = String(await $.fs.read(path, { offset, length: size - offset }))
    const lines = text.split('\n')
    if (offset > 0) lines.shift()
    const chats = new Set<string>()
    lines.forEach((line, i) => {
      if (!line.trim()) return
      try {
        const r = toRow(JSON.parse(line) as Record<string, unknown>, i)
        if (!r) return
        out.rows.push(r)
        if (localDay(r.ms) === day) {
          add(out.today, r)
          chats.add(r.session)
        }
        if (r.session && r.session === sid) add(out.chat, r)
      } catch {
        // A broken line is skipped.
      }
    })
    out.chats = chats.size
    out.rows.reverse()
  } catch (err) {
    out.error = String(err instanceof Error ? err.message : err).slice(0, 200)
  }
  return out
}

async function refresh($: EngineInterface) {
  await update($, ledgerAtom, () => null)
  const l = await loadLedger($)
  await update($, ledgerAtom, () => l)
  const u = await $.session.usage()
  const live: Live = { tokens: u.context.tokens ?? null, window: u.context.window, percent: u.context.percent ?? null, usd: u.cost?.usd ?? null }
  await update($, liveAtom, () => live)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await findBase($)
    sid = await $.session.id()
    const m = await $.store.get('model')
    if (typeof m === 'string') model = m
    await $.command.register({ name: 'savings', description: 'Open the Savings pane: what the usage mods saved, today and in this chat' })
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined && e.usage?.model && e.usage.model !== model) {
      model = e.usage.model
      await $.store.set('model', model)
    }
    return next(e)
  })

  on('command.run', { command: 'savings' }, async $ => {
    await refresh($)
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    if (!polling) {
      polling = true
      $.clock.every(5000, () => {
        void refresh($).catch(() => undefined)
      })
    }
    const l = await read($, ledgerAtom)
    const c = l?.chat
    return {
      text: `${TITLE}: ${opened.isPlaced ? 'pane open' : `pane waiting (${opened.reason})`}. This chat: ${c ? `${fmt(c.saved)} tokens saved in ${c.actions} action${c.actions === 1 ? '' : 's'}` : 'nothing yet'} (estimates).`,
    }
  })

  on('ui.press', { plugin: NAME }, async ($, e) => {
    if (e.element.startsWith('filter-')) {
      const f = e.element.slice(7)
      if (f === 'chat' || f === 'today' || f === 'all') await update($, viewAtom, () => ({ filter: f }))
    } else if (e.element === 'refresh') await refresh($)
    else if (e.element === 'hide') await $.ui.close({ id: PANE }).catch(() => undefined)
    return { element: e.element }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const noop = () => undefined
    const width = Math.max(30, e.props.bodyColumns)
    const l = await read($, ledgerAtom)
    const live = await read($, liveAtom)
    const v = await read($, viewAtom)

    const stat = (key: string, label: string, t: Totals) => (
      <Box key={key} flexDirection="column" flexGrow={1} minWidth={24} borderStyle="round" borderColor={GOOD} paddingX={1}>
        <Text dimColor>{label}</Text>
        <Text bold color={GOOD}>{fmt(t.saved)}</Text>
        <Text>tokens saved</Text>
        {t.usdSaved ? <Text bold color={t.usdSaved >= 0 ? GOOD : BAD}>{`Model choice ${t.usdSaved >= 0 ? 'saved' : 'cost'} ${money(Math.abs(t.usdSaved))}`}</Text> : null}
        <Text dimColor wrap="truncate-end">{`${fmt(t.before)} to ${fmt(t.after)} · ${t.actions} action${t.actions === 1 ? '' : 's'}`}</Text>
        <Text dimColor wrap="truncate-end">{`~${money(t.valueUsd + t.usdSaved - t.helperUsd)} net after helpers (estimate)`}</Text>
      </Box>
    )

    const rows = (l?.rows ?? []).filter(r => (v.filter === 'all' ? true : v.filter === 'chat' ? r.session === sid : localDay(r.ms) === l?.day)).slice(0, SHOW_ROWS)

    const rowView = (r: Row) => {
      const name = `${MOD_NAMES[r.mod] ?? r.mod}${r.part ? ` · ${r.part}` : ''}`
      const time = new Date(r.ms).toTimeString().slice(0, 5)
      return (
        <Box key={`r-${r.key}`} flexDirection="column" width={width} marginTop={1} paddingLeft={1} borderStyle="single" borderColor={GOOD}>
          <Text wrap="truncate-end">
            <Text bold color={ACCENT}>{name}</Text>
            <Text dimColor>{`  ${time}${r.session === sid ? '  this chat' : ''}`}</Text>
          </Text>
          <Text wrap="truncate-end">{clip(r.action || '(no description)', width - 3)}</Text>
          {r.usdSaved !== null ? (
            <Text wrap="truncate-end">
              <Text>{`${fmt(r.before)} tokens either way · `}</Text>
              <Text bold color={r.usdSaved >= 0 ? GOOD : BAD}>{`${r.usdSaved >= 0 ? 'saved' : 'cost'} ${money(Math.abs(r.usdSaved))}`}</Text>
            </Text>
          ) : (
            <Text wrap="truncate-end">
              <Text>{`${fmt(r.before)} to ${fmt(r.after)} tokens · `}</Text>
              <Text bold color={GOOD}>{`saved ${fmt(r.before - r.after)}`}</Text>
            </Text>
          )}
          <Text dimColor wrap="truncate-end">{r.helperModel ? `Helper ${r.helperModel}: ${r.helperUsd === null ? 'price unknown' : money(r.helperUsd)}` : 'No helper call'}</Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" width={width}>
        {!l ? <Text dimColor>Reading the savings ledger…</Text> : null}
        {l?.error ? <Text color={BAD} wrap="wrap">{`The ledger did not load: ${l.error}`}</Text> : null}
        {l && !l.error ? (
          <Box flexDirection={width >= 56 ? 'row' : 'column'} gap={1}>
            {stat('stat-chat', 'THIS CHAT', l.chat)}
            {stat('stat-today', l.chats > 1 ? `TODAY · ${l.chats} CHATS` : 'TODAY', l.today)}
          </Box>
        ) : null}
        <Box flexDirection="column" marginTop={1}>
          <Text wrap="truncate-end">
            <Text bold color={INFO}>Real now</Text>
            <Text dimColor> (from Claude Code): </Text>
            <Text>
              {live
                ? `context ${live.tokens === null ? 'not measured yet' : fmt(live.tokens)} of ${fmt(live.window)}${live.percent === null ? '' : ` (${live.percent}%)`}${live.usd === null ? '' : ` · this chat cost ${money(live.usd)} (estimate)`}`
                : 'waiting for the first measure'}
            </Text>
          </Text>
          <Text dimColor wrap="wrap">{`Saved tokens are priced as one cache write on ${l?.model ?? 'the main model'}, so the dollar figure is a floor: the chat would have reread them on every later message.`}</Text>
        </Box>
        <Box flexDirection="row" gap={1} marginTop={1} flexWrap="wrap">
          <Button key="filter-chat" label="This chat" variant={v.filter === 'chat' ? 'primary' : 'secondary'} onPress={noop} />
          <Button key="filter-today" label="Today" variant={v.filter === 'today' ? 'primary' : 'secondary'} onPress={noop} />
          <Button key="filter-all" label="All" variant={v.filter === 'all' ? 'primary' : 'secondary'} onPress={noop} />
          <Button key="refresh" label="Refresh" dimColor onPress={noop} />
          <Button key="hide" label="Hide" dimColor onPress={noop} />
        </Box>
        {l && rows.length === 0 ? <Text dimColor>{v.filter === 'chat' ? 'No savings in this chat yet.' : 'No savings logged yet.'}</Text> : null}
        {rows.map(rowView)}
      </Box>
    )
  })
}
