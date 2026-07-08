/**
 * Фітнес-снейки — простий трекер домашньої активності
 * Дані зберігаються в localStorage за датами (YYYY-MM-DD)
 */

const STORAGE_KEY = 'fitness_snacks_data';
const SETTINGS_KEY = 'fitness_snacks_settings';

const ACTIVITY_CONFIG = {
    squats: {
        title: 'Присідання',
        emoji: '🦵',
        label: 'Кількість повторень',
        unit: 'разів',
        normalize(value) {
            return { reps: Math.round(value) };
        },
        format(entry) {
            return `${entry.reps} разів`;
        }
    },
    plank: {
        title: 'Планка',
        emoji: '🧱',
        hasUnitChoice: true,
        units: [
            { key: 'seconds', label: 'Секунди' },
            { key: 'minutes', label: 'Хвилини' }
        ],
        labelFor(unit) {
            return unit === 'minutes' ? 'Час (хвилини)' : 'Час (секунди)';
        },
        normalize(value, unit) {
            const seconds = unit === 'minutes' ? Math.round(value * 60) : Math.round(value);
            return { seconds: Math.max(1, seconds) };
        },
        format(entry) {
            return formatDuration(entry.seconds);
        }
    },
    abs: {
        title: 'Прес / скручування',
        emoji: '🔥',
        label: 'Кількість повторень',
        unit: 'разів',
        normalize(value) {
            return { reps: Math.round(value) };
        },
        format(entry) {
            return `${entry.reps} разів`;
        }
    },
    walk: {
        title: 'Прогулянка',
        emoji: '🚶',
        hasUnitChoice: true,
        units: [
            { key: 'minutes', label: 'Хвилини' },
            { key: 'steps', label: 'Кроки' }
        ],
        labelFor(unit) {
            return unit === 'steps' ? 'Кількість кроків' : 'Час (хвилини)';
        },
        normalize(value, unit) {
            if (unit === 'steps') {
                return { steps: Math.round(value) };
            }
            return { minutes: Math.round(value) };
        },
        format(entry) {
            if (entry.steps) return `${entry.steps} кроків`;
            if (entry.minutes) return `${entry.minutes} хв`;
            return '—';
        }
    }
};

// ─── DOM ───────────────────────────────────────
const todayDateEl = document.getElementById('todayDate');
const statSquats = document.getElementById('statSquats');
const statPlank = document.getElementById('statPlank');
const statAbs = document.getElementById('statAbs');
const statWalk = document.getElementById('statWalk');
const recentList = document.getElementById('recentList');
const progressBody = document.getElementById('progressBody');
const inputModal = document.getElementById('inputModal');
const inputForm = document.getElementById('inputForm');
const modalTitle = document.getElementById('modalTitle');
const valueInput = document.getElementById('valueInput');
const valueLabel = document.getElementById('valueLabel');
const unitGroup = document.getElementById('unitGroup');
const unitLabelA = document.getElementById('unitLabelA');
const unitLabelB = document.getElementById('unitLabelB');
const reminderEnabled = document.getElementById('reminderEnabled');
const reminderInterval = document.getElementById('reminderInterval');
const reminderSound = document.getElementById('reminderSound');
const reminderToast = document.getElementById('reminderToast');

let currentActivityType = null;
let currentPeriod = 'week';
let reminderTimerId = null;
let toastHideTimerId = null;
let audioCtx = null;
let audioUnlocked = false;

// ─── Утиліти дати ──────────────────────────────
function todayKey() {
    return formatDateKey(new Date());
}

function formatDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
}

function formatDisplayDate(date) {
    return date.toLocaleDateString('uk-UA', {
        weekday: 'long',
        day: 'numeric',
        month: 'long'
    });
}

function formatShortDate(key) {
    const date = parseDateKey(key);
    const today = todayKey();
    if (key === today) return 'Сьогодні';
    return date.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' });
}

