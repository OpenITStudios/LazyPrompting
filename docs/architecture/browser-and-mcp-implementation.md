# MCP and Browser Implementation

## Active migration — INT-03 consumer inventory (6 December 2026)

Initial inventory baseline: `220dc1d606193b9b8797a12f1f27c6b0ab5b0e5d` on Local; reconciled through `08e00e5055e99daaa3134e113207e4c108bbd3c1`. This section describes current source boundaries, not an installed build or runtime acceptance. The dated implementation notes below are historical, not instructions for the current MCP/CLI.

| Consumer / responsibility | Current source owner | Migration decision |
| --- | --- | --- |
| Tauri shell renderer | `main.rs`, `webview_provider.rs` | Retain WebView2 for the shell; not a workspace browser fallback. |
| Installed MCP open, compact observation, release | `mcp_stdio_host.rs`, `browser_mcp_pipe.rs`, `HeliumLink` | Already Helium metadata-only; keep the exact process/lease/document checks. No address, delta, navigation, chat content or execution. |
| Direct browser CLI | `browser_cli.rs` | Compatibility parser remains; execution accepts only address-free open and release. One-shot process lifetime cannot carry a prior client lease to the next invocation. Do not enable observe or transfer ownership merely to match MCP labels. |
| Desktop connection panel | `App.svelte`, `helium_native_message.rs` | Existing connect/status/disconnect uses the same link owner as MCP; no new status store. |
| Canonical chat bookmarks | `chat_bookmarks.rs` | Helium reads the existing saved digest. Initial operator URL registration now has a source-only main-window path without mounting an embedded view; replacement/rollover and mounted-view navigation remain legacy-dependent; closed-workspace saved-link recovery is browser-independent. Saved URL and digest are not provider identity or session proof. |
| Manual draft and local recovery | `chat_manual_handoff.rs`, `gateway_session.rs`, Helium popup | Existing session-memory inbox can be reviewed/copied manually through the authenticated popup without a bound chat; native operator review and advance have WebView-dependent paths. Keep the existing inbox/outbox owners and review requirements. |
| Manual chat status, send-once, plugin scope | `chat_operator_send.rs`, `chat_plugin_preflight.rs`, `chat_plugin_codex_review.rs`, `chat_bookmarks.rs` | Live URL/digest checks remain legacy view consumers. Logical workspace validation and local plugin pending status are independent of embedded view labels. Do not port DOM send/readback or infer verified chat delivery; preserve existing gates and approved behavior. |
| Workspace views and manual browser chrome | `App.svelte`, `embedded_webview.rs`, `browser_support_tabs.rs`, `browser_tab_sessions.rs` | Legacy mounted views, active tab, history, saved tabs and bookmarks. Browser-native tab/navigation ownership is the Helium target; UI removal/redesign and profile migration are held. |
| Browser diagnostics and support permissions | `browser_observation.rs`, `browser_memory.rs`, `browser_find.rs`, `browser_downloads.rs`, `browser_site_permissions.rs` | Legacy support-tab and profile-specific functionality. Do not reinterpret WebView2 measurements, accessibility output, permissions or downloads as Helium evidence. Preserve until compatible consumers are resolved. |

**Initial bookmark registration (source implementation):** the existing main-window-only `save_chat_bookmark` command accepts an optional operator URL. The closed workspace's existing Recovery tools exposes a small form. Native validation requires the exact ordinary-chat URL, OS confirmation names the workspace and URL, and the existing read-only Helium recovery preflight runs after confirmation. The canonical bookmark lock protects initial-only persistence and a final draft check. A same-link repeat does not modify the saved record; a different existing link or duplicate workspace assignment is refused. The legacy call with no URL still reads the protected WebView and retains its original rollover/cleanup rules. The new path reports OPERATOR_REPORTED_URL_ONLY and sessionVerified/nextPromptAllowed false. It opens no browser, binds no session, reads no page, and sends nothing. Recovery snapshots are not atomic with all other native owners. No new public MCP tool, provider transport, store or schema version.

**Manual draft and recovery without a mounted workspace (source implementation):** the existing closed-workspace Recovery tools now exposes explicit native inbox refresh, review/copy and fingerprint-scoped dismissal, read-only send-attempt status and the existing native-confirmed stale outbox lock repair. Both mounted and closed workspace consumers use the same App.svelte handlers and native commands. Snapshot identity and late-result checks prevent a stale refresh or dismissal from clearing a newer displayed draft. No polling, new native API, persistent draft store, chat navigation or send. Session-memory inbox emptiness and lock recovery are not delivery proof or permission. The legacy held-send review and continuation path that settles an existing attempt still require the exact protected WebView conversation; they are not exposed from the closed-workspace panel.

