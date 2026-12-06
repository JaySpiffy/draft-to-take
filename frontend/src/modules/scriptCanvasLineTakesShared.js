// Script Canvas production-line preview, take controls, and audio quality summaries.

import {
    cleanScriptCanvasDialogueForTts,
    escapeScriptCanvasHtml,
    hasScriptCanvasTimelineEmotionVectors,
    normalizeScriptCanvasLineMatchText,
    safeScriptCanvasNumber,
    stripScriptCanvasSoundMarkers,
} from './scriptCanvasUtils.js?v=2026-12-06-quality-polish-216';
import { ensureTimelineState } from './timelineEditorShared.js';

export const SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE = 80;
export const SCRIPT_CANVAS_TAKE_FILTERS = [
    { key: 'all', label: 'All', title: 'Show every production line.' },
    { key: 'needs-audio', label: 'Needs Audio', title: 'Show placed lines without generated audio.' },
    { key: 'needs-review', label: 'Review', title: 'Show takes the audio judge marked for review or retry.' },
    { key: 'locked', label: 'Locked', title: 'Show takes protected from bulk regeneration.' },
    { key: 'not-placed', label: 'Not Placed', title: 'Show script lines that are not on the timeline yet.' },
];

export function hasScriptCanvasTimelineTextDrift(segmentText = '', lineText = '') {
    return normalizeScriptCanvasLineMatchText(stripScriptCanvasSoundMarkers(segmentText))
        !== normalizeScriptCanvasLineMatchText(stripScriptCanvasSoundMarkers(lineText));
}

export function getScriptCanvasLinePreviewLimit(currentLimit, totalLines, pageSize = SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE) {
    const safeTotal = Math.max(0, Number(totalLines) || 0);
    const safePageSize = Math.max(1, Number(pageSize) || SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE);
    const requestedLimit = Number(currentLimit);
    const safeCurrentLimit = Number.isFinite(requestedLimit) && requestedLimit > 0
        ? requestedLimit
        : safePageSize;
    return Math.min(safeTotal, Math.max(safePageSize, Math.ceil(safeCurrentLimit)));
}

export function getScriptCanvasExpandedLinePreviewLimit(currentLimit, targetLineIndex, pageSize = SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE) {
    const safeIndex = Math.max(0, Number(targetLineIndex) || 0);
    const safePageSize = Math.max(1, Number(pageSize) || SCRIPT_CANVAS_LINE_PREVIEW_PAGE_SIZE);
    const currentPageLimit = Math.max(safePageSize, Number(currentLimit) || safePageSize);
    const targetPageLimit = Math.ceil((safeIndex + 1) / safePageSize) * safePageSize;
    return Math.max(currentPageLimit, targetPageLimit);
}

export function formatScriptCanvasEditableRawLine(line = {}) {
    const speakerLabel = String(line.speakerLabel || '').trim();
    const text = cleanScriptCanvasDialogueForTts(line.text || '');
    if (!speakerLabel || !text) {
        return '';
    }
    const markers = (Array.isArray(line.soundMarkers) ? line.soundMarkers : [])
        .map((marker) => String(marker?.raw || '').trim())
        .filter(Boolean)
        .join(' ');
    return `${speakerLabel}: ${text}${markers ? ` ${markers}` : ''}`.trim();
}

export function normalizeScriptCanvasQualityVerdict(value) {
    const verdict = String(value || '').toLowerCase().trim();
    if (['pass', 'review', 'regenerate', 'pending', 'missing'].includes(verdict)) {
        return verdict;
    }
    return '';
}

export function formatScriptCanvasQualityScore(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        return '';
    }
    return `${Math.round(Math.max(0, Math.min(1, numeric)) * 100)}%`;
}

export function getScriptCanvasReportRecommendations(report = {}) {
    return (
        report.quality_recommendations
        || report.recommendations
        || report.judge_report?.recommendations
        || []
    ).map((item) => String(item || '').trim()).filter(Boolean);
}

export function getScriptCanvasSimilarityScore(report = {}) {
    const rawScore = (
        report.judge_report?.scores?.speaker_similarity
        ?? report.scores?.speaker_similarity
        ?? report.similarity?.similarity
        ?? report.similarity?.similarity_score
        ?? report.similarity_score
    );
    const score = Number(rawScore);
    return Number.isFinite(score) && score >= 0 ? score : null;
}

export function isScriptCanvasSimilarityReliable(report = {}) {
    const explicit = report.judge_report?.speaker_similarity_reliable
        ?? report.speaker_similarity_reliable;
    return explicit !== false;
}

export function isScriptCanvasProbablyNarrationLabel(label = '') {
    const text = String(label || '').trim();
    if (!text) {
        return false;
    }
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length < 5) {
        return false;
    }
    if (/^(the|a|an|then|there|this|that|he|she|they|it|we|you|i)\b/i.test(text)) {
        return true;
    }
    return /\b(was|were|is|are|had|has|have|blared|said|asked|answered|whispered|shouted|muttered|laughed|cried|stared|grabbed|walked|turned|opened|closed)\b/i.test(text);
}