function formatDuration(totalSeconds) {
    if (totalSeconds < 60) return `${totalSeconds} сек`;
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    if (secs === 0) return `${mins} хв`;
    return `${mins} хв ${secs} сек`;
}

function formatTime(date) {
    return date.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
}

// ─── Сховище ───────────────────────────────────
function loadData() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function loadSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        return raw ? JSON.parse(raw) : {
            reminderEnabled: false,
            reminderMinutes: 45,
            reminderSound: true
        };
    } catch {
        return { reminderEnabled: false, reminderMinutes: 45, reminderSound: true };
    }
}

function saveSettings(settings) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function getDayEntries(dateKey) {
    const data = loadData();
    return data[dateKey] || [];
}

function addEntry(type, payload) {
    const data = loadData();
    const key = todayKey();
    if (!data[key]) data[key] = [];

    data[key].push({
        type,
        ...payload,
        timestamp: new Date().toISOString()
    });

    saveData(data);
    refreshUI();
}

// ─── Агрегація статистики ──────────────────────
function aggregateDay(entries) {
    const stats = {
        squats: 0,
        plankSeconds: 0,
        abs: 0,
        walkMinutes: 0,
        walkSteps: 0
    };

    entries.forEach(entry => {
        switch (entry.type) {
            case 'squats':
                stats.squats += entry.reps || 0;
                break;
            case 'plank':
                stats.plankSeconds += entry.seconds || 0;
                break;
            case 'abs':
                stats.abs += entry.reps || 0;
                break;
            case 'walk':
                stats.walkMinutes += entry.minutes || 0;
                stats.walkSteps += entry.steps || 0;
                break;
        }
    });

    return stats;
}

function formatWalkStat(stats) {
    const parts = [];
    if (stats.walkMinutes > 0) parts.push(`${stats.walkMinutes} хв`);
    if (stats.walkSteps > 0) parts.push(`${stats.walkSteps} кроків`);
    return parts.length ? parts.join(' · ') : '—';
}

function formatWalkCell(stats) {
    const parts = [];
    if (stats.walkMinutes > 0) parts.push(`${stats.walkMinutes}хв`);
    if (stats.walkSteps > 0) parts.push(`${stats.walkSteps}к`);
    return parts.length ? parts.join(' ') : '—';
}

// ─── UI оновлення ──────────────────────────────
function refreshUI() {
    const key = todayKey();
    const entries = getDayEntries(key);
    const stats = aggregateDay(entries);

    statSquats.textContent = stats.squats;
    statPlank.textContent = stats.plankSeconds ? formatDuration(stats.plankSeconds) : '0 сек';
    statAbs.textContent = stats.abs;
    statWalk.textContent = formatWalkStat(stats);

    renderRecent(entries);
    renderProgress();
}

function renderRecent(entries) {
    if (!entries.length) {
        recentList.innerHTML = '<li class="recent-empty">Поки нічого не записано</li>';
        return;
    }

    const sorted = [...entries].reverse().slice(0, 8);
    recentList.innerHTML = sorted.map(entry => {
        const cfg = ACTIVITY_CONFIG[entry.type];
        const time = formatTime(new Date(entry.timestamp));
        return `
            <li class="recent-item">
                <span class="recent-item-left">
                    <span>${cfg.emoji}</span>
                    <span>${cfg.format(entry)}</span>
                </span>
                <span class="recent-time">${time}</span>
            </li>
        `;
    }).join('');
}

