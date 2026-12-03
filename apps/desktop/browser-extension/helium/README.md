# LazyPrompting Companion — Helium

One production extension, one manifest, one package. All features are internal modules. See the [canonical extension README](../chatgpt-composer/README.md) for behavior, current limitations and development scope.

## Installation

1. From the repository root run `npm run package:helium-companion`.
2. In Helium open `chrome://extensions`, enable Developer mode and Load unpacked from `artifacts/runtime/helium-companion/`.
3. Open an ordinary persistent ChatGPT conversation.

The package contains only the canonical manifest and its declared Companion assets. It excludes the loopback development fixture. Existing output is not silently overwritten. No additional extension is required for the core controls; the optional token estimate still uses a transitional external signal until the internal Context Monitor increment is implemented. AutoPrompt is not connected yet.

Source-only changes; installation and runtime NOT_EXECUTED.
