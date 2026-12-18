import { SoundSystem } from 'nightshift/audio';
import { CONFIG } from 'nightshift/config';
import { Game } from 'nightshift/game';
import { Hud } from 'nightshift/hud';
import { input } from 'nightshift/input';
import { Lighting } from 'nightshift/lighting';
import { Phone } from 'nightshift/phone';
import { mountTouch } from 'nightshift/touch';
import { WorldRenderer } from 'nightshift/render';
import { RouteFinder } from 'nightshift/route';
import { loadImage } from 'nightshift/tiles';
import { buildTown } from 'nightshift/town';

const STEP = 1 / 120;
const BAY_COLOURS = { pickup: [255, 138, 76], deliver: [94, 240, 200] };

const screen = document.getElementById('game');
const ctx = screen.getContext('2d');
const camera = { x: 0, y: 0, width: 480, height: 270, smoothX: 0, smoothY: 0 };

function resize() {
    const scale = Math.max(1, Math.round(window.innerHeight / CONFIG.view.targetHeight));
    camera.width = Math.ceil(window.innerWidth / scale);
    camera.height = Math.ceil(window.innerHeight / scale);
    screen.width = camera.width;
    screen.height = camera.height;
    screen.style.width = `${camera.width * scale}px`;
    screen.style.height = `${camera.height * scale}px`;
    ctx.imageSmoothingEnabled = false;
}

function followCar(car, dt, town) {
    const lead = CONFIG.view.lookAhead;
    const targetX = car.x + car.vx * lead - camera.width / 2;
    const targetY = car.y + car.vy * lead - camera.height / 2;
    const blend = 1 - Math.exp(-CONFIG.view.cameraSmoothing * dt);
    camera.smoothX += (targetX - camera.smoothX) * blend;
    camera.smoothY += (targetY - camera.smoothY) * blend;
    const maxX = town.width * CONFIG.tile - camera.width;
    const maxY = town.height * CONFIG.tile - camera.height;
    camera.x = Math.round(Math.max(0, Math.min(maxX, camera.smoothX)));
    camera.y = Math.round(Math.max(0, Math.min(maxY, camera.smoothY)));
}

const TAXI_SIGN = [255, 225, 150];

/** Headlight, tail lights and a taxi's roof sign for traffic near the screen. One occluded cone each keeps it cheap. */
function trafficLights(drivers, lights) {
    const margin = 100;

    for (const { car, livery } of drivers) {
        if (car.x < camera.x - margin || car.y < camera.y - margin || car.x > camera.x + camera.width + margin || car.y > camera.y + camera.height + margin) {
            continue;
        }

        const fx = Math.cos(car.angle);
        const fy = Math.sin(car.angle);
        lights.push({ kind: 'cone', x: car.x + fx * 7, y: car.y + fy * 7, angle: car.angle, radius: 80, colour: [255, 236, 200], intensity: 0.55, occlude: true });

        for (const side of [-1, 1]) {
            lights.push({
                x: car.x - fx * 8 - fy * side * 3,
                y: car.y - fy * 8 + fx * side * 3,
                radius: car.isBraking ? 14 : 8,
                colour: [255, 40, 30],
                intensity: car.isBraking ? 0.85 : 0.45,
                glow: car.isBraking ? 3 : 1,
            });
        }

        if (livery.taxi) {
            lights.push({ x: car.x, y: car.y, radius: 10, colour: TAXI_SIGN, intensity: 0.6, glow: 2 });
        }
    }
}

/** Lights that move: headlights, tail lights and the active bay. */
function dynamicLights(game) {
    const { car } = game;
    const fx = Math.cos(car.angle);
    const fy = Math.sin(car.angle);
    const rx = -fy;
    const ry = fx;
    const lights = [];

    for (const side of [-1, 1]) {
        lights.push({
            kind: 'cone',
            x: car.x + fx * 7 + rx * side * 3,
            y: car.y + fy * 7 + ry * side * 3,
            angle: car.angle + side * 0.04,
            radius: 96,
            colour: [255, 236, 200],
            intensity: 0.7,
            occlude: true,
        });
        lights.push({
            x: car.x - fx * 8 + rx * side * 3,
            y: car.y - fy * 8 + ry * side * 3,
            radius: car.isBraking ? 16 : 9,
            colour: [255, 40, 30],
            intensity: car.isBraking ? 0.9 : 0.5,
            glow: car.isBraking ? 3 : 1,
        });
    }

    lights.push({ x: car.x + fx * 7, y: car.y + fy * 7, radius: 20, colour: [255, 240, 210], intensity: 0.5, occlude: true });
    trafficLights(game.traffic.drivers, lights);

    const target = game.deliveries.target;

    if (target) {
        lights.push({
            x: target.bay.x + target.bay.w / 2,
            y: target.bay.y + target.bay.h / 2,
            radius: 30 + Math.sin(game.time * 5) * 4,
            colour: BAY_COLOURS[game.deliveries.job.stage],
            intensity: 0.8,
            glow: 4,
        });
    }

    return lights;
}

async function boot() {
    resize();
    window.addEventListener('resize', resize);

    const [sheet, carSheet] = await Promise.all([
        loadImage('assets/city.png'),
        loadImage('assets/cars.png'),
        document.fonts.load('10px "DotGothic16"').catch(() => null),
    ]);

    const town = buildTown();
    const routes = new RouteFinder(town);
    const world = new WorldRenderer(town, sheet, carSheet);
    const lighting = new Lighting(town.lights, { isSolid: town.isSolid, tile: CONFIG.tile });
    const hud = new Hud(document.getElementById('hud'));
    const game = new Game(town, routes, hud);
    const phone = new Phone(document.getElementById('phone'), game);
    const sound = new SoundSystem(town);
    game.sound = sound;
    mountTouch(document.getElementById('hud'));
    game.phone = phone;
    window.nightShift = game;

    camera.smoothX = game.car.x - camera.width / 2;
    camera.smoothY = game.car.y - camera.height / 2;
    document.body.classList.add('ready');

    hud.showTitle(() => {
        sound.start();
        game.mode = 'driving';
        hud.toast(document.body.classList.contains('touch') ? 'Your first night. Tap <b>PHONE</b> for the DeliMaru app.' : 'Your first night. Press <b>E</b> for the DeliMaru app.');
    });

    let last = performance.now();
    let accumulator = 0;

    const frame = (now) => {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;

        if (game.mode === 'driving' && !phone.handleInput(input) && input.wasPressed('KeyQ')) {
            game.cycleDriveMode();
        }

        if (input.wasPressed('KeyM')) {
            hud.toast(sound.toggleMute() ? 'Sound off · <b>M</b>' : 'Sound on · <b>M</b>');
        }

        const controls = input.driving(game.car.angle);
        accumulator += dt;

        while (accumulator >= STEP) {
            game.step(STEP, controls);
            accumulator -= STEP;
        }

        input.endFrame();
        sound.update(dt, game);
        followCar(game.car, dt, town);

        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        world.drawWorld(ctx, camera);

        const job = game.deliveries.job;

        if (job) {
            world.drawBay(ctx, camera, game.deliveries.target.bay, BAY_COLOURS[job.stage], game.time, job.stopProgress);
        }

        world.drawTraffic(ctx, camera, game.traffic.drivers);
        world.drawPlayer(ctx, camera, game.car);
        world.drawOverhead(ctx, camera);
        lighting.render(ctx, camera, game.clock.ambient(), { hours: game.clock.hours, time: game.time, dynamic: dynamicLights(game) });

        hud.update(game);
        phone.update();
        requestAnimationFrame(frame);
    };

    requestAnimationFrame(frame);
}

boot();
