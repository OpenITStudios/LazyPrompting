# Response lifecycle for non-blocking chats

ResponseLifecycle scans acknowledged pending prompts across up to ten workspaces independently of dispatch order. It delegates authenticated terminal response verification and outbox reconciliation to ResponseObserver, then calls an injected evaluator. Response evaluation is advisory and cannot grant permissions. Only an authenticated, complete, nonblank reply within the existing 16,000-character bound is forwarded unchanged; otherwise the acknowledged prompt remains held for review and no evaluator runs. If evaluation fails after response closure, return EVALUATION_REQUIRED; a production evaluator needs a durable evaluation queue to avoid losing the follow-up.

RESERVED and uncertain-delivery prompts are never silently retried or treated as completed. The lifecycle does not access user project repositories. The durable evaluation queue is source-integrated; a real approved ChatGPT host transport and native tests remain outstanding.
