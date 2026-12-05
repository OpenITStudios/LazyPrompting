# LazyPrompting — Stable Product Context

## Mission

LazyPrompting is a Windows app with **ten browser workspaces for ordinary persistent chats on the selected provider**. Its goal is to submit a prompt, interpret the completed chat reply, and submit a relevant follow-up in the same chat until the goal is reached or the operator's stop condition is met. Project context comes from the project's existing GitHub records. See the [canonical product goal](docs/architecture/extension-workflow.md).

## Selected product boundaries

- Any authenticated MCP-capable AI may request an approved, scoped goal; deterministic coordination remains native-host owned. The currently selected provider's ordinary persistent chat is the only conversational destination (no Temporary Chat or Work). The original persistent conversation is preferred after crashes; unverifiable session identity requires manual recovery, not silent replacement. consumer chat automated transport is **NOT AVAILABLE**. GitHub/source and native checkpoints, not chat history, provide engineering evidence. See [universal chat-first product contract](docs/architecture/extension-workflow.md).
- The installed four-tool MCP facade is client-neutral. Existing `goal_run.*` is a separate coding feature that runs Codex V1 tasks/worktrees using Codex App Server with provider account sign-in. Dormant `agent_run.*` V2 permits prepared scope/status with **no worker dispatch**. Proposed `chat_goal.*` is separate and NOT REGISTERED. The former standalone MCP and arithmetic probe entrypoints are retired; historical evidence remains in Git.
- Tauri/Rust hosts the Windows desktop; Svelte renders the UI. The operator has ten logical workspace slots. Official Helium is the sole target workspace browser, using its own shared browser-managed profile; WebView2 renders the Tauri application shell only. The older embedded workspace implementation is pending removal.
- The installed Windows MCP facade and desktop-owned Node gateway are distinct trust/process paths; see [MCP ownership](mcp/ARCHITECTURE.md). Lightpanda and standalone Playwright launch paths have been removed from active source; embedded WebView2 consumers remain pending migration.
- MCP/Code Mode is the primary operating interface. After authorized provisioning and goal admission, normal connection, workspace and recovery operations require no user intervention. No copy/paste pairing, manual tab attachment or repeated UI confirmation in an admitted job; Tauri provides optional manual control, monitoring, configuration and STOP through the same native core; MCP-first is not MCP-only. Missing permission or unverifiable state blocks the affected operation. Existing manual access remains optional, not unattended acceptance.
- Native host owns process identity, approvals, scope, grants, cancellation and durable recovery. Neither renderer state, model output nor MCP initialization constitutes authorization.
- Deterministic decisions come before model inference; per-goal context, concurrency, tokens, retries and STOP conditions are bounded.

## Source and evidence boundaries

Source contains legacy desktop browser controls, Rust MCP/IPC host, Node gateway, supervised Codex goal runs, preview integration and tests. The Helium-only migration is tracked in current state; legacy source is not target architecture. The former source-only handoff description is historical: selected native Windows and staged-gateway checks are recorded in the [archived checkpoint](docs/operations/history/2026-11-10-full-checkpoint.md). This statement **does not** certify the current revision or full installed ten-workspace end-to-end acceptance.

Use [current state](docs/operations/current-state.md) for the single live continuation and proof limitations. Keep stable rules here; do not append task-by-task progress. This project's active authority is user-selected `Local`; `main` is stable and `Harness` remains preserved.

## Canonical owners

- `AGENTS.md`, `GITHUB_RULES.md`: agent, branch, security and proof discipline.
- `README.md`: product-facing overview and development entry.
- `mcp/ARCHITECTURE.md`: MCP surface and source ownership.
- `docs/architecture/system-contract.md`: intended trust and transport gates.
- `docs/architecture/extension-workflow.md`: selected chat-first product and exact role/transport requirements.
- `docs/architecture/codex-chat-workspace-plan.md`: historical Codex-specific design, not the current product authority.
- `docs/operations/current-state.md`: only active status and next action.
- `docs/validation/README.md`: verification and acceptance selection.