**Saved rollover diagnostics (source implementation):** the existing main-window `chat_rollover_status` command accepts explicit savedOnly=true, using the same canonical saved-bookmark projection as MCP. The closed-workspace Recovery tools displays the operator-reported state, estimate, preparation and pending old-chat review without reading a browser or exposing the URL/digest. It verifies non-authorizing receipt flags and writes only the existing display notice, never the live-view rollover cache. The original command without savedOnly retains the exact WebView URL check; a failed live check never falls back to saved status. The new path performs no bookmark change, hold settlement or execution.

**Workspace status presentation (source implementation):** Connections distinguishes the Tauri shell from the MCP client (not checked), legacy embedded view, last native Helium link receipt and saved bookmark. Unknown/malformed link results are unavailable, not disconnected. Activation/wait results are accepted only for connect; a disconnect request is not proof of disconnection. Sidebar open indicates only the legacy embedded view. No status read starts a browser, claims a lease or polls. The existing main-window-only `helium_pair_status` command now accepts an optional workspaceId. Without it the original string receipt is unchanged. With it, one native read samples the existing active link and exact-lease observation owner and returns only link status, binding status, workspace identity and false authorization flags. No revision, UI hint, route, URL or content leaves this diagnostic. A stale lease is STALE, not bound; absent/failed observations remain distinct from a healthy binding. Connections requests this projection on explicit refresh/panel open, labels the last selected-workspace snapshot and invalidates it on selection or connection actions. No claim/revocation, new public tool, polling, provider session proof, goal admission or recovery authority. This is not an atomic session receipt.

**Legacy cleanup decision (source review, 6 December 2026):** the installed MCP pipe no longer calls embedded workspace control. Its compact observe is a read of an existing lease-owned metadata binding; the exact supported request now uses the existing five-second reply deadline instead of the 120-second effect deadline. Open/release and uncertain-effect handling remain unchanged. The former `open_workspace_from_mcp` helper is still reachable through registered legacy `browser_action` and bookmark restore; the `MCP_OPEN` offer is not proof of current installed MCP dispatch. Keep `embedded_webview.rs`, support tabs, observation, downloads, permissions, memory/find, saved-tab consumers, direct WebView2 COM dependencies and Tauri unstable feature until their actual consumers are migrated or explicitly retired. The loopback extension and `chat_fixture_send.js` are still consumed by offline regression tests (including `run-native-window-fixture.mjs`); do not delete them as unused production code. The injected browser pool has existing capacity tests and no default browser engine. No additional source deletion justified by this review. This is a bounded consumer review, not a proof of absence of every possible dead symbol or an installed runtime acceptance.

**RET-03A — logical workspace validation (source implementation):** plugin preflight/pending status and Codex review now use the existing `workspace_id` owner directly instead of constructing a legacy WebView label. The same ten workspace IDs, invalid-ID errors, main-window checks, read-only gateway status, live conversation digest checks and untrusted review restrictions remain. No new API, permission, store, browser attachment, send, recovery settlement or UI change. The existing source-wiring test guards the removed dependency; native negative review cases cover invalid workspace IDs. Tests/build NOT_EXECUTED.

**RET-03B.1 — protect local Forget Link (source implementation):** removal is allowed only for an existing plain bookmark with no pending cleanup, prepared rollover, estimate cap or retained confirmed-full digest, after the existing native outbox/draft checks and a schema-verified UNINITIALIZED goal status. Missing records are no-op; busy, unknown, corrupt, active or stopped goals fail closed. Existing local bookmark lock covers the check and removal; this is still a cross-owner snapshot, not atomic goal/outbox/lease admission. A denial leaves the bookmark untouched. No remote deletion, session switch, goal cancellation, new store or public MCP capability. The existing UI reports the hold and refreshes local status; no layout redesign. Test/build NOT_EXECUTED.

**RET-03B.2 — restore saved link without a workspace WebView (source implementation):** explicit `savedOnly=true` on the existing main-window `restore_chat_bookmark` command reads a strictly validated, unique saved conversation under the bookmark lock, even if local recovery is held. Returns SAVED_LINK_ONLY with exact workspace, local URL, sessionVerified/nextPromptAllowed false. Closed-workspace button copies the link for manual opening in Helium (selectable notice on clipboard failure); late selection changes suppress copying. It does not launch a browser, create a tab, acquire a lease, bind, send, replace a bookmark or settle any hold. The mounted legacy path retains its original protected-page navigation and default command behavior. No new capability, store, or browser controller. Native and source regression authored; tests/build NOT_EXECUTED. Automatic same-session recovery still requires the existing admitted host and exact evidence.

