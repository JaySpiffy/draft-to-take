import {
    ensureTimelineState,
    escapeTimelineHtml,
    formatTimelineSeconds,
    safeTimelineNumber,
} from './timelineEditorShared.js';

const VISUAL_MOTION_OPTIONS = [
    ['static', 'Still frame'],
    ['push_in', 'Slow push in'],
    ['pull_out', 'Slow pull out'],
    ['pan_left', 'Pan left'],
    ['pan_right', 'Pan right'],
    ['drift_up', 'Drift up'],
    ['drift_down', 'Drift down'],
];

const VISUAL_TRANSITION_OPTIONS = [
    ['cut', 'Cut'],
    ['crossfade', 'Crossfade'],
    ['fade_black', 'Fade through black'],
    ['fade_white', 'Fade through white'],
];
const VISUAL_TRANSITIONS = new Set(VISUAL_TRANSITION_OPTIONS.map(([value]) => value));

function buildVisualOptions(options, selectedValue) {
    return options.map(([value, label]) => (
        `<option value="${value}"${value === selectedValue ? ' selected' : ''}>${escapeTimelineHtml(label)}</option>`
    )).join('');
}

function clampVisualTransformValue(value, fallback, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, safeTimelineNumber(value, fallback)));
}

function getVisualTransform(segment = {}) {
    const transition = String(segment.visual_transition || 'crossfade');
    return {
        fit: String(segment.visual_fit || 'cover') === 'contain' ? 'contain' : 'cover',
        scale: clampVisualTransformValue(segment.visual_scale, 1, 1, 3),
        positionX: clampVisualTransformValue(segment.visual_position_x, 0.5, 0, 1),
        positionY: clampVisualTransformValue(segment.visual_position_y, 0.5, 0, 1),
        transition: VISUAL_TRANSITIONS.has(transition) ? transition : 'crossfade',
        fadeSeconds: clampVisualTransformValue(segment.visual_fade_seconds, 0.35, 0, 2),
        motion: String(segment.visual_motion || 'static'),
    };
}

function getVisualPreviewStyle(transform) {
    const positionX = Math.round(transform.positionX * 100);
    const positionY = Math.round(transform.positionY * 100);
    return [
        `object-fit:${transform.fit}`,
        `object-position:${positionX}% ${positionY}%`,
        `transform:scale(${transform.scale.toFixed(3)})`,
        `transform-origin:${positionX}% ${positionY}%`,
    ].join(';');
}

IndexTTSApp.prototype.buildTimelineVisualEditingControls = function(segment = {}, prefix = 'timeline-selected-visual', { isVideo = false } = {}) {
    const transform = getVisualTransform(segment);
    return `
        <div class="script-canvas-selected-line-grid timeline-visual-framing-controls" data-visual-controls-prefix="${escapeTimelineHtml(prefix)}">
            <label class="script-canvas-selected-line-field"${isVideo ? ' hidden' : ''}>
                <span>Motion</span>
                <select id="${escapeTimelineHtml(prefix)}-motion">${buildVisualOptions(VISUAL_MOTION_OPTIONS, transform.motion)}</select>
            </label>
            <label class="script-canvas-selected-line-field">
                <span>Framing</span>
                <select id="${escapeTimelineHtml(prefix)}-fit">
                    <option value="cover"${transform.fit === 'cover' ? ' selected' : ''}>Fill frame</option>
                    <option value="contain"${transform.fit === 'contain' ? ' selected' : ''}>Show full image</option>
                </select>
            </label>
            <label class="script-canvas-selected-line-field script-canvas-volume-field">
                <span>Zoom <strong id="${escapeTimelineHtml(prefix)}-scale-value">${Math.round(transform.scale * 100)}%</strong></span>
                <input id="${escapeTimelineHtml(prefix)}-scale" type="range" min="100" max="300" step="5" value="${Math.round(transform.scale * 100)}">
            </label>
            <label class="script-canvas-selected-line-field script-canvas-volume-field">
                <span>Horizontal focus <strong id="${escapeTimelineHtml(prefix)}-position-x-value">${Math.round(transform.positionX * 100)}%</strong></span>
                <input id="${escapeTimelineHtml(prefix)}-position-x" type="range" min="0" max="100" step="1" value="${Math.round(transform.positionX * 100)}">
            </label>
            <label class="script-canvas-selected-line-field script-canvas-volume-field">
                <span>Vertical focus <strong id="${escapeTimelineHtml(prefix)}-position-y-value">${Math.round(transform.positionY * 100)}%</strong></span>
                <input id="${escapeTimelineHtml(prefix)}-position-y" type="range" min="0" max="100" step="1" value="${Math.round(transform.positionY * 100)}">
            </label>
            <label class="script-canvas-selected-line-field">
                <span>Transition</span>
                <select id="${escapeTimelineHtml(prefix)}-transition">${buildVisualOptions(VISUAL_TRANSITION_OPTIONS, transform.transition)}</select>
            </label>
            <label class="script-canvas-selected-line-field">
                <span>Transition duration</span>
                <input id="${escapeTimelineHtml(prefix)}-fade" type="number" min="0" max="2" step="0.05" value="${transform.fadeSeconds.toFixed(2)}">
                <small id="${escapeTimelineHtml(prefix)}-transition-help">Applied at the start and end of this shot.</small>
            </label>
        </div>
    `;
};

