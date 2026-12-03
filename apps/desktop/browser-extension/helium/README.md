# LazyPrompting Companion — Helium

One active extension package. The Helium packager adds the worker and optional permission to the existing shared Companion manifest without changing the legacy WebView2 consumer. All features are internal modules. See the [canonical extension README](../chatgpt-composer/README.md) for behavior, current limitations and development scope.

## Installation

1. From the repository root run `npm run package:helium-companion`.
2. In Helium open `chrome://extensions`, enable Developer mode and Load unpacked from `artifacts/runtime/helium-companion/`.
3. Open an ordinary persistent ChatGPT conversation.

The package contains the projected Helium manifest and its declared Companion assets, including the optional metadata peer, worker and pairing popup. It excludes the loopback development fixture. Existing output is not silently overwritten. No additional extension is required for the core controls. The optional context estimate continues to use the existing separate Usage Meter; a replacement requires evidence of improvement. AutoPrompt is not connected yet.

## Local metadata pairing (source-only)

The native host name is `com.openitstudios.lazyprompting`. The Windows Native Messaging host manifest must point to the absolute path of the verified LazyPrompting executable, use type `stdio` and allow exactly the installed Companion extension ID. Example manifest shape (replace the placeholders; no secrets in this file):

```json
{
  "name": "com.openitstudios.lazyprompting",
  "description": "LazyPrompting metadata relay",
  "path": "<absolute Windows path to lazyprompting-desktop.exe>",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://<installed-extension-id>/"]
}
```

**Registration is not automatic.** Upstream [Helium Windows branding patch](https://github.com/imputnet/helium-windows/blob/9e61b8ba985c94afb7d0d5c110c3d1d0039535d4/patches/helium/windows/change-branding.patch) changes product branding; [Helium's Chrome-manifest scan patch](https://github.com/imputnet/helium/blob/e48ba34c3d7a78324b5dd948b43f21979f155543/patches/helium/core/scan-chrome-native-messaging-hosts.patch) changes the POSIX lookup and does not establish Windows registration. [Chromium Windows lookup](https://github.com/chromium/chromium/blob/main/chrome/browser/extensions/api/messaging/launch_context_win.cc) uses the Chromium key before Chrome fallback for Chromium-branded builds. HKCU\\Software\\Chromium\\NativeMessagingHosts\\com.openitstudios.lazyprompting is a source-derived candidate, not a verified installed Helium key. Confirm the exact supported Helium build before registering a manifest, never register across multiple browser keys as a guess. Do not overwrite another host registration. See [Native Messaging reference](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging).

After confirmed registration, enter the popup's extension ID in Desktop → Connections → Extension setup once. Only the public ID is remembered as a local UI preference. Choose Copy pairing code; the desktop generates a one-use 43-character base64url code with the original 256-bit entropy and attempts to copy it (manual selection fallback). Open a persistent ChatGPT conversation in Helium, open Companion, paste the code and choose Pair. No need to type the code or repeat the extension ID on every pairing. Clear the clipboard after use if desired; the app does not persist the code. Grant the optional nativeMessaging permission only if intended. Attach or detach other eligible tabs explicitly; closing the last route or selecting Disconnect closes the link. A fresh pairing is needed after disconnect. Pairing reports metadata-only status; no canonical workspace binding or AutoPrompt is available. No chat content or code is forwarded to the page.

Source-only changes; installation, actual registry resolution, build and runtime NOT_EXECUTED.
