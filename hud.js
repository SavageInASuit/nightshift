import { CONFIG } from 'nightshift/config';

const yen = (amount) => `¥${Math.round(amount).toLocaleString('en-GB')}`;
const KMH_PER_PX = (CONFIG.metresPerTile / CONFIG.tile) * 3.6;

/** Dashboard bottom-left, toasts, and the title and end-of-shift screens. */
export class Hud {
    constructor(root) {
        this.root = root;
        this.refs = Object.fromEntries([...root.querySelectorAll('[data-hud]')].map((el) => [el.dataset.hud, el]));
        this.toasts = this.refs.toasts;
    }

    update(game) {
        const { car, fuel, money, refuel } = game;
        const fuelShare = fuel / CONFIG.fuel.tankLitres;
        this.refs.speed.textContent = String(Math.round(Math.abs(car.forwardSpeed) * KMH_PER_PX)).padStart(3, ' ');
        this.refs.fuel.style.setProperty('--value', `${fuelShare * 100}%`);
        this.refs.fuel.classList.toggle('low', fuelShare < 0.15);
        this.refs.fuelLitres.textContent = `${fuel.toFixed(1)} L`;
        this.refs.money.textContent = yen(money);
        this.refs.mode.textContent = game.driveSpec.label;
        this.refs.mode.dataset.mode = game.driveMode;
        this.refs.drift.classList.toggle('on', car.drifting || car.slip > CONFIG.delivery.driftSlip);

        if (refuel) {
            this.refs.pump.hidden = false;
            this.refs.pump.textContent = refuel.stopped
                ? `${refuel.stopped} · ${refuel.litres.toFixed(1)} L for ${yen(refuel.cost)}`
                : `Refuelling… ${refuel.litres.toFixed(1)} L · ${yen(refuel.cost)}`;
        } else {
            this.refs.pump.hidden = true;
        }

        this.refs.empty.hidden = fuel > 0;
    }

    toast(message, tone = '') {
        const element = document.createElement('div');
        element.className = `toast ${tone}`;
        element.innerHTML = message;
        this.toasts.prepend(element);
        setTimeout(() => element.classList.add('leaving'), 3200);
        setTimeout(() => element.remove(), 3800);

        while (this.toasts.children.length > 4) {
            this.toasts.lastChild.remove();
        }
    }

    showTitle(onStart) {
        const screen = this.refs.title;
        screen.hidden = false;

        const start = () => {
            screen.hidden = true;
            window.removeEventListener('keydown', onKey);
            onStart();
        };
        const onKey = (event) => {
            if (event.code === 'Enter' || event.code === 'Space') {
                event.preventDefault();
                start();
            }
        };

        window.addEventListener('keydown', onKey);
        screen.querySelector('[data-start]').onclick = start;
    }

    showSummary(game, onNext) {
        const { stats, clock } = game;
        const screen = this.refs.summary;
        screen.hidden = false;
        screen.querySelector('[data-summary]').innerHTML = `
            <h2>${clock.dayName.jp}曜日の夜勤 · ${clock.dayName.en} night shift over</h2>
            <dl>
                <dt>Deliveries</dt><dd>${stats.deliveries}</dd>
                <dt>Failed / cancelled</dt><dd>${stats.failed}</dd>
                <dt>Fares</dt><dd>${yen(stats.fares)}</dd>
                <dt>Tips</dt><dd>${yen(stats.tips)}</dd>
                <dt>Fuel bought</dt><dd>${stats.litres.toFixed(1)} L · ${yen(stats.fuelSpent)}</dd>
                <dt>Fuel used</dt><dd>${stats.litresUsed.toFixed(1)} L</dd>
                <dt>Net</dt><dd class="${stats.fares + stats.tips - stats.fuelSpent >= 0 ? 'up' : 'down'}">${yen(stats.fares + stats.tips - stats.fuelSpent)}</dd>
                <dt>Wallet</dt><dd>${yen(game.money)}</dd>
            </dl>`;

        const next = () => {
            screen.hidden = true;
            window.removeEventListener('keydown', onKey);
            onNext();
        };
        const onKey = (event) => {
            if (event.code === 'Enter') {
                event.preventDefault();
                next();
            }
        };

        // Small delay so a held key doesn't skip the summary.
        setTimeout(() => window.addEventListener('keydown', onKey), 600);
        screen.querySelector('[data-next]').onclick = next;
    }
}
