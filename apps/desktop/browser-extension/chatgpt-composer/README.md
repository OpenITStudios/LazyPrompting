# LazyPrompting Companion — single Helium extension

One canonical MV3 extension, seven scripts, one CSS file, one observer, no settings, storage permission, background worker or periodic polling.

## Product boundary
Helium is the only active extension development target. User-facing monitoring and controls are internal modules; future AutoPrompt is an independent internal capability, not a second extension. Context estimation is self-contained and never a prerequisite for AutoPrompt. The loopback fixture is development-only and excluded from the production package. Existing desktop consumers remain untouched until a separate integration change.

## History and rendering
At document_start, recognize mounted conversation turns. Keep six latest turns (approximately three exchanges), using a verified sibling container and CSS positional selection or a class-based fallback. No reveal control, scroll deferral, forced scroll or deletion. Unknown structures may remain visible. ChatGPT still owns DOM creation and model context. Decorative CSS targets documented thinking label, disclaimer and non-Copy action controls; live coverage is unverified.

## Monitoring and controls
Context estimates mounted user/assistant message text only, using four UTF-16 units per estimated token. Only text-node lengths are counted, never message strings. The last settled estimate may be incomplete or inaccurate, excludes unloaded messages and hidden model/tool context, and is not an official limit. Unknown/empty structures, a retained previous SPA turn or a scan exceeding 100,000 text nodes return unknown. Chat counts contiguous mounted indexed turns or displays unknown. Status is a single advisory enum: error, possible limit from page notices, navigation failure, switch chat at 4M estimated tokens, or none. No confirmed limit is inferred from the estimate. Retry requires a trusted click, fresh validation, no generation or limit and a unique visible enabled control within the latest turn. A simultaneous possible limit suppresses Retry even when Error has display priority. New Chat is manual navigation only.

## Runtime
One chat lifecycle resets history, timer and status. Structural changes reconcile immediately; other relevant changes coalesce via one flag-based scheduler. Page status is one cached snapshot. Message mutations mark a numeric estimate pending in the same scheduler; once generation is observed, streaming does not trigger an estimate scan or a context-only scheduled refresh. A settled response, changed loaded structure or idle message change coalesces an estimate scan; hidden tabs defer it until visible. Ordinary streamed text does not trigger history processing. Document-wide observation remains for discovery and dynamic alerts. The side response timer measures observed generation duration using a monotonic timestamp, one temporary visual timeout, no DOM queries per tick, no background visual ticks and no idle timer. Neutral ended state does not imply success. Short generations can be missed. Background status remains available to native Work. Narrow toolbar layouts wrap controls using CSS.

## Setup and authority
Use the Helium packaging script only for active extension development. Existing desktop resource consumers are retained for compatibility, not an active extension target. Native Work reads the bounded status enum as an untrusted UI hint, never send/delete/rebind authority. Do not run a legacy overlapping companion alongside this one. No separate Usage Meter is needed or controlled; disable any overlapping meter manually. The legacy usage-meter-signal.js asset path is retained solely for existing native packaging compatibility. No package or installer produced.

## Evidence
Source review and authored tests only. Live selector coverage, first-paint history, short-generation timing, scroll, narrow layouts, estimate accuracy and freshness, SPA isolation, coexistence and net CPU/GPU/RAM savings remain NOT_EXECUTED. No private endpoints, transcript extraction, credentials or automatic retry.
