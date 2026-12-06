# Durable scheduler cursor

DurableSchedulerCursor stores the scheduler's monotonic dispatch position with fsync and the existing platform-specific atomic publication owner. The cursor, evaluation queue, progress counters and handoff ledger share `writeStateFile` in `src/runtime/publish-state-file.mjs` for temporary-file mechanics only; their state, lock/lease, validation and no-op decisions remain separate. A compare-and-swap expected cursor check prevents stale sequential updates when invoked under the mandatory exclusive scheduler lease. It is single-host only; it is not a distributed CAS and does not atomically commit prompt outbox receipts.

The cursor increments only for SENT or RECONCILE_REQUIRED outcomes in NonblockingDispatchCoordinator. Unknown delivery requires reconciliation before re-sending. The chat host adapter remains separate and must provide authenticated send/observe callbacks. No real consumer chat transport or native QA is claimed.
