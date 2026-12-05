# Extension Workflow — Product Contract

**Authority:** operator correction, 19 November 2026. **Stage:** selected product goal; automated Extension workflow not available. **Development branch:** `Local`. This document owns the Extension workflow and product goal. Composer, monitor, workflow and bridge describe responsibilities inside the one Extension; native host-owned admission, orchestration, durable state, permission and STOP remain separate responsibilities of the existing host. [Universal Agent Orchestrator](universal-agent-orchestrator.md) owns optional execution-worker contracts, and [MCP architecture](../../mcp/ARCHITECTURE.md) owns the installed surfaces.

## Non-negotiable outcome

LazyPrompting is a Windows app with **ten browser workspaces**, each for an ordinary, persistent chat. The operator sets the goal and when to stop. In the selected workspace, LazyPrompting submits a prompt, waits for the selected chat service to finish answering, interprets the answer in context, and submits the next relevant prompt in the same chat. The loop ends when the goal is reached or the operator's stop condition is met.

Project context is recovered from the project's existing GitHub records using the documented continuation procedure. Keep the prompts tied to the selected chat, project and goal. The product uses the signed-in chat website chat without a paid model API. The steps below describe the available manual workflow and transport limits until the browser loop is available.

**Universality means compatible clients and optional approved planning/worker adapters — not replacing the selected chat service with another model.** Codex, OpenCode, Claude Code, Gemini CLI or editors can act as clients only when their actual MCP integration is installed and verified. Acting as an MCP client is *not* evidence that a provider can execute `AgentBackend` jobs or control consumer chat sessions.

### Operator correction — 3 December 2026: unattended MCP/Code Mode-first target

Once the installation and goal scope are explicitly authorized, the normal job must require zero interactive steps. MCP is the client-facing interface; Code Mode composes bounded approved capabilities; native Rust owns identity, admission, workspace selection, connection, reconciliation and STOP. No clipboard pairing, manual tab attach, per-turn copy/paste or routine UI confirmation is part of target acceptance. Tauri provides optional manual control, monitoring, configuration and emergency STOP through the same native core, not a required workflow. MCP-first is not MCP-only. Both surfaces use identical host admission, workspace ownership, recovery and STOP rules. Existing manual handoff is a transitional capability, not proof of the target.

This does not authorize installation, account login, consent bypass, automatic scope expansion or unsupported consumer chat transport. Missing authorization, identity or verified delivery is a bounded hold, not a request to invent success or silently fall back to another engine. The historical Gate 0 assessment applies to unattended live consumer transport only; local extension development and explicit operator handoff are separate. The current Code Mode catalog is confined; its future composition must reuse existing native owners rather than adding a parallel executor.

The following dated source increments retain their original implementation context, including legacy WebView2 and earlier transport descriptions. They are not current deployment instructions; the active role/flow below and [current state](../operations/current-state.md) supersede them.

## Adaptive Extension prompting — source design, 20 November 2026

