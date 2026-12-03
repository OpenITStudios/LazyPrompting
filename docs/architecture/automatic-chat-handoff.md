# Automatic Chat Handoff — retain previous conversations

Use ordinary, persistent ChatGPT Chat (non-temporary) for every workspace. On app, browser or host crash, first attempt authenticated reattachment to the **same existing chat** and reconcile the pending outbox; never create a replacement merely because the process restarted. If session identity or a pending send cannot be verified, pause for operator recovery. Only for verified context pressure or an explicit operator-requested transition may a replacement **ordinary persistent chat** be considered through an approved host capability. New chat is not a rate-limit bypass, and Temporary Chat is not an allowed handoff target.

Required stages: detect context pressure from trustworthy host evidence; stop new prompts; reconcile any pending send; create a bounded Context Capsule with goal, decisions, constraints, progress, evidence and next action; reserve one handoff; request a new session; verify the new session identity and capsule acceptance; atomically update the canonical workspace session binding; mark old session SUPERSEDED/RETAIN_ARCHIVED; resume only after verification.

The source-only `prepareChatHandoff` and `verifyChatHandoff` implement fail-closed checks. `HandoffLedger` reserves and records activation. These modules do NOT create chats, modify the workspace registry or archive a real ChatGPT conversation. The host must implement authenticated create-session, session verification and canonical registry CAS. Never delete old chats automatically.

Blindspots: duplicate new chats after uncertain creation; concurrent manual messages in old session; stale context/evidence; pending tool calls; external attachments not transferred; user permissions; partial capsule; multi-device races; unsupported transport. Uncertain outcomes require reconciliation, not retry.

Tests authored but not executed. No live handoff claim.

## AutoPrompt — approved minimal extension contract

Extension-first scope (2026-12-03): Helium only; one Companion package, one connection owner, one shared DOM observer. Host integration and scheduler optimization are deferred. Native Messaging is the intended **local extension-to-host link**; the matching adapter is not yet present in verified source. It is not itself an approved ChatGPT consumer-session transport. No simulated Connected state.

### Connection ownership and activation gate

Use one Helium MV3 service worker as the owner of the native port when an authenticated host is available. Content scripts cannot call `connectNative` directly; they use internal extension messaging, with top-frame, origin and browser-supplied tab identity checks at the worker. Keep the existing DOM observer and manual controls unchanged. The native host must bind the installed extension origin and workspace identity, authenticate and reconcile the existing outbox before exposing readiness. Do not trust page-provided identity, authorization, or completion flags. See [Chromium Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging).

