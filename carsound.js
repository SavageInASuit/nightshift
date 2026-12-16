import { CONFIG } from 'nightshift/config';
import { blip, filter, gain, glide, loop, oscillator, softClip } from 'nightshift/synth';

const clamp01 = (value) => Math.max(0, Math.min(1, value));

/**
 * The player's car: an engine built from oscillators tuned to a made-up
 * five-speed gearbox, road roar, tyre squeal and wall hits. It only reads the
 * car's state, so AI cars could get one each later.
 */
export class CarSound {
    constructor(context, destination, noise) {
        this.context = context;
        this.destination = destination;
        this.noise = noise;
        this.gear = 1;
        this.rpm = CONFIG.audio.engine.idleRpm;
        this.load = 0;
        this.shifting = 0;

        // Engine: oscillators at the firing frequency, half and double it, roughened
        // by a waveshaper and muffled by a lowpass that opens up with the throttle.
        this.engine = gain(context, 0, destination);
        this.tone = filter(context, 'lowpass', 600, 1.2, this.engine);
        const shaper = context.createWaveShaper();
        shaper.curve = softClip(2.5);
        shaper.oversample = '2x';
        shaper.connect(this.tone);
        const mix = gain(context, 0.3, shaper);
        this.firing = oscillator(context, 'sawtooth', 30, mix);
        this.rumble = oscillator(context, 'square', 15, gain(context, 0.6, mix));
        this.whine = oscillator(context, 'sawtooth', 60, gain(context, 0.1, mix));
        this.whine.detune.value = 8;

        // Intake rasp: noise around a harmonic of the firing frequency.
        this.raspLevel = gain(context, 0, this.engine);
        this.rasp = filter(context, 'bandpass', 300, 1.5, this.raspLevel);
        loop(context, noise.white, this.rasp);

        // Tyres rolling on tarmac, rising with speed.
        this.roadLevel = gain(context, 0, destination);
        loop(context, noise.brown, filter(context, 'lowpass', 500, 0.5, this.roadLevel));

        // Squeal: a hiss plus a wobbling tone.
        this.tyreLevel = gain(context, 0, destination);
        loop(context, noise.white, filter(context, 'bandpass', 1400, 4, gain(context, 0.6, this.tyreLevel)));
        this.squeal = oscillator(context, 'triangle', 850, gain(context, 0.35, this.tyreLevel));
        oscillator(context, 'sine', 9, gain(context, 18, this.squeal.frequency));
    }

    update(dt, game) {
        const spec = CONFIG.audio.engine;
        const { context } = this;
        const { car } = game;
        const controls = car.controls;
        const throttle = game.mode === 'driving' ? controls.throttle : 0;
        const forward = car.forwardSpeed;
        const speed = Math.abs(forward);

        this.shifting = Math.max(0, this.shifting - dt);
        let target = this.gearboxRpm(game, forward, throttle);

        if (this.shifting > 0) {
            target *= 0.9;
        }

        // Bounce off the rev limiter.
        if (throttle && target >= spec.redline) {
            target = spec.redline - (Math.random() < 0.5 ? 500 : 0);
        }

        target = Math.max(spec.idleRpm, Math.min(spec.redline, target));
        const rate = target > this.rpm ? spec.revUp : spec.revDown;
        this.rpm += (target - this.rpm) * Math.min(1, dt * rate);

        let load = this.shifting > 0 ? 0 : throttle;

        // Out of fuel: the engine coughs.
        if (game.fuel <= 0 && Math.random() < 0.35) {
            load = 0;
            this.rpm *= 0.97;
        }

        this.load += (load - this.load) * Math.min(1, dt * 10);

        // A four-cylinder four-stroke fires twice per revolution.
        const firing = (this.rpm / 30) * spec.pitch;
        const revs = (this.rpm - spec.idleRpm) / (spec.redline - spec.idleRpm);
        glide(context, this.firing.frequency, firing, 0.02);
        glide(context, this.rumble.frequency, firing / 2, 0.02);
        glide(context, this.whine.frequency, firing * 2, 0.02);
        glide(context, this.rasp.frequency, firing * 2.5, 0.02);
        glide(context, this.tone.frequency, spec.tone.base + revs * spec.tone.revs + this.load * spec.tone.throttle, 0.03);
        glide(context, this.engine.gain, spec.volume * (0.35 + 0.35 * this.load + 0.3 * revs), 0.03);
        glide(context, this.raspLevel.gain, 0.15 * this.load * (0.3 + revs), 0.03);

        const speedShare = clamp01(speed / CONFIG.car.topSpeed);
        glide(context, this.roadLevel.gain, CONFIG.audio.road.volume * speedShare ** 1.5, 0.05);

        this.updateTyres(car, speed);
        this.updateImpacts(game);
    }

