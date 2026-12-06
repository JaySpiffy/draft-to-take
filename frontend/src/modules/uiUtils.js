// IndexTTS2 UI Utilities Module

// Check if IndexTTSApp is available before trying to extend it
if (typeof IndexTTSApp === 'undefined') {
    console.error('IndexTTSApp is not defined! This is the source of the error.');
}

function escapeNotificationHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

const NOTIFICATION_HISTORY_KEY = 'draftToTakeNotificationHistory';
const NOTIFICATION_HISTORY_LIMIT = 40;

function formatNotificationHistoryTime(timestamp) {
    const date = new Date(Number(timestamp) || Date.now());
    if (Number.isNaN(date.getTime())) {
        return 'Just now';
    }
    return date.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

IndexTTSApp.prototype.loadNotificationHistory = function() {
    if (Array.isArray(this.notificationHistory)) {
        return this.notificationHistory;
    }
    try {
        const parsed = JSON.parse(localStorage.getItem(NOTIFICATION_HISTORY_KEY) || '[]');
        this.notificationHistory = Array.isArray(parsed) ? parsed.slice(0, NOTIFICATION_HISTORY_LIMIT) : [];
    } catch (error) {
        console.warn('Failed to load notification history:', error);
        this.notificationHistory = [];
    }
    return this.notificationHistory;
};

IndexTTSApp.prototype.persistNotificationHistory = function() {
    try {
        localStorage.setItem(NOTIFICATION_HISTORY_KEY, JSON.stringify((this.notificationHistory || []).slice(0, NOTIFICATION_HISTORY_LIMIT)));
    } catch (error) {
        console.warn('Failed to persist notification history:', error);
    }
};

IndexTTSApp.prototype.recordNotificationHistory = function(title, message, type = 'info', options = {}) {
    if (options.recordHistory === false || options.busy) {
        return;
    }

    const item = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: Date.now(),
        type: ['success', 'error', 'warning', 'info'].includes(type) ? type : 'info',
        title: String(title || '').trim() || 'Activity',
        message: String(message || '').trim(),
        detail: String(options.detail || '').trim(),
    };
    this.notificationHistory = [item, ...this.loadNotificationHistory()].slice(0, NOTIFICATION_HISTORY_LIMIT);
    this.persistNotificationHistory();
    this.renderNotificationHistoryPanel?.();
};

IndexTTSApp.prototype.renderNotificationHistoryPanel = function() {
    const list = document.getElementById('notification-history-list');
    if (!list) {
        return;
    }

    const history = this.loadNotificationHistory();
    if (!history.length) {
        list.innerHTML = '<div class="notification-history-empty">No recent activity yet.</div>';
        return;
    }

    const iconMap = {
        success: 'fa-check-circle',
        error: 'fa-exclamation-circle',
        warning: 'fa-exclamation-triangle',
        info: 'fa-info-circle',
    };
    list.innerHTML = history.map((item) => `
        <article class="notification-history-item type-${escapeNotificationHtml(item.type)}">
            <i class="fas ${escapeNotificationHtml(iconMap[item.type] || iconMap.info)}"></i>
            <div class="notification-history-copy">
                <strong>${escapeNotificationHtml(item.title)}</strong>
                ${item.message ? `<span>${escapeNotificationHtml(item.message)}</span>` : ''}
                ${item.detail ? `<span>${escapeNotificationHtml(item.detail)}</span>` : ''}
                <small>${escapeNotificationHtml(formatNotificationHistoryTime(item.timestamp))}</small>
            </div>
        </article>
    `).join('');
};

IndexTTSApp.prototype.setNotificationHistoryPanelOpen = function(isOpen) {
    const panel = document.getElementById('notification-history-panel');
    const toggle = document.getElementById('notification-history-toggle');
    const open = Boolean(isOpen);
    if (!panel) {
        return;
    }
    panel.hidden = !open;
    toggle?.classList.toggle('is-open', open);
    toggle?.setAttribute('aria-expanded', String(open));
    if (open) {
        this.renderNotificationHistoryPanel?.();
    }
};

