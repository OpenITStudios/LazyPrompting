# LazyPrompting

**Active migration (3 December 2026):** Tauri/Rust + Svelte remains the application shell; official Helium is the sole target workspace browser. The Lightpanda backend, native preview UI, Codex preview tools and optional Playwright browser launch paths have been removed from active source; references below describe historical work. Embedded WebView2 workspaces remain legacy source pending removal, not the target design or a verified Helium workflow. WebView2 remains required for the Windows Tauri shell. See the [current state](docs/operations/current-state.md) for migration progress and proof limits.

**Ten browser workspaces for ordinary chats on the selected provider on Windows.**

> Development branch: `Local`. `main` stays stable; the historical `Harness` branch is retained. Selected Windows behavior has been exercised in earlier recorded tests, but a committed source tree is not a production release or proof of full installed ten-workspace acceptance. See [current state](docs/operations/current-state.md) and [historical evidence](docs/operations/history/2026-11-10-full-checkpoint.md).

## Product goal

The operator sets a goal and a stop condition. The intended browser loop sends a prompt to the selected chat, waits for the complete reply, and uses that reply and the project context recorded in GitHub to send the next relevant prompt in the same chat. It stops at the goal or the operator's stop condition. The automated loop is currently unavailable. See the [product contract and current transport limits](docs/architecture/extension-workflow.md).

A source-only approved-goal foundation now validates a bounded Goal Contract,
persists it inside the existing native-host-injected checkpoint, and binds its
revision to the existing workspace registry under a separate native approval.
It starts **PAUSED / chat UNBOUND**, with read-only Codex/worker review candidates
and no automatic chat service send, reply extraction or permission to dispatch.
The new `test:goal-contract-guardian` cases are authored for the later manual
Windows source preflight, not executed on this revision. See the
[goal product contract](docs/architecture/extension-workflow.md).

## One lightweight LazyPrompting Extension (source-only)

The active Helium target is one canonical MV3 **LazyPrompting Extension**
package: a compact in-chat toolbar, six recent mounted turns, an optional
Usage Meter scalar estimate, a structural chat count, advisory status,
manual Retry/New Chat and an observed response timer. The Extension itself has
no periodic polling, background worker, private chat service API, network
interception, transcript storage or additional AI model. Old turns stay in
the DOM; hiding them is not proof of memory savings.

The Context estimate retains the separate Usage Meter scalar signal, not the
actual model context window. If the signal is unavailable the estimate stays
unknown. The 4M estimate warning is advisory only. The meter is optional,
not bundled, and never required for the Extension workflow. A replacement requires
comparative evidence of improved accuracy and efficiency.
Native Work retains its independent host-owned permission, outbox and STOP
boundaries; Extension workflow transport is not connected. Legacy desktop asset
paths are retained. See the [Extension contract](apps/desktop/browser-extension/extension/README.md)
and [Helium setup](apps/desktop/browser-extension/helium/README.md).
Current runtime and performance acceptance are **NOT_EXECUTED**.

## Delete Previous Chat after successful rollover — source-only

The existing native `chat-bookmarks` record retains **one exact previous
ordinary chat service URL** only after an **explicit rollover preparation**
on Chat A and an operator save of Chat B in the same workspace. An ordinary
bookmark change is not a deletion candidate. Marking a chat Full prepares
rollover in the same action; proactive moves use one **Prepare New Chat +
copy Codex request** action (rather than separate Prepare and Copy clicks).
An ordinary preparation can be cancelled. Native Send once is blocked while prepared. A second replacement or local bookmark removal is held until
that pending cleanup is explicitly settled, preventing loss of the original
deletion target. A re-save of Chat B is idempotent. Another workspace's
bookmark is never considered a valid target.

The Work panel now presents one derived sequence: **Bind → Monitor →
Recover/Reconcile → Cleanup**. This is presentation only; it never grants
permission to send or delete. A changed bookmark is refused if the original
canonical PromptOutbox has unresolved effects, a native manual handoff draft
is pending, or its native review mutex is busy. The protected chat service page
URL is checked again after the preflight, rather than binding a chat that
navigated during review.

