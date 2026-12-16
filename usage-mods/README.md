# Usage mods for Claude Code

Five plugins for Claude Code: three mods that make your usage last longer, a `/mods` switchboard to turn any mod on
or off, and a `/savings` pane that shows what the mods saved. Vietnamese guide: `HUONG-DAN.md`.

## What each one does

| Plugin | What it does | Command |
|---|---|---|
| Read Router (`read-router`) | A file read over about 2,000 tokens, or a connector result over about 4,000, goes to Haiku first. Claude gets notes with line numbers and the path to the full thing, so the big text never sits in the chat to be reread on every message. A side pane shows each hand-off. | `/read-router` (`full`, `off`, `on`, `off everywhere`, `haiku`, `sonnet`, `pane`) |
| Sub-agent Router (`subagent-router`) | Before a sub-agent starts, a judge model reads its task: simple jobs run on Haiku, everyday jobs on Sonnet, hard jobs stay on the main model. The judge is Sonnet by default; Haiku is about 20 times cheaper (the `judgeModel` setting, or `/subagent-router haiku`). The main chat's model never changes. A side pane shows each pick and the dollars saved. | `/subagent-router` (`pane`, `off`, `on`, `sonnet`, `haiku`) |
| Effort Optimizer (`effort-optimizer`) | Haiku reads each prompt, with Claude's last reply, and picks the effort it needs. The prompt waits, a dialog offers Switch or Keep, and Switch runs the real `/effort` so the effort picker shows the change. Then the prompt goes in. | `/effort-optimizer` (`suggest`, `auto`, `off`, `on`, `restore`) |
| Mods (`mods`) | `/mods` opens a side pane listing every mod installed on your computer, from any marketplace, with an On/Off switch each. A switch runs Claude Code's own `claude plugin enable` or `disable`, then reloads plugins. | `/mods` |
| Savings (`savings`) | `/savings` opens a side pane: tokens saved today and in this chat, what the helper models cost, dollars a model choice saved, and this chat's real context size and cost. | `/savings` |

All dollar figures are list-price estimates, not your bill. The mods log one line per action to
`~/.claude/usage-mods/savings.jsonl`, which the Savings pane reads.

## Where they run

Inside Claude Code: the terminal, the Code tab in the Claude desktop app, and VS Code. They do nothing in the Claude
chat app or in Cowork.

## Requirements

Claude Code 2.1.287 or newer in the terminal, or 2.1.286 or newer in the desktop app.

## Install

Easiest, for beginners: open the unzipped `usage-mods` folder in Claude Code and type
"Read HUONG-DAN.md and install these mods for me". Claude runs the steps below.

By hand:

1. Unzip. You get one folder, `usage-mods`.
2. Add it as a marketplace, using the path to that folder:

   ```bash
   claude plugin marketplace add ~/Downloads/usage-mods
   ```

3. Install the mods you want, one line each:

   ```bash
   claude plugin install read-router@usage-mods
   claude plugin install subagent-router@usage-mods
   claude plugin install effort-optimizer@usage-mods
   claude plugin install mods@usage-mods
   claude plugin install savings@usage-mods
   ```

4. Type `/reload-plugins` in an open session, or start a new one.

Keep the `usage-mods` folder where it is after installing: Claude Code reads the mods from it.

Then type `/mods` to see every mod with its switch, and `/savings` to see what they saved.

## License

MIT, see `LICENSE`. The Sub-agent Router contains modified MIT-licensed code; its own license and change notes are in
`plugins/subagent-router/LICENSE`.
