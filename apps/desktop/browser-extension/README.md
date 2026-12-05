# LazyPrompting Workspace Extension — Synthetic Fixture

**Source prototype only; not installed or activated in WebView2.**

This narrowly scoped Manifest V3 extension demonstrates that a prompt can be
inserted into an editable composer and an explicit Send button can be clicked
**without screenshot, OCR, Computer Use or another language model**.

## Scope

- `manifest.json` matches **only** loopback `http://127.0.0.1/*`.
- `content-script.js` is inert outside `/fixture-chat/` and rejects all
  non-fixture origins, unsolicited content-page commands, invalid IDs, occupied
  composer fields and duplicate prompt IDs.
- `background.js` caches only event metadata, not page content, user prompts,
  assistant answers, cookies, tokens or network traffic.
- The fixture UI produces `INPUT_ATTEMPTED`, `GENERATING`,
  `UI_COMPLETED_OBSERVED`, `ERROR`, `INTERRUPTED` and `UNKNOWN`.
  These events are **not** chat final-turn receipts.
- The prompt ID cache is ephemeral. Actual durable reservation belongs to
  `src/prompt/prompt-outbox.mjs` and must be validated by a trusted native host.
- The test-only `LP_FIXTURE_RESET` input represents a verified prior cycle
  and MUST NOT be forwarded from an untrusted page or model in production.

## Verification and integration prerequisites

Run `npm run test:browser-extension-fixture` for a synthetic DOM/Chrome-runtime
test. The fixture page is at `tests/fixtures/chat-ui/`. A real WebView2
extension installation has **not** been demonstrated by this test.

The native WebView2 fixture loader is retired. The retained assets are offline test fixtures only, not an installation path. Helium Companion is the active browser integration. Do not expose web-originated approval flags.

The final selected chat-site adapter and unattended loop remain gated by documented
host authorization and policy verification. A separate send-only UI action is
not the same as extracting the chat response; neither provides an
authoritative accepted-turn callback.

See [control design](../../../docs/architecture/codex-chat-workspace-plan.md)
and [QA gates](../../../docs/validation/codex-chat-workspace-gates.md).

## Chat composer candidate (not activated)

The separate source file `src/browser/chat-send-candidate.mjs` models
the **send-only** mechanism for the intended target origin. It checks one
exact origin, explicit native-host admission and independent completion-verification callbacks, workspace/epoch/prompt
identity, empty editor, and actionability, then fills the candidate textarea
or contenteditable and clicks Send once. It returns `UI_ACTION_ONLY`: a click
is not evidence that chat service accepted a turn.

It is **not imported by this extension**, enabled in Tauri, registered in MCP,
or tested against a live chat service DOM. The candidate selectors and React editor
compatibility require real-site acceptance; a native admission callback must
be authenticated and host-owned, never a model-provided Boolean.

Run `npm run test:chat-send-candidate` for the source-only 27 assertion
test against a synthetic DOM. No chat service output is read.

## Retired native WebView2 fixture route

The former installed debug-only MCP send/status capabilities and native bridge state are removed. The native pipe rejects the old request field; the original fixed synthetic DOM script is retained only for offline VM regression. The separate Node test bridge and loopback extension remain available for isolated tests, not normal MCP startup or chat service transport. See [historical native fixture QA](../../../docs/validation/chat-fixture-native-webview-2026-11-11.md). Current retirement regressions are authored, NOT_EXECUTED.

## Offline fixture integrity

The original loopback manifest and scripts retain their independent hash checks in `npm run test:fixture-extension-integrity`. The installed desktop no longer loads them. Old fixture enable/path configuration is rejected rather than redirected into the signed-in workspace profile. Existing profile data is untouched. The ordinary legacy desktop Companion loader remains byte-pinned until its UI consumers migrate. No installed test has been run.
