import { CONFIG } from 'nightshift/config';
import { LaneAssist } from 'nightshift/assist';
import { Car } from 'nightshift/car';
import { Clock } from 'nightshift/clock';
import { NO_INPUT } from 'nightshift/input';
import { DeliveryService } from 'nightshift/jobs';
import { Traffic } from 'nightshift/traffic';

const yen = (amount) => `¥${Math.round(amount).toLocaleString('en-GB')}`;

const freshStats = () => ({ deliveries: 0, failed: 0, fares: 0, tips: 0, litres: 0, litresUsed: 0, fuelSpent: 0 });

/** Game state for one session: the car, the clock, money, fuel and deliveries. */
export class Game {
    constructor(town, routes, hud) {
        this.town = town;
        this.routes = routes;
        this.hud = hud;
        this.phone = null;
        this.mode = 'title';
        this.clock = new Clock();
        this.traffic = new Traffic(town);
        this.money = CONFIG.money.start;
        this.fuel = CONFIG.fuel.startLitres;
        this.driveMode = CONFIG.driveModes.start;
        this.stats = freshStats();
        this.refuel = null;
        this.route = null;
        this.routeIn = 0;
        this.time = 0;
        this.impact = 0; // hardest wall hit since the sound last checked
        this.startNight();
    }

    startNight() {
        this.car = new Car(this.town.start);
        this.assist = new LaneAssist(this.town);
        this.traffic.reset(this.car, this.clock.hours);
        this.deliveries = new DeliveryService(this.town, this.routes, (type, data) => this.onDeliveryEvent(type, data));
        this.stats = freshStats();
        this.route = null;
        this.offerCount = this.deliveries.offers.length;
    }

    nextNight() {
        this.clock.nextNight();
        this.startNight();
        this.mode = 'driving';
        this.phone.dirty = true;
    }

    get driveSpec() {
        return CONFIG.driveModes[this.driveMode];
    }

    cycleDriveMode() {
        const { order } = CONFIG.driveModes;
        this.driveMode = order[(order.indexOf(this.driveMode) + 1) % order.length];
        const hints = { eco: 'slower, sips fuel', city: 'balanced', sport: 'quicker, thirsty' };
        this.hud.toast(`<b>${this.driveSpec.label}</b> mode · ${hints[this.driveMode]}`);
    }

    onDeliveryEvent(type, data) {
        const { hud } = this;

        switch (type) {
            case 'offer':
                this.phone?.notifyOffer();
                break;
            case 'accepted':
                hud.toast(`Accepted: collect from <b>${data.offer.restaurant.jp}</b>`);
                this.routeIn = 0;
                break;
            case 'pickedUp':
                hud.toast(`Picked up ${data.offer.item}. Drive carefully!`, 'good');
                this.routeIn = 0;
                break;
            case 'bump':
                break;
            case 'delivered':
                this.money += data.total;
                this.stats.deliveries++;
                this.stats.fares += data.fare;
                this.stats.tips += data.tip;
                hud.toast(`Delivered! <b>${yen(data.fare)}</b>${data.tip ? ` + ${yen(data.tip)} tip` : ''}${data.late ? ' (late)' : ''}`, 'good');
                break;
            case 'failed':
                this.stats.failed++;
                hud.toast(`Delivery failed: ${data.reason}`, 'bad');
                break;
            case 'cancelled':
                this.stats.failed++;
                hud.toast('Delivery cancelled', 'bad');
                break;
        }

        if (this.phone && type !== 'bump') {
            this.phone.dirty = true;
        }
    }

    /** One fixed physics step. */
    step(dt, controls) {
        if (this.mode !== 'driving') {
            return;
        }

        this.time += dt;
        this.clock.advance(dt);

        // While the phone is up the car coasts to a stop.
        const driving = this.phone.raised ? { ...NO_INPUT, brake: this.car.forwardSpeed > 5 ? 0.35 : 0 } : this.assist.apply(dt, this.car, controls);
        const hasFuel = this.fuel > 0;
        const mode = this.driveSpec;
        this.car.update(dt, driving, this.town, {
            topSpeed: hasFuel ? CONFIG.car.topSpeed * mode.topSpeed : CONFIG.car.outOfFuelTopSpeed,
            acceleration: CONFIG.car.acceleration * mode.acceleration,
        });
        this.traffic.update(dt, this.car, this.clock.hours);

        if (hasFuel) {
            const spec = CONFIG.fuel;
            const used = (spec.idleDrain + spec.throttleDrain * driving.throttle + spec.speedDrain * Math.min(1, this.car.speed / CONFIG.car.topSpeed)) * mode.fuel * dt;
            this.fuel = Math.max(0, this.fuel - used);
            this.stats.litresUsed += used;

            if (this.fuel === 0) {
                this.hud.toast('Out of fuel! Crawl to Kōwa Fuel (green on the map)', 'bad');
            }
        }

        const impact = this.car.takeImpact();
        this.impact = Math.max(this.impact, impact);
        this.deliveries.update(dt, this.car, impact);

        if (this.deliveries.offers.length !== this.offerCount) {
            this.offerCount = this.deliveries.offers.length;
            this.phone.dirty = true;
        }

        this.updateRefuel(dt);

        this.routeIn -= dt;

        if (this.routeIn <= 0) {
            const target = this.deliveries.target;
            this.route = target ? this.routes.find({ x: this.car.x, y: this.car.y }, { x: target.bay.x + target.bay.w / 2, y: target.bay.y + target.bay.h / 2 }) : null;
            this.routeIn = 0.4;
        }

        if (this.clock.isShiftOver) {
            this.endShift();
        }
    }

    updateRefuel(dt) {
        const car = this.car;
        const bay = this.town.fuelBays.find((b) => car.x >= b.x && car.x <= b.x + b.w && car.y >= b.y && car.y <= b.y + b.h);

        if (!bay) {
            if (this.refuel?.litres > 0) {
                this.hud.toast(`Refuelled ${this.refuel.litres.toFixed(1)} L for ${yen(this.refuel.cost)}`);
            }

            this.refuel = null;

            return;
        }

        this.refuel ??= { litres: 0, cost: 0, stopped: null };

        if (car.speed > CONFIG.delivery.stopSpeed) {
            return;
        }

        const spec = CONFIG.fuel;
        const space = spec.tankLitres - this.fuel;
        const affordable = this.money / spec.pricePerLitre;
        const litres = Math.min(spec.pumpRate * dt, space, affordable);

        if (litres <= 0.0001) {
            this.refuel.stopped = space <= 0.01 ? 'Tank full' : 'Out of money';

            return;
        }

        this.fuel += litres;
        this.money -= litres * spec.pricePerLitre;
        this.refuel.litres += litres;
        this.refuel.cost += litres * spec.pricePerLitre;
        this.stats.litres += litres;
        this.stats.fuelSpent += litres * spec.pricePerLitre;
    }

    endShift() {
        if (this.deliveries.job) {
            this.deliveries.fail('Shift over');
        }

        this.mode = 'summary';
        this.phone.setRaised(false);
        this.hud.showSummary(this, () => this.nextNight());
    }
}