Do not add the `nativeMessaging` permission, worker, host registration, retry timer or connection indicator to the production package before the host contract is available. The worker will own one native link, not a prompt queue or another recovery database; tab reload/reconnect cannot grant a send or clear an uncertain delivery. The existing `assessChatTransport` / `ChatSessionHost` capability gate remains the admission owner for execution. A native port, even authenticated, does not supply provider-authoritative response or delivery receipts. Keep ordinary ChatGPT unattended execution and output extraction disabled while [Gate 0](../validation/chatgpt-consumer-transport-gate0-2026-11-11.md) remains blocked. The [OpenAI consumer Terms of Use](https://openai.com/policies/terms-of-use/) checked 3 December 2026 still prohibit programmatic extraction of data or output. No private API or alternate consumer-session implementation is approved by this clarification. Existing manual handoff remains available; do not substitute a different worker product without explicit operator decision.

### Final Connection + Session design — source contract

Two internal responsibilities, not two controllers per tab:

- **Connection (service worker, one per regular Helium profile):** own at most one native port and one pending connection attempt/timeout or retry timer; authenticate the host link, route metadata only, and invalidate all routes on disconnect.
- **Session (content script, one per top-level document):** register document presence, observe existing Companion UI hints only when relevant, and render the host-projected connection status when it changes. Reuse the existing observer, never introduce a second page observer or automatic send/response reader. Context Monitor and manual controls remain independent.
- **Existing host:** own workspace assignment, authorization, canonical session identity, scheduler, outbox, STOP, reconciliation, and supported-provider admission. A route is a disposable projection, not a new durable workspace record.

Browser Native Messaging uses browser-started native stdio with a native-endian 32-bit JSON length prefix. The current `native_ipc_frame.rs` instead uses a version byte and big-endian length, and `native_ipc_pipe.rs` authenticates an application-launched child using a protected secret and PID. Do not point a browser registration at that gateway pipe or reuse its credentials/framing as if the browser were the launched child. A future thin native adapter must validate the registered extension origin and establish an explicitly authorized local link to the existing host; the host retains admission and does not expose its privileged gateway pipe directly. No new host executable, registration or secret channel is claimed by this design. See [Native Messaging protocol](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging).

#### Minimal lifecycle message contract (metadata only; not implemented)

| Direction | Event | Meaning |
| --- | --- | --- |
| Session → Connection | `attach` | Top-level eligible document requests a route; the worker supplies browser-derived tab/document identity. Presence is not permission. |
| Connection → Host | `attach` / `detach` | Request or release a temporary route, scoped to the authenticated connection and document. Host chooses the workspace; a tab cannot self-assign. |
| Host → Connection → Session | `status` | One bounded projection: Disconnected, Connected or Error, with a bounded reason code if needed. Route identity must match. |
| Session → Connection → Host | `uiHint` | Optional changed advisory enum from the existing observer, only for a bound route; never a result, receipt, grant, prompt or answer. |

Use a discriminated message type and an exact allowlist of fields. Reject unknown types/extra fields, missing sender identity, non-top-level frames, unexpected origin, incognito/temporary or unsupported targets, and unbound/stale routes. The worker gets sender tab ID, document ID and origin from browser metadata; never trust page-supplied equivalents. A host-issued binding revision and current connection identity distinguish stale routes even when the tab/document ID remains unchanged across SPA navigation. On replacement or navigation, invalidate the previous route before any further forwarding. Host status must target that exact route; never broadcast to every tab. No raw chat text, prompt, arbitrary selector/script, credential, or authorization Boolean in metadata messages.

#### Demand, retry and cleanup

An eligible document may request a local link but does not activate execution. Keep one pending connection across concurrent attach requests; cap registered workspace routes at the existing ten-workspace limit. Close the native port and cancel the timer after the last requested route is released, or when the host rejects all requested bindings permanently. A new attach/explicit operator activation may initiate a fresh attempt. The eventual host-to-browser activation mechanism is a prerequisite, not an assumed existing capability.

On transient disconnect, invalidate readiness, hold new sends at the host and retain the canonical conversation. Reconnect immediately then after 1, 2, 4, 8, 16 and at most 30 seconds with bounded jitter, only while there is demand; one shared attempt/timeout or retry timer, initial handshake deadline 5 seconds. Reset backoff only after authenticated/reconciled readiness, not merely port open. Permanent identity/authentication failure stops retries until a new authorized activation. A late event from an old port cannot restore readiness. Native port liveness requires no extra heartbeat. If the MV3 worker is suspended, JS retry timing is best-effort: the next eligible browser event reconstructs ephemeral routes from fresh browser identity and host reconciliation. Do not add alarms/keepalive polling merely to promise retry timing; continuous wake/reconnect is unverified and would require a separate measured decision.

Connected requires the authenticated link, an exact host-approved route, completed reconciliation and an eligible supported transport. No verified transport means Disconnected or Error, even if a local port is open. STOP closes host admission; a new document or link never reopens it. UI status is a projection, never an execution permit.

#### Implementation acceptance boundary

First prove the actual Helium-native adapter registration, authenticated local link, fresh workspace binding and route invalidation using metadata-only/offline fixtures. Verify ten concurrent attaches use one port, unrelated or stale document events are dropped, duplicate status is not repainted, last detach closes port, host restart cannot replay a route, and no timer runs without demand. Browser sender metadata and suspension behavior must be verified on the actual supported Helium build. No production manifest changes or inactive speculative worker source are necessary before the adapter contract is implementable. Execution remains separately blocked by the existing consumer transport gate; no result extraction or automatic consumer send is implemented.

One authorized prompt in flight per chat; host owns outbox, deduplication, STOP and recovery. Observe relevant events without waiting for visual toolbar refresh. No streaming text processing, transcript cache, duplicate queue, additional evaluator, context/token/text-length monitoring or predictive rollover. Companion visual metrics remain independent. Return one logical verified result, limit or error; transport acknowledgements and reconciliation remain required. Unknown delivery holds, never automatically resends.

Only confirmed chat-length exhaustion triggers automatic handoff; other errors hold. Retain old chat. Host reserves handoff and supplies continuation from existing checkpoint. Empty ordinary New Chat may lack a conversation ID: authorize one bootstrap, verify its receipt and new identity, then atomically rebind workspace. Reload reattaches; uncertain bootstrap or navigation never creates another chat automatically. Manual activity must not be mistaken for an automated receipt.

UI: one fixed right-side indicator aligned with composer, without overlap at narrow widths; Disconnected, Connected, Error only. No settings, prompt input, transcript log or animation. Connected requires authenticated ready transport, not merely an open port.

Acceptance: startup before host, restart, disconnect during generation and after completion, duplicate prompt, confirmed limit, empty chat bootstrap, new ID, disconnect during handoff, reload, manual prompt isolation, STOP, no rollover at estimated 4M, idle overhead and narrow viewport. Preserve the single Helium package and existing manual controls. Legacy desktop consumers remain unchanged until separately scoped integration work. Runtime and performance remain NOT_EXECUTED. This contract supersedes predictive context pressure for automatic AutoPrompt only; other host workflows are unchanged.
