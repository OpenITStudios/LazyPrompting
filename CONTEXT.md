# LazyPrompting — Stable Product Context

## Mission

LazyPrompting is a Windows app with **ten browser workspaces for ordinary persistent chats on the selected provider**. Its goal is to submit a prompt, interpret the completed chat reply, and submit a relevant follow-up in the same chat until the goal is reached or the operator's stop condition is met. Project context comes from the project's existing GitHub records. See the [canonical product goal](docs/architecture/extension-workflow.md).

## Selected product boundaries

- Any authenticated MCP-capable AI may request an approved, scoped goal; deterministic coordination remains native-host owned. The currently selected provider's ordinary persistent chat is the only conversational destination (no Temporary Chat or Work). The original persistent conversation is preferred after crashes; unverifiable session identity requires manual recovery, not silent replacement. consumer chat automated transport is **NOT AVAILABLE**. GitHub/source and native checkpoints, not chat history, provide engineering evidence. See [universal chat-first product contract](docs/architecture/extension-workflow.md).
- The installed four-tool MCP facade is client-neutral. Existing `goal_run.*` is a separate coding feature that runs Codex V1 tasks/worktrees using Codex App Server with provider account sign-in. Dormant `agent_run.*` V2 permits prepared scope/status with **no worker dispatch**. Proposed `chat_goal.*` is separate and NOT REGISTERED. The former standalone MCP and arithmetic probe entrypoints are retired; historical evidence remains in Git.
- Tauri/Rust hosts the Windows desktop; Svelte renders the UI. The operator has ten logical workspace slots. Official Helium is the sole target workspace browser, using its own shared browser-managed profile; WebView2 renders the Tauri application shell only. The older embedded workspace implementation is pending removal.
- The installed Windows MCP facade and desktop-owned Node gateway are distinct trust/process paths; see [MCP ownership](mcp/ARCHITECTURE.md). Lightpanda and standalone Playwright launch paths have been removed from active source; embedded WebView2 consumers remain pending migration.
- MCP/Code Mode is the primary operating interface. After authorized provisioning and goal admission, normal connection, workspace and recovery operations require no user intervention. No copy/paste pairing, manual tab attachment or repeated UI confirmation in an admitted job; Tauri provides optional manual control, monitoring, configuration and STOP through the same native core; MCP-first is not MCP-only. Missing permission or unverifiable state blocks the affected operation. Existing manual access remains optional, not unattended acceptance.
- Native host owns process identity, approvals, scope, grants, cancellation and durable recovery. Neither renderer state, model output nor MCP initialization constitutes authorization.
- Deterministic decisions come before model inference; per-goal context, concurrency, tokens, retries and STOP conditions are bounded.

## Approved desktop UI/UX — Main Workspace (design locked)

User-approved on 6 December 2026. This is the **target presentation contract**, not a statement that the current source implements it. Baseline source: `7117fcaf2404b1863f0fc23ecc117a9fffb4f4d2`. Preserve approved UI during other work. Do not alter this design or add visible controls without explicit user approval; implementation itself requires separate authorization.