**RET-03B.3 — retain previous chat (source implementation):** stop issuing new deletion approvals. Keep the existing local old/new candidate and exact mounted-view identity check; KEEP is the primary action. Both local settlements check canonical pending effects before confirmation and recheck the exact pair and effects under the bookmark lock before clearing the reminder. The existing review command only retrieves an already-approved legacy record, read-only; the old report still requires its persisted approval and explicit OS confirmation. No automatic review tab opening/closing, deletion instructions, remote deletion, schema or public MCP change. This is not session verification or rollover activation. Existing native/PC holds remain. Tests/build NOT_EXECUTED.

**Remaining dependency order:** bookmark replacement/rollover mutations and exact held-attempt review still require the protected conversation evidence. Saved URL, explicit operator attestation and Helium metadata are not interchangeable with the current live-view identity checks; do not pass a saved URL as if it were a current view. A separately authorized operator-only replacement/keep design must preserve exact old/new scope, rollover preparation, all pending-effect and goal/STOP holds, and retention of the previous chat. Held-send settlement stays blocked without compatible exact conversation evidence. The independent status and browser-control review is complete at source level. Hold actual legacy retirement until compatible consumers and native validation are accepted. INT-04 reviewed the existing prompt/response source composition; production settlement selection and transport remain held. See the current-state closure, not the former next-step sequence.

The original inventory was documentation-only; subsequent scoped source increments are recorded above and in Git history. None creates a runtime execution grant. Native build, UI acceptance and regression fixtures remain NOT_EXECUTED. Live transport, recovery-only binding, atomic execution admission and PC-local acceptance remain held. See [active state](../operations/current-state.md) and [MCP ownership](../../mcp/ARCHITECTURE.md).

## Historical v0 implementation notes

## Implemented source
- `src/mcp/server.mjs`: stdio JSON-RPC MCP initialize/ping/tools-list/tools-call, three read-only tools.
- `src/browser/playwright-adapter.mjs`: optional localhost-only Playwright browser test adapter. Not exposed by MCP and not installed or executed.
- Existing pure decision engine and checkpoint store remain separate modules.

## Planned system layers
1. MCP interface: explicit tool schema, host-controlled access and logging.
2. Supervisor: bounded goal, deterministic decision, evidence reconciliation, checkpoint and STOP.
3. Official agent transport: supported Codex / supported provider API path, separately authenticated and scoped.
4. Browser adapter: local test sites initially; future backend compatibility/security evaluation, no chat website scraping.
5. Trusted tool broker: exact user authorization and GitHub evidence verification before any write.

## Hard limits
No autonomous chat website interaction, no stored browser cookies, no credential extraction, no external website access by default, no arbitrary script evaluation in pages, no cross-repository mutation, no background daemon.

## Acceptance before activation
MCP initialize/list/call with real client; malformed JSON and oversized messages; browser localhost allow/deny and request interception; external redirects and DNS/SSRF tests; checkpoint store restart tests; real host capability and supported official agent transport tests. Until executed, mark NOT_EXECUTED.

## Native unified browser observation — 15 November 2026

The normal installed stdio MCP facade is `apps/desktop/src-tauri/src/mcp_stdio_host.rs`,
not the legacy `src/mcp/server.mjs` described by the v0 history above.
The currently selected `Local` source adds `workspace_browser.observe`
(`compact` / `delta`) to the existing four-tool MCP facade. Both
Codex and OpenCode use that same installed native executable, native
pipe, verified client identity, workspace lease and host-owned
`browser_observation.rs`. The operator's Svelte UI calls that exact
native observation owner; no second CLI, MCP server, browser renderer,
relay, agent daemon or third-party install is required.

An observation is forbidden unless the user selected an HTTPS supporting
tab, reviewed its reported origin and approved one capture within the last
60 seconds. Approval is explicitly scoped to **desktop-only** or
**workspace MCP/CLI-only**. No other audience can consume it. The native
host binds the authorization to the workspace, native tab label, exact URL
and document epoch, including an SHA-256 consent fingerprint checked at
the moment of approval. A new load, cancellation, tab switch or closure
invalidates stale captures. Authorization is consumed before CDP access,
including on errors. selected provider main and child
sites, IP/loopback and URLs with query, fragment or embedded credentials
are excluded. The protected main chat tab cannot be observed through
this capability. MCP preflight denies missing grants before acquiring a
workspace lease. This remains subordinate to existing native STOP and
no-unattended-consumer-selected chat service-automation restrictions.

