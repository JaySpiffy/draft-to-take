# Draft to Take Frontend

This folder contains the shipped web UI for the Docker-first Draft to Take app, built on top of the official IndexTTS2 models.

The frontend is served by the Docker stack and talks to the backend through the `/api/...` proxy path. For normal use, start the app with `..\docker\start.bat` and open [http://localhost:3000](http://localhost:3000).

## Current Layout

```text
frontend/
  index.html                  # Main app shell
  assets/
    css/                      # Shipped styling bundles
    images/                   # Static images and favicon
  src/
    app.js                    # Frontend bootstrap and cache-bust version
    custom-media-player.js    # Shared audio player and waveform UI
    modules/                  # Main tab/workflow modules
```

## Main UI Areas

- `Home`
- `Studio`
- `Script Canvas`
- `Voice Library`
- `Speaker Prep`
- `Embedded Script Canvas Timeline`

## Current Script Canvas Notes

- `Script Canvas` is the primary workflow inside Studio.
- The visible AI Thread is experimental, hidden from the normal workflow, and off by default; the advanced Settings disclosure is the only opt-in path.
- When enabled, the AI Thread has an in-box `Send` / `Stop` composer, a selectable local analysis model, and a draggable divider beside Script Canvas.
- The bottom timeline drawer is embedded in Script Canvas for preview, generation, export, and download.
- The old standalone Timeline Editor page is no longer exposed; keep shared timeline modules available because Script Canvas still uses the timing, rendering, playback, and export logic.
- Project state can autosave into the conversation project save system so recent Script Canvas sessions appear on Home and Studio.
- Older saved projects are restored into Script Canvas through `src/modules/projectState.js`; do not re-add hidden legacy workflow/results DOM for normal startup.
- The cache-bust version in `src/app.js` and `index.html` should change when shipped frontend behavior changes.

## Development Notes

- Prefer verifying frontend changes through the Docker stack, not by teaching a separate host-managed workflow.
- After changing frontend assets, use a hard refresh if your browser still shows cached behavior.
- The build/version string lives in `src/app.js` and the cache-busted asset links in `index.html`.
- The main user-facing walkthrough is in [../docs/manual/USER_MANUAL.md](../docs/manual/USER_MANUAL.md).

## Debug History

Old one-off debug pages and legacy frontend troubleshooting assets were removed during repo cleanup. Keep new frontend diagnostics focused, temporary, and close to the actual shipped app surface.
