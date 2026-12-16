export type Row = {
  key: string
  ms: number
  session: string
  mod: string
  part: string
  action: string
  before: number
  after: number
  /** Helper model cost at list price, or null. */
  helperUsd: number | null
  helperModel: string
  /** Dollars a model choice saved (sub-agent router), or null. */
  usdSaved: number | null
}

export type Totals = { actions: number; before: number; after: number; saved: number; helperUsd: number; usdSaved: number; valueUsd: number }

export type Ledger = {
  rows: Row[]
  today: Totals
  chat: Totals
  chats: number
  day: string
  /** The main model the saved tokens are priced on. */
  model: string
  error: string
}

export type Live = { tokens: number | null; window: number; percent: number | null; usd: number | null }

export type View = { filter: 'chat' | 'today' | 'all' }

declare module 'claude-code' {
  interface PluginState {
    savings: { ledger: Ledger | null; live: Live | null; view: View }
  }
}
