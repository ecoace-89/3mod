import { expect, mock, test } from 'claude-code/testing'

test('a prompt is held, /effort runs, then the prompt goes in as typed', async ($, on) => {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on, { mode: 'auto', baseline: 'medium' })
  mock.env(on, { HOME: '/Users/test' })
  on('session.id', () => ({ value: 'sess-1' }))
  on('command.register', () => ({ value: { command: 'effort-optimizer' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.messages', () => ({ value: [] }))
  on('model.complete', () => ({ value: { isAnswered: true, text: '{"level":"low","why":"a quick rewrite"}', usage: { input_tokens: 700, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }))
  const ran: string[] = []
  on('command.run', (_, e) => {
    ran.push(`/${e.command} ${e.args}`)
    return { text: '' }
  })
  const sent: { text: string; origin: unknown }[] = []
  on('prompt.submit', (_, e) => {
    sent.push({ text: e.text, origin: e.origin })
    return { text: e.text }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const first = await $.prompt.submit({ text: 'Make this email a bit friendlier please', origin: { kind: 'composer' } } as never)
  expect(JSON.stringify(first)).toContain('drop')
  await clock.advance(10)
  await clock.settle()
  expect(ran).toContain('/effort low')
  expect(sent.map(s => s.text)).toContain('Make this email a bit friendlier please')
})

test('slash commands and one-word replies pass straight through', async ($, on) => {
  mock.clock(on)
  mock.store(on, { mode: 'auto' })
  mock.env(on, { HOME: '/Users/test' })
  on('session.id', () => ({ value: 'sess-1' }))
  on('command.register', () => ({ value: { command: 'effort-optimizer' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const r = await $.prompt.submit({ text: 'yes', origin: { kind: 'composer' } } as never)
  expect(JSON.stringify(r)).not.toContain('drop')
})
