# LazyPrompting MCP — Entry Points

The installed Windows client MCP and the packaged Node gateway are **two different surfaces**, even though each exposes four discovery/invocation tool names. Read the [canonical MCP architecture](ARCHITECTURE.md) before changing tools or packaging.

| Use case | Entry point | Status |
| --- | --- | --- |
| Local control of installed desktop from any conforming MCP client | `lazyprompting-desktop.exe mcp` (Rust) | Native, host-mediated capabilities |
| Desktop internal supervisor transport | `npm run start:mcp:gateway` / packaged `src/gateway/mcp-gateway.mjs` | Internal Node gateway; requires trusted native channel for privileged operations |
| Old standalone Node surface | `npm run start:mcp:legacy` | Compatibility/debug only; not a production facade |
| Synthetic chat host transport experiment | `npm run start:mcp:probe` | Opt-in, arithmetic-only; never a production automation path |
| chat host goal-bound plugin contract (source-only) | `src/mcp/chat-goal/` | Not exposed as an HTTP endpoint; requires OAuth and authenticated native host adapter |

Register the installed executable as a stdio MCP in Codex as shown in [Windows setup](../apps/desktop/README.md#control-that-browser-from-codex). The desktop facade offers `workspace_browser.*` (open/observe/release plus retained unavailable legacy names), Codex v1 `goal_run.*` (start/status/report/control/turn_receipt) and v2 source-only `agent_run.*` (prepare/status/stop) via `status`, `search_capabilities`, `describe_capability`, and `invoke_capability`. Actual capability admission remains owned by the native host. MCP is the primary controller; optional UI controls use the same native core. The installed `status` reports `targetBackend: HELIUM` and `heliumLink` (native metadata-only status or UNKNOWN if unavailable), without launching the desktop. The backend and targetBackend fields now identify HELIUM; legacyDesktopWorkspaceViews is MIGRATION_PENDING. The regular workspace_browser MCP/CLI path never falls back to embedded views. `open` with workspaceId only returns the same native metadata-only binding result as helium_connection.ensure; inspect status, not merely RPC success. `release` releases the caller lease without closing the tab. Installed MCP compact `observe` returns only the existing caller-owned Helium binding revision and advisory. Delta, navigation, location, back/forward/reload and address-bearing open return HELIUM_LEGACY_BROWSER_UNAVAILABLE without legacy dispatch. The standalone browser CLI admits only address-free open and release; observe is unavailable there and separate one-shot CLI processes do not inherit leases. `workspace_chat.rollover_status` reports only the saved bookmark state, with sendBlocked true and no current browser proof. The installed native debug fixture capabilities and isolated debug-profile loader are retired; manual desktop views remain migration-pending. Offline synthetic fixtures remain test-only. Local metadata binding may be BOUND_METADATA_ONLY; execution binding (workspaceBindingAvailable) and automationEnabled remain false. No credential, URL or chat content is returned. Source integration, not runtime evidence.

For explicit desktop startup independent of browser activation, invoke `desktop.ensure` with an empty arguments object. It uses the existing detached startup and authenticated native Helium status path; discovery and `status` remain passive. `host:RESPONDED` means the native host answered, not that a window is visible or Helium is connected. It accepts no executable path, arguments, workspace or shell command. Code Mode may discover it but cannot invoke it from interpreted code. Startup/IPC failure is not proof the process never started; inspect `status` before deciding whether another request is needed. Native tests remain NOT_EXECUTED.

```json
{"name":"invoke_capability","arguments":{"name":"desktop.ensure","arguments":{}}}
```

**Shortest workspace path after authorized one-time setup:** invoke `workspace_browser.open` with only `workspaceId`. The same native request starts LazyPrompting if necessary, performs recovery checks and requests provisioned Helium metadata binding. Do not precede this with a separate `desktop.ensure` or link-only `helium_connection.ensure` call: a link still pairing can return `HELIUM_LINK_BUSY`. Inspect passive `status` and reconcile before retrying. The open schema no longer advertises unsupported address input. Existing legacy address-bearing requests remain denied.

```json
{"name":"invoke_capability","arguments":{"name":"workspace_browser.open","arguments":{"workspaceId":"workspace-01"}}}
```

For link-only activation without selecting a workspace, direct MCP can request a local metadata link:

~~~json
{"name":"invoke_capability","arguments":{"name":"helium_connection.ensure","arguments":{}}}
~~~

The existing host may start on demand. No credential is accepted or returned. Result is PAIRED_METADATA_ONLY, PAIRING_OR_CLOSING, BROWSER_ACTIVATION_REQUESTED, WAITING_FOR_BROWSER_EVENT or BLOCKED with a bounded reason. The listener is bounded to 120 seconds; an eligible Helium document event can authenticate using saved trust without another code. This does not auto-attach the event's tab, and a paired link with no routes expires after 120 seconds. When explicitly configured at setup, the host requests the fixed Companion wake page in the chosen existing Helium profile. See [Helium setup](../apps/desktop/browser-extension/helium/README.md). Spawn is not authentication. The connection-only invocation never chooses a workspace. To request automatic attachment of one saved workspace's unique existing Helium tab, use the optional argument:

```json
{"name":"invoke_capability","arguments":{"name":"helium_connection.ensure","arguments":{"workspaceId":"workspace-01"}}}
```

The host uses the existing native workspace lease and canonical bookmark, reads the existing pending draft/outbox and workspace-goal state before activation (up to 30 seconds), requests the configured wake page once, and awaits a signed attachment result for up to 30 seconds. It does not create or navigate a chat host tab. Missing bookmark/configuration, no matching tab, duplicate tabs, timeout or lost link return BLOCKED. BOUND_METADATA_ONLY confirms a local metadata binding and includes localBindingRevision. Pending drafts, unresolved effects/tasks, reconciliation-required or STOPPED goals, unavailable recovery state and timeout block the operation. The recovery snapshot is not atomic and no outbox/checkpoint state is changed. workspaceBindingAvailable and automationEnabled are still false: execution admission and STOP remain separate. Optional Tauri Connect calls the same native core. Code Mode cannot invoke the connection effect from interpreted code. For one explicitly scoped native preflight and read-only composition, first hold the workspace lease through the existing native MCP path, then call `code_mode.execute` with `heliumWorkspaceId` and `code` (optional same `goalWorkspaceId`). For example:

```json
{"name":"invoke_capability","arguments":{"name":"code_mode.execute","arguments":{"heliumWorkspaceId":"workspace-01","code":"return await tools.helium.binding();"}}}
```

The binding runs before the program, not as an interpreter callback. The receipt is a snapshot, not current readiness. Other browser, agent and handoff scopes are denied in this mode. Explicit binding can complete even if the program later fails; do not blindly retry. Registration, provisioning and runtime tests remain NOT_EXECUTED.

## Code Mode–first capability (source only)

Use `search_capabilities` with `"code_mode"`, then
`describe_capability` for `code_mode.catalog` and `code_mode.execute`.
Call the latter through the existing `invoke_capability` tool:

~~~json
{"name":"invoke_capability","arguments":{"name":"code_mode.execute","arguments":{"code":"const s = await tools.supervisor.status(); return {gateway:s.gateway};"}}}
~~~

The bounded JavaScript subset supports composition and projection of **only**
the pure/read supervisor operations listed in `code_mode.catalog`.
Code Mode also supports `tools.capabilities.search({query,limit})`
and `tools.capabilities.describe({name})` to inspect the *existing* MCP
catalog inside one program. These are metadata-only functions: they do not
grant permission to execute the discovered capability.

**Owner-bound goal status:** The installed Windows Rust MCP facade accepts an
optional `runId` alongside `code` on `code_mode.execute`, but only if the
same authenticated MCP client already owns the corresponding approved Codex V1
goal lease. The program can then call `tools.goal.status()` without arguments.
The returned status is sanitized native data, not a new dispatch, QA or chat host
transport capability. Node's standalone public Code Mode never accepts this
`runId` field. No lease is created by Code Mode. See
[Code Mode runtime](../docs/architecture/code-mode-runtime.md).

**Retired supporting-tab origin:** The installed `code_mode.execute.workspaceId` scope now returns HELIUM_LEGACY_BROWSER_UNAVAILABLE. Use the existing `heliumWorkspaceId` preflight and `tools.helium.binding()` for a local metadata snapshot. The old `tools.workspace.location()` builtin and its supporting-tab snapshot validator have been removed from the interpreter and private RPC, including offline compatibility fixtures.

**Additional read-only composition (source):** `tools.goal.report()`
returns the existing sanitized V1 task/check status, not raw worker text.
To bind one exact correlation through native `goal_run.turn_receipt`, include
`runId` and `receipt:{"taskId":"task-1","turnId":"..."}` in the outer
`code_mode.execute` arguments. Only then may the generated program call
`tools.goal.receipt()`, with no arguments. It excludes native thread/prompt
IDs and never upgrades `recordedCompleted` into independent QA.

The optional native `agentRunId` refers to a **separately owner-leased**
Agent V2 scope. `tools.agent.status()` returns approved-source, STOP or
reconciliation indicators but always `executionReady:false`,
`qa:"NOT_EXECUTED"`, `nextPromptAllowed:false`. V1 and V2 leases are
distinct. `tools.checkpoint.summary()` derives only state/version/pending
presence from the existing configured CheckpointStore, never the raw
checkpoint; unconfigured storage is unavailable. Neither feature
starts/resumes workers, writes files or sends a chat host message.

**Unified native discovery and deterministic CLI read (source-only):**
`tools.capabilities.native({query,limit})` searches the actual installed
Rust MCP facade's existing capability catalog from inside one confined
program. Every entry includes its effect category, native permission owner,
optional Code Mode read alias, and `invocableFromCode:false`.
Discovery is metadata, never authorization to invoke by name.

`tools.repo.status()` requires `agentRunId` plus
`repositoryStatus:true` on the outer native `code_mode.execute`.
Only an existing client-owned Agent V2 scope whose exact repository,
executable identity, branch and SHA still match approved source may use
the host's existing Git CLI helper. Returned data is count/equality
metadata only. No paths, filenames, command arguments, arbitrary shell,
Git output or executable access are passed to JavaScript.
Legacy Codex V1 markers intentionally do **not** authorize this CLI read,
because they lack V2's complete immutable approval digest.

**Agent V2 native effect preflight (source-only):** Add
`effectPolicy:true` alongside the existing `agentRunId` in the
outer native `code_mode.execute`. Generated code can then call
`tools.agent.effect_policy()` (zero arguments). The original Rust
`agent_goal_authority.rs` evaluates start, observe, cancel and
reconcileReserved against the exact persisted V2 scope/STOP.
Results are sanitized and always `admitted:false`,
`reservation:"NOT_CREATED"`, `executionReady:false`,
`qa:"NOT_EXECUTED"`, `nextPromptAllowed:false`.
There is no grant, persisted reservation, worker dispatch, or
automatic retry. Native rechecks policy and lease before return.
A source-approved worker is not executable without sandbox,
per-action admission and canonical outbox/replay receipts.

**Native manual draft effect (source only):** On the installed Rust facade,
`code_mode.execute` is classified `READ_OR_HOST_MANUAL_DRAFT`;
the standalone Node capability remains read-only. The native facade
optionally accepts `handoffWorkspaceId` that its
verified caller **already owns**. A confined program may end with exactly
one `return await tools.handoff.prepare({goal,acceptance,...})`. Rust checks
the original caller/lease, validates the bounded request, and stages the
draft through the existing native pending inbox. Code Mode returns only
a fingerprint and `sent:false`; the operator still reviews/copies the draft.
No chat host send/response access, arbitrary shell, worker dispatch or
browser navigation is granted. Uncertain outcomes require inbox
reconciliation, never automatic replay.

**Read-only contextual review (source only):** The same native-lease
bound Code Mode now exposes `tools.handoff.review({previousFingerprint,
context,assessment})`. Codex, acting as the already connected MCP
client, can interpret an **operator-pasted, unverified** chat host response
and supply a typed assessment of its relevance to the original goal.
This builtin checks the actual native pending draft fingerprint,
workspace, scoped conversation/turn metadata and proposal consistency;
it does not itself run Codex, retrieve chat host text, or approve work.

Valid input returns `REVIEW_CANDIDATE` with an operator-reviewable
`nextStep` of at most 800 UTF-8 bytes. A hold, stale draft, foreign
workspace, optional native goal STOP or oversized proposed next step
returns an error/review hold with **no native effect**. Within the same
Code Mode run, `handoff.continue` may stage only the exact reviewed
`nextStep` as a terminal manual-draft effect. A different post-review
instruction is rejected before native IPC; the operator's original
review, STOP and outbox remain authoritative. The builtin is not a
fifth public MCP tool or automatic consumer chat integration.
See [contextual Code Mode review](../docs/architecture/code-mode-runtime.md#contextual-reply-review--existing-leased-code-mode-only-source-only).

**Decision quality and identity (source only):** A reviewed Codex
assessment must include per-acceptance ADDRESSED/MISSING/UNKNOWN
coverage and typed CRITICAL/MAJOR/MINOR findings. These are model
judgments, not proof of acceptance. CRITICAL issues hold, minor-only
revisions are denied, and proposed design fit is not implementation
approval. If compact native goal status is supplied, its goal ID,
revision, workspace and admitted phase must match the review input;
the status projection does not verify actual goal text or chat host output.
Code Mode matches **both** the original pasted reply and reviewed
nextStep before calling the existing terminal native manual-draft
effect. An explicit context truncation flag holds review; a
same-program review cannot be diverted to a fresh `handoff.prepare`. Pasted reply over 3000 UTF-8 bytes or suggestion over 800
bytes is held for manual review. No additional model process or
automatic chat host delivery is started.

**Reconcile manual draft:** Using the same already-owned
`handoffWorkspaceId`, call
`tools.handoff.reconcile()` (zero arguments) inside `code_mode.execute`.
It reads the **original** `PendingManualHandoffs` status, returning only
`PENDING_REVIEW` with the fingerprint or `EMPTY_UNVERIFIED`, plus
`durability:"SESSION_MEMORY"`. It never returns the draft body, sends a
message or authorizes a new attempt. Rust compares the snapshot before
and after Code Mode; an acknowledged draft must match the live inbox
fingerprint. Empty/unavailable status after restart or operator dismissal
does not establish that a lost operation was never applied. A durable
reservation ledger for other native effects remains **not implemented**.
Unknown tools, OS globals, imports, browser/worker/file effects and recursive
Code Mode calls are denied. The single native manual-draft effect is explicitly
scoped; it never sends content to chat host. The Node gateway's private Code Mode RPC is
native-host-only, not a fifth public MCP tool or permission grant.
This is **SOURCE_COMMITTED / NOT_EXECUTED** on the current branch,
not current Windows installed acceptance. See the
[Code Mode architecture](../docs/architecture/code-mode-runtime.md).

## Use the desktop MCP from any MCP client

The installed facade speaks the standard MCP stdio transport, so it is not Codex-only. Conforming clients are intended to use this interface, including Claude Desktop, Claude Code, OpenCode, Cursor, VS Code, Windsurf, Zed and MCP Inspector. Current installed client acceptance is not established for every client. Register the **installed** executable and keep the same four public tool names.

```json
{
  "mcpServers": {
    "lazyprompting": {
      "command": "C:\\Users\\Administrator\\AppData\\Local\\LazyPrompting\\lazyprompting-desktop.exe",
      "args": ["mcp"]
    }
  }
}
```

| Client | Where to register |
| --- | --- |
| OpenCode | `~/.config/opencode/opencode.jsonc` → `{"mcp":{"servers":{"lazyprompting":{"type":"local","command":["C:\\Users\\Administrator\\AppData\\Local\\LazyPrompting\\lazyprompting-desktop.exe","mcp"]}}}}`, or `opencode mcp add lazyprompting --global -- "<installed exe>" mcp` |
| Claude Desktop | `%APPDATA%\Claude\claude_desktop_config.json` (the `mcpServers` shape above) |
| Claude Code | `claude mcp add lazyprompting -- "C:\Users\Administrator\AppData\Local\LazyPrompting\lazyprompting-desktop.exe" mcp`, or the same JSON in `.mcp.json` |
| Cursor | `~/.cursor/mcp.json` (the `mcpServers` shape above) |
| VS Code | `.vscode/mcp.json`: `{"servers":{"lazyprompting":{"command":"C:\\Users\\Administrator\\AppData\\Local\\LazyPrompting\\lazyprompting-desktop.exe","args":["mcp"]}}}` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` (the `mcpServers` shape above) |
| Zed | `settings.json`: `{"context_servers":{"lazyprompting":{"command":{"path":"C:\\Users\\Administrator\\AppData\\Local\\LazyPrompting\\lazyprompting-desktop.exe","args":["mcp"]}}}}` |
| MCP Inspector | `npx @modelcontextprotocol/inspector --cli "C:\Users\Administrator\AppData\Local\LazyPrompting\lazyprompting-desktop.exe" mcp --method tools/list` |

`npm run register:mcp` prints the exact snippet and file path for every
supported client, and `--apply` runs a client CLI that owns its own
configuration file. The script refuses anything except the installed
executable, because the native host verifies the pipe client path.

OpenCode V2 keeps servers under `mcp.servers`. Its default Code Mode groups
the four tools; set `"codemode": false` on the server to expose them directly
on the model's native tool list.

Two operational rules:

- Register the **installed executable** directly. The native host verifies the pipe client's executable path, so a wrapper script or a copied binary is refused with `BROWSER_MCP_CLIENT_NOT_TRUSTED`.
- The MCP facade answers the protocol handshake and read-only `status` without starting the GUI. The first privileged browser or goal call starts the desktop host when needed. A cross-process startup mutex prevents duplicate launches. Starting the host grants no permission: the operator still approves material mutations.
- A native lease binds each browser workspace and goal to its verified stdio client process identity (Windows PID plus creation time). A second live client receives `WORKSPACE_OWNED_BY_OTHER_CLIENT`; `workspace_browser.release` frees only that workspace without closing the tab. When the owner process exits, another client may reclaim it. Goal leases are reclaimed after owner exit.
- **Isolation limit:** Legacy WebView2 workspace tabs still share one profile/cookies; Helium owns its separately selected regular profile. These leases separate *control*, not web credentials or accounts. Do not expose signed-in tabs to untrusted clients.

The facade answers `initialize`, `ping`, `tools/list`, `tools/call`, and reports empty `resources/list` and `prompts/list` so clients that probe those methods do not see protocol errors. A nested capability `arguments` value may be sent as a JSON object or as a JSON string; both are parsed and validated identically.

**Native pipe deadlines (source contract):** Request-framing, response-write and
post-response acknowledgement I/O are individually bounded to five seconds.
The native host no longer cancels a running privileged handler merely because
an I/O timer elapsed. Known read-only requests, including exact compact Helium observe, have a five-second client
response wait; requests that may cause an effect have a bounded 120-second
response wait. A lost response after an effectful request was attempted returns
`BROWSER_MCP_EFFECT_RECONCILE_REQUIRED`: this means the outcome is unknown,
**not** that the action failed or was cancelled. Do not automatically resend.
The underlying owner-specific STOP, lease and durable reconciliation gates
still decide whether a new action is permitted. This is source behavior,
not proof that installed MCP-client timeouts permit the full wait.

## One-command setup for every client

`npm run setup:local` targets eight known MCP clients. It uses a client CLI when available and can also merge configuration files for clients not installed. The independent verifier executes the **installed LazyPrompting MCP server**, not each client's agent session; the setup exits nonzero if registration or protocol verification fails.

```powershell
npm run setup:local              # dry run: shows what would change
npm run setup:local -- --apply   # writes the registrations and verifies them
npm run setup:local -- --apply --client opencode
```

- A client that owns its own configuration file is changed through its own CLI (`codex mcp add`, `opencode mcp add`, `claude mcp add`).
- Other clients get their configuration merged in place, with a timestamped backup of the previous file. Existing servers and unrelated settings are preserved, and the merge is idempotent.
- A configuration file that is not plain JSON is never rewritten; the script reports it and prints the snippet to paste.
- The script refuses to register anything except the installed executable.

Legacy embedded workspace tabs share the first workspace WebView2 profile. The Lightpanda gateway and native preview path are retired; Helium is the sole target workspace browser (integration pending). OpenCode Browse is a *third*, separately installed and permissioned Chrome-extension MCP, not an embedded WebView2 backend; do not install or pair it without the operator's explicit choice. The internal Node gateway's supervisor capability names are separate from the desktop catalog.

The internal goal gateway now admits at most two concurrent goals with distinct durable paths. Two read-only goals may inspect one checkout; a writer is exclusive to its repository. **Goal execution still uses Codex**, regardless of whether the controlling MCP client is OpenCode, Cursor, etc. See [multi-client implementation evidence](../docs/validation/universal-mcp-multi-agent-2026-11-12.md).

## Agent v2 native scope preparation — SOURCE ONLY

Four additional **capabilities** are available through the **same four top-level MCP tools** on the installed Windows desktop facade: `agent_run.prepare`, `agent_run.status`, `agent_run.review_execution` and `agent_run.stop`. These operations are not available on the standalone internal Node gateway.

- `agent_run.prepare`: operator reviews one read-only goal (one acceptance criterion), the selected `codex-local` or `opencode-local` worker profile, workspace, clean local Git checkout and immutable binary digest. The host creates a `<requestId>.v2.json` source record and requests a native approval dialog. **It does not run the worker.**
- `agent_run.status`: reads that exact prepared run by `runId`, including `AWAITING_OPERATOR`, `DECLINED`, `APPROVED_SOURCE_ONLY`, `RECONCILE_REQUIRED` or `STOPPED`. Approved scope and Git baseline are rechecked; `executionReady=false` always.
- `agent_run.review_execution`: separate native operator dialog records source-bound **future execution intent**. This never launches a worker or mints a runtime permission grant. The same run cannot auto-repeat a pending review after a crash.
- `agent_run.stop`: persists an immutable STOP marker; it cannot be used to authorize, resume or dispatch a worker.

Existing Codex `goal_run.*` v1 files and approvals remain unchanged. v2 request IDs may not alias v1 IDs. A client cannot prepare a goal on a browser workspace owned by a different live installed MCP client. WebView2 tabs still share a profile; neither the lease nor a source digest is an OS permission boundary. The next source milestone is authenticated native-host v2 attestation, isolated worker execution and independent QA; until those are implemented the private `lazyprompting/agent` router stays **unbound**.

See [Native v2 approval source contract](../docs/architecture/agent-v2-native-authority.md).

## Codex / OpenCode → ordinary chat host manual handoff

The installed **same four MCP tools** now advertise `workspace_chat.prepare_handoff`, a safe read-only capability for **both Codex and OpenCode** as MCP clients. Discover with `search_capabilities` (query `chat handoff`), inspect `describe_capability`, then invoke it with `workspaceId`, `goal`, `acceptance` and optional client-supplied `repository` (owner/repo), `branch`, `baseSha`, `nextStep`.

The native host validates the entire request first, then checks the stdio client's executable identity and holds the existing **workspace client lease** before returning a bounded draft; a second live MCP client cannot seize that workspace. The receipt is **`DRAFT_ONLY`**, with `delivery=MANUAL_COPY_PASTE`, `sent=false`, `sessionVerified=false`, `resultVerified=false`, `qa=NOT_EXECUTED`. The operator reviews the prompt in the existing desktop inbox or the Helium Companion popup, then manually pastes, edits and sends it into the desired **ordinary chat host Chat**. After staging a draft, use link-only `helium_connection.ensure` (empty arguments) if the Companion link is needed; do not call workspace binding preflight with a pending draft. The popup operator selects the workspace and loads the draft; no new MCP tool or automatic transfer to the chat host composer. The draft remains in the same native inbox until explicit desktop dismissal/review. This capability neither creates a chat nor contacts chat host, reads replies, records a worker receipt, alters a Git repository, or constitutes scope approval. A client-supplied base SHA is explicitly *unverified*.

The current `workspace_browser.open` requests binding of one saved existing Helium tab (metadata only); it cannot prove provider/account access or navigate a chat. The chat host consumer auto-send/result transport remains disabled; Codex V1 `goal_run.*` continues to run only its separately approved coding worktrees; the OpenCode execution-worker V2 remains source-only. Native Rust tests and latest Windows installed acceptance must be executed on the new SHA.

The desktop UI also supplies **Save chat link / Reopen saved / Forget link** controls. These operate on a validated URL of an ordinary chat host conversation **only after a user click**. They are not MCP operations, do not capture account sessions or replies, and never send prompts. [Desktop recovery guide](../apps/desktop/README.md#remember-or-reopen-an-existing-chat-conversation).

## Host probe

Run `npm ci` at the repo root, then `node src/mcp/host-probe.mjs`. The probe prints a loopback MCP URL and five one-time binding codes. Use a private Secure MCP Tunnel if available. For disposable arithmetic only, a temporary HTTPS development tunnel can forward to `127.0.0.1:38764`. Keep the randomly generated MCP path when replacing the URL origin with the tunnel origin.

In the selected chat host, add the endpoint as a custom MCP plugin. Start a fresh Work conversation in Browser 01, select the probe plugin using `@`, and ask it to call `bind_probe` with Browser 01's code. The widget requests the first message, then requests the second after the model reports the correct first answer through MCP. Verify both turns in that conversation and compare with the numeric results written to server stderr. Repeat with the other codes after the first chat works. Classic Chat did not consistently retain the reporting tool on widget-originated turns.

This experimental server accepts synthetic arithmetic only. It keeps probe state in memory for 30 minutes. After a claimed send, it waits for that turn's receipt and does not replay the message. Restart invalidates all codes and normally rotates the URL. For repeat tests with the same plugin registration, `LAZY_CHAT_PROBE_ENDPOINT_KEY` can reuse the private 48-character endpoint path segment. Stop the probe and its tunnel after testing.

Run `node --test tests/host-probe.test.mjs` for the local MCP protocol check. Live chat host widget delivery and background tab behavior require a separate browser check.

For a single Browser 01 test, set `LAZY_CHAT_PROBE_ADAPTIVE=1` before launching the probe. The host's first tool callback reports its choice of `2` or `3`. The server uses that choice to send a different second prompt via the widget and stops after the result. Live acceptance requires both callbacks in the same ordinary chat host chat after a single bind. The probe uses synthetic numbers only.

For a Chat-mode retest, follow the same setup in a fresh Chat conversation and select the plugin only for the initial binding. A successful run records two `answer` events for the same workspace. The `claimed` and `host_send_response` events distinguish widget reservation from the host's response to the send request. An accepted send request alone is not evidence of an answer. If an answer is missing, keep the conversation as evidence instead of resending the probe prompt.

## chat host goal plugin — current source-only contract

**Status:** Not deployed. No production OAuth endpoint, authenticated
native `authorize/invoke`, supported consumer chat final-turn
receipt or autonomous Codex handoff exists. The synthetic arithmetic
probe above is separate. The installed desktop still uses its
unchanged four-tool MCP facade.

| Owner | Purpose | Does not establish |
| --- | --- | --- |
| `src/mcp/chat-goal/tools.mjs` | Data-only `goal.status`, hosted `goal.bind`/`goal.report`, app-only `turn.claim`/`turn.delivery` | A running external MCP server |
| `contract.mjs`, `oauth-authenticator.mjs`, `host-admission.mjs` | Strict types, separately verified OAuth principal and native approval projection | Signed-in WebView account, real host permission, QA |
| `bridge.mjs` | One auth → native admission → one host invocation | A Codex dispatch or verified chat host reply |
| `codex-review-brief.mjs` | Bounded untrusted progress proposal | A worker command or authoritative receipt |
| `widget.mjs` | One host-claimed follow-up request and delivery diagnostic | Cross-chat access or verified delivery |
| Canonical `PromptOutbox` | One-use 10-minute bind, digest-only codes, durable holds | Automatic release or a replay grant |
| Tauri native preflight/status | Read-only source/bookmark check and hold diagnosis | OAuth/chat identity or execution approval |

### On-demand `goal.status` — source-only

A **fifth hosted-plugin tool**, `goal.status`, takes no model-controlled
arguments and returns a bounded `structuredContent` snapshot only.
The selected goal/workspace/conversation/epoch come from independently
authenticated OAuth + native authorization, never from tool input.
A trusted native `invoke` implementation must read the canonical Codex
V1 status and return the exact schema; the plugin bridge rejects
wrong-source, stale/foreign-scope, extra-field, fake DONE/QA, and
replay-authorizing results. Only the source state, blocker, and
explicit non-authorization fields reach the model. It does **not**
return the OAuth account, goal/chat hashes, receipts, raw logs or transcript.

Unlike `goal.bind` and `goal.report`, `goal.status` has no widget
template. Its MCP annotations identify it as **read-only**; it never
reserves outbox work or starts Codex. No connected native status
callback exists yet: without proven OAuth, operator scope, and
hosting-chat binding, the bridge fails closed rather than guessing.
The installed Rust and internal Node MCP facades still have their
existing **four** public tools. When native STOP is active, the
same authenticated, bound, still-approved operator may inspect
`STOPPED` through this read-only tool; every mutating plugin tool
remains denied. Native STOP wins over stale Codex RUNNING state.
Only successful status outputs follow the declared `outputSchema`;
failures are text-only MCP `isError:true` results.

### Compact communication

`goal.report` accepts a one-use `receipt`, `outcome`,
a summary of at most 600 characters, up to eight evidence
references of at most 200 characters each, and optional
single-line `nextAction` (at most 200 characters) **only**
for `CONTINUE`. Legacy reports work unchanged. After
independently verified OAuth and native admission, the bridge
builds `CHATGPT_CODEX_REVIEW_PROPOSAL` from the model report
and **host-selected** workspace/goal/conversation/epoch.
The packet never contains raw receipt, login token,
principal tag, account ID or full transcript.

Most reports are small. The 16 KiB **worst-case safety limit**
permits all bounded Unicode and JSON-escaped inputs, without
increasing typical message size. The content fingerprint is
a correlation hint only: it is **not a receipt, deduplication
permission, idempotency key or reason to skip a native STOP
check**. The brief explicitly denies Codex dispatch,
verified QA and next-prompt permission. The existing
host-injected `invoke` callback receives the original
private receipt separately and has **no production Codex
receiver yet**.

### Safety and recovery

Real authorization still requires an independently trusted
OAuth resource server, native goal/STOP and operator consent,
exact chat host hosting-chat correlation, verified one-use
receipt and approved Codex run/lease. The private gateway
`lazyprompting/chatPluginIntent` exposes only native
`reserve`, `bind`, `hold` and read-only `pending`.
An expired, legacy, clock-uncertain or interrupted reservation
remains held. No replay or auto-release is permitted.

The desktop's `Check chat host plugin scope` and
`Check plugin hold` are read-only; the latter is available
with WebView closed. Neither sends messages or enables Codex.

Existing source tests (authored, **NOT_EXECUTED**):
`npm run test:chat-goal-bridge`,
`npm run test:chat-goal-oauth`,
`npm run test:chat-goal-host-intent`, and
`npm run test:chat-plugin-native-preflight-source`.
Windows, OAuth/live chat host, native Codex integration
and ten-workspace acceptance remain `NOT_EXECUTED`.

See [the trust-layer map](ARCHITECTURE.md) and
[canonical chronological state](../docs/operations/current-state.md).

 
### Native read-only receiver — source only

`chat_plugin_codex_review.rs` now supplies a **Rust-private**
`inspect_chat_plugin_codex_review` function for a future authenticated
host callback. It cross-checks the bounded proposal's exact shape,
native Codex V1 read-only `REVIEW_COMPLETE` source and current clean
repo SHA, saved/live chat host URL digest, trusted host epoch, and
cross-language canonical content fingerprint. It projects only
`REVIEW_REQUIRED` plus the explicitly **untrusted** report; every
dispatch, final-turn, receipt, QA and next-prompt permission stays
false. Report receipt verification remains separate and mandatory.

This method is intentionally **not** registered as a Tauri command
or public MCP capability. A renderer-provided brief or browser URL
could not authorize it. No real hosted plugin has called this receiver:
a native OAuth-principal-to-chat binding and operator approval still
need independent proof. Rust unit and the existing source-wiring
fixtures are authored, not executed. This is not a live Codex
worker or a second outbox.
