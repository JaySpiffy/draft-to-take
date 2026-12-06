# Sound Model License Migration

## Decision

Draft to Take must not ship or auto-download non-commercial sound-generation
weights in a build intended for sale. The Windows installer no longer includes
the legacy Woosh or MusicGen packs.

The active replacement engines are:

- SFX and ambience: MOSS-SoundEffect v2.0 (`Apache-2.0`, 1.3B DiT, 48 kHz,
  up to 30 seconds).
- Music: ACE-Step 1.5 (`MIT`, commercial-use model card, 2B Turbo with upstream
  lower-memory modes; Draft to Take qualifies the RTX 5070 Ti 16 GB path).

The engines require different pinned PyTorch runtimes. Keep them isolated
behind the existing sound asset API instead of forcing both dependency sets
into the main IndexTTS2 backend or one shared Python environment.

## Product Rules

1. Model code and model weights must both have terms suitable for commercial
   distribution and output use.
2. A model is not added to Full Studio until its exact weight repository,
   license file, runtime dependencies, VRAM use, first-run download size, and
   output terms have been recorded and tested.
3. No procedural or undisclosed fallback generator is allowed.
4. User-owned imports remain a first-class workflow for SFX, ambience, and
   music regardless of which generation engines are installed.
5. Third-party notices must ship with every commercial build.

## Verification Gate

Completed locally on 2026-07-12:

- pinned official source and model revisions;
- isolated Docker and Windows runtime paths;
- real MOSS 48 kHz SFX generation on an RTX 5070 Ti;
- real ACE-Step instrumental generation on an RTX 5070 Ti;
- backend mixed-category routing and no-fallback contract tests.

Before publishing either replacement in a public installer:

- verify a clean install and first generation on an RTX 5070 Ti 16 GB;
- verify model unload/reload and IndexTTS2 VRAM handoff;
- record model and container download sizes;
- generate and audition a wider SFX, ambience, short-music, and 30-second music
  quality set;
- have qualified legal counsel review the exact upstream licenses and product
  notices. This document records engineering decisions and is not legal advice.
