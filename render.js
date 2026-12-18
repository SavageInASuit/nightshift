import { CONFIG } from 'nightshift/config';
import {
    canvas, drawLamp, drawLampBase, drawCar, drawLantern, drawPole, drawRooftop, drawSign, drawTorii, drawVending, drawWire, recolour,
} from 'nightshift/art';
import { drawTile, roofTile, roofVent, SHEET_STEP, TILES } from 'nightshift/tiles';
import { TILE } from 'nightshift/town';

const T = CONFIG.tile;

const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263) >>> 0;
    h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;

    return h;
};

const pickVariant = (variants, x, y) => variants[hash(x, y) % variants.length];

/** Draws the town (baked once) and everything that moves on top of it. */
export class WorldRenderer {
    constructor(town, sheet, carSheet) {
        this.town = town;
        this.sheet = sheet;
        this.carSheet = carSheet;
        this.trees = {
            green: this.tileCanvas(TILES.trees.green),
            dark: this.tileCanvas(TILES.trees.dark),
            sakura: recolour(sheet, TILES.trees.green[0] * SHEET_STEP, TILES.trees.green[1] * SHEET_STEP, (r, g, b) => {
                if (g <= r + 8) {
                    return [r, g, b];
                }

                const light = (r + g + b) / 3;

                return [Math.min(255, light * 1.2 + 95), Math.min(255, light * 0.7 + 50), Math.min(255, light * 0.85 + 70)];
            }),
        };
        this.playerSprites = {
            normal: drawCar(CONFIG.car.colour),
            braking: drawCar(CONFIG.car.colour, { braking: true }),
        };
        this.liveries = new Map();
        this.baked = this.bake();
        this.overhead = this.bakeOverhead();
    }

    tileCanvas([column, row]) {
        const { element, ctx } = canvas(16, 16);
        drawTile(ctx, this.sheet, [column, row], 0, 0);

        return element;
    }

    bake() {
        const town = this.town;
        const { element, ctx } = canvas(town.width * T, town.height * T);

        this.bakeGround(ctx);
        this.bakeRoadMarkings(ctx);
        this.bakeAreas(ctx);
        this.bakeBuildings(ctx);
        this.bakeProps(ctx);

        return element;
    }

