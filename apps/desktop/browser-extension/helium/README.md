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

After confirmed registration, perform one authorized setup: enter the popup's extension ID in Desktop → Connections → Extension setup, choose Set up trusted connection, then paste the 43-character one-use code into Companion and select Set up connection. No active ChatGPT tab is required for this step. Grant optional nativeMessaging only if intended. The host stores a derived local metadata key in Windows Credential Manager, and Companion stores a non-exportable key in extension-origin IndexedDB. Neither stores the code or a ChatGPT credential. These are local trust records, not protection against arbitrary same-user malware.

Normal connection demand is `helium_connection.ensure` via installed MCP, or optional Desktop Connect through the same native owner. It opens a bounded listener; the next eligible Helium tab load or SPA update can reconnect without a new code, or use optional Companion Connect. For automatic activation, the authorized setup/installer may set these two host-process environment variables once: `LAZYPROMPTING_HELIUM_EXE` (absolute verified official Helium executable path) and `LAZYPROMPTING_HELIUM_PROFILE_DIR` (absolute existing regular profile directory, such as Default or Profile 1, containing Preferences and with Local State in its parent). The executable can be named chrome.exe or helium.exe; a filename is not authenticity proof. No automatic discovery or profile migration. The native host starts the existing listener and requests the fixed extension-owned wake page in that profile. No code in the URL, no debug flags, no ChatGPT navigation. Spawn returns BROWSER_ACTIVATION_REQUESTED, not Connected; absence of configuration retains the event/manual path. Actual launch and registration are untested on the supported build. Connection-only demand authenticates the profile without choosing a chat. With optional `workspaceId`, the existing MCP capability asks the host to attach one saved workspace's exact matching existing tab. The worker never creates or navigates a chat, and returns BLOCKED on missing, duplicate or loading targets. The native host checks the existing draft, outbox and workspace-goal recovery state before attachment. BOUND_METADATA_ONLY carries a disposable local binding revision, not a usable execution binding. The host waits up to 30 seconds for preflight and up to 30 seconds for selection. STOPPED or unresolved work blocks the request; no checkpoint or outbox state is changed. Manual Attach this tab remains optional; a unique saved bookmark match is displayed as an advisory candidate, not a verified binding; a connection with no routes expires after 120 seconds. Releasing an MCP workspace lease invalidates its local binding; reclaiming it cannot revive an earlier request. The attached document can be reused with a fresh binding revision. Closing the last route or disconnect closes the link without deleting trust. Explicit desktop Disconnect also invalidates earlier workspace preflight requests so they cannot wake Helium after disconnection. A fresh request can reconnect. To revoke trust, disconnect and select Forget trusted connection in Desktop; a new explicit setup is required and replaces the obsolete browser record. Partial provisioning is a hold, not a silent retry. Local pairing never grants canonical workspace binding or AutoPrompt.

Source-only changes; actual registration, vault/IndexedDB persistence, browser activation, build and runtime NOT_EXECUTED.
