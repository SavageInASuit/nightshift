import { steerToLane, wrap } from 'nightshift/assist';
import { Car } from 'nightshift/car';
import { byHour } from 'nightshift/clock';
import { CONFIG } from 'nightshift/config';
import { createRng } from 'nightshift/rng';

const T = CONFIG.tile;
const C = CONFIG.traffic;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

/**
 * Centre of the lane (px across the road) for a direction of travel. Japan
 * drives on the left: eastbound uses the north half, westbound the south,
 * southbound the east half and northbound the west. The outer lane is the
 * one nearest the kerb; main roads also have an inner overtaking lane.
 */
function laneCentre(road, positive, inner) {
    const horizontal = road.axis === 'h';
    const origin = horizontal ? road.y : road.x;
    const width = horizontal ? road.h : road.w;
    const lowHalf = horizontal ? positive : !positive;
    const step = inner && width >= 4 ? 1 : 0;

    return ((lowHalf ? origin + step : origin + width - 1 - step) + 0.5) * T;
}

/**
 * Whether a horizontal and a vertical road join so a car can turn from one
 * into the other: they touch, and one runs right across the other (a
 * crossroads or a T-junction, not just corners touching).
 */
function meets(h, v) {
    const touch = h.x <= v.x + v.w && h.x + h.w >= v.x && v.y <= h.y + h.h && v.y + v.h >= h.y;
    const across = (h.x <= v.x && h.x + h.w >= v.x + v.w) || (v.y <= h.y && v.y + v.h >= h.y + h.h);

    return touch && across;
}

/** Every rectangle of roads that can be driven all the way round, as {top, bottom, left, right}. */
export function findLoops(roads) {
    const across = roads.filter((road) => road.axis === 'h');
    const down = roads.filter((road) => road.axis === 'v');
    const loops = [];

    for (const top of across) {
        for (const bottom of across) {
            if (bottom.y - top.y < C.minLoopTiles) {
                continue;
            }

            for (const left of down) {
                for (const right of down) {
                    if (right.x - left.x >= C.minLoopTiles && meets(top, left) && meets(top, right) && meets(bottom, left) && meets(bottom, right)) {
                        loops.push({ top, bottom, left, right });
                    }
                }
            }
        }
    }

    return loops;
}

/** A closed lane-centre path round one loop, in one direction. */
class LoopPath {
    constructor({ top, bottom, left, right }, clockwise, inner) {
        const edges = clockwise
            ? [[top, true], [right, true], [bottom, false], [left, false]]
            : [[left, true], [bottom, true], [right, false], [top, false]];
        const lanes = edges.map(([road, positive]) => ({ road, at: laneCentre(road, positive, inner) }));

        // Corner i is where edge i - 1 turns into edge i.
        const corners = lanes.map((lane, i) => {
            const before = lanes[(i + lanes.length - 1) % lanes.length];

            return lane.road.axis === 'h' ? { x: before.at, y: lane.at } : { x: lane.at, y: before.at };
        });

        // Round each corner off with a quarter circle, as a few short straight pieces.
        const points = [];

        corners.forEach((corner, i) => {
            const before = corners[(i + corners.length - 1) % corners.length];
            const after = corners[(i + 1) % corners.length];
            const inLength = Math.hypot(corner.x - before.x, corner.y - before.y);
            const outLength = Math.hypot(after.x - corner.x, after.y - corner.y);
            const inX = (corner.x - before.x) / inLength;
            const inY = (corner.y - before.y) / inLength;
            const outX = (after.x - corner.x) / outLength;
            const outY = (after.y - corner.y) / outLength;
            const radius = Math.min(C.cornerRadius, inLength * 0.4, outLength * 0.4);
            const turn = Math.sign(inX * outY - inY * outX); // 1 turning right, -1 left
            const startX = corner.x - inX * radius;
            const startY = corner.y - inY * radius;
            const centreX = startX - inY * radius * turn;
            const centreY = startY + inX * radius * turn;
            const from = Math.atan2(startY - centreY, startX - centreX);
            const pieces = 6;

            for (let k = 0; k <= pieces; k++) {
                const angle = from + turn * (Math.PI / 2) * (k / pieces);
                points.push({ x: centreX + Math.cos(angle) * radius, y: centreY + Math.sin(angle) * radius, bend: k < pieces, kind: lanes[i].road.kind });
            }
        });

        let start = 0;
        this.segments = points.map((from, i) => {
            const to = points[(i + 1) % points.length];
            const length = Math.hypot(to.x - from.x, to.y - from.y);
            const segment = { from, to, length, start, angle: Math.atan2(to.y - from.y, to.x - from.x), kind: from.kind, bend: from.bend, index: i };
            start += length;

            return segment;
        });
        this.total = start;
    }

