# LazyPrompting Desktop

**Active migration (3 December 2026):** Tauri/Rust + Svelte remains the application shell; official Helium is the sole target workspace browser. The Lightpanda backend, native preview UI, Codex preview tools and optional Playwright browser launch paths have been removed from active source; references below describe historical work. Embedded WebView2 workspaces remain legacy source pending removal, not the target design or a verified Helium workflow. WebView2 remains required for the Windows Tauri shell. See the [current state](../../docs/operations/current-state.md) for migration progress and proof limits.

LazyPrompting hosts visible workspace browsers. Codex connects through MCP.

## Codex-first operator interface — 20 November 2026

The ordinary desktop view now prioritizes the selected browser workspace, native
host connection and a compact workspace list. The manual tab strip, address
navigation, history/bookmarks, downloads, permissions and supporting-tab tools
are **not mounted by default**; a single `Browser controls` toggle exposes
the existing controls when a human needs them. `Work` opens the existing
manual review/recovery panel without requiring the browser controls; an
incoming native draft for the selected mounted workspace opens that existing
review surface. `Ctrl+L` reveals the address bar before focusing it.
Diagnostics remain opt-in under Work; no new dashboard, timer, background
browser, model execution or permission path was introduced.

Codex remains the intended operator through the installed four-tool MCP
facade, but the available source does **not** grant Codex unattended consumer
chat send/readback or effectful Code Mode browser access. The native
login, operator confirmation, permission, STOP and outbox gates remain in
force. Existing manual fallback and tools are retained for current supported
host capabilities. UI simplification does not prove native/runtime performance
improvements; source regressions are authored and exact-HEAD Windows/Svelte
acceptance is `NOT_EXECUTED`.


## Bundled Extension (Windows)

The NSIS configuration includes one byte-verified Manifest V3 Extension.
To enable it for an installed Windows session, set
`$env:LAZY_OPERATOR_COMPOSER_ENABLE="1"` in PowerShell **and start
the installed executable from that same PowerShell session**.
A Start-menu launch does not inherit a temporary shell variable.
The native loader resolves its bundled `companion/` resource automatically.
In source/development mode you may instead set
`LAZY_OPERATOR_COMPOSER_DIR` to the absolute unpacked
`apps/desktop/browser-extension/extension` folder.
Enabling it never sends prompts or verifies chat login.

The Extension displays possible chat-length or model usage-cap notices
only from visible non-message UI alerts. Check any such warning in the chat host.
For a real conversation-length failure, choose `Work > Mark chat full`;
native sending remains controlled by the existing bookmark/outbox guard.
No automatic per-chat token counter or confirmed reset time is claimed.
The actual installed Windows runtime must be checked on the matching build.

## Build the Windows installer

Install Rust with the MSVC toolchain, Node.js, Visual Studio C++ Build Tools, the Windows SDK and WebView2 Runtime. Use the official Windows x64 Node 24.14.1 executable as the staging input.

From the repository root, run:

```powershell
npm ci --prefix apps/desktop
$nodeLicense = Join-Path $env:TEMP "node-v24.14.1-LICENSE"
Invoke-WebRequest https://raw.githubusercontent.com/nodejs/node/v24.14.1/LICENSE -OutFile $nodeLicense
# Point to the verified official Windows x64 Node 24.14.1 binary (not the .node-version development Node 22):
$node24 = "C:\\absolute\\path\\to\\node-v24.14.1-win-x64\\node.exe"
node scripts/stage-gateway-resources.mjs $node24 $nodeLicense
Set-Location apps/desktop
npm run build:installer
```

The installer is under `apps/desktop/src-tauri/target/release/bundle/nsis/`. This command checks staged files against the source and includes the gateway used by workspace binding and recovery. Staging refuses to overwrite an existing gateway directory. Move the old generated staging directory aside before staging a new source revision.

The installed Rust MCP now accepts an optional `runId` for
`code_mode.execute`. The original MCP client must already hold that approved
Codex V1 goal lease; Code Mode never creates a lease, changes worker state,
or exposes raw agent transcripts/worktree paths. The code can then call
`tools.goal.status()` without arguments and receive an approved, bounded
native status projection with `qa:NOT_VERIFIED`. Standalone Node MCP cannot supply this native binding.

A matching existing workspace lease also allows optional `workspaceId`
on `code_mode.execute` so the confined program may read
`tools.workspace.location()`. This projects the active HTTPS supporting
tab's origin and tab label only; protected chat main, URL paths, query
tokens, fragments, cookies and page content are excluded. Host ownership and
the selected tab origin are rechecked before returning the result. It does
not grant navigation or other browser controls.

Additional Code Mode reads are source-only: `tools.goal.report()`
derives bounded V1 task/check state; `tools.goal.receipt()` requires
`runId` and a host-selected `receipt:{taskId,turnId}` that passed native
correlation and approval; `tools.agent.status()` requires a separately
owner-leased `agentRunId` and cannot enable V2 dispatch. Optional
`tools.checkpoint.summary()` reads only the configured Node recovery
state, not the raw checkpoint. Source test cases cover withheld QA claims,
unknown native leases and unsafe selector shapes.

