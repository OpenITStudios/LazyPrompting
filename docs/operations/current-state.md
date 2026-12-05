# LazyPrompting — Active Source State

**Repository:** OpenITStudios/LazyPrompting, branch `Local`.
**Surface:** CHATGPT_GITHUB — source development only.
**Work:** product-terminology — incremental source audit; previous optimization source phase closed (stage 11).
**State:** source-only terminology work; previous optimization remains CANDIDATE_FOR_CONTROLLED_LOCALTEST, with no runtime acceptance.

## Product terminology scope

The operator approved neutral product terminology on 5 December 2026. This increment normalizes the primary product documentation, local policy, desktop controller labels and messages, native manual handoff/bookmark text and chat-goal widget notices; the isolated, inactive chat-send candidate and its direct regression test, npm script, preflight and documented current consumers are renamed together. The active shared extension source directory and product manifest display name are normalized with the packager, embedded asset includes, path owners and direct tests. Existing packaged relative asset paths, native protocol and installed binding are preserved; a matched rebuilt package is required for later acceptance. The opt-in synthetic host probe, its widget and test entrypoints are renamed with their direct MCP documentation and repository verifier. Remaining extension display text was normalized. The current workflow contract and acceptance gates use neutral Extension document names; identified current links are updated. Native toolbar validation and work-summary wording are aligned with the Extension UI; related source tests and private temporary-chat guard names are updated. Active supervisor and host documentation terminology is normalized. Provider-specific protocol identifiers, shared standards, exact origin/selector literals and historical records remain intentionally preserved. Historical fixture reports retain original source paths. Full branch-wide content and inbound-link coverage are not established. Preserve external protocol/origin literals, shared-standard identities, original evidence, existing behavior and all holds. No provider expansion or runtime authorization is implied.

## Incremental naming audit

- `src/prompt/` alphabetical batch 1: `adaptive-event-supervisor.mjs` through `goal-guardian.mjs` (12 files). Eight already contain none of the legacy naming patterns; four updated in comments or generated prompt wording. Direct continuation and conversation-reply assertions updated. No schema, fingerprints, authorization, limits, dispatch or STOP logic changes. Fixed brief byte overhead is still derived from the actual wording; no tests executed.
- `src/prompt/` alphabetical batch 2: `goal-review-reconciliation.mjs` through `prompt-recovery.mjs` (12 files). Eight already contain none of the legacy naming patterns; four updated in source comments only. Non-comment lines are unchanged. Total reviewed: 24 of 39 prompt modules, with no remaining naming-pattern matches in those 24 at this source level. No tests executed.
- `src/prompt/` alphabetical batch 3: `prompt-supervisor.mjs` through `workspace-health-scheduler.mjs` (15 files). Ten unchanged, five normalized; four comment-only edits and one generated recovery-prompt wording change with no other executable change. `CHATGPT_REQUESTED_APPROVAL`, `CHATGPT_BLOCKED` and `CHATGPT_REPLY_REVIEW_REQUIRED` are retained supervisor result codes, not product labels; the last has a direct legacy-kind regression assertion in `tests/run-prompt-supervisor.mjs`. Their complete consumer closure has not been established, so do not rename or mask them just to obtain a zero-match scan. Tests not executed.
- Prompt engine coverage: 39/39 modules across three batches, 26 already clean and 13 updated, three deliberate contract-code matches in one module. Remaining source, test and documentation coverage is incomplete.
- Gateway coverage: `src/gateway/` all 11 modules inspected; eight already clean, three normalized in eight lines (three catalog descriptions and five comments). Direct Code Mode, gateway, protocol and projection test sources inspected for affected wording; no changes required. No gateway source references to the three retained supervisor status codes were found. Their broader consumer closure remains pending. Tests not executed.
- MCP coverage: `src/mcp/` all 10 modules inspected. Seven already clean; two contain only retained contract literals; one normalized in two tool descriptions. Two direct test files updated in test names/invalid-input fixture wording only. Preserve provider-specific MCP metadata keys in `chat-goal/tools.mjs` and `host-probe.mjs`, and the three review packet/fingerprint literals in `chat-goal/codex-review-brief.mjs`; the packet tags have direct assertions in `tests/chat-goal-bridge.test.mjs`. Changing the hash domain or packet tags is not a naming-only edit. No runtime tests executed. Cumulative source coverage across prompt, gateway and MCP: 60 modules. Broader consumer and repository coverage remain incomplete.
- Agent coverage: `src/agent/` all 11 executable modules and both local documentation files inspected. No naming-pattern matches in executable modules or local `AGENTS.md`; `README.md` normalized and its obsolete workflow link corrected to `docs/architecture/extension-workflow.md`. Ten related agent/backend test sources inspected with no naming-pattern matches. No executable or test changes; no tests run. Cumulative executable source coverage: 71 modules across prompt, gateway, MCP and agent groups.
- Browser/transport coverage: all 5 `src/browser/` and 14 `src/transport/` modules inspected. Nine already clean, eight normalized in comments only, two retain technical literals. Preserve exact selected-origin checks and authorization origin in `chat-send-candidate.mjs`; preserve Codex credential environment filtering, model-provider configuration, account/auth-mode checks and `CODEX_CHATGPT_LOGIN_REQUIRED` result contract in `codex-app-server.mjs`. Non-comment lines in all eight edited modules compared unchanged. No runtime tests executed. Cumulative executable source coverage: 90 modules.
- Governance/integrations coverage: all 5 `src/governance/` and 5 `src/integrations/` modules inspected. Nine already clean; two comments in `src/integrations/github-evidence.mjs` normalized. Non-comment lines compared unchanged. No permission, authorization, evidence or receipt contracts changed. No tests executed. Cumulative executable source coverage: 100 modules.
- Runtime/supervisor coverage: all 12 `src/runtime/` and 6 `src/supervisor/` modules inspected. Sixteen already clean; two comment-only edits. Non-comment lines compared unchanged. No tests executed. All 118 executable modules under `src/` have now been inspected across the incremental batches, with retained contract literals classified above. This is not a zero-match claim for the whole repository.
- Desktop frontend alphabetical batch 1: `apps/desktop/src/App.svelte` through `app/chat-token-estimate.mjs` (15 of 43 files, including local tests). Eight already clean; four normalized in five comments; three additional files contain only exact URL/host literals or URL-test fixtures. Two of the edited files also retain exact host guards. Non-comment lines compared unchanged in all four edits. No references to retained supervisor result codes in this batch. No tests executed.
- Next unread frontend file: `apps/desktop/src/app/chat-token-estimate.test.mjs`. Continue frontend, then native Rust and browser-extension assets in bounded groups. Check remaining internal result-code consumers before deciding on their renaming. Broader test/documentation coverage remains incomplete.

