// Mods: /mods opens a pane listing every mod installed on this computer, from any marketplace, with an On/Off
// switch each. A switch runs Claude Code's own `claude plugin enable|disable` at the plugin's scope, then reloads
// plugins.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Board, ModRow } from '../types'

const NAME = 'mods'
const PANE = 'mods'
const TITLE = 'Mods'
const SELF = 'mods'

const ON = '#16a34a'
const OFF = '#9ca3af'
const ACCENT = '#d97757'
const BAD = '#dc2626'

const board = atom({ plugin: 'mods', key: 'board' } as const, null as Board | null)

let home = ''
let cwd = ''
let cli = ''

type Listed = { id?: unknown; scope?: unknown; enabled?: unknown; installPath?: unknown; readFromFolder?: unknown; projectPath?: unknown }

// The Claude Code program that runs this session, so the switch edits the same settings it reads: the desktop
// app's own copy for its version, then the usual install, then whatever `claude` the shell finds.
async function findCli($: EngineInterface): Promise<string> {
  const version = await $.session
    .version()
    .then(v => v.version)
    .catch(() => '')
  const appDir = `${home}/Library/Application Support/Claude/claude-code/${version}`
  if (version && (await $.fs.exists(appDir).catch(() => false))) {
    const builds = await $.fs.list(appDir).catch(() => [])
    for (const b of builds) {
      const path = `${appDir}/${b.name}/claude.app/Contents/MacOS/claude`
      if (await $.fs.exists(path).catch(() => false)) return path
    }
  }
  if (await $.fs.exists(`${home}/.local/bin/claude`).catch(() => false)) return `${home}/.local/bin/claude`
  const r = await $.process.run(['/bin/sh', '-lc', 'command -v claude']).catch(() => null)
  return r?.stdout.trim() || 'claude'
}

async function isMod($: EngineInterface, folder: string): Promise<{ mod: boolean; description: string }> {
  let mod = false
  let description = ''
  try {
    const hooks = JSON.parse(String(await $.fs.read(`${folder}/hooks/hooks.json`))) as { modules?: unknown }
    mod = Array.isArray(hooks.modules) && hooks.modules.length > 0
  } catch {
    // No hooks module: skills, commands or MCP servers only.
  }
  try {
    const manifest = JSON.parse(String(await $.fs.read(`${folder}/.claude-plugin/plugin.json`))) as { description?: unknown }
    if (typeof manifest.description === 'string') description = manifest.description
  } catch {
    // No description to show.
  }
  return { mod, description }
}

async function list($: EngineInterface): Promise<ModRow[]> {
  const r = await $.process.run([cli, 'plugin', 'list', '--json'], { cwd, timeoutMs: 30_000 })
  if (r.exitCode !== 0) throw new Error((r.stderr || r.stdout).trim().slice(0, 200) || `exit ${r.exitCode}`)
  const listed = JSON.parse(r.stdout) as Listed[]
  const rows: ModRow[] = []
  for (const p of listed) {
    if (typeof p.id !== 'string') continue
    const [name = p.id, marketplace = ''] = p.id.split('@')
    // Claude Code's own built-in plugins (telemetry, privacy and the like) are not the person's to switch here.
    if (marketplace === 'builtin') continue
    const scope = typeof p.scope === 'string' ? p.scope : 'user'
    const folder = typeof p.readFromFolder === 'string' ? p.readFromFolder : typeof p.installPath === 'string' ? p.installPath : ''
    const elsewhere = (scope === 'local' || scope === 'project') && typeof p.projectPath === 'string' && p.projectPath !== cwd
    const { mod, description } = folder ? await isMod($, folder) : { mod: false, description: '' }
    rows.push({ id: p.id, name, marketplace, scope, enabled: p.enabled === true, isMod: mod, elsewhere, description })
  }
  // Mods first, those that load here before those for other folders, then by name.
  return rows.sort((a, b) => Number(b.isMod) - Number(a.isMod) || Number(a.elsewhere) - Number(b.elsewhere) || a.name.localeCompare(b.name))
}

async function refresh($: EngineInterface, note?: string) {
  const old = await read($, board)
  try {
    const rows = await list($)
    const at = await $.clock.now()
    await update($, board, () => ({ rows, at, note: note ?? old?.note ?? '', busy: '', showAll: old?.showAll ?? false }))
  } catch (err) {
    await update($, board, () => ({ rows: old?.rows ?? [], at: old?.at ?? 0, note: `Could not read the plugin list: ${String(err instanceof Error ? err.message : err)}`, busy: '', showAll: old?.showAll ?? false }))
  }
}

