# Uncertain delivery reconciliation

UncertainDeliveryReconciler uses authenticated host lookup by the original outbox prompt ID (idempotency key). A trusted ACCEPTED result with matching session, idempotency key and response handle can restore the outbox acknowledgement. It never sends or retries a prompt. NOT_FOUND does not prove the prompt was never delivered; it remains pending for human or provider-specific reconciliation.

The pending row must match the exact workspace and session; prompt IDs and response handles must be primitive strings. Recheck the original host/session after reading the outbox, including the already-acknowledged path, and again after an accepted lookup before writing the acknowledgement. Invalid or revoked scope never authorizes another lookup or send. Both direct dispatch and uncertain-delivery recovery require the canonical acknowledged:true receipt before reporting an acknowledged effect. Missing or negative ACK receipts remain RECONCILE_REQUIRED. The checks do not make host verification and disk publication atomic.

This assumes a host supporting authoritative lookup by idempotency key. The current consumer chat transport does not provide a verified implementation. Single-host outbox persistence and evaluator reconciliation remain prerequisites. Native tests authored, not executed.