The Work panel displays **Previous Chat Cleanup** after Chat B is saved.
The operator may **Keep previous chat** (only dismissing the local reminder)
or **Review and open old chat**. Before the latter, the native host reads
the existing canonical PromptOutbox's unresolved workspace effects, checks
the exact bound old/new URL relationship, and asks for an explicit Windows
Yes/No confirmation that Chat B is usable and GitHub contains the
necessary goal, decisions, holds and remaining work. The host rechecks
the URL binding and outbox after confirmation, then returns only the
previous chat URL to the main window for opening in a **supporting tab**.
It never navigates away from the protected Chat B main tab. The supporting-tab
operation reports failure rather than implying the old chat was opened; the
operator may copy the reviewed URL for manual use. After a locally reported
deletion, the application only attempts to close its known review tab when
the tab registry and active chat service URL still match; otherwise it leaves
other tabs untouched.

Chat deletion is **manual** using the service's menu and final confirmation.
The first Windows review now persists an operator-reviewed receipt for
the exact A → B pair inside the same bookmark record. Without that review,
**I deleted old chat** is refused; the review remains valid across a native
app restart only for that exact pair. After deleting through the chat service, the
operator selects **I deleted old chat** and confirms the exact old URL. The
application then clears the local cleanup candidate with the label
`OPERATOR_REPORTED_DELETED`. This is not independent server verification;
failure, cancellation or ambiguous state leaves cleanup pending. No automatic
delete, archive, bulk operation, account API call, session interception,
background service, additional plugin or model has been introduced.

Existing native Send once and FULL guards remain unchanged. A clean
outbox is necessary but **not** independent GitHub or chat service completion
proof; the operator must explicitly review those facts. No native Windows,
WebView2 or live Chat deletion tests have been performed.

## Architecture at a glance

| Layer | Canonical location | Responsibility |
| --- | --- | --- |
| Desktop | `apps/desktop/` | Svelte shell and Tauri/Rust host; embedded WebView2 workspace views are legacy migration-pending |
| Installed MCP client facade | `apps/desktop/src-tauri/src/mcp_stdio_host.rs` + `mcp_capabilities.rs` | Four-tool stdio interface for compatible MCP clients; native browser, Codex V1 and V2 preparation |
| Desktop-owned Node gateway | `src/gateway/` | Separate internal MCP tool catalog, routing and scoped native transport |
| Confined Code Mode | `src/gateway/code-mode-runtime.mjs` | Read-only JavaScript-subset composition; existing router and native host gate retained |
| Supervisor and lifecycle | `src/supervisor/`, `src/prompt/`, `src/runtime/` | Checkpoints, decisions, workspaces, durable recovery and STOP |
| Worker and browser integrations | `src/transport/`, `src/agent/`, `src/browser/`, `src/integrations/` | Codex V1, source-only provider-neutral V2, browser adapters and independently verified evidence |
| Authority | `src/governance/`, native Rust host | Host-owned permission, single-use grants and replay safeguards |
| Compatibility and experiments | `src/mcp/` | Legacy Node MCP and opt-in synthetic chat service transport probe, **not** production desktop entrypoints |