IndexTTSApp.prototype.setupNotificationHistoryEvents = function() {
    const toggle = document.getElementById('notification-history-toggle');
    const closeButton = document.getElementById('notification-history-close');
    if (toggle) {
        toggle.addEventListener('click', () => {
            const panel = document.getElementById('notification-history-panel');
            this.setNotificationHistoryPanelOpen?.(panel?.hidden !== false);
        });
    }
    if (closeButton) {
        closeButton.addEventListener('click', () => {
            this.setNotificationHistoryPanelOpen?.(false);
        });
    }
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            this.setNotificationHistoryPanelOpen?.(false);
        }
    });
    this.renderNotificationHistoryPanel?.();
};

IndexTTSApp.prototype.showNotification = function(title, message, type = 'info', options = {}) {
    const container = document.getElementById('notification-container');
    if (!container) {
        return null;
    }
    const notificationId = options.id ? String(options.id) : '';
    const existingNotification = notificationId
        ? Array.from(container.children).find((element) => element.dataset.notificationId === notificationId)
        : null;
    this.recordNotificationHistory?.(title, message, type, options);
    
    const notification = existingNotification || document.createElement('div');
    if (notification.__dismissTimer) {
        clearTimeout(notification.__dismissTimer);
        notification.__dismissTimer = null;
    }
    if (notification.__fadeTimer) {
        clearTimeout(notification.__fadeTimer);
        notification.__fadeTimer = null;
    }
    notification.style.opacity = '1';
    notification.className = `notification ${type}${options.busy ? ' busy' : ''}${options.sticky ? ' persistent' : ''}`;
    if (notificationId) {
        notification.dataset.notificationId = notificationId;
    }
    
    const iconMap = {
        'success': 'fas fa-check-circle',
        'error': 'fas fa-exclamation-circle',
        'warning': 'fas fa-exclamation-triangle',
        'info': 'fas fa-info-circle'
    };
    const progress = Number.isFinite(Number(options.progress))
        ? Math.max(0, Math.min(100, Number(options.progress)))
        : null;
    const detailMarkup = options.detail
        ? `<div class="notification-detail">${escapeNotificationHtml(options.detail)}</div>`
        : '';
    const progressMarkup = progress === null
        ? ''
        : `
            <div class="notification-progress" aria-hidden="true">
                <span style="width: ${progress}%"></span>
            </div>
        `;
    
    notification.innerHTML = `
        <i class="${options.icon || iconMap[type] || iconMap.info}"></i>
        <div class="notification-content">
            <div class="notification-title">${escapeNotificationHtml(title)}</div>
            <div class="notification-message">${escapeNotificationHtml(message)}</div>
            ${detailMarkup}
            ${progressMarkup}
        </div>
    `;
    
    if (!existingNotification) {
        container.appendChild(notification);
    }
    
    if (options.sticky) {
        return notification;
    }

    const durationMs = Number.isFinite(Number(options.durationMs))
        ? Math.max(750, Number(options.durationMs))
        : 5000;
    notification.__dismissTimer = setTimeout(() => {
        notification.style.opacity = '0';
        notification.__fadeTimer = setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 300);
    }, durationMs);
    return notification;
};

IndexTTSApp.prototype.showOperationStatus = function(id, title, message, options = {}) {
    return this.showNotification(title, message, options.type || 'info', {
        id,
        sticky: true,
        busy: options.busy !== false,
        progress: options.progress,
        detail: options.detail,
        icon: options.icon || 'fas fa-spinner fa-spin',
    });
};

IndexTTSApp.prototype.finishOperationStatus = function(id, title, message, options = {}) {
    const finishType = options.type || 'success';
    const requestedDuration = Number(options.durationMs);
    const minimumDuration = finishType === 'error'
        ? 12000
        : finishType === 'warning'
            ? 9000
            : 3500;
    return this.showNotification(title, message, options.type || 'success', {
        id,
        sticky: false,
        busy: false,
        progress: options.progress,
        detail: options.detail,
        icon: options.icon,
        durationMs: Number.isFinite(requestedDuration)
            ? Math.max(minimumDuration, requestedDuration)
            : minimumDuration,
    });
};

IndexTTSApp.prototype.clearOperationStatus = function(id, options = {}) {
    const container = document.getElementById('notification-container');
    if (!container) {
        return;
    }
    const notification = Array.from(container.children).find((element) => element.dataset.notificationId === String(id));
    if (!notification) {
        return;
    }
    const delayMs = Math.max(0, Number(options.delayMs || 0));
    window.setTimeout(() => {
        notification.style.opacity = '0';
        window.setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 300);
    }, delayMs);
};
