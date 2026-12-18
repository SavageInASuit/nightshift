import { CONFIG } from 'nightshift/config';
import { Clock } from 'nightshift/clock';
import { TILE } from 'nightshift/town';

const T = CONFIG.tile;
const MAP_SCALE = 2; // minimap base image pixels per tile

const yen = (amount) => `¥${Math.round(amount).toLocaleString('en-GB')}`;
const km = (metres) => (metres === null || metres === undefined ? '…' : metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`);
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const APPS = [
    { id: 'delivery', name: 'DeliMaru', glyph: '出', colour: '#ff7a45' },
    { id: 'maps', name: 'Maps', glyph: '地', colour: '#3fa7ff' },
    { id: 'notes', name: 'Notes', glyph: '帳', colour: '#e8c547', locked: true },
    { id: 'garage', name: 'Garage', glyph: '車', colour: '#9b7bff', locked: true },
];

function addressLines(building) {
    const room = building.address.room ? ` #${building.address.room}` : '';

    return `<span class="jp">${escape(building.address.jp)}${room}</span> <span class="en">${escape(building.address.en)}</span>`;
}

/**
 * The phone floating bottom-right. Lowered, it shows the minimap and current
 * job; raised (E / Tab), its apps take over the driving keys.
 */
export class Phone {
    constructor(root, game) {
        this.root = root;
        this.game = game;
        this.raised = false;
        this.app = 'home';
        this.selection = 0;
        this.dirty = true;
        this.mapBase = this.renderMapBase(game.town);
        this.badge = 0;

        root.innerHTML = `
            <div class="phone-body">
                <div class="phone-status">
                    <span data-ref="time">18:00</span>
                    <span class="phone-carrier">YAKIN 4G</span>
                    <span class="phone-battery"><i></i></span>
                </div>
                <div class="phone-screen" data-ref="screen"></div>
                <div class="phone-hint" data-ref="hint"></div>
            </div>`;
        this.refs = Object.fromEntries([...root.querySelectorAll('[data-ref]')].map((el) => [el.dataset.ref, el]));

        root.addEventListener('click', (event) => {
            const target = event.target.closest('[data-action]');

            if (!target) {
                if (!this.raised) {
                    this.setRaised(true);
                }

                return;
            }

            this.perform(target.dataset.action, target.dataset.value);
        });
    }

    renderMapBase(town) {
        const canvas = document.createElement('canvas');
        canvas.width = town.width * MAP_SCALE;
        canvas.height = town.height * MAP_SCALE;
        const ctx = canvas.getContext('2d');
        const colours = {
            [TILE.GROUND]: '#262c3a',
            [TILE.ROAD]: '#5d6b84',
            [TILE.SIDEWALK]: '#39425a',
            [TILE.BUILDING]: '#2c3344',
            [TILE.PARK]: '#24452f',
            [TILE.WATER]: '#173452',
            [TILE.SEAWALL]: '#39425a',
            [TILE.FOREST]: '#1c3326',
            [TILE.PLAZA]: '#3a4459',
            [TILE.SHRINE]: '#3b3326',
        };

        for (let y = 0; y < town.height; y++) {
            for (let x = 0; x < town.width; x++) {
                const type = town.at(x, y);
                const main = type === TILE.ROAD && town.roads[Math.max(town.roadAt(x, y).h, town.roadAt(x, y).v)]?.kind === 'main';
                ctx.fillStyle = main ? '#8090ab' : colours[type];
                ctx.fillRect(x * MAP_SCALE, y * MAP_SCALE, MAP_SCALE, MAP_SCALE);
            }
        }

        // Building outlines so blocks read as separate houses.
        ctx.fillStyle = '#20263300';
        ctx.strokeStyle = 'rgba(15, 18, 26, 0.9)';
        ctx.lineWidth = 0.5;

        for (const b of town.buildings) {
            ctx.strokeRect(b.x * MAP_SCALE + 0.25, b.y * MAP_SCALE + 0.25, b.w * MAP_SCALE - 0.5, b.h * MAP_SCALE - 0.5);
        }

        for (const restaurant of town.restaurants) {
            ctx.fillStyle = '#ff8a4c';
            ctx.fillRect((restaurant.x + restaurant.w / 2) * MAP_SCALE - 2, (restaurant.y + restaurant.h / 2) * MAP_SCALE - 2, 4, 4);
        }

        const fuel = town.areas.find((a) => a.type === 'fuel');
        ctx.fillStyle = '#6ee7a8';
        ctx.fillRect((fuel.x + fuel.w / 2) * MAP_SCALE - 2, (fuel.y + fuel.h / 2) * MAP_SCALE - 2, 4, 4);

        return canvas;
    }

