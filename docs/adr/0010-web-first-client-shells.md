# ADR-0010: Web-first client wrapped by Electron and Capacitor

- Status: Proposed
- Date: 2026-12-10

## Decision

- `apps/web-client` (Vite + React + Babylon.js) is the single gameplay client.
- `apps/desktop-client` (Electron) and `apps/mobile-client` (Capacitor) load the web build and provide **platform adapters** behind interfaces defined in the web client: `InputAdapter`, `LifecycleAdapter` (pause/resume/background), `StorageAdapter` (incl. secure storage), `AudioAdapter` (unlock/focus rules), `FullscreenAdapter`, `NetworkAdapter` (connectivity changes), `DeviceCapabilities` (GPU tier, memory, touch, WebGPU).
- Graphics presets (Low/Medium/High/Ultra) chosen from detected capabilities with user override; mobile defaults to Low/Medium.
- Electron hardening: `contextIsolation`, `sandbox`, no `nodeIntegration`, minimal preload IPC.

## Consequences

- One gameplay implementation; shells stay thin.
  − Mobile WebView GPU performance and WebGPU availability vary (esp. iOS WKWebView); must be measured in Phase 10, with native-shell alternatives considered only with evidence.
