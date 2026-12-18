import { CONFIG } from 'nightshift/config';

// Sprites drawn in code: the cars and the Japanese street details the tileset
// doesn't have.

export function canvas(width, height) {
    const element = document.createElement('canvas');
    element.width = width;
    element.height = height;
    const ctx = element.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    return { element, ctx };
}

const rgb = ([r, g, b], alpha = 1) => `rgba(${r}, ${g}, ${b}, ${alpha})`;

function shade(hex, amount) {
    const value = parseInt(hex.slice(1), 16);
    const channel = (shift) => Math.max(0, Math.min(255, Math.round(((value >> shift) & 255) * amount)));

    return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

/**
 * Boxy 80s hatchback seen from above, facing right (+x). 16×9 with a 1px
 * shadow margin, so the sprite is 18×11 and its centre is the car's centre.
 * Used for the player and traffic. `trim` recolours the lower panels (a
 * taxi's two-tone) and `roofSign` adds a taxi's lit sign.
 */
export function drawCar(colour, { braking = false, trim = null, roofSign = false } = {}) {
    const { element, ctx } = canvas(18, 11);
    const px = (x, y, w, h, fill) => {
        ctx.fillStyle = fill;
        ctx.fillRect(x + 1, y + 1, w, h);
    };

    // Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(2, 2, 16, 9);

    // Outline and body
    px(1, 0, 14, 9, '#1a1a1f');
    px(0, 1, 16, 7, '#1a1a1f');
    px(1, 1, 14, 7, colour);

    // Lower panels (two-tone, like a panda Trueno)
    px(1, 1, 14, 1, trim ?? shade(colour, 0.82));
    px(1, 7, 14, 1, trim ?? shade(colour, 0.82));

    // Glasshouse: rear window, roof, windscreen
    px(4, 2, 7, 5, '#263248');
    px(5, 2, 4, 5, shade(colour, 1.05));
    px(5, 1, 4, 1, '#263248');
    px(5, 7, 4, 1, '#263248');
    px(9, 3, 1, 3, '#3d5070');

    // Bonnet line and bumpers
    px(11, 2, 1, 5, shade(colour, 0.9));
    px(15, 2, 1, 5, '#2a2a30');
    px(0, 2, 1, 5, '#2a2a30');

    // Lights
    px(14, 1, 1, 2, '#fff4cc');
    px(14, 6, 1, 2, '#fff4cc');
    px(1, 1, 1, 2, braking ? '#ff4a3a' : '#b0201c');
    px(1, 6, 1, 2, braking ? '#ff4a3a' : '#b0201c');

    // Mirrors
    px(9, -1, 1, 1, '#1a1a1f');
    px(9, 9, 1, 1, '#1a1a1f');

    if (roofSign) {
        px(6, 3, 2, 3, '#1a1a1f');
        px(6, 4, 2, 1, '#ffe7a0');
    }

    return element;
}

/** Row of vending machines seen from above. Bright front edge faces `outward`. */
export function drawVending(ctx, { x, y, horizontal, colour, count }) {
    const along = 6;
    const depth = 4;

    for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * (along + 1);
        const cx = Math.round(horizontal ? x + offset : x);
        const cy = Math.round(horizontal ? y : y + offset);
        const w = horizontal ? along : depth;
        const h = horizontal ? depth : along;
        ctx.fillStyle = '#18181c';
        ctx.fillRect(cx - w / 2 - 1, cy - h / 2 - 1, w + 2, h + 2);
        ctx.fillStyle = rgb(colour);
        ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.fillRect(cx - w / 2 + 1, cy - h / 2 + 1, horizontal ? w - 2 : 1, horizontal ? 1 : h - 2);
    }
}

export function drawLantern(ctx, { x, y, stone }) {
    const rx = Math.round(x);
    const ry = Math.round(y);

    if (stone) {
        ctx.fillStyle = '#5c5a55';
        ctx.fillRect(rx - 2, ry - 2, 5, 5);
        ctx.fillStyle = '#ffd48a';
        ctx.fillRect(rx - 1, ry - 1, 3, 3);

        return;
    }

    ctx.fillStyle = '#3a0c08';
    ctx.fillRect(rx - 2, ry - 3, 4, 6);
    ctx.fillStyle = '#e8352a';
    ctx.fillRect(rx - 1, ry - 2, 2, 4);
    ctx.fillStyle = '#ff8a6a';
    ctx.fillRect(rx - 1, ry - 2, 1, 1);
}

/** Shadow at the foot of a lamp post; drawn on the ground layer. */
export function drawLampBase(ctx, { x, y }) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
}

/** Post top, arm and lamp head; drawn on the overhead layer above cars. */
export function drawLamp(ctx, { x, y, headX, headY }) {
    if (headX !== x || headY !== y) {
        ctx.strokeStyle = '#7d8088';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, Math.round(y) + 0.5);
        ctx.lineTo(Math.round(headX) + 0.5, Math.round(headY) + 0.5);
        ctx.stroke();
    }

    ctx.fillStyle = '#8f939b';
    ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
    ctx.fillStyle = '#c9ccd2';
    ctx.fillRect(Math.round(headX) - 2, Math.round(headY) - 1, 4, 3);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(Math.round(headX) - 1, Math.round(headY), 2, 1);
}

export function drawPole(ctx, { x, y, horizontal }) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(rx - 1, ry, 4, 3);
    ctx.fillStyle = '#4b3a2c';
    ctx.fillRect(horizontal ? rx - 4 : rx - 1, horizontal ? ry - 1 : ry - 4, horizontal ? 9 : 2, horizontal ? 2 : 9);
    ctx.fillStyle = '#6e5844';
    ctx.fillRect(rx - 1, ry - 1, 3, 3);
}

