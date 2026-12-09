// =====================================================================
//  Gather: uderzanie kamieniem w drzewa i krzaki + zbieranie z nich przedmiotów
//
//  - przycisk ataku w kolumnie przycisków po prawej (pod "Podnieś"),
//  - zamach prawą ręką po łuku (nad głowę i w dół), trafienie pod koniec uderzenia,
//  - wymaga kamienia (broni) w prawej ręce; bez niego pokazuje podpowiedź,
//  - co i ile spada oraz odrost: Plants.config.harvest,
//  - animacja nakładana PO avatar.update(), więc nie zmienia player.js.
// =====================================================================
const Gather = {
    config: {
        reach: 1.0,          // [m] zasięg uderzenia liczony od krawędzi pnia / korony
        scanEvery: 0.15,     // [s] jak często sprawdzać, czy jest co uderzyć (podświetlenie przycisku)
        // fazy zamachu [s]: zamach w tył/górę -> uderzenie -> powrót
        windup: 0.17,
        strike: 0.11,
        recover: 0.26,
        blendIn: 0.08,       // [s] płynne wejście w animację z aktualnej pozy
        blendOut: 0.12,      // [s] płynne wyjście
        turnRate: 16         // [1/s] jak szybko postać obraca się do celu
    },

    // pozy prawej ręki: [armUpperR.x, armUpperR.z, armLowerR.x, torso.x]
    // (ujemne x unosi rękę do przodu/w górę)
    POSE_UP:  [-2.75, -0.32, -0.75, -0.10],
    POSE_HIT: [-0.65,  0.12, -0.25,  0.30],
    POSE_END: [-0.20, -0.05, -0.20,  0.05],

    init() {
        this._t = -1;              // czas trwania aktualnego ataku; <0 = brak
        this._hitDone = false;
        this._target = null;
        this._scanT = 0;
        this._avatar = null;
        this._player = null;
        this._buildButton();
    },

    bind(avatar, playerGroup) {
        this._avatar = avatar;
        this._player = playerGroup;
    },

    get total() {
        const c = this.config;
        return c.windup + c.strike + c.recover;
    },

    get attacking() { return this._t >= 0; },

    _buildButton() {
        if (typeof document === 'undefined') return;
        const side = document.getElementById('act-btns');
        if (!side) return;
        const b = document.createElement('button');
        b.id = 'gather-hit';
        b.className = 'side-btn';
        b.setAttribute('aria-label', 'Uderz');
        b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M14 3 L21 3 L21 10 L10 21 L7 21 L7 18 Z" fill="rgba(255,255,255,.25)"/><path d="M5 19 L3 21"/><path d="M3 12 C3 8 6 5 9 4"/></svg>';
        b.addEventListener('click', () => this.attack());
        side.appendChild(b);
        const st = document.createElement('style');
        st.textContent = '#gather-hit { width: 76px; height: 76px; border-radius: 50%; border-width: 3px; opacity: .5; border-color: rgba(255,255,255,.25); }' +
            '#gather-hit svg { width: 42px; height: 42px; }' +
            '#gather-hit.ready { opacity: 1; border-color: #ffb54a; background: rgba(130,80,20,.85); box-shadow: 0 0 12px rgba(255,181,74,.8); }';
        document.head.appendChild(st);
        this._btn = b;
    },

    // Rozpoczyna zamach (przycisk). Zwraca true, gdy animacja ruszyła.
    attack() {
        if (this.attacking || !this._avatar || !this._player) return false;
        if (typeof Mount !== 'undefined' && Mount.active) { if (typeof Inventory !== 'undefined') Inventory.toast('Zsiądź z wierzchowca, aby walczyć'); return false; }
        if (Inventory.isOpen || (typeof Crafting !== 'undefined' && Crafting.isOpen)) return false;
        const weapon = typeof Inventory !== 'undefined' ? Inventory.getWeapon() : null;
        if (!weapon) { Inventory.toast('Weź kamień do prawej ręki (plecak)'); return false; }
        const p = this._player.position, rot = this._player.rotation.y;
        this._weapon = weapon;
        this._target = this._findTarget(weapon, p, rot);
        this._t = 0;
        this._hitDone = false;
        if (typeof Multiplayer !== 'undefined') Multiplayer.sendAttack();   // inni gracze zobaczą zamach
        return true;
    },

    // Cel zamachu: łuk celuje tylko w wilki (stożek przed graczem), reszta broni: rośliny, a gdy ich nie ma, wilk w zasięgu broni
    _findTarget(weapon, p, rot) {
        const En = typeof Enemies !== 'undefined' ? Enemies : null;
        if (weapon && weapon.ranged) return (En && En.targetNear(p, weapon.ranged, rot, 0.6)) || null;
        return Plants.nearestHittable(p, this.config.reach, rot) || (En && En.targetNear(p, weapon && weapon.reach ? weapon.reach : 2.4)) || null;
    },

    // Wołać co klatkę, PO avatar.update(): nakłada zamach i obsługuje trafienie
    update(delta) {
        const av = this._avatar, pl = this._player;
        if (!av || !pl) return;

        // podświetlenie przycisku, gdy jest co uderzyć
        this._scanT += delta;
        if (this._scanT >= this.config.scanEvery && this._btn) {
            this._scanT = 0;
            const wp = Inventory.getWeapon();
            const ok = !!(wp && this._findTarget(wp, pl.position, pl.rotation.y));
            this._btn.classList.toggle('ready', ok);
        }
        if (this._t < 0) return;

        const c = this.config;
        this._t += delta;
        const t = this._t, total = this.total;

        // obrót w stronę celu
        if (this._target) {
            const dx = this._target.x - pl.position.x, dz = this._target.z - pl.position.z;
            let diff = Math.atan2(dx, dz) - pl.rotation.y;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            pl.rotation.y += diff * Math.min(1, delta * c.turnRate);
        }

        // trafienie na końcu uderzenia
        if (!this._hitDone && t >= c.windup + c.strike) {
            this._hitDone = true;
            this._onHit();
        }

        this._applyPose(av, t);

        if (t >= total) { this._t = -1; this._target = null; }
    },

    // Nakłada pozę zamachu w chwili t [s] na dowolną postać (własną lub innego gracza w multiplayerze).
    // Wołać PO avatar.update().
    _applyPose(av, t) {
        const c = this.config, total = this.total;
        // poza docelowa w danej chwili
        const U = this.POSE_UP, H = this.POSE_HIT, E = this.POSE_END, pose = [0, 0, 0, 0];
        const ease = (x) => x * x * (3 - 2 * x);
        const mix = (a, b, k) => { for (let i = 0; i < 4; i++) pose[i] = a[i] + (b[i] - a[i]) * k; };
        const arm0 = av.parts.armUpperR.rotation, low0 = av.parts.armLowerR.rotation, tor0 = av.parts.torso.rotation;
        if (t < c.windup) {
            mix([arm0.x, arm0.z, low0.x, tor0.x], U, ease(t / c.windup));
        } else if (t < c.windup + c.strike) {
            mix(U, H, Math.pow((t - c.windup) / c.strike, 0.7));     // szybkie, przyspieszające uderzenie
        } else {
            mix(H, E, ease(Math.min(1, (t - c.windup - c.strike) / c.recover)));
        }

        // waga nakładki: płynne wejście i wyjście z animacji bazowej (idle/chód)
        let w = 1;
        if (t < c.blendIn) w = ease(t / c.blendIn);
        else if (t > total - c.blendOut) w = ease(Math.max(0, (total - t) / c.blendOut));
        const lerp = (cur, tgt) => cur + (tgt - cur) * w;
        av.parts.armUpperR.rotation.x = lerp(arm0.x, pose[0]);
        av.parts.armUpperR.rotation.z = lerp(arm0.z, pose[1]);
        av.parts.armLowerR.rotation.x = lerp(low0.x, pose[2]);
        av.parts.torso.rotation.x = lerp(tor0.x, pose[3]);

    },

    // Uderzenie w grze sieciowej: drżenie od razu, łup po odpowiedzi serwera (wspólny stan roślin dla wszystkich graczy)
    _hitOnline(tgt) {
        Plants.shake(tgt);
        Multiplayer.requestHarvest({ id: Plants.eidOf(tgt), kind: tgt.kind, sp: tgt.species }, (r) => {
            if (!r.ok) {
                if (r.reason === 'dead') Inventory.toast(tgt.kind === 'tree' ? 'Z tego drzewa nic już nie spadnie' : 'Ten krzak jest już obrany');
                else if (r.reason === 'timeout') Inventory.toast('Brak odpowiedzi serwera');
                else if (r.reason === 'full') Inventory.toast('Plecak jest pełny');
                else if (r.reason === 'busy') Inventory.toast('Serwer wczytuje ekwipunek, spróbuj za chwilę');
                return;
            }
            if (!r.drops.length) { Inventory.toast(tgt.kind === 'tree' ? 'Z tego drzewa nic już nie spadnie' : 'Ten krzak jest już obrany'); return; }
            // łup trafił już do plecaka po stronie serwera (jego stan przychodzi osobno); tu tylko komunikat
            Inventory.toast('Zdobyto: ' + r.drops.map((d) => Inventory.items[d.id] ? Inventory.items[d.id].name : d.id).join(', '));
        });
    },

    _onHit() {
        const tgt = this._target;
        const wp = this._weapon;
        if (wp && wp.ranged && typeof Enemies !== 'undefined') Enemies.spawnArrow(this._player.position, this._player.rotation.y, wp.ranged);
        if (!tgt || tgt.kind === 'wolf') return;
        // sprawdź jeszcze raz zasięg (gracz mógł odejść w trakcie zamachu)
        const p = this._player.position;
        const d = Math.hypot(tgt.x - p.x, tgt.z - p.z) - tgt.r;
        if (d > this.config.reach + 0.5) return;
        for (const d of (tgt.drops || Plants.config.harvest[tgt.kind].drops)) {
            if (!Inventory.canAdd(d.id)) { Inventory.toast('Plecak jest pełny'); return; }   // zanim roślina straci zapas
        }
        if (typeof Multiplayer !== 'undefined' && Multiplayer.worldSync) { this._hitOnline(tgt); return; }   // gra sieciowa: łup losuje serwer
        const drops = Plants.hit(tgt);
        if (!drops.length) {
            Inventory.toast(tgt.kind === 'tree' ? 'Z tego drzewa nic już nie spadnie' : 'Ten krzak jest już obrany');
            return;
        }
        const got = [];
        for (const dr of drops) {
            if (Inventory.add(dr.id, dr.n) > 0) got.push(Inventory.items[dr.id].name);
            else { Inventory.toast('Plecak jest pełny'); return; }
        }
        Inventory.toast('Zdobyto: ' + got.join(', '));
    }
};
if (typeof module !== 'undefined') module.exports = Gather;
