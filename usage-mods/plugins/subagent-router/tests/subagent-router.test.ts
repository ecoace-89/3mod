import { expect, mock, test } from 'claude-code/testing'

test('an easy sub-agent job moves to Haiku, a hard one stays on the main model', async ($, on) => {
  mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  mock.env(on, { HOME: '/Users/test' })
  on('session.id', () => ({ value: 'sess-1' }))
  on('command.register', () => ({ value: { command: 'subagent-router' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  let answer = '{"tier":"fast","confidence":0.9,"effort":0.5,"effort_confidence":0.8,"risky":0.01}'
  const judges: string[] = []
  on('model.complete', (_, e) => (judges.push(String((e as { model?: string }).model)), { value: { isAnswered: true, text: answer, usage: { input_tokens: 500, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }))
  const models: (string | undefined)[] = []
  on('agent.spawn', (_, e) => {
    models.push(e.model)
    return { model: e.model ?? e.parentModel, agentId: `a${models.length}` } as never
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.agent.spawn({ subagentType: 'general-purpose', description: 'Find the files', prompt: 'List the transcript files in this folder and read their titles.', parentModel: 'claude-opus-5-5' } as never)
  expect(models[0]).toBe('claude-haiku-5-5')
  // Sonnet judges by default.
  expect(judges[0]).toBe('sonnet')

  answer = '{"tier":"deep","confidence":0.8,"effort":2,"effort_confidence":0.7,"risky":0.1}'
  await $.agent.spawn({ subagentType: 'general-purpose', description: 'Judge the contract', prompt: 'Review this supplier contract for legal and financial risk.', parentModel: 'claude-opus-5-5' } as never)
  expect(models[1] === undefined || models[1] === 'claude-opus-5-5').toBe(true)
})

test('/subagent-router haiku makes Haiku the judge', async ($, on) => {
  mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  mock.env(on, { HOME: '/Users/test' })
  on('session.id', () => ({ value: 'sess-2' }))
  on('command.register', () => ({ value: { command: 'subagent-router' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  const judges: string[] = []
  on('model.complete', (_, e) => (judges.push(String((e as { model?: string }).model)), { value: { isAnswered: true, text: '{"tier":"fast","confidence":0.9,"risky":0.01}', usage: { input_tokens: 500, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }))
  on('agent.spawn', (_, e) => ({ model: e.model ?? e.parentModel, agentId: 'b1' }) as never)

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const said = await $.command.run({ command: 'subagent-router', args: 'haiku' } as never)
  expect(String((said as { text?: string }).text)).toContain('Haiku')
  await $.agent.spawn({ subagentType: 'general-purpose', description: 'Find the files', prompt: 'List the files.', parentModel: 'claude-opus-5-5' } as never)
  expect(judges[0]).toBe('haiku')
})