IndexTTSApp.prototype.readTimelineVisualEditingControls = function(prefix, segment = {}) {
    const fallback = getVisualTransform(segment);
    return {
        visual_motion: document.getElementById(`${prefix}-motion`)?.value || fallback.motion,
        visual_fit: document.getElementById(`${prefix}-fit`)?.value || fallback.fit,
        visual_scale: clampVisualTransformValue(
            safeTimelineNumber(document.getElementById(`${prefix}-scale`)?.value, fallback.scale * 100) / 100,
            fallback.scale,
            1,
            3,
        ),
        visual_position_x: clampVisualTransformValue(
            safeTimelineNumber(document.getElementById(`${prefix}-position-x`)?.value, fallback.positionX * 100) / 100,
            fallback.positionX,
            0,
            1,
        ),
        visual_position_y: clampVisualTransformValue(
            safeTimelineNumber(document.getElementById(`${prefix}-position-y`)?.value, fallback.positionY * 100) / 100,
            fallback.positionY,
            0,
            1,
        ),
        visual_transition: VISUAL_TRANSITIONS.has(document.getElementById(`${prefix}-transition`)?.value)
            ? document.getElementById(`${prefix}-transition`).value
            : fallback.transition,
        visual_fade_seconds: clampVisualTransformValue(
            document.getElementById(`${prefix}-fade`)?.value,
            fallback.fadeSeconds,
            0,
            2,
        ),
    };
};

IndexTTSApp.prototype.getTimelineVisualPreviewStyle = function(segment = {}) {
    return getVisualPreviewStyle(getVisualTransform(segment));
};

IndexTTSApp.prototype.bindTimelineVisualEditingControls = function(prefix, segment = {}) {
    const preview = document.querySelector(`[data-timeline-visual-preview="${prefix}"]`);
    const update = () => {
        const values = this.readTimelineVisualEditingControls(prefix, segment);
        const transform = {
            fit: values.visual_fit,
            scale: values.visual_scale,
            positionX: values.visual_position_x,
            positionY: values.visual_position_y,
        };
        if (preview) preview.style.cssText = getVisualPreviewStyle(transform);
        const scaleValue = document.getElementById(`${prefix}-scale-value`);
        const positionXValue = document.getElementById(`${prefix}-position-x-value`);
        const positionYValue = document.getElementById(`${prefix}-position-y-value`);
        if (scaleValue) scaleValue.textContent = `${Math.round(values.visual_scale * 100)}%`;
        if (positionXValue) positionXValue.textContent = `${Math.round(values.visual_position_x * 100)}%`;
        if (positionYValue) positionYValue.textContent = `${Math.round(values.visual_position_y * 100)}%`;
        const fadeControl = document.getElementById(`${prefix}-fade`);
        const transitionHelp = document.getElementById(`${prefix}-transition-help`);
        const isCut = values.visual_transition === 'cut';
        if (fadeControl) fadeControl.disabled = isCut;
        if (transitionHelp) {
            transitionHelp.textContent = isCut
                ? 'A cut changes shots instantly; duration is not used.'
                : 'Applied at the start and end of this shot.';
        }
    };
    ['fit', 'scale', 'position-x', 'position-y', 'transition', 'fade'].forEach((suffix) => {
        const control = document.getElementById(`${prefix}-${suffix}`);
        control?.addEventListener('input', update);
        control?.addEventListener('change', update);
    });
    update();
};

function getVisualAssetMediaType(asset) {
    return String(asset?.media_type || '').toLowerCase() === 'video' ? 'video' : 'image';
}

function buildVisualAssetMedia(asset, { preview = false } = {}) {
    const url = escapeTimelineHtml(asset?.url || '');
    const label = escapeTimelineHtml(asset?.prompt || asset?.filename || 'Visual asset');
    if (getVisualAssetMediaType(asset) === 'video') {
        return `<video src="${url}" ${preview ? 'controls autoplay muted' : 'muted preload="metadata"'} aria-label="${label}"></video>`;
    }
    return `<img src="${url}" alt="${label}" loading="lazy">`;
}

IndexTTSApp.prototype.getSelectedVisualAsset = function() {
    ensureTimelineState(this);
    return (this.timelineState.visualAssets || []).find(
        (asset) => asset.id === this.timelineState.selectedVisualAssetId,
    ) || null;
};

IndexTTSApp.prototype.getStoryboardVideoProfile = function() {
    const model = String(
        document.getElementById('visual-storyboard-video-profile')?.value
        || 'wan2.2-ti2v-5b',
    );
    if (model === 'ltx-video-2b-0.9.5') {
        return {
            model,
            label: 'LTX-Video 2B fast preview',
            qualityTier: 'preview',
            width: 768,
            height: 512,
            steps: 30,
            maxDuration: 8,
            defaultDuration: 4,
            supportsConditioningStrength: true,
        };
    }
    return {
        model: 'wan2.2-ti2v-5b',
        label: 'Wan2.2 TI2V 5B quality',
        qualityTier: 'quality',
        width: 1280,
        height: 704,
        steps: 20,
        maxDuration: 5,
        defaultDuration: 5,
        supportsConditioningStrength: false,
    };
};

