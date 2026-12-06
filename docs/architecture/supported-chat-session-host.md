# Supported Chat Session Host — admission boundary

LazyPrompting must not claim it can control existing consumer chat chats from generic model APIs. A host is eligible only after a documented, approved integration attests that it can create sessions, send prompts, observe completed responses, look up a handoff-created session, and verify session identity. The manifest rejects scraping and undocumented endpoints.

The ChatSessionHost module is an injected callback contract, not a working provider integration. All six callback routes require primitive scoped IDs, and both prompt entry paths use the existing 12,000-byte UTF-8 nonblank limit, consistent with the dispatch gate. Invalid input never reaches a callback. This is input validation only, not a new transport. Attestation and manifest must be issued by a trusted operator outside model text. Host callback outputs also require independent correlation checks by the Prompt Outbox and Handoff Reconciler; a callback returning `trusted:true` is not proof by itself.

After an asynchronous response or uncertain-delivery lookup, the host rechecks the workspace session before settling its reservation. Response settlement also compares the session and response handle under the outbox write lock. A late receipt from a revoked binding leaves the pending entry available for reconciliation.

Dispatch captures the exact primitive workspace/session/task IDs, context revision and bounded prompt before any asynchronous callback. It requires an explicit valid reservation, rechecks host policy, budgets and the workspace session after the durable reservation and before calling the provider. If the checks fail, the outbox retains the reservation for reconciliation and the current attempt never calls the provider. After acceptance it rechecks session identity and requires a primitive response handle, the expected session in the canonical ACK transaction and acknowledged:true before reporting SENT. Missing/unknown receipts stay held; no resend. The injected host still owns authoritative delivery correlation, and these sequential checks are not atomic with provider or disk effects.

The rollover coordinator rechecks the paused workspace and pending prompts before asking the host to create a replacement chat. It checks the outbox again before switching the saved binding. Recovery requires the exact handoff ID, context revision and capsule hash, and it never creates a replacement chat. The old chat remains in the workspace's archived history.

The selected product mode is **ordinary, persistent chat (non-temporary)**. A future eligible host must verify the actual chat mode and bind/recover an existing conversation after crash before any optional new ordinary-chat creation. Temporary Chat, including `?temporary-chat=true`, is not an accepted mode. These are **new design/admission requirements**, not capabilities implemented by the present callback contract.

No production transport is connected. Do not bypass platform restrictions, reuse consumer cookies, or substitute the Responses API as though it accessed existing chat conversation IDs. Old chats must be retained.

## Compatibility with the legacy extension

The new host keeps workspace binding, STOP, the prompt outbox, and recovery decisions. The legacy extension may provide browser action results through an explicitly admitted transport. Its `stage_draft` response confirms staging only. Its `opening` response confirms requested navigation only. Neither is sufficient to acknowledge delivery, settle a prompt, or replace a workspace's chat binding.

`readLegacyTranscript` joins the legacy `latest_answer` pages for one run after the caller supplies the independently verified workspace and session with each page. It requires a consistent response ID, ordered offsets, and the final delivery receipt. It returns a candidate for host verification without writing state. The existing response observer and outbox remain responsible for settling the verified result. The synthetic ten-workspace test exercises this format boundary without connecting to a live browser or turning legacy receipts into host proof.
