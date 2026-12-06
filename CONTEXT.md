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
- Information panel: Inactive shows a neutral 48 px browser icon tile, title **Browser inactive**, description **Open the browser to start a session.**, and solid blue text-only **Open**. Working has no central icon, title, description or Open; only the sidebar indicates Working. Error also has no central content or Open; its red sidebar indicator and tooltip remain. This explicit user-approved correction supersedes the earlier contextual Error panel proposal.
- Preserve neutral dark visual identity, original product logo, consistent tooltip surface and timing, readable contrast and distinct hover/pressed/focus/disabled states. No extra decorative elements or arbitrary changes to approved geometry or typography.

The final approved standalone inert HTML prototype is `LazyPrompting_01_Main_Workspace_Locked.html` (SHA-256 `367ea04c94947cd89bdc39bd7526e060cde1baf5b25ee6c2e0e84a2c84483a38`); its design checkpoint and rendered examples are in the user's private Drive workspace. Offline prototype checks covered all 10 simulated Browser states and header alignment at three viewport sizes; this is not installed UI, native/Helium proof or backend status mapping. Repository application source, runtime and engineering readiness holds remain unchanged.

UI design sequence: 01 Main Workspace — **APPROVED / DESIGN LOCKED**; 02 Connections — **APPROVED / DESIGN LOCKED**; 03 Work & Recovery — **APPROVED / DESIGN LOCKED**; 04 In-chat Toolbar — **APPROVED / DESIGN LOCKED**; 05 In-chat Connection Indicator — **APPROVED / DESIGN LOCKED** (supersedes Extension Popup); 06 Confirmation & Permission — **APPROVED / DESIGN LOCKED**; 07 Legacy Interface evaluation — **APPROVED / DESIGN LOCKED**. Subsequent design discussion must preserve the locked scope. No release, native testing or source implementation is authorized by this checkpoint.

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

Category 02 is **APPROVED / DESIGN LOCKED**. See the following category 03 contract for the current design continuation. No application implementation, release or localtest authorization is implied.

## Approved UI/UX — 03 Work & Recovery (design locked)

Final user-approved decision on 6 December 2026 supersedes the earlier contextual Error panel proposal. No extra Work & Recovery surface is needed in the desktop Main Workspace.

- Inactive: retain the approved empty state and text-only Open.
- Working and Error: blank central Information Panel, with activity indicated only by the existing sidebar status dot and tooltip. An Error does not necessarily mean that the browser is damaged.
- No extra dashboard, Review, Recovery or Stop buttons on Main Workspace. Preserve native review, permission, recovery, STOP and uncertain-delivery holds. Required safety interactions outside Main Workspace remain subject to their own authorized design and must not be removed or bypassed.
- The earlier three-row alignment specimen remains explanatory guidance only, not product UI or a permanent legend. Preserve the Foundation and all approved alignment rules; center status dots on the associated text row.

Combined approved design prototype: `LazyPrompting_03_Work_Recovery_Locked.html` (SHA-256 `07233b704708e07601b4500c5c555e6d4df33e76309547c36d21f9c84d5e6948`), derived from the approved 02 Connections prototype by changing only central content visibility and the document title. Private Drive checkpoint supplements this contract. Static inspection only; new Chromium file navigation blocked by administrator. No application implementation, build, native tests or release.

Categories 01, 02 and 03 are **APPROVED / DESIGN LOCKED**. See the following category 04 contract for current design continuation. Preserve all prior locked visual contracts except the explicitly approved Error correction above.

## Approved UI/UX — 04 In-chat Toolbar (design locked)

User approved the final visual design on 6 December 2026. Preserve categories 01–03 and the shared Design Foundation. This is the target Extension presentation, not implemented behavior.

