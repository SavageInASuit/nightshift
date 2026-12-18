import { CONFIG } from 'nightshift/config';

const DAYS = [
    { en: 'Mon', jp: '月' },
    { en: 'Tue', jp: '火' },
    { en: 'Wed', jp: '水' },
    { en: 'Thu', jp: '木' },
    { en: 'Fri', jp: '金' },
    { en: 'Sat', jp: '土' },
    { en: 'Sun', jp: '日' },
];

/** Piecewise-linear lookup over [hour, value] pairs. */
export function byHour(points, hours) {
    const next = points.findIndex(([hour]) => hour > hours);

    if (next <= 0) {
        return points[next === 0 ? 0 : points.length - 1][1];
    }

    const [h0, v0] = points[next - 1];
    const [h1, v1] = points[next];

    return v0 + ((v1 - v0) * (hours - h0)) / (h1 - h0);
}

// Ambient light colour through the night, multiplied over the world.
// [hour, r, g, b] where hour runs from 18 to 30 (06:00).
const AMBIENT = [
    [18.0, 250, 190, 150],
    [18.75, 200, 140, 140],
    [19.5, 110, 90, 130],
    [20.5, 52, 54, 96],
    [21.5, 36, 40, 78],
    [27.5, 34, 38, 76],
    [28.5, 56, 62, 112],
    [29.25, 120, 130, 170],
    [30.0, 200, 200, 215],
];

export class Clock {
    constructor() {
        this.day = 4; // the first shift is a Friday night
        this.reset();
    }

    reset() {
        this.hours = CONFIG.clock.startHour;
    }

    advance(dt) {
        this.hours = Math.min(CONFIG.clock.endHour, this.hours + dt / CONFIG.clock.realSecondsPerGameHour);
    }

    nextNight() {
        this.day = (this.day + 1) % 7;
        this.reset();
    }

    get isShiftOver() {
        return this.hours >= CONFIG.clock.endHour;
    }

    get dayName() {
        return DAYS[this.day];
    }

    /** Converts real seconds to game minutes. */
    static gameMinutes(realSeconds) {
        return (realSeconds / CONFIG.clock.realSecondsPerGameHour) * 60;
    }

    static format(hours) {
        const total = Math.floor(hours * 60);
        const hh = Math.floor(total / 60) % 24;
        const mm = total % 60;

        return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }

    get label() {
        return Clock.format(this.hours);
    }

    /** Ambient colour plus a 0–1 darkness used to scale how strongly lights show. */
    ambient() {
        const h = this.hours;
        let index = AMBIENT.findIndex((frame) => frame[0] > h);

        if (index === -1) {
            index = AMBIENT.length - 1;
        }

        const to = AMBIENT[index];
        const from = AMBIENT[Math.max(0, index - 1)];
        const span = to[0] - from[0] || 1;
        const t = Math.min(1, Math.max(0, (h - from[0]) / span));
        const mix = (i) => Math.round(from[i] + (to[i] - from[i]) * t);
        const colour = [mix(1), mix(2), mix(3)];
        const luminance = (colour[0] * 0.3 + colour[1] * 0.5 + colour[2] * 0.2) / 255;

        return { colour, darkness: Math.min(1, Math.max(0, 1.15 - luminance * 1.3)) };
    }
}
