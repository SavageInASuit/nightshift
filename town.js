import { CONFIG } from 'nightshift/config';
import { createRng } from 'nightshift/rng';
import {
    AREAS, DISTRICTS, KONBINI, MAP_HEIGHT, MAP_WIDTH, RESTAURANTS, ROADS, SEED, SHOP_SIGNS, START, SURNAMES,
} from 'nightshift/layout';

export const TILE = {
    GROUND: 0,
    ROAD: 1,
    SIDEWALK: 2,
    BUILDING: 3,
    PARK: 4,
    WATER: 5,
    SEAWALL: 6,
    FOREST: 7,
    PLAZA: 8,
    SHRINE: 9,
};

const SOLID = new Set([TILE.BUILDING, TILE.PARK, TILE.WATER, TILE.SEAWALL, TILE.FOREST, TILE.SHRINE]);
const T = CONFIG.tile;
const W = MAP_WIDTH;
const H = MAP_HEIGHT;

const COLOURS = {
    sodium: [255, 166, 80],
    streetLamp: [255, 212, 160],
    window: [255, 194, 118],
    vending: [205, 232, 255],
    konbini: [228, 244, 255],
    fuel: [238, 244, 255],
    lantern: [255, 70, 48],
    neon: [[255, 80, 170], [80, 230, 255], [255, 220, 90], [120, 255, 150], [255, 120, 60]],
};

const SIDES = {
    n: { dx: 0, dy: -1 },
    s: { dx: 0, dy: 1 },
    w: { dx: -1, dy: 0 },
    e: { dx: 1, dy: 0 },
};

/**
 * Builds the whole town from the hand-made layout: the tile grid, buildings
 * with addresses, the route graph, lights and decorative props.
 */
