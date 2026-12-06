# Visual Generation Provider Plan

Date: 2026-07-21

Draft to Take treats still-image generation and AI video generation as
separate provider domains. The current private development slice has one
reviewed still-image workflow, deterministic camera motion, MP4 export, and two
bounded first-frame image-to-video workflows. It does not add YouTube
automation, arbitrary ComfyUI graphs, custom-node installation, or automatic
model downloads.

## First Supported Path

- Provider: user-managed local ComfyUI over its prompt API.
- Trusted engine ID: `comfyui-image-generation`.
- Workflow profile: `z-image-turbo`.
- Model: `Tongyi-MAI/Z-Image-Turbo` at the revision recorded in
  `compliance/model-registry.json`.
- Recorded model licence: Apache-2.0.
- Project state: provider ID, loopback URL, and workflow profile only.
- Generated files: `shared/images/generated`, with model, revision, licence,
  workflow profile, seed, dimensions, steps, prompt ID, and output hash
  provenance.

Z-Image-Turbo is the first target because its official model card describes a
6B image model and consumer-GPU deployment, while the official ComfyUI guide
documents a core-node workflow suitable for the development workstation's
16 GB GPU. This is a compatibility choice, not a quality or broad hardware
qualification claim.

Primary evidence:

- <https://huggingface.co/Tongyi-MAI/Z-Image-Turbo>
- <https://docs.comfy.org/tutorials/image/z-image/z-image-turbo>
- <https://docs.comfy.org/development/comfyui-server/comms_routes>
- <https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_z_image_turbo.json>

## Trust Boundary

Draft to Take builds the reviewed workflow graph itself. The frontend cannot
submit graph JSON, node class names, custom-node packages, filesystem paths, or
remote URLs. The backend accepts only `http://` loopback provider addresses and
does not follow redirects. Docker translates local host addresses to
`host.docker.internal` without changing the project-visible URL.

The reviewed profile requires exactly:

- `models/diffusion_models/z_image_turbo_bf16.safetensors`;
- `models/text_encoders/qwen_3_4b.safetensors`; and
- `models/vae/ae.safetensors`.

The Model Manager reports these files individually. Draft to Take does not
download them automatically in this slice, because the split workflow is
roughly 19 GB and ComfyUI remains user-managed. The development workstation
now has an official portable ComfyUI installation and these reviewed files for
live qualification; that local installation is not part of the product bundle.

## User Flow

1. Open Settings -> Model Manager -> Visuals.
2. Confirm the local ComfyUI URL.
3. Test the provider and inspect the three-file readiness checklist.
4. Assign the reviewed workflow to the current project.
5. Open a placed Script Canvas or standalone timeline and choose Visual
   Storyboard.
6. Generate an image or import a PNG, JPEG, or WebP file.
7. Set its start time, duration, camera motion, framing, and crossfade, then add
   it as a visual timeline shot.
8. Export the visual arrangement and the authoritative timeline mix as a 1080p
   H.264/AAC MP4.

Testing and selection are separate. There is no silent fallback to another
model or provider when ComfyUI or a required file is missing.

## Motion And Video Export

Visual Storyboard turns still images into deliberate motion with FFmpeg. The
supported motion presets are still frame, slow push in, slow pull out, pan left,
pan right, drift up, and drift down. Framing can fill the 16:9 output or preserve
the full source image. Each visual clip keeps its own timing and crossfade.

Deterministic still-image animation remains the lightweight option for narrated
YouTube videos, audiobooks with visuals, trailers, and podcast visualisers.
Visual Storyboard can also animate a selected still through the separate
`comfyui-video-generation` provider. Generated video assets are stored under
`shared/video/generated` and can be placed on the same visual timeline as
stills. Export uses the real video frames for video assets and retains the
existing pan/zoom treatment for still assets.

Final export never loops a generated video to cover a longer timeline slot. A
short source clip is rejected with an actionable duration message. The user
must generate a longer quality shot, shorten the timeline slot, or split the
beat into additional deliberately planned shots. Browser previews also play a
generated clip once so repetition cannot be hidden during review.

Imported files are size-bounded, image-validated, sanitised into managed shared
storage, and cannot supply filesystem paths or remote URLs. The browser asset
route is served through the normal `/api` proxy and keeps the images displayable
inside the local UI.

## Continuity Storyboard Profile

- Workflow profile: `qwen-image-edit-2511`.
- Model: `Qwen/Qwen-Image-Edit-2511` at the pinned revision in the model
  registry.
- Recorded licence: Apache-2.0.
- Runtime: official FP8-mixed ComfyUI diffusion model, Qwen 2.5 VL text encoder,
  and Qwen image VAE, each pinned by repository revision, byte size, and SHA-256.
- Inputs: one to three approved managed Cast & World references with verified
  content hashes. Remote URLs, arbitrary filesystem paths, custom nodes, and
  browser-supplied graphs are rejected.
- Output: an immutable visual take carrying prompt, negative prompt, dimensions,
  steps, seed, model revision, reference ids/hashes, prompt id, and output hash.

The trusted graph follows the official Qwen Image Edit 2511 core-node shape:
FP8-mixed `UNETLoader`, Qwen `CLIPLoader`, Qwen VAE, up to three
`TextEncodeQwenImageEditPlus` references, multi-reference latent conditioning,
AuraFlow shift 3.1, CFG normalisation, and Euler/simple sampling at CFG 3.0.
Script Canvas requires a human-approved take before a planned visual can export.