    pointAt(distance) {
        const s = ((distance % this.total) + this.total) % this.total;
        const segment = this.segments.find((seg) => s < seg.start + seg.length) ?? this.segments.at(-1);
        const t = (s - segment.start) / segment.length;

        return {
            x: segment.from.x + (segment.to.x - segment.from.x) * t,
            y: segment.from.y + (segment.to.y - segment.from.y) * t,
            angle: segment.angle,
            segment,
            s,
        };
    }

    /** Nearest point on the path to a position. Loops are at least a block across, so the nearest side is the right one. */
    project(x, y) {
        let best = null;

        for (const segment of this.segments) {
            const dx = segment.to.x - segment.from.x;
            const dy = segment.to.y - segment.from.y;
            const t = clamp(((x - segment.from.x) * dx + (y - segment.from.y) * dy) / (segment.length ** 2), 0, 1);
            const px = segment.from.x + dx * t;
            const py = segment.from.y + dy * t;
            const distance = Math.hypot(x - px, y - py);

            if (!best || distance < best.distance) {
                best = { x: px, y: py, angle: segment.angle, segment, s: segment.start + segment.length * t, distance };
            }
        }

        return best;
    }
}

/** One NPC: a car, the loop it drives and how it's feeling about the car in front. */
class Driver {
    constructor(path, s, livery, pace) {
        const point = path.pointAt(s);
        const speed = C.speeds[point.segment.kind] * pace;
        this.path = path;
        this.s = point.s;
        this.livery = livery;
        this.pace = pace;
        this.car = new Car({ x: point.x, y: point.y, angle: point.angle }, { ...CONFIG.car, ...C.handling });
        this.car.vx = Math.cos(point.angle) * speed;
        this.car.vy = Math.sin(point.angle) * speed;
        this.ghost = true;
        this.blockedFor = 0;
        this.passing = 0;
        this.stuckFor = 0;
        this.reversing = 0;
    }
}

/**
 * Traffic: cars drive randomly chosen loops round the blocks, keep their lane,
 * slow for corners and queue behind whatever's in front. Near the player they
 * run full Car physics (so they can be shunted and recover); further away they
 * just slide along their path, which is cheap and can't jam up out of sight.
 */
export class Traffic {
    constructor(town) {
        this.town = town;
        this.loops = findLoops(town.roads);
        this.paths = new Map();
        this.rng = createRng(Date.now());
        this.drivers = [];
        this.populateIn = 0;
    }

    /** Fresh traffic for a new night, all out of sight of the player. */
    reset(player, hours) {
        this.drivers = [];

        for (let i = 0; i < this.wanted(hours); i++) {
            this.spawn(player);
        }
    }

    wanted(hours) {
        return Math.round(byHour(C.count, hours));
    }

    /** Cars within `range` px of a point, for the ambience. */
    near(x, y, range) {
        return this.drivers.filter(({ car }) => Math.hypot(car.x - x, car.y - y) < range).length;
    }

    pathFor(loopIndex, clockwise, inner) {
        const key = `${loopIndex}|${clockwise}|${inner}`;

        if (!this.paths.has(key)) {
            this.paths.set(key, new LoopPath(this.loops[loopIndex], clockwise, inner));
        }

        return this.paths.get(key);
    }