function renderProgress() {
    const data = loadData();
    const today = todayKey();
    const keys = Object.keys(data).sort().reverse();

    let filteredKeys;
    if (currentPeriod === 'week') {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 6);
        cutoff.setHours(0, 0, 0, 0);
        filteredKeys = keys.filter(k => parseDateKey(k) >= cutoff);
    } else {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 29);
        cutoff.setHours(0, 0, 0, 0);
        filteredKeys = keys.filter(k => parseDateKey(k) >= cutoff);
    }

    if (!filteredKeys.length) {
        progressBody.innerHTML = `
            <tr><td colspan="5" style="color: var(--text-muted); padding: 1rem;">Немає даних за цей період</td></tr>
        `;
        return;
    }

    progressBody.innerHTML = filteredKeys.map(key => {
        const stats = aggregateDay(data[key]);
        const rowClass = key === today ? 'today-row' : '';
        return `
            <tr class="${rowClass}">
                <td>${formatShortDate(key)}</td>
                <td>${stats.squats || '—'}</td>
                <td>${stats.plankSeconds ? formatDuration(stats.plankSeconds) : '—'}</td>
                <td>${stats.abs || '—'}</td>
                <td>${formatWalkCell(stats)}</td>
            </tr>
        `;
    }).join('');
}

// ─── Модальне вікно ────────────────────────────
function openModal(type) {
    currentActivityType = type;
    const cfg = ACTIVITY_CONFIG[type];

    modalTitle.textContent = cfg.title;
    valueInput.value = '';

    if (cfg.hasUnitChoice) {
        unitGroup.classList.remove('hidden');
        unitLabelA.textContent = cfg.units[0].label;
        unitLabelB.textContent = cfg.units[1].label;
        document.querySelector('input[name="unit"][value="a"]').checked = true;
        valueLabel.textContent = cfg.labelFor(cfg.units[0].key);
    } else {
        unitGroup.classList.add('hidden');
        valueLabel.textContent = cfg.label;
    }

    inputModal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    setTimeout(() => valueInput.focus(), 50);
}

function closeModal() {
    inputModal.classList.add('hidden');
    document.body.classList.remove('modal-open');
    currentActivityType = null;
}

function getSelectedUnit(cfg) {
    const selected = document.querySelector('input[name="unit"]:checked').value;
    return selected === 'a' ? cfg.units[0].key : cfg.units[1].key;
}

// ─── Звук нагадування ──────────────────────────
function getAudioCtx() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioCtx;
}

function unlockAudio() {
    if (audioUnlocked) return;
    try {
        const ctx = getAudioCtx();
        if (ctx.state === 'suspended') {
            ctx.resume();
        }
        audioUnlocked = true;
    } catch { /* silent */ }
}

function playReminderSound() {
    const settings = loadSettings();
    if (!settings.reminderSound) return;

    try {
        const ctx = getAudioCtx();
        if (ctx.state === 'suspended') {
            ctx.resume();
        }

        const now = ctx.currentTime;
        const notes = [
            { freq: 523.25, start: 0, dur: 0.18 },
            { freq: 659.25, start: 0.16, dur: 0.18 },
            { freq: 783.99, start: 0.32, dur: 0.28 }
        ];

        notes.forEach(({ freq, start, dur }) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + start);
            gain.gain.setValueAtTime(0.0001, now + start);
            gain.gain.exponentialRampToValueAtTime(0.22, now + start + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
            osc.start(now + start);
            osc.stop(now + start + dur + 0.05);
        });
    } catch { /* silent */ }
}

function vibrateReminder() {
    if ('vibrate' in navigator) {
        navigator.vibrate([180, 80, 180]);
    }
}

// ─── Нагадування ───────────────────────────────
function showReminderToast() {
    if (toastHideTimerId) {
        clearTimeout(toastHideTimerId);
    }

    reminderToast.classList.remove('hidden');
    reminderToast.classList.add('toast-pulse');

    playReminderSound();
    vibrateReminder();

    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Фітнес-снейки', {
            body: 'Час для фітнес-снейку! Зроби підхід.',
            icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y=".9em" font-size="90">💪</text></svg>',
            silent: false
        });
    }

    toastHideTimerId = setTimeout(() => {
        reminderToast.classList.add('hidden');
        reminderToast.classList.remove('toast-pulse');
    }, 12000);
}

async function requestNotificationPermission() {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'default') {
        await Notification.requestPermission();
    }
}