IndexTTSApp.prototype.updateStoryboardVideoProfileControls = function({ preserveDuration = true } = {}) {
    const profile = this.getStoryboardVideoProfile();
    const durationSelect = document.getElementById('visual-storyboard-animation-duration');
    if (durationSelect) {
        const previous = preserveDuration ? safeTimelineNumber(durationSelect.value, profile.defaultDuration) : profile.defaultDuration;
        const durations = profile.qualityTier === 'quality' ? [2, 3, 4, 5] : [2, 4, 6, 8];
        durationSelect.innerHTML = durations.map((seconds) => (
            `<option value="${seconds}">${seconds} seconds</option>`
        )).join('');
        const nextDuration = durations.reduce((closest, value) => (
            Math.abs(value - previous) < Math.abs(closest - previous) ? value : closest
        ), profile.defaultDuration);
        durationSelect.value = String(nextDuration);
    }
    const strengthField = document.getElementById('visual-storyboard-animation-strength-field');
    if (strengthField) strengthField.hidden = !profile.supportsConditioningStrength;
    const note = document.getElementById('visual-storyboard-video-profile-note');
    if (note) {
        note.textContent = profile.qualityTier === 'quality'
            ? 'Wan2.2 creates a unique 1280 x 704 motion shot for final-quality work. Build longer scenes from several planned shots instead of repeating one clip.'
            : 'LTX-Video creates a faster lower-resolution preview for blocking the scene. Replace preview shots with quality shots before final export.';
    }
    return profile;
};

IndexTTSApp.prototype.getVisualTimelineTrack = function() {
    ensureTimelineState(this);
    return (this.timelineState.currentTimelineProject?.tracks || []).find((track) => (
        String(track.track_type || '').toLowerCase() === 'visual'
    )) || null;
};

IndexTTSApp.prototype.getSuggestedVisualTiming = function() {
    ensureTimelineState(this);
    const project = this.timelineState.currentTimelineProject || {};
    const visualTrack = this.getVisualTimelineTrack?.();
    const visualSegments = [...(visualTrack?.segments || [])]
        .sort((left, right) => safeTimelineNumber(left.start_time, 0) - safeTimelineNumber(right.start_time, 0));
    const playbackTime = this.isTimelinePlaybackBoundToProject?.(project.project_id)
        ? safeTimelineNumber(this.timelineState.timelinePlaybackCurrentTime, 0)
        : 0;
    const visualEnd = visualSegments.reduce((end, segment) => Math.max(
        end,
        safeTimelineNumber(segment.start_time, 0) + safeTimelineNumber(segment.duration, 0),
    ), 0);
    const startTime = playbackTime > 0.05 ? playbackTime : visualEnd;
    const boundaries = (project.tracks || [])
        .filter((track) => String(track.track_type || '').toLowerCase() !== 'visual')
        .flatMap((track) => (track.segments || []).flatMap((segment) => [
            safeTimelineNumber(segment.start_time, 0),
            safeTimelineNumber(segment.start_time, 0) + safeTimelineNumber(segment.duration, 0),
        ]))
        .filter((value) => value > startTime + 0.1)
        .sort((left, right) => left - right);
    const projectEnd = Math.max(startTime + 5, safeTimelineNumber(project.total_duration, 0));
    const nextBoundary = boundaries.find((value) => value - startTime >= 1.5) || projectEnd;
    const duration = Math.max(1.5, Math.min(12, nextBoundary - startTime || 5));
    const motionCycle = ['push_in', 'pan_right', 'pull_out', 'pan_left', 'drift_up', 'drift_down'];
    return {
        startTime: Math.round(startTime * 100) / 100,
        duration: Math.round(duration * 100) / 100,
        motion: motionCycle[visualSegments.length % motionCycle.length],
    };
};

IndexTTSApp.prototype.setVisualStoryboardBusy = function(isBusy, status = '') {
    ensureTimelineState(this);
    this.timelineState.visualStoryboardBusy = Boolean(isBusy);
    this.timelineState.visualStoryboardStatus = status;
    this.renderVisualStoryboard?.();
};

IndexTTSApp.prototype.loadVisualAssets = async function({ preserveSelection = true } = {}) {
    ensureTimelineState(this);
    const previousSelection = preserveSelection ? this.timelineState.selectedVisualAssetId : '';
    const [imageDetails, videoDetails] = await Promise.all([
        this.fetchVisualAssets({ suppressErrorNotification: true }),
        this.fetchVideoAssets({ suppressErrorNotification: true }).catch(() => ({ assets: [], count: 0 })),
    ]);
    this.timelineState.visualAssets = [
        ...(imageDetails.assets || []).map((asset) => ({ ...asset, media_type: 'image' })),
        ...(videoDetails.assets || []).map((asset) => ({ ...asset, media_type: 'video' })),
    ].sort((left, right) => String(right.created_at || '').localeCompare(String(left.created_at || '')));
    this.timelineState.selectedVisualAssetId = (
        this.timelineState.visualAssets.some((asset) => asset.id === previousSelection)
            ? previousSelection
            : this.timelineState.visualAssets[0]?.id || ''
    );
    this.renderVisualStoryboard?.();
    return {
        assets: this.timelineState.visualAssets,
        count: this.timelineState.visualAssets.length,
        image_count: imageDetails.count || 0,
        video_count: videoDetails.count || 0,
    };
};

