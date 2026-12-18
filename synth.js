// Building blocks for sounds made in code with the Web Audio API. Nothing here
// knows about the game; carsound.js and ambience.js put them together.

/** Seconds of looping noise. Brown noise is white noise integrated, so it rumbles. */
export function noiseBuffer(context, colour = 'white', seconds = 2) {
    const length = Math.floor(context.sampleRate * seconds);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;

    for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;

        if (colour === 'brown') {
            brown = (brown + white * 0.02) / 1.02;
            data[i] = brown * 3.5;
        } else {
            data[i] = white;
        }
    }

    return buffer;
}

/** Starts a buffer looping forever and returns the source. */
export function loop(context, buffer, destination) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    // Start somewhere random so layered copies of the same noise don't line up.
    source.start(0, Math.random() * buffer.duration);
    source.connect(destination);

    return source;
}

export function oscillator(context, type, frequency, destination) {
    const node = context.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.connect(destination);
    node.start();

    return node;
}

export function gain(context, value, destination) {
    const node = context.createGain();
    node.gain.value = value;

    if (destination) {
        node.connect(destination);
    }

    return node;
}

export function filter(context, type, frequency, q, destination) {
    const node = context.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;

    if (destination) {
        node.connect(destination);
    }

    return node;
}

/** Glides a parameter towards a value. `time` is roughly how long it takes to get two-thirds of the way. */
export function glide(context, param, value, time = 0.04) {
    param.setTargetAtTime(value, context.currentTime, time);
}

/** A 0–1 square wave at `rate` Hz, for switching another sound on and off (a cricket's trill). */
export function pulse(context, rate, destinationParam) {
    const offset = context.createConstantSource();
    offset.offset.value = 0.5;
    offset.connect(destinationParam);
    offset.start();

    const swing = gain(context, 0.5, null);
    swing.connect(destinationParam);
    const wave = oscillator(context, 'square', rate, swing);

    return { offset, wave };
}

/** A soft-clipping curve for a WaveShaper. Higher `amount` = grittier. */
export function softClip(amount, samples = 1024) {
    const curve = new Float32Array(samples);

    for (let i = 0; i < samples; i++) {
        const x = (i / (samples - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }

    return curve;
}

/**
 * A short sound fired once: an oscillator or noise through a filter, with a
 * quick attack and an exponential decay. Cleans itself up when finished.
 *
 * @param {{type?: string, frequency?: number, to?: number, noise?: AudioBuffer, filterType?: string, filterFrequency?: number, q?: number, volume: number, attack?: number, decay: number, at?: number}} options
 */
export function blip(context, destination, options) {
    const { type = 'sine', frequency = 440, to = null, noise = null, filterType = 'lowpass', filterFrequency = 20000, q = 0.7, volume, attack = 0.005, decay } = options;
    const start = options.at ?? context.currentTime;
    const end = start + attack + decay;
    const envelope = gain(context, 0, destination);
    const shape = filter(context, filterType, filterFrequency, q, envelope);
    let source;

    if (noise) {
        source = context.createBufferSource();
        source.buffer = noise;
        source.connect(shape);
        source.start(start, Math.random() * Math.max(0, noise.duration - attack - decay - 0.1));
    } else {
        source = context.createOscillator();
        source.type = type;
        source.frequency.setValueAtTime(frequency, start);

        if (to) {
            source.frequency.exponentialRampToValueAtTime(to, end);
        }

        source.connect(shape);
        source.start(start);
    }

    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(volume, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    source.stop(end + 0.05);
    source.onended = () => envelope.disconnect();
}

/** A sound placed in the world: volume falls off with distance from the listener and it pans left/right. */
export class Spot {
    constructor(context, destination, range) {
        this.range = range;
        this.panner = context.createStereoPanner();
        this.panner.connect(destination);
        this.input = gain(context, 0, this.panner);
        this.context = context;
    }

    /** `level` is the sound's own loudness before distance. */
    place(listener, x, y, level = 1) {
        const dx = x - listener.x;
        const dy = y - listener.y;
        const distance = Math.hypot(dx, dy);
        const falloff = Math.max(0, 1 - distance / this.range) ** 2;
        glide(this.context, this.input.gain, level * falloff, 0.1);
        glide(this.context, this.panner.pan, Math.max(-1, Math.min(1, dx / (this.range * 0.6))), 0.1);
    }
}