export function buildTown() {
    const rng = createRng(SEED);
    const grid = new Uint8Array(W * H);
    const hRoad = new Int16Array(W * H).fill(-1);
    const vRoad = new Int16Array(W * H).fill(-1);
    const graph = new Uint8Array(W * H);
    const area = new Int16Array(W * H).fill(-1);
    const index = (x, y) => y * W + x;
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const at = (x, y) => (inside(x, y) ? grid[index(x, y)] : TILE.FOREST);
    const set = (x, y, type) => inside(x, y) && (grid[index(x, y)] = type);

    // Edges of town: wooded hills to the north, east and west, the sea to the south.
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (y >= 118) {
                set(x, y, TILE.WATER);
            } else if (y === 117) {
                set(x, y, TILE.SEAWALL);
            } else if (x < 6 || x >= 122 || y < 6) {
                set(x, y, TILE.FOREST);
            }
        }
    }

    ROADS.forEach((road, roadIndex) => {
        for (let y = road.y; y < road.y + road.h; y++) {
            for (let x = road.x; x < road.x + road.w; x++) {
                set(x, y, TILE.ROAD);
                (road.axis === 'h' ? hRoad : vRoad)[index(x, y)] = roadIndex;
            }
        }
    });

    // Route graph: one centre line per road, extended until it meets another.
    for (const road of ROADS) {
        const horizontalRoad = road.axis === 'h';
        const fixed = horizontalRoad ? road.y + Math.floor((road.h - 1) / 2) : road.x + Math.floor((road.w - 1) / 2);
        const start = horizontalRoad ? road.x : road.y;
        const end = horizontalRoad ? road.x + road.w : road.y + road.h;
        const tile = (n) => (horizontalRoad ? [n, fixed] : [fixed, n]);

        for (let n = start; n < end; n++) {
            graph[index(...tile(n))] = 1;
        }

        road.centre = fixed;
    }

    for (const road of ROADS) {
        const horizontalRoad = road.axis === 'h';
        const tile = (n) => (horizontalRoad ? [n, road.centre] : [road.centre, n]);
        const ends = horizontalRoad ? [[road.x - 1, -1], [road.x + road.w, 1]] : [[road.y - 1, -1], [road.y + road.h, 1]];

        for (const [from, step] of ends) {
            const path = [];

            for (let n = from, i = 0; i < 4; n += step, i++) {
                const [x, y] = tile(n);

                if (at(x, y) !== TILE.ROAD) {
                    break;
                }

                if (graph[index(x, y)]) {
                    path.forEach(([px, py]) => (graph[index(px, py)] = 1));
                    break;
                }

                path.push([x, y]);
            }
        }
    }

    for (const road of ROADS.filter((r) => r.kind === 'main')) {
        for (let y = road.y - 1; y <= road.y + road.h; y++) {
            for (let x = road.x - 1; x <= road.x + road.w; x++) {
                if (at(x, y) === TILE.GROUND) {
                    set(x, y, TILE.SIDEWALK);
                }
            }
        }
    }

    const areaTypes = { park: TILE.PARK, shrine: TILE.SHRINE, station: TILE.BUILDING, plaza: TILE.PLAZA, fuel: TILE.PLAZA, parking: TILE.PLAZA };

    AREAS.forEach((zone, zoneIndex) => {
        for (let y = zone.y; y < zone.y + zone.h; y++) {
            for (let x = zone.x; x < zone.x + zone.w; x++) {
                if (at(x, y) === TILE.GROUND) {
                    set(x, y, areaTypes[zone.type]);
                    area[index(x, y)] = zoneIndex;
                }
            }
        }
    });

    const buildings = [];
    const lots = carveLots(grid, rng, index, at);

    for (const lot of lots) {
        for (let y = lot.y; y < lot.y + lot.h; y++) {
            for (let x = lot.x; x < lot.x + lot.w; x++) {
                set(x, y, TILE.BUILDING);
            }
        }

        buildings.push(describeLot(lot, buildings.length, at, rng));
    }

    const station = AREAS.find((zone) => zone.type === 'station');
    buildings.push({
        ...describeLot({ x: station.x, y: station.y, w: station.w, h: station.h, block: -1 }, buildings.length, at, rng),
        kind: 'station',
        material: 'light',
        name: station.name,
        jp: station.jp,
        sign: '港駅',
        signColour: [150, 220, 255],
    });

    assignBusinesses(buildings, rng);
    assignAddresses(buildings, rng);

    const town = {
        width: W,
        height: H,
        grid,
        hRoad,
        vRoad,
        graph,
        area,
        roads: ROADS,
        areas: AREAS,
        buildings,
        restaurants: buildings.filter((b) => b.kind === 'restaurant'),
        residences: [],
        lights: [],
        props: { lamps: [], poles: [], wires: [], drops: [], vending: [], trees: [], lanterns: [], parked: [], pumps: [], stalls: [], torii: null },
        obstacles: [],
        fuelBays: [],
        start: { x: START.x * T, y: START.y * T, angle: START.angle },
        at,
        isSolid: (x, y) => SOLID.has(at(x, y)),
        isIntersection: (x, y) => inside(x, y) && hRoad[index(x, y)] >= 0 && vRoad[index(x, y)] >= 0,
        roadAt: (x, y) => (inside(x, y) ? { h: hRoad[index(x, y)], v: vRoad[index(x, y)] } : { h: -1, v: -1 }),
    };

    addFuelStation(town);

    // Lots that faced the forecourt now face the kiosk wall.
    for (const building of town.buildings) {
        if (building.bay && town.isSolid(Math.floor((building.bay.x + building.bay.w / 2) / T), Math.floor((building.bay.y + building.bay.h / 2) / T))) {
            Object.assign(building, { front: null, bay: null, door: null, kind: 'interior' });
        }
    }

    town.residences = buildings.filter((b) => (b.kind === 'house' || b.kind === 'apartment') && b.front);

    addStreetFurniture(town, rng);
    addBusinessLights(town, rng);
    addParking(town, rng);
    addParkAndShrine(town, rng);

    return town;
}