Passed 2026-07-22: a real 1344 x 768, 40-step, three-reference run completed on
the RTX 5070 Ti 16 GB in 544.55 seconds. The output preserved the reviewed radio
operator, headphones, clothing, transmitter design language, coastal station,
storm, and teal/amber palette in one coherent frame without collage structure.
See `docs/testing/runs/2026-07-22-qwen-image-edit-2511-live-verification.md`.

Additional image models still require their own reviewed workflow profiles
because node graph, text encoder, VAE, sampler, scheduler, controls, memory use,
and licence differ. They must not be presented as interchangeable profiles.

## Quality Image-To-Video Profile

- Workflow profile: `wan2.2-ti2v-5b`.
- Model: `Wan-AI/Wan2.2-TI2V-5B` at the pinned revision in the model registry.
- Recorded licence: Apache-2.0.
- Reviewed runtime: official ComfyUI split diffusion model, Wan VAE, and UMT5
  encoder, each pinned by revision and SHA-256 in
  `compliance/model-registry.json`.
- Output: 1280 x 704 H.264 MP4 at 24 fps, bounded to two-to-five seconds and
  carrying source/output hashes plus model, runtime-file, prompt, seed, and
  sampler provenance.

Wan2.2 TI2V 5B is the final-quality choice in Visual Storyboard. Longer scenes
are built from multiple unique shots rather than one short motion cycle. The
profile uses the official core-node TI2V graph: `UNETLoader`, Wan `CLIPLoader`,
Wan VAE, `Wan22ImageToVideoLatent`, `ModelSamplingSD3`, `KSampler`, video
creation, and H.264 saving. The browser cannot change node classes or submit an
arbitrary graph.

## Fast Preview Image-To-Video Profile

- Provider: user-managed local ComfyUI over its prompt API.
- Trusted engine ID: `comfyui-video-generation`.
- Workflow profile: `ltx-video-2b-0.9.5`.
- Checkpoint: `Lightricks/LTX-Video` revision
  `8984fa25007f376c1a299016d0957a37a2f797bb`.
- Recorded licence: OpenRAIL-M. Commercial use is allowed subject to the
  licence's enforceable use restrictions, so the profile is classified as
  `restricted` rather than as an unrestricted commercial default.
- Text encoder: `Comfy-Org/mochi_preview_repackaged` revision
  `6c189aa65d7ba48dd63f43152c3c7b88660b8aad`, Apache-2.0.
- Required ComfyUI files:
  `models/checkpoints/ltx-video-2b-v0.9.5.safetensors` and
  `models/text_encoders/t5xxl_fp16.safetensors`.
- Output: VP9 WebM with source image hash, output hash, prompt, seed, dimensions,
  frame count, encoder provenance, model revision, and licence provenance.

The LTX profile accepts a source image, a long motion prompt, duration, frame
fidelity, seed, dimensions, and bounded sampling settings. Draft to Take builds
the trusted graph. The browser cannot submit node names or arbitrary graph JSON.
The UI exposes progress and cancellation, and never silently falls back to
deterministic motion or another model.

## Release Gates

- Passed 2026-07-19: real ComfyUI generation on the RTX 5070 Ti 16 GB
  workstation, including Docker-to-host loopback, file discovery, PNG
  persistence, and provenance.
- Visual inspection of several prompts, dimensions, seeds, and text rendering.
- Passed 2026-07-19: model/file discovery and missing-runtime failure-message
  checks.
- Passed 2026-07-19: Docker Visual Storyboard asset loading at 2560 x 1440,
  deterministic camera motion, and a real six-second 1920 x 1080 H.264/AAC MP4
  export with two visibly different sampled frames.
- Passed 2026-07-19: exact LTX and T5 downloads matched their recorded SHA-256
  hashes; ComfyUI discovered both files; a two-second, 49-frame, 512 x 320 VP9
  image-to-video qualification completed on the RTX 5070 Ti 16 GB in about 26
  seconds. Five sampled frames retained the subject and scene without duplicate
  anatomy or scene tearing. Subject drift remained stronger than requested, so
  this is an experimental transport/runtime qualification rather than a final
  quality approval.
- Passed 2026-07-21: exact Wan diffusion-model, VAE, and UMT5 downloads matched
  their pinned SHA-256 hashes and were discovered by the local ComfyUI 0.28.0
  runtime. A real 1280 x 704, 121-frame, five-second H.264 shot completed on the
  RTX 5070 Ti 16 GB in about five minutes. All 121 frame hashes were unique,
  first and final frames differed, and no half-second frozen interval was
  detected. See `docs/testing/runs/2026-07-21-wan22-ti2v-live-verification.md`.
- Passed 2026-07-21: eight distinct source images became eight distinct Wan
  quality shots on one persisted dialogue timeline. The final 31.934-second
  H.264/AAC export had 958 unique video-frame hashes, no black interval, no
  looping or held-frame padding, and reloaded with all three tracks and sixteen
  segments. One visually rejected shot was selectively regenerated and replaced
  without rebuilding the rest of the sequence. See
  `docs/testing/runs/2026-07-21-dialogue-to-video-production-smoke.md`.
- Native Windows loopback and video-export checks.
- Passed 2026-07-21 in Docker: project save/reopen and Wan provenance
  verification. Repeat this gate in the native Windows candidate.
- Private-asset and commercial-policy checks before any release discussion.

The first live image proved the technical path but showed a strong horizontal
composition transition. Treat that as an open visual-quality tuning item, not
as a transport, file-integrity, or provider-contract failure. See
`docs/testing/runs/2026-07-19-z-image-comfyui-live-verification.md` and
`docs/testing/runs/2026-07-19-visual-storyboard-motion-export.md`.
