import { byHour } from 'nightshift/clock';
import { CONFIG } from 'nightshift/config';
import { createRng } from 'nightshift/rng';
import { Spot, blip, filter, gain, glide, loop, oscillator, pulse } from 'nightshift/synth';
import { TILE } from 'nightshift/town';

const T = CONFIG.tile;
const NATURE = new Set([TILE.PARK, TILE.FOREST, TILE.SHRINE]);
const SEA = new Set([TILE.WATER, TILE.SEAWALL]);

// How busy the roads sound through the night (hours run 18–30).
const TRAFFIC = [[18, 1], [22, 0.9], [25, 0.3], [27.5, 0.15], [29, 0.4], [30, 0.6]];
// Seconds between distant cars passing.
const PASSING_GAP = [[18, 5], [22, 8], [25, 22], [27.5, 40], [29, 15], [30, 8]];

/**
 * The town at night: a bed of traffic, wind, sea and crickets that follows
 * where you are and the time, plus sounds tied to places (vending machines,
 * konbini doors, the level crossing by the station) and birds at dawn.
 */
export class Ambience {
    constructor(context, destination, noise, town) {
        const levels = CONFIG.audio.background;
        this.context = context;
        this.destination = destination;
        this.noise = noise;
        this.town = town;
        this.rng = createRng(Date.now());
        this.around = { nature: 0, sea: 0, main: 0 };
        this.sampleIn = 0;
        this.nearestVending = null;
        this.nearestKonbini = null;
        this.chimed = null;
        this.passingIn = 3;
        this.trainIn = this.rng.range(20, 50);
        this.birdIn = 0;
        this.konbinis = town.buildings.filter((b) => b.kind === 'konbini' && b.door);
        this.stationDoor = town.buildings.find((b) => b.kind === 'station')?.door ?? null;

        // Distant traffic: a low rumble.
        this.traffic = gain(context, 0, destination);
        loop(context, noise.brown, filter(context, 'lowpass', 260, 0.5, this.traffic));

        // Wind, its pitch drifting slowly.
        this.wind = gain(context, 0, destination);
        const windFilter = filter(context, 'bandpass', 500, 0.8, this.wind);
        loop(context, noise.white, windFilter);
        oscillator(context, 'sine', 0.07, gain(context, 250, windFilter.frequency));

        // Waves on the sea wall: swelling lowpassed noise.
        this.sea = gain(context, 0, destination);
        const swell = gain(context, 0.6, this.sea);
        oscillator(context, 'sine', 0.11, gain(context, 0.4, swell.gain));
        loop(context, noise.brown, filter(context, 'lowpass', 800, 0.5, swell));

        // Crickets: high tones gated by a fast trill and a slower chirp rhythm.
        this.crickets = gain(context, 0, destination);

        for (const [pitch, trill, chirp, pan] of [[4300, 28, 1.3, -0.6], [4700, 34, 0.9, 0.5], [3900, 22, 0.6, 0.1]]) {
            const panner = context.createStereoPanner();
            panner.pan.value = pan;
            panner.connect(this.crickets);
            const chirpGate = gain(context, 0, panner);
            pulse(context, chirp, chirpGate.gain);
            const trillGate = gain(context, 0, chirpGate);
            pulse(context, trill, trillGate.gain);
            oscillator(context, 'sine', pitch, trillGate);
        }

        // Vending machine: a mains hum and a compressor buzz.
        this.vending = new Spot(context, destination, 70);
        const vendingHum = gain(context, levels.vending, this.vending.input);
        oscillator(context, 'sine', 100, gain(context, 0.5, vendingHum));
        oscillator(context, 'sine', 200, gain(context, 0.2, vendingHum));
        oscillator(context, 'sawtooth', 50, filter(context, 'lowpass', 180, 1, gain(context, 0.3, vendingHum)));

        // Konbini: fridges and air con. The door chime goes through the same spot.
        this.konbini = new Spot(context, destination, 120);
        const konbiniHum = gain(context, levels.konbini, this.konbini.input);
        oscillator(context, 'sine', 60, gain(context, 0.4, konbiniHum));
        loop(context, noise.white, filter(context, 'bandpass', 1800, 0.6, gain(context, 0.15, konbiniHum)));

        // Level crossing and trains at Minato Station, heard from a long way off.
        this.station = new Spot(context, destination, 700);
        this.trainLevel = gain(context, 0, this.station.input);
        loop(context, noise.brown, filter(context, 'lowpass', 180, 0.7, this.trainLevel));
    }