/**
 * An overhead wire between two points, bowed slightly as if hanging. Plotted
 * pixel by pixel so it stays crisp when scaled up. `strands` are offsets at
 * right angles to the wire: a trunk line carries two, a service drop one.
 */
export function drawWire(ctx, from, to, { strands = [-2, 2], colour = 'rgba(20, 20, 26, 0.55)' } = {}) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);

    if (length < 1) {
        return;
    }

    // Unit normal, turned to hang towards the bottom (or right) of the screen.
    let nx = -dy / length;
    let ny = dx / length;

    if (ny < 0 || (ny === 0 && nx < 0)) {
        nx = -nx;
        ny = -ny;
    }

    // A quadratic's control point sits twice as far out as the curve's middle.
    const sag = Math.min(CONFIG.wires.maxSag, length * CONFIG.wires.sag) * 2;
    const steps = Math.ceil(length * 1.5);
    ctx.fillStyle = colour;

    for (const shift of strands) {
        const x0 = from.x + nx * shift;
        const y0 = from.y + ny * shift;
        const x1 = to.x + nx * shift;
        const y1 = to.y + ny * shift;
        const cx = (x0 + x1) / 2 + nx * sag;
        const cy = (y0 + y1) / 2 + ny * sag;
        let lastX = null;
        let lastY = null;

        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const u = 1 - t;
            const x = Math.round(u * u * x0 + 2 * u * t * cx + t * t * x1);
            const y = Math.round(u * u * y0 + 2 * u * t * cy + t * t * y1);

            if (x !== lastX || y !== lastY) {
                ctx.fillRect(x, y, 1, 1);
                lastX = x;
                lastY = y;
            }
        }
    }
}

export function drawTorii(ctx, { x, y }) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(rx - 13, ry - 1, 28, 5);
    ctx.fillStyle = '#b8261b';
    ctx.fillRect(rx - 14, ry - 2, 28, 3);
    ctx.fillStyle = '#1d1d1d';
    ctx.fillRect(rx - 15, ry - 3, 30, 1);
    ctx.fillStyle = '#d8352a';
    ctx.fillRect(rx - 10, ry - 1, 2, 2);
    ctx.fillRect(rx + 8, ry - 1, 2, 2);
}

/** Small rooftop clutter: water tanks and AC units. */
export function drawRooftop(ctx, { type, x, y }) {
    const rx = Math.round(x);
    const ry = Math.round(y);

    if (type === 'tank') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath();
        ctx.arc(rx + 1, ry + 1, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#b9bcc2';
        ctx.beginPath();
        ctx.arc(rx, ry, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#dfe2e6';
        ctx.fillRect(rx - 2, ry - 2, 2, 2);

        return;
    }

    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fillRect(rx - 3, ry - 2, 7, 5);
    ctx.fillStyle = '#c9cbcf';
    ctx.fillRect(rx - 4, ry - 3, 7, 5);
    ctx.fillStyle = '#7d8086';
    ctx.beginPath();
    ctx.arc(rx - 1, ry - 0.5, 1.5, 0, Math.PI * 2);
    ctx.fill();
}

/**
 * Neon or lightbox sign with crisp pixel text. The text is rendered once and
 * its alpha thresholded so it stays sharp when scaled up.
 */
export function drawSign(ctx, { x, y, text, colour, maxWidth }) {
    const font = '10px "DotGothic16", monospace';
    const { element: textCanvas, ctx: textCtx } = canvas(128, 16);
    textCtx.font = font;
    textCtx.textBaseline = 'middle';
    const measured = Math.ceil(textCtx.measureText(text).width);
    const scale = Math.min(1, (maxWidth - 6) / measured);
    textCtx.fillStyle = '#fff';
    textCtx.save();
    textCtx.scale(scale, 1);
    textCtx.fillText(text, 1, 8);
    textCtx.restore();

    const width = Math.ceil(measured * scale) + 2;
    const pixels = textCtx.getImageData(0, 0, width, 16);

    for (let i = 3; i < pixels.data.length; i += 4) {
        pixels.data[i] = pixels.data[i] > 110 ? 255 : 0;
    }

    textCtx.putImageData(pixels, 0, 0);

    const boxWidth = width + 4;
    const left = Math.round(x - boxWidth / 2);
    const top = Math.round(y - 6);
    ctx.fillStyle = '#121218';
    ctx.fillRect(left - 1, top - 1, boxWidth + 2, 14);
    ctx.fillStyle = rgb(colour, 0.25);
    ctx.fillRect(left, top, boxWidth, 12);

    // Tint the text by drawing it through a coloured mask.
    const { element: tinted, ctx: tintCtx } = canvas(width, 16);
    tintCtx.drawImage(textCanvas, 0, 0);
    tintCtx.globalCompositeOperation = 'source-in';
    tintCtx.fillStyle = rgb(colour.map((c) => Math.min(255, c + 60)));
    tintCtx.fillRect(0, 0, width, 16);
    ctx.drawImage(tinted, left + 2, top - 2);
}

/** Recolours a tile-sized sprite, e.g. a green tree into a cherry tree. */
export function recolour(source, sx, sy, mapper) {
    const { element, ctx } = canvas(16, 16);
    ctx.drawImage(source, sx, sy, 16, 16, 0, 0, 16, 16);
    const pixels = ctx.getImageData(0, 0, 16, 16);

    for (let i = 0; i < pixels.data.length; i += 4) {
        const [r, g, b] = mapper(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]);
        pixels.data[i] = r;
        pixels.data[i + 1] = g;
        pixels.data[i + 2] = b;
    }

    ctx.putImageData(pixels, 0, 0);

    return element;
}
