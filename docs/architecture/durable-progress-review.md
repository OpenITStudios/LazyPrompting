# Durable progress review

DurableProgressReview persists at most ten uniquely identified workspace counters, with current response-ID duplicate suppression and a three-cycle review threshold. A verified progress event resets the counter; no progress increments it (up to three). A repeat of the current identity is a no-op only when its progressMade agrees with the persisted counter (zero means progress, positive means no progress). A conflicting repeat throws PROGRESS_REPLAY_CONFLICT before publication; the existing schema is unchanged. Session changes fail closed and require review, not silent migration. The store contains only identities and counters, not task context.

Only an authenticated external evaluator can provide verified progressMade; model text is not evidence. The adaptive event planner can consume snapshot() output. Production integration and runtime tests are not yet completed. This is single-host file persistence, not a distributed transaction or a chat transport.

The durable response composition, not the standalone counter, verifies historical ordering against the existing committed outbox sequence. Opaque response IDs have no intrinsic order. Direct callers must supply ordered host-verified events; replay of an older response cannot be safely inferred from the counter alone. Malformed or duplicate persisted workspace identities fail closed.