    spawn(player) {
        const { rng } = this;

        if (!this.loops.length) {
            return;
        }

        for (let attempt = 0; attempt < 12; attempt++) {
            const inner = rng.chance(C.innerLaneChance);
            const path = this.pathFor(rng.int(0, this.loops.length - 1), rng.chance(0.5), inner);
            const point = path.pointAt(rng.range(0, path.total));
            const clear = Math.hypot(point.x - player.x, point.y - player.y) > C.spawnClear
                && this.drivers.every(({ car }) => Math.hypot(car.x - point.x, car.y - point.y) > 40);

            if (!clear) {
                continue;
            }

            const taxi = rng.chance(C.taxiChance);
            const livery = taxi ? { ...rng.pick(C.taxis), taxi: true } : { colour: rng.pick(C.colours), trim: null, taxi: false };
            livery.key = `${livery.colour}|${livery.trim}|${livery.taxi}`;
            this.drivers.push(new Driver(path, point.s, livery, rng.range(...C.pace) * (inner ? 1.1 : 1)));

            return;
        }
    }

    update(dt, player, hours) {
        this.populateIn -= dt;

        if (this.populateIn <= 0) {
            this.populate(player, hours);
            this.populateIn = 1;
        }

        const everyone = [player, ...this.drivers.map(({ car }) => car)];

        for (const driver of this.drivers) {
            const distance = Math.hypot(driver.car.x - player.x, driver.car.y - player.y);

            if (driver.ghost && distance < C.simulateWithin) {
                driver.ghost = false;
            } else if (!driver.ghost && distance > C.simulateWithin + 80) {
                driver.ghost = true;
            }

            if (driver.ghost) {
                this.slide(driver, dt, everyone);
            } else {
                this.drive(driver, dt, everyone);
            }
        }

        this.collide([player, ...this.drivers.filter((d) => !d.ghost).map((d) => d.car)]);
    }

    /** Tops up or thins out the traffic for the time of night, out of the player's sight. */
    populate(player, hours) {
        const wanted = this.wanted(hours);

        if (this.drivers.length < wanted) {
            this.spawn(player);
        } else if (this.drivers.length > wanted) {
            const leaving = this.drivers.findIndex(({ car, ghost }) => ghost && Math.hypot(car.x - player.x, car.y - player.y) > C.spawnClear);

            if (leaving >= 0) {
                this.drivers.splice(leaving, 1);
            }
        }
    }

    /** Distance to the nearest car in the way along `angle`, or Infinity. */
    gapAhead(car, angle, everyone) {
        const fx = Math.cos(angle);
        const fy = Math.sin(angle);
        let gap = Infinity;

        for (const other of everyone) {
            if (other === car) {
                continue;
            }

            const dx = other.x - car.x;
            const dy = other.y - car.y;
            const ahead = dx * fx + dy * fy;

            if (ahead > 0 && ahead < C.lookAhead && Math.abs(dy * fx - dx * fy) < C.corridor) {
                gap = Math.min(gap, ahead);
            }
        }

        return gap;
    }

    /** Far from the player: move along the path at cruising speed, queueing behind anything in front. */
    slide(driver, dt, everyone) {
        const { car, path } = driver;
        const here = path.pointAt(driver.s);
        const gap = driver.passing > 0 ? Infinity : this.gapAhead(car, here.angle, everyone);
        const speed = Math.min(C.speeds[here.segment.kind] * driver.pace, Math.max(0, (gap - C.followGap) * 2.5));

        // Out of sight two cars can block each other at a crossing; the one that's waited longest goes.
        driver.passing -= dt;
        driver.blockedFor = speed < 5 ? driver.blockedFor + dt : 0;

        if (driver.blockedFor > C.impatientAfter) {
            driver.passing = C.passFor;
            driver.blockedFor = 0;
        }

        const next = path.pointAt(driver.s + speed * dt);
        driver.s = next.s;
        car.x = next.x;
        car.y = next.y;
        car.angle = next.angle;
        car.vx = Math.cos(next.angle) * speed;
        car.vy = Math.sin(next.angle) * speed;
        car.slip = 0;
        car.drifting = false;
        car.controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    }

