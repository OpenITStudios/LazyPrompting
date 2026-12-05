# Architecture Router

Start with the smallest boundary that owns the question. Proposed designs and previous implementation notes are supporting references, **not** live status owners.

| Concern | Canonical entry |
| --- | --- |
| Entire product / platform / selected transport | [System contract](system-contract.md) |
| Code Mode–first runtime and packaging | [Code Mode runtime](code-mode-runtime.md) — source design, read-only limits and validation gates |
| **Universal MCP clients, worker adapters, and OS portability (PROPOSED)** | [Universal Agent Orchestrator](universal-agent-orchestrator.md) — source inventory, v2 contracts, security, migration; not installed acceptance |
| **Selected product: any compatible AI client → ordinary persistent chat** | [Universal selected chat service workflow](extension-workflow.md) — selected role/goal/transport contract; live automatic selected chat service transport remains blocked |
| Former Codex-specific selected chat service workspace proposal | [Historical Codex chat control design](codex-chat-workspace-plan.md) — supporting historical feasibility/fixture source; superseded as product owner |
| Browser extension / alternative engine provenance | [Research and source matrix, 2026-11-11](research-browser-control-2026-11-11.md) (reference only) |
| MCP surfaces, protocol owners and retired entrypoints | [MCP architecture](../../mcp/ARCHITECTURE.md) |
| Native v2 provider scope, operator approval and STOP (source-only) | [Native Agent v2 authority](agent-v2-native-authority.md) — distinct from Codex v1 and not an execution grant |
| Windows worker AppContainer / Job Object source | [Native worker isolation](agent-v2-native-worker-isolation.md) — suspended-process source only; no live worker or filesystem/network sandbox acceptance |
| Native IPC, gateway and UI grants | [MCP UI control](mcp-ui-control-contract.md) and [gateway lifecycle](gateway-lifecycle.md) |
| Multi-session Codex runs and worktrees | [Goal-run MCP](goal-run-mcp.md) |
| **Worker feedback: source, attestation, result and QA separation** | [Trusted worker feedback boundary](worker-feedback-trust-boundary.md) — source-only gate; never chat website extraction |
| Continuation decisions and stop logic | [Supervisor state machine](supervisor-state-machine.md) |
| Prompt and checkpoint composition | [Continuation protocol](continuation-protocol.md) and [durable response runtime](durable-response-runtime.md) — separate generic/goal-specific settlement boundaries |
| Ten desktop workspaces | [Desktop product](desktop-multi-browser-product.md) and [multi-workspace isolation](multi-workspace-isolation.md) |
| Helium-only browser target / remaining migration | [Current browser/MCP implementation](browser-and-mcp-implementation.md); [historical provider comparison](browser-provider-selection.md) and [shared native profile](shared-profile-native-contract.md) |
| UX source/design contracts | [Desktop UI design system](desktop-ui-design-system.md) |

## Supporting implementation topics

- **Supervisor, recovery, response:** `adaptive-*`, `durable-*`, `handoff-*`, `prompt-*`, `response-*`, `scheduler-*`, `trusted-*`, `uncertain-*`, `workspace-health-*` and other focused design notes in this directory.
- **Browser and transport:** [Browser/MCP implementation](browser-and-mcp-implementation.md), [native browser lifecycle](native-browser-instance-lifecycle.md), [shared browser preinstall gates](shared-browser-preinstall-gates.md), [tab recovery](shared-browser-tab-recovery.md), [webview verification](webview-preinstall-verification.md), [transport gate](transport-feasibility-gate.md).
- **Legacy proposals / early source-first plans:** [Runtime integration](runtime-integration.md) and [source completion plan](source-completion-plan.md) document historical assumptions; current code and [active checkpoint](../operations/current-state.md) take precedence.

Use [governance](../governance/README.md) for authorization and security, [validation](../validation/README.md) for proof, and [operations](../operations/README.md) for continuation. This router does not install or activate components.
