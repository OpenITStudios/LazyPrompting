# Automatic Chat Handoff — retain previous conversations

Use ordinary, persistent ChatGPT Chat (non-temporary) for every workspace. On app, browser or host crash, first attempt authenticated reattachment to the **same existing chat** and reconcile the pending outbox; never create a replacement merely because the process restarted. If session identity or a pending send cannot be verified, pause for operator recovery. Only for verified context pressure or an explicit operator-requested transition may a replacement **ordinary persistent chat** be considered through an approved host capability. New chat is not a rate-limit bypass, and Temporary Chat is not an allowed handoff target.

Required stages: detect context pressure from trustworthy host evidence; stop new prompts; reconcile any pending send; create a bounded Context Capsule with goal, decisions, constraints, progress, evidence and next action; reserve one handoff; request a new session; verify the new session identity and capsule acceptance; atomically update the canonical workspace session binding; mark old session SUPERSEDED/RETAIN_ARCHIVED; resume only after verification.

The source-only `prepareChatHandoff` and `verifyChatHandoff` implement fail-closed checks. `HandoffLedger` reserves and records activation. These modules do NOT create chats, modify the workspace registry or archive a real ChatGPT conversation. The host must implement authenticated create-session, session verification and canonical registry CAS. Never delete old chats automatically.

Blindspots: duplicate new chats after uncertain creation; concurrent manual messages in old session; stale context/evidence; pending tool calls; external attachments not transferred; user permissions; partial capsule; multi-device races; unsupported transport. Uncertain outcomes require reconciliation, not retry.

Tests authored but not executed. No live handoff claim.

## AutoPrompt — approved minimal extension contract

Extension-first scope (2026-12-03): Helium only; one Companion package, one connection owner, one shared DOM observer. Host integration and scheduler optimization are deferred. Native Messaging is the intended transport; the matching adapter is not yet present in verified source. No simulated Connected state.

Connection follows workspace/tab identity, not conversation URL. Authenticate and reconcile before dispatch. On transient disconnect hold new sends, retain the conversation, reconnect immediately then after 1, 2, 4, 8, 16 and at most 30 seconds with bounded jitter; one attempt/timer, initial attempt timeout 5 seconds. Stop retrying permanent identity/authentication failures until authorization changes. No execution polling or extra heartbeat when transport provides liveness.

One authorized prompt in flight per chat; host owns outbox, deduplication, STOP and recovery. Observe relevant events without waiting for visual toolbar refresh. No streaming text processing, transcript cache, duplicate queue, additional evaluator, context/token/text-length monitoring or predictive rollover. Companion visual metrics remain independent. Return one logical verified result, limit or error; transport acknowledgements and reconciliation remain required. Unknown delivery holds, never automatically resends.

Only confirmed chat-length exhaustion triggers automatic handoff; other errors hold. Retain old chat. Host reserves handoff and supplies continuation from existing checkpoint. Empty ordinary New Chat may lack a conversation ID: authorize one bootstrap, verify its receipt and new identity, then atomically rebind workspace. Reload reattaches; uncertain bootstrap or navigation never creates another chat automatically. Manual activity must not be mistaken for an automated receipt.

UI: one fixed right-side indicator aligned with composer, without overlap at narrow widths; Disconnected, Connected, Error only. No settings, prompt input, transcript log or animation. Connected requires authenticated ready transport, not merely an open port.

Acceptance: startup before host, restart, disconnect during generation and after completion, duplicate prompt, confirmed limit, empty chat bootstrap, new ID, disconnect during handoff, reload, manual prompt isolation, STOP, no rollover at estimated 4M, idle overhead and narrow viewport. Preserve the single Helium package and existing manual controls. Legacy desktop consumers remain unchanged until separately scoped integration work. Runtime and performance remain NOT_EXECUTED. This contract supersedes predictive context pressure for automatic AutoPrompt only; other host workflows are unchanged.
