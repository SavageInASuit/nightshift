import { CONFIG } from 'nightshift/config';
import { random } from 'nightshift/rng';

const C = CONFIG.delivery;
const T = CONFIG.tile;

export const bayCentre = (building) => ({ x: building.bay.x + building.bay.w / 2, y: building.bay.y + building.bay.h / 2 });

export const tilesToMetres = (tiles) => tiles * CONFIG.metresPerTile;

let nextId = 1;

/**
 * Job offers and the active delivery. Emits events through `onEvent` so the
 * HUD and phone can react: offer, accepted, pickedUp, delivered, failed, cancelled.
 */
export class DeliveryService {
    constructor(town, routes, onEvent) {
        this.town = town;
        this.routes = routes;
        this.onEvent = onEvent;
        this.offers = [];
        this.job = null;
        this.time = 0;
        this.spawnIn = 1;
        this.refreshIn = 0;

        for (let i = 0; i < 3; i++) {
            this.spawnOffer();
        }
    }

    spawnOffer() {
        for (let attempt = 0; attempt < 12; attempt++) {
            const restaurant = random.pick(this.town.restaurants);
            const customer = random.pick(this.town.residences);
            const route = this.routes.find(bayCentre(restaurant), bayCentre(customer));

            if (!route || route.tiles < C.minRouteTiles || route.tiles > C.maxRouteTiles) {
                continue;
            }

            const metres = tilesToMetres(route.tiles);
            const fare = Math.round((C.basePay + metres * C.payPerMetre) / 10) * 10;
            const offer = {
                id: nextId++,
                restaurant,
                customer,
                item: random.pick(restaurant.items),
                metres,
                routeTiles: route.tiles,
                fare,
                pickupMetres: null,
                expiresAt: this.time + random.range(...C.offerLifetime),
            };
            this.offers.push(offer);
            this.onEvent('offer', offer);

            return offer;
        }

        return null;
    }

    /** Distance from the car to each offer's restaurant, refreshed every couple of seconds. */
    refreshPickupDistances(car) {
        for (const offer of this.offers) {
            const route = this.routes.find({ x: car.x, y: car.y }, bayCentre(offer.restaurant));
            offer.pickupMetres = route ? tilesToMetres(route.tiles) : null;
        }
    }

    accept(offer, car) {
        if (this.job) {
            return;
        }

        const toRestaurant = this.routes.find({ x: car.x, y: car.y }, bayCentre(offer.restaurant));
        const totalPx = ((toRestaurant?.tiles ?? 0) + offer.routeTiles) * T;
        const allowed = (totalPx / C.expectedSpeed) * C.timeSlack + C.stopAllowance;

        this.offers = this.offers.filter((o) => o !== offer);
        this.job = {
            offer,
            stage: 'pickup',
            elapsed: 0,
            allowed,
            condition: 1,
            stopProgress: 0,
        };
        this.onEvent('accepted', this.job);
    }

    cancel() {
        if (!this.job) {
            return;
        }

        const job = this.job;
        this.job = null;
        this.onEvent('cancelled', job);
    }

    get target() {
        if (!this.job) {
            return null;
        }

        return this.job.stage === 'pickup' ? this.job.offer.restaurant : this.job.offer.customer;
    }

    get remaining() {
        return this.job ? this.job.allowed - this.job.elapsed : 0;
    }

    /**
     * @param {number} dt
     * @param {import('nightshift/car').Car} car
     * @param {number} impact  hardest wall hit this frame, px/s
     */
    update(dt, car, impact) {
        this.time += dt;
        this.offers = this.offers.filter((offer) => offer.expiresAt > this.time);
        this.spawnIn -= dt;

        if (this.spawnIn <= 0) {
            if (this.offers.length < C.maxOffers) {
                this.spawnOffer();
            }

            this.spawnIn = random.range(...C.offerInterval);
        }

        this.refreshIn -= dt;

        if (this.refreshIn <= 0) {
            this.refreshPickupDistances(car);
            this.refreshIn = 2;
        }

        const job = this.job;

        if (!job) {
            return;
        }

        job.elapsed += dt;

        if (job.stage === 'deliver') {
            if (impact > C.impactThreshold) {
                job.condition -= (impact - C.impactThreshold) * C.impactDamage;
                this.onEvent('bump', job);
            }

            if (car.slip > C.driftSlip) {
                job.condition -= C.driftDamagePerSecond * dt;
            }

            job.condition = Math.max(0, job.condition);

            if (job.condition <= 0) {
                return this.fail('The food is ruined');
            }
        }

        if (-this.remaining > job.allowed * C.failAfterOverrun) {
            return this.fail('The customer cancelled — far too late');
        }

        const bay = this.target.bay;
        const inBay = car.x >= bay.x && car.x <= bay.x + bay.w && car.y >= bay.y && car.y <= bay.y + bay.h;

        if (inBay && car.speed < C.stopSpeed) {
            job.stopProgress = Math.min(1, job.stopProgress + dt / C.stopSeconds);
        } else {
            job.stopProgress = Math.max(0, job.stopProgress - dt * 2);
        }

        if (job.stopProgress < 1) {
            return;
        }

        job.stopProgress = 0;

        if (job.stage === 'pickup') {
            job.stage = 'deliver';
            this.onEvent('pickedUp', job);

            return;
        }

        this.complete();
    }

    complete() {
        const job = this.job;
        const payment = calculatePay(job);
        this.job = null;
        this.onEvent('delivered', { job, ...payment });
    }

    fail(reason) {
        const job = this.job;
        this.job = null;
        this.onEvent('failed', { job, reason });
    }
}

/**
 * Fare is reduced when late; the tip depends on food condition and how early you are.
 * @returns {{fare: number, tip: number, total: number, late: boolean}}
 */
export function calculatePay({ offer, allowed, elapsed, condition }) {
    const remaining = allowed - elapsed;
    const late = remaining < 0;
    const fareFactor = late ? Math.max(0.3, 1 - -remaining * C.lateFarePenaltyPerSecond) : 1;
    const earliness = late ? 0 : Math.min(1, remaining / allowed / 0.35);
    const tipFactor = late ? 0 : 0.4 + 0.6 * earliness;
    const fare = Math.round((offer.fare * fareFactor) / 10) * 10;
    const tip = Math.round((offer.fare * C.tipShare * tipFactor * condition) / 10) * 10;

    return { fare, tip, total: fare + tip, late };
}
