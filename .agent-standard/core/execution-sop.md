# SOP — Universal Agent Workflow

**Owner:** AgentSkill. **Status:** normative v0.1.0-draft. A task need not execute every stage; stages are logical checks, not demands for extra artifacts.

## Adaptive workflow — proportionate checks

Use one workflow: **Understand → Solve → Verify → Close**. These are logical checks, not additional stages, turns or artifacts. Work directly on a clear bounded task; expand source inspection, alternatives and review only when actual uncertainty, dependencies or risk require it.

**Never waive branch, permission, security, compatibility or proof checks for speed.** A short security or contract change can require deeper review. Retain the existing `TRIVIAL/NORMAL/CRITICAL` commit-message tiers by change risk. Prefer one coherent acceptance unit per commit; separate independent milestones only when justified.


## Understand

### Identify the actual work surface

- `CHATGPT_GITHUB`: ChatGPT conversation using GitHub for complete source architecture/integration. **No localtest request, no GitHub Actions/cloud CI workaround.** Never stop early to demand localtest while available source work remains.
- `LOCAL_PC_AGENT`: actual user-PC workspace controlled by a verified Claude Code, Codex CLI/IDE or OpenCode session, with separately chosen `LOCAL_VALIDATION` phase. Only this surface can provide actual user-PC execution proof.
- `UNKNOWN_SURFACE`: fail closed for local execution; finish safe read/source work.

See `work-surfaces-and-phase-gates.md` and `host-identification.md`. A model name, repo URL or branch `Local` does not define the work surface.

### Continuity boot for returning GitHub tasks

When the user says "lanjutkan" or starts a new conversation, use `commit-continuity-and-recovery.md`: derive the **same topic** from the user, pin the selected ref/HEAD and read current source/holds first. Read historical commit continuity fields only when current source, status or accepted decisions leave a material gap. Resume the smallest permitted work; the newest Git commit may belong to a different topic and is never a task instruction.

### Current authority
Capture `repo`, `selectedRef`, `currentHead`, `userGoal`, `userScope`, `authorizedEffects`, `profileVersion`, available tools and active holds. A read-only request needs no mutation pipeline. Resolve the present owner from actual source, not recency of commits.

### Determine authorized effects

Inspection, audit, research and design are read-only unless separately authorized. Validation does not authorize repair. Source changes and domain production require current intent and applicable permissions. Promotion, packaging, deployment and release remain separately controlled. No task-mode or complexity classification is required.

### Route once
Resolve first wrong semantic owner. Read root/profile, relevant canonical documentation and one primary `SKILL.md`. Use helper skills only for independently needed capability; avoid preloading every skill and avoid duplicate router roles. Verify every skill's positive/negative trigger and host capability.

### Define acceptance
`Goal → observable acceptance → forbidden shortcuts → selected owner → inputs/evidence → allowed actions → verification → STOP`. Record assumptions that affect implementation; do not manufacture requirements. For material work, derive acceptance from the intended use and authoritative contract, including relevant failure behavior and preservation constraints. Apply goal lock throughout the workflow, not only at Close. For complex work add non-goals, architecture boundaries, affected consumers and rollback conditions.

### Clarification and broad research — before material implementation

Use the `decision-routing-and-ownership.md` readiness decision after examining **already available** user context and current source; do not start with a generic questionnaire.

1. **Interpret:** identify the intended result, existing problem, limits/non-goals, affected owner, acceptance and permission. Distinguish user instruction, current repo source, external evidence and agent inference.
2. **Inspect before asking:** read the selected source/ref and relevant callers when warranted; reuse previously approved decisions and do not ask the user to repeat available information.
3. **Research when material or explicitly requested:** search relevant original maintainer repositories and exact files, official vendor/standards documents, and genuinely independent alternatives. On an explicit broad/deep research request, **expand beyond the first credible answer** to other implementations, maintainer discussions, empirical or community evidence where they may affect the design. Look for contradictions, known limits and counterevidence. Search results and mirrors are discovery, not original-source proof.
4. **Synthesize:** compare serious approaches on applicability, tradeoffs, actual source evidence, safety/compatibility and remaining gaps. Prefer a decision-oriented comparison over a large undifferentiated link list; do not claim an exhaustive or up-to-date survey without supporting coverage.
5. **Discuss material unknowns only:** offer a concrete interpretation and meaningful alternatives. Ask **one decision-changing question per turn** only when the answer changes the deliverable and context cannot settle it. If the user requested design discussion first, remain read-only until the design decision is clear.
6. **Gate and stop:** continue searching while a plausible relevant source family, alternative or conflict could change the decision. **Do not stop after the first convenient result.** Stop when the significant original and alternative sources have been considered, their key contradictions addressed or disclosed, and further targeted searching has little decision value. If critical access remains missing, state `RESEARCH_INCOMPLETE`, not `FULLY_RESEARCHED`; choose `DISCUSS_FIRST` or `BLOCKED` as appropriate.