IndexTTSApp.prototype.openVisualStoryboard = async function() {
    ensureTimelineState(this);
    this.setupVisualStoryboardEvents?.();
    const timing = this.getSuggestedVisualTiming();
    const modal = document.getElementById('visual-storyboard-modal');
    modal?.classList.add('show');
    modal?.setAttribute('aria-hidden', 'false');
    modal?.querySelectorAll('.visual-storyboard-library, .visual-storyboard-create, .visual-storyboard-shot')
        .forEach((section) => {
            section.scrollTop = 0;
        });
    const startInput = document.getElementById('visual-storyboard-start');
    const durationInput = document.getElementById('visual-storyboard-duration');
    const motionInput = document.getElementById('visual-storyboard-motion');
    if (startInput) startInput.value = timing.startTime.toFixed(2);
    if (durationInput) durationInput.value = timing.duration.toFixed(2);
    if (motionInput) motionInput.value = timing.motion;
    this.updateStoryboardVideoProfileControls({ preserveDuration: true });
    this.setVisualStoryboardBusy(true, 'Loading your visual library...');
    try {
        await this.loadVisualAssets();
        const timelineReady = Boolean(this.timelineState.currentTimelineProjectId && this.timelineState.currentTimelineProject);
        this.timelineState.visualStoryboardStatus = timelineReady
            ? (this.timelineState.visualAssets.length
                ? `${this.timelineState.visualAssets.length} visual assets ready.`
                : 'Generate or import the first image for this project.')
            : 'Create, import, or animate a shot now. Place the script on the timeline before adding it.';
    } catch (error) {
        this.timelineState.visualStoryboardStatus = error.message || 'Could not load visual assets.';
        this.showNotification('Visual library unavailable', this.timelineState.visualStoryboardStatus, 'error');
    } finally {
        this.timelineState.visualStoryboardBusy = false;
        this.renderVisualStoryboard();
    }
};

IndexTTSApp.prototype.closeVisualStoryboard = function() {
    const modal = document.getElementById('visual-storyboard-modal');
    modal?.classList.remove('show');
    modal?.setAttribute('aria-hidden', 'true');
};

IndexTTSApp.prototype.renderVisualStoryboard = function() {
    ensureTimelineState(this);
    const modal = document.getElementById('visual-storyboard-modal');
    if (!modal) return;
    const assetsRoot = document.getElementById('visual-storyboard-assets');
    const previewRoot = document.getElementById('visual-storyboard-preview');
    const statusRoot = document.getElementById('visual-storyboard-status');
    const busy = Boolean(this.timelineState.visualStoryboardBusy);
    const animationBusy = Boolean(this.timelineState.visualStoryboardAnimationBusy);
    const timelineReady = Boolean(this.timelineState.currentTimelineProjectId && this.timelineState.currentTimelineProject);
    const assets = this.timelineState.visualAssets || [];
    const selected = this.getSelectedVisualAsset();

    if (statusRoot) {
        statusRoot.innerHTML = busy
            ? `<i class="fas fa-spinner fa-spin"></i> ${escapeTimelineHtml(this.timelineState.visualStoryboardStatus || 'Working...')}`
            : escapeTimelineHtml(this.timelineState.visualStoryboardStatus || `${assets.length} visual assets ready.`);
        statusRoot.dataset.status = busy ? 'busy' : 'ready';
    }
    if (assetsRoot) {
        assetsRoot.innerHTML = assets.length ? assets.map((asset) => `
            <button
                type="button"
                class="visual-asset-tile${asset.id === selected?.id ? ' is-selected' : ''}"
                data-visual-asset-id="${escapeTimelineHtml(asset.id)}"
                aria-pressed="${asset.id === selected?.id}"
                title="${escapeTimelineHtml(asset.prompt || asset.filename)}"
            >
                ${buildVisualAssetMedia(asset)}
                <span>${escapeTimelineHtml(asset.prompt || (getVisualAssetMediaType(asset) === 'video' ? 'Animated shot' : asset.kind === 'imported' ? 'Imported image' : 'Generated image'))}</span>
                <small>${getVisualAssetMediaType(asset) === 'video' ? `AI motion${asset.duration ? ` · ${safeTimelineNumber(asset.duration, 0).toFixed(1)}s` : ''}` : asset.kind === 'imported' ? 'Imported image' : 'Generated image'}</small>
            </button>
        `).join('') : `
            <div class="visual-storyboard-empty">
                <i class="fas fa-image"></i>
                <strong>No images yet</strong>
                <span>Write a visual prompt or import an image you already own.</span>
            </div>
        `;
        assetsRoot.querySelectorAll('[data-visual-asset-id]').forEach((button) => {
            button.addEventListener('click', () => {
                this.timelineState.selectedVisualAssetId = button.dataset.visualAssetId || '';
                const nextAsset = this.getSelectedVisualAsset();
                const durationInput = document.getElementById('visual-storyboard-duration');
                if (durationInput && getVisualAssetMediaType(nextAsset) === 'video' && safeTimelineNumber(nextAsset?.duration, 0) > 0) {
                    durationInput.value = safeTimelineNumber(nextAsset.duration, 4).toFixed(2);
                }
                this.renderVisualStoryboard();
            });
        });
    }
    if (previewRoot) {
        previewRoot.innerHTML = selected ? `
            ${buildVisualAssetMedia(selected, { preview: true })}
            <div>
                <strong>${escapeTimelineHtml(selected.prompt || selected.filename)}</strong>
                <span>${getVisualAssetMediaType(selected) === 'video' ? 'Animated locally with source-frame and model provenance' : selected.kind === 'imported' ? 'Imported and sanitized locally' : 'Generated locally with saved provenance'}</span>
            </div>
        ` : `
            <div class="visual-preview-placeholder">
                <i class="fas fa-photo-film"></i>
                <span>Select an image or animated shot to place it on the timeline.</span>
            </div>
        `;
    }
    ['visual-storyboard-generate-btn', 'visual-storyboard-import-btn', 'visual-storyboard-animate-btn', 'visual-storyboard-add-btn', 'visual-storyboard-export-btn']
        .forEach((id) => {
            const button = document.getElementById(id);
            const requiresTimeline = id === 'visual-storyboard-add-btn' || id === 'visual-storyboard-export-btn';
            const requiresImage = id === 'visual-storyboard-animate-btn';
            if (button) button.disabled = busy
                || (requiresTimeline && !timelineReady)
                || (id === 'visual-storyboard-add-btn' && !selected)
                || (requiresImage && (!selected || getVisualAssetMediaType(selected) !== 'image'));
        });
    const cancelButton = document.getElementById('visual-storyboard-cancel-animation-btn');
    if (cancelButton) {
        cancelButton.hidden = !animationBusy;
        cancelButton.disabled = !animationBusy;
    }
    const motionControl = document.getElementById('visual-storyboard-motion');
    if (motionControl) {
        motionControl.disabled = getVisualAssetMediaType(selected) === 'video';
        if (getVisualAssetMediaType(selected) === 'video') motionControl.value = 'static';
    }
};

