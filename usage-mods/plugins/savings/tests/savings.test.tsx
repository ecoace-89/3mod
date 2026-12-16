import { expect, mock, test } from 'claude-code/testing'

const LEDGER = [
  { ts: '2027-01-15T03:00:00.000Z', session: 'sess-1', mod: 'read-router', part: 'file', action: 'notes on a.txt', before: 20000, after: 900, helper: { model: 'claude-haiku-5-5', in: 21000, out: 400 } },
  { ts: '2027-01-15T03:05:00.000Z', session: 'sess-1', mod: 'subagent-router', action: 'general-purpose subagent on claude-haiku-5-5', before: 50000, after: 50000, cost_usd: { before: 0.2, after: 0.005, saved: 0.195 } },
]
  .map(l => JSON.stringify(l))
  .join('\n')

test('/savings opens the pane with this chat totals', async ($, on) => {
  mock.clock(on, { now: Date.parse('2027-01-15T04:00:00.000Z') })
  mock.store(on)
  mock.env(on, { HOME: '/Users/test' })
  on('session.id', () => ({ value: 'sess-1' }))
  on('command.register', () => ({ value: { command: 'savings' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.exists', () => ({ value: true }))
  on('fs.stat', () => ({ value: { kind: 'file', size: LEDGER.length, mtimeMs: 0, isLink: false } }) as never)
  on('fs.read', () => ({ value: LEDGER }) as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 80_000, window: 1_000_000, percent: 8 }, rateLimits: [], cost: { usd: 1.23 } } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const out = await $.command.run({ command: 'savings', args: '' } as never)
  expect(out.text).toContain('19k tokens saved')
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'savings', surface, component: 'Pane', requestId: 'savings', props: { title: 'Savings', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as never)
    expect((await ui.find({ type: 'Text', text: /Real now/ }))).toBeDefined()
    await ui.unmount()
  }
})
