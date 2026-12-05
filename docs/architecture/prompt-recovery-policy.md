# Prompt recovery and trusted budget policy

PromptRecovery classifies the outbox on restart without network sends: no pending record is READY; an ACK with a host response handle is OBSERVE_ONLY; a RESERVED or uncertain record is RECONCILE_REQUIRED; a cross-session or ambiguous record is BLOCKED. No automatic retry is allowed. Reject malformed or unassignable workspace identities before filtering rows; only completed rows with valid session, prompt, response handle and response IDs may be excluded from the selected workspace's pending set. Valid completed rows from earlier sessions remain historical. READY here means no pending prompt in the supplied snapshot, not a verified session, cleared non-prompt effect, or execution grant.

TrustedPromptPolicy fetches promptLimit and workspace identity from an authenticated host-owned source, not from model-provided values. The dispatch path must call it immediately before reservation and pass its returned budget. The policy is a source contract until wired to a real host identity and supported chat conversation transport.

Known limits: stale lock recovery, retention/archiving, cross-process host access, and actual chat send/observe API are not implemented. Do not use undocumented chat website automation. Tests authored, not executed.