IndexTTSApp.prototype.generateStoryboardVisual = async function() {
    ensureTimelineState(this);
    const prompt = String(document.getElementById('visual-storyboard-prompt')?.value || '').trim();
    if (!prompt) {
        this.showNotification('Describe the image', 'Write what should be visible in the shot before generating.', 'warning');
        return;
    }
    const selection = this.getImageGenerationProjectSelection?.()
        || this.getVisualManagerSelection?.()
        || { provider_id: 'comfyui-image-generation', base_url: 'http://127.0.0.1:8188', model: 'z-image-turbo' };
    this.setVisualStoryboardBusy(true, 'Generating the image locally...');
    try {
        const result = await this.generateVisualAsset({
            selection,
            prompt,
            width: 1344,
            height: 768,
            steps: 8,
        });
        await this.loadVisualAssets({ preserveSelection: false });
        const generated = (this.timelineState.visualAssets || []).find((asset) => asset.filename === result.filename);
        if (generated) this.timelineState.selectedVisualAssetId = generated.id;
        this.timelineState.visualStoryboardStatus = 'Image ready. Review it, then add it to the timeline.';
        this.showNotification('Visual ready', 'The image was generated locally and added to your library.', 'success');
    } catch (error) {
        this.timelineState.visualStoryboardStatus = error.message || 'Image generation failed.';
        this.showNotification('Visual generation failed', this.timelineState.visualStoryboardStatus, 'error');
    } finally {
        this.timelineState.visualStoryboardBusy = false;
        this.renderVisualStoryboard();
    }
};

IndexTTSApp.prototype.getVideoGenerationSelection = function() {
    const visualSelection = this.getImageGenerationProjectSelection?.()
        || this.getVisualManagerSelection?.()
        || {};
    return {
        provider_id: 'comfyui-video-generation',
        base_url: visualSelection.base_url || 'http://127.0.0.1:8188',
        model: this.getStoryboardVideoProfile().model,
    };
};

IndexTTSApp.prototype.animateStoryboardVisual = async function() {
    ensureTimelineState(this);
    const source = this.getSelectedVisualAsset();
    if (!source || getVisualAssetMediaType(source) !== 'image') {
        this.showNotification('Choose a source image', 'Select a generated or imported image before animating it.', 'warning');
        return;
    }
    const prompt = String(document.getElementById('visual-storyboard-motion-prompt')?.value || '').trim();
    if (!prompt) {
        this.showNotification('Describe the motion', 'Describe what moves and how the camera should behave.', 'warning');
        return;
    }
    const selection = this.getVideoGenerationSelection();
    const profile = this.getStoryboardVideoProfile();
    const requestedDuration = Math.max(2, Math.min(profile.maxDuration, safeTimelineNumber(
        document.getElementById('visual-storyboard-animation-duration')?.value,
        profile.defaultDuration,
    )));
    const conditioningStrength = Math.max(0.5, Math.min(1, safeTimelineNumber(
        document.getElementById('visual-storyboard-animation-strength')?.value,
        1,
    )));
    this.timelineState.visualStoryboardAnimationBusy = true;
    this.setVisualStoryboardBusy(true, 'Checking the local video engine and model files...');
    try {
        const providerStatus = await this.testVideoProvider(selection, { suppressErrorNotification: true });
        if (!providerStatus.profile_ready) {
            const missing = (providerStatus.missing_files || []).join(', ');
            throw new Error(`${profile.label} is not ready in ComfyUI. Missing: ${missing || 'required model files'}.`);
        }
        this.timelineState.visualStoryboardStatus = 'Animating the selected frame locally. This can take several minutes on the first run...';
        this.renderVisualStoryboard();
        this._visualAnimationAbortController = new AbortController();
        const generationRequest = {
            selection,
            source_kind: source.kind,
            source_filename: source.filename,
            prompt,
            width: profile.width,
            height: profile.height,
            duration: requestedDuration,
            steps: profile.steps,
        };
        if (profile.supportsConditioningStrength) {
            generationRequest.conditioning_strength = conditioningStrength;
        }
        const result = await this.generateVideoAsset(generationRequest, {
            suppressErrorNotification: true,
            signal: this._visualAnimationAbortController.signal,
        });
        await this.loadVisualAssets({ preserveSelection: false });
        const generated = (this.timelineState.visualAssets || []).find((asset) => asset.filename === result.filename);
        if (generated) this.timelineState.selectedVisualAssetId = generated.id;
        const durationInput = document.getElementById('visual-storyboard-duration');
        if (durationInput) durationInput.value = safeTimelineNumber(result.duration, requestedDuration).toFixed(2);
        this.timelineState.visualStoryboardStatus = 'Animated shot ready. Play it, retry if needed, or add it to the timeline.';
        this.showNotification('Animated shot ready', 'Review the motion before adding it to the timeline.', 'success');
    } catch (error) {
        const interrupted = error?.name === 'AbortError' || /abort|interrupt/i.test(String(error?.message || ''));
        this.timelineState.visualStoryboardStatus = interrupted
            ? 'Video generation stopped. The source image is unchanged.'
            : error.message || 'Image-to-video generation failed.';
        this.showNotification(
            interrupted ? 'Animation stopped' : 'Animation failed',
            this.timelineState.visualStoryboardStatus,
            interrupted ? 'info' : 'error',
        );
    } finally {
        this._visualAnimationAbortController = null;
        this.timelineState.visualStoryboardAnimationBusy = false;
        this.timelineState.visualStoryboardBusy = false;
        this.renderVisualStoryboard();
    }
};

