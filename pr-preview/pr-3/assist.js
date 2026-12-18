import { CONFIG } from 'nightshift/config';

const T = CONFIG.tile;
const A = CONFIG.laneAssist;

export const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

/**
 * Steering input (-1 to 1) that settles a car onto a lane: a line through
 * { x, y } heading `angle`. A PD controller: it aims back at the line and is
 * damped on sideways drift so it doesn't overshoot. Shared by the player's
 * lane assist and the traffic, which pass different gains.
 *
 * @param {{positionGain: number, damping: number, maxCorrection: number, steerGain: number, maxSteer: number}} gains
 */
export function steerToLane(car, lane, gains) {
    const rx = -Math.sin(lane.angle);
    const ry = Math.cos(lane.angle);
    const offset = (lane.x - car.x) * rx + (lane.y - car.y) * ry;
    const drift = car.vx * rx + car.vy * ry;
    const desired = lane.angle + clamp(offset * gains.positionGain - drift * gains.damping, gains.maxCorrection);

    return clamp(wrap(desired - car.angle) * gains.steerGain, gains.maxSteer);
}

/**
 * Lane-keep assist. Once the player hasn't steered for a moment, it adds a
 * gentle steering input that settles the car into the nearest lane on the
 * left-hand side for its direction of travel. Any steering input cancels it.
 */
export class LaneAssist {
    constructor(town) {
        this.town = town;
        this.idle = 0;
        this.target = null;
        this.locked = null;
    }

    /** Returns the controls with assist steering added when it applies. */
    apply(dt, car, controls) {
        if (controls.steer !== 0 || controls.handbrake) {
            this.idle = 0;
            this.target = null;
            this.locked = null;

            return controls;
        }

        this.idle += dt;
        const lane = this.idle >= A.delay ? this.findLane(car) : null;
        this.target = lane;

        if (!lane) {
            return controls;
        }

        const strength = Math.min(1, (this.idle - A.delay) / A.rampIn);
        const steer = steerToLane(car, lane, A) * strength;

        return { ...controls, steer };
    }

    /** Nearest correct-side lane for the car's direction, or null at junctions and off-road. */
    findLane(car) {
        if (car.forwardSpeed < A.minSpeed || car.drifting) {
            return null;
        }

        const tx = Math.floor(car.x / T);
        const ty = Math.floor(car.y / T);
        const { h, v } = this.town.roadAt(tx, ty);

        if ((h >= 0) === (v >= 0)) {
            return null; // junction, or not on a road
        }

        const road = this.town.roads[h >= 0 ? h : v];
        const horizontal = road.axis === 'h';
        const heading = Math.atan2(car.vy, car.vx);
        const positive = horizontal ? Math.cos(heading) > 0 : Math.sin(heading) > 0;
        const angle = horizontal ? (positive ? 0 : Math.PI) : positive ? Math.PI / 2 : -Math.PI / 2;

        if (Math.abs(wrap(heading - angle)) > A.maxAngle) {
            return null;
        }

        // Driving on the left: eastbound uses the north half, westbound the south,
        // southbound the east half, northbound the west.
        const width = horizontal ? road.h : road.w;
        const half = width / 2;
        const firstLane = horizontal ? (positive ? 0 : half) : positive ? half : 0;
        const origin = horizontal ? road.y : road.x;
        const along = horizontal ? car.y : car.x;
        const key = `${road.name}|${road.x}|${road.y}|${angle}`;

        // Keep the lane picked at the start of this correction so overshoot can't flip it.
        if (this.locked?.key === key) {
            return horizontal ? { x: car.x, y: this.locked.centre, angle } : { x: this.locked.centre, y: car.y, angle };
        }

        let best = null;

        for (let lane = firstLane; lane < firstLane + half; lane++) {
            const centre = (origin + lane + 0.5) * T;

            if (best === null || Math.abs(centre - along) < Math.abs(best - along)) {
                best = centre;
            }
        }

        this.locked = { key, centre: best };

        return horizontal ? { x: car.x, y: best, angle } : { x: best, y: car.y, angle };
    }
}
