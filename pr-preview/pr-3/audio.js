import { Ambience } from 'nightshift/ambience';
import { CarSound } from 'nightshift/carsound';
import { CONFIG } from 'nightshift/config';
import { filter, gain, glide, noiseBuffer } from 'nightshift/synth';

const MUTE_KEY = 'nightshift.muted';

function readMuted() {
    try {
        return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
        return false;
    }
}

function writeMuted(muted) {
    try {
        localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
        // Private windows can refuse storage; muting still works for this visit.
    }
}

/**
 * The mixer. Nothing plays until start() is called from a key press, because
 * browsers block audio before then. Car sounds and ambience both go through
 * the "world" filter, which muffles them while the phone is up; music will get
 * its own channel that skips it.
 */
export class SoundSystem {
    constructor(town) {
        this.town = town;
        this.context = null;
        this.muted = readMuted();
    }

    start() {
        const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;

        if (this.context || !AudioContextClass) {
            return;
        }

        const context = new AudioContextClass();
        this.context = context;
        this.master = gain(context, this.muted ? 0 : CONFIG.audio.master, context.destination);

        // Gentle limiting so a wall hit on top of a drift doesn't clip.
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -10;
        limiter.ratio.value = 6;
        limiter.connect(this.master);

        this.world = filter(context, 'lowpass', 20000, 0.7, limiter);
        this.worldLevel = gain(context, 1, this.world);
        const effects = gain(context, CONFIG.audio.effects, this.worldLevel);
        const ambience = gain(context, CONFIG.audio.ambience, this.worldLevel);

        const noise = { white: noiseBuffer(context, 'white'), brown: noiseBuffer(context, 'brown', 4) };
        this.car = new CarSound(context, effects, noise);
        this.ambience = new Ambience(context, ambience, noise, this.town);

        document.addEventListener('visibilitychange', () => (document.hidden ? context.suspend() : context.resume()));
    }

    /** Returns whether sound is now muted. */
    toggleMute() {
        this.muted = !this.muted;
        writeMuted(this.muted);

        if (this.context) {
            glide(this.context, this.master.gain, this.muted ? 0 : CONFIG.audio.master, 0.05);
        }

        return this.muted;
    }

    update(dt, game) {
        if (!this.context) {
            return;
        }

        const raised = game.phone?.raised;
        const summary = game.mode === 'summary';
        glide(this.context, this.world.frequency, raised || summary ? CONFIG.audio.muffled : 20000, 0.15);
        glide(this.context, this.worldLevel.gain, summary ? 0.35 : raised ? 0.75 : 1, 0.3);

        this.car.update(dt, game);
        this.ambience.update(dt, game);
    }
}