- Keep the 10 Browser workspaces in an always-visible 178 px desktop sidebar. No Focus, sidebar footer, legend, or Recovery tools in the main view. Preserve backend recovery, permission and STOP; design their appropriate access under Work & Recovery separately.
- Inter first, Segoe UI/system fallback. Shared section heading row: 14 px/500, 20 px line height, 20 px vertical and horizontal spacing (61 px including separator). Workspaces and selected Browser headings share the same baseline and divider. Workspace count is 12 px/400 and aligned to the status-dot center column.
- Browser rows: 36 px height, 6 px gap, 12 px horizontal padding, 10 px icon/text gap, 13 px/500 navigation; familiar neutral outline Browser icon, subtle selected background without outline. Solid 6 px dots: green Working (#63c49b), red Error (#e77c80), gray Inactive (#9298a2). Status tooltip on hover (300 ms) and keyboard access; accessible name includes status. No additional status symbols or permanent legend.
- Top bar: one global connection indicator, green Connected, red Error, gray Disconnected. Hover detail uses only the user-facing names **Client** and **Browser** with their statuses. No duplicate status indicator in the selected Browser header. Do not confuse connection with execution readiness or display stale/unknown activity as verified inactive.
- Information panel: Inactive shows a neutral 48 px browser icon tile, title **Browser inactive**, description **Open the browser to start a session.**, and solid blue text-only **Open**. Working has no central icon, title, description or Open; only the sidebar indicates Working. Error has no Open and retains contextual issue information (no invented cause; detailed recovery design remains separate).
- Preserve neutral dark visual identity, original product logo, consistent tooltip surface and timing, readable contrast and distinct hover/pressed/focus/disabled states. No extra decorative elements or arbitrary changes to approved geometry or typography.

The final approved standalone inert HTML prototype is `LazyPrompting_01_Main_Workspace_Locked.html` (SHA-256 `367ea04c94947cd89bdc39bd7526e060cde1baf5b25ee6c2e0e84a2c84483a38`); its design checkpoint and rendered examples are in the user's private Drive workspace. Offline prototype checks covered all 10 simulated Browser states and header alignment at three viewport sizes; this is not installed UI, native/Helium proof or backend status mapping. Repository application source, runtime and engineering readiness holds remain unchanged.

UI design sequence: 01 Main Workspace — **APPROVED / DESIGN LOCKED**; 02 Connections; 03 Work & Recovery; 04 In-chat Toolbar; 05 Extension Popup; 06 Confirmation & Permission; 07 Legacy Interface evaluation. Subsequent design discussion must preserve the locked scope. No release, native testing or source implementation is authorized by this checkpoint.

## Approved UI/UX — Design Foundation (design locked)

User-approved on 6 December 2026 as the common presentation standard across LazyPrompting's seven UI/UX categories. The locked Main Workspace contract above remains unchanged. This is a design standard, not implemented source or permission to redesign, change behavior, release, or run native tests. Apply where relevant; retain OS/browser-owned controls and safety requirements. Any exception affecting an approved design requires explicit user approval.

### Palette — Neutral Dark / Blue Accent

| Role | Hex |
| --- | --- |
| Background | `#14161A` |
| Panel | `#191C21` |
| Elevated | `#202630` |
| Border | `#2A2E35` |
| Hover | `#242830` |
| Selected | `#26354A` |
| Primary | `#326FC0` |
| Accent | `#79A9EF` |
| Text | `#E7E9EE` |
| Secondary | `#B5BBC5` |
| Muted | `#A2A9B4` |
| Tooltip | `#282D36` |
| Green — Connected / Working | `#63C49B` |
| Red — Error | `#E77C80` |
| Gray — Disconnected / Inactive | `#9298A2` |

### Typography

Use `Inter, "Segoe UI", system-ui, sans-serif` in that order. Do not introduce additional fonts.

| Role | Size | Weight |
| --- | --- | --- |
| Brand | 14 px | 600 |
| Information title | 16 px | 600 |
| Section heading | 14 px | 500 |
| Navigation | 13 px | 500 |
| Standard text | 13 px | 400 |
| Secondary information, count, status and tooltip | 12 px | 400 |

### Layout and spacing

| Foundation | Standard |
| --- | --- |
| Base spacing | 4, 8, 12, 16, 20, 24 px |
| Control height | 36 px |
| Control radius | 6 px |
| Navigation gap | 6 px |
| Standard icon | 16 px, familiar outline |
| Status indicator | 6 px, solid |
| Divider | 1 px |
| Top Bar | 52 px |
| Section Header | 20 px vertical and horizontal padding; 20 px line height; 61 px including divider |
| Desktop sidebar | 178 px, always visible |
| Tooltip | 12 px / 400, 17 px line height, 6 px radius, 7 px vertical / 10 px horizontal padding |
| Hover delay | 300 ms |

### Control and interaction states

| Role | Standard |
| --- | --- |
| Primary default | #326FC0, white text |
| Primary hover | #3D7BCE |
| Primary pressed | #285DA4 |
| Focus | 2 px #82AEF0 outline |
| Disabled | #282D36 background, #939BA8 text |
| Navigation default | Transparent |
| Navigation hover | #242830 |
| Navigation selected | #26354A; no decorative outline |
| Navigation pressed | #303F54 |
| Selected hover | #2C3D53 |
| Tooltip border | #3C4654 |

Use familiar consistent icons, preserve the original logo and use semantic colors only for actual states. Status tooltips, accessible labels and keyboard access remain required. Avoid redundant information, decorative controls, extra panels, legends or unneeded UI. Preserve common alignment, hierarchy, contrast and distinct hover/pressed/focus/disabled states. Do not equate connection status with execution readiness. Preserve the native recovery, permission and STOP contracts.

Reference: approved Main Workspace standalone prototype identified above. The user-approved foundation is the cross-category default, while the locked category-specific contract governs its own exact details. The private Drive reference copy is supplemental; this file remains the canonical design owner. Actual implementation, font availability on the target system, real status mapping and native QA remain unverified.

## Approved UI/UX — Universal spacing and alignment (design locked)

Apply the shared spacing scale (4, 8, 12, 16, 20, 24 px; 32 px for major section separation where needed). Exact locked component dimensions take precedence. Use symmetric vertical padding, shared baselines and grids for peer elements, equal gaps for equivalent items, and closer spacing within related groups. Use equal gaps before and after dividers where applicable. Define line heights and consistent control geometry; avoid stacking margins and padding unnecessarily.

For label/value rows use a shared grid: labels align left, values align to the same right edge regardless of text length, with consistent columns and vertical centering. Treat a status dot and its text as one group. Review symmetry, alignment, gaps, clipping, overflow and overlap at relevant widths and states before design acceptance.

## Approved UI/UX — 02 Connections (design locked)

User-approved on 6 December 2026. Preserve the locked Main Workspace and Foundation. One global top-bar indicator: Error takes precedence over Disconnected, then Connected only if both Client and Browser are verified connected. Use the existing semantic colors. Unknown/pending observations must not be reported as verified Connected or Disconnected; neutral dash remains a proposed fallback pending real status mapping. Browser metadata connection does not prove execution readiness.

- Read-only hover/focus detail with heading Connections and exactly two rows, Client and Browser. No Connect, Refresh or Disconnect buttons in the tooltip; no separate Connections page. Hover must not initiate connections or add polling. Preserve existing native connection, recovery, permission and STOP mechanisms.
- Panel width 220 px; symmetric padding 12 px; heading and row height 24 px; row gap 8 px; 1 px divider with 8 px gaps on both sides. Use shared 110 px right column, 8 px column and dot/text gaps, left-aligned labels, right-aligned status groups, Inter 12 px, 6 px dots and locked tooltip surface, radius and 300 ms delay. Keyboard access retained.
- Approved inert prototype: `LazyPrompting_02_Connections_Preview.html`, SHA-256 `2538a731079a7696e9d3ade820df6feee838e96ef1cd0526835d3dbbda851670`. Private Drive checkpoint and two rendered examples are supplemental. Prior Chromium preview observations are simulated design evidence; real Client observation, transitional status mapping, implementation and native acceptance remain unverified.

Design progress: 01 and 02 **APPROVED / DESIGN LOCKED**. Next design discussion: 03 Work & Recovery. No application implementation, release or localtest authorization is implied.

## Approved UI/UX — 03 Work & Recovery (partial design checkpoint)

User approved the contextual status direction and corrected alignment specimen on 6 December 2026. Preserve 01 Main Workspace, 02 Connections and the shared Design Foundation unchanged.

- Inactive retains the locked empty state and Open action. Working retains the empty central area and sidebar indicator. Error shows the verified issue and relevant recovery action, without an invented cause.
- No persistent Work & Recovery dashboard, duplicate work summary, separate GitHub progress panel or normal-use diagnostics. Draft review is contextual; continuity remains system-owned subject to existing holds. Preserve native recovery, review, permission and STOP mechanisms. Never retry uncertain delivery.
- The three-row specimen is explanatory guidance, not an extra product panel or permanent legend. Use the existing Foundation: a shared 6 px indicator column and flexible text column; center the indicator on the 20 px title row, not the full group. Title and description share their left edge. Symmetric 20 px container padding, 12 px indicator/text gap, 4 px title/description gap and 16 px group gap. Inter title 14 px/500 and description 13 px/400, both 20 px line height; existing semantic colors. Apply the universal alignment rules to previews as well as product surfaces.
- Private Drive reference: `LazyPrompting_03_Work_Recovery_Alignment.html` (SHA-256 `06200ab23aabd865a4e93fd3ad46f3ac69e9588c7887b7a47c1b586d281a2196`) and `LazyPrompting_03_Work_Recovery_Checkpoint.md`. Standalone explanatory HTML, not implemented UI or runtime evidence.

Design progress: 01 and 02 fully locked; 03 contextual direction and alignment approved, detailed recovery interactions pending. Exact error presentation, safe action mapping, uncertain-send recovery, draft review and reachable STOP control remain to be resolved before full category acceptance. No application source implementation, release or localtest authorization is implied.

## Source and evidence boundaries

Source contains legacy desktop browser controls, Rust MCP/IPC host, Node gateway, supervised Codex goal runs, preview integration and tests. The Helium-only migration is tracked in current state; legacy source is not target architecture. The former source-only handoff description is historical: selected native Windows and staged-gateway checks are recorded in the [archived checkpoint](docs/operations/history/2026-11-10-full-checkpoint.md). This statement **does not** certify the current revision or full installed ten-workspace end-to-end acceptance.

Use [current state](docs/operations/current-state.md) for the single live continuation and proof limitations. Keep stable rules here; do not append task-by-task progress. This project's active authority is user-selected `Local`; `main` is stable and `Harness` remains preserved.

## Canonical owners

- `AGENTS.md`, `GITHUB_RULES.md`: agent, branch, security and proof discipline.
- `README.md`: product-facing overview and development entry.
- `mcp/ARCHITECTURE.md`: MCP surface and source ownership.
- `docs/architecture/system-contract.md`: intended trust and transport gates.
- `docs/architecture/extension-workflow.md`: selected chat-first product and exact role/transport requirements.
- `docs/architecture/codex-chat-workspace-plan.md`: historical Codex-specific design, not the current product authority.
- `docs/operations/current-state.md`: only active status and next action.
- `docs/validation/README.md`: verification and acceptance selection.