## Selected product and holds

- [Stable product context](../../CONTEXT.md) and [local project policy](../../.agent-standard/project-policy.md) remain authoritative for target and execution restrictions.
- Ordinary persistent chat on the selected provider, ten logical workspaces, MCP/Code Mode-first; Tauri is an optional manual control, configuration, monitoring and emergency STOP surface. Preserve the four public MCP tools and their distinct native/gateway catalogs.
- Official Helium is the sole target workspace browser; browser owns tabs, profile, navigation and resource management. Rust owns admission, workspace binding, leases, recovery and STOP. Keep the existing internal Node gateway, deterministic supervisor, canonical checkpoint/outbox. WebView2 remains the Tauri shell renderer; embedded workspace consumers are legacy pending compatible migration.
- Preserve limited Codex V1 and read-only V2. No worker dispatch expansion, credential migration, independent scheduler/store, routine human pairing, UI/UX redesign or unapproved production consumer transport.
- The Extension workflow remains an intended internal capability, not a manual-only product restriction. Explicit operator submission, user-supplied reply transfer, local extension communication and synthetic fixtures remain distinct from unattended consumer send/extraction. Gate 0 and atomic execution admission remain blocked. Do not treat metadata, probe output, a manual draft or a model proposal as permission.
- No CI dispatch, release, deployment or user-PC validation in CHATGPT_GITHUB. Local validation requires a separate authorized transition. Current tests/build/install/performance: NOT_EXECUTED.

## Active Helium-only desktop migration (3 December 2026)

Source migration retired Lightpanda and standalone Playwright launch paths, native WebView2 debug send/status routes and isolated fixture loader. Regular installed MCP workspace open is address-free and metadata-only; old navigation/location/back/forward/reload and legacy Code Mode browser scope fail closed. Retain public capability names and their migration availability. CLI still has compatibility parsing; its compact observation availability differs from MCP and must be reviewed before changes.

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