/** Splits every block of open ground into building lots. */
function carveLots(grid, rng, index, at) {
    const seen = new Uint8Array(W * H);
    const lots = [];
    let blockId = 0;

    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            if (seen[index(x, y)] || at(x, y) !== TILE.GROUND) {
                continue;
            }

            const region = new Set();
            const stack = [[x, y]];
            let minX = x, minY = y, maxX = x, maxY = y;
            seen[index(x, y)] = 1;

            while (stack.length) {
                const [cx, cy] = stack.pop();
                region.add(index(cx, cy));
                minX = Math.min(minX, cx); maxX = Math.max(maxX, cx);
                minY = Math.min(minY, cy); maxY = Math.max(maxY, cy);

                for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
                    if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[index(nx, ny)] && at(nx, ny) === TILE.GROUND) {
                        seen[index(nx, ny)] = 1;
                        stack.push([nx, ny]);
                    }
                }
            }

            const block = blockId++;
            const fits = (lot) => {
                for (let ly = lot.y; ly < lot.y + lot.h; ly++) {
                    for (let lx = lot.x; lx < lot.x + lot.w; lx++) {
                        if (!region.has(index(lx, ly))) {
                            return false;
                        }
                    }
                }

                return true;
            };

            const split = (lot, force = false) => {
                const maxSide = rng.int(4, 7);
                const small = lot.w <= maxSide && lot.h <= maxSide;

                if (small && !force && fits(lot)) {
                    lots.push({ ...lot, block });

                    return;
                }

                const horizontalCut = lot.h > lot.w || (lot.h === lot.w && rng.chance(0.5));
                const length = horizontalCut ? lot.h : lot.w;

                if (length < 4) {
                    if (fits(lot) && lot.w >= 2 && lot.h >= 2) {
                        lots.push({ ...lot, block });
                    } else if (length >= 2 && Math.max(lot.w, lot.h) >= 2) {
                        // Irregular corner: try the two halves on their own.
                        const half = Math.floor(length / 2);
                        const parts = horizontalCut
                            ? [{ ...lot, h: half }, { ...lot, y: lot.y + half, h: lot.h - half }]
                            : [{ ...lot, w: half }, { ...lot, x: lot.x + half, w: lot.w - half }];
                        parts.filter((part) => part.w >= 2 && part.h >= 2 && fits(part)).forEach((part) => lots.push({ ...part, block }));
                    }

                    return;
                }

                const cut = rng.int(2, length - 2);
                const parts = horizontalCut
                    ? [{ ...lot, h: cut }, { ...lot, y: lot.y + cut, h: lot.h - cut }]
                    : [{ ...lot, w: cut }, { ...lot, x: lot.x + cut, w: lot.w - cut }];

                parts.forEach((part) => split(part, !fits(part)));
            };

            split({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 }, true);
        }
    }

    return lots;
}

/** Works out which side of a lot faces the street and where its door and delivery bay are. */
function describeLot(lot, id, at, rng) {
    const scores = {};
    const open = (type) => type === TILE.ROAD || type === TILE.SIDEWALK || type === TILE.PLAZA;

    for (const [side, { dx, dy }] of Object.entries(SIDES)) {
        let score = 0;
        const length = side === 'n' || side === 's' ? lot.w : lot.h;

        for (let i = 0; i < length; i++) {
            const x = side === 'n' || side === 's' ? lot.x + i : dx > 0 ? lot.x + lot.w : lot.x - 1;
            const y = side === 'e' || side === 'w' ? lot.y + i : dy > 0 ? lot.y + lot.h : lot.y - 1;
            const type = at(x, y);

            if (open(type)) {
                score += type === TILE.SIDEWALK ? 2 : 1;
            }
        }

        scores[side] = score / length;
    }

    const best = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
    const front = best[1] >= 0.6 ? best[0] : null;
    const area = lot.w * lot.h;
    let kind = 'interior';
    let material = rng.pick(['dark', 'dark', 'brick', 'light', 'sand']);

    if (front) {
        if (area <= 16) {
            kind = 'house';
            material = rng.pick(['dark', 'dark', 'dark', 'brick']);
        } else if (area <= 30) {
            kind = rng.chance(0.5) ? 'house' : 'apartment';
            material = kind === 'house' ? 'dark' : rng.pick(['light', 'sand']);
        } else {
            kind = 'apartment';
            material = rng.pick(['light', 'sand', 'light']);
        }

        if (scores[front] >= 1.5 && rng.chance(0.3)) {
            kind = 'shop';
            material = rng.pick(['sand', 'brick', 'light']);
        }
    }

    const building = { id, ...lot, kind, material, front, vents: rng.chance(0.4), rooftop: [] };

    if (front) {
        Object.assign(building, entrance(building));
    }

    // Rooftop clutter: water tanks and air-conditioning units.
    const clutter = Math.floor(area / 10);

    for (let i = 0; i < clutter; i++) {
        if (lot.w >= 3 && lot.h >= 3 && rng.chance(0.6)) {
            building.rooftop.push({
                type: rng.chance(0.35) ? 'tank' : 'ac',
                x: (lot.x + rng.range(0.8, lot.w - 0.8)) * T,
                y: (lot.y + rng.range(0.8, lot.h - 0.8)) * T,
            });
        }
    }

    return building;
}