IndexTTSApp.prototype.cancelStoryboardAnimation = async function() {
    ensureTimelineState(this);
    if (!this.timelineState.visualStoryboardAnimationBusy) return;
    this.timelineState.visualStoryboardStatus = 'Stopping the local video generation request...';
    this.renderVisualStoryboard();
    this._visualAnimationAbortController?.abort();
    try {
        await this.interruptVideoGeneration(this.getVideoGenerationSelection(), { suppressErrorNotification: true });
    } catch (error) {
        console.warn('Could not confirm ComfyUI interruption:', error);
    }
};

IndexTTSApp.prototype.importStoryboardVisual = async function(file) {
    if (!file) return;
    this.setVisualStoryboardBusy(true, 'Checking and importing the image...');
    try {
        const result = await this.importVisualAsset(file, { suppressErrorNotification: true });
        await this.loadVisualAssets({ preserveSelection: false });
        const imported = (this.timelineState.visualAssets || []).find((asset) => asset.filename === result.filename);
        if (imported) this.timelineState.selectedVisualAssetId = imported.id;
        this.timelineState.visualStoryboardStatus = 'Image imported safely and ready to place.';
        this.showNotification('Image imported', 'The image was decoded, sanitized, and added to the visual library.', 'success');
    } catch (error) {
        this.timelineState.visualStoryboardStatus = error.message || 'Image import failed.';
        this.showNotification('Image import failed', this.timelineState.visualStoryboardStatus, 'error');
    } finally {
        this.timelineState.visualStoryboardBusy = false;
        this.renderVisualStoryboard();
    }
};

IndexTTSApp.prototype.ensureVisualTimelineTrack = async function() {
    const existing = this.getVisualTimelineTrack?.();
    if (existing) return existing;
    return this.createTimelineTrackInternal({
        trackName: 'Visual Storyboard',
        trackType: 'visual',
        speakerFilename: '',
        preserveTrackInputs: true,
    });
};

IndexTTSApp.prototype.addStoryboardVisualToTimeline = async function() {
    ensureTimelineState(this);
    const asset = this.getSelectedVisualAsset();
    if (!asset || !this.timelineState.currentTimelineProjectId) return;
    const startTime = Math.max(0, safeTimelineNumber(document.getElementById('visual-storyboard-start')?.value, 0));
    const duration = Math.max(0.5, safeTimelineNumber(document.getElementById('visual-storyboard-duration')?.value, 5));
    const mediaType = getVisualAssetMediaType(asset);
    const motion = mediaType === 'video' ? 'static' : document.getElementById('visual-storyboard-motion')?.value || 'push_in';
    const fit = document.getElementById('visual-storyboard-fit')?.value || 'cover';
    const transition = document.getElementById('visual-storyboard-transition')?.value || 'crossfade';
    const fadeSeconds = Math.max(0, Math.min(2, safeTimelineNumber(document.getElementById('visual-storyboard-fade')?.value, 0.35)));
    this.setVisualStoryboardBusy(true, 'Placing the shot on the timeline...');
    try {
        const track = await this.ensureVisualTimelineTrack();
        const addShot = () => this.apiRequest(
            `/timeline/${encodeURIComponent(this.timelineState.currentTimelineProjectId)}/tracks/${encodeURIComponent(track.track_id)}/segments`,
            {
                method: 'POST',
                body: JSON.stringify({
                    track_id: track.track_id,
                    text: asset.prompt || 'Visual shot',
                    start_time: startTime,
                    duration,
                    segment_type: 'visual',
                    visual_filename: asset.filename,
                    visual_media_type: mediaType,
                    visual_motion: motion,
                    visual_fit: fit,
                    visual_transition: VISUAL_TRANSITIONS.has(transition) ? transition : 'crossfade',
                    visual_fade_seconds: fadeSeconds,
                    visual_provenance: asset.generation_provenance || asset.import_provenance || {},
                }),
            },
        );
        const response = typeof this.runTimelineHistoryMutation === 'function'
            ? await this.runTimelineHistoryMutation('Add visual shot', addShot)
            : await addShot();
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.timelineState.selectedTimelineTrackId = track.track_id;
        this.timelineState.selectedTimelineSegmentId = response.segment.segment_id;
        this.timelineState.timelineExportDirty = true;
        this.renderTimelineProject();
        const nextTiming = this.getSuggestedVisualTiming();
        const startInput = document.getElementById('visual-storyboard-start');
        const motionInput = document.getElementById('visual-storyboard-motion');
        if (startInput) startInput.value = nextTiming.startTime.toFixed(2);
        if (motionInput) motionInput.value = nextTiming.motion;
        this.timelineState.visualStoryboardStatus = `Shot placed at ${formatTimelineSeconds(startTime)}s.`;
        this.showNotification(
            'Shot added',
            mediaType === 'video'
                ? 'The animated shot is now placed on the same timeline as your audio.'
                : 'The image now moves with the same timeline as your audio.',
            'success',
        );
    } catch (error) {
        this.timelineState.visualStoryboardStatus = error.message || 'Could not add the visual shot.';
        this.showNotification('Could not add shot', this.timelineState.visualStoryboardStatus, 'error');
    } finally {
        this.timelineState.visualStoryboardBusy = false;
        this.renderVisualStoryboard();
    }
};

