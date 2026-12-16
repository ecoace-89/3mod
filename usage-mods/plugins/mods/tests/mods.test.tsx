import { expect, mock, test } from 'claude-code/testing'

const LIST = [
  { id: 'cache-clock@usage-mods', scope: 'local', enabled: true, readFromFolder: '/p/cache-clock', projectPath: '/sandbox' },
  { id: 'word-count@other-mods', scope: 'user', enabled: true, installPath: '/c/word-count' },
  { id: 'notes@notes-skill', scope: 'user', enabled: true, installPath: '/c/notes-skill' },
  { id: 'cc-plugin-privacy@builtin', scope: 'user', enabled: true, installPath: '/c/privacy' },
  { id: 'read-router@usage-mods', scope: 'local', enabled: true, readFromFolder: '/p/read-router', projectPath: '/elsewhere' },
]
const PANE = { plugin: 'mods', component: 'Pane', requestId: 'mods', props: { title: 'Mods', isFocused: false, bodyColumns: 70, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as const

test('/mods lists the mods with switches, and a switch runs plugin disable at its scope', async ($, on) => {
  mock.clock(on)
  mock.env(on, { HOME: '/Users/test' })
  on('session.cwd', () => ({ value: '/sandbox' }))
  on('session.version', () => ({ value: { version: '9.9.9', base: '9.9.9', builtAt: '' } }) as never)
  on('fs.exists', (_, e) => ({ value: (e as unknown as { path: string }).path === '/Users/test/.local/bin/claude' }) as never)
  on('fs.list', () => ({ value: [] }) as never)
  on('fs.read', (_, e) => {
    const path = (e as unknown as { path: string }).path
    if (path.endsWith('hooks/hooks.json')) return { value: path.includes('notes-skill') ? '{}' : '{"modules":["./register.tsx"]}' } as never
    return { value: '{"description":"a test mod"}' } as never
  })
  const runs: string[][] = []
  on('process.run', (_, e) => {
    const argv = (e as unknown as { argv: string[] }).argv
    runs.push(argv)
    const out = argv[2] === 'list' ? JSON.stringify(LIST) : ''
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  on('command.register', () => ({ value: { command: 'mods' } }))
  const commands: string[] = []
  on('command.run', (_, e) => {
    commands.push(e.command)
    return { text: '' }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/sandbox', surface: 'desktop', isInteractive: true })
  const out = await $.command.run({ command: 'mods', args: '' } as never)
  expect(out.text).toContain('3 mods installed, 2 on here')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface } as never)
    expect(await ui.find({ type: 'Text', text: /word-count/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /other folders only: read-router/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /cc-plugin-privacy/ })).toBeUndefined()
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' } as never)
  await ui.press({ key: 'toggle:word-count@other-mods' } as never)
  await ui.unmount()
  expect(runs.some(a => a.join(' ') === '/Users/test/.local/bin/claude plugin disable word-count@other-mods --scope user')).toBe(true)
  expect(commands).toContain('reload-plugins')
})