function entrance(building) {
    const { x, y, w, h, front } = building;
    const { dx, dy } = SIDES[front];
    const alongX = front === 'n' || front === 's';
    const doorTile = alongX ? x + Math.floor(w / 2) : y + Math.floor(h / 2);
    const edge = alongX ? (dy > 0 ? (y + h) * T : y * T) : dx > 0 ? (x + w) * T : x * T;
    const door = alongX ? { x: doorTile * T, y: edge } : { x: edge, y: doorTile * T };
    const depth = 1.6 * T;
    const span = 2 * T;
    const bay = alongX
        ? { x: door.x - span / 2, y: dy > 0 ? edge : edge - depth, w: span, h: depth }
        : { x: dx > 0 ? edge : edge - depth, y: door.y - span / 2, w: depth, h: span };

    return { door, bay, outward: { x: dx, y: dy } };
}

function assignBusinesses(buildings, rng) {
    const candidates = () => buildings.filter((b) => b.front && b.kind !== 'restaurant' && b.kind !== 'konbini' && b.kind !== 'station');

    const claim = (near, extra) => {
        const [tx, ty] = near;
        const pool = candidates().filter((b) => b.w * b.h >= 9);
        pool.sort((a, b) => Math.hypot(a.x + a.w / 2 - tx, a.y + a.h / 2 - ty) - Math.hypot(b.x + b.w / 2 - tx, b.y + b.h / 2 - ty));
        Object.assign(pool[0], extra);
    };

    RESTAURANTS.forEach((restaurant) => claim(restaurant.near, {
        ...restaurant,
        kind: 'restaurant',
        material: rng.pick(['brick', 'sand', 'dark']),
        signColour: restaurant.colour,
    }));

    KONBINI.forEach((konbini) => claim(konbini.near, {
        ...konbini,
        kind: 'konbini',
        material: 'light',
        signColour: [120, 220, 255],
    }));

    for (const shop of buildings.filter((b) => b.kind === 'shop')) {
        shop.sign = rng.pick(SHOP_SIGNS);
        shop.signColour = rng.pick(COLOURS.neon);
        shop.awning = rng.chance(0.5) ? rng.pick(['green', 'orange']) : null;
    }
}

function assignAddresses(buildings, rng) {
    const districtOf = (b) => {
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;

        return DISTRICTS.find((d) => cx >= d.x && cx < d.x + d.w && cy >= d.y && cy < d.y + d.h) ?? DISTRICTS[0];
    };

    const groups = new Map();

    for (const building of buildings) {
        const district = districtOf(building);
        const chome = Math.min(3, 1 + Math.floor(((building.x + building.w / 2 - district.x) / district.w) * 3));
        const key = `${district.name}|${chome}`;

        if (!groups.has(key)) {
            groups.set(key, []);
        }

        groups.get(key).push({ building, district, chome });
    }

    for (const entries of groups.values()) {
        const blocks = [...new Set(entries.map((entry) => entry.building.block))];
        const firstTile = (block) => Math.min(...entries.filter((e) => e.building.block === block).map((e) => e.building.y * W + e.building.x));
        blocks.sort((a, b) => firstTile(a) - firstTile(b));

        for (const { building, district, chome } of entries) {
            const banchi = blocks.indexOf(building.block) + 1;
            const siblings = entries
                .filter((e) => e.building.block === building.block)
                .map((e) => e.building)
                .sort((a, b) => a.y - b.y || a.x - b.x);
            const go = siblings.indexOf(building) + 1;

            building.address = {
                en: `${district.name} ${chome}-${banchi}-${go}`,
                jp: `${district.jp}${chome}-${banchi}-${go}`,
                district: district.name,
            };

            if (building.kind === 'apartment') {
                building.address.room = `${rng.int(1, 4)}0${rng.int(1, 6)}`;
            }

            if (building.kind === 'house' || building.kind === 'apartment') {
                building.surname = rng.pick(SURNAMES);
            }
        }
    }
}