    update(dt, game) {
        const { context } = this;
        const levels = CONFIG.audio.background;
        const { car, clock } = game;
        const listener = { x: car.x, y: car.y };
        const hours = clock.hours;
        const { darkness } = clock.ambient();

        this.sampleIn -= dt;

        if (this.sampleIn <= 0) {
            this.sampleSurroundings(listener);
            this.sampleIn = 0.5;
        }

        const { nature, sea, main } = this.around;
        glide(context, this.traffic.gain, levels.traffic * byHour(TRAFFIC, hours) * (0.4 + 0.6 * main), 1.5);
        glide(context, this.wind.gain, levels.wind * (0.5 + nature), 1.5);
        glide(context, this.sea.gain, levels.sea * sea, 1.5);
        glide(context, this.crickets.gain, levels.crickets * darkness * (0.25 + 0.75 * nature), 2);

        if (this.nearestVending) {
            this.vending.place(listener, this.nearestVending.x, this.nearestVending.y);
        }

        if (this.nearestKonbini) {
            const { door } = this.nearestKonbini;
            this.konbini.place(listener, door.x, door.y);
            this.updateChime(car, door);
        }

        if (this.stationDoor) {
            this.station.place(listener, this.stationDoor.x, this.stationDoor.y);
        }

        if (game.mode !== 'driving') {
            return;
        }

        this.passingIn -= dt;

        if (this.passingIn <= 0) {
            this.passingCar(levels.passingCar * (0.3 + 0.7 * main));
            // Real traffic nearby stands in for the distant cars.
            const gap = byHour(PASSING_GAP, hours) * (1 + (game.traffic?.near(car.x, car.y, 300) ?? 0));
            this.passingIn = this.rng.range(gap * 0.6, gap * 1.4);
        }

        this.trainIn -= dt;

        if (this.trainIn <= 0) {
            this.train();
            this.trainIn = this.rng.range(...levels.trainEvery);
        }

        this.updateBirds(dt, hours);
    }

    /** Looks at the tiles around the car: how much is greenery, sea and main road. */
    sampleSurroundings(listener) {
        const { town } = this;
        const cx = Math.floor(listener.x / T);
        const cy = Math.floor(listener.y / T);
        let samples = 0;
        let nature = 0;
        let sea = 0;
        let main = 0;

        for (let dy = -12; dy <= 12; dy += 2) {
            for (let dx = -12; dx <= 12; dx += 2) {
                const tile = town.at(cx + dx, cy + dy);
                const road = town.roadAt(cx + dx, cy + dy);
                const roadIndex = road.h >= 0 ? road.h : road.v;
                samples++;
                nature += NATURE.has(tile) ? 1 : 0;
                sea += SEA.has(tile) ? 1 : 0;
                main += roadIndex >= 0 && town.roads[roadIndex].kind === 'main' ? 1 : 0;
            }
        }

        this.around = {
            nature: Math.min(1, (nature / samples) * 2.5),
            sea: Math.min(1, (sea / samples) * 4),
            main: Math.min(1, (main / samples) * 5),
        };

        const nearest = (points) => points.reduce((best, point) => {
            const distance = Math.hypot(point.x - listener.x, point.y - listener.y);

            return distance < best.distance ? { point, distance } : best;
        }, { point: null, distance: Infinity }).point;

        this.nearestVending = nearest(town.props.vending);
        this.nearestKonbini = nearest(this.konbinis.map((b) => ({ ...b.door, building: b })))?.building ?? null;
    }

    /** Pin-pon when you pull up outside a konbini. Once per visit. */
    updateChime(car, door) {
        const distance = Math.hypot(car.x - door.x, car.y - door.y);

        if (distance > 90) {
            this.chimed = null;

            return;
        }

        if (distance < 45 && car.speed < CONFIG.delivery.stopSpeed && this.chimed !== this.nearestKonbini) {
            this.chimed = this.nearestKonbini;
            const at = this.context.currentTime + 0.3;
            const volume = CONFIG.audio.background.chime;

            [[1318.5, 0], [1046.5, 0.38]].forEach(([frequency, delay]) => {
                blip(this.context, this.konbini.input, { frequency, volume, decay: 0.9, at: at + delay });
                blip(this.context, this.konbini.input, { type: 'triangle', frequency: frequency * 2, volume: volume * 0.15, decay: 0.4, at: at + delay });
            });
        }
    }