Native Code Mode now includes `tools.capabilities.native({query,limit})`
for owner-sourced MCP discovery; metadata does not grant execution.
For a separately owner-leased, approved Agent V2 scope, include
`agentRunId` and `repositoryStatus:true` on
`code_mode.execute` to permit `tools.repo.status()`.
This reads Git counts via the native existing helper; no model-generated
argv, filenames, repository paths, writes or test commands enter the
interpreter. V1 scope approval is deliberately insufficient.
Current Git helper binary identity and Windows behavior still require
the separately authorized native verification phase.

**Code Mode V2 effect preflight:** With an already owned
`agentRunId`, optional `effectPolicy:true` allows
`tools.agent.effect_policy()` to read native start/observe/cancel/
reconcileReserved denial reasons in one result. Rust is the sole
policy owner; all actions remain `admitted:false` and
`reservation:"NOT_CREATED"`. Neither prior source approval nor
the operator's future execution review becomes a worker grant.
The gateway never reads V2 worker paths or supplies shell arguments.
Actual native/installed validation remains `NOT_EXECUTED`.

**Native Effect Broker (manual handoff):** The installed MCP now accepts
optional `handoffWorkspaceId` on `code_mode.execute`, requiring an
existing owner lease. An eligible program may finish with exactly one
`return await tools.handoff.prepare({goal,acceptance,...})`.
Rust uses the authenticated named-pipe callback to call the existing
`chat_manual_handoff` formatter and `PendingManualHandoffs` inbox.
The operator sees the normal manual-copy review; no prompt is sent
to the chat host. Code Mode receives only a draft fingerprint and safety
flags, not the original draft. Uncertain effects require inbox
reconciliation. `tools.handoff.reconcile()` reuses the same native
pending inbox under the existing owner lease, with a fingerprint-only
`PENDING_REVIEW` or `EMPTY_UNVERIFIED` status. It does not disclose
draft content and **does not prove durability across a desktop restart**.
The native host rechecks the inbox before returning a Code Mode result.
This is source-authored, not Windows tested.

For later measurement, `npm run test:code-mode-usage` is a deterministic
**fixture-only** JSON-byte/round-trip comparison, not a model-token,
Windows-performance or production cost benchmark. No tests are run as
part of the GitHub-only source phase.

Current installed Windows behavior is **NOT_EXECUTED** for this revision.

Code Mode now imports pinned Acorn 8.15.0. Install the root dependency closure with `npm ci` before staging; the source staging script includes the parser, metadata and MIT license and rejects other bare imports. The four MCP public tools remain unchanged. Code Mode remains confined and read/pure except for the new native-owned
manual-draft staging path. It is not an approved browser or agent
execution path.

The staged closure must match the current source. Compare the staged `manifest.json` digests with the repository files after every source change; a stale closure installs a gateway that does not match the reviewed code.

## Verify the installed application

Install the bundle, start `LazyPrompting` and confirm that the local MCP answers from the installed executable.

```powershell
$app = Join-Path $env:LOCALAPPDATA 'LazyPrompting\lazyprompting-desktop.exe'
$probe = @(
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"probe","version":"1"}}}'
  '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
  '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"invoke_capability","arguments":{"name":"workspace_browser.open","arguments":{"workspaceId":"workspace-01","address":"https://example.com"}}}}'
)
$probe | & $app mcp
```

Every browser request must be answered by the running application. `LAZYPROMPTING_APP_NOT_OPEN` means the desktop process is not running; `BROWSER_MCP_CLIENT_NOT_TRUSTED` means the request did not come from the installed executable.

## Open a workspace browser

Choose **Browser 01–10** and click **Open Chat**. A newly created normal workspace opens `https://chatgpt.com/` in **ordinary Chat (non-temporary)**, not `about:blank` or a Temporary Chat link. The native WebView2 navigation boundary and the UI address parser refuse known provider-specific `temporary-chat` query parameters (including case/encoding variants), whether navigation originates from UI, MCP or a popup. This is a URL-level restriction, not proof of the active account-side chat mode. You can still type other site addresses or search terms; searches go to Bing, and Back/Forward/Reload work normally.

All 10 tabs share Browser 01's WebView2 profile and keep separate pages and navigation histories. A successful site login can be reused by the other tabs, and signing out affects all tabs. Existing data in Browser 02–10's former profiles is left on disk. The application shell uses a separate profile.

Switching workspace tabs retains each live WebView's current conversation. After an app crash/restart, a newly opened workspace navigates to the ordinary chat home page; the user can recover their saved conversation from chat history if account settings support it. **Automatic reattachment of the exact old conversation after a process restart is not implemented or verified**; no new Temporary Chat is created. The native host does not read chat transcripts or send unattended prompts.