function addLight(town, light) {
    town.lights.push({ intensity: 1, kind: 'point', glow: 0, ...light });
}

/** Whether the stretch of road between two positions along it passes a junction. */
function spanCrossesJunction(town, road, from, to) {
    for (let n = from + 1; n < to; n++) {
        if (road.axis === 'h' ? town.isIntersection(n, road.y) : town.isIntersection(road.x, n)) {
            return true;
        }
    }

    return false;
}

/** Service wires from a street's poles to the roofs of the buildings facing it, favouring the far side. */
function addServiceDrops(town, road, poles, wired, rng) {
    const { maxDropsPerPole, dropReach } = CONFIG.wires;
    const horizontalRoad = road.axis === 'h';
    const near = horizontalRoad ? road.y : road.x;
    const far = near + (horizontalRoad ? road.h : road.w);
    const along = (point) => (horizontalRoad ? point.x : point.y);

    const facing = town.buildings.flatMap((building) => {
        if (!building.door) {
            return [];
        }

        const [start, depth, end, size, before, after] = horizontalRoad
            ? [building.x, building.y, building.x + building.w, building.h, 's', 'n']
            : [building.y, building.x, building.y + building.h, building.w, 'e', 'w'];
        const roadStart = horizontalRoad ? road.x : road.y;
        const roadEnd = roadStart + (horizontalRoad ? road.w : road.h);

        if (end <= roadStart || start >= roadEnd) {
            return [];
        }

        if (building.front === before && near - (depth + size) <= 1 && near >= depth + size) {
            return [{ building, side: -1 }];
        }

        if (building.front === after && depth - far <= 1 && depth >= far) {
            return [{ building, side: 1 }];
        }

        return [];
    });

    for (const pole of poles) {
        const candidates = facing
            .filter(({ building }) => !wired.has(building.id) && Math.abs(along(building.door) - along(pole)) <= dropReach * T)
            .sort((a, b) => (a.side === pole.side) - (b.side === pole.side)
                || Math.abs(along(a.building.door) - along(pole)) - Math.abs(along(b.building.door) - along(pole)));

        for (const { building, side } of candidates.slice(0, rng.int(1, maxDropsPerPole))) {
            const { door } = building;
            const jitter = rng.range(-5, 5);
            const end = horizontalRoad
                ? { x: door.x + jitter, y: door.y + side * 3 }
                : { x: door.x + side * 3, y: door.y + jitter };

            if (Math.hypot(end.x - pole.x, end.y - pole.y) < 10) {
                continue;
            }

            wired.add(building.id);
            town.props.drops.push([pole, end]);
        }
    }
}

