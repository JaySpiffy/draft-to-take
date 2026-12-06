# UI Decisions

## Cast And World Production Bible

Problem: generated shots cannot stay visually consistent when actors, locations, wardrobe, props, vehicles, and styles exist only as prompt text or loose image filenames. Voice assignment also must not imply visual casting.

Direction: use a dense three-column production tool with a searchable element/casting browser, focused editor, and reference inspector. Every reusable identity and assignment belongs to the active timeline project and points to trusted, content-hashed references by stable ID.

Rules:
- Keep Cast & World beside Studio in primary navigation; it is a project tool, not a blocking modal.
- Use row browsers and bounded search results so the tool remains usable with thousands of elements, voices, and image assets.
- Keep prepared voice and visual actor assignments independent while preserving readable script role labels.
- Only actor elements can be visual casting targets.
- Do not accept a visual identity reference without recorded provenance and a content hash.
- Candidate, approved, and locked are explicit human decisions; generated continuity scores remain advisory.
- Store project look defaults once in the visual bible, then allow shot-specific direction later.
- Use semantic theme tokens in the entire surface and avoid nested cards or a gallery wall.

## Calm Production Desk

Problem: Draft to Take now has a credible end-to-end production workflow, but visual theme drift, contradictory counters, outdated role-to-voice wording, and equally weighted command bars make the product feel less dependable than it is.

Direction: use a calm production-desk hierarchy. Semantic colour tokens define both themes, loaded domain state is authoritative for summaries and empty states, readable script roles are assigned in Voice Workbench, the computed next action receives the strongest emphasis, and collapsed production drawers communicate status without exposing a second wall of controls.

Rules:
- Use semantic surface, text, border, focus, and status tokens instead of adding new light/dark hex pairs.
- Empty states must be conditional on completed loading, not static markup.
- Script roles may remain readable; prepared voice filenames are implementation assets, not required script labels.
- Keep all Script Canvas commands visible when the command surface is open, but group and weight them by production phase.
- The collapsed timeline is a status bar. Editing, spacing, preview, and export controls belong to the expanded state.
- Long-running native setup must name its current stage and persist a useful failure log.
- Do not add another large feature surface until these consistency rules are met.

## Professional Library Pattern

Problem: asset libraries for voices, characters, SFX, music, projects, and files can grow into hundreds or thousands of items. Large card rows become tiring to scan and make the app feel blocky.

Direction: use a calm creative-studio layout with precise asset browsers. Landing pages can use large, friendly entry cards; library tabs should use lightweight row/table hybrids with stable tabs, search, filters, sort, density controls, optional grid cards, side inspectors, and load-more pagination.

Rules:
- Keep product areas separate in the app even when they share backend storage.
- Put search on the right or top without pushing tabs around.
- Use small icons, badges, metadata columns, and thin separators for long lists.
- Keep primary actions visible, but make secondary actions quieter.
- Offer compact, roomy, and grid browsing where the page can contain many assets. Grid cards should show only basic metadata and actions; full metadata belongs in the inspector.
- Keep the selected-asset inspector as the place for longer prompts, filenames, quality status, engine/model data, and destructive actions.
- Avoid turning every asset into a large rounded rectangle unless the page has very few items.
- Validate key pages at desktop, 1440p laptop, and 1080p-sized viewports.

## Shared Asset Browser

Problem: Voices, Characters, SFX, and Music need different workspaces, but the browsing mechanics should feel consistent and scale to large local libraries.

Direction: each workspace keeps its own landing and creation flow, then uses the same asset-browser pattern for library tabs: summary, sort, density, smart filters, compact rows, grid cards when helpful, metadata badges, selected-asset inspector, and visible primary actions.

Implementation rules:
- Use the shared `asset-browser-*` CSS pattern for library controls and row density.
- Keep library descriptions short; detailed workflow explanations belong on landing pages.
- Default to compact row/table views for asset-heavy tabs.
- Support grid view for visual browsing in larger libraries. The grid should fit up to five cards per row on wide screens and collapse responsively.
- Preserve origin badges such as AI Synth, Audio Clone, Uploaded, SFX, Music, Linked, Missing Voice, and Locked where the data exists.
- Destructive actions like deleting generated sound assets must go through an explicit UI action and backend route, not just disappear from frontend state.
- Add server-side paging or virtualization before rendering thousands of assets at once.

## First-Run Onboarding

Problem: new testers can see the tools but not the intended order of operations, especially because Draft to Take has separate workspaces for voices, characters, writing, SFX, and final timeline export.

Direction: explain the workflow at the point of use instead of relying on a separate tutorial. Home should show the first-take path, Studio should show the production order, and Script Canvas should make the next production step obvious before audio generation.

Rules:
- Keep onboarding compact and dismissable by habit: no blocking tour before the user can work.
- Use user-facing task language such as "create a voice", "cast a character", "place the timeline", and "generate audio" instead of internal implementation terms.
- Put short guidance beside the action it explains, especially for emotion detection, SFX/music/ambience markers, and audiobook import.
- Empty states must explain the next useful step, not just say that nothing exists.
- The assistant chat should offer the next valid action after drafting, but the static UI must still make the core workflow understandable with AI Thread disabled.

## Starter Voice Pack

Problem: a fresh install with zero prepared voices makes Script Canvas and demos feel broken because audio generation cannot proceed until a voice exists.

Direction: offer a friendly first-run `Create Starter Voice Pack` card on Home and Voice Studio when no prepared voices exist. The app should recommend six reusable synthetic voices, but it should not silently start GPU/model work on launch.

