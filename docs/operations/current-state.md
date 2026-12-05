# LazyPrompting — Active Source State

**Repository:** OpenITStudios/LazyPrompting, branch `Local`.
**Surface:** CHATGPT_GITHUB — source development only.
**Work:** system-integration — INT-05 architecture consistency and scoped source closure.
**State:** SOURCE_COMMITTED; source workstream closed at reviewed scope. Production acceptance BLOCKED / NOT_EXECUTED.

## System integration — current increment

**Decision: STOP — reviewed source scope complete; production integration not complete.** Baseline `08e00e5055e99daaa3134e113207e4c108bbd3c1` on Local. The detailed INT-01–04 increments, owner approvals, original findings and superseded next steps remain available in the [pinned pre-closure checkpoint](https://github.com/OpenITStudios/LazyPrompting/blob/08e00e5055e99daaa3134e113207e4c108bbd3c1/docs/operations/current-state.md) and its commit history. This summary replaces their competing active instructions, not their evidence.

| Work | Reviewed source disposition | Remaining hold |
| --- | --- | --- |
| INT-01 Runtime and state | Exact lease lifetime across goal/draft operations and native approval; separate link/binding/goal status. | Atomic admission and uncertain in-flight effects. |
| INT-02 Recovery | Exact outbox identity, restart/readiness checks, handoff ledger and recovery scope, native draft/outbox/goal preflight. | Live persistent-session recovery; no recovery-only binding or automatic retry. |
| INT-03 Helium migration | Address-free native metadata binding, shared Desktop/MCP status, initial bookmark registration, local draft recovery, saved rollover diagnostics, bounded compact observe. | Legacy rollover mutations, held-send settlement, support/browser controls and full embedded WebView2 retirement. |
| INT-04 Prompt/response | Scoped reservation/ACK, observation/queue receipts, ordered evaluation replay, progress cursor checks and checkpoint reconciliation. | Live transport; atomicity, evaluator idempotence and single settlement-path selection. Generic response and goal-specific review must not settle the same prompt. |
| INT-05 Architecture | Active system contract, Extension workflow, MCP surface and owner map reconciled to pinned source; obsolete directions identified as historical. | No runtime verification or exhaustive dead-code claim. |

**Current operating path (source):** four public MCP tools, 25 native catalog entries (including unavailable compatibility names); internal Node catalog separate. Native host owns process identity, exact lease and STOP. Helium owns browser profile/tabs and provides local metadata only. A saved URL is not session proof; metadata binding is not execution admission. Manual draft review is available in source. Codex V1 remains a separate bounded worker; V2 has no admitted execution. Goal intake starts PAUSED / UNBOUND. No unattended same-chat send/observe is connected.

**Evidence:** source objects and regression fixtures only. 108 permission cases authored, not run; earlier test/installer results remain tied to their original revisions. Build, installation, native/UI tests, performance and live production integration for this revision: NOT_EXECUTED. No version, dependency, public tool, grant or runtime state change in INT-05.

**Next decision:** separate authorization for an actual LOCAL_PC_AGENT validation phase against the selected exact Local SHA, using the [active Windows checklist](../validation/windows-localtest-scenarios-2026-11-19.md#checklist-aktif--5-desember-2026). First verify source/build and installed host/Helium metadata compatibility; preserve manual recovery, isolation and STOP. Do not execute Gate 0 live transport or retire still-used consumers. No cloud/CI substitute. Until compatible evidence and explicit scope exist, do not add another speculative source workstream. The [system contract](../architecture/system-contract.md), [MCP map](../../mcp/ARCHITECTURE.md) and [browser inventory](../architecture/browser-and-mcp-implementation.md#active-migration--int-03-consumer-inventory-6-december-2026) define the relevant owners.

## Product terminology scope

The operator approved neutral product terminology on 5 December 2026. This increment normalizes the primary product documentation, local policy, desktop controller labels and messages, native manual handoff/bookmark text and chat-goal widget notices; the isolated, inactive chat-send candidate and its direct regression test, npm script, preflight and documented current consumers are renamed together. The active shared extension source directory and product manifest display name are normalized with the packager, embedded asset includes, path owners and direct tests. Existing packaged relative asset paths, native protocol and installed binding are preserved; a matched rebuilt package is required for later acceptance. The opt-in synthetic host probe, its widget and test entrypoints are renamed with their direct MCP documentation and repository verifier. Remaining extension display text was normalized. The current workflow contract and acceptance gates use neutral Extension document names; identified current links are updated. Native toolbar validation and work-summary wording are aligned with the Extension UI; related source tests and private temporary-chat guard names are updated. Active supervisor and host documentation terminology is normalized. Provider-specific protocol identifiers, shared standards, exact origin/selector literals and historical records remain intentionally preserved. Historical fixture reports retain original source paths. Full branch-wide content and inbound-link coverage are not established. Preserve external protocol/origin literals, shared-standard identities, original evidence, existing behavior and all holds. No provider expansion or runtime authorization is implied.

## Product terminology audit — source phase closed (5 December 2026)

**Decision:** STOP at source-level proof. One product-owned identity: LazyPrompting Extension; chat, composer, monitor, workflow and bridge are internal responsibilities, not independent products. The prior [incremental checkpoint](https://github.com/OpenITStudios/LazyPrompting/blob/f10531de8b6bc7fe00828c59c7c3f5835a7188b9/docs/operations/current-state.md) and its commit ancestry preserve the detailed stage-by-stage evidence. The naming audit does not authorize live transport, tests, release or deployment.

**Coverage:** The pinned pre-closure tree contains 598 blobs (complete recursive inventory). The tracked content batches cover 522 distinct text files: 118 core modules, 43 desktop frontend files, 59 native text files, 23 browser-extension files, 36 root/configuration/script files, four standalone product docs, 12 local agent assets, 134 tests/fixtures, and 93 additional documentation files (architecture, governance, active validation/checklists, indexes and this checkpoint). This is scoped pattern inspection, not a behavioral audit or claim of literal absence. Thirty other dated validation/handoff records were read for historical classification/navigation; the remaining 16 history/raw-evidence blobs were inventoried and preserved rather than rewritten or content-scanned. The 24 shared/local standard files, five root/nearest-owner documentation files and one binary icon are separately accounted for; do not treat their provenance or binary contents as a product-name scan. Shared and local instruction/Skill assets remain intact.

**Final source work:** All 134 test paths were read at the pinned revision; test labels, diagnostic text and comments were normalized without changing assertions or representative protocol/negative fixtures. Architecture, governance and active acceptance documentation were updated where safe; stale active workflow/acceptance links and the active Windows checklist wording were corrected. Historical research, result receipts and test inputs retain their original meaning. Previously corrected nine Tauri bundle resource input paths retain existing packaged destinations. No source execution, install or build was performed.

**Deliberate exceptions (not product naming):**
- Exact selected-provider origins/URLs, DOM selector `#chatgpt-usage-overlay`, MCP metadata namespace, external Codex login/provider configuration and credential environment names, official legal/reference sources and external installation paths.
- Existing compatibility/security contracts: `CHATGPT_REQUESTED_APPROVAL`, `CHATGPT_BLOCKED`, `CHATGPT_REPLY_REVIEW_REQUIRED`, legacy `chatgptGoal` test case, `chatgptTransport`, `usesUndocumentedChatGPTAutomation`, `CODEX_CHATGPT_LOGIN_REQUIRED`, and explicit denied action `scrape-chatgpt-web`. Do not remove or weaken denial fields. External/persisted consumers are not fully verified; no migration is implied.
- Matching JS/Rust review-packet kinds, source tags and fingerprint domain: `CHATGPT_CODEX_REVIEW_PROPOSAL`, `UNTRUSTED_CHATGPT_TOOL_DATA`, `lazyprompting/chatgpt-to-codex/review-only/v1\n`. Changing these is a coordinated contract migration, not a cosmetic rename.
- Canonical shared execution surface identifiers, original research/provenance and historical evidence, and exact regression/negative fixtures. Preserve named service restrictions and the original official Terms of Use. Do not hide or obfuscate technical identities just to obtain a zero-match report.

**Proof limit:** SOURCE_COMMITTED after selected branch/parent/path verification; tests, native build, Windows installer, live connection and performance NOT_EXECUTED. Existing Gate 0 compliance/transport and atomic admission holds remain. Historical filenames and exact technical literals are intentionally present. A repository-wide zero-match claim is not made. No further naming work is planned under this workstream; contract migration or a separate authorized PC validation phase requires independent scope and evidence.

## Selected product and holds

- [Stable product context](../../CONTEXT.md) and [local project policy](../../.agent-standard/project-policy.md) remain authoritative for target and execution restrictions.
- Ordinary persistent chat on the selected provider, ten logical workspaces, MCP/Code Mode-first; Tauri is an optional manual control, configuration, monitoring and emergency STOP surface. Preserve the four public MCP tools and their distinct native/gateway catalogs.
- Official Helium is the sole target workspace browser; browser owns tabs, profile, navigation and resource management. Rust owns admission, workspace binding, leases, recovery and STOP. Keep the existing internal Node gateway, deterministic supervisor, canonical checkpoint/outbox. WebView2 remains the Tauri shell renderer; embedded workspace consumers are legacy pending compatible migration.
- Preserve limited Codex V1 and read-only V2. No worker dispatch expansion, credential migration, independent scheduler/store, routine human pairing, UI/UX redesign or unapproved production consumer transport.
- The Extension workflow remains an intended internal capability, not a manual-only product restriction. Explicit operator submission, user-supplied reply transfer, local extension communication and synthetic fixtures remain distinct from unattended consumer send/extraction. Gate 0 and atomic execution admission remain blocked. Do not treat metadata, probe output, a manual draft or a model proposal as permission.
- No CI dispatch, release, deployment or user-PC validation in CHATGPT_GITHUB. Local validation requires a separate authorized transition. Current tests/build/install/performance: NOT_EXECUTED.

## Active Helium-only desktop migration (3 December 2026)

Source migration retired Lightpanda and standalone Playwright launch paths, native WebView2 debug send/status routes and isolated fixture loader. Regular installed MCP workspace open is address-free and metadata-only; old navigation/location/back/forward/reload and legacy Code Mode browser scope fail closed. Retain public capability names and their migration availability. CLI retains compatibility parsing but only address-free open and release are admitted; compact observe is installed MCP-only and requires the owning live client lease.

The native host uses one signed metadata link, configured installation/provisioned trust, bounded demand and exact document/lease/lifetime binding. Preserve origin authentication, no credentials through MCP, recovery preflight, cancellation, STOP, idle route-free teardown and no blind retries. Browser-owned attached documents can remain reusable after a lease release; expired/revoked binding is not execution authority. Native Code Mode preflight injects a detached scoped receipt, not a live browser or interpreter-granted effect.

Embedded WebView2 workspace source remains connected to current desktop, support tabs, bookmarks, manual handoff, observation and tab persistence. Do not delete commands, shared types, runtime dependencies or user-facing behavior before compatible consumer migration. UI/UX redesign remains held until backend architecture is ready.

Native registration lookup was observed on an isolated Helium 0.22.5.1 profile (32-bit HKCU Chromium Native Messaging key, origin denial); temporary probe entry removed. This is not proof of daily registration or installation. See [Helium setup and evidence](../../apps/desktop/browser-extension/helium/README.md).

## Active Helium extension source (3 December 2026)

One canonical Extension package; one flag-based scheduler and cached status snapshot. Preserve six-turn history, manual New Chat, response timer, advisory status, Usage Meter scalar parser, privacy, current layout and shared asset interface. Keep event-driven reconnect fallback, immediate structural history reconciliation, unknown pending meter values, limit priority and suppression of unsafe Retry. Do not replace working behavior or add polling without comparative evidence.

The Extension sends changed advisory metadata over its signed bound document route. `workspace_browser.observe` compact reads the latest fixed advisory and binding revision for the currently owned workspace, not prompt/response text, RAM, token counts, push notifications, execution authorization or automatic Retry/rollover. Manual draft review/copy remains explicit; PendingManualHandoffs is canonical. Keep the bounded signed draft reply and matched host/extension build. Packager reserves new output, verifies assets, writes manifest last and cleans its own incomplete directory on handled failure; abrupt exit remains an inspection case.

The conversation bridge target is same-chat prompt → correlated completed reply → controlling AI decision → next prompt or STOP. Existing ChatSessionHost, dispatch gate, outbox, response observer/lifecycle and supervisor own this flow. Preserve full accepted response text within its existing bound and hold missing/oversized/uncertain replies without resend. No new transcript store, scheduler, bridge module or public tool is required. See [connection and handoff contract](../architecture/automatic-chat-handoff.md).

## Open issues for the Codex workflow

| Order | Current evidence / limit | Close when |
| --- | --- | --- |
| 1. Connect Codex to Helium host | Daily MCP returned WEBVIEW2 and MANUAL_HANDOFF_ONLY_NO_AUTHENTICATED_SESSION on 4 Dec; separate candidate based on Local 601cbdd33d5ffe2d4d265a04172bedf6f0c3c8e7 paired in isolated profile. | Configured daily client reaches updated host and gets exact signed workspace/document binding. |
| 2. Same-chat prompt/reply | Manual paste and numeric probe observed; live Send once and general reply delivery not verified. Unattended consumer transport and execution admission remain held. | A permitted integration sends exactly once, correlates full reply and allows controlling AI to prepare next prompt. |
| 3. Isolation/recovery | Ten synthetic draft/binding receipts and isolated warm/restart fixtures; browser session restoration and real prompt reconciliation unverified. | Verify selected persistent session recovery, workspace isolation, STOP and uncertain delivery at admitted transport. |

Historical observations (4 December, isolated/synthetic, not current HEAD proof):

- Ten real native MCP/Helium metadata bindings with scoped advisories; release workspace 01 denied observation while 02 remained valid. Concurrent binding initially failed, then bounded queue and serialized preflight produced ten distinct bindings in three diagnostic and two clean runs.
- Restart required fresh leases; synthetic URLs rebound. STOPPED workspace 09 and uncertain workspace 10 rejected binding, checkpoint bytes unchanged, other eight rebound. Cold activation of temporary fixture extension previously failed.
- Local synthetic manual Retry and New Chat behaved as scoped; untrusted click ignored, other workspace unaffected. Context threshold advisories observed at 3,600,000 / 4,000,000 / 3,599,999, without automation.
- Loopback fixture session host completed two correlated prompt/reply cycles, rejected duplicate task and third task after STOP; policy/session rechecks added after reservation-race regressions. No production chat service send/extraction.
- Rebuilt NSIS archive inspected for gateway executable, manifest and entrypoint; daily installation not replaced. Earlier advisory installer omitted gateway. Keep verified staged gateway resource checks.
- [Full pre-optimization checkpoint at original revision](https://github.com/OpenITStudios/LazyPrompting/blob/e924bb5dba86ea5d2ce212b4dc81a42d245e58ba/docs/operations/current-state.md) retains exact chronology, caveats and proof pointers.

## Full-system optimization — source closure

The authorized source-optimization workstream has completed its scoped increments and integration review. No further speculative optimization is justified before measured local evidence. This is not proof of a fully migrated or accepted product. Detailed changes, regression coverage, previous evidence limits and unresolved holds: [pinned pre-closure record](https://github.com/OpenITStudios/LazyPrompting/blob/3e9ad9f470d2cb4a94f159f318337419e161826d/docs/operations/current-state.md) and Git history.

| Stage | Source disposition |
| --- | --- |
| Foundations / architecture | Context and validator corrected; legacy cleanup only where consumers safely permit. Active WebView2 compatibility, process-owned CLI leases, experimental integrations and migration holds retained. |
| Startup / lifecycle | Demand-load Codex-specific imports; lightweight warm health probe under existing lock, no replay. |
| MCP / Code Mode | Exact schemas, bounded search and reduced output work; four public tools retained. |
| Workspace / Helium / Companion | Bounded registry/lease/selection validation, reduced repeated DOM and cancelled reconnect work; signed routes, exact lifetime, isolation preserved. |
| Prompt / supervisor / scheduler | One-pass prompt preparation and serialization; bounded prioritized dispatch, no-op evaluation writes, exact receipts and independent adaptive admission. Retained synthetic scheduler paths not activated as production runtime. |
| Storage / recovery | 29 explicit no-op outbox denial paths skip state publication; shared bounded collection validation, durable mutations and recovery retained. |
| Desktop | Demand-driven status, stale reply guards, timer reuse, no unnecessary resize; existing UI/UX preserved. |
| Packaging | Stream binary staging and hashes, bounded manifest, exact closure/layout verification. Existing dependencies/pins/manifest format retained. |
| Integration | 118 src modules inventoried; 39 gateway literal-import modules (27 eager, 12 exclusively deferred), no discovered missing relative targets in that closure, Acorn only bare dependency. Source-pattern review, not executed parser/build. Full preflight 85 unique existing suites, focused 14, permission 88 authored cases. Corrected retired Lightpanda source assertions and adaptive candidate admission. No claim of exhaustive executed test coverage. |

**Final checklist:** [Active Windows / Helium PC-local gates](../validation/windows-localtest-scenarios-2026-11-19.md#checklist-aktif--5-desember-2026). Supersedes November fixture/provider procedures; preserves historical evidence. Local/cloud tests, build, install, live consumer transport and performance on the current SHA are NOT_EXECUTED.

**Optimization STOP / next decision:** the next material evidence must come from a separately selected and authorized LOCAL_PC_AGENT on the exact current Local SHA. Do not ask for incremental test execution from the remote source connector, dispatch CI, open Gate 0, release, remove still-used legacy consumers or redesign UI. Existing open Codex/Helium daily integration and execution-admission issues above remain held. Resume source work only on a demonstrated material issue or a new authorized goal. No new version, dependencies, runtime owner or state store.

## Earlier Windows desktop QA — 21 November 2026

Historical Windows baseline `830ed6b2679abd48bf24d0239ad1ed8f677d00b5` plus local fixes. Separate QA install verified selected stdio/native fixtures, but Companion was not visible in final screenshot and one Codex prompt/reply cycle was not proven. Existing installed profile was left in place. See [handoff and limits](history/2026-11-21-serah-terima-windows.md) and [Windows evidence](../validation/windows-evidence-2026-11-21/README.md).

## Windows local validation — 21 November 2026

Historical build/fixture evidence belongs to its original working tree, not current HEAD. The prior debug NSIS and staged gateway checks, native fixtures and ignored tests are preserved in the archive; current source phase cannot claim those results. The older fixture instructions in the archive may have been superseded by retirement of native fixture routes/configuration.

## Source history

- [Pre-optimization archive](history/2026-12-05-pre-optimization.md) — exact bytes of prior active state; historical headings/relative links refer to its original location. For original relative link resolution use the pinned [original GitHub file](https://github.com/OpenITStudios/LazyPrompting/blob/e924bb5dba86ea5d2ce212b4dc81a42d245e58ba/docs/operations/current-state.md).
- [21 November source checkpoint](https://github.com/OpenITStudios/LazyPrompting/blob/830ed6b2679abd48bf24d0239ad1ed8f677d00b5/docs/operations/current-state.md).
- [20 November checkpoint](history/2026-11-20-source-development-checkpoint.md).
