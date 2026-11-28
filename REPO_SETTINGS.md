# Repository settings

Desired GitHub configuration for `aunysillyme/agent-personalizer`. Kept in version control so governance, discovery metadata and security settings stay auditable alongside the code. This file is repository metadata and is excluded from the published npm tarball by `package.json` `files`.

## About metadata

- **Description (151 characters, `<= 160`):** `AI custom instructions from approved entries: a profile and rules for Claude Code, Codex, Cursor, Gemini CLI and ChatGPT, kept in sync from one source.` (matches `package.json` `description` and `aunysillyme/.github/set.json` `line` byte for byte).
- **Website:** `https://agent-personalizer.aunysillyme.dev` (matches `package.json` `homepage`).
- **Topics (20 of 20 slots):**
  - `ai-agents`
  - `coding-agents`
  - `agent-skills`
  - `claude-code`
  - `codex`
  - `cursor`
  - `gemini-cli`
  - `hermes-agent`
  - `chatgpt`
  - `agents-md`
  - `claude-md`
  - `custom-instructions`
  - `system-prompt`
  - `prompt-engineering`
  - `ai-memory`
  - `personalization`
  - `obsidian`
  - `mcp`
  - `llm`
  - `cli`

## Branch protection and tag rulesets

- **Default branch:** `main`
  - Disallow force pushes: enabled.
  - Disallow deletions: enabled.
  - Required status check before merging: `Repository checks` (the aggregate gate job in `.github/workflows/harness.yml` covering Linux Node 22/24/26, macOS Node 24, packed consumer installs, website verification and Windows smoke checks).
- **Release tags ruleset:** `Protect release tags` (active on `refs/tags/*`, restricting tag creation, update and deletion so `publish.yml` resolves immutable release tags).

## Actions and security

- **GitHub Actions permissions:** SHA pinning required (`sha_pinning_required: true`); workflow default token permissions read-only; `persist-credentials: false` on every `actions/checkout` step.
- **npm publishing:** Trusted Publisher via OIDC (`.github/workflows/publish.yml`, `id-token: write` isolated to the `publish` job, Sigstore provenance attestation, zero stored npm tokens).
- **Private vulnerability reporting:** enabled (see [SECURITY.md](SECURITY.md) for the 7-day acknowledgement and 30-day fix targets).
- **Code scanning:** GitHub CodeQL default setup enabled (`actions`, `javascript-typescript`, weekly + push/PR) plus OpenSSF Scorecard SARIF upload (`.github/workflows/scorecard.yml`).
- **Dependabot:** version updates configured for `github-actions` in `.github/dependabot.yml`.
