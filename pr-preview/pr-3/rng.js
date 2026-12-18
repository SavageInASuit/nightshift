// Small seeded RNG (mulberry32) so the town looks the same on every visit.

export function createRng(seed) {
    let state = seed >>> 0;

    const next = () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    return {
        next,
        range: (min, max) => min + next() * (max - min),
        int: (min, max) => Math.floor(min + next() * (max - min + 1)),
        pick: (items) => items[Math.floor(next() * items.length)],
        chance: (probability) => next() < probability,
    };
}

export const random = createRng(Date.now());
