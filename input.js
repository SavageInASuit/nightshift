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

window.addEventListener('blur', () => down.clear());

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

    driving() {
        return {
            throttle: this.isDown('KeyW', 'ArrowUp') ? 1 : 0,
            brake: this.isDown('KeyS', 'ArrowDown') ? 1 : 0,
            steer: (this.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (this.isDown('KeyA', 'ArrowLeft') ? 1 : 0),
            handbrake: this.isDown('Space'),
        };
    },
};

export const NO_INPUT = { throttle: 0, brake: 0, steer: 0, handbrake: false };