IndexTTSApp.prototype.exportStoryboardVideo = async function() {
    ensureTimelineState(this);
    const projectId = this.timelineState.currentTimelineProjectId;
    if (!projectId) return;
    this.setVisualStoryboardBusy(true, 'Mixing audio and rendering the 1080p MP4...');
    try {
        const response = await this.exportTimelineVideoRequest(projectId, {
            output_filename: `draft-to-take-${String(projectId).replace(/[^A-Za-z0-9_-]+/g, '-')}.mp4`,
            width: 1920,
            height: 1080,
            fps: 30,
            background_color: '#0b1020',
        }, { suppressErrorNotification: true });
        this.timelineState.currentTimelineVideoFilename = response.output_filename || '';
        this.timelineState.visualStoryboardStatus = `Video ready: ${response.output_filename}`;
        this.renderVisualStoryboard();
        const anchor = document.createElement('a');
        anchor.href = `/api/timeline/${encodeURIComponent(projectId)}/video-export/download?filename=${encodeURIComponent(response.output_filename)}`;
        anchor.download = response.output_filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        this.showNotification('Video ready', `Exported ${formatTimelineSeconds(response.duration, 1)}s as 1080p MP4.`, 'success');
    } catch (error) {
        this.timelineState.visualStoryboardStatus = error.message || 'Video export failed.';
        this.showNotification('Video export failed', this.timelineState.visualStoryboardStatus, 'error');
    } finally {
        this.timelineState.visualStoryboardBusy = false;
        this.renderVisualStoryboard();
    }
};