    /** A car going by a street or two away: a swell of filtered noise sweeping across. */
    passingCar(volume) {
        const { context } = this;
        const now = context.currentTime;
        const duration = this.rng.range(3, 5);
        const direction = this.rng.chance(0.5) ? 1 : -1;
        const panner = context.createStereoPanner();
        panner.connect(this.destination);
        panner.pan.setValueAtTime(-0.8 * direction, now);
        panner.pan.linearRampToValueAtTime(0.8 * direction, now + duration);
        const envelope = gain(context, 0, panner);
        envelope.gain.setValueAtTime(0, now);
        envelope.gain.linearRampToValueAtTime(volume, now + duration / 2);
        envelope.gain.linearRampToValueAtTime(0, now + duration);
        const sweep = filter(context, 'bandpass', 300, 1.2, envelope);
        sweep.frequency.setValueAtTime(300, now);
        sweep.frequency.linearRampToValueAtTime(700, now + duration / 2);
        sweep.frequency.linearRampToValueAtTime(260, now + duration);
        const source = context.createBufferSource();
        source.buffer = this.noise.brown;
        source.connect(sweep);
        source.start(now, this.rng.range(0, 1));
        source.stop(now + duration + 0.1);
        source.onended = () => panner.disconnect();
    }

    /** The crossing bell rings, then a train rumbles through with its wheels clacking over the joints. */
    train() {
        const { context } = this;
        const levels = CONFIG.audio.background;
        const now = context.currentTime;
        const bellFor = 11;

        for (let t = 0; t < bellFor; t += 0.43) {
            blip(context, this.station.input, { frequency: 980, volume: levels.crossing, decay: 0.3, at: now + t });
            blip(context, this.station.input, { frequency: 2650, volume: levels.crossing * 0.3, decay: 0.15, at: now + t });
        }

        const arrive = now + 3;
        const pass = 7;
        this.trainLevel.gain.setValueAtTime(0, arrive);
        this.trainLevel.gain.linearRampToValueAtTime(levels.train, arrive + 1.5);
        this.trainLevel.gain.setValueAtTime(levels.train, arrive + pass - 1.5);
        this.trainLevel.gain.linearRampToValueAtTime(0, arrive + pass);

        // Each carriage: two bogies, each a pair of clacks.
        for (let t = 0.6; t < pass - 0.8; t += 1.1) {
            for (const offset of [0, 0.12, 0.7, 0.82]) {
                blip(context, this.station.input, { noise: this.noise.white, filterFrequency: 500, volume: levels.train * 0.5, decay: 0.08, at: arrive + t + offset });
            }
        }
    }

    /** Crows from about 04:45, then sparrows as it gets light. */
    updateBirds(dt, hours) {
        if (hours < 28.75) {
            return;
        }

        this.birdIn -= dt;

        if (this.birdIn > 0) {
            return;
        }

        const { context, rng } = this;
        const volume = CONFIG.audio.background.birds;
        const panner = context.createStereoPanner();
        panner.pan.value = rng.range(-0.9, 0.9);
        panner.connect(this.destination);
        const now = context.currentTime;

        if (hours < 29.2 || rng.chance(0.3)) {
            const caws = rng.int(2, 4);

            for (let i = 0; i < caws; i++) {
                blip(context, panner, { type: 'sawtooth', frequency: 640, to: 420, filterType: 'bandpass', filterFrequency: 1100, q: 3, volume, attack: 0.02, decay: 0.25, at: now + i * 0.4 });
            }
        } else {
            const chirps = rng.int(3, 6);

            for (let i = 0; i < chirps; i++) {
                blip(context, panner, { frequency: rng.range(3800, 4600), to: rng.range(2800, 3300), volume: volume * 0.6, decay: 0.06, at: now + i * rng.range(0.09, 0.16) });
            }
        }

        setTimeout(() => panner.disconnect(), 3000);
        this.birdIn = rng.range(2, 7);
    }
}