export function getScriptCanvasTakeReviewReason({ line = {}, takeInfo = {}, textDrifted = false, unitNoun = 'scene' } = {}) {
    const status = takeInfo.status || 'not-placed';
    const speakerLabel = String(line.speakerLabel || 'this speaker').trim() || 'this speaker';
    if (!takeInfo.speaker) {
        if (isScriptCanvasProbablyNarrationLabel(speakerLabel)) {
            return `This looks like narration before a colon. Rewrite it under a role such as Narrator, or assign "${speakerLabel}" to a prepared voice.`;
        }
        return `"${speakerLabel}" needs an assigned prepared voice before generation.`;
    }
    if (textDrifted) {
        return 'Editor text changed after timeline placement; update matched clips or rebuild the scene before judging.';
    }
    if (status === 'generating') {
        return 'Audio is being generated for this clip.';
    }
    if (status === 'not-placed') {
        return `Place this ${String(unitNoun || 'scene').toLowerCase()} on the timeline to create a clip for this line.`;
    }
    if (status === 'needs-audio') {
        return 'Timeline clip exists but audio has not been generated yet.';
    }
    if (status === 'not-judged') {
        return 'Run Judge Takes to check similarity, loudness, pacing, and basic audio health.';
    }
    if (status === 'locked') {
        return 'Locked takes are protected from bulk retry.';
    }

    const qualitySummary = takeInfo.qualitySummary || null;
    const report = qualitySummary?.report || {};
    const health = report.audio_health || report.judge_report?.audio_health || {};
    const flags = health.flags || {};
    const similarityScore = getScriptCanvasSimilarityScore(report);
    if (similarityScore !== null && similarityScore < 0.6 && isScriptCanvasSimilarityReliable(report)) {
        return `Low similarity (${formatScriptCanvasQualityScore(similarityScore)}); try retrying or improving the speaker prompt.`;
    }
    if (flags.near_silent) {
        return 'Missing or near-silent audio; regenerate this take.';
    }
    if (flags.too_quiet) {
        return 'Too quiet; listen before locking or regenerate the take.';
    }
    if (flags.clipping || flags.too_loud) {
        return 'Too loud or clipping; regenerate with safer settings.';
    }
    if (flags.long_internal_silence || flags.dropout_risk) {
        return 'Silent gaps were detected inside the take.';
    }
    if (flags.rushed_delivery || flags.duration_too_short) {
        return 'Delivery may be rushed for this line.';
    }
    if (flags.slow_delivery || flags.duration_too_long) {
        return 'Delivery may be slow for this line.';
    }

    const recommendations = getScriptCanvasReportRecommendations(report);
    if (recommendations.length && ['review', 'regenerate'].includes(qualitySummary?.verdict)) {
        return recommendations[0];
    }
    if (qualitySummary?.verdict === 'pass') {
        return 'Automatic checks passed; listen once, then lock it if it works.';
    }
    return '';
}

export function getScriptCanvasLineEmotionStatus({ segment = null } = {}) {
    if (!segment) {
        return null;
    }

    const method = String(segment.emotion_control_method || '').toLowerCase();
    if (hasScriptCanvasTimelineEmotionVectors(segment)) {
        return {
            className: 'emotion-ready',
            icon: 'fa-brain',
            label: 'Emotion ready',
            title: 'This timeline clip has emotion vectors ready for generation.',
        };
    }

    if (method === 'from_text' && String(segment.emotion_text || '').trim()) {
        return {
            className: 'emotion-text',
            icon: 'fa-message',
            label: 'Text emotion',
            title: 'This timeline clip uses a written emotion prompt instead of detected vectors.',
        };
    }

    if (
        segment.script_canvas_emotion_detection_failed
        || String(segment.script_canvas_emotion_status || '').toLowerCase() === 'failed'
        || String(segment.script_canvas_emotion_error || '').trim()
    ) {
        return {
            className: 'emotion-failed',
            icon: 'fa-triangle-exclamation',
            label: 'Detection failed',
            title: 'Emotion detection could not prepare this clip. Run Detect Active Scene Emotions before generating it.',
        };
    }

    const explicitStatus = String(segment.script_canvas_emotion_status || '').trim().toLowerCase();
    const explicitPerformanceMethod = String(
        segment.performance_direction?.emotion_control_method || '',
    ).trim().toLowerCase();
    const hasGeneratedAudio = Boolean(
        String(segment.audio_filename || '').trim()
        || segment.generated
        || (Array.isArray(segment.takes) && segment.takes.length > 0)
    );
    const activeTakeMethod = Array.isArray(segment.takes) && segment.takes.length > 0
        ? String(
            (
                segment.takes.find((take) => take && take.take_id === segment.active_take_id)
                || segment.takes[segment.takes.length - 1]
            )?.emotion_controls?.method || '',
        ).trim().toLowerCase()
        : '';

    if (
        explicitStatus === 'neutral'
        || explicitStatus === 'from_speaker'
        || explicitPerformanceMethod === 'from_speaker'
        || ((method === 'from_speaker' || !method) && (hasGeneratedAudio || activeTakeMethod === 'from_speaker'))
    ) {
        return {
            className: 'emotion-neutral',
            icon: 'fa-volume-low',
            label: 'Reference voice',
            title: 'This timeline clip uses neutral speaker-reference delivery without added emotion vectors.',
        };
    }

    return {
        className: 'emotion-missing',
        icon: 'fa-brain',
        label: 'Needs emotion',
        title: 'Run Detect Active Scene Emotions before generating, or choose Generate Neutral Audio.',
    };
}

export function getScriptCanvasCompactLabelList(labels = [], maxLabels = 4) {
    const cleaned = [...new Set(labels.map((label) => String(label || '').trim()).filter(Boolean))];
    if (cleaned.length <= maxLabels) {
        return cleaned.join(', ');
    }
    return `${cleaned.slice(0, maxLabels).join(', ')} +${cleaned.length - maxLabels} more`;
}

export function buildScriptCanvasNextActionButton(action, label, icon, variant = 'secondary') {
    const guidedClass = variant === 'primary' ? ' is-guided-next' : '';
    return `
        <button
            type="button"
            class="btn btn-${variant} btn-small${guidedClass}"
            data-script-canvas-next-action="${escapeScriptCanvasHtml(action)}"
        >
            <i class="fas ${escapeScriptCanvasHtml(icon)}"></i> ${escapeScriptCanvasHtml(label)}
        </button>
    `;
}
