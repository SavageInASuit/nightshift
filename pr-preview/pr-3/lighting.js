// Lighting pass. The world is drawn normally, then a light map (night colour
// plus additive glows) is multiplied over it, then a small additive bloom pass
// is drawn for hot spots like lamp heads and neon.
//
// Everything the game knows about lighting goes through render(), so this
// module can be swapped for a WebGL/PixiJS version later.

const BUCKET = 256;
const SPRITE_SIZE = 128;

export class Lighting {
    /**
     * @param {object[]} lights  static lights
     * @param {{isSolid: (tx: number, ty: number) => boolean, tile: number}|null} occluder
     *        lights flagged `occlude` stop at solid tiles (e.g. headlights at buildings)
     */
    constructor(lights, occluder = null) {
        this.occluder = occluder;
        this.canvas = document.createElement('canvas');
        this.ctx = this.canvas.getContext('2d');
        this.sprites = new Map();
        this.buckets = new Map();
        lights.forEach((light) => this.index(light));
    }

    index(light) {
        const reach = (light.radius ?? Math.max(light.width ?? 0, light.depth ?? 0)) + 8;
        const x0 = Math.floor((light.x - reach) / BUCKET);
        const x1 = Math.floor((light.x + reach) / BUCKET);
        const y0 = Math.floor((light.y - reach) / BUCKET);
        const y1 = Math.floor((light.y + reach) / BUCKET);

        for (let by = y0; by <= y1; by++) {
            for (let bx = x0; bx <= x1; bx++) {
                const key = `${bx},${by}`;

                if (!this.buckets.has(key)) {
                    this.buckets.set(key, []);
                }

                this.buckets.get(key).push(light);
            }
        }
    }

    visible(camera) {
        const found = new Set();

        for (let by = Math.floor(camera.y / BUCKET); by <= Math.floor((camera.y + camera.height) / BUCKET); by++) {
            for (let bx = Math.floor(camera.x / BUCKET); bx <= Math.floor((camera.x + camera.width) / BUCKET); bx++) {
                this.buckets.get(`${bx},${by}`)?.forEach((light) => found.add(light));
            }
        }

        return found;
    }

    /** Soft radial falloff in one colour, cached. */
    radial(colour) {
        const key = `r${colour}`;

        if (!this.sprites.has(key)) {
            const sprite = document.createElement('canvas');
            sprite.width = sprite.height = SPRITE_SIZE;
            const ctx = sprite.getContext('2d');
            const half = SPRITE_SIZE / 2;
            const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
            const [r, g, b] = colour;
            gradient.addColorStop(0, `rgba(${r},${g},${b},1)`);
            gradient.addColorStop(0.25, `rgba(${r},${g},${b},0.7)`);
            gradient.addColorStop(0.6, `rgba(${r},${g},${b},0.22)`);
            gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
            this.sprites.set(key, sprite);
        }

        return this.sprites.get(key);
    }

    /** Headlight beam pointing along +x from the left-centre. */
    cone(colour) {
        const key = `c${colour}`;

        if (!this.sprites.has(key)) {
            const sprite = document.createElement('canvas');
            sprite.width = SPRITE_SIZE;
            sprite.height = SPRITE_SIZE;
            const ctx = sprite.getContext('2d');
            const [r, g, b] = colour;
            const gradient = ctx.createRadialGradient(0, SPRITE_SIZE / 2, 0, 0, SPRITE_SIZE / 2, SPRITE_SIZE);
            gradient.addColorStop(0, `rgba(${r},${g},${b},0.95)`);
            gradient.addColorStop(0.5, `rgba(${r},${g},${b},0.45)`);
            gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.moveTo(0, SPRITE_SIZE / 2 - 6);
            ctx.lineTo(SPRITE_SIZE, SPRITE_SIZE * 0.12);
            ctx.lineTo(SPRITE_SIZE, SPRITE_SIZE * 0.88);
            ctx.lineTo(0, SPRITE_SIZE / 2 + 6);
            ctx.closePath();
            ctx.fill();
            this.sprites.set(key, sprite);
        }

        return this.sprites.get(key);
    }

