import { expect, mock, test } from 'claude-code/testing'

const BIG = Array.from({ length: 400 }, (_, i) => `Line ${i + 1}: the meeting decided item ${i} and moved on to the next point of the agenda.`).join('\n')


test('a big Read gets Haiku notes, a small one passes', async ($, on) => {
  mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  mock.env(on, { HOME: '/Users/test' })
  on('session.id', () => ({ value: 'sess-1' }))
  on('command.register', () => ({ value: { command: 'read-router' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'Read the meeting notes and list every decision', toolUses: [] }] }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  let asked = 0
  on('model.complete', () => {
    asked += 1
    return { value: { isAnswered: true, text: '- L1-L400: every line records one decision, items 0 to 399.', usage: { input_tokens: 9000, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }
  })
  on('tool.call', (_, e) => {
    const path = (e as unknown as { file_path: string }).file_path
    const content = path.endsWith('big.txt') ? BIG : 'short file'
    const numLines = content.split('\n').length
    return { result: { type: 'text', file: { filePath: path, content, numLines, startLine: 1, totalLines: numLines } }, text: content } as never
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const big = await $.tool.call({ tool: 'Read', file_path: '/Users/test/big.txt' })
  const bigText = JSON.stringify(big)
  expect(bigText).toContain('[Read Router] Notes on /Users/test/big.txt')
  expect(asked).toBe(1)

  const small = await $.tool.call({ tool: 'Read', file_path: '/Users/test/small.txt' })
  expect(JSON.stringify(small)).toContain('short file')
  expect(asked).toBe(1)

  // Instruction files always pass word for word.
  const skill = await $.tool.call({ tool: 'Read', file_path: '/Users/test/big.txt/../skills/x/SKILL.md' })
  expect(JSON.stringify(skill)).not.toContain('[Read Router]')
})