function addStreetFurniture(town, rng) {
    const { at, props } = town;
    // Wires get their own stream so tuning them doesn't move everything else.
    const wireRng = createRng(SEED + 1);
    const wired = new Set();

    town.roads.forEach((road, roadIndex) => {
        const horizontalRoad = road.axis === 'h';
        const length = horizontalRoad ? road.w : road.h;
        const start = horizontalRoad ? road.x : road.y;

        if (road.kind === 'main') {
            // Sodium lamps on both pavements, staggered.
            for (let n = start + 2; n < start + length - 1; n += 7) {
                for (const [side, offset] of [[-1, 0], [1, 3]]) {
                    const along = n + offset;
                    const tx = horizontalRoad ? along : side < 0 ? road.x - 1 : road.x + road.w;
                    const ty = horizontalRoad ? (side < 0 ? road.y - 1 : road.y + road.h) : along;

                    if (at(tx, ty) !== TILE.SIDEWALK) {
                        continue;
                    }

                    const px = tx * T + 8 + (horizontalRoad ? 0 : -side * 4);
                    const py = ty * T + 8 + (horizontalRoad ? -side * 4 : 0);
                    const reach = 14;
                    const lx = px + (horizontalRoad ? 0 : -side * reach);
                    const ly = py + (horizontalRoad ? -side * reach : 0);
                    props.lamps.push({ x: px, y: py, headX: lx, headY: ly });
                    addLight(town, { x: lx, y: ly, radius: 58, colour: COLOURS.sodium, intensity: 0.95, glow: 5 });
                }
            }

            // Cherry trees along Sakura-dōri, ginkgo-green elsewhere.
            for (let n = start + 5; n < start + length - 1; n += 7) {
                for (const side of [-1, 1]) {
                    const tx = horizontalRoad ? n : side < 0 ? road.x - 1 : road.x + road.w;
                    const ty = horizontalRoad ? (side < 0 ? road.y - 1 : road.y + road.h) : n;

                    if (at(tx, ty) === TILE.SIDEWALK && rng.chance(0.7)) {
                        props.trees.push({ x: tx * T + 8, y: ty * T + 8, type: road.name === 'Sakura-dōri' ? 'sakura' : 'green' });
                    }
                }
            }

            return;
        }

        // Back streets: wooden telephone poles with wires and the odd lamp. The
        // trunk line now and then swaps sides, always crossing junctions corner
        // to corner, and each pole drops service wires to the houses nearby.
        const { poleSpacing, zigzagChance } = CONFIG.wires;
        const roadPoles = [];
        let side = roadIndex % 2 === 0 ? -1 : 1;
        let previous = null;
        let previousN = null;
        let swapped = false;
        let count = 0;

        for (let n = start + 1; n < start + length - 1; n += poleSpacing) {
            const centreTile = horizontalRoad ? [n, road.y] : [road.x, n];

            if (town.isIntersection(...centreTile)) {
                continue;
            }

            if (previous && n - previousN > poleSpacing * 2) {
                previous = null;
            }

            if (previous && spanCrossesJunction(town, road, previousN, n)) {
                side = -side;
                swapped = true;
            } else if (previous && !swapped && wireRng.chance(zigzagChance)) {
                side = -side;
                swapped = true;
            } else {
                swapped = false;
            }

            const tx = horizontalRoad ? n : side < 0 ? road.x : road.x + road.w - 1;
            const ty = horizontalRoad ? (side < 0 ? road.y : road.y + road.h - 1) : n;
            const px = tx * T + 8 + (horizontalRoad ? 0 : side * 6);
            const py = ty * T + 8 + (horizontalRoad ? side * 6 : 0);
            const pole = { x: px, y: py, horizontal: horizontalRoad, side };
            props.poles.push(pole);
            roadPoles.push(pole);

            if (previous) {
                props.wires.push([previous, pole]);
            }

            previous = pole;
            previousN = n;

            if (count++ % 2 === 0) {
                addLight(town, {
                    x: px - (horizontalRoad ? 0 : side * 9),
                    y: py - (horizontalRoad ? side * 9 : 0),
                    radius: 42,
                    colour: COLOURS.streetLamp,
                    intensity: 0.75,
                    glow: 3,
                });
            }
        }

        addServiceDrops(town, road, roadPoles, wired, wireRng);
    });

    // Vending machines outside homes and shops.
    const fronted = town.buildings.filter((b) => b.front && (b.kind === 'house' || b.kind === 'apartment' || b.kind === 'shop'));

    for (const building of fronted) {
        if (!rng.chance(0.18)) {
            continue;
        }

        const { door, outward } = building;
        const alongX = outward.y !== 0;
        const shift = rng.chance(0.5) ? 1 : -1;
        const x = door.x + (alongX ? shift * 12 : outward.x * 3);
        const y = door.y + (alongX ? outward.y * 3 : shift * 12);
        const colour = rng.pick([[220, 40, 40], [40, 110, 220], [240, 240, 240], [40, 170, 90]]);
        town.props.vending.push({ x, y, horizontal: alongX, colour, count: rng.int(1, 3) });
        addLight(town, { x: x + outward.x * 4, y: y + outward.y * 4, radius: 22, colour: COLOURS.vending, intensity: 0.85, glow: 2 });
    }

    // Lit windows: some go dark as the night goes on.
    for (const building of town.buildings.filter((b) => b.kind === 'house' || b.kind === 'apartment' || b.kind === 'interior')) {
        const windows = building.kind === 'apartment' ? rng.int(2, 4) : rng.int(0, 2);

        for (let i = 0; i < windows; i++) {
            const side = building.front ?? rng.pick(['n', 's', 'e', 'w']);
            const { dx, dy } = SIDES[side];
            const alongX = dy !== 0;
            const x = alongX ? (building.x + rng.range(0.5, building.w - 0.5)) * T : (dx > 0 ? building.x + building.w : building.x) * T + dx * 3;
            const y = alongX ? (dy > 0 ? building.y + building.h : building.y) * T + dy * 3 : (building.y + rng.range(0.5, building.h - 0.5)) * T;

            addLight(town, {
                x,
                y,
                radius: rng.range(12, 18),
                colour: COLOURS.window,
                intensity: rng.range(0.4, 0.65),
                offAt: rng.chance(0.25) ? 99 : rng.range(21.5, 29.5),
            });
        }
    }
}

