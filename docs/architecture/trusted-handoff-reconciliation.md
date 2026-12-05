# Trusted handoff reconciliation

`HandoffReconciler` closes the restart gap without creating another chat. It reads the canonical registry and ledger, requires the workspace to remain PAUSED, classifies incomplete handoff, and obtains an exact handoff-bound session identity from a trusted host lookup. It verifies workspace ID, handoff ID, capsule hash, session ID and context acceptance before any state mutation.

The shared restart/ledger validator rejects malformed, duplicate or ambiguous records and requires exact receipt identities for activated entries. Ledger writes must satisfy the same validation as reads; the existing 1000-entry bound is enforced before adding a reservation.

If the old session remains bound, it CAS-switches the registry. If the registry already switched, no further switch is attempted. Both paths re-read prompt pending state and the exact PAUSED registry binding before ledger activation. A STOP, changed session/revision, or pending prompt leaves reconciliation unresolved. These are snapshot checks, not an atomic cross-file transaction or proof that non-prompt effects are clear. Uncertain outcomes remain RECONCILE_REQUIRED. The old chat is retained; no deletion or actual archival is performed.

A trusted host must implement lookupSession and verifySession against a documented supported chat integration. A plain model response is not trusted proof. Existing consumer chat conversations are not automatically controllable through a generic model API. Cross-file atomicity, stale-lock recovery, user-manual-interference detection and native tests remain unresolved.