LazyPrompting asks WebView2 to lower memory usage for open workspaces in the background. Background pages can keep their scripts and connections running. Selecting a workspace restores its normal memory target. Main and supporting tab transitions also consistently request LOW for hidden tabs and NORMAL for the selected tab. The Rust host now compares the **live WebView2 memory target** before issuing a change; unknown getter results still use the original best-effort write. These are browser-native hints, not forced suspension, a measured RAM saving, or permission to interrupt active AI/chat work. For deeper Rust-specific options and rejected shortcuts, see [the original browser efficiency review](../../docs/architecture/browser-ui-efficiency-review-2026-11-19.md#rust-memory-management-deep-research--19-november-2026).

The desktop shell uses a flat, low-overhead visual style by default: no decorative shadows, blur or hover transitions. The approved brand mark, navigation controls, active-tab indicator and accessible keyboard focus remain. Websites loaded by WebView2 retain their own images, CSS, videos, JavaScript, GPU acceleration and functionality. There is no automatic content stripping or image blocking on the chat host or supporting sites.

### Task-first work panel and native bounds optimization — source only

The Work view now shows actionable review/holds first and places GitHub,
Codex, fixture, recovery and observation details behind **Diagnostics and
testing**. On startup the app reads only the selected workspace's bookmarks,
pending offers and manual drafts. Other workspace state loads when selected
or when its panel is opened. A closed-browser plugin recovery tool remains
available.

Native `resize_embedded_view` handles bounds changes of an existing
WebView and its active supporting tab, without the ten-slot hide/show loop.
Failed relayout falls back to the previous visibility/mount path. ResizeObserver
bursts now coalesce into one animation-frame update; Rust performs the only
full workspace visibility pass on native mount. Workspace main/supporting
tabs use Tauri `set_bounds` instead of separate position/size operations.
Closed-panel saved-tab and accessibility reads are deferred. The prior
`nativeDesktop` event listener scope bug was corrected in the preceding
commit. Shared WebView2 login, site permissions, native STOP and `LOW`
background memory hints are unchanged. No Windows runtime, RAM/CPU savings
or autonomous chat output transport is claimed. See
[the source performance review](../../docs/architecture/browser-ui-efficiency-review-2026-11-19.md).

## Remember or reopen an existing chat conversation

In an ordinary persistent chat with a canonical `https://chatgpt.com/c/<uuid>` address, click **Save chat link**. The main application window stores only that URL as an app-local `chat-bookmarks/workspace-NN.json` bookmark; no message text, cookies or transcript is read or stored. One saved link cannot be bound to two workspace bookmarks.

For a closed workspace, click **Copy saved link for Helium** and open the original conversation in Helium yourself. The existing native command returns a local saved URL only; if clipboard access fails, the link is shown for manual copying. No embedded view is opened, no binding or session verification is performed, and recovery/STOP holds remain. The existing **Reopen saved** control for a mounted legacy view retains its protected-page navigation rules. Neither path creates a chat, reads a response or verifies the account. If the chat host uses an unsupported URL pattern, recover from chat history manually. **Forget link** removes only an unprotected local bookmark after recovery and native goal checks; it never deletes a chat conversation.

These actions are **main-window user controls only**, intentionally not exposed to Codex, OpenCode or the MCP capability catalog. An app-local URL bookmark is not a trusted session receipt or replacement for the durable goal outbox. Local Windows/WebView2 build and real account acceptance are still pending.

## Review a prepared chat handoff in the desktop

After an admitted Codex or OpenCode MCP client calls `workspace_chat.prepare_handoff`, the Windows host returns the unsent prompt to that client and also emits a **best-effort, main-window-only** preview for the matching workspace. The desktop panel lets the operator review, copy (or select and Ctrl+C), and dismiss the draft before manually pasting it into an ordinary persistent chat conversation. It never writes into the browser, sends a chat message, reads chat responses, or establishes session/QA proof.

The preview is ephemeral and may be missed if the desktop shell is still loading. The MCP result remains the fallback; **a successful MCP reply does not prove the desktop rendered the preview**. Native Windows/UI acceptance of this new path is pending.

## Control that browser from Codex

Register the installed MCP from PowerShell.

```powershell
$app = Join-Path $env:LOCALAPPDATA 'LazyPrompting\lazyprompting-desktop.exe'
codex mcp add lazyprompting -- $app mcp
codex mcp get lazyprompting
```

Use `desktop.ensure` through the installed MCP to request LazyPrompting startup without opening a browser. `host:RESPONDED` confirms a native status reply only; window visibility is not verified. Discovery and `status` do not start the app. After authorized Helium provisioning, use `helium_connection.ensure` or address-free `workspace_browser.open` for metadata-only access to an existing saved conversation tab. Navigation, location, back/forward/reload and observation are unavailable on the installed MCP during the Helium migration. The host checks the Windows logon session and the MCP client's executable path. Other local programs running as the same Windows user can launch the MCP executable. See the [MCP entry points](../../mcp/README.md) for exact arguments and limits.

The facade is standard MCP over stdio, so it is **not Codex-only**: Claude Desktop, Claude Code, OpenCode, Cursor, VS Code, Windsurf, Zed and the MCP Inspector can register the same installed executable. Registration snippets for each client are in the [MCP entry points](../../mcp/README.md#use-the-desktop-mcp-from-any-mcp-client). Register the installed executable directly — the native host refuses a wrapper script or a copied binary.

`npm run setup:local -- --apply` registers every detected client at once and verifies each registration with a real handshake. The facade also starts the desktop window by itself when a client calls it, so no manual first step is needed.

## Source-only Agent v2 preparation

The installed MCP facade offers `agent_run.prepare` (operator-approved, read-only source scope with optional `readOnlyInputs` allowlist of up to 24 tracked files), `agent_run.status`, `agent_run.review_execution` (separate native operator intent review), and `agent_run.stop` for either `codex-local` or `opencode-local`. The native host checks executable identity and a clean local Git checkout before recording a proposed run; the approval dialog explicitly grants **no worker launch, file write, shell, network, or release**. The returned `executionReady` is always `false` until the separate native sandbox/attestation code is implemented. Use the same four public MCP tool names; discover the capability using `search_capabilities`. See [native v2 scope contract](../../docs/architecture/agent-v2-native-authority.md).

## Private read-only gateway scope inspection

The main desktop window can call `agent_gateway_inspect` with the exact
native v2 run ID. Its typed bridge `inspectNativePreparedAgentRun` reads a
sanitized scope status through the authenticated native callback pipe.
This command is not available to a browser workspace view and does not
start Codex/OpenCode or grant permission. The source exists; the installed
Windows behavior has not been checked on this revision.

## Native v2 source-binding diagnostics

The main application window has a read-only `agent_gateway_source_binding`
command and `readNativeAgentSourceBindingSummary` typed bridge. It reports
the exact native v2 scope fingerprint, worker profile, pinned source SHA
and `executionReady=false` without exposing executable paths, prompt
contents, or approval credentials. This reflects committed source only;
installed Windows integration still requires separate verification.

## Run a coding goal from Codex

Keep LazyPrompting running with `LAZYPROMPTING_CODEX_EXE` pointing to the supported Codex CLI signed in with ChatGPT. The facade can start the desktop window by itself, and an automatically started window inherits only the environment of the MCP client. Set both paths once for the Windows user so every client and every automatic start sees them:

```powershell
setx LAZYPROMPTING_CODEX_EXE "C:\Users\Administrator\AppData\Local\OpenAI\Codex\bin\f71a721e0e6193a9\codex.exe"
setx LAZYPROMPTING_LIGHTPANDA_BINARY "/root/.local/lib/lazyprompting/lightpanda-1.0.3"
```

**Compatibility pin before localtest:** both `src/transport/desktop-codex-runtime.mjs` and `goal-codex-runner.mjs` currently require the **exact** version string `codex-cli 0.167.0-alpha.3.2`. On the Windows test machine check:

```powershell
& $env:LAZYPROMPTING_CODEX_EXE --version
# Expected from the CURRENT source: codex-cli 0.167.0-alpha.3.2
```

If the output differs or the binary is not installed/signed in, classify the goal-run smoke as `BLOCKED_CODEX_VERSION` or `BLOCKED_AUTH`; **do not** silently upgrade/downgrade the pinned executable or weaken version checks. Upstream release availability does not prove protocol compatibility. Give Codex the path to a clean local checkout, the branch, and your desired outcome. Ask it to prepare a `goal_run.start` request with separate file scopes and an exact verification command for each coding task, then show the native confirmation. Approve once after reviewing those details.

Use `goal_run.report` to see worktree locations, verification exit codes, and any remaining blockers. Changes stay in the task worktrees. See the [Goal Run MCP contract](../../docs/architecture/goal-run-mcp.md) for an example.

The desktop now reads the **existing native Codex V1 goal records** through
main-window-only `list_goal_run_statuses`, with a manual Refresh and a bounded
list of the ten most recently registered runs. It does not start, approve,
resume or stop a goal; MCP `goal_run.*` keeps those existing responsibilities.
The list also shows sanitized per-task states and any recorded local-check
outcome and last exit code from the existing `goal_run.report` projection.
It does not read or display objectives, acceptance text, repository
paths, agent messages, worktree paths or raw verification data.
An unconfirmed Codex child close is displayed as `RECONCILE_REQUIRED`:
neither manual resume nor unattended startup may launch another worker
from that held checkpoint. Native STOP remains authoritative.
The recorded check is not an independently attested QA receipt.
Codex V1 goals are **app-wide** and are
not assumed to belong to the selected chat workspace. A reported
`REVIEW_COMPLETE` or `CODING_COMPLETE` is not independent QA, chat
completion or product acceptance. Corrupt run records fail closed. More than
256 stored v1 records requires operator reconciliation; no records are
deleted automatically. Latest Windows/Rust/Svelte acceptance is deferred.

### Operator-pasted response continuation

In the existing reviewed handoff panel, paste the chat reply and optionally specify
one next step, then select **Prepare next draft**. A bounded source-only
formatter produces a new reviewable prompt for that same workspace. Pasted
text is advisory and is NOT an authenticated response receipt, QA evidence or
an automatic model evaluation. It does not clear the native send ledger or
PromptOutbox, grant permissions, read the chat page, or dispatch anything.
The UI input is ephemeral and is lost after restart. The existing trusted
ResponseObserver/ResponseLifecycle remains the receipt authority. Source
assertions are authored in `tests/run-operator-continuation.mjs` but not run.

When **Next requested step** is empty, the formatter asks the same chat host
conversation to identify the next unfinished step from its original scoped
goal and verifiable repository evidence. The app itself does not claim to
understand or authenticate the answer, execute an AI evaluator, or automatically
send a continuation. It creates a draft only, preserving human review and
native send/STOP controls. A user can still supply a specific next action.

#### Bounded continuation length

The operator continuation formatter now produces at most **12,000 UTF-8
bytes**, matching the native `operator_send_once` limit. To prevent
exponential prompt growth, it retains an explicitly labeled short opening
excerpt of the prior instruction and a recent tail excerpt of the pasted
reply, rather than nesting entire previous drafts across turns. The UI warns
when text was shortened. Omitted text is not treated as reviewed evidence.
The full response still belongs to the operator's chat conversation, not
a new LazyPrompting transcript store. The focused source assertions include
Unicode, maximum inputs and second-round continuation; they are authored but
not run in the GitHub source workflow.

### Workspace-specific send status in the main window

The reviewed draft panel now actually exposes its existing **Send once**
handler. The main window displays a separate per-workspace native-send hint:
`WAITING` only when the native WebView2 action is queued, and `UNKNOWN` when
its request fails or after reopening without retained state. This ephemeral
indicator resets when the workspace browser is closed. It is not the
extension's `GENERATING`/`POSSIBLY_COMPLETED` observation and is not a
verified response. The adjacent GitHub indicator explicitly says **Not
checked in desktop**: the existing read-only GitHubGoalReview source method
has not been connected to the UI or given new credentials.

The extension's Chrome runtime messages are not a trusted host bridge and
cannot directly populate this native view. WebView2 embedded browser views do
not have an extension popup toolbar. A native, origin- and WebView-bound
extension-to-host transport would be separate source work; do not interpret
this display as that feature being installed or working.

### Main-window status for the selected workspace

The main-window **Check status** button now requests a bounded read-only
observation from the exact WebView2 instance corresponding to the selected
workspace, after a previous **Send once** action in that native host process.
The native command examines only visible Stop/error controls and rejects an
unexpected page URL, closed tab, stale attempt, or mismatched workspace. It
never reads messages and never changes PromptOutbox or GitHub checkpoints.
An observed Stop means `GENERATING`; its disappearance after being seen is
`POSSIBLY_COMPLETED`, never `DONE`. Uncertain or timed-out state is
`UNKNOWN`. Status is main-window-requested, not a new background scheduler.

This native observation follows the same *UI-state concept* as the standalone
extension, but does **not** collect or trust extension messages. The extension
still observes only popup-initiated sends. No authenticated extension-to-host
bridge is claimed. This is source-only until native Windows acceptance.

### Public GitHub progress in each workspace (display-only)

The main-window panel accepts an explicit public `owner/repository` and branch,
then calls **Check GitHub**. It reuses the canonical `GitHubEvidence` module
with `publicReadOnly=true` and no credentials. First check records an ephemeral
session baseline HEAD for that workspace; subsequent checks compare the current
HEAD with the pinned baseline, fail closed for diverged/truncated history, and
display only commit counts and the HEAD. The same repository cannot be assigned
to another workspace through this panel. No public token, private repository
credential, GitHub write, background poll or checkpoint mutation is added.

This is **renderer-side, display-only public GitHub data** and is not trusted
native review evidence. It does not grant the next chat prompt or mark QA
or DONE. Baselines are not persistent and reset after app restart. Browsers and
the GitHub panel do not share credentials. Actual CORS/network behavior and
Tauri/Svelte integration remain NOT_EXECUTED in this GitHub source workflow.

### Protected main tab and supporting WebView2 tabs (source-only)

Each workspace retains its protected main chat WebView2 label and can open
three supporting tabs with the shared normal browser profile. The desktop tab
strip offers open, select and close. A new-window request is offered to the
operator for opening in a supporting tab; it never replaces the main chat.
Navigation targets the selected tab, while existing manual-send, bookmarks
and chat-status operations continue targeting the protected main. Supporting
tabs do not persist across app restarts. Windows build, shared login,
WebView2 popup behavior and tab switching are NOT_EXECUTED for this source.

Entering an external address while the protected chat main tab is selected
opens a supporting tab instead of navigating the main conversation. This
prevents accidental toolbar replacement; same-tab navigation initiated by a
website and authentication redirects still require Windows acceptance. The
native main view is not an unbreakable URL lock.

### One native tab router for UI, MCP and CLI (source-only)

All desktop and installed MCP/CLI browser actions now resolve the active tab
from `BrowserSupportTabs`. An installed MCP/CLI client can navigate, reload
and use history only on a supporting tab; main chat is protected.
An external address supplied to `workspace_browser.open` queues one
**operator-approved supporting-tab offer**, not a main-tab navigation.
WebView2 popups use that same native offer registry. One pending offer per
workspace (five-minute expiry) survives delayed frontend event registration
and is removed only on matching tab open, dismissal, expiry or close.

Native workspace/tab switches revoke outstanding download and compact
observation grants. Supporting-tab creation is now an **async Tauri command**
that reserves one of three native tab IDs without holding its registry mutex
through WebView2 construction. This addresses a documented Windows
synchronous-WebView deadlock risk but is **not** installed Windows proof.

### Workspace browser keyboard shortcuts (source-only)

With focus on the LazyPrompting application shell: Ctrl/Cmd+L focuses the
address field, Ctrl/Cmd+T opens a supporting tab, Ctrl/Cmd+W closes only an
active supporting tab, Ctrl/Cmd+1–4 selects main or available supporting
tabs, Ctrl/Cmd+R reloads, Alt+Left/Right navigates and Alt+Home returns to
the protected main tab. The Home toolbar button also selects main without
reloading or changing the saved conversation. Shortcuts intentionally do not
intercept ordinary text editing. Embedded WebView2 owns focus inside web
pages; forwarding key events from the native browser surface is not yet
implemented or verified, so keyboard coverage is limited to the app shell.

### Explicit local support-tab URL recovery

The Windows native host saves at most three supporting HTTPS tab URLs per
workspace in application-local storage. Save refuses selected chat hosts, HTTP, URL query
strings, and fragments. No cookies or transcript content are stored. A URL
path can nevertheless contain an access token or other sensitive detail;
operators should review supporting pages before choosing Save tabs. The
snapshot is an application-local file, not an encrypted credential vault.
The user selects Save tabs and Restore tabs explicitly; restoration requires
the main WebView to be open and no supporting tabs already present. Restore
may be partial on error and is never retried automatically. A saved URL is
not proof of page login or chat session recovery. Native Windows/Svelte/
WebView2 acceptance remains NOT_EXECUTED.

### Per-tab page zoom (source-only)

The selected tab supports explicit 75%, 100%, 125%, or 150% zoom via Tauri's
native WebView zoom operation. Zoom is directed to the exact host-owned active
tab and does not resize the LazyPrompting shell or modify a different browser
workspace. The main view's identity remains protected. The displayed zoom
value tracks successful native command requests in app memory; it does not
verify WebView2 rendered zoom or persist across restart. Windows runtime and
Svelte acceptance remain NOT_EXECUTED.

### Supporting-page bookmarks and ephemeral history

The **Bookmarks & history** panel lists at most 20 explicitly saved
HTTPS supporting-page bookmarks per workspace, stored through the existing
native browser-tab-session owner. **Bookmark this tab** reads the selected
supporting WebView URL from native state. chat main tabs, HTTP pages and
URLs with query/fragment cannot be bookmarked. URL paths may contain
sensitive identifiers, so the local bookmark file is not a credential vault.
Bookmarks can be opened on a supporting tab or removed by exact URL; they do
not grant browser or task permissions. The separate chat conversation
bookmark owner is unchanged.

Recent support-page history is **session-memory only**, bounded to 20 distinct
HTTPS entries per workspace, with selected chat hosts and query/fragment URLs excluded.
No automatic persistent browsing history collection, cookie extraction or
chat content reading is implemented. The UI is a source-only integration;
native and Svelte behavior remain NOT_EXECUTED.

### Native Find in page (source-only)

The **Find** button and Ctrl/Cmd+F (when the app shell has focus) issue
operator-initiated Start, Next, Previous and Stop requests against the exact
native active WebView2 tab. Rust uses the official WebView2 Find API with a
bounded term and suppresses the default find dialog. The app never extracts
matching page content or chat transcripts. The first native reply reports
only an unverified request; a generic event reports immediate API failure.
The current UI does not report a verified match count. Windows build and
Find API availability on the installed runtime remain NOT_EXECUTED; focused
embedded-WebView2 keyboard forwarding is not enabled.

### One-shot supporting-tab download gate (source-only)

Downloads are denied by default in each normal WebView. The native Tauri
download callback checks a single operator-armed permission bound to the
selected HTTPS supporting-tab label and current site origin. Its reported
download request URL must have the same HTTPS origin; cross-site/CDN
requests are denied even after one-shot approval. Only that
matching request is admitted within 60 seconds while that supporting tab stays
selected; the permission is consumed, so another file
requires another explicit **Allow next download** action. The operator may
**Cancel approval** and manually **Refresh** the bounded status list.

Approved files use unpredictable `.bin` names in the app-local
`browser-downloads` directory, not a website-controlled filename or the
normal user Downloads directory. The app does not auto-open, execute,
inspect, classify as safe, or share downloaded data with the chat host or agents.
The callback reports request/finish/failure indications, not malware safety
or content integrity proof. There is no file size quota or full transfer
progress UI in this increment; both are open acceptance and safety gates.
A reported download request URL does not attest the final redirect target,
resolved network address or DNS containment.
One-shot approval is process-memory only; closing the application clears
it. Downloads from the protected chat main view remain denied.
Windows native download behavior and path security are NOT_EXECUTED.

### Pending manual chat handoff (source-only)

The authenticated MCP `workspace_chat.prepare_handoff` result is a bounded,
**unverified client draft**, not an approved goal or a chat turn. The
native host now holds at most one pending draft per workspace in process
memory before notifying the desktop. The main-window UI snapshots those
drafts after mounting or selecting a workspace, so a late event listener
does not lose the review opportunity. A different draft for the same
workspace is denied until the operator dismisses the pending one.
Dismissal requires the exact native draft fingerprint; local continuation
drafts do not overwrite pending native drafts silently. The registry is
**volatile**: closing the application clears drafts, and the MCP client
must prepare a new draft after restart. No raw goal or chat reply is
written to disk, and no permission, send receipt or QA result is created.

The desktop now also projects a **display-only goal lifecycle** from
native pending-draft availability, WebView2 status hints, URL bookmarks and
public GitHub observations. These are not authoritative goal, chat or QA
receipts; the projection never asserts DONE or releases a next prompt.
The canonical `PromptOutbox` and host goal registry are unchanged.

### Site permission policy (source-only)

Tauri 2.12.5's `WebviewBuilder::on_permission_request` callback now returns
`Deny` for every **new** requested permission kind on the embedded browser
views. The main desktop UI displays a bounded, per-workspace list of permission
types denied during this application process. No site URL, browser cookie,
chat text, or permission request content is retained in this list. There
is no operator `Allow` control until host-owned per-origin consent can be
scoped and verified independently.

The callback does **not** guarantee that WebView2 will ask again for an
existing persisted allow/deny decision. Browser profile permissions granted
before this handler may remain effective; they are neither inspected nor
deleted in this increment. This policy also cannot replace the operating
system's hardware permission controls. Verify camera/microphone/location
denial with a disposable WebView2 profile during actual LOCAL_PC_AGENT
validation. Shared sign-in cookies and existing chat bookmarks are
not intentionally modified.

### Native page loading and blocked navigation (source-only)

The existing WebView2 page-load callback emits scoped LOADING and
LOAD_FINISHED_UNVERIFIED evidence. Navigation rejected by host policy emits
BLOCKED_BY_POLICY. Lifecycle events contain only a workspace, tab identifier
and state, not full URLs, browser content or credentials. The visible indicator
belongs to the currently selected tab and closes with that tab. Finished
does **not** prove HTTP success, network availability or a completed chat
reply. Actual HTTP failures, inaccessible content and WebView2 network error
classification require separate native work and are NOT_EXECUTED.

### Native navigation request failure and manual Retry (source-only)

A rejected `browser_active_action` request is now distinguished from
WebView2's page-load lifecycle and shown as a **navigation request failure**.
The optional **Retry navigation** button is available only after a failed
explicit `navigate` command in a supporting tab, for the same HTTPS URL
without a query, fragment, credentials or chat host. Changing tabs or the
address invalidates Retry. Only one request can be pending in a workspace,
and Retry runs **only on a new operator click**, never automatically. The
protected chat main tab never offers Retry, avoiding an accidental
replay of a chat action. A successful native command still does NOT prove
network success, HTTP status or usable content. DNS, TLS, HTTP status and
offline diagnostics remain unimplemented until verified native error
signals can be integrated. Latest source NOT_EXECUTED on Windows.

### Native WebView2 navigation-completed diagnostics (source-only)

Windows WebView2 NavigationCompleted now emits `NAVIGATION_FAILED_UNCLASSIFIED`
when `IsSuccess` is false, `NAVIGATION_COMPLETED_UNVERIFIED` when true,
and `NAVIGATION_STATUS_UNKNOWN` when a native status read fails.
False `IsSuccess` can mean cancellation, DNS/TLS failures, or an HTTP error;
it is not proof of a network outage. The legacy internal event name
`browser-network-state` is retained for desktop compatibility. These are
top-level navigation observations only, not HTTP response codes. No URL,
request headers, response body, credentials or chat message content is
included in the event. A confirmed failure is not overwritten by the
generic Tauri Finished event; a tab close clears prior evidence. The UI
displays failures but does not schedule a Retry or authorize another
chat turn. Specific DNS/TLS error categories and HTTP 4xx/5xx are still
not implemented. COM callback installation and cross-tab ordering remain
NOT_EXECUTED on Windows.

### Unified WebView2 compact observation via existing desktop and CLI/MCP

The installed native host now owns a **single** WebView2 accessibility CDP
snapshot path shared by the Svelte operator UI and the existing stdio
Codex/OpenCode MCP/CLI executable. No new Chrome runtime, extension, relay,
process, MCP server, separate agent or browser permission controller was
introduced. The stdio facade keeps its four public tools: discover
`workspace_browser.observe` with `search_capabilities` /
`describe_capability`, then invoke it with
`{"workspaceId":"workspace-01","mode":"compact"}` or `"delta"`.

An operator must open **Compact observation**, inspect the eligible HTTPS
site origin and explicitly select the intended recipient: **Desktop only**
or **Workspace MCP/CLI client only**. The operator then selects **Allow one
snapshot**. A grant lasts at most 60 seconds, can be consumed once, and
cannot be used by the other recipient. The host checks the selected
workspace, tab label, exact URL and document generation; approval also
requires an exact-page fingerprint computed before the click. Loading,
navigation, cancellation and tab closure invalidate in-flight grants.
No caller can grant itself access.
The main chat view, the selected chat and provider hosts, non-HTTPS, IP/local hosts and
URLs with query strings, fragments or credentials are refused. A page that
otherwise qualifies can still contain personal information in its accessible
names: users must not approve sensitive account pages.

The native method is `Accessibility.getFullAXTree`; the host emits a
compact, bounded accessibility-label summary (36 lines, 4096 bytes) rather
than full HTML or screenshots. Raw response is capped before parsing.
Only selected semantic roles and names appear; AX values, raw DOM, backend
IDs, URLs and cookies are not returned. `#N` values are **display indices
only**, not clickable or stable Agent Browser `@eN` references. In-memory `delta` sends
changes versus a prior compact snapshot of the same workspace/tab/URL,
otherwise it falls back to compact. Snapshot text is untrusted data,
not a verified task result or a chat completion signal.

The existing installed executable also supports direct Windows CLI
access, routed through the **same native pipe** as MCP. After selecting
the MCP/CLI recipient and approving one snapshot in the UI:

```text
lazyprompting-desktop.exe browser --help
lazyprompting-desktop.exe browser open workspace-01
lazyprompting-desktop.exe browser open workspace-01 https://example.org/
lazyprompting-desktop.exe browser location workspace-01
lazyprompting-desktop.exe browser navigate workspace-01 https://example.org/next
lazyprompting-desktop.exe browser back workspace-01
lazyprompting-desktop.exe browser forward workspace-01
lazyprompting-desktop.exe browser reload workspace-01
lazyprompting-desktop.exe browser observe workspace-01 compact
lazyprompting-desktop.exe browser observe workspace-01 delta
lazyprompting-desktop.exe browser release workspace-01
```

Every command uses the same authenticated native pipe and workspace
lease as its existing MCP capability. Observation requires a separate
operator-issued one-shot read grant; external `open` requests need
operator approval to open a support tab. The CLI cannot grant permissions,
automate consumer chat website or bypass native STOP.
The GUI-subsystem executable's Windows console output is NOT_EXECUTED. No third-party CLI package was installed, and no
user login, chat message or new browser action was initiated.
Actual WebView2 CDP, Rust/Svelte compilation, installed MCP consent behavior
and measured token savings remain **NOT_EXECUTED**.

Delta privacy: removals are count-only, never old page labels.
Top-level document navigation clears the in-memory snapshot baseline
for its native tab. Changes in the same document remain unverified:
every read still needs a new one-shot operator grant.

### Snapshot correctness limits

Accessibility lines now have **display indices** (`#1`, `#2`), not
click-capable `@eN` references. The snapshot cannot authorize click or
navigate. Native page-load Started invalidates the document epoch, and
observation grants are refused until the matching WebView emits Finished.
This prevents a same-URL reload from reusing consent or cached delta;
Finished is only a lifecycle signal, not proof of HTTP success, login or
content completeness. Sensitive labels may evade heuristic redaction:
user consent remains mandatory, and native output is untrusted.

### Observation security and measurement limitations

The native page fingerprint uses the exact URL, WebView label and document
epoch; it is a consent freshness check, not a verified browser identity.
`PageLoadEvent::Finished` allows the operator to request an observation,
but does not prove HTTP success, authentication or page completeness.
Accessibility labels can still contain private content even after heuristic
redaction. Public DNS names can resolve to private addresses; host/URL
filters do not constitute a network sandbox or DNS-rebinding defense.
No automated action is derived from a display index or page text.

Efficiency must be measured as **total model tokens per accepted task**,
plus tool calls, runtime, resource usage and retries at 1, 4 and 10
workspaces. A 4096-byte output cap is not a measured percentage of
token savings. The current integrated source remains unexecuted on Windows.

### Observation approval consistency

The native one-shot grant now validates the exact-page fingerprint while
holding the same observation-state lock used to publish the grant. A stale
fingerprint cannot approve another document generation, including a reload
to the same URL. When another workspace is selected, the native view
hide/mount path revokes outstanding approvals for workspaces no longer
selected. When the observation panel is open, the page-load Finished event
refreshes eligibility without taking a snapshot. No background model call
or automatic content read is triggered. These are source contracts, not
Windows acceptance evidence.

### Compact delta and observation readiness

Delta now compares semantic accessibility labels rather than display indexes,
including counts for duplicate controls. Reordered controls do not create
redundant additions or removals, and removed labels remain count-only.
Opening the observation panel refreshes eligibility without reading page
content; failed consent clears stale local grant status. Token savings and
installed WebView2 behavior remain unverified.

### Existing chat conversation protection

An installed CLI/MCP `workspace_browser.open` call may create a new
ordinary persistent chat main view or request a matching already-displayed main
URL. It cannot replace an already-open main WebView with a different
chat conversation address. Host commands `navigate/back/forward/reload`
remain denied for installed clients when the selected native tab is
chat main. A different chat conversation can still be opened by
the operator via the existing bookmark/manual UI. This restriction
does not change site-initiated redirects/auth behavior; those remain
a separate Windows acceptance concern.

### Native WebView2 RAM inspection — source only, 20 November 2026

With an opened workspace browser, choose **Work → Diagnostics and testing →
Browser RAM → Measure once**. The Rust host reads WebView2 process metadata
for the existing normal shared browser profile, then uses Win32 read-only
metrics off the UI thread. The panel shows aggregate private-commit and
working-set MiB and total/renderer process counts only, **not** per-process
IDs, cookies, URLs, script contents or model prompts.

A process that has exited or cannot be read creates a **Partial** status.
The complete-profile memory total becomes unavailable rather than treating
the missing process as zero. If all renderer processes were measured, their
independent subtotal may still appear. This is WebView2 normal profile
only: Tauri's own shell, Node gateway, WSL2 Lightpanda and Crashpad are
not included; summed working sets can double-count shared physical pages.

There is no timer, logging, autostart, browser effect, MCP capability or
credential inspection. Sampling is one main-window request at a time with
a limited COM acknowledgement window and a cap of 128 processes. Windows
build, process measurement and memory savings remain unverified on this
source ref.
