// Every tunable number lives here so playtesting changes are one-line edits.
// Distances are in world pixels (16px = 1 tile ≈ 3.5m) and times in real seconds
// unless a name says otherwise.

export const CONFIG = {
    tile: 16,
    metresPerTile: 3.5,

    view: {
        // Target internal height; width follows the window aspect ratio.
        targetHeight: 270,
        lookAhead: 0.35,
        cameraSmoothing: 6,
    },

    clock: {
        startHour: 18,
        endHour: 30, // 06:00 the next morning
        realSecondsPerGameHour: 50, // 18:00–06:00 takes 10 real minutes
    },

    car: {
        length: 16,
        width: 9,
        acceleration: 78,
        topSpeed: 165, // ≈130 km/h for the starter car
        reverseTopSpeed: 55,
        brake: 260,
        rollingDrag: 0.45,
        turnRate: 2.8, // rad/s at full lock
        turnSpeedRef: 60, // speed at which steering reaches full authority
        highSpeedTurnLoss: 0.4,
        grip: 7.5, // budget road tyres
        highSpeedGrip: 3.4, // grip when cornering hard at speed, lets the back step out
        highSpeedGripFrom: 0.6, // fraction of top speed
        handbrakeGrip: 1.4,
        handbrakeDrag: 0.9,
        handbrakeTurnBoost: 1.5,
        driftRecoverSlip: 18,
        wallRestitution: 0.25,
        wallFriction: 0.35,
        collisionRadius: 4.5,
        outOfFuelTopSpeed: 18,
        colour: '#ece6d6',
    },

    // Once there's been no steering input for `delay` seconds, the car eases
    // into the nearest lane on the correct (left) side for its direction.
    laneAssist: {
        delay: 1,
        rampIn: 0.4, // seconds to reach full strength
        minSpeed: 30,
        maxAngle: 0.45, // only when travelling within ~26° of the road's direction
        positionGain: 0.02, // heading correction (rad) per px off the lane centre
        damping: 0.006, // heading correction (rad) per px/s of sideways drift, stops overshoot
        maxCorrection: 0.25,
        steerGain: 3,
        maxSteer: 0.10,
    },

    // Q cycles through these. Multipliers on the car's acceleration, top speed and fuel use.
    driveModes: {
        order: ['eco', 'city', 'sport'],
        start: 'city',
        eco: { label: 'ECO', jp: 'エコ', acceleration: 0.7, topSpeed: 0.78, fuel: 0.55 },
        city: { label: 'CITY', jp: 'ノーマル', acceleration: 1, topSpeed: 1, fuel: 1 },
        sport: { label: 'SPORT', jp: 'スポーツ', acceleration: 1.3, topSpeed: 1.15, fuel: 1.7 },
    },

    // NPC cars driving loops round the blocks, using the same Car physics as the player.
    traffic: {
        count: [[18, 14], [22, 12], [25, 6], [27.5, 4], [29, 7], [30, 9]], // [hour, cars on the road]
        minLoopTiles: 10, // smallest block side a loop may use
        innerLaneChance: 0.3, // on main roads, share of cars in the overtaking lane (they drive a bit faster)
        speeds: { main: 63, street: 40 }, // px/s cruising, ≈50 and ≈31 km/h
        pace: [0.85, 1.15], // per-driver multiplier on those speeds
        cornerSpeed: 24,
        braking: 90, // px/s² they plan to slow down at
        performance: { topSpeed: 120, acceleration: 55 },
        // Full steering from 30 px/s rather than the player's 60, so they can make tight back-street turns.
        handling: { turnSpeedRef: 30 },
        cornerRadius: 14, // px: corners of the loops are rounded off to this
        cornerZone: 12, // px before a bend where they stop lane-keeping and steer round it
        cornerAim: 14, // px ahead on the path they aim at while cornering, plus a share of speed
        pursuit: 2.6, // steering gain while cornering
        // Lane keeping, the same controller as the player's lane assist with firmer limits.
        lane: { positionGain: 0.05, damping: 0.01, maxCorrection: 0.5, steerGain: 3, maxSteer: 1 },
        lookAhead: 46, // px they check ahead for other cars
        corridor: 7, // px either side of their heading that counts as "in the way"
        followGap: 14, // px nose to tail when queued
        impatientAfter: 3, // seconds stuck behind something before pulling round it
        passFor: 2.5,
        passOffset: 12, // px to the right while pulling round
        stuckAfter: 2, // seconds not moving before reversing out
        reverseFor: 1,
        simulateWithin: 520, // px from the player; further away cars just slide along their path
        spawnClear: 400, // px from the player; cars only appear and vanish beyond this (off screen)
        collision: { radius: 4.5, restitution: 0.3, spin: 0.0006 },
        taxiChance: 0.12,
        // Mostly white, silver and black, like real Japanese roads.
        colours: ['#e9e8e2', '#e9e8e2', '#e9e8e2', '#dcdcd6', '#b8bcc2', '#b8bcc2', '#9a9ea4', '#26272b', '#26272b', '#55585e', '#2c3a5c', '#6e2430', '#c9b896', '#2f4a3a'],
        taxis: [
            { colour: '#f0c419', trim: '#2d6b3a' },
            { colour: '#1f1f22', trim: '#1f1f22' },
            { colour: '#e8e2d0', trim: '#b8322a' },
            { colour: '#3a6fb0', trim: '#e8e8e8' },
        ],
    },

    // Telephone poles and overhead wires on the back streets.
    wires: {
        poleSpacing: 6, // tiles
        zigzagChance: 0.3, // chance the trunk line swaps sides of the street at a pole
        maxDropsPerPole: 2, // service wires from a pole to the houses
        dropReach: 4, // tiles along the street a service wire can reach
        sag: 0.06, // bow at mid-span as a share of its length
        maxSag: 3, // px
    },

    // Everything is synthesised in code (synth.js); these are levels and shapes.
    audio: {
        master: 0.8,
        effects: 0.9,
        ambience: 0.6,
        muffled: 900, // Hz: the world sounds through a lowpass this low while the phone is up

        engine: {
            volume: 0.3,
            pitch: 0.75, // scales every engine frequency; lower is deeper
            // Lowpass on the engine (Hz): base, plus more with revs and with throttle. Lower is darker.
            tone: { base: 180, revs: 650, throttle: 700 },
            idleRpm: 850,
            redline: 7400,
            // Speed at the redline in each gear, as a share of the car's top speed. Spread
            // so City shifts at ~40, 70, 95 and 115 km/h rather than all below 90.
            gearRatios: [0.42, 0.74, 1.0, 1.21, 1.35],
            shiftRpm: { eco: 3300, city: 5400, sport: 7000 }, // upshift points per drive mode
            downshiftRpm: 2000,
            shiftTime: 0.15, // seconds the throttle is cut for a gear change
            launchRpm: 1500, // revs held up by the clutch pulling away in first
            driftRpm: 1400, // flare as the rear wheels spin up in a drift
            revUp: 9,
            revDown: 5,
        },
        road: { volume: 0.16 },
        tyres: { volume: 0.2, squealFrom: 25, squealFull: 95 }, // sideways px/s
        impact: { volume: 0.7, from: 18, full: 150 }, // px/s into a wall

        background: {
            traffic: 0.35,
            wind: 0.08,
            sea: 0.4,
            crickets: 0.05,
            vending: 0.08,
            konbini: 0.1,
            chime: 0.25,
            crossing: 0.3,
            train: 0.5,
            trainEvery: [70, 150], // seconds between trains at the station
            passingCar: 0.18,
            birds: 0.12,
        },
    },

    fuel: {
        tankLitres: 40,
        startLitres: 20,
        pricePerLitre: 180,
        idleDrain: 0.012, // L/s with the engine ticking over
        throttleDrain: 0.14, // extra L/s at full throttle
        speedDrain: 0.03, // extra L/s at top speed
        pumpRate: 5, // L/s while stopped in a pump bay
    },

    money: {
        start: 3000,
    },

    delivery: {
        maxOffers: 5,
        offerLifetime: [60, 110],
        offerInterval: [6, 16],
        minRouteTiles: 50,
        maxRouteTiles: 260,
        basePay: 420,
        payPerMetre: 0.85,
        tipShare: 0.3, // max tip as a share of the fare
        expectedSpeed: 80, // px/s used to set the time limit
        timeSlack: 1.35,
        stopAllowance: 8, // seconds added for the two stops
        lateFarePenaltyPerSecond: 0.012,
        failAfterOverrun: 0.6, // cancelled once late by this share of the allowed time
        stopSeconds: 1.5,
        stopSpeed: 4,
        impactThreshold: 45, // px/s into a wall before food takes damage
        impactDamage: 0.0018, // condition lost per px/s over the threshold
        driftDamagePerSecond: 0.04,
        driftSlip: 35,
    },
};
