export type Level = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export type Band = {
  /**
   * checking: Haiku is reading the prompt. applied: the picker moved (the real /effort ran).
   * request: the picker did not follow, so the mod set the level on this prompt's requests only.
   * info: the Learn more panel.
   */
  phase: 'checking' | 'applied' | 'request' | 'info'
  /** Changes with every new band, so an old timer never clears a newer one. */
  id: number
  level: Level
  /** The level the chat ran at before. */
  from: Level | ''
  /** One short reason from Haiku. */
  why: string
  /** A line under the band: an error, or how the level was set. */
  note: string
}

declare module 'claude-code' {
  interface PluginState {
    'effort-optimizer': {
      band: Band | null
      /** The level this mod puts on each main-chat request of the running turn when /effort did not take; null when none. */
      override: Level | null
    }
  }
}