    /** Picks a gear for the speed and returns the revs the engine wants. */
    gearboxRpm(game, forward, throttle) {
        const spec = CONFIG.audio.engine;
        const speed = Math.abs(forward);
        const tops = spec.gearRatios.map((ratio) => ratio * game.car.spec.topSpeed);

        if (forward < -3) {
            this.gear = 0;

            return spec.idleRpm + (speed / CONFIG.car.reverseTopSpeed) * spec.redline * 0.55;
        }

        this.gear = Math.max(1, this.gear);
        const rpmIn = (gear) => (spec.redline * speed) / tops[gear - 1];
        const shiftRpm = spec.shiftRpm[game.driveMode] ?? spec.redline * 0.75;

        if (this.gear < tops.length && ((throttle && rpmIn(this.gear) > shiftRpm) || rpmIn(this.gear) > spec.redline * 0.97)) {
            this.gear++;
            this.shifting = spec.shiftTime;
        }

        // Only drop a gear if the lower one wouldn't immediately want to shift back up.
        while (this.gear > 1 && rpmIn(this.gear) < spec.downshiftRpm && rpmIn(this.gear - 1) < shiftRpm * 0.85) {
            this.gear--;
        }

        let target = rpmIn(this.gear);

        // Clutch slipping as you pull away in first.
        if (this.gear === 1) {
            target = Math.max(target, spec.idleRpm + throttle * spec.launchRpm);
        }

        // Rear wheels spinning up in a drift.
        if (game.car.drifting && throttle) {
            target += spec.driftRpm;
        }

        return target;
    }

    updateTyres(car, speed) {
        const spec = CONFIG.audio.tyres;
        const sliding = clamp01((car.slip - spec.squealFrom) / (spec.squealFull - spec.squealFrom));
        const locking = car.isBraking && speed > 70 ? car.controls.brake * clamp01((speed - 70) / 100) * 0.6 : 0;
        const handbrake = car.controls.handbrake && speed > 20 ? 0.5 * clamp01(speed / 120) : 0;
        const level = Math.max(sliding, locking, handbrake) * clamp01(speed / 40);

        glide(this.context, this.tyreLevel.gain, spec.volume * level, 0.05);
        glide(this.context, this.squeal.frequency, 760 + level * 280, 0.08);
    }

    updateImpacts(game) {
        const spec = CONFIG.audio.impact;
        const hit = game.impact;
        game.impact = 0;

        if (hit < spec.from) {
            return;
        }

        const strength = clamp01((hit - spec.from) / (spec.full - spec.from));
        const volume = spec.volume * (0.25 + 0.75 * strength);
        blip(this.context, this.destination, { noise: this.noise.white, filterFrequency: 300 + strength * 900, volume, decay: 0.15 + 0.2 * strength });
        blip(this.context, this.destination, { frequency: 90, to: 40, volume: volume * 0.8, decay: 0.25 });

        // Something rattles in the boot on a big one.
        if (strength > 0.5) {
            blip(this.context, this.destination, { noise: this.noise.white, filterType: 'bandpass', filterFrequency: 3200, q: 3, volume: volume * 0.3, decay: 0.3, at: this.context.currentTime + 0.04 });
        }
    }
}
