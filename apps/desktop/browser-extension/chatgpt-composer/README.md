# LazyPrompting Companion — single Helium extension

One canonical MV3 extension, seven scripts, one CSS file, one observer, no settings, storage permission, background worker or periodic polling.

## Product boundary
Helium is the only active extension development target. User-facing monitoring and controls are internal modules; future AutoPrompt is an independent internal capability, not a second extension. Retain the existing optional Usage Meter scalar signal, which the operator reports works well. Do not replace its estimate solely to remove a dependency; any replacement needs demonstrated accuracy and efficiency improvement. It is never a prerequisite for AutoPrompt. The loopback fixture is development-only and excluded from the production package. Existing desktop consumers remain untouched until a separate integration change.

## History and rendering
At document_start, recognize mounted conversation turns. Keep six latest turns (approximately three exchanges), using a verified sibling container and CSS positional selection or a class-based fallback. No reveal control, scroll deferral, forced scroll or deletion. Unknown structures may remain visible. ChatGPT still owns DOM creation and model context. Decorative CSS targets documented thinking label, disclaimer and non-Copy action controls; live coverage is unverified.

## Monitoring and controls
Context is an estimate from the independent Usage Meter, not an official limit. On SPA chat changes with a prior chat, clear displayed values immediately and withhold the estimate until a relevant token-field mutation or insertion of an overlay containing a token field is observed; unrelated meter chrome, limit-only changes and value removal alone cannot unlock it. This is not proof of meter provenance. If the primary token field is unavailable or invalid, try the existing compact field; missing values stay unknown. Limit detection recognizes the meter’s positive Limit hit label, not negated text. Chat counts contiguous mounted indexed turns or displays unknown. Status is a single advisory enum: limit, error, possible limit, navigation failure, switch chat at 4M estimated tokens, or none. Retry requires a trusted click, fresh validation, no generation or limit and a unique visible enabled control within the latest turn. A simultaneous possible limit suppresses Retry even when Error has display priority; page alert observation prioritizes possible limits over earlier generic errors. New Chat is manual navigation only.

## Runtime
One chat lifecycle resets history, timer and status. Structural changes reconcile immediately; other relevant changes coalesce via one flag-based scheduler. Page status is one cached snapshot; returning to a visible tab refreshes status and samples the current scalar once (unless awaiting a new chat value), so a missing or stale cached meter is not retained solely due to missed background events. Ordinary streamed text does not trigger history processing. Document-wide observation remains for discovery and dynamic alerts. The side response timer measures observed generation duration using a monotonic timestamp, one temporary visual timeout, no DOM queries per tick, no background visual ticks and no idle timer. Neutral ended state does not imply success. Short generations can be missed. Background status remains available to native Work. Narrow toolbar layouts wrap controls using CSS.

## Setup and authority
Use the Helium packaging script only for active extension development. Existing desktop resource consumers are retained for compatibility, not an active extension target. Native Work reads the bounded status enum as an untrusted UI hint, never send/delete/rebind authority. Do not run a legacy overlapping companion alongside this one. The independent Usage Meter remains outside Companion control. No package or installer produced.

## Evidence
Source review and authored tests only. Live selector coverage, first-paint history, short-generation timing, scroll, narrow layouts, meter freshness, coexistence and net CPU/GPU/RAM savings remain NOT_EXECUTED. No private endpoints, transcript extraction, credentials or automatic retry.