function addBusinessLights(town, rng) {
    for (const building of town.buildings) {
        if (!building.sign || !building.front) {
            continue;
        }

        const { door, outward } = building;
        const alongX = outward.y !== 0;
        const frontLength = (alongX ? building.w : building.h) * T;
        const isKonbini = building.kind === 'konbini';
        const spillColour = isKonbini ? COLOURS.konbini : building.kind === 'station' ? [200, 225, 255] : [255, 188, 120];

        addLight(town, {
            kind: 'spill',
            x: door.x,
            y: door.y,
            width: frontLength,
            depth: isKonbini ? 52 : building.kind === 'station' ? 60 : 40,
            dir: building.front,
            colour: spillColour,
            intensity: isKonbini ? 1 : 0.85,
        });

        // Neon sign just inside the front edge.
        const inset = 5;
        const signX = door.x - outward.x * inset;
        const signY = door.y - outward.y * inset;
        building.signPos = { x: signX, y: signY };
        addLight(town, {
            x: signX,
            y: signY,
            radius: 30,
            colour: building.signColour,
            intensity: 0.8,
            glow: 7,
            flicker: building.kind === 'shop' && rng.chance(0.3) ? rng.range(0.5, 2) : 0,
        });

        if (building.lanterns) {
            for (const shift of [-12, 12]) {
                const x = door.x + (alongX ? shift : outward.x * 2);
                const y = door.y + (alongX ? outward.y * 2 : shift);
                town.props.lanterns.push({ x, y });
                addLight(town, { x, y, radius: 20, colour: COLOURS.lantern, intensity: 0.9, glow: 3 });
            }
        }
    }
}

function addFuelStation(town) {
    const zone = town.areas.find((a) => a.type === 'fuel');
    const x0 = zone.x * T;
    const y0 = zone.y * T;

    // Kiosk across the back of the forecourt.
    for (let y = zone.y + zone.h - 2; y < zone.y + zone.h; y++) {
        for (let x = zone.x + 6; x < zone.x + zone.w; x++) {
            town.grid[y * town.width + x] = TILE.BUILDING;
        }
    }

    const kiosk = {
        id: town.buildings.length,
        x: zone.x + 6, y: zone.y + zone.h - 2, w: zone.w - 6, h: 2,
        kind: 'fuel', material: 'light', front: 'n', rooftop: [], sign: '幸和石油', signColour: [255, 90, 70], name: zone.name, jp: zone.jp,
    };
    Object.assign(kiosk, entrance(kiosk));
    kiosk.signPos = { x: kiosk.door.x, y: kiosk.door.y - 5 };
    town.buildings.push(kiosk);

    // Two pump islands, each with a bay either side.
    for (const row of [1.5, 4.5]) {
        const island = { x: x0 + 2 * T, y: y0 + row * T - 3, w: 3 * T, h: 6 };
        town.props.pumps.push(island);
        town.obstacles.push(island);

        for (const side of [-1, 1]) {
            town.fuelBays.push({ x: island.x, y: side < 0 ? island.y - 14 : island.y + island.h, w: island.w, h: 14 });
        }
    }

    for (const [lx, ly] of [[2.5, 1.5], [4.5, 1.5], [2.5, 4.5], [4.5, 4.5]]) {
        addLight(town, { x: x0 + lx * T, y: y0 + ly * T, radius: 60, colour: COLOURS.fuel, intensity: 1, glow: 2 });
    }

    addLight(town, { x: kiosk.signPos.x, y: kiosk.signPos.y, radius: 26, colour: kiosk.signColour, intensity: 0.8, glow: 6 });
}