Both current MCP facades use `status`, `search_capabilities`, `describe_capability`, `invoke_capability`, but their catalogs, processes and trust conditions differ. [MCP architecture](mcp/ARCHITECTURE.md) is the canonical map. Helium is the sole target workspace browser. See the [active consumer inventory](docs/architecture/browser-and-mcp-implementation.md#active-migration--int-03-consumer-inventory-6-december-2026) for the remaining embedded WebView2 dependencies. The following Lightpanda notes describe retired historical source, not available runtime capabilities. The former
local-preview Node Lightpanda adapter has a read-only
`lightpanda.snapshot({workspaceId,view:"index"})` that projects
numbered **display-only** semantic controls through the original
host admission; default metadata is unchanged. An optional
`sinceFingerprint` returns empty content only when a fresh
same-workspace/navigation observation matches the previous keyed
fingerprint (including private backend node IDs). Snapshot reads now
have a bounded timeout. This is a potential JSON-byte reduction, not
proven LLM-token savings or action authority. The native Windows source now also supports one
explicit, host-approved local-preview `index` action using a
distinct one-use grant. It has **no native cursor**, and installed
runtime support is NOT_EXECUTED. This is not public-site browser
automation, Code Mode page access, or an authorized chat service
transport.
The opt-in `lightpanda.review` capability adds one host-admitted
read-only target check, re-reading the current preview and validating
its private node details. It never clicks, fills, exposes node IDs,
or authorizes an action; installed Rust and Code Mode reject it.
The local-preview origin is pinned to port 1425.
The fixed **offline** Lightpanda fixture now has an operator-confirmed
desktop **source implementation** for a checkbox click or search-input fill.
The trusted Rust host privately reviews the actual CDP node and document,
reserves and seals the same app-local PromptOutbox file, consumes one native
target grant, performs one CDP operation and reads the fixture state again.
An exact `VERIFIED` row/result digest is independently checked on disk; an
ambiguous operation remains `RECONCILE_REQUIRED` and is never blindly retried.
The desktop Browser Activity panel exposes these fixed tests only.
The Node gateway's separate `lazyprompting/browserAction` RPC is
private native-bootstrap transport, **not** a new public MCP capability.
This complete source path has **not** passed Windows/Cargo, installed
Lightpanda, native CDP or independent QA validation; do not infer installed
browser usability. The indexed JavaScript adapter remains read-only and
Code Mode/Agent V2 still cannot operate a browser.

**Outbox boundary:** Codex goal tasks and ordinary chat service workspaces
are independent actors with separate outboxes. The Codex runner
rejects cross-surface task-file records; a deliberately shared
future workflow requires separate native binding and admission. A post-dispatch unknown result deliberately
holds further actions pending independent reconciliation. This is not a
public-site AI browser, and it does not automate consumer chat. See
[prompt outbox ownership](docs/architecture/prompt-outbox-and-observation.md).
See [AI browser efficiency gate](docs/architecture/desktop-multi-browser-product.md).

## Code Mode–first source direction

The selected direction is code-based composition with the original four MCP
tools kept as the compatibility facade. A confined Acorn-based source
interpreter exposes `code_mode.catalog` and `code_mode.execute`; generated
code can query capability metadata, invoke only `supervisor.status` and
`supervisor.evaluate`, read an **approved, owner-leased native Codex V1
status** via `tools.goal.status()`, examine a sanitized task report or
host-correlated turn receipt, and inspect an owned Agent V2 source-only
status. With the same pre-existing V2 lease and optional `effectPolicy:true`,
`tools.agent.effect_policy()` reads four **denied** native decisions
(start/observe/cancel/reconcileReserved), not an execution grant.
A configured checkpoint offers a bounded recovery summary.
Installed native MCP capability names/effect classes can also be discovered
through `tools.capabilities.native({query,limit})` inside Code Mode, but that
metadata never grants an effectful operation. `tools.repo.status()` is a
read-only Git count projection bound to a separately approved **Agent V2**
scope (not the legacy Codex V1 approval marker).
The first native effect broker action is a single terminal
`tools.handoff.prepare({goal,acceptance,...})` under a pre-owned
`handoffWorkspaceId`. It puts a manual draft in the existing native inbox,
returns only a fingerprint, and never sends a chat service message.
With the same pre-owned workspace lease, `tools.handoff.reconcile()`
can inspect the canonical native pending inbox (fingerprint/status only)
before a manual retry decision. `tools.handoff.continue({previousFingerprint,
reply,nextStep?})` can now atomically replace **only** the matching
pending draft using client-supplied, unverified reply text. The desktop's
operator-pasted reply uses that same native inbox; both paths require
manual review and neither can retrieve or verify a chat service answer. Its `SESSION_MEMORY` status is **not**
durable across desktop restarts; `EMPTY_UNVERIFIED` never proves a
previous effect did not occur.
An authenticated Codex MCP client can now use the **read-only**
`tools.handoff.review({previousFingerprint,context,assessment})`
Code Mode builtin to check its proposed answer to an operator-pasted
chat service reply against the **current native pending draft**. Accepted
candidates are marked `REVIEW_CANDIDATE` and require human review;
they are not new drafts, verified chat service turns, or permission grants.
If review and terminal `handoff.continue` share one Code Mode program,
the nextStep must equal the validated candidate exactly. A stale or
unbound fingerprint, denied review, oversize recommendation, or native
goal STOP blocks the review/effect. The original native inbox, four
public MCP tools and manual `Send once` rules are unchanged.

Contextual review now requires an advisory quality rubric from the Codex
client: per-acceptance coverage and CRITICAL/MAJOR/MINOR materiality
across goal, technical quality, evidence and continuity. These results
are **not independent source/QA verification** or operator approval.
In a reviewed same-program continuation, **both** the original pasted
reply and the validated nextStep must match before native staging;
the existing 3000-byte reply and 800-byte nextStep limits apply.
A missing reply, critical issue, cosmetic-only revision or unverifiable
goal evidence cannot authorize blind chat service continuation.
The source has no unattended consumer chat transport.

With an explicit operator-reviewed next step, the native follow-up draft
now relies on the **same existing chat history** rather than sending the
earlier prompt and full pasted reply back into that chat. With no reviewed
step, it requests clarification with a labelled short excerpt. The
desktop performs only input preflight; Rust formats the actual draft.
Repeated context entries no longer create a false incomplete-context
HOLD, while genuinely omitted material still does. These are source
changes with no measured token or Windows runtime result.

A selected supporting tab's **HTTPS origin only** remains readable via
`tools.workspace.location()` under the pre-existing workspace lease. It returns one bounded
structured result instead of sending intermediate tool outputs into the model
context. This is **source-only** until current-revision npm, Rust, packaging
and installed security checks execute. Code Mode cannot navigate, inspect page contents, read chat service conversations,
write files, dispatch workers or automate consumer chat website.
A native manual draft is not an authenticated chat service turn.
See [Code Mode runtime](docs/architecture/code-mode-runtime.md).

## Evidence and readiness

The [Windows localtest plan](docs/validation/windows-localtest-scenarios-2026-11-19.md) covers 25 scenarios across gates A–D. The [active checkpoint](docs/operations/current-state.md) records which scenarios ran and the exact source tested.

Recorded Windows work includes installed WebView2/browser control checks, packaged/authenticated gateway checks, scoped Lightpanda tests, and distinct Codex turns and worktree verification. These were performed on earlier recorded source/builds; they are **not** rerun or re-certified by repository cleanup. Full installed ten-slot interactive acceptance, actual operator-dialog approvals in all combined paths, background chat-host probe behavior, recovery gaps and production packaging remain explicitly bounded by the active checkpoint.

Experimental host Chat/Work arithmetic probing via a custom MCP plugin is documented separately in [MCP usage](mcp/README.md). It does not authorize chat website scraping or provide a production continuation transport.

## Repository development

Use Node.js **22.16.0** as the development baseline (`.node-version`); root and desktop each have an independent npm lockfile. Packaged Windows gateway staging requires a separately checksum-verified **Node 24.14.1 win-x64** binary and license, not the development Node executable. See [toolchain](toolchain.json) and [desktop packaging](apps/desktop/README.md).

```bash
npm run test:repository       # deterministic repository contract checks only
npm ci                         # optional root dependency installation for local engineering
npm ci --prefix apps/desktop   # separate desktop dependency closure
npm run preflight:targeted   # optional 13-script focused Node source checks; NOT local acceptance
npm run preflight:localtest     # manual Windows source/native preflight; not a release gate
npm run test:gateway-stage-verify # fixture-only test of the staging checksum checker
# AFTER the Windows gateway is explicitly staged from the official pinned Node binary/license:
npm run preflight:gateway-stage  # read-only package-input checksum/parity gate, NOT a build
```

No command above is evidence of a successful run until it has actually been executed on the target revision. A historical manual Windows Actions workflow is present, but **do not dispatch GitHub Actions/cloud CI as a substitute for local-PC validation** under the current project policy. Use the [Windows localtest scenarios](docs/validation/windows-localtest-scenarios-2026-11-19.md) on an explicitly selected, real Windows PC agent with an exact pinned `Local` SHA. The [Windows gate reference](docs/validation/localtest-readiness.md) separates source preflight, staged NSIS/installed MCP acceptance, and the still-unsupported unattended chat website transport.

## Navigation and policy

- [Documentation router](docs/README.md) — architecture, governance, operations and verification domains.
- [Stable project context](CONTEXT.md) — product decisions, not a rolling progress log.
- [Shared agent policy](AGENTS.md) and [GitHub rules](GITHUB_RULES.md) — canonical [AgentSkill](https://github.com/OpenITStudios/AgentSkill) governance; [local profile](.agent-standard/profile.json) and [project policy](.agent-standard/project-policy.md) preserve LazyPrompting-specific branch, transport, security and evidence restrictions.
- [Current checkpoint](docs/operations/current-state.md) — sole active continuation owner.
- [MCP architecture](mcp/ARCHITECTURE.md), [universal chat-first product contract](docs/architecture/extension-workflow.md) and [system contract](docs/architecture/system-contract.md) — roles, trust and implementation boundaries.

Source work and runtime readiness must be reported separately.

## Preventive Chat Rollover — source-only operator control (20 November 2026)

The existing shared WebView2 profile already supports source-approved
extensions in tightly scoped opt-in modes. However the third-party
The external Usage Meter reads undocumented internal provider endpoints,
session tokens and response streams. It is **not** bundled, installed,
polled, licensed for redistribution here or treated as a verified
conversation capacity signal.

The desktop Work panel now offers a small per-bookmarked-chat rollover
control. An operator may enter an **external unverified estimate** of
chat tokens; 1M or higher gives a voluntary long-chat advisory only,
never a fabricated percentage or automatic send block. A confirmed
maximum-length warning can be marked **Chat full**. The existing
Windows-local `chat-bookmarks` record persists the confirmed chat's
digest across a new saved bookmark; the native `operator_send_once`
path rechecks it before reservation and atomically with queuing a UI
action, so a marked-full chat cannot be sent to through that native
control. The operator may still interact with chat website manually;
this is not a site-wide or authenticated server block.

A one-click **Copy recovery request for Codex** prepares a data-only
request that asks Codex to recover the original approved goal and
canonical project checkpoint before drafting the next ordinary chat service
opening. It does not fabricate the original chat response, move
bookmarks or automatically create or send a new chat. The user manually
starts a new non-temporary chat service conversation, reviews/sends the
Codex-generated bootstrap and saves its exact new URL. The original
PromptOutbox and existing manual recovery still hold unknown sends;
switching chats does not imply resolution or new permissions.

All functionality above is **SOURCE_COMMITTED / TEST_AUTHORED_NOT_RUN**,
not an installed Windows/WebView2 test, live chat service transport,
independently measured token estimate, usage reduction or automatically
detected thread exhaustion.

## Online chat service prompting (operator-controlled)

WebView2 already opens real online chat service sessions. One operator
may use `Send once` for a reviewed draft **only after saving the
exact existing ordinary** `https://chatgpt.com/c/<uuid>` conversation
link in that workspace. Rust rejects a missing/foreign/homepage/
temporary-chat target and the queued page action rechecks the full
saved URL to prevent accidental cross-chat delivery. The user must
still review the actual conversation and supply the response for
continuation. This does not enable AI to extract chat service answers
or automate unattended consumer Web prompting.

A repository-scoped first prompt must provide the full GitHub URL, work
instruction and goal; the existing native manual draft now prints the
repository link and checks the work instruction. Subsequent replies may be
reviewed against the locked goal through the source-only
[conversation reasoning contract](docs/architecture/prompt-only-supervisor.md#goal-aware-conversation-reply--source-contract-20-november-2026).
Codex's semantic review callback is **not connected** to an installed runtime:
all suggestions are still drafts requiring operator review and the existing
native permission/replay controls.

## Efficient chat service status monitoring

The in-app, **control-only** watch now uses adaptive checks instead
of a permanent six-second interval. With no watched conversation,
there is no active timer. A waiting chat starts with a three-second
check and backs off as far as 30 seconds; ongoing generation also
backs off, one native read at a time. Hidden desktop views pause.
The watch stops after at most 15 minutes or when the UI suggests
completion, error or uncertainty. It never calls a model, reads
the response body or automatically submits the next prompt.
The source is committed; installed Windows CPU/RAM and browser
acceptance remain unverified.

## Durable operator prompt replay protection

The operator-only chat service `Send once` path now reserves its
exact workspace, saved ordinary conversation and reviewed
prompt **before** asking WebView2 to perform the one-shot UI
action. The original app-local `PromptOutbox` holds only
digests and an opaque attempt ID (no chat URL or prompt text).
A second attempt of the same combination is rejected across
desktop restarts. Each durable record remains
`ATTEMPT_UNVERIFIED`: it does not prove chat service delivery,
response completion or QA. Distinct operator-reviewed followups
still use the existing manual continuation and permissions.
Native/Windows integration tests were not run for this source.

## Manually reviewed chat service follow-ups and recovery

A pending explicit `Send once` attempt now blocks another
prompt in the same workspace until operator review. When the
operator pastes the reply and chooses **Prepare next draft**,
the native host checks the exact existing chat and original
draft hash, records `REVIEWED_UNVERIFIED` in the original
app-local PromptOutbox, then replaces the native draft.
A different operator-reviewed follow-up (including identical
literal text in a later turn) can then be sent through the
same explicit user action. Neither UI hint nor model text
claims that a chat service reply was authenticated.

After desktop restart, session-memory drafts cannot be
recreated from UI hints. A **I reviewed this chat**
action in Browser Activity requires an actual native
operator confirmation and current saved chat to release
one held attempt without reading response text or sending
another prompt. Ambiguous records and stale file locks
remain held pending safe reconciliation. This is
SOURCE_COMMITTED/TEST_AUTHORED_NOT_RUN, not live Windows
or full consumer chat automation acceptance.

## Safe recovery from an interrupted outbox write

The existing app-local `PromptOutbox` now records its
own process identity and a random token inside the
exclusive lock directory. If a gateway crashes, the
Browser Activity panel has an opt-in
**Recover interrupted outbox lock** action. Native
Windows operator confirmation is required, and the
previous lock holder must be demonstrably dead.
Unidentified or live owners are never auto-cleared.

This repairs only a stale filesystem lock: existing
pending chat service sends, approvals, manual review holds
and STOP conditions remain in force. There is no
automatic retry or response extraction. The change
is source-only; Windows/Node/actual crash recovery
acceptance has not been executed on this revision.

## Clear operator send status

Browser Activity can now show whether a manual `Send once`
attempt needs review, has no pending attempt, or requires
reconciliation. The native read-only status contains no chat
URL, prompt/response text or internal hash. It is refreshed
only when the operator opens Activity or completes an
explicit action, with a separate **Refresh send status**
button; it adds no model polling cost. The review control is
shown only for exactly one pending attempt and is labeled
**I reviewed this chat**. It does not confirm that chat service
delivered or answered a message.

The original `PromptOutbox` now reports a busy concurrent
writer as `OUTBOX_LOCK_BUSY` without replay. Source tests
separate legitimate repeated reviewed history from two
conflicting unresolved attempts. Latest Windows/native
acceptance is still NOT_EXECUTED.

## Official chat service transport distinctions

The official Workspace Agents API now supports beta **run status**
reads (including terminal completed/failed states) for
published, authorized Workspace Agents. The endpoint does **not**
return the run's final answer text and is not an API for the
existing ordinary consumer chat conversation. The separate
Responses/Conversations API can return output from its own
API conversation, but that would be a provider/product switch
with separate credentials, usage and billing. Neither option
is automatically enabled.

LazyPrompting's capability gate explicitly rejects those
products as substitutes for an arbitrary existing chat service
`/c/<uuid>` session. Supported ongoing behavior remains
operator-reviewed response intake and a consented next prompt.
See https://developers.openai.com/workspace-agents/trigger-runs
and https://developers.openai.com/api/docs/guides/conversation-state

## Codex subscription authentication

LazyPrompting runs model work through the pinned Codex App Server signed in
with the provider account. The transport checks the account before any model turn and
requires provider account login. Operator-reviewed ordinary chat service handoffs remain
manual.