    setRaised(raised) {
        this.raised = raised;
        this.root.dataset.raised = raised ? 'true' : 'false';

        if (raised) {
            this.badge = 0;

            if (this.app !== 'home' && this.app !== 'delivery' && this.app !== 'maps') {
                this.app = 'home';
            }
        }

        this.dirty = true;
    }

    open(app) {
        const entry = APPS.find((a) => a.id === app);

        if (entry?.locked) {
            this.game.hud.toast(`${entry.name} is coming soon`);

            return;
        }

        this.app = app;
        this.selection = 0;
        this.dirty = true;
    }

    perform(action, value) {
        const { deliveries } = this.game;

        switch (action) {
            case 'raise':
                this.setRaised(true);
                break;
            case 'open':
                this.setRaised(true);
                this.open(value);
                break;
            case 'home':
                this.app = 'home';
                this.selection = 0;
                this.dirty = true;
                break;
            case 'accept': {
                const offer = deliveries.offers.find((o) => o.id === Number(value));

                if (offer) {
                    deliveries.accept(offer, this.game.car);
                    this.setRaised(false);
                }

                break;
            }
            case 'cancel':
                deliveries.cancel();
                this.dirty = true;
                break;
            case 'lower':
                this.setRaised(false);
                break;
        }
    }

    /** Handles keys. Returns true while the phone has the keyboard. */
    handleInput(input) {
        if (input.wasPressed('KeyE', 'Tab')) {
            this.setRaised(!this.raised);

            return true;
        }

        if (!this.raised) {
            return false;
        }

        const items = [...this.root.querySelectorAll('[data-action][data-nav]')];
        const columns = this.app === 'home' ? 2 : 1;

        if (input.wasPressed('KeyS', 'ArrowDown')) {
            this.select(this.selection + columns, items.length);
        } else if (input.wasPressed('KeyW', 'ArrowUp')) {
            this.select(this.selection - columns, items.length);
        } else if (input.wasPressed('KeyD', 'ArrowRight') && columns > 1) {
            this.select(this.selection + 1, items.length);
        } else if (input.wasPressed('KeyA', 'ArrowLeft') && columns > 1) {
            this.select(this.selection - 1, items.length);
        } else if (input.wasPressed('Enter', 'Space', 'NumpadEnter')) {
            const item = items[this.selection];

            if (item) {
                this.perform(item.dataset.action, item.dataset.value);
            }
        } else if (input.wasPressed('Escape', 'Backspace')) {
            if (this.app === 'home') {
                this.setRaised(false);
            } else {
                this.perform('home');
            }
        }

        return true;
    }

    select(index, count) {
        if (!count) {
            return;
        }

        this.selection = Math.max(0, Math.min(count - 1, index));
        this.root.querySelectorAll('[data-nav]').forEach((el, i) => el.classList.toggle('selected', i === this.selection));
        this.root.querySelector('[data-nav].selected')?.scrollIntoView({ block: 'nearest' });
    }

    notifyOffer() {
        if (!this.raised) {
            this.badge++;
            this.root.classList.remove('buzz');
            void this.root.offsetWidth;
            this.root.classList.add('buzz');
        }

        this.dirty = true;
    }

    render() {
        const view = this.raised ? this.app : 'nav';
        const screen = this.refs.screen;
        screen.dataset.view = view;

        if (view === 'nav') {
            screen.innerHTML = `
                <canvas class="minimap" data-ref-map width="232" height="140"></canvas>
                <div class="job-card" data-job></div>`;
        } else if (view === 'home') {
            screen.innerHTML = this.homeView();
        } else if (view === 'delivery') {
            screen.innerHTML = this.deliveryView();
        } else if (view === 'maps') {
            screen.innerHTML = `
                <div class="app-header" style="--app:#3fa7ff"><button data-action="home">‹</button> 地図 Maps</div>
                <canvas class="minimap large" data-ref-map width="232" height="330"></canvas>`;
        }

        this.mapCanvas = screen.querySelector('[data-ref-map]');
        this.select(this.selection, screen.querySelectorAll('[data-nav]').length);
        this.refs.hint.textContent = this.raised ? 'W/S select · Enter · Esc back · E lower' : 'E  open phone';
        this.dirty = false;
    }

