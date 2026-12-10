# AGENTS.md — `lab2-dsh-plugin` (`dsh-profiler`)

> **Read this file before modifying any code.** Single source of truth for all AI agents working on `dsh-profiler` (Lab2 Part 3).

## 1. Project Overview

**`dsh-profiler`** is a DeepSeek Harness (`dsh`) observability & safety plugin built on **Cordis** (`@deepseek-ai/cordis`) and packaged as a `dsh.bundle`:
- **Collectors** (`src/collectors/`): Hook into LLM requests and `tools/execute` to record `TraceSpan`s (tokens, latency, tool status/errors) per `sessionId`.
- **Engine & Guards** (`src/engine/`): Calculate estimated cost, detect tool retry dead-loops, enforce Token/cost budgets via `tools/pre-execute`, and warn on context window bloat.
- **Reporters & Tools** (`src/reporters/`, `src/tools/`): Export Markdown summaries, JSON traces, and self-contained HTML timeline/flamegraph reports; expose profiler query/export commands.

## 2. Commands

*(Update as soon as `package.json` scripts are initialized.)*
```bash
npm run check     # tsc --noEmit && npm test
npm run build     # compile TypeScript to dist/ (NEVER edit dist/ manually)
npm test          # run unit & mock-Cordis integration tests
```

## 3. Architecture & Guardrails (DO / DON'T)

- **Pure Core, Thin Host Glue**: Keep pricing, loop-detection, budget evaluation, trace storage, and report generation in pure TypeScript modules with ZERO direct runtime dependency on `dsh` host globals so every module is unit-testable with a mock Cordis `Context`.
- **Reversible Effects**: Register all Cordis listeners, guards, and tools through `ctx` / `ctx.effect()` so unloading `dsh-profiler` leaves zero leaked listeners or timers.
- **Never Crash the Agent Session**: Wrap collector/reporter hooks in defensive error handling; a profiler bug must NEVER break or hang the host `dsh` conversation.
- **Security & Secret Redaction (CRITICAL)**:
  - **NEVER** hardcode or commit API keys (`DEEPSEEK_API_KEY`), tokens, or `.env` files.
  - **ALWAYS** redact sensitive keys (e.g., `apiKey`, `token`, `authorization`, `password`, `secret`) before storing or exporting tool arguments in JSON/Markdown/HTML reports!
- **Strict Typing & Testing**: NEVER use `any`, `@ts-ignore`, or `test.skip`. Every detector rule (dead-loop, budget limit, context warning) MUST have deterministic unit tests.
- **Git Discipline**: NEVER commit directly to `main` or run `git push --force`. Use `feat/<module>`, `fix/<issue>`, `docs/<topic>`.

## 4. Living Rules & AI Audit Log

- **Self-healing**: If a human catches an AI mistake caused by missing rules/context, update this `AGENTS.md` in the same PR.
- **Course AI Log**: Record human-caught AI mistakes in `doc/ai-log.md`:
  ```markdown
  ### [YYYY-MM-DD] <Short Title> (Author: <Name>)
  - **AI original proposal/code**: ...
  - **Issue caught in review**: ...
  - **Fix & verification**: ...
  ```