**Do not implement a materially ambiguous design merely because sources were found.** A mature research summary is not an implementation authorization. Conversely, do not delay an already clear small fix with broad research, unnecessary interviews or new plan files. Preserve ChatGPT/GitHub source-only and test-on-hold restrictions.


## Solve

### Bounded reasoning with the selected model

Use the user's selected model and effort; do not require escalation to a higher reasoning mode.

For a clear known-owner task, use one compact pass. If context, dependencies or tool capacity require decomposition, establish shared contracts and order coherent acceptance units by dependency. Keep mutually dependent changes (including cycles) together; combine adjacent units when separation adds no verification value. Retain evidence and unresolved assumptions; integrate against original acceptance and affected consumers. Never publish a broken intermediate state or lower a gate to fit model capacity. Resolve material uncertainty with the smallest discriminating evidence or one decision-changing question; otherwise block the affected action.

### Progress after readiness

Once goal, acceptance, authorization and prerequisites are clear, execute the first unfinished authorized unit in the same turn when feasible. Verify it before advancing; commit coherent units when authorized. Reopen settled decisions only for changed intent or new material evidence. Before ending the turn, check the requested outcome against actual actions and receipts. If a safe authorized action remains feasible, perform it now instead of reporting CONTINUE. If execution is genuinely interrupted, identify the observed limit and retain the next action; never invent tool unavailability. A status-only reply without an attempted feasible action is an omission, not progress or a blocker. If interrupted, retain completed evidence and the next unfinished action in the existing checkpoint. Use `tool-contracts-and-reliability.md` for bounded reads and recovery; continue independent safe work and report any exact unfinished item. Do not predict hidden model or tool budgets.

### ChatGPT-GitHub source efficiency

Use the read/write/receipt selection in `tool-contracts-and-reliability.md` and source-reuse rules in `context-and-session-continuity.md`. If exact source remains present and its blob is confirmed unchanged, reuse it; do not repeatedly fetch identical files, all Skills or long history. When HEAD changes, inspect affected paths and refresh only stale owners. A hash or summary without source content is not sufficient.

Prepare related changes and necessary regression source together. Do not create extra reports, validators or cleanup rounds without material acceptance value. Refresh HEAD and permissions before mutation; inspect the actual branch, parent, changed files and relevant source after writing. **Reducing tool calls never justifies unsafe writes, missing dependencies, skipped permissions or false proof.**

### Execute only authorized effects
Before each mutation perform the action-level preflight in `permission-and-security.md`. Check selected ref, current HEAD, file owner and hold. Prefer one coherent change, no duplicate state or framework stacking. Changes with irreversible effects need the actual platform's approval capability and user authorization.

### Failure and recovery
Diagnose source failures using `engineering-and-review-methods.md`; recover tool failures using `tool-contracts-and-reliability.md`. For interruptions use the checkpoint in `context-and-session-continuity.md`. Reconcile current source before retrying; revalidate at the matching proof ceiling.


## Verify

### Proof ceiling
Use `evidence-and-recovery.md`. Source-level inspection can prove source properties only; an authored test cannot prove executable behavior. If tests are held, do not run them. Verify negative cases, preservation of critical invariants and affected consumers at the available level; never dilute a gate.

### Commit/object evidence reconciliation

When reporting a material GitHub commit, confirm the selected branch and exact commit identity through the **current GitHub source connection**. Check real parent/changed paths, partial file pages, and the user-approved scope. A commit-body syntax check or offline snapshot assessor is **not** an authenticated GitHub read, source-semantic acceptance or localtest. See `commit-continuity-and-recovery.md`.


