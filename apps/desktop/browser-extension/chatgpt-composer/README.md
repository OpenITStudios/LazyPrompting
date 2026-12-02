# LazyPrompting Companion — shared Helium / WebView2 extension

One canonical MV3 extension, one inline toolbar, no Settings, storage permission,
background worker or periodic polling. Both browser surfaces use the same source.

## History

Keep the latest six mounted structural turns (approximately three exchanges).
Older turns are hidden reversibly using CSS; no chat content is removed or fetched.
There is no history reveal control. Disable the extension and reload to use
the original full history. Preserve focus, selection and active streaming;
defer collapse when the retained boundary is below the viewport top.
A deferred collapse may retry on scrollend. Native browser scroll anchoring
remains in charge; no forced scroll, per-turn height measurement or batch timer.
Normal append changes only newly excluded turns; structural replacement
reconciles the mounted list. The three-exchange target may temporarily be
exceeded for safety. No fixed 3,000-turn cutoff for history.

## Initial load

The shared manifest starts at document_start. The single observer processes
structural history changes before the deferred toolbar starts at DOMContentLoaded.
On the initial document load only, before user interaction, the first supported
collapse skips the boundary layout read; subsequent changes retain scroll protection.
SPA navigation uses the normal protected history path. No page blocking or network
interception. React creation and parsing costs remain outside Companion control.

## Monitoring and controls

- Context is the separately installed Usage Meter's rendered token estimate,
  or — when unavailable. It is not an official context limit.
- Chat counts contiguous mounted indexed turns from the beginning, or —.
- One status slot: Limit hit, Error, Possible limit, New Chat unavailable
  when navigation fails, Switch chat at 4M estimated tokens, otherwise hidden.
- Retry requires a trusted user click and a unique visible enabled native
  retry control, no active generation or limit, and the current conversation.
- New Chat is manual navigation only; previous chats stay intact.

A single coalesced observer separates structural turn changes from meter and
alert signals. Meter-only updates reuse the last error state; URL validation is cached until navigation. History and counter share one structural read; ordinary streamed
text does not trigger a history pass. No settings persistence or history timer.
The independent Usage Meter remains outside this extension's processing.

## Background workload

When the document is hidden, defer metric text and theme updates while preserving
history processing and the native-readable status. Resume visual updates once
on visibility restoration. Detached history boundary and latest-turn references
are released on mutation delivery. No additional observer, polling or cache of
message content. This does not stop ChatGPT or the independent meter's own work.

## Setup and authority

The existing Helium packaging script and WebView2 opt-in loader
(`LAZY_OPERATOR_COMPOSER_ENABLE=1`, optional `LAZY_OPERATOR_COMPOSER_DIR`)
remain the distribution paths. The native byte-pin and resource map match
the canonical manifest. Native Work reads the existing bounded status enum
as an untrusted UI hint only; no send, delete, rebind or checkpoint authority.
No private endpoints, transcript extraction, credentials or automatic retry.
No package, installer or distribution is produced by this source change.

## Evidence

Source-only review and authored regression assertions; runtime scroll, rendering,
CPU/RAM, live selectors, Helium and WebView2 acceptance NOT_EXECUTED.
Hiding mounted DOM reduces potential rendering work, not model context or
guaranteed memory use.

## Decorative rendering

CSS-only rules hide the known thread disclaimer, documented assistant thinking label and non-Copy response action buttons in recognized Copy-bearing action rows. Native retry and stop controls are excluded. Unknown markup remains visible; no text matching, additional observer or network changes. Community selector references: [Capsula](https://github.com/sevenevesai/capsula/blob/main/docs/chatgpt-dom-structure.md) and [AI-UX-Customizer](https://greasyfork.org/ja/scripts/570496-ai-ux-customizer/code). Live activity label variants and current browser behavior remain NOT_EXECUTED. The disclaimer's underlying caution still applies.

Runtime consolidation: initial history eligibility lasts until the first successful collapse or user interaction, including asynchronous initial mounting. Recent turns are restored before any deferred collapse. Bounded latest-turn lookup avoids copying the entire NodeList, and count validation avoids a separate numeric array. Document-wide discovery remains for safe SPA recovery; no extra observer or polling. Actual performance and scroll acceptance remain NOT_EXECUTED.

History reconciliation now uses one class-check pass without temporary prefix/suffix arrays. Ordinary text mutations avoid a redundant combined ancestor lookup. The observer remains document-wide for recovery; CSS-native automatic collapse is not enabled because scroll safety is unverified.

Non-conversation pages skip mutation classification after route validation; a detached toolbar triggers recovery on an active conversation. Visibility restoration refreshes UI and meter without an unconditional error scan. Document-wide character-data observation remains necessary for currently unverified dynamic alert locations; no claim of scoped observation or measured savings.

Strict Last-3 supersedes earlier deferred-collapse descriptions: verified sibling user/assistant turns use a single container class and CSS positional selection; recognized fallback turns use per-turn classes. No scroll/selection deferral or forced scroll. Structural changes reconcile immediately; toolbar status remains coalesced. Six mounted turns are retained, not a guarantee of three complete exchanges for irregular turn sequences. Live scroll stability and selector coverage remain NOT_EXECUTED.

Response timer: compact side indicator, observed generation duration from the existing stop-control signal, one temporary one-second visual timeout, no tick DOM queries or background visual updates. Stops on observed generation end, resets on chat change. A neutral end icon does not claim successful completion or distinguish manual stop from completion. Error uses the existing error signal. Timing is approximate, subject to status scheduling and UI availability. No history storage or native authority changes. Runtime NOT_EXECUTED.

Final timer cleanup: numeric ticks are separate from lifecycle rendering; generation detection is shared with advisory Retry availability, while actual Retry still checks fresh state. Visibility restoration and toolbar reattachment reconcile status before restarting the visual timeout. No additional observer, module or polling. History full structural validation remains for correctness. Runtime NOT_EXECUTED.

Lifecycle consolidation: one current chat identity owns history, timer and status resets. Structural changes are processed immediately; the redundant structural dirty state is removed. Initial toolbar mount reuses the already processed history. CSS capability detection runs once. Visibility restoration schedules one combined refresh. Full turn validation remains; no new cache, observer or timer. Runtime NOT_EXECUTED.