    homeView() {
        const { clock, money, fuel } = this.game;
        const fuelShare = fuel / CONFIG.fuel.tankLitres;

        return `
            <div class="home">
                <div class="home-clock">${clock.label}</div>
                <div class="home-date">${clock.dayName.jp}曜日 · ${clock.dayName.en} night</div>
                <div class="home-stats">
                    <div><span>Wallet</span><b data-live="money">${yen(money)}</b></div>
                    <div><span>Fuel</span><b data-live="fuel">${Math.round(fuelShare * 100)}%</b></div>
                </div>
                <div class="app-grid">
                    ${APPS.map((app) => `
                        <button class="app-icon ${app.locked ? 'locked' : ''}" data-nav data-action="open" data-value="${app.id}" style="--app:${app.colour}">
                            <span class="glyph">${app.glyph}</span>
                            <span class="name">${app.name}</span>
                        </button>`).join('')}
                </div>
            </div>`;
    }

    deliveryView() {
        const { deliveries } = this.game;
        const header = '<div class="app-header" style="--app:#ff7a45"><button data-action="home">‹</button> デリ丸 DeliMaru</div>';

        if (deliveries.job) {
            const { offer, stage } = deliveries.job;

            return `${header}
                <div class="job-detail">
                    <div class="stage">${stage === 'pickup' ? 'Collect order' : 'Deliver order'}</div>
                    <div class="item">${escape(offer.item)}</div>
                    <div class="leg ${stage === 'pickup' ? 'current' : 'done'}">
                        <b>${escape(offer.restaurant.jp)}</b> ${escape(offer.restaurant.name)}<br>${addressLines(offer.restaurant)}
                    </div>
                    <div class="leg ${stage === 'deliver' ? 'current' : ''}">
                        <b>${escape(offer.customer.surname)}様</b><br>${addressLines(offer.customer)}
                    </div>
                    <div class="fare">Fare ${yen(offer.fare)} + tip</div>
                    <button class="danger" data-nav data-action="cancel">Cancel delivery</button>
                </div>`;
        }

        if (!deliveries.offers.length) {
            return `${header}<div class="empty">No orders right now.<br>New ones arrive every few seconds.</div>`;
        }

        return `${header}
            <div class="offers">
                ${deliveries.offers.map((offer) => `
                    <button class="offer" data-nav data-action="accept" data-value="${offer.id}">
                        <div class="offer-top"><b>${escape(offer.restaurant.jp)}</b><span class="pay">${yen(offer.fare)}</span></div>
                        <div class="offer-from">From ${escape(offer.restaurant.name)} · ${escape(offer.restaurant.address.en)}</div>
                        <div class="offer-to">To ${escape(offer.customer.surname)} · ${escape(offer.customer.address.en)}${offer.customer.address.room ? ` #${offer.customer.address.room}` : ''}</div>
                        <div class="offer-meta"><span>${km(offer.metres)} trip</span><span data-pickup="${offer.id}">${km(offer.pickupMetres)} to pickup</span><i class="expiry" data-expiry="${offer.id}"></i></div>
                    </button>`).join('')}
            </div>`;
    }

    /** Per-frame updates that don't need a full re-render. */
    update() {
        if (this.dirty) {
            this.render();
        }

        const { clock, deliveries, money, fuel } = this.game;
        this.refs.time.textContent = clock.label;
        this.root.dataset.badge = this.badge ? String(this.badge) : '';

        const liveMoney = this.root.querySelector('[data-live="money"]');

        if (liveMoney) {
            liveMoney.textContent = yen(money);
            this.root.querySelector('[data-live="fuel"]').textContent = `${Math.round((fuel / CONFIG.fuel.tankLitres) * 100)}%`;
        }

        for (const offer of deliveries.offers) {
            const bar = this.root.querySelector(`[data-expiry="${offer.id}"]`);

            if (bar) {
                const left = Math.max(0, offer.expiresAt - deliveries.time);
                bar.style.setProperty('--left', `${Math.min(100, (left / 60) * 100)}%`);
                this.root.querySelector(`[data-pickup="${offer.id}"]`).textContent = `${km(offer.pickupMetres)} to pickup`;
            }
        }

        const card = this.root.querySelector('[data-job]');

        if (card) {
            card.innerHTML = this.jobCard();
        }

        if (this.mapCanvas) {
            this.drawMap(this.mapCanvas, this.raised ? 1.5 : 3);
        }
    }

