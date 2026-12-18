// On-screen touch controls: a floating steering stick (state lives in input.js)
// plus buttons for the keyboard-only actions.

import { input, stick } from 'nightshift/input';

const BUTTONS = [
    { label: 'PHONE', code: 'KeyE', cls: 'phone-btn' },
    { label: 'MODE', code: 'KeyQ', cls: 'mode-btn' },
    { label: 'SOUND', code: 'KeyM', cls: 'sound-btn' },
    { label: 'DRIFT', code: 'Space', cls: 'drift-btn', hold: true },
];

const IGNORED = 'button, a, #phone, .overlay';

export function mountTouch(parent) {
    if (!window.matchMedia('(pointer: coarse)').matches) {
        return;
    }

    document.body.classList.add('touch');

    const ring = document.createElement('div');
    ring.className = 'stick-ring';
    const thumb = document.createElement('div');
    thumb.className = 'stick-thumb';
    ring.append(thumb);
    ring.hidden = true;

    const bar = document.createElement('div');
    bar.className = 'touch-buttons';

    for (const { label, code, cls, hold } of BUTTONS) {
        const button = document.createElement('button');
        button.className = `touch-btn ${cls}`;
        button.textContent = label;

        if (hold) {
            button.addEventListener('pointerdown', (event) => {
                button.setPointerCapture(event.pointerId);
                input.hold(code, true);
            });
            const release = () => input.hold(code, false);
            button.addEventListener('pointerup', release);
            button.addEventListener('pointercancel', release);
        } else {
            button.addEventListener('pointerdown', () => input.press(code));
        }

        bar.append(button);
    }

    parent.append(ring, bar);

    const place = (el, x, y) => {
        el.style.transform = `translate(${x}px, ${y}px)`;
    };

    window.addEventListener('pointerdown', (event) => {
        if (stick.pointer !== null || event.target.closest(IGNORED)) {
            return;
        }

        stick.pointer = event.pointerId;
        stick.ax = stick.x = event.clientX;
        stick.ay = stick.y = event.clientY;
        ring.hidden = false;
        place(ring, stick.ax, stick.ay);
        place(thumb, 0, 0);
    });

    window.addEventListener('pointermove', (event) => {
        if (event.pointerId !== stick.pointer) {
            return;
        }

        stick.x = event.clientX;
        stick.y = event.clientY;
        const dx = stick.x - stick.ax;
        const dy = stick.y - stick.ay;
        const length = Math.hypot(dx, dy) || 1;
        const reach = Math.min(length, 48);
        place(thumb, (dx / length) * reach, (dy / length) * reach);
    });

    const end = (event) => {
        if (event.pointerId === stick.pointer) {
            stick.pointer = null;
            ring.hidden = true;
        }
    };

    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
}