function addParking(town, rng) {
    const zone = town.areas.find((a) => a.type === 'parking');

    for (let row = 1; row < zone.h; row++) {
        for (const column of [0, zone.w - 2]) {
            const stall = { x: (zone.x + column) * T, y: (zone.y + row) * T, w: 2 * T, h: T };
            town.props.stalls.push(stall);

            if (rng.chance(0.6)) {
                const car = {
                    x: stall.x + T,
                    y: stall.y + T / 2,
                    angle: column === 0 ? Math.PI : 0,
                    sprite: rng.int(0, 8),
                };
                town.props.parked.push(car);
                town.obstacles.push({ x: car.x - 7, y: car.y - 5, w: 14, h: 10 });
            }
        }
    }

    const lampX = (zone.x + zone.w / 2) * T;
    const lampY = (zone.y + zone.h / 2) * T;
    town.props.lamps.push({ x: lampX, y: lampY, headX: lampX, headY: lampY });
    addLight(town, { x: lampX, y: lampY, radius: 64, colour: [235, 240, 255], intensity: 0.8, glow: 3 });
    addLight(town, { x: zone.x * T + 6, y: zone.y * T + 6, radius: 18, colour: [255, 220, 60], intensity: 0.9, glow: 4 });
}

function addParkAndShrine(town, rng) {
    const park = town.areas.find((a) => a.type === 'park');

    for (let i = 0; i < 22; i++) {
        const x = (park.x + rng.range(1, park.w - 1)) * T;
        const y = (park.y + rng.range(1, park.h - 1)) * T;
        const onPath = Math.abs(x / T - (park.x + park.w / 2)) < 1.2 || Math.abs(y / T - (park.y + park.h / 2)) < 1.2;

        if (!onPath) {
            town.props.trees.push({ x, y, type: rng.chance(0.6) ? 'sakura' : 'green' });
        }
    }

    for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.25], [0.25, 0.5], [0.75, 0.5], [0.5, 0.75]]) {
        const x = (park.x + park.w * fx) * T;
        const y = (park.y + park.h * fy) * T;
        town.props.lamps.push({ x, y, headX: x, headY: y });
        addLight(town, { x, y, radius: 40, colour: [255, 226, 180], intensity: 0.7, glow: 3 });
    }

    const shrine = town.areas.find((a) => a.type === 'shrine');
    town.props.torii = { x: (shrine.x + shrine.w / 2) * T, y: (shrine.y + shrine.h) * T - 4 };

    for (const shift of [-2, 2]) {
        const x = (shrine.x + shrine.w / 2 + shift) * T;
        const y = (shrine.y + shrine.h - 1.5) * T;
        town.props.lanterns.push({ x, y, stone: true });
        addLight(town, { x, y, radius: 22, colour: [255, 190, 110], intensity: 0.75, glow: 2 });
    }

    // Trees along the hills at the edge of town.
    for (let i = 0; i < 260; i++) {
        const x = rng.range(0, town.width) * T;
        const y = rng.range(0, 117) * T;

        if (town.at(Math.floor(x / T), Math.floor(y / T)) === TILE.FOREST) {
            town.props.trees.push({ x, y, type: rng.chance(0.85) ? 'dark' : 'green' });
        }
    }
}