## Close

### Goal lock, scope guard and terminal STOP

**Canonical owner of goal completion.** At task start, retain a small internal decision contract: `USER_GOAL | REQUIRED_RESULT | ACCEPTANCE | SCOPE/NON-GOALS | AUTHORIZED_ACTIONS | PROOF_CEILING | STOP`. Derive it from actual user intent and current project source; do not make every small task a new spec, checklist, issue or user questionnaire. In long conversations, preserve this contract through compaction rather than replacing the original goal with the newest interesting detail.

Before any **newly discovered subtask** or another round of changes, classify its necessity:

- **REQUIRED_FOR_ACCEPTANCE:** needed to deliver the requested result or fix an affected caller, interface, security invariant or material regression. Do the smallest complete in-scope correction and verify only the affected evidence. A missing essential consumer or security check is **not** “minor polish”.
- **BLOCKER_OR_CONFLICT:** directly prevents safe completion, requires different authorization, or exposes a material unresolved risk. Diagnose and resolve only within current permission; otherwise report the concrete blocker and stop the forbidden action.
- **OPTIONAL_OR_UNRELATED:** minor style tweaks, speculative abstractions, extra logging, new framework/agent/router, exploratory “while here” fixes, broad cleanup or further analysis with no decision value. **Do not implement or automatically queue them.** Mention at most one material separate suggestion if it affects the user's next decision; otherwise omit.

**Terminal STOP decision:** after the user-visible result exists, scoped acceptance and preservation checks are satisfied **at the currently available proof ceiling**, authorized GitHub source changes are committed and reconciled if applicable, and no material in-scope blocker remains, set the scoped work `DONE`, report actual proof, and **STOP**. Do not reopen it for small aesthetic preferences, one more audit, version churn, new agents, extra test infrastructure or open-ended polish. Do not turn a historical `Next` into authorization for a fresh task.

**Reporting decision:** STOP = completed scope with no actionable follow-up presented; CONTINUE = authorized in-scope work interrupted by an actual turn boundary or user-requested pause; name the remaining action and known limit, without inventing a cause; BLOCKED = currently requested work cannot proceed because a concrete permission/evidence/dependency gate is missing; PROPOSED = a separate future task recommended after a completed read-only audit or discussion, **not authorized for implementation**. A scoped audit may be `DONE` while the final user-facing label is PROPOSED. Never write "Next step — STOP" and then instruct the user to start another task. Keep the final label accurate without changing task authorization.


If local/native checks are held in `CHATGPT_GITHUB`, do not keep coding or request localtest merely to obtain runtime PASS; state `SOURCE_COMMITTED / LOCAL_TEST_DEFERRED` where accurate and stop at the source boundary. Conversely, do **not** stop early while an essential source defect or affected consumer still blocks the authorized specification. If the user explicitly gives a **new goal**, begin a fresh scoped decision instead of silently extending the completed one.

### Material Git commit and future ChatGPT recovery

For material changes, select **NORMAL** (five continuity fields) or **CRITICAL** (seven fields) according to real scope; reserve **TRIVIAL** for proven one-word non-policy documentation edits. Apply `commit-continuity-and-recovery.md` and the existing proof ceiling. A commit history note is not localtest, deployment authorization, or a new user instruction. Recovery is branch- and work-topic-scoped, with current status/source winning over old Next.

### Source-to-local phase transition (not automatic)

Do not impose a localtest step between source features. In ChatGPT/GitHub, finish agreed architecture and integration, document source-only evidence, author relevant tests, and produce one source-ready handoff when genuinely complete. Do not demand immediate user action. Local validation starts only when the user explicitly chooses an actual local PC agent and the prepared source revision is reconciled.

### Report and STOP
**User-facing presentation must follow `user-facing-communication.md`:** answer first; write for the reader, not for the tool log; use a compact start-to-end diagram for complex flows when it is clearer; make technical details optional and never obscure uncertainty or source-only proof.
Return concise: goal/result, repository/ref+SHA, changed owner/files, checks actually run and outcomes, pending proof, known risk, next authorized dependency. Use the reporting decision above. Stop the affected action when denied or retries add no evidence.
