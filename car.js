import { CONFIG } from 'nightshift/config';

const T = CONFIG.tile;

/**
 * Arcade car with drift. Drivers (the player now, AI later) only ever pass
 * { throttle, brake, steer, handbrake } into update().
 */
export class Car {
    constructor({ x, y, angle }, spec = CONFIG.car) {
        this.spec = spec;
        this.x = x;
        this.y = y;
        this.angle = angle;
        this.vx = 0;
        this.vy = 0;
        this.slip = 0;
        this.drifting = false;
        this.controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
        this.impact = 0;
    }

    get speed() {
        return Math.hypot(this.vx, this.vy);
    }

    get forwardSpeed() {
        return this.vx * Math.cos(this.angle) + this.vy * Math.sin(this.angle);
    }

    get isBraking() {
        return this.controls.brake > 0 && this.forwardSpeed > 5;
    }

    /**
     * @param {number} dt
     * @param {{throttle: number, brake: number, steer: number, handbrake: boolean}} controls
     * @param {object} town
     * @param {{topSpeed: number, acceleration: number}} performance  current limits (drive mode, out of fuel)
     */
    update(dt, controls, town, performance = this.spec) {
        const spec = this.spec;
        const { topSpeed, acceleration } = performance;
        this.controls = controls;

        let forward = this.forwardSpeed;
        const absForward = Math.abs(forward);

        if (controls.handbrake && absForward > 50) {
            this.drifting = true;
        }

        // Steering: needs some speed to bite, softens near top speed, sharper in a slide.
        const authority = Math.min(1, absForward / spec.turnSpeedRef);
        let turn = controls.steer * spec.turnRate * authority * (1 - spec.highSpeedTurnLoss * Math.min(1, absForward / spec.topSpeed));

        if (controls.handbrake || this.drifting) {
            turn *= spec.handbrakeTurnBoost;
        }

        this.angle += (forward < 0 ? -turn : turn) * dt;

        const fx = Math.cos(this.angle);
        const fy = Math.sin(this.angle);
        const rx = -fy;
        const ry = fx;
        forward = this.vx * fx + this.vy * fy;
        let lateral = this.vx * rx + this.vy * ry;

        if (controls.throttle) {
            if (forward < -5) {
                forward += spec.brake * dt;
            } else {
                const headroom = Math.max(0, 1 - (Math.max(0, forward) / topSpeed) ** 2);
                forward += acceleration * controls.throttle * headroom * dt;
            }
        }

        if (controls.brake) {
            if (forward > 5) {
                forward = Math.max(0, forward - spec.brake * controls.brake * dt);
            } else {
                forward = Math.max(-spec.reverseTopSpeed, forward - spec.acceleration * 0.6 * dt);
            }
        }

        if (!controls.throttle && !controls.brake) {
            forward -= forward * spec.rollingDrag * dt;
            forward -= Math.sign(forward) * Math.min(Math.abs(forward), 10 * dt);
        }

        if (forward > topSpeed) {
            forward -= (forward - topSpeed) * Math.min(1, 3 * dt);
        }

        if (controls.handbrake) {
            forward -= forward * spec.handbrakeDrag * dt;
        }

        // Grip pulls the velocity back in line with the heading. Hard cornering
        // near top speed or the handbrake lowers it so the back steps out.
        const cornering = Math.abs(controls.steer) > 0.5 && absForward > spec.topSpeed * spec.highSpeedGripFrom;
        let grip = cornering ? spec.highSpeedGrip : spec.grip;

        if (this.drifting) {
            grip = Math.min(grip, spec.highSpeedGrip * 0.55);
        }

        if (controls.handbrake) {
            grip = spec.handbrakeGrip;
        }

        const before = Math.abs(lateral);
        lateral *= Math.exp(-grip * dt);
        // Some of the sideways speed carries through as forward speed.
        forward += Math.sign(forward) * (before - Math.abs(lateral)) * 0.35;

        this.slip = Math.abs(lateral);

        if (this.drifting && !controls.handbrake && this.slip < spec.driftRecoverSlip) {
            this.drifting = false;
        }

        this.vx = fx * forward + rx * lateral;
        this.vy = fy * forward + ry * lateral;
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        this.impact = Math.max(this.impact, this.collide(town));
    }

    /** Two circles along the body, pushed out of solid tiles and obstacles. Returns the hardest hit speed. */
    collide(town) {
        const spec = this.spec;
        const radius = spec.collisionRadius;
        const offset = spec.length / 2 - radius;
        let hardest = 0;

        for (let pass = 0; pass < 2; pass++) {
            for (const side of [1, -1]) {
                const cx = this.x + Math.cos(this.angle) * offset * side;
                const cy = this.y + Math.sin(this.angle) * offset * side;
                const boxes = [];

                for (let ty = Math.floor((cy - radius) / T); ty <= Math.floor((cy + radius) / T); ty++) {
                    for (let tx = Math.floor((cx - radius) / T); tx <= Math.floor((cx + radius) / T); tx++) {
                        if (town.isSolid(tx, ty)) {
                            boxes.push({ x: tx * T, y: ty * T, w: T, h: T });
                        }
                    }
                }

                for (const box of town.obstacles) {
                    if (cx + radius > box.x && cx - radius < box.x + box.w && cy + radius > box.y && cy - radius < box.y + box.h) {
                        boxes.push(box);
                    }
                }

                for (const box of boxes) {
                    const px = Math.max(box.x, Math.min(cx, box.x + box.w));
                    const py = Math.max(box.y, Math.min(cy, box.y + box.h));
                    let dx = cx - px;
                    let dy = cy - py;
                    let distance = Math.hypot(dx, dy);

                    if (distance >= radius) {
                        continue;
                    }

                    if (distance === 0) {
                        // Centre inside the box: push out the nearest way.
                        dx = cx - (box.x + box.w / 2);
                        dy = cy - (box.y + box.h / 2);
                        distance = Math.hypot(dx, dy) || 1;
                    }

                    const nx = dx / distance;
                    const ny = dy / distance;
                    const depth = radius - Math.min(distance, radius);
                    this.x += nx * depth;
                    this.y += ny * depth;

                    const into = this.vx * nx + this.vy * ny;

                    if (into < 0) {
                        hardest = Math.max(hardest, -into);
                        this.vx -= (1 + spec.wallRestitution) * into * nx;
                        this.vy -= (1 + spec.wallRestitution) * into * ny;

                        const tangentX = this.vx - (this.vx * nx + this.vy * ny) * nx;
                        const tangentY = this.vy - (this.vx * nx + this.vy * ny) * ny;
                        this.vx -= tangentX * spec.wallFriction * 0.2;
                        this.vy -= tangentY * spec.wallFriction * 0.2;
                    }
                }
            }
        }

        return hardest;
    }

    /** Clears the hardest impact since the last call and returns it. */
    takeImpact() {
        const impact = this.impact;
        this.impact = 0;

        return impact;
    }
}