IndexTTSApp.prototype.saveTimelineSelectedVisualSegment = async function({
    controlPrefix = 'timeline-selected-visual',
} = {}) {
    ensureTimelineState(this);
    const track = this.findTimelineTrack(this.timelineState.selectedTimelineTrackId);
    const segment = this.findTimelineSegment(this.timelineState.selectedTimelineTrackId, this.timelineState.selectedTimelineSegmentId);
    if (!track || !segment || !this.timelineState.currentTimelineProjectId) return;
    const text = String(document.getElementById(`${controlPrefix}-text`)?.value || segment.text || '').trim() || 'Visual shot';
    const startTime = Math.max(0, safeTimelineNumber(document.getElementById(`${controlPrefix}-start`)?.value, segment.start_time));
    const duration = Math.max(0.5, safeTimelineNumber(document.getElementById(`${controlPrefix}-duration`)?.value, segment.duration));
    const visualControls = this.readTimelineVisualEditingControls?.(controlPrefix, segment) || {};
    const historyEntry = this.captureTimelineHistory?.('Edit visual shot');
    try {
        await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments/${segment.segment_id}`, {
            method: 'PUT',
            body: JSON.stringify({ start_time: startTime, duration }),
        });
        await this.apiRequest(`/timeline/${this.timelineState.currentTimelineProjectId}/tracks/${track.track_id}/segments/${segment.segment_id}/properties`, {
            method: 'PUT',
            body: JSON.stringify({
                text,
                duration,
                ...visualControls,
            }),
        });
        await this.loadTimelineProject(this.timelineState.currentTimelineProjectId);
        this.timelineState.selectedTimelineTrackId = track.track_id;
        this.timelineState.selectedTimelineSegmentId = segment.segment_id;
        this.renderTimelineProject();
        this.showNotification('Visual shot updated', 'Timing, framing, and motion settings were saved.', 'success');
    } catch (error) {
        this.removeTimelineHistoryEntry?.(historyEntry);
        this.showNotification('Could not update visual', error.message || 'The visual shot was not saved.', 'error');
    }
};

IndexTTSApp.prototype.renderTimelineSelectedVisualSegmentPanel = function(panel, track, segment) {
    const controlPrefix = 'timeline-selected-visual';
    const isVideo = String(segment.visual_media_type || 'image').toLowerCase() === 'video';
    const assetUrl = isVideo
        ? `/api/visuals/video/assets/${encodeURIComponent(segment.visual_filename || '')}`
        : `/api/visuals/assets/${segment.visual_filename?.startsWith('visual-import-') ? 'imported' : 'generated'}/${encodeURIComponent(segment.visual_filename || '')}`;
    panel.innerHTML = `
        <div class="timeline-selected-card timeline-selected-visual-card">
            <div class="timeline-selected-visual-preview">
                ${isVideo
                    ? `<video src="${escapeTimelineHtml(assetUrl)}" controls muted data-timeline-visual-preview="${controlPrefix}" style="${escapeTimelineHtml(this.getTimelineVisualPreviewStyle?.(segment) || '')}" aria-label="Selected animated timeline shot"></video>`
                    : `<img src="${escapeTimelineHtml(assetUrl)}" data-timeline-visual-preview="${controlPrefix}" style="${escapeTimelineHtml(this.getTimelineVisualPreviewStyle?.(segment) || '')}" alt="Selected timeline visual">`}
            </div>
            <div class="script-canvas-selected-line-editor">
                <div class="timeline-selected-title">Selected ${isVideo ? 'animated' : 'visual'} shot</div>
                <div class="timeline-selected-meta">${isVideo ? 'AI motion' : 'Image'} &bull; ${escapeTimelineHtml(track.track_name)} &bull; ${formatTimelineSeconds(segment.start_time)}s start</div>
                <label class="script-canvas-selected-line-field script-canvas-selected-line-field-wide">
                    <span>Shot description</span>
                        <textarea id="${controlPrefix}-text" rows="2">${escapeTimelineHtml(segment.text || '')}</textarea>
                </label>
                <div class="script-canvas-selected-line-grid">
                    <label class="script-canvas-selected-line-field">
                        <span>Start</span>
                        <input id="${controlPrefix}-start" type="number" min="0" step="0.01" value="${safeTimelineNumber(segment.start_time, 0).toFixed(2)}">
                    </label>
                    <label class="script-canvas-selected-line-field">
                        <span>Duration</span>
                        <input id="${controlPrefix}-duration" type="number" min="0.5" step="0.01" value="${safeTimelineNumber(segment.duration, 5).toFixed(2)}">
                    </label>
                </div>
                ${this.buildTimelineVisualEditingControls?.(segment, controlPrefix, { isVideo }) || ''}
                <div class="script-canvas-selected-line-actions">
                    <button type="button" class="btn btn-primary" id="timeline-save-selected-visual-btn"><i class="fas fa-floppy-disk"></i> Save Shot</button>
                    <button type="button" class="btn btn-secondary" id="timeline-replace-selected-visual-btn"><i class="fas fa-images"></i> Replace Shot</button>
                    <button type="button" class="btn btn-secondary" data-timeline-command="duplicate"><i class="fas fa-clone"></i> Duplicate Shot</button>
                    <button type="button" class="btn btn-secondary" id="timeline-delete-selected-btn"><i class="fas fa-trash"></i> Delete Shot</button>
                </div>
            </div>
        </div>
    `;
    this.bindTimelineVisualEditingControls?.(controlPrefix, segment);
    document.getElementById('timeline-save-selected-visual-btn')?.addEventListener('click', () => this.saveTimelineSelectedVisualSegment({ controlPrefix }));
    document.getElementById('timeline-replace-selected-visual-btn')?.addEventListener('click', () => this.openVisualStoryboard());
    document.getElementById('timeline-delete-selected-btn')?.addEventListener('click', () => this.deleteSelectedTimelineSegment());
};

IndexTTSApp.prototype.syncVisualStoryboardTransitionControl = function() {
    const transition = document.getElementById('visual-storyboard-transition')?.value || 'crossfade';
    const duration = document.getElementById('visual-storyboard-fade');
    const help = document.getElementById('visual-storyboard-transition-help');
    const isCut = transition === 'cut';
    if (duration) duration.disabled = isCut;
    if (help) {
        help.textContent = isCut
            ? 'A cut changes shots instantly; duration is not used.'
            : 'Applied at the start and end of this shot.';
    }
};

IndexTTSApp.prototype.setupVisualStoryboardEvents = function() {
    ensureTimelineState(this);
    if (this.timelineState.visualStoryboardEventsBound) return;
    this.timelineState.visualStoryboardEventsBound = true;
    const bind = (id, handler) => document.getElementById(id)?.addEventListener('click', handler);
    bind('visual-storyboard-close-btn', () => this.closeVisualStoryboard());
    bind('visual-storyboard-generate-btn', () => this.generateStoryboardVisual());
    bind('visual-storyboard-animate-btn', () => this.animateStoryboardVisual());
    bind('visual-storyboard-cancel-animation-btn', () => this.cancelStoryboardAnimation());
    bind('visual-storyboard-add-btn', () => this.addStoryboardVisualToTimeline());
    bind('visual-storyboard-export-btn', () => this.exportStoryboardVideo());
    bind('visual-storyboard-import-btn', () => document.getElementById('visual-storyboard-file-input')?.click());
    document.getElementById('visual-storyboard-video-profile')?.addEventListener('change', () => {
        this.updateStoryboardVideoProfileControls({ preserveDuration: false });
    });
    document.getElementById('visual-storyboard-transition')?.addEventListener('change', () => {
        this.syncVisualStoryboardTransitionControl();
    });
    this.syncVisualStoryboardTransitionControl();
    document.getElementById('visual-storyboard-file-input')?.addEventListener('change', (event) => {
        const file = event.target.files?.[0];
        if (file) this.importStoryboardVisual(file);
        event.target.value = '';
    });
    document.getElementById('visual-storyboard-modal')?.addEventListener('click', (event) => {
        if (event.target.id === 'visual-storyboard-modal') this.closeVisualStoryboard();
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        const modal = document.getElementById('visual-storyboard-modal');
        if (modal && (modal.classList.contains('show') || modal.getAttribute('aria-hidden') === 'false')) {
            event.preventDefault();
            this.closeVisualStoryboard();
        }
    });
};