async function toggle($: EngineInterface, id: string) {
  const b = await read($, board)
  const row = b?.rows.find(r => r.id === id)
  if (!b || !row || row.elsewhere || row.name === SELF) return
  const verb = row.enabled ? 'disable' : 'enable'
  await update($, board, x => (x ? { ...x, busy: id, note: `${row.enabled ? 'Turning off' : 'Turning on'} ${row.name}…` } : x))
  const r = await $.process.run([cli, 'plugin', verb, id, '--scope', row.scope], { cwd, timeoutMs: 30_000 }).catch(err => ({ exitCode: 1, stdout: '', stderr: String(err) }))
  if (r.exitCode !== 0) {
    await refresh($, `Could not ${verb} ${row.name}: ${(r.stderr || r.stdout).trim().slice(0, 160)}`)
    return
  }
  let reloaded = true
  try {
    await $.command.run({ command: 'reload-plugins' })
  } catch {
    reloaded = false
  }
  const scopeWords = row.scope === 'user' ? 'in every folder' : row.scope === 'local' ? 'in this folder' : `at ${row.scope} scope`
  await refresh($, `${row.name} is ${row.enabled ? 'off' : 'on'} ${scopeWords}.${reloaded ? '' : ' Type /reload-plugins (or start a new session) for it to take effect.'}`)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    home = ((await $.env.get('HOME').catch(() => undefined)) ?? '').trim()
    cwd = await $.session.cwd()
    cli = await findCli($)
    await $.command.register({ name: 'mods', description: 'Open the Mods pane: every mod installed on this computer, with an On/Off switch each' })
    return next(e)
  })

  on('command.run', { command: 'mods' }, async $ => {
    await refresh($)
    const opened = await $.ui.open({ id: PANE, title: TITLE })
    const b = await read($, board)
    const mods = b?.rows.filter(r => r.isMod) ?? []
    return {
      text: `${TITLE}: ${mods.length} mod${mods.length === 1 ? '' : 's'} installed, ${mods.filter(r => r.enabled && !r.elsewhere).length} on here. ${opened.isPlaced ? 'Pane open.' : `The pane waits to be drawn (${opened.reason}).`}`,
    }
  })

  on('ui.press', { plugin: NAME }, async ($, e) => {
    if (e.element.startsWith('toggle:')) await toggle($, e.element.slice('toggle:'.length))
    else if (e.element === 'refresh') await refresh($, '')
    else if (e.element === 'all') await update($, board, x => (x ? { ...x, showAll: !x.showAll } : x))
    else if (e.element === 'close') await $.ui.close({ id: PANE }).catch(() => undefined)
    return { element: e.element }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const noop = () => undefined
    const width = Math.max(32, e.props.bodyColumns)
    const b = await read($, board)
    if (!b) return <Text dimColor>Reading the installed plugins…</Text>

    const here = b.rows.filter(r => !r.elsewhere)
    const mods = here.filter(r => r.isMod)
    const others = here.filter(r => !r.isMod)
    const away = b.rows.filter(r => r.elsewhere && r.isMod)

    const row = (r: ModRow) => {
      const self = r.name === SELF
      const busy = b.busy === r.id
      const color = r.enabled ? ON : OFF
      return (
        <Box key={`row-${r.id}`} flexDirection="column" width={width} marginTop={1} paddingLeft={1} borderStyle="single" borderColor={r.enabled ? ON : undefined} borderDimColor={!r.enabled}>
          <Box flexDirection="row" justifyContent="space-between" gap={1}>
            <Text wrap="truncate-end">
              <Text color={color}>{r.enabled ? '● ' : '○ '}</Text>
              <Text bold={r.enabled} dimColor={!r.enabled}>{r.name}</Text>
              <Text dimColor>{`  ${r.marketplace} · ${r.scope === 'user' ? 'every folder' : r.scope === 'local' ? 'this folder' : r.scope}`}</Text>
            </Text>
            {self ? (
              <Text dimColor>this pane</Text>
            ) : r.elsewhere ? (
              <Text dimColor>other folder</Text>
            ) : (
              <Button key={`toggle:${r.id}`} label={busy ? '…' : r.enabled ? 'On' : 'Off'} variant={r.enabled ? 'primary' : 'secondary'} onPress={noop} />
            )}
          </Box>
          {r.description ? (
            <Text dimColor wrap="truncate-end">
              {r.description}
            </Text>
          ) : null}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" width={width}>
        <Box flexDirection="row" justifyContent="space-between">
          <Text>
            <Text bold color={ACCENT}>
              {TITLE}
            </Text>
            <Text dimColor>{`  ${mods.filter(r => r.enabled).length} of ${mods.length} on here`}</Text>
          </Text>
          <Box flexDirection="row" gap={1}>
            <Button key="refresh" label="Refresh" dimColor onPress={noop} />
            <Button key="close" label="Close" role="dismiss" onPress={noop} />
          </Box>
        </Box>
        <Text dimColor wrap="wrap">
          On and Off switch the plugin itself, as `claude plugin enable` and `disable` do, at the scope it was installed with. Every folder means every chat on this computer.
        </Text>
        {mods.length ? mods.map(row) : <Text dimColor>No mods installed.</Text>}
        {away.length ? (
          <Text dimColor wrap="wrap">{`Installed for other folders only: ${away.map(r => r.name).join(', ')}.`}</Text>
        ) : null}
        <Box flexDirection="row" marginTop={1}>
          <Button key="all" label={b.showAll ? `Hide other plugins (${others.length})` : `Show other plugins (${others.length})`} dimColor onPress={noop} />
        </Box>
        {b.showAll ? others.map(row) : null}
        {b.note ? (
          <Text color={b.note.startsWith('Could not') ? BAD : ON} wrap="wrap">
            {b.note}
          </Text>
        ) : null}
      </Box>
    )
  })
}