Rules:
- Do not auto-generate voices without a user click.
- Keep `Create Starter Voice Pack` as the primary path, with `Import Voice` and `Later` as secondary exits.
- Generate a small starter set, not the full 480/1,440 baseline library.
- Show progress while the pack runs and keep OmniVoice loaded between starter voices to avoid repeated cold starts.
- If the user tries to generate Script Canvas audio with no voices, redirect them back to the starter/import path instead of leaving them in a missing-voice state.

## Simple Script Canvas Path

Problem: Script Canvas collected too many equally visible controls, so new users had to understand scene placement, full episode timelines, emotion detection, retry logic, imports, and copy actions before making a first take.

Direction: keep the normal path visible and move advanced tools behind `More`. Home should offer a small set of demo scenes so users can learn by opening a finished shape instead of starting from a blank page.

Rules:
- Keep `Save Project`, `Place Active Scene`, `Detect Emotions`, `Generate Audio`, and `Judge Takes` visible in the primary action row.
- Put full-episode, timeline-wide emotion detection, retry, copy, upload, and import controls behind `More`.
- Offer demo choices by recognizable production type: cinematic dialogue, podcast, and audiobook.
- Let the next-action strip remain the main source of "what now?" guidance after a demo is opened.

## Spacious Studio Direction

Problem: the first redesign mockups reduced clutter, but they still felt too plain and did not give Draft to Take the polished creator-studio rhythm users expect from tools like ElevenLabs.

Direction: use a warmer, more spacious production shell with grouped navigation, large confident headings, black primary actions, audio-native waveform/transcript surfaces, row-based asset libraries, and persistent inspectors for detail-heavy controls.

Rules:
- Borrow hierarchy, spacing, navigation grouping, and audio affordances from reference products, not exact branding, copy, colors, or trade dress.
- Group the sidebar into Create, Libraries, and System so users understand where work starts and where assets live.
- Use large page titles for flow starts, then switch to compact row/table layouts for assets and production detail.
- Keep primary actions black or charcoal, with secondary actions quieter and less visually competitive.
- Show model/runtime state as plain-language pills or side summary cards instead of technical logs.
- Keep AI Thread experimental and off by default, while preserving the LLM path for emotion detection.
- Home must preserve product memory without becoming the editor: continue current draft, recent saved projects, a small workspace-memory sidebar, and demo entry points only.
- Script writing, timeline placement, voice matching, generation, judging, and export belong in the Production / Script Canvas workspace, not on Home.
- Avoid a wall of equal cards. Prefer one clear resume surface, recent-project rows, a compact demo strip, and sidebar summaries over many boxed panels.

## Plugin-Assisted UI Audit Direction

Problem: recent usability fixes made the app much clearer, but the live UI still feels less professional when dense production controls, missing-voice blockers, dark-mode overlays, and large voice libraries appear together.

Direction: keep the current calm creative-studio direction, then polish the real working screens rather than restarting the design. Use evidence from live screenshots before making broad visual changes.

Rules:
- Script Canvas toolbars must wrap or group controls without horizontal scrolling at normal laptop widths.
- Blocked production steps should say what stopped and present the next useful action, especially `Assign Voices`.
- Voice Workbench should behave differently when no script roles exist: disable assignment actions and point users back to importing or writing speaker-labelled lines.
- Asset browsers should prioritize search, role/voice filters, and recommended matches before showing the full 1,000+ item library.
- Dark mode must be checked on overlays, disabled controls, highlighted script text, warning toasts, and timeline/source editor surfaces, not only on main page backgrounds.
- Timeline and source editor resizing should have visible affordances and named size states so users do not have to discover a hidden drag behavior.

## Model Manager Browser

Problem: provider selection, connection fields, licence notices, and installed
pack maintenance were stacked into one long settings form. The controls worked,
but users could not quickly distinguish models available to browse from the
provider currently being inspected or used by the project.

Direction: use a dense local-model browser inspired by the useful information
architecture of tools such as LM Studio: stable domain tabs, a browse/search
surface, a selected-provider detail pane, and explicit active/project state.
Do not copy branding, colours, wording, or trade dress.

Rules:
- Keep `Dialogue`, `Script AI`, `Voice Designer`, `Visuals`, `Installed`, and `Available` as separate keyboard-accessible tabs, with `Dialogue` as the normal landing view.
- In Voice Designer, select a provider in the left rail and inspect/test/use it in the right pane.
- Keep OmniVoice visible as the managed free-beta default; do not imply it renders Script Canvas dialogue.
- Attach licence and commercial-status notices to the selected provider instead of repeating warning paragraphs down the page.
- Show only adapter-backed `Qualified`, `Compatible`, or `Experimental` models in normal Settings. Keep adapter-needed, catalogue-only, unavailable, and legacy-blocked research records in the authoritative registry and engineering documentation until they become actionable.
- Keep provider/model testing separate from choosing it for the project, and never communicate silent fallback.
- Collapse the provider rail above the detail pane at narrower widths without introducing horizontal scrolling.

## Visual Model Manager

Problem: image providers combine a runtime, several large files, and a
model-specific workflow. A generic URL/model form hides too much and lets users
reach generation before the workflow is actually ready.

Direction: use the same provider-browser/detail pattern as Dialogue and Voice
Designer, but show an explicit workflow-file checklist. Provider testing and
project assignment remain separate, and assignment is unavailable until the
reviewed profile is ready.

Rules:
- Keep still-image and video providers in separate domains and future workspaces.
- Show the model licence, experimental support state, local URL, workflow
  profile, and each required file without exposing raw graph JSON.
- Do not auto-download multi-gigabyte ComfyUI packs from Settings.
- Use loopback providers only and explain Docker URL translation in plain language.
- Never fall back to another image model when the selected workflow is missing.