    /** Near the player: real physics, steered back onto the lane if knocked off it. */
    drive(driver, dt, everyone) {
        const { car, path } = driver;
        const here = path.project(car.x, car.y);
        const { segment } = here;
        driver.s = here.s;

        // Straights run corner to corner, so the end of one is where the next bend starts.
        const toBend = segment.bend ? 0 : segment.start + segment.length - here.s;
        const cornering = segment.bend || toBend < C.cornerZone || Math.abs(wrap(segment.angle - car.angle)) > 0.6;
        const aim = path.pointAt(here.s + C.cornerAim + Math.abs(car.forwardSpeed) * 0.25);
        const aimAngle = Math.atan2(aim.y - car.y, aim.x - car.x);

        // Speed: cruise, slow for the corner ahead, queue behind anything in the way.
        let target = Math.min(C.speeds[segment.kind] * driver.pace, Math.sqrt(C.cornerSpeed ** 2 + 2 * C.braking * toBend));

        const gap = this.gapAhead(car, cornering ? aimAngle : segment.angle, everyone);

        if (gap < Infinity && driver.passing <= 0) {
            target = Math.min(target, Math.max(0, (gap - C.followGap) * 2.5));
        }

        driver.passing -= dt;
        driver.blockedFor = gap < Infinity && target < 5 ? driver.blockedFor + dt : 0;

        if (driver.blockedFor > C.impatientAfter) {
            driver.passing = C.passFor;
            driver.blockedFor = 0;
        }

        // Steering: hold the lane on straights, aim round corners.
        let steer;

        if (cornering) {
            steer = clamp(wrap(aimAngle - car.angle) * C.pursuit, -1, 1);
        } else {
            const offset = driver.passing > 0 ? C.passOffset : 0;
            const lane = { x: here.x - Math.sin(segment.angle) * offset, y: here.y + Math.cos(segment.angle) * offset, angle: segment.angle };
            steer = steerToLane(car, lane, C.lane);
        }

        // Wedged against something: back out for a moment.
        driver.stuckFor = Math.abs(car.forwardSpeed) < 3 && target > 10 ? driver.stuckFor + dt : 0;

        if (driver.stuckFor > C.stuckAfter) {
            driver.reversing = C.reverseFor;
            driver.stuckFor = 0;
        }

        let controls;

        if (driver.reversing > 0) {
            driver.reversing -= dt;
            controls = { throttle: 0, brake: 1, steer: -steer, handbrake: false };
        } else {
            const speed = car.forwardSpeed;
            const throttle = speed < target - 2 ? clamp((target - speed) / 20, 0.2, 1) : 0;
            const brake = speed > target + 3 && speed > 5 ? clamp((speed - target) / 40, 0.15, 1) : 0;
            controls = { throttle, brake, steer, handbrake: false };
        }

        car.update(dt, controls, this.town, C.performance);
    }

    /** Cars bump each other: two circles per car, equal masses, a little spin from off-centre hits. */
    collide(cars) {
        const { radius, restitution, spin } = C.collision;
        const offset = CONFIG.car.length / 2 - radius;

        for (let i = 0; i < cars.length; i++) {
            for (let j = i + 1; j < cars.length; j++) {
                const a = cars[i];
                const b = cars[j];

                if (Math.abs(a.x - b.x) > 24 || Math.abs(a.y - b.y) > 24) {
                    continue;
                }

                for (const sa of [1, -1]) {
                    for (const sb of [1, -1]) {
                        const arx = Math.cos(a.angle) * offset * sa;
                        const ary = Math.sin(a.angle) * offset * sa;
                        const brx = Math.cos(b.angle) * offset * sb;
                        const bry = Math.sin(b.angle) * offset * sb;
                        const dx = b.x + brx - (a.x + arx);
                        const dy = b.y + bry - (a.y + ary);
                        const distance = Math.hypot(dx, dy) || 0.01;

                        if (distance >= radius * 2) {
                            continue;
                        }

                        const nx = dx / distance;
                        const ny = dy / distance;
                        const push = (radius * 2 - distance) / 2;
                        a.x -= nx * push;
                        a.y -= ny * push;
                        b.x += nx * push;
                        b.y += ny * push;

                        const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;

                        if (closing >= 0) {
                            continue;
                        }

                        const impulse = (-(1 + restitution) * closing) / 2;
                        a.vx -= nx * impulse;
                        a.vy -= ny * impulse;
                        b.vx += nx * impulse;
                        b.vy += ny * impulse;
                        a.angle += (arx * -ny - ary * -nx) * impulse * spin;
                        b.angle += (brx * ny - bry * nx) * impulse * spin;
                        a.impact = Math.max(a.impact, -closing);
                        b.impact = Math.max(b.impact, -closing);
                    }
                }
            }
        }
    }
}