    /**
     * @param {CanvasRenderingContext2D} target  the frame, already holding the lit-by-day world
     * @param {{x, y, width, height}} camera
     * @param {{colour: number[], darkness: number}} ambient
     * @param {{hours: number, time: number, dynamic: object[]}} scene
     */
    render(target, camera, ambient, { hours, time, dynamic }) {
        const { canvas, ctx } = this;

        if (canvas.width !== camera.width || canvas.height !== camera.height) {
            canvas.width = camera.width;
            canvas.height = camera.height;
        }

        const [ar, ag, ab] = ambient.colour;
        const strength = 0.3 + 0.7 * ambient.darkness;
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgb(${ar},${ag},${ab})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = 'lighter';

        const lights = [...this.visible(camera), ...dynamic];
        const glows = [];

        for (const light of lights) {
            if (light.offAt !== undefined && hours >= light.offAt) {
                continue;
            }

            let intensity = light.intensity * strength;

            if (light.flicker) {
                const phase = Math.sin(time * 23 * light.flicker) + Math.sin(time * 7.3 + light.x);
                intensity *= phase > 1.6 ? 0.2 : 1;
            }

            if (intensity <= 0.01) {
                continue;
            }

            ctx.globalAlpha = Math.min(1, intensity);
            const x = light.x - camera.x;
            const y = light.y - camera.y;

            const clipped = light.occlude && this.occluder;

            if (clipped) {
                ctx.save();
                ctx.beginPath();
                this.visibleArea(light).forEach((point, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, point.x - camera.x, point.y - camera.y));
                ctx.closePath();
                ctx.clip();
            }

            if (light.kind === 'spill') {
                this.drawSpill(ctx, light, x, y);
            } else if (light.kind === 'cone') {
                ctx.save();
                ctx.translate(x, y);
                ctx.rotate(light.angle);
                ctx.drawImage(this.cone(light.colour), 0, -light.radius / 2, light.radius, light.radius);
                ctx.restore();
            } else {
                const r = light.radius;
                ctx.drawImage(this.radial(light.colour), x - r, y - r, r * 2, r * 2);
            }

            if (clipped) {
                ctx.restore();
            }

            if (light.glow) {
                glows.push({ light, x, y, intensity });
            }
        }

        target.save();
        target.globalCompositeOperation = 'multiply';
        target.drawImage(canvas, 0, 0);

        // Bloom on the hot spots so lamps and neon read as light sources.
        target.globalCompositeOperation = 'lighter';

        for (const { light, x, y, intensity } of glows) {
            const r = light.glow * 2;
            target.globalAlpha = Math.min(1, intensity * 0.7 * ambient.darkness + 0.1);
            target.drawImage(this.radial(light.colour), x - r, y - r, r * 2, r * 2);
        }

        target.restore();
    }

    /** Polygon (world px) a light can reach, from a fan of rays cast through the tile grid. */
    visibleArea(light) {
        const cone = light.kind === 'cone';
        const from = cone ? light.angle - 0.42 : 0;
        const to = cone ? light.angle + 0.42 : Math.PI * 2;
        const rays = cone ? 22 : 40;
        const reach = light.radius * 1.05;
        const points = cone ? [{ x: light.x, y: light.y }] : [];

        for (let i = 0; i <= rays; i++) {
            const angle = from + ((to - from) * i) / rays;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const distance = this.castRay(light.x, light.y, dx, dy, reach);
            points.push({ x: light.x + dx * distance, y: light.y + dy * distance });
        }

        return points;
    }

    /** Distance along a ray to the first solid tile (grid DDA), capped at `max`. */
    castRay(x, y, dx, dy, max) {
        const { isSolid, tile } = this.occluder;
        let tx = Math.floor(x / tile);
        let ty = Math.floor(y / tile);

        if (isSolid(tx, ty)) {
            return 0;
        }

        const stepX = dx > 0 ? 1 : -1;
        const stepY = dy > 0 ? 1 : -1;
        const deltaX = dx !== 0 ? tile / Math.abs(dx) : Infinity;
        const deltaY = dy !== 0 ? tile / Math.abs(dy) : Infinity;
        let nextX = dx !== 0 ? ((dx > 0 ? (tx + 1) * tile - x : x - tx * tile) / Math.abs(dx)) : Infinity;
        let nextY = dy !== 0 ? ((dy > 0 ? (ty + 1) * tile - y : y - ty * tile) / Math.abs(dy)) : Infinity;

        while (true) {
            let distance;

            if (nextX < nextY) {
                distance = nextX;
                nextX += deltaX;
                tx += stepX;
            } else {
                distance = nextY;
                nextY += deltaY;
                ty += stepY;
            }

            if (distance >= max) {
                return max;
            }

            if (isSolid(tx, ty)) {
                return distance;
            }
        }
    }

    drawSpill(ctx, light, x, y) {
        const offsets = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
        const [dx, dy] = offsets[light.dir];
        const along = light.width + 10;
        const depth = light.depth * 2;
        const width = dx ? depth : along;
        const height = dx ? along : depth;
        const sprite = this.radial(light.colour);

        // An ellipse centred on the shopfront, so half of it falls on the pavement.
        ctx.drawImage(sprite, x - width / 2, y - height / 2, width, height);
        ctx.globalAlpha *= 0.6;
        ctx.drawImage(sprite, x + dx * light.depth * 0.3 - width / 3, y + dy * light.depth * 0.3 - height / 3, (width * 2) / 3, (height * 2) / 3);
    }
}