The canonical [Prompting Contract v1](prompt-only-supervisor.md#extension-prompting-contract-v1--normative-source-design-20-november-2026)
uses the existing Node prompt supervisor, context projection and native
manual handoff formatter. The structure is goal → unfinished step →
relevant context/acceptance → evidence/output → STOP. Optional task and
depth settings change presentation only. Deterministic checks replace
an extra model-based prompt checker, and repeated identical constraints
are omitted while unique facts remain. The actual handoff stays
`DRAFT_ONLY`; this adds no MCP tool, UI, scheduler, credential access,
consumer chat send or automatic continuation. Source fixtures are
authored but have not been run on the user PC; benefits are unmeasured.

## Two-way contextual prompting — source contract, 20 November 2026

The [conversation reply contract](prompt-only-supervisor.md#goal-aware-conversation-reply--source-contract-20-november-2026)
requires a literal repository URL, work instruction and goal on the
first repo turn. It then provides a bounded one-shot semantic brief for
Codex, grounded in the exact operator-pasted chat response and
approved decisions. Typed review candidates may answer, request a
specific revision, accept a design-only direction, request proof of a
claimed commit or hold. They cannot approve writes, automatically
send a selected chat service message, or declare independent QA PASS.

The current installed-native manual draft/nextStep path is reused;
the reasoner callback and automatic chat reply transport remain
unbound. The source contract does not turn a client-side response,
reply fingerprint or model assessment into a verified host receipt.

### Conversation reasoning source refinements

The semantic brief now binds the supplied session/turn/revision as well
as the exact reply text. If the full response exceeds a bounded one-shot
brief, it fails closed and asks for complete operator review rather than
pretending to understand a silent excerpt. Mixed claim/question/blocker
responses receive stricter evidence holds. A design-fit assessment remains
a candidate, not a user approval to implement. The manual desktop
continuation with no approved next step requests clarification.
These safeguards do not connect Codex App Server to a consumer chat
conversation; that requires the separate native admission/receipt gate.

### Existing Codex Code Mode composition for manual follow-ups

The source integration can reuse the authenticated native Code Mode
lease after a first manual draft is pending. An existing Codex client
can interpret a user-pasted reply, supply a structured model assessment,
and call the read-only `handoff.review` builtin. If valid, the
same Code Mode program may stage **exactly that candidate** via the
original `handoff.continue` terminal effect. Native/outbox/STOP and
human send/review still control the result.

This is not a new Codex App Server session, native agent, source
writer or consumer chat browser output transport. It cannot verify
that the pasted text was sent by the selected chat service or that a model proposal is
correct. Full actual-runtime and real-model testing remain deferred.

### Decision-quality contract and human-review boundary

The existing Codex-facing semantic proposal now includes an advisory
six-dimension quality rubric and per-criterion coverage, keeping
critical blockers, material revision requests and cosmetic polish
separate. The bounded context projection labels superseded decisions
and reported progress notes; missing context cannot be treated as
verified completion. The pure generic prompt fallback cannot continue
a selected chat service goal without the actual reply and assessment.

The already admitted Code Mode `handoff.review` only validates a model
suggestion as a read-only candidate, tying its reviewed reply and next
instruction to the same pending native manual draft. Host-projected
goal ID/revision (when provided) must agree, but the compact status
does not authenticate the full goal text. Only a separately authorized
native action can stage the reviewed manual draft; no consumer-Web
send/observation or user-PC Codex execution has been proven.

## Conservative Compact History (single Companion source increment)

Only the existing signed-in WebView2 Companion extension receives an
opt-in per-chat rendering hint. Structural turn selectors identify
currently mounted elements (not a full selected chat service transcript), and an
`content-visibility:auto` class is applied only to older eligible turns
with a measured intrinsic-size fallback in bounded 48-turn
read-then-write batches. A pending batch schedules one trailing
continuation, not an interval-based background poll. Eight newest loaded turns,
streaming updates, focused controls and selected text stay normal.
The extension does not virtualize or detach React-owned nodes, trap
scrolling, intercept provider APIs, allocate an output cache or use an
additional extension. Disabling or switching chat restores all its
own styles. More than 3,000 loaded turns or missing CSS support
fail closed. The existing native WebView2 memory sampler can support
operator-initiated **profile-level** comparison, not a verified per-chat
memory saved percentage. The mode remains off by default until
actual Windows scroll/input/DOM and memory data supports using it.

## Unified Extension — source-only browser increment

The pre-existing operator composer MV3 bundle is the **single** source-owned
Companion extension; no separate Scroll/Threadmark/Usage Meter installation.
The bundled, originally authored source supports only structural navigation
of loaded chat turn markers, locally stored *operator-written* notes, an
explicit browser-native copy of selected text, export of those notes only,
and manual review of a user-pasted HTTPS URL. No automated source claim
verification, transcript export, full-chat scraping, prompt send,
independent browser service or background account polling is added.

The extension toolbar is display/navigation only. The native bookmark
owner is still canonical for reported token count and operator FULL status,
including restart durability and exact URL guard. `1,000,000` reported
tokens is a suggested checkpoint reminder, **not** a thread-length limit;
estimates up to 100 million tokens are accepted as user-reported data.
Browser "N shown" refers only to currently mounted chat turn nodes.
The native-leased `workspace_chat.rollover_status` MCP capability gives
Codex a read-only `URL_BOUND_ONLY` status and operator estimate, with
no transcript, permission to send, or chat result verification.
The existing top-level four MCP tool names are unchanged.

This source remains opt-in through the original byte-verified WebView2
extension loader. Third-party code is not copied; true automatic token
measurement through a documented, permitted source is still unavailable.

## Post-rollover Delete Previous Chat — source-only behavior

Native bookmarks retain **one pending previous chat URL** only after
an operator-prepared rollover followed by saving a different ordinary
chat URL in the same workspace. Simply changing a bookmark must
not create a deletion candidate. Mark Full implicitly prepares rollover
and blocks native Send once; the proactive **Prepare New Chat +
copy Codex request** action combines intent and handoff preparation
into one operator click. Native admission must succeed before the
copyable request is generated. Preparation can be cancelled before the
switch. This is an
operator-controlled local reference, not an automatically detected
selected chat service deletion candidate. An unresolved previous-chat cleanup
holds another switch or local bookmark removal. Saving Chat B after
Chat A checks the existing canonical PromptOutbox for unresolved
workspace effects, and checks the native session-memory handoff draft
under a fail-closed nonblocking mutex. Any unresolved effect, pending
draft or unavailable draft lock blocks rebinding. The displayed
protected chat URL is rechecked after preflight so an intervening
navigation cannot save a stale URL.

The optional cleanup review checks Chat B's exact current URL and
the stored Chat A target, verifies the outbox snapshot again and
requires native operator confirmation that the GitHub checkpoint,
important decisions, remaining work and new chat have been
independently reviewed. That confirmation is an operator attestation,
not a GitHub-source verification receipt. The Work UI derives a single step from existing native bookmark,
outbox and manual draft projections; it has no separate durable state.
It can open Chat A in the existing supporting-tab host without replacing
the protected Chat B. The open operation now reports real tab-controller
acceptance; a failure leaves the reviewed URL available for manual
copy. The user manually deletes Chat A through the chat interface,
then explicitly confirms the local deletion report. The initial OS
review persists a receipt for the **exact old/new URL pair** inside the
existing bookmark; a reported deletion without that review is denied.
Old records default to unreviewed. These checks are operator attestations,
not independent GitHub or selected chat service server verification. Failures do
not create success status or replay attempts. Choosing Keep simply
dismisses the local reminder without any provider account effect.
After a reported deletion, the local review tab is closed only when
the native active-tab registry and current chat URL still identify
that review tab. A reused or navigated tab is not silently closed.
No private API, background bulk cleanup, or automatic deletion
is authorized.

## Preventive rollover from operator-reported chat length — source increment

The optional local token estimate in the existing desktop Work view is
**operator-reported**, not read from the selected chat service. Above 1,000,000 estimated
tokens it displays a voluntary long-chat advisory; context-window
figures are **not** the documented maximum thread length and never
authorize automatic switching. An operator-confirmed maximum-length
warning records a digest of that bookmarked chat URL in the same
native local bookmark record. The exact saved URL is rechecked before
each operator `Send once` attempt and again under its native
bookmark lock at UI enqueue time. A confirmed-full chat is held.
An ordinary New Chat stays manual; after a Codex-prepared recovery
prompt is reviewed and sent, the operator explicitly saves its new
conversation URL. The original goal, STOP and unresolved outbox
effects are not silently migrated, deleted or reauthorized.

This source change does not install Usage Meter, use undocumented
selected chat service endpoints, read a transcript, support automatic new-chat
creation, or verify any actual chat size. The existing Codex reasoner
and canonical project checkpoint remain the recovery owners.

## Operator-approved Goal Contract foundation — 20 November 2026

**Source-only, not installed behavior.** A new bounded canonical Goal Contract
is proposed by a planner but becomes persistent only after an authenticated
native-host callback attests operator approval of the exact goal ID, workspace,
repository, branch, pinned source SHA, revision and content digest. The digest
protects cross-file matching; it is not an authorization token or signature.
The existing per-goal `CheckpointStore` owns the approved contract and revision
history, and the existing `WorkspaceRegistry` holds only the binding
(`goalId`, `goalHash`, `goalRevision`, `contextRevision`). The original standalone source-only checkpoint/registry bridge requires
independently authenticated host callbacks and separate checkpoint paths.
The 20 November native increment now adds `workspace_goal.prepare/status`
to the installed Rust MCP *source*, backed by a private authenticated
Node gateway route and the existing per-workspace checkpoint owner.
It does not connect the source-only `WorkspaceRegistry.bindApprovedGoal`,
prove GitHub HEAD, or create/verify a real chat conversation.

New approval begins `PAUSED / chatState=UNBOUND / transportApproved=false`.
The existing resume transition rejects a new approved-goal checkpoint while
ordinary selected chat service identity is unverified. The workspace binding is also paused,
requires a fresh native approval and a no-pending-effects snapshot across all
existing PromptOutbox action families, and increments context revision. There
is **no cross-file atomic transaction**: a partial checkpoint/registry update
remains held until the native host independently reconciles it. Untrusted
model text or a source digest alone cannot activate or revise a goal. Revisions
are restricted to an unbound, paused, quiescent goal with the same repository,
branch and identity; changed scope requires new operator review.

`assessGoalGuardian` checks goal/revision/workspace/turn/source identity and
the exact approved next-action vocabulary on **trusted** feedback. It returns
only read-only `IN_SCOPE_CANDIDATE`, `DONE_CANDIDATE`, or review holds.
Exact action matching does not prove semantic correctness; neither worker
feedback nor a repository commit proves chat answer delivery or independent
QA. The existing trusted review/reconciliation composition uses this guard
when an approved-goal checkpoint exists, but never grants next-prompt authority.
The older Codex V1/legacy checkpoint flow is unchanged.

**Not implemented:** native entrypoint that attests/creates contracts, reliable
consumer chat New Chat/final response binding, runtime support for 10
independent approved-goal checkpoint instances, installed Windows behavior, or
unattended continuation. The manual handoff remains the only permitted chat
path. The new synthetic source fixtures are `TEST_AUTHORED_NOT_RUN`;
exact-HEAD Windows/Cargo/installed selected chat service acceptance is `NOT_EXECUTED`.
See [acceptance gates](../validation/extension-acceptance.md).

## Context reuse and event-driven Guardian — source correction, 20 November 2026

The existing source-only `createVerifiedGoalRuntime` composition now offers
`continuationStatus({workspaceId,knownStateKey?})`. It holds the existing
scheduler lease, reads the original `CheckpointStore` and `WorkspaceRegistry`
once, checks exact goal/workspace/revision/source identity and returns a
**bounded status fingerprint**, phase, checkpoint/context revisions, and one
blocker/next-evidence reason. It never returns a transcript, objective, raw
checkpoint, operator credential or claim of source QA. Supplying a previously
returned `stateKey` yields `trackedStateUnchanged:true` only for the
**locally tracked checkpoint/registry facts**. It is **not** proof that GitHub,
the chat conversation, or external evidence has not changed. A fingerprint
is a presentation hint, not authentication, an approval or a reason to skip
source/receipt verification before effects.

`guardianReview` now avoids worker/GitHub/QA provider calls when its
preconditions hold but **no host-supplied receipt event** is provided. In
that case it reports `VERIFIED_RECEIPT_EVENT_REQUIRED` and holds; when an
event is supplied, the existing trusted review still validates identity,
evidence and independently admitted decisions. It may not trust a
caller-supplied receipt as proof or cache an unverified review. The Guardian
also recognizes the canonical supervisor action `CONTINUE` separately
from the worker's domain-specific `nextAction.action`, while requiring
that exact next action to appear in the approved Goal Contract.

This changes **only the existing source-only host composition**.
There is no new scheduler, state owner, UI, public MCP capability, native
transport or enabled consumer chat continuation. The installed
`workspace_goal.status` and Code Mode metadata path remain unchanged;
linking authenticated selected chat service identity and source HEAD is still a separate
blocked admission gate. The synthetic regression is in
`test:verified-goal-runtime` and `test:goal-contract-guardian`.
Windows/native/provider acceptance: `NOT_EXECUTED`.

## Native Goal Contract intake and Code Mode health — 20 November 2026

`workspace_goal.prepare` accepts a bounded natural-language objective,
explicit acceptance, allowed actions, limits, repository/branch and a
**client-reported** 40-character commit. The exact proposal is normalized
by `src/supervisor/goal-contract.mjs`; native Rust generates the goal ID
and displays the canonical scope in one blocking OS Yes/No review.
No approval flag is accepted from Codex. Only the authenticated Rust
host's exact approval packet is accepted by the private gateway
`lazyprompting/workspaceGoal` commit handler. A declined or busy dialog
does not create a goal. One approved, immutable initial goal is stored per
workspace by the existing `CheckpointStore`; a second intake for the
same workspace is denied rather than overwriting the original.
The shared `PromptOutbox` rejects pending effects before approval/commit.
No new scheduler, durable ledger, interface panel or browser process.

`workspace_goal.status` reads the existing per-workspace checkpoint
and returns only identity/revision, phase, pending/reconciliation flags
and explicit denial of selected chat service/QA proof. It never returns raw goal text,
tokens or prompt history. `code_mode.execute` may bind this sanitized
status using a **pre-existing native workspace lease** and optional
`goalWorkspaceId`; generated code calls
`tools.workspace_goal.status()` with no arguments. The same lease and
unchanged status are checked after Code Mode runs. One short composition
can combine it with existing read-only supervisor status.

**Deliberate limits:** The new path begins `PAUSED / UNBOUND`, with
`sourceVerified:false`, `chatTurnVerified:false` and
`nextPromptAllowed:false`. It does **not** register an independently
verified source binding in `WorkspaceRegistry`, replace Codex V1
`goal_run.*`, connect the optional chat-hosted `chat_goal.*`,
attest an ordinary selected chat service New Chat/final turn, or enable automatic
continuation. A source SHA string and a user approval are not QA or
GitHub provenance. The installed Windows/runtime and provider token
efficiency evidence is `NOT_EXECUTED`.

## Modular goal-bound plugin source boundary — 19 November 2026

The new `src/mcp/chat-goal/` is a **source-only transport adapter**, not a live bridge from Codex to the selected chat service. Its input/receipt contracts and host-injected `bridge.mjs` prevent model text from selecting a workspace, asserting approval, marking QA verified or directly creating prompts. The chat-hosted widget may use MCP Apps `ui/message` only after the **existing Rust host** authenticates the caller and atomically reserves a single follow-up. A `sendMessage` acceptance is just the host UI request result, not a final authenticated chat response. Unknown delivery is held without replay.

Role separation is explicit: Codex V1 remains the approved coding worker, native Tauri/Rust remains the scope/STOP authority, existing `PromptOutbox` and checkpoints remain durable owners, and this plugin only transports and reports untrusted model progress. `DONE_PROPOSED` never means DONE. No OAuth server, production plugin endpoint, native callback, source-verifying Codex callback or multi-workspace automatic loop has been implemented; do not promote this module to live selected chat service transport. The existing four-tool installed MCP facade is preserved. The separate synthetic arithmetic probe was later retired; historical evidence remains at the [pre-retirement revision](https://github.com/OpenITStudios/LazyPrompting/blob/19302b15366dd5cfbf3772abbc5f02592264fb60/mcp/README.md#host-probe). Validation is authored in `tests/chat-goal-bridge.test.mjs` and wired to the manual source preflight, not run here.

## Compact host plugin → Codex review proposal — 19 November 2026

The existing `goal.report` tool accepts a concise optional
`nextAction` with CONTINUE and derives one
`CHATGPT_CODEX_REVIEW_PROPOSAL` from the untrusted report plus
native-bound workspace/goal/chat/epoch. Raw transcripts, report
receipts, access tokens, Codex run IDs and account identifiers are
not included. The source-only bridge passes this proposal to its
injected host callback without invoking Codex, creating authority,
claiming QA or releasing the PromptOutbox. Native one-time report
receipt matching, approved Codex run mapping and trustworthy final
chat result correlation remain independent blocked gates.

## Native read-only packet validation — 19 November 2026

A Rust-private source-only receiver now verifies the structured
`CHATGPT_CODEX_REVIEW_PROPOSAL` against the already owned
Codex V1 read-only source approval, pinned clean SHA, saved/live
ordinary chat URL and trusted host epoch. It checks the
cross-language canonical fingerprint, then projects only an
untrusted review candidate. No model-supplied report field
can authorize worker execution. This receiver has no active
OAuth/native plugin caller and does **not** prove a selected chat service
account, in-chat final answer, one-use receipt or safe STOP
effect transaction. A successful source match is review data,
not permission to dispatch Codex.

## Plugin read-only progress query — 19 November 2026

The hosted plugin source now defines `goal.status`: no model-controlled
workspace or run parameters, one independently authenticated
and native-admitted read, and a bounded data-only response
without a widget re-render. Its Codex V1 state is an *existing native*
progress projection; neither running state nor source completion
is evidence of chat delivery, independent QA or operator
permission to execute. An unbound chat or absent trusted host
callback returns a hold, not an invented status. The separate
installed desktop MCP facade keeps its original four tools.

## Exact roles and owners

| Role | Responsibility / owner | Forbidden assumption |
| --- | --- | --- |
| Operator | Selects goal, repo/branch, acceptable outputs, account, budget and consent | No model may silently broaden permission |
| AI client / front door | Any admitted MCP-capable process invokes the **same four** installed Rust MCP tools | MCP initialize, client name and model text are not credentials |
| Host authority | Tauri/Rust authenticates the process, holds workspace leases, grants, STOP and approvals | Node gateway or renderer cannot issue their own grants |
| Deterministic supervisor | Existing `src/supervisor/`, `src/prompt/`, `src/runtime/` decides WAIT/VERIFY/PAUSE/STOP/DONE, owns outbox/checkpoint | Do not add parallel session stores or duplicate scheduler authority |
| Optional planner | A versioned, host-approved reasoning provider proposes bounded next steps | Proposal is never dispatch authorization or proof |
| Optional task worker | Exact approved `AgentBackend` provider runs engineering tasks through supported APIs/CLI | A provider is not automatically the chat conversational worker |
| chat conversation | **Ordinary persistent chat** in official Helium (target), with user-owned account/session; legacy embedded views remain compatibility | Browser tab, URL, app plugin and selected chat service final response are not interchangeable receipts |
| Evidence and QA | Independent GitHub/source/verification receipts with pinned SHA and actual test evidence | A quiet web page, commit message, or AI answer is not QA or DONE |
| selected chat service in-thread app/plugin (optional) | User-initiated tool invocation and `ui/message` only inside the conversation that actually hosts the app, when capability exists | Cannot create, bind, read or command arbitrary other chats |

Existing signed-in Codex `goal_run.*` is a **separate coding/worktree feature** and remains compatible; it does not become `chat_goal.*`. The V2 Codex/OpenCode source adapters are **not executed**. Helium owns its browser profile and tabs; WebView2 remains the shell renderer and still-used legacy workspace views. Lightpanda is retired from active source. No shared provider identity is inferred.

## End-to-end flow: safe, usable now versus future gates

1. **Goal intake.** Operator chooses a workspace, repository and branch, explicit acceptance, action scope, time/turn budget and STOP conditions. Host pins goal identity and exact source ref. One MCP client may supply the request; no platform-specific goal grammar is assumed.
2. **Workspace attach.** The installed MCP accepts address-free workspace open. Native checks the client lease, canonical bookmark and recovery holds, requests provisioned Helium link and exact existing-tab metadata binding. It creates no chat and performs no chat navigation. A local binding/URL does not prove provider account/session/mode or execution admission. Initial bookmark registration is operator-confirmed; replacement and held-send review remain legacy-dependent.
3. **Chat work — currently manual.** Verified MCP clients can use the existing four-tool facade and Code Mode `tools.handoff.prepare` to stage one native, unverified draft in their leased workspace. The operator reviews and copies it; the retained protected legacy WebView path supports explicit Send once under its existing gates; a queued UI action does **not** prove delivery. The project reference remains client-supplied, not verified by this draft. Code Mode has no automatic selected chat service send or answer-reading capability.
4. **In-thread app option.** A user-invoked selected chat service MCP app may return structured results or request an in-thread follow-up through `ui/message`, if the host advertises support. It is **not** a remote Codex-to-any-selected chat service-thread transport, automatic plugin rebinding or final-answer callback.
5. **Evidence intake.** Use authenticated worker or app callbacks and independent GitHub/source/QA evidence. When there is no supported final selected chat service receipt, request an operator-visible checkpoint; do not infer completion from browser idle.
6. **Reconciliation.** A single canonical `PromptOutbox` reservation precedes **any permitted automated send**, followed by authenticated ACK, result identity and evidence checks. An unconfirmed side effect becomes `RECONCILE_REQUIRED`; it is never blindly replayed. Manually typed prompts are not falsely recorded as authenticated host dispatches.
7. **Continuation.** The operator explicitly pastes a reply into the same workspace; the reply remains **unverified input**, not a chat result receipt. The main-window UI can atomically advance the existing native draft by exact fingerprint. A Code Mode client may use terminal `tools.handoff.continue` only against that same pending native fingerprint and its existing lease. Both paths require manual review, never automatically infer success or send again. If context is excerpted, the operator must inspect the original chat and independent evidence. A planner may propose a next step but cannot authorize work.
8. **Completion.** `DONE` requires acceptance and applicable independent QA; otherwise `WAIT/REVIEW_REQUIRED/BLOCKED/PAUSED` with evidence. Preserve selected chat service history and the project checkpoint.
9. **Recovery.** After app/worker crash: freeze new sends, read canonical checkpoint/outbox, verify original workspace and exact chat identity where supported, and prefer **reattaching the same ordinary chat**. Initial main-window-only URL registration saves a canonical ordinary-chat link after operator confirmation and recovery checks without mounting a workspace. Legacy replacement/reopen/forget retains its existing view-dependent rules. Saved rollover diagnostics and native draft recovery are independent of the mounted view. This is navigation metadata, **not** account/session attestation; if identity, receipt or host support is missing, `PAUSED_NEEDS_USER` with a bounded recovery prompt. A new ordinary chat is only a deliberate context rollover, never a quota/crash workaround.

## Transport admission: no simulated capability promotion

| Channel | At this source baseline | Can it autonomously send prompts / read final chat answers? |
| --- | --- | --- |
| User-operated ordinary chat / Helium target and legacy WebView2 compatibility | Local metadata binding source and earlier Windows evidence; current installed mode unverified | **No external authenticated send/result channel** |
| Locally installed MCP clients → Tauri | Four-tool facade, metadata-only open/observe/release; client evidence from older Windows SHA | **No**: MCP browser access does not equal selected chat service transcript access |
| chat-hosted MCP Apps / `ui/message` | Officially documented for app-hosting conversation; historical, now-retired arithmetic probe | **Only host-supported, in-thread app-initiated follow-ups; not arbitrary other chats or unattended completion** |
| Codex App Server / future worker providers | Codex V1 had Windows acceptance at older SHA; V2 adapters source only | **No**: these are distinct agent sessions, not consumer chat |
| Companion extension / authenticated local host link | Local draft review and metadata binding source; installed behavior unverified | **No** unattended live send/result admission; explicit operator handoff and local integration are separate capabilities |
| Programmatic consumer output extraction / private endpoints / cookie replay | No permitted consumer output transport established | **Not an approved live transport** |

The consumer service [Terms of Use](https://openai.com/policies/row-terms-of-use/) restrict programmatic output extraction. The provider's [MCP Apps UI guide](https://developers.openai.com/plugins/build/chatgpt-ui) documents `ui/message` inside a hosting app, not a universal external session API. Respect per-account feature/permission differences and do not assume a host plugin remains selected for later turns.

## Universal adapter contracts — versioned, capability-driven

**Client adapter (MCP):** keep `status`, `search_capabilities`, `describe_capability`, `invoke_capability`; reuse the installed facade and process-identity lease. A Claude/Gemini/Cursor client must pass the same handshake, schema, workspace contention and STOP tests, without a name-based trust bypass.

**Planner adapter (optional):** `propose({goalFingerprint,latestVerifiedEvidence,lockedDecisions,allowedActions,budget}) → {proposedAction,reason,requiredProof}`. The result is data, not an executable command; no vendor must be installed to make deterministic WAIT/STOP decisions.

**Worker adapter (optional):** the existing V2 `AgentBackend` manifest, `probe`, `openSession`, `submitTurn`, `observe`, `cancel`, `reconcileReserved` remain the extensibility point for Codex/OpenCode/future supported providers. Native process/sandbox/receipt gates are required **per worker profile and capability**; unsupported actions stay unavailable. Preserve the Codex V1 `goal_run.*` route while V2 is being accepted.

**Chat transport adapter (separate):** future capabilities must be proved individually: `attachExistingOrdinaryChat`, `verifySessionIdentity`, `submitAuthorizedPrompt`, `observeAuthenticatedTurn`, `lookupDelivery`, `requestOrdinaryChatHandoff`. Each must declare `SUPPORTED_VERIFIED | UNSUPPORTED | UNKNOWN` with issuer, mode, version, identity scope and authorization proof; missing capability fails closed. No module may fabricate these callbacks from a URL, generic model API or model message. Do **not** register speculative capabilities in production MCP.

## Canonical state and compatibility

- **One goal source:** native-approved goal/scope and exact repo/ref; model-supplied replacements are rejected.
- **One dispatch source:** persisted `PromptOutbox`; ACK and reconciliation always bind to workspace/session/epoch/prompt/turn. Checkpoint state is host-owned, not inferred from chat interface.
- **Manual handoff:** the native host holds one volatile, unverified draft per workspace, including reviewable follow-ups. New unrelated drafts require exact operator dismissal; continuations require **atomic previous-fingerprint matching** in that same inbox. The native UI and Code Mode both use this owner. Restart requires review/re-preparation; no chat delivery, external response, QA or work completion is inferred.
- **Read-only evidence:** `VerifiedGoalRuntime.sourceProgress` uses the existing leased GitHub reviewer only when a trusted host is injected. The installed default gateway remains unbound; UI and public GitHub data cannot attest QA.
- **One identity source per layer:** native WebView object/tab, MCP client PID/lease, provider session and chat conversation must be correlated explicitly; never claim one ID proves another. In-memory `SharedProfileRegistry` is not persistent chat conversation recovery.
- **Existing four public MCP tools unchanged:** `workspace_chat.prepare_handoff` stages an unverified manual draft under native client/workspace lease admission (an inbox effect, not a send). `goal_run.*` is Codex V1; `agent_run.*` is source-only V2 preparation/status/review/STOP; `workspace_goal.*` prepares/reads the approved PAUSED/UNBOUND goal; `workspace_browser.*` supports metadata-only open/compact observe/release, with other legacy names unavailable. Native fixture capabilities are retired; isolated internal gateway fixture contracts are test-only. No installed public `chat_goal.*` or `workspace_chat.submit` production transport. See [MCP architecture](../../mcp/ARCHITECTURE.md).
- Do not overwrite legacy v1 checkpoint schemas, split one outbox into competing vendor-specific versions, auto-change `Local`, or merge/release without direct operator approval.

## Acceptance and next implementation order

Read [Universal selected chat service acceptance gates](../validation/extension-acceptance.md). Sequence: (1) fix source preflight and verify baseline, (2) prove multi-client MCP conformance and workspace leases with real clients, (3) confirm manual ordinary selected chat service persistence/restart UX, (4) integrate only trusted evidence/QA and manual bounded continuation, (5) evaluate an officially supported selected chat service in-thread plugin path within its scope, (6) **only if** a documented, permitted external consumer-host capability becomes available, implement native authenticated session binding and one-send/no-replay QA, (7) separately mature optional V2 worker providers and ten-workspace load acceptance.

**No external consumer chat unattended send/extraction, model replacement, automatic new chats, cross-repo pushes, CI dispatch or installer release is authorized by this design.**

## Current official online transport assessment (16 Nov 2026)

**Historical assessment:** retained at its original date and WebView2 baseline. The active transport hold remains; see current state for Helium and later proof. No new legal or provider-capability verification is claimed by this documentation correction.

The user's selected destination remains an **existing ordinary,
persistent chat** in WebView2. The one-shot user-click
send feature now binds its exact saved workspace `/c/<uuid>` URL
and checks `location.href` again inside the queued UI script.
This is a manual browser operation only; neither the URL nor
an `UI_ACTION_REQUESTED` result proves chat delivery, final
answer identity, source work or QA.

The provider's [Workspace Agents API trigger](https://developers.openai.com/workspace-agents/trigger-runs)
is a separately published agent workflow. It supports authenticated
input, `conversation_key` and idempotency; it does **not** expose
the completed response text or an external API for an arbitrary
ordinary consumer chat. [MCP Apps `ui/message`](https://developers.openai.com/plugins/build/chatgpt-ui)
is a host-supported in-thread bridge, not external access to all
tabs. The [current consumer Terms](https://openai.com/policies/terms-of-use/)
prohibit automatically/programmatically extracting service output.
Do not use these alternatives to justify consumer page scraping,
cookie replay, private APIs or unattended send/readback loops.
API product changes require a separately selected product target,
access/credential authorization and acceptance; none is activated.

## Cross-file task-N / workspace-NN boundary

Codex goal tasks and ordinary chat websiteviews are separate
native/CLI actors. The new `assertCodexTaskOutboxScope`
rejects foreign workspace IDs and operatorChat/browser
collections in a goal task-N outbox before a new provider
turn. Equal numeric suffixes never imply browser session
access or consent. The existing authenticated, operator-
reviewed manual draft handoff is the only approved context
exchange. This prevents incorrect cross-file identity
assumptions without adding a second state owner or blocking
unrelated independent Codex tasks. Genuine future jointly
authorized goal/chat actions need a separately approved
host-issued binding before they may share a lease.

## Workspace Agents beta run status is not a consumer-chat answer

The provider officially documents beta run-state lookup for
published Workspace Agents. It can show a genuine run's
lifecycle if authenticated and configured, but the completed
answer text is unavailable from that API. The response
has a distinct agent run ID; an arbitrary ordinary selected chat service
`/c/<uuid>` message does **not** acquire that API.

Responses/Conversations API supports actual answer retrieval
for separately billed API conversations only. The
`assessChatTransport` gate now denies a manifest
declaring `WORKSPACE_AGENT` or `RESPONSES_API` product
family from claiming existing consumer chat support.
The pure product classifier remains descriptive; it
does not install credentials or launch a worker.

## Codex model execution

Managed model turns use the pinned Codex App Server with provider sign-in.
The transport requires a provider account and selects the built-in provider
provider. Existing outbox records from the retired API mode remain stored
for compatibility and cannot launch a new run.