- Keep the original logo and compact horizontal toolbar. Context and Chat are persistent metrics with familiar 16 px outline icons, visible labels and tabular numeric values (e.g. Context ~1.24M, Chat #248). No X prefix or redundant messages suffix. Toolbar height 46 px, radius 6 px, symmetric padding 4 px vertical / 12 px horizontal, 8 px icon/text spacing, 12 px group spacing, 1 px divider (20 px height). Inter 12 px labels, 13 px/600 values. Shared alignment must not shift across states.
- Reserve a separate fixed 88 px timer slot (8 px gap), transparent and empty when not used; no placeholder or hidden slot background. Show timer only while response generation is observed, with 16 px clock icon and tabular 13 px/500 time. Stop displaying it when generation ends or fails. Preserve native and provider-owned controls. Timer must not obscure important warnings.
- Normal: neutral metrics, no extra actions. Near limit: Context and Chat yellow (#EFC46B), explicit Near limit notice. Conversation limit confirmed: both metrics red (#E77C80), Chat limit reached and New Chat. Response error: explicit Response error in red, metrics retain their actual conversation-limit colors, Retry only if safely available. Do not infer a message-count limit. Separate account/model usage caps from conversation-length limits; New Chat must not be offered merely because of a usage cap, possible notice, or high token estimate.
- Status icon 16 px, text 13 px/500, gap 8 px; shared right-aligned action column 96 x 36 px, status/action gap 16 px, radius 6 px. New Chat uses primary #326FC0 with white text. Retry uses #E77C80 text and 16 px refresh icon, red background at 12% opacity and border at 32% opacity. Keep existing trusted-action, native admission, uncertain-delivery, rollover and retry safeguards. Never retry automatically or imply verified delivery. Existing 3.6M near-limit and 4M internal planning thresholds are estimates, not official provider limits.
- Context and Chat tooltip: show on hover after 300 ms and keyboard focus. 232 px width, 12 px symmetric padding, #282D36 surface, #3C4654 border/divider, radius 6 px. Header: 36 px icon tile (#26354A) with centered 22 px outline Layers (Context) or Messages (Chat) icon in #79A9EF; total 16 px/600, unit 12 px. Divider gaps 12 px. Detail rows: 16 px outline icons, 8 px row and column gaps, 20 px row height, 12 px labels and tabular values aligned to a shared right edge. Context: Estimated tokens, You, AI-Answer, Tools, Images. Chat: Messages, You, AI-Answer. No progress bar. Do not invent missing values: show unavailable data as unknown rather than zero. Source currently reads scalar estimates and observed turn counts; detailed token breakdown, full message count and confirmed length-limit signal require verification before implementation.
- Preserve the stable toolbar layout, avoid clipping/overlap at relevant widths; exact responsive breakpoint behavior remains an implementation decision. Respect provider theme integration and existing security boundaries; do not expand data access or intercept private endpoints to implement a visual contract.

Approved reference consolidated into `LazyPrompting_04_In_Chat_Toolbar_Locked.html` (SHA-256 `0f36104bbc0749c1e5438d3fd5892c938ae414f3bef39f3583f5df1649e350e9`) and rendered PNG in the private Drive folder. Inert design fixture with synthetic values; Chromium preview checks at 900, 820, 650, 470, 375 px observed equal bar geometry across five scenarios, no page horizontal overflow, status text fitting and exactly one visible timer. Narrow wrapping and sample values are illustrative. No actual Extension, browser consumer, application build or native tests executed.

Categories 01–04 are **APPROVED / DESIGN LOCKED**. See category 05 for the current design continuation. No application implementation, release or localtest authorization is implied.

## Approved UI/UX — 05 In-chat Connection Indicator (design locked)

User-approved on 6 December 2026. Replaces the Extension Popup as the target user-facing design. Preserve categories 01–04 and the shared Design Foundation.

- A read-only status panel in the chat page, outside the composer, aligned vertically with the input and right-aligned at the page edge. Do not place it inside Ask anything, attach it to the toolbar, cover provider controls or alter the locked toolbar. No routine connection buttons, toggles, dropdowns or popup.
- Panel: fixed 144 x 60 px, 8 px radius; dark reference surface #212121, border #363636, adapted to the provider theme. Title **Status** at 12 px/400, 16 px line height, #B5BBC5 in the dark reference. Status at 13 px/500, 20 px line height. Center both text lines independently on the same horizontal axis; 4 px vertical gap. Center the two-row block vertically. Use a 6 px dot placed 4 px to the left of the status text, vertically centered on its line, without shifting the text center. Inter first, existing fallback stack.
- Connected: #63C49B; Disconnected: #9298A2; Error: #E77C80. Apply semantic color to the dot and status text. Keep the same panel geometry in all states. Report only observed connection state; unknown or pending must not masquerade as verified Connected or Disconnected. Connection metadata does not imply execution readiness or workspace binding.
- Host-owned connection and workspace management remain automatic as the target. The current packaged Helium manifest uses companion/pairing.html as its default popup, including optional nativeMessaging permission provisioning and manual draft review/attach/detach. Removing the routine popup is a design decision, not authorization to remove current capabilities before safe equivalent provisioning, required permission/review and STOP routes exist. The actual status projection and safe consumer integration must be verified before implementation. No new polling, duplicate state owner, or permission expansion.

Approved standalone fixture: `LazyPrompting_05_In_Chat_Connection_Indicator_Locked.html` (SHA-256 `95165f186a36e0744a09af889be7c2cfde3e56eb16b71c1034ca89e96cb8c0d1`) and PNG in the private Drive folder. Chromium design preview measured 144 x 60 px panels, aligned title/status centers, no clipping of dots or horizontal page overflow at 1100, 760, 520 and 375 px; equal composer/panel vertical centers at the two desktop widths. Narrow placement below the composer is illustrative, not an approved new responsive product contract; verify real provider layout without interfering with controls. Simulated connection data only. Application source, installed Extension and native tests unchanged/NOT_EXECUTED.

Categories 01–05 are **APPROVED / DESIGN LOCKED**. See category 06 for design continuation. No application implementation, release or localtest authorization is implied.

## Approved UI/UX — 06 Confirmation & Permission (design locked)

User-approved on 6 December 2026. No additional LazyPrompting goal approval dialog, permission dashboard, custom popup or repeated routine confirmation in the target workflow. Codex is the current intended controller through MCP/Code Mode; preserve the client-neutral MCP contract and host-owned authority. Authorized work must not require redundant manual interaction.

Native admission must independently enforce authenticated identity, explicit user-authorized scope, workspace ownership, grants, expiry/revocation, replay protection, recovery holds and STOP. A client-generated goal is not itself authorization. Missing authorization, scope expansion or unresolved effects must remain blocked until appropriately authorized or reconciled. Preserve mandatory OS/browser permission prompts and initial provisioning. No silent consent or bypass.

Existing native Windows confirmation, optional Native Messaging provisioning, manual review and recovery paths are current source dependencies. Remove redundant UI only after safe equivalent authorization/recovery routes exist and are verified; this design checkpoint does not authorize deletion, bypass or safety policy changes. No new UI fixture is needed. Supplemental private Drive checkpoint: `LazyPrompting_06_Confirmation_Permission_LOCKED.md` (SHA-256 `405ca7ca35326d21dee3e9260fb836a12956999b9a4bf422a9617f156bc3558c`). Source inspection only; application build, installed Extension and native tests NOT_EXECUTED.

Categories 01–06 are **APPROVED / DESIGN LOCKED**. See category 07 for design closure. No application implementation, release or localtest authorization is implied.

## Approved UI/UX — 07 Legacy Interface Evaluation (design locked)

User-approved on 6 December 2026. No new screen. Official Helium is the sole target workspace browser; WebView2 remains the Tauri shell renderer only. Desktop owns the approved Main Workspace and Connections. Helium owns its browser navigation, tabs, history, bookmarks, downloads and site permissions. The Extension owns the approved In-chat Toolbar and In-chat Connection Indicator.

Retire duplicate embedded browser UI, Focus mode, Work/Recovery dashboard, separate progress and routine diagnostics panels from the target presentation. Manual prompt controls, connection popup and repeated approval dialogs are not part of normal target operation. Existing source dependencies must not be deleted until safe equivalents are authorized and verified. Preserve native workspace identity and saved conversation binding (not interchangeable with ordinary browser bookmarks), admission, permission, recovery, uncertain-delivery holds, STOP and public MCP contracts. Do not silently migrate profiles or bypass required consent. See project policy and the active engineering readiness owner.

All seven categories and the Design Foundation are **APPROVED / DESIGN LOCKED** at design scope. The combined category 03 prototype supersedes the earlier central Error-panel presentation in category 01. Category 05's independently centered text is the specific exception to the generic status-group alignment rule. Existing approved category-specific geometry takes precedence over general spacing rules. Categories 06–07 require no additional screens.

Supplemental private Drive checkpoint: `LazyPrompting_07_Legacy_Interface_LOCKED.md` (local authored file SHA-256 `6893005eab70ccea3fc59e1f5a6976a39af4a3fd284aeb64cd76f35f2d416d5f`). Source review only; no application implementation, deletion, build, installed Extension, CI, native test or release. Actual status and metric mapping, provider layout integration, safe permission/recovery/STOP equivalents and legacy consumer migration remain implementation/validation gates. Full unattended provider transport remains blocked at the reviewed engineering state. Existing source readiness and PC-local holds remain unchanged.

Design phase: DONE. STOP at approved design scope; implementation requires separate explicit authorization and dependency reconciliation.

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

