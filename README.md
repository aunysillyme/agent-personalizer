# agent-personalizer

[![npm](https://img.shields.io/npm/v/agent-personalizer.svg)](https://www.npmjs.com/package/agent-personalizer) [![harness](https://github.com/aunysillyme/agent-personalizer/actions/workflows/harness.yml/badge.svg)](https://github.com/aunysillyme/agent-personalizer/actions/workflows/harness.yml) [![release](https://img.shields.io/github/v/tag/aunysillyme/agent-personalizer?label=release)](https://github.com/aunysillyme/agent-personalizer/blob/main/CHANGELOG.md) [![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/aunysillyme/agent-personalizer/badge)](https://scorecard.dev/viewer/?uri=github.com/aunysillyme/agent-personalizer)

**AI custom instructions kept in sync across every AI you use:** Claude Code, Codex, Cursor, Gemini CLI, Gemini (via Antigravity CLI), Hermes Agent and ChatGPT, rendered from one source.

**The problem:** Custom instructions live in each app separately, drift apart and fade over a long chat.

**What you get:** One profile and one rule source, rendered into the exact file each AI reads, with a check that fails when a generated copy drifts.

## Quick start

```bash
npx agent-personalizer
```

![Earlier product tour showing one profile and rule source rendered into each AI's own file, kept in sync by the drift check.](https://raw.githubusercontent.com/aunysillyme/agent-personalizer/main/docs/trailer.gif)

## What it sets up

| Part | What it gives you |
|---|---|
| `USER.md` | Your profile, communication preferences and how firmly you mean things. It owns the profile in every profile export. |
| `LEARNED.md` | Entries you confirmed or declined, shared with every personal AI target you selected. |
| Local session digest | With your yes, recent typed messages your AI uses to ask up to five evidence-backed questions. |
| `AGENT_ONBOARDING.md` | Your AI's reading order, writing policy, off-limits topics and approval steps. |
| `CLAUDE.md` | Your profile and selected rules in Claude Code's project instruction file. |
| `AGENTS.md` | Your profile and selected rules in the project file used by Codex, Cursor and Hermes Agent. |
| `GEMINI.md` | Your profile and selected rules in the instruction file read by Gemini CLI and Gemini (via Antigravity CLI). |
| ChatGPT paste files | `chatgpt-box1.txt` for your profile and `chatgpt-box2.txt` for response instructions, plus a preview with counts. |
| `system-prompt.md` | Shareable universal rules for another chat app, bot or API. |
| Notes folder, level 2 | A folder index, weekly session template, decisions log and inbox for local or fallback notes tools. |
| `rules/`, level 3 | Editable rule sources with universal, personal, AI-specific and origin sections. |
| Renderer, level 3 | Regenerate the selected AI files from your profile, rules and onboarding answers. |
| Drift check, level 3 | A failing check when a generated block or ChatGPT paste file differs from its source. |
| Session-start contract, level 3 | Put your onboarding restrictions and selected rules into context at session start. |
| Forbidden-string check, level 3 | Catch text and paths matching your private list before sharing files. |
| `.agent-personalizer.json` | Your targets, level, answers and installed-file history for later runs and removal. |

## After you install

Start your AI in the installed project folder. Ask it which instruction file loaded and what your writing policy is. Confirm those answers against AGENT_ONBOARDING.md before the first write.

If you accepted session reading, `/personalize` in Claude Code and Gemini CLI, or the procedure in Codex's home file, asks up to five questions with a count and a short quote. Yes records a confirmed entry; no records a declined entry that is never asked again. Every approved entry reaches your selected personal AI files. As you work, a second correction of the same thing prompts one "Make it a rule?" question.

For ChatGPT, open Settings → Personalization and enable customization. Copy the exported profile (`chatgpt-box1.txt`) and response instructions (`chatgpt-box2.txt`) into the fields your current interface provides, checking its displayed limits. Re-paste after updates; the [paste guide](docs/paste-guide.md) covers each app.

File generation, re-runs and uninstall run in CI on Linux, macOS and Windows; your client's context view confirms loading on your setup.

<!-- set:start -->
## Part of a set

| Repo | What it gives you |
|---|---|
| **agent-personalizer** | AI custom instructions from approved entries: a profile and rules for Claude Code, Codex, Cursor, Gemini CLI and ChatGPT, kept in sync from one source. |
| [model-orchestrator](https://github.com/aunysillyme/model-orchestrator) | Model router for AI coding agents: routes routine work to cheaper models with routing rules, 8 subagents, hooks and a CLI runner |
| [repo-build-skill](https://github.com/aunysillyme/repo-build-skill) | Skill pack that teaches your AI to build, release and launch a GitHub repo: stack pick, README, AGENTS.md, llms.txt, repo SEO and AEO, trusted publishing. |
| [website-build-skill](https://github.com/aunysillyme/website-build-skill) | A skill pack that turns your AI into an expert website builder: current research, design, code, accessibility, speed, SEO and security, alone or as a team. |
| [lean-browser-use](https://github.com/aunysillyme/lean-browser-use) | Cut Claude Code browser use cost 24% to 49% with OpenAI and Gemini keys: checked page answers, safe clicks, fresh runner and token meter. One npx command. |
| [lean-computer-use](https://github.com/aunysillyme/lean-computer-use) | Background Mac computer control for AI agents: desk tools, a fresh runner subagent, retry guards and a transcript token meter, installed with one command |
| [decompose](https://github.com/aunysillyme-dev/aunx-decompose) | Task planner and wave checker for AI coding agents: splits prompts into checkable units and parallel waves, rejecting cycles and overlapping writes |
| [aunx-skills](https://github.com/aunysillyme-dev/aunx-skills) | Ten standalone agent skills for Claude Code, Codex, Cursor and Gemini CLI: full output keeper, number guard, docs fetch ladder, rename sweep and more |
| [stack](https://github.com/aunysillyme-dev/stack) | AI tools list for everything you build with AI: curated stacks of tools, models and workflows as open JSON. Video and design live, more coming. |
| [shared-agent-memory](https://github.com/aunysillyme-dev/shared-agent-memory) | Shared memory for AI coding agents: installs a collector, a local SQLite vector store and one MCP search tool so Claude Code, Codex and Gemini CLI share memory |
<!-- set:end -->

## Choose your setup

The first install asks for a folder if `--dir` is missing, then which AIs you use and whether it may read your past sessions. The AI choices are pre-selected from installed Claude Code, Codex and Gemini CLI folders; Enter accepts them. Consent defaults to No. Level 1 is the default; `--level` selects another. There is no questionnaire. Working preferences keep safe defaults and remain editable through `--answers` or the saved config.

| Level | What you get |
|---|---|
| **1. Profile and home files** | The profile, onboarding and five core rules for the AIs you pick. |
| **2. Dynamic docs** | Everything above, plus local notes templates maintained under your writing policy. Cloud notes tools use connector pointers. |
| **3. Mechanisms** | All eleven rules, plus editable rule sources, the renderer, drift check, hook and forbidden-string gate. |

For a headless install with defaults:

```bash
npx agent-personalizer --dir . --ai claude,agents --level 1 --yes --defaults
```

For every project, install one global level-1 profile:

```bash
npx agent-personalizer --global --ai claude,agents,gemini,hermes --yes
```

The source lives in `~/.agent-personalizer/`; marked blocks go to `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` (or `$CODEX_HOME/AGENTS.md`), `~/.gemini/GEMINI.md` and `~/.hermes/SOUL.md` for the selected targets. User text outside the blocks stays byte for byte. For Hermes in a project, use `--ai agents` for `AGENTS.md`. `--global` supports these four targets and level 1; it excludes `--dir`. Re-run with `--global`, learn across all projects with `learn --global`, and remove owned global content with `--global --uninstall`. See [global installation](docs/install.md#every-project-with-one-profile).

Levels 1 and 2 carry the Core 5: read the profile first, evidence before assertion, output style, act or ask, and ask before it repeats. Level 3 retains all eleven, with each target's existing surface and signature selection.

Node 24 or 26 (active LTS) is recommended; 22 or later runs. Published on npm with provenance. [Installation](docs/install.md) covers scripted answers, every flag, notes tools and manual copying.

The tool runs locally after `npx` fetches the package. The installer and renderer make no network calls and send no telemetry. Project writes stay inside the folder you name, except inside a Git work tree where install updates the enclosing repository's Git `info/exclude` (and `hooks/pre-commit` only when you pass `--precommit` at level 3; see [preflight and writes](docs/guarantees.md#preflight-and-writes)). Global writes (`--global`) use only `~/.agent-personalizer/` and the selected AI home paths above. Edited source files are preserved and named.

## Privacy

With your yes, learning reads up to 20 recent sessions kept by your selected Claude Code, Codex or Gemini CLI apps, plus Codex memory notes. It keeps typed messages, drops AI replies and tool output, and saves one local `.agent-personalizer/digest.md` ignored by git. The terminal lists files and counts, never message text. Your AI reads the digest, so its contents go to that provider again, like anything you paste in.

Reuse only history you are allowed to share. Past sessions can include other people's details; put their names or other private terms in `check/forbidden.local.txt` before accepting. Check your agreement for work or client accounts. `npx agent-personalizer learn --forget` deletes the digest, and uninstall removes unchanged recorded digest files; both leave your AI apps' history alone. agent-personalizer is not affiliated with Anthropic, OpenAI, Google, Anysphere or Nous Research, and their saved formats can change. See [learning and privacy](docs/learning.md).

## Keep it in sync

Re-run the installer to refresh an install. It asks nothing and keeps your saved AIs, level and answers. To change answers, supply a JSON file:

```bash
npx agent-personalizer --dir . --ai claude,agents --level 1 --yes --answers my-answers.json
```

Untouched installer files update to what a fresh install with those answers would create. Edited files stay yours. Home pointer lines that still match the previous template update or disappear when obsolete; edited lines stay byte for byte and are named for manual review. Changing the notes path keeps the old folder and names it next to the new one. Upgrading refreshes untouched tools and rule copies; edited copies are kept with a replacement step.

`USER.md` updates while it remains an untouched installer profile. An edited or pre-existing profile stays the source for every profile export, including ChatGPT. Changed onboarding answers are named so you can carry them into your profile by hand.

`LEARNED.md` is user-owned from its first install and never overwritten by a re-run. To gather newer evidence, run `npx agent-personalizer learn --dir .`; each read needs consent.

At level 3, edit `USER.md`, `LEARNED.md` or a source in `rules/`, then render and check:

```bash
node render/render.cjs --dir .
node render/render.cjs --dir . --check
```

`--check` exits 0 when current, 1 on drift and 2 on invalid input. Start a new client session to load changed files and re-paste exports into chat apps. Each rule's `origin` section explains the failure it prevents; keep that story when adding a rule. See [updating an install](docs/install.md#updating-an-install).

## Put the contract in context

At level 3, [register the Claude Code or Gemini CLI hook](hooks/README.md) to inject the onboarding restrictions and `inject: true` rules at session start. For another AI, generate a prompt to paste into its first message:

```bash
node render/render.cjs --dir . --contract > contract.txt
```

The [instruction tiers](docs/tiers.md) explain where style, home files, contracts, rule owners and memory belong. The contract puts your instructions in context; your host and model apply them.

## Check for private strings

At level 3, copy the example list, fill it with your identifiers and keep it in your project's `.gitignore`:

```bash
cp check/forbidden.example.txt check/forbidden.local.txt
node check/gate.cjs --dir .
```

The gate checks file text and paths against that list. A missing or malformed list is refused. [Configure the gate](docs/guarantees.md#forbidden-string-gate) for your project before sharing it.

## Companion tools

Select your notes tool through saved onboarding answers or an answers file:

```bash
npx agent-personalizer --dir . --answers my-answers.json
```

[Companion setup](docs/companions.md) explains notes connectors and how to apply onboarding answers to operations routed through a configured companion.

| Tool | What it gives you |
|---|---|
| [reliquary-tc](https://github.com/The-40-Thieves/reliquary-tc) | Governed Obsidian access: configure folder permissions from your off-limits answer and human approval from your always-ask answer. |
| [The Context Layer](https://sierracatalina.com/context-layer) | Purpose-bound context with receipts; its decide and vault stages apply your write policy and off-limits boundaries. |

## Common questions

### How do I share custom instructions across Claude Code, Codex, Cursor, Gemini CLI, Hermes Agent and ChatGPT?

Run `npx agent-personalizer` to generate native instruction files for every selected AI from one `USER.md` profile, `LEARNED.md` log and rule source. Coding agents load their generated files automatically, while ChatGPT gets plain-text exports (`chatgpt-box1.txt` and `chatgpt-box2.txt`) ready to paste.

### What is the difference between CLAUDE.md, AGENTS.md, GEMINI.md and SOUL.md?

`agent-personalizer` writes each AI's native instruction file from the same source: `CLAUDE.md` for Claude Code, `AGENTS.md` for Codex, Cursor and project-level Hermes Agent, `GEMINI.md` for Gemini CLI and Gemini (via Antigravity CLI), and `~/.hermes/SOUL.md` for global Hermes Agent installs. See [What it sets up](#what-it-sets-up) and the [paste guide](docs/paste-guide.md) for loading details.

### How do I set one global AI profile across all of my repositories?

Run `npx agent-personalizer --global --ai claude,agents,gemini,hermes --yes` to store one shared profile in `~/.agent-personalizer/` and sync marked blocks into `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md` (or `$CODEX_HOME/AGENTS.md`), `~/.gemini/GEMINI.md` and `~/.hermes/SOUL.md` while preserving existing text outside the markers.

### How do I update my AI profile or change an onboarding answer?

Run `npx agent-personalizer --dir . --answers my-answers.json` to apply new onboarding preferences, or edit `USER.md`, `LEARNED.md` and `rules/` directly in a level-3 `agent-personalizer` install and run `node render/render.cjs --dir .` before re-pasting changed chat exports.

### How do I check generated AI instruction files for drift in CI?

Run `node render/render.cjs --dir . --check` in a level-3 `agent-personalizer` setup to verify every generated block and ChatGPT paste file against `USER.md`, `LEARNED.md` and `rules/`. Exit 0 confirms the files match their sources, exit 1 names drifted files and exit 2 refuses invalid input.

### How do I uninstall agent-personalizer without losing my notes or edits?

Preview removal with `npx agent-personalizer --uninstall --dir . --dry`, then run `npx agent-personalizer --uninstall --dir .`. `agent-personalizer` compares recorded SHA-256 hashes, removes unchanged generated files and digests, restores untouched host files byte for byte, and keeps edited files, user-written notes and any `LEARNED.md` with entries.

## Uninstall

Preview with --uninstall --dry. Removal compares recorded install hashes, keeps edited files, notes and a `LEARNED.md` with entries, removes unchanged recorded digest files, and lists any hook registration you must remove.

```bash
npx agent-personalizer --uninstall --dir . --dry
npx agent-personalizer --uninstall --dir .
```

The inventory covers every path recorded by any install run, including earlier notes folders and rules omitted by later answers. Existing home files keep their own text while an unchanged generated block is removed. Only install-created empty folders are removed; the configuration goes last and stays while tracked files are retained. See [removal details](docs/install.md#uninstall).

## Read next

Start at the [documentation index](docs/README.md):

- **[Install and uninstall](docs/install.md):** flags, scripted answers, re-runs, upgrades and removal.
- **[Learning and privacy](docs/learning.md):** consent, session sources, evidence-backed questions, entries and forgetting the digest.
- **[Instruction tiers](docs/tiers.md):** where each kind of instruction belongs.
- **[Paste guide](docs/paste-guide.md):** how each AI loads its files and how to activate exports.
- **[Companions](docs/companions.md):** notes connectors and enforcement tools.
- **[Guarantees](docs/guarantees.md):** source ownership, drift checks, preflight and runtime safety.
- **[Changelog](CHANGELOG.md):** release history.
- **[Support](SUPPORT.md):** question, bug, feature and private security routes.

**For agents:** read [`llms.txt`](llms.txt) for documentation links and [`AGENTS.md`](AGENTS.md) for contributor instructions. Headless setup: `npx agent-personalizer --dir . --ai claude,agents --level 1 --yes --defaults`.

## Contributing

Contributions are welcome: a new AI target, a notes tool, an example user, or a failure you hit with steps to reproduce it. [CONTRIBUTING.md](CONTRIBUTING.md) covers the rule format and checks; [MAINTAINERS.md](MAINTAINERS.md) names the owner and release responsibilities.

Pull requests are accepted under the [contributor license agreement](CLA.md); the checkbox in the pull request template records your agreement.

The harness (`test/run.sh: 103 checks`) tests exact exit codes and adversarial fixtures. The real forbidden-list check stays local and prints a skip when the private list is absent.

## License

[MIT](LICENSE). Use, change, share and sell copies under its terms. Attribution is appreciated: *Built with agent-personalizer (https://github.com/aunysillyme/agent-personalizer)*.

Security reports: [SECURITY.md](SECURITY.md). Releases: [RELEASING.md](RELEASING.md).

Built in public by [@AunySillyMe](https://x.com/AunySillyMe).
