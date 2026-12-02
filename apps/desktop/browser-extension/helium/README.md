# Helium — same ChatGPT Companion as WebView2

The Helium and embedded WebView2 editions now package the **same**
Manifest V3 extension files, with no Settings, separate popup, bookmarks or manual token fields.

## Shared source, separate native connection

Helium and WebView2 both expose the same bounded
`data-status-kind` on the one Companion toolbar, but only the
embedded Windows WebView2 can currently be sampled by LazyPrompting's
native Work read command. This is **UI observation only**, not
a native messaging / automatic prompt permission. No Helium native
host adapter or nativeMessaging permission is enabled.

## One shared interface

One compact strip beside the ChatGPT composer uses the actual repository
LazyPrompting app-mark (not the temporary LP letters) and displays:

- **Context ~X**: an estimated conversation-token figure, when the independently
  installed original ChatGPT Usage Meter exposes that figure in its rendered UI.
  Otherwise **Context —**. No official model context capacity is inferred.
- **Chat Nx**: an exact count only if structural turn indexes from the
  beginning of the chat are complete and contiguous; otherwise **Chat —**.
- **Switch chat** at 4M estimated tokens; **Limit hit**, **Error · Retry**, or **Possible limit** use one status slot. New Chat is manual navigation only and retains the previous chat.
- History shows approximately three exchanges (six structural turns), with reversible Show earlier messages and deferred collapse to protect reading position. No Settings or storage permission.

The independent Usage Meter is not bundled. Native Work remains read-only for Companion status; no automatic deletion or sending.

## Installation

1. From the LazyPrompting repo root run \`npm run package:helium-companion\`.
   It creates \`artifacts/runtime/helium-companion/\` and refuses to
   overwrite that folder.
2. In Helium, open \`chrome://extensions\` or \`helium://extensions\`,
   enable Developer mode and Load unpacked using that folder.
3. Optionally install the original
   [ChatGPT Usage Meter](https://github.com/SelectorsHub/ChatGPT-Usage-Meter)
   separately if you want its automatic token estimate and limit detection.
4. Open a saved \`https://chatgpt.com/c/<uuid>\` conversation.

WebView2 is still installed through the existing byte-pinned native loader
using \`LAZY_OPERATOR_COMPOSER_ENABLE=1\`. It does not install the original
third-party Usage Meter or read its private endpoints.

**Proof:** SOURCE_COMMITTED / TEST_AUTHORED_NOT_RUN; Helium/WebView2,
New Chat navigation-only behavior and memory/scroll: NOT_EXECUTED.