function stopReminderTimer() {
    if (reminderTimerId) {
        clearInterval(reminderTimerId);
        reminderTimerId = null;
    }
}

function startReminderTimer(minutes) {
    stopReminderTimer();
    const ms = minutes * 60 * 1000;
    reminderTimerId = setInterval(showReminderToast, ms);
}

function applyReminderSettings() {
    const settings = {
        reminderEnabled: reminderEnabled.checked,
        reminderMinutes: parseInt(reminderInterval.value, 10),
        reminderSound: reminderSound.checked
    };
    saveSettings(settings);

    if (settings.reminderEnabled) {
        unlockAudio();
        requestNotificationPermission();
        startReminderTimer(settings.reminderMinutes);
    } else {
        stopReminderTimer();
    }
}

// ─── Ініціалізація ─────────────────────────────
function init() {
    todayDateEl.textContent = formatDisplayDate(new Date());

    const settings = loadSettings();
    reminderEnabled.checked = settings.reminderEnabled;
    reminderInterval.value = String(settings.reminderMinutes || 45);
    reminderSound.checked = settings.reminderSound !== false;

    if (settings.reminderEnabled) {
        startReminderTimer(settings.reminderMinutes || 45);
    }

    refreshUI();
    setupEvents();
}

function setupAudioUnlock() {
    const unlock = () => {
        unlockAudio();
        if (audioUnlocked) {
            document.removeEventListener('pointerdown', unlock);
            document.removeEventListener('touchstart', unlock);
            document.removeEventListener('keydown', unlock);
        }
    };
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('touchstart', unlock, { passive: true });
    document.addEventListener('keydown', unlock);
}

function setupEvents() {
    setupAudioUnlock();

    document.querySelectorAll('.menu-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            unlockAudio();
            openModal(btn.dataset.type);
        });
    });

    document.querySelectorAll('input[name="unit"]').forEach(radio => {
        radio.addEventListener('change', () => {
            if (!currentActivityType) return;
            const cfg = ACTIVITY_CONFIG[currentActivityType];
            if (!cfg.hasUnitChoice) return;
            const unit = getSelectedUnit(cfg);
            valueLabel.textContent = cfg.labelFor(unit);
        });
    });

    inputForm.addEventListener('submit', e => {
        e.preventDefault();
        if (!currentActivityType) return;

        const cfg = ACTIVITY_CONFIG[currentActivityType];
        const raw = parseFloat(valueInput.value);

        if (!raw || raw <= 0) {
            valueInput.focus();
            return;
        }

        const unit = cfg.hasUnitChoice ? getSelectedUnit(cfg) : null;
        const normalized = cfg.normalize(raw, unit);
        addEntry(currentActivityType, normalized);
        closeModal();
    });

    document.getElementById('modalCancel').addEventListener('click', closeModal);
    inputModal.addEventListener('click', e => {
        if (e.target === inputModal) closeModal();
    });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !inputModal.classList.contains('hidden')) {
            closeModal();
        }
    });

    document.getElementById('refreshStatsBtn').addEventListener('click', refreshUI);

    document.querySelectorAll('.tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentPeriod = tab.dataset.period;
            renderProgress();
        });
    });

    reminderEnabled.addEventListener('change', applyReminderSettings);
    reminderInterval.addEventListener('change', applyReminderSettings);
    reminderSound.addEventListener('change', applyReminderSettings);

    document.getElementById('testReminderBtn').addEventListener('click', () => {
        unlockAudio();
        showReminderToast();
    });
    document.getElementById('toastClose').addEventListener('click', () => {
        reminderToast.classList.add('hidden');
    });

    document.getElementById('clearTodayBtn').addEventListener('click', () => {
        const key = todayKey();
        const data = loadData();
        if (!data[key]?.length) return;

        if (confirm('Видалити всі записи за сьогодні?')) {
            delete data[key];
            saveData(data);
            refreshUI();
        }
    });
}

document.addEventListener('DOMContentLoaded', init);