    bakeGround(ctx) {
        const { town, sheet } = this;

        for (let y = 0; y < town.height; y++) {
            for (let x = 0; x < town.width; x++) {
                const type = town.at(x, y);
                const px = x * T;
                const py = y * T;

                switch (type) {
                    case TILE.ROAD:
                        drawTile(ctx, sheet, TILES.asphalt, px, py);
                        break;
                    case TILE.SIDEWALK:
                        drawTile(ctx, sheet, pickVariant(TILES.pavement, x, y), px, py);
                        break;
                    case TILE.PARK:
                    case TILE.FOREST:
                        drawTile(ctx, sheet, pickVariant(TILES.grass, x, y), px, py);
                        break;
                    case TILE.WATER: {
                        // Night sea drawn in code: deep blue with a few ripple glints.
                        const depth = Math.min(1, (y - 118) / 8);
                        ctx.fillStyle = `rgb(${Math.round(38 - depth * 14)}, ${Math.round(78 - depth * 26)}, ${Math.round(112 - depth * 30)})`;
                        ctx.fillRect(px, py, T, T);
                        const h = hash(x, y);
                        ctx.fillStyle = 'rgba(160, 200, 230, 0.35)';
                        ctx.fillRect(px + (h % 11), py + ((h >> 4) % 14), 3 + ((h >> 8) % 3), 1);

                        if (h % 3 === 0) {
                            ctx.fillRect(px + ((h >> 12) % 12), py + ((h >> 16) % 14), 2, 1);
                        }

                        if (y === 118) {
                            ctx.fillStyle = 'rgba(200, 225, 240, 0.4)';
                            ctx.fillRect(px, py, T, 1);
                        }

                        break;
                    }
                    case TILE.SEAWALL:
                        drawTile(ctx, sheet, TILES.concreteDark, px, py);
                        ctx.fillStyle = '#9aa0a8';
                        ctx.fillRect(px, py + 12, T, 2);
                        break;
                    case TILE.PLAZA:
                        drawTile(ctx, sheet, TILES.concrete, px, py);
                        break;
                    case TILE.SHRINE:
                        drawTile(ctx, sheet, TILES.gravel, px, py);
                        break;
                    default:
                        drawTile(ctx, sheet, TILES.concrete, px, py);
                }
            }
        }

        // The forest is darker grass.
        ctx.fillStyle = 'rgba(10, 30, 20, 0.35)';

        for (let y = 0; y < town.height; y++) {
            for (let x = 0; x < town.width; x++) {
                if (town.at(x, y) === TILE.FOREST) {
                    ctx.fillRect(x * T, y * T, T, T);
                }
            }
        }

        // Kerbs where pavement meets road.
        for (let y = 0; y < town.height; y++) {
            for (let x = 0; x < town.width; x++) {
                if (town.at(x, y) !== TILE.SIDEWALK) {
                    continue;
                }

                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    if (town.at(x + dx, y + dy) !== TILE.ROAD) {
                        continue;
                    }

                    const kx = dx > 0 ? x * T + T - 2 : dx < 0 ? x * T : x * T;
                    const ky = dy > 0 ? y * T + T - 2 : dy < 0 ? y * T : y * T;
                    ctx.fillStyle = '#d6d9de';
                    ctx.fillRect(kx, ky, dx ? 2 : T, dy ? 2 : T);
                    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
                    ctx.fillRect(dx > 0 ? kx + 2 : dx < 0 ? kx - 1 : kx, dy > 0 ? ky + 2 : dy < 0 ? ky - 1 : ky, dx ? 1 : T, dy ? 1 : T);
                }
            }
        }
    }

    bakeRoadMarkings(ctx) {
        const town = this.town;
        const white = '#e4e4de';
        const yellow = '#e3a72f';

        town.roads.forEach((road) => {
            const horizontal = road.axis === 'h';
            const length = horizontal ? road.w : road.h;
            const start = horizontal ? road.x : road.y;
            const across = horizontal ? road.y * T : road.x * T;
            const width = (horizontal ? road.h : road.w) * T;

            const line = (n, offset, thickness, colour, dashed) => {
                const along = n * T;

                for (let i = 0; i < T; i += dashed ? 8 : T) {
                    ctx.fillStyle = colour;

                    if (horizontal) {
                        ctx.fillRect(along + i, across + offset, dashed ? 5 : T, thickness);
                    } else {
                        ctx.fillRect(across + offset, along + i, thickness, dashed ? 5 : T);
                    }
                }
            };

            for (let n = start; n < start + length; n++) {
                const [tx, ty] = horizontal ? [n, road.y] : [road.x, n];
                const blocked = Array.from({ length: horizontal ? road.h : road.w }, (_, i) => (horizontal ? town.isIntersection(tx, ty + i) : town.isIntersection(tx + i, ty))).some(Boolean);

                if (blocked) {
                    continue;
                }

                if (road.kind === 'main') {
                    line(n, 1, 1, white, false);
                    line(n, width - 2, 1, white, false);
                    line(n, width / 2 - 1, 2, yellow, false);
                    line(n, T, 1, white, true);
                    line(n, width - T, 1, white, true);
                } else {
                    line(n, 2, 1, white, false);
                    line(n, width - 3, 1, white, false);
                }
            }

            if (road.kind !== 'main') {
                return;
            }

            // Zebra crossings either side of each junction.
            for (let n = start; n < start + length; n++) {
                const [tx, ty] = horizontal ? [n, road.y] : [road.x, n];
                const here = horizontal ? town.isIntersection(tx, ty + 1) : town.isIntersection(tx + 1, ty);
                const [px, py] = horizontal ? [n - 1, road.y] : [road.x, n - 1];
                const before = horizontal ? town.isIntersection(px, py + 1) : town.isIntersection(px + 1, py);

                if (here === before || n === start) {
                    continue;
                }

                const zebraAt = here ? n - 1 : n;
                ctx.fillStyle = 'rgba(232, 232, 226, 0.9)';

                for (let i = 2; i < width - 2; i += 4) {
                    if (horizontal) {
                        ctx.fillRect(zebraAt * T + 3, across + i, 10, 2);
                    } else {
                        ctx.fillRect(across + i, zebraAt * T + 3, 2, 10);
                    }
                }
            }
        });
    }

    bakeAreas(ctx) {
        const { town, sheet } = this;
        const park = town.areas.find((a) => a.type === 'park');
        const px = park.x * T;
        const py = park.y * T;

        // Gravel paths crossing the park, and a hedge around it.
        ctx.fillStyle = '#c9b48a';
        ctx.fillRect(px, py + (park.h / 2) * T - 10, park.w * T, 20);
        ctx.fillRect(px + (park.w / 2) * T - 10, py, 20, park.h * T);
        ctx.fillStyle = '#b29d73';
        ctx.fillRect(px, py + (park.h / 2) * T - 10, park.w * T, 1);
        ctx.fillRect(px + (park.w / 2) * T - 10, py, 1, park.h * T);
        ctx.strokeStyle = '#1f4a2a';
        ctx.lineWidth = 3;
        ctx.strokeRect(px + 1.5, py + 1.5, park.w * T - 3, park.h * T - 3);

        // Shrine: a small hall with a dark tiled roof.
        const shrine = town.areas.find((a) => a.type === 'shrine');
        const hall = { x: shrine.x + 3, y: shrine.y + 1, w: 3, h: 2 };
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(hall.x * T + 3, hall.y * T + 3, hall.w * T, hall.h * T);
        this.drawRoof(ctx, hall, 'dark');
        ctx.fillStyle = '#c9b48a';
        ctx.fillRect((shrine.x + shrine.w / 2) * T - 6, (hall.y + hall.h) * T, 12, (shrine.y + shrine.h - hall.y - hall.h) * T);

        // Fuel forecourt and coin parking.
        for (const stall of town.props.stalls) {
            ctx.strokeStyle = 'rgba(235, 235, 230, 0.8)';
            ctx.lineWidth = 1;
            ctx.strokeRect(stall.x + 0.5, stall.y + 0.5, stall.w - 1, stall.h);
        }

        const parking = town.areas.find((a) => a.type === 'parking');
        drawTile(ctx, sheet, TILES.parking, (parking.x + 3) * T, parking.y * T);
    }

    drawRoof(ctx, building, material) {
        const { sheet } = this;

        for (let y = building.y; y < building.y + building.h; y++) {
            for (let x = building.x; x < building.x + building.w; x++) {
                const tile = roofTile(
                    material,
                    y === building.y,
                    x === building.x + building.w - 1,
                    y === building.y + building.h - 1,
                    x === building.x,
                );
                drawTile(ctx, sheet, tile, x * T, y * T);
            }
        }
    }

    bakeBuildings(ctx) {
        const { town, sheet } = this;

        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';

        for (const building of town.buildings) {
            ctx.fillRect(building.x * T + 3, building.y * T + 3, building.w * T, building.h * T);
        }

        for (const building of town.buildings) {
            this.drawRoof(ctx, building, building.material);

            const vent = roofVent(building.material);

            if (vent && building.vents && building.w > 2 && building.h > 2) {
                drawTile(ctx, sheet, vent, (building.x + 1) * T, (building.y + 1) * T);
            }

            building.rooftop.forEach((item) => drawRooftop(ctx, item));

            if (building.awning && building.front) {
                this.drawAwning(ctx, building);
            }

            if (building.kind === 'restaurant' || building.kind === 'shop' || building.kind === 'konbini') {
                this.drawStorefrontFacade(ctx, building);
            }

            if (building.kind === 'restaurant' || building.kind === 'shop') {
                this.drawShopfront(ctx, building);
            }
        }

        for (const building of town.buildings) {
            if (building.sign && building.signPos) {
                const alongX = building.front === 'n' || building.front === 's';
                const maxWidth = (alongX ? building.w : building.h) * T + (alongX ? 0 : 24);
                drawSign(ctx, { x: building.signPos.x, y: building.signPos.y, text: building.sign, colour: building.signColour, maxWidth: Math.max(30, maxWidth) });
            }
        }
    }

    drawAwning(ctx, building) {
        const tiles = TILES.awning[building.awning];
        const alongX = building.front === 'n' || building.front === 's';
        const length = alongX ? building.w : building.h;

        for (let i = 0; i < length; i++) {
            const tile = i === 0 ? tiles[0] : i === length - 1 ? tiles[2] : tiles[1];
            const x = alongX ? building.x + i : building.front === 'e' ? building.x + building.w - 1 : building.x;
            const y = alongX ? (building.front === 's' ? building.y + building.h - 1 : building.y) : building.y + i;
            const rotation = { s: 0, n: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 }[building.front];

            ctx.save();
            ctx.translate(x * T + 8, y * T + 8);
            ctx.rotate(rotation);
            ctx.drawImage(this.sheet, tile[0] * SHEET_STEP, tile[1] * SHEET_STEP, 16, 16, -8, -8, 16, 16);
            ctx.restore();
        }
    }

    drawStorefrontFacade(ctx, building) {
        const alongX = building.front === 'n' || building.front === 's';
        const length = (alongX ? building.w : building.h) * T;
        const edge = alongX
            ? (building.front === 's' ? building.y + building.h : building.y) * T
            : (building.front === 'e' ? building.x + building.w : building.x) * T;
        const inward = building.front === 's' || building.front === 'e';
        const doorAlong = alongX ? building.door.x - building.x * T : building.door.y - building.y * T;
        const faceRect = (start, depth, width, height, colour) => {
            let x;
            let y;

            if (alongX) {
                x = building.x * T + start;
                y = inward ? edge - depth - height : edge + depth;
            } else {
                x = inward ? edge - depth - height : edge + depth;
                y = building.y * T + start;
                [width, height] = [height, width];
            }

            ctx.fillStyle = colour;
            ctx.fillRect(x, y, width, height);
        };

        const depth = 7;
        const margin = 2;
        const doorWidth = 6;
        const doorLeft = Math.max(margin, Math.min(length - margin - doorWidth, doorAlong - doorWidth / 2));
        const doorRight = doorLeft + doorWidth;

        faceRect(margin, 0, length - margin * 2, depth, '#403b3a');
        faceRect(margin, 0, length - margin * 2, 1, '#a08a70');
        faceRect(margin, depth - 1, length - margin * 2, 1, '#211f24');

        for (const [start, end] of [[margin + 1, doorLeft - 1], [doorRight + 1, length - margin - 1]]) {
            const windowWidth = end - start;

            if (windowWidth < 3) {
                continue;
            }

            faceRect(start, 1, windowWidth, depth - 2, '#24404e');
            faceRect(start + 1, 2, Math.max(1, windowWidth - 2), 1, '#7ba4ad');
            faceRect(start, 1, 1, depth - 2, '#b39b7b');
            faceRect(end - 1, 1, 1, depth - 2, '#b39b7b');

            if (windowWidth > 8) {
                faceRect(start + Math.floor(windowWidth / 2), 1, 1, depth - 2, '#b39b7b');
            }
        }

        faceRect(doorLeft, 0, doorWidth, depth, '#211f24');
        faceRect(doorLeft + 1, 2, doorWidth - 2, 3, building.kind === 'konbini' ? '#86c9ce' : '#644b42');
        faceRect(doorRight - 2, 3, 1, 1, '#f4c578');
    }

    /** Produce crates or a noren curtain by the door. */
    drawShopfront(ctx, building) {
        const { door, outward } = building;
        const alongX = outward.y !== 0;

        if (building.kind === 'restaurant') {
            ctx.fillStyle = '#1e2c5a';

            for (let i = -2; i <= 2; i++) {
                const x = alongX ? door.x + i * 3 - 1 : door.x - (outward.x > 0 ? 3 : 0);
                const y = alongX ? door.y - (outward.y > 0 ? 3 : 0) : door.y + i * 3 - 1;
                ctx.fillRect(x, y, alongX ? 2 : 3, alongX ? 3 : 2);
            }

            return;
        }

        if (hash(building.x, building.y) % 3 === 0 && alongX) {
            const tile = pickVariant(TILES.produce, building.x, building.y);
            drawTile(ctx, this.sheet, tile, door.x + 4, door.y - (outward.y > 0 ? 14 : 2));
        }
    }

    bakeProps(ctx) {
        const { town } = this;
        const { props } = town;

        for (const island of props.pumps) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
            ctx.fillRect(island.x + 2, island.y + 2, island.w, island.h);
            ctx.fillStyle = '#c5c8cd';
            ctx.fillRect(island.x, island.y, island.w, island.h);

            for (let i = 0; i < 3; i++) {
                ctx.fillStyle = i === 1 ? '#e04030' : '#2f8ad8';
                ctx.fillRect(island.x + 6 + i * 14, island.y + 1, 6, 4);
            }
        }

        for (const car of props.parked) {
            this.drawSprite(ctx, this.carSheet, car.sprite * 10, 0, 10, 14, car.x, car.y, car.angle + Math.PI / 2);
        }

        props.vending.forEach((machine) => drawVending(ctx, machine));
        props.lanterns.forEach((lantern) => drawLantern(ctx, lantern));

        if (props.torii) {
            drawTorii(ctx, props.torii);
        }

        props.lamps.forEach((lamp) => drawLampBase(ctx, lamp));
    }

    /** Things taller than a car (tree canopies, lamp heads, poles, wires), drawn after the car. */
    bakeOverhead() {
        const { town } = this;
        const { props } = town;
        const { element, ctx } = canvas(town.width * T, town.height * T);

        for (const tree of props.trees) {
            ctx.drawImage(this.trees[tree.type], Math.round(tree.x - 8), Math.round(tree.y - 10));
        }

        props.poles.forEach((pole) => drawPole(ctx, pole));
        props.lamps.forEach((lamp) => drawLamp(ctx, lamp));
        props.drops.forEach(([from, to]) => drawWire(ctx, from, to, { strands: [0], colour: 'rgba(20, 20, 26, 0.45)' }));
        props.wires.forEach(([from, to]) => drawWire(ctx, from, to));

        return element;
    }

    drawSprite(ctx, image, sx, sy, sw, sh, x, y, angle) {
        ctx.save();
        ctx.translate(Math.round(x), Math.round(y));
        ctx.rotate(angle);
        ctx.drawImage(image, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);
        ctx.restore();
    }

    drawWorld(ctx, camera) {
        ctx.drawImage(this.baked, camera.x, camera.y, camera.width, camera.height, 0, 0, camera.width, camera.height);
    }

    drawOverhead(ctx, camera) {
        ctx.drawImage(this.overhead, camera.x, camera.y, camera.width, camera.height, 0, 0, camera.width, camera.height);
    }

    drawPlayer(ctx, camera, car) {
        this.drawCarSprite(ctx, camera, car, this.playerSprites);
    }

    /** Traffic on screen. Each livery's sprites are drawn once and reused. */
    drawTraffic(ctx, camera, cars) {
        for (const npc of cars) {
            const { car, livery } = npc;

            if (car.x < camera.x - 12 || car.y < camera.y - 12 || car.x > camera.x + camera.width + 12 || car.y > camera.y + camera.height + 12) {
                continue;
            }

            if (!this.liveries.has(livery.key)) {
                const options = { trim: livery.trim, roofSign: livery.taxi };
                this.liveries.set(livery.key, { normal: drawCar(livery.colour, options), braking: drawCar(livery.colour, { ...options, braking: true }) });
            }

            this.drawCarSprite(ctx, camera, car, this.liveries.get(livery.key));
        }
    }

    drawCarSprite(ctx, camera, car, sprites) {
        const sprite = car.isBraking ? sprites.braking : sprites.normal;
        ctx.save();
        ctx.translate(Math.round(car.x - camera.x), Math.round(car.y - camera.y));
        ctx.rotate(car.angle);
        ctx.drawImage(sprite, -9, -5);
        ctx.restore();
    }

    /** Pulsing outline for the current pickup or drop-off bay, plus the stop progress ring. */
    drawBay(ctx, camera, bay, colour, time, progress) {
        const pulse = 0.55 + 0.45 * Math.sin(time * 5);
        const x = Math.round(bay.x - camera.x);
        const y = Math.round(bay.y - camera.y);
        ctx.fillStyle = `rgba(${colour.join(',')}, ${0.12 + pulse * 0.12})`;
        ctx.fillRect(x, y, Math.round(bay.w), Math.round(bay.h));
        ctx.strokeStyle = `rgba(${colour.join(',')}, ${0.5 + pulse * 0.5})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 2]);
        ctx.lineDashOffset = -time * 8;
        ctx.strokeRect(x + 0.5, y + 0.5, Math.round(bay.w) - 1, Math.round(bay.h) - 1);
        ctx.setLineDash([]);

        if (progress > 0) {
            const cx = x + bay.w / 2;
            const cy = y + bay.h / 2;
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(cx, cy, 9, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = `rgb(${colour.join(',')})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(cx, cy, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
            ctx.stroke();
        }
    }
}
