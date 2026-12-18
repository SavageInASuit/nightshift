// Keyboard state. `down` holds keys currently held, `pressed` holds keys that
// went down since the last call to endFrame().

const down = new Set();
const pressed = new Set();

const blocked = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']);

window.addEventListener('keydown', (event) => {
    if (blocked.has(event.code)) {
        event.preventDefault();
    }

    if (!down.has(event.code)) {
        pressed.add(event.code);
    }

    down.add(event.code);
});

window.addEventListener('keyup', (event) => {
    down.delete(event.code);
});

window.addEventListener('blur', () => {
    down.clear();
    stick.pointer = null;
});

// Touch steering: the first touch anchors a virtual stick. The drag direction is the
// heading to drive in; the car steers towards it.
export const stick = { pointer: null, ax: 0, ay: 0, x: 0, y: 0 };
const DEAD_ZONE = 14;
const FULL_LOCK = 0.7;
const REVERSE_ABOVE = 2.1;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v) => Math.max(-1, Math.min(1, v));

function touchControls(angle) {
    const dx = stick.x - stick.ax;
    const dy = stick.y - stick.ay;

    if (stick.pointer === null || Math.hypot(dx, dy) < DEAD_ZONE) {
        return null;
    }

    const target = Math.atan2(dy, dx);
    const ahead = wrap(target - angle);

    if (Math.abs(ahead) > REVERSE_ABOVE) {
        // Target is behind: brake / reverse, swinging the tail towards it.
        return { throttle: 0, brake: 1, steer: -clamp(wrap(target - angle - Math.PI) / FULL_LOCK) };
    }

    return { throttle: 1, brake: 0, steer: clamp(ahead / FULL_LOCK) };
}

export const input = {
    isDown(...codes) {
        return codes.some((code) => down.has(code));
    },

    wasPressed(...codes) {
        return codes.some((code) => pressed.has(code));
    },

    endFrame() {
        pressed.clear();
    },

    /** Virtual key presses from on-screen buttons. */
    press(code) {
        pressed.add(code);
    },

    hold(code, held) {
        if (held) {
            down.add(code);
        } else {
            down.delete(code);
        }
    },

    driving(angle = 0) {
        const keys = {
            throttle: this.isDown('KeyW', 'ArrowUp') ? 1 : 0,
            brake: this.isDown('KeyS', 'ArrowDown') ? 1 : 0,
            steer: (this.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (this.isDown('KeyA', 'ArrowLeft') ? 1 : 0),
            handbrake: this.isDown('Space'),
        };

        return { ...keys, ...touchControls(angle), handbrake: keys.handbrake };
    },
};

export const NO_INPUT = { throttle: 0, brake: 0, steer: 0, handbrake: false };