    jobCard() {
        const { deliveries } = this.game;
        const job = deliveries.job;

        if (!job) {
            const count = deliveries.offers.length;

            return `<div class="idle">${count ? `<b>${count}</b> order${count === 1 ? '' : 's'} waiting` : 'Waiting for orders…'}<span>E → DeliMaru</span></div>`;
        }

        const target = deliveries.target;
        const remaining = deliveries.remaining;
        const due = Clock.format(this.game.clock.hours + Clock.gameMinutes(remaining) / 60);
        const late = remaining < 0;
        const condition = Math.round(job.condition * 100);
        const name = job.stage === 'pickup' ? `${target.jp}` : `${target.surname}様`;

        return `
            <div class="stage ${job.stage}">${job.stage === 'pickup' ? 'PICK UP' : 'DELIVER'}<span class="due ${late ? 'late' : ''}">${late ? 'LATE' : 'Due'} ${due}</span></div>
            <div class="where"><b>${escape(name)}</b> ${addressLines(target)}</div>
            ${job.stage === 'deliver' ? `<div class="condition"><span>Food</span><i style="--value:${condition}%" class="${condition < 40 ? 'low' : ''}"></i><span>${condition}%</span></div>` : ''}`;
    }

    drawMap(canvas, zoom) {
        const { car, route, deliveries } = this.game;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const cssWidth = canvas.clientWidth || canvas.width;
        const cssHeight = canvas.clientHeight || canvas.height;

        if (canvas.width !== Math.round(cssWidth * dpr)) {
            canvas.width = Math.round(cssWidth * dpr);
            canvas.height = Math.round(cssHeight * dpr);
        }

        const ctx = canvas.getContext('2d');
        const scale = (zoom * dpr) / MAP_SCALE; // canvas px per base-image px
        const toMap = (wx, wy) => [((wx / T) * MAP_SCALE - (car.x / T) * MAP_SCALE) * scale + canvas.width / 2, ((wy / T) * MAP_SCALE - (car.y / T) * MAP_SCALE) * scale + canvas.height / 2];

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#141824';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = false;
        const [ox, oy] = toMap(0, 0);
        ctx.drawImage(this.mapBase, ox, oy, this.mapBase.width * scale, this.mapBase.height * scale);

        if (route && deliveries.job) {
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';

            for (const [width, colour] of [[7 * dpr, 'rgba(10, 40, 90, 0.8)'], [4 * dpr, '#3fa7ff']]) {
                ctx.strokeStyle = colour;
                ctx.lineWidth = width;
                ctx.beginPath();
                route.points.forEach((point, i) => {
                    const [mx, my] = toMap(point.x, point.y);
                    i ? ctx.lineTo(mx, my) : ctx.moveTo(mx, my);
                });
                ctx.stroke();
            }

            const target = deliveries.target;
            const [tx, ty] = toMap(target.bay.x + target.bay.w / 2, target.bay.y + target.bay.h / 2);
            const pickup = deliveries.job.stage === 'pickup';
            const clampedX = Math.max(10 * dpr, Math.min(canvas.width - 10 * dpr, tx));
            const clampedY = Math.max(14 * dpr, Math.min(canvas.height - 6 * dpr, ty));
            ctx.fillStyle = pickup ? '#ff8a4c' : '#5ef0c8';
            ctx.beginPath();
            ctx.arc(clampedX, clampedY - 6 * dpr, 5 * dpr, Math.PI, 0);
            ctx.lineTo(clampedX, clampedY);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#141824';
            ctx.beginPath();
            ctx.arc(clampedX, clampedY - 6 * dpr, 2 * dpr, 0, Math.PI * 2);
            ctx.fill();
        }

        // Player arrow
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(car.angle);
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#1f6fff';
        ctx.lineWidth = 2 * dpr;
        ctx.beginPath();
        ctx.moveTo(7 * dpr, 0);
        ctx.lineTo(-5 * dpr, -5 * dpr);
        ctx.lineTo(-2 * dpr, 0);
        ctx.lineTo(-5 * dpr, 5 * dpr);
        ctx.closePath();
        ctx.stroke();
        ctx.fill();
        ctx.restore();

        if (this.raised) {
            ctx.fillStyle = 'rgba(255,255,255,0.7)';
            ctx.font = `${10 * dpr}px "DotGothic16", monospace`;
            ctx.fillText('N ↑', 6 * dpr, 14 * dpr);
        }
    }
}