The native WebView2 adapter invokes `Accessibility.getFullAXTree` at
depth 12, with a raw response bound, limited semantic roles, redacted
label patterns, maximum 36 output items and 4096 bytes. Node values,
DOM IDs, cookies, raw page HTML and screenshot data are not returned.
`#N` lines are display indexes **only**, not click targets or stable element
references. The native host binds each capture to the active document
epoch and refuses grants while its page-load lifecycle reports loading.
This does not establish HTTP success or safely redact every possible
private label.
Delta compares only previously approved in-memory snapshots for the
same workspace/native tab/URL. Data is treated as untrusted page content;
a snapshot cannot satisfy selected chat service completion, verified QA or task
authority. The tree depth cap means important content may be omitted.

Validation belongs to the separately authorized LOCAL_PC_AGENT phase:
Windows COM callback, native MCP/CLI and desktop integration, redaction,
stale reference and tab switching safety, and measured total tokens
per successful task (not merely snapshot byte count). Compare
full/compact/delta at the existing 1, 4 and 10 workspace cases and
record model, tool-call count, failure/retry count, elapsed time,
CPU/RAM and exact local validation receipt. Current source is
SOURCE_COMMITTED; Windows/Svelte/Cargo NOT_EXECUTED.

## One executable, two existing client interfaces

The **same native browser observation** can be requested from the existing
Svelte desktop interface, from the installed four-tool stdio MCP facade,
or from the installed executable's additional Windows CLI subcommand:

```text
lazyprompting-desktop.exe browser observe workspace-01 compact
lazyprompting-desktop.exe browser observe workspace-01 delta
```

The CLI does not bypass native client authentication, workspace ownership,
operator-issued MCP/CLI consent or one-shot consumption: it uses the exact
`browser_mcp_pipe::request` path used by stdio MCP. Direct terminal commands
cannot grant access, send a selected chat service prompt, click a page element, extract
cookies or write repository files. No second executable, daemon or MCP server
was introduced. Existing Codex/OpenCode provider lifecycle and native STOP
remain authoritative; the browser snapshot is not worker-run evidence.

### Source-level consent race closure

The fingerprint comparison and native grant insertion are one atomic
observation-state transition. A stale document epoch or a different
URL/tab cannot inherit an approval. Workspace hide/mount also revokes
one-shot grants for unselected workspaces, so a hidden tab does not retain
an unused 60-second read permission. The desktop updates its
eligibility-only status after WebView2 page-load Finished when the
observation panel is visible. No automatic page contents are read.
The exact installed Windows runtime remains NOT_EXECUTED.

## Selected-tab routing and reliable operator offers — source only

Desktop address/history controls and installed MCP/CLI browser commands
now route through the same host-selected native `BrowserSupportTabs` tab.
MCP/CLI cannot navigate/history-step/reload the main chat tab.
`workspace_browser.open` with an external URL queues a pending
operator support-tab offer without replacing main selected chat service. Native WebView2
popup requests use the same bounded offer registry (one per workspace,
five-minute expiry). UI events are notification hints: the frontend
reads native offers on startup and after events, so late registration
does not silently lose a request. Only user-approved exact-URL
support-tab creation or dismissal resolves an offer.

The existing CLI executable offers `browser open/navigate/location/back/
forward/reload/observe/release`, all using the installed MCP's native pipe,
trusted-client identity, workspace lease and selected-tab policy. The
native lifecycle also revokes outstanding download and accessibility
observation grants when a tab changes or workspace is hidden.
Supporting-tab creation uses an async Tauri command with native slot
reservations, avoiding the documented synchronous child-WebView
construction hazard.

Lightpanda remains a separate optional loopback browser backend,
without access to the user's normal WebView2 cookies or tab registry.
Consumer chat website automation and agent V2 write execution retain
their existing independent policy/host gates.

**Evidence:** SOURCE_COMMITTED / SOURCE_REVIEWED; tests authored but
not run. Windows/Tauri/WebView2, installed MCP/CLI, shared login and
measured efficiency remain NOT_EXECUTED at the current HEAD.

### Protected existing conversation on MCP open

`workspace_browser.open` does not silently replace an existing main
chat websiteView, even when the requested new URL is another valid
ordinary chat conversation. A request for a different existing
conversation returns `BROWSER_MAIN_TAB_PROTECTED`. Only a new workspace
view or an exact currently displayed URL may be requested without
a manual operator UI action. This closes a separate navigation path
that was not covered by the selected-tab mutation guard. Real
site-initiated redirects remain outside this source-level host check.
