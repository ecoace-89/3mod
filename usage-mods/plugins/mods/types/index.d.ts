export type ModRow = {
  /** `<name>@<marketplace>`, as `claude plugin list` gives it. */
  id: string
  name: string
  marketplace: string
  /** user, project, local or managed. */
  scope: string
  enabled: boolean
  /** True when the plugin has a hooks module: a mod. False for a plugin of skills, commands or MCP servers. */
  isMod: boolean
  /** True when it is installed for another folder only, so it does not load here and is not switched from here. */
  elsewhere: boolean
  /** The plugin's one-line description, when its manifest has one. */
  description: string
}

export type Board = {
  rows: ModRow[]
  /** When the list was read, in ms. */
  at: number
  /** A line under the list: what the last switch did, or an error. */
  note: string
  /** The id being switched right now, or ''. */
  busy: string
  /** Show plugins that are not mods too. */
  showAll: boolean
}

declare module 'claude-code' {
  interface PluginState {
    mods: { board: Board | null }
  }
}
