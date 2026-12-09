// =====================================================================
//  MOUNT - wierzchowiec (kapibara). Przedmiot "Kapibara" leży w plecaku; po włożeniu do okienka "Wierzchowiec"
//  (ekwipunek, pod nogami) przycisk z głową konia (nad "Podnieś") sadza postać na wierzchowcu OD RAZU;
//  ponowne stuknięcie zsadza. Jazda: szybciej niż pieszo (config.speed), animacje idle / bieg / sprint z capy_model.js,
//  postać siedzi w siodle (animacja 'ride' w player.js). Zdjęcie przedmiotu z okienka zsadza gracza.
//  Ograniczenia: na wierzchowcu nie wejdziesz do budynku i nie walczysz (zsiądź); w budynku nie wsiądziesz.
//  Użycie (main.js): Mount.init(avatar, playerGroup, playerController, cameraController) po utworzeniu postaci;
//    co klatkę PRZED avatar.update: const st = Mount.update(delta, playerController.state);  avatar.update(delta, st);
//    Mount.active mówi, czy gracz jedzie (multiplayer.js wysyła to innym graczom jako 'mt').
//  Nowy wierzchowiec: dopisz przedmiot (slots: ['mount']) w inventory.js i items.js na serwerze, model jak CapyModel.
// =====================================================================
const Mount = {
    config: { speed: 8.0, walkSpeed: 6.0, item: 'capybara', cameraLook: 1.55 },     // speed: pełna prędkość na wierzchowcu [m/s] (serwer pozwala do 9)
    active: false, _rig: null, _btn: null, _av: null, _pg: null, _pc: null, _cam: null,
    _st: { speed: 0, maxSpeed: 8, slope: 0, grounded: true, groundHeight: null, mounted: true },
    _look: 1.0,

    ICON: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">' +
        '<path d="M6 21 C6.5 15.5 7.5 12.5 9 10 L8.5 4.5 L11.5 6.5 C14.5 5.5 18 6.5 19.5 9.5 L21 12.5 L19.8 14.6 L16.8 13.6 C16.2 15.6 15 16.8 13.8 17.8 L13.8 21 Z" fill="rgba(255,255,255,.22)"/>' +
        '<circle cx="15.2" cy="9.6" r=".9" fill="#fff" stroke="none"/><path d="M9 10 C10.5 12 10.8 15 9.8 18"/></svg>',

    init(avatar, playerGroup, playerController, cameraController) {
        this._av = avatar; this._pg = playerGroup; this._pc = playerController; this._cam = cameraController;
        this._buildButton();
    },

    _buildButton() {
        if (this._btn || typeof document === 'undefined') return;
        const side = document.getElementById('act-btns');
        if (!side) return;
        const b = document.createElement('button');
        b.id = 'mount-btn';
        b.className = 'side-btn';
        b.setAttribute('aria-label', 'Wierzchowiec');
        b.innerHTML = this.ICON;
        b.addEventListener('click', () => this.toggle());
        side.insertBefore(b, side.firstChild);          // nad "Podnieś"
        const st = document.createElement('style');
        st.textContent = '#mount-btn { width: 56px; height: 56px; border-radius: 50%; border-width: 3px; opacity: .5; border-color: rgba(255,255,255,.25); }' +
            '#mount-btn svg { width: 34px; height: 34px; }' +
            '#mount-btn.ready { opacity: 1; border-color: #5fe08a; background: rgba(40,110,70,.8); }' +
            '#mount-btn.on { opacity: 1; border-color: #ffd54a; background: rgba(140,100,20,.85); box-shadow: 0 0 12px rgba(255,213,74,.8); }';
        document.head.appendChild(st);
        this._btn = b;
    },

    hasMount() { return typeof Inventory !== 'undefined' && Inventory.equip && Inventory.equip.mount === this.config.item; },

    toggle() { return this.active ? this.dismount() : this.mount(); },

    // Sadza awatara na siodle kapibary (też dla graczy zdalnych). Zwraca wysokość korzenia awatara nad ziemią.
    sit(av, rig) {
        const d = Player.config.dims;
        const hipsY = (d.footH + d.thigh + d.shin) * av.root.scale.y;          // wysokość przegubu bioder nad stopami
        const y = rig.seatY - hipsY;
        av.root.position.set(0, y, rig.seatZ);
        for (const k of Object.keys(av.weights)) av.weights[k] = k === 'ride' ? 1 : 0;      // poza siedząca od pierwszej klatki
        return y;
    },
    unsit(av, base) {
        av.root.position.set(base ? base.x : 0, base ? base.y : 0, base ? base.z : 0);
        for (const k of Object.keys(av.weights)) av.weights[k] = k === 'idle' ? 1 : 0;
    },

    // Wsiada natychmiast. Zwraca true, gdy się udało
    mount() {
        if (this.active || !this._av || !this._pg) return false;
        const toast = (t) => { if (typeof Inventory !== 'undefined') Inventory.toast(t); };
        if (!this.hasMount()) { toast('Włóż wierzchowca do okienka pod nogami (plecak)'); return false; }
        if (Inventory.isOpen || (typeof Crafting !== 'undefined' && Crafting.isOpen)) return false;
        if (typeof Buildings !== 'undefined' && Buildings._in) { toast('W budynku nie wsiądziesz na wierzchowca'); return false; }
        if (typeof Gather !== 'undefined' && Gather.attacking) return false;
        if (!this._rig) { this._rig = CapyModel.create(); this._pg.add(this._rig.root); }
        this._rig.root.visible = true;
        this.active = true;
        const av = this._av;
        this._base = { x: av.root.position.x, y: av.root.position.y, z: av.root.position.z };
        this._seatRootY = this.sit(av, this._rig);
        this._pc.speed = this.config.speed;
        this._refresh();
        return true;
    },

    dismount() {
        if (!this.active) return false;
        this.active = false;
        if (this._rig) this._rig.root.visible = false;
        if (this._av) this.unsit(this._av, this._base);
        if (this._pc) this._pc.speed = this.config.walkSpeed;
        this._refresh();
        return true;
    },

    // Co klatkę przed avatar.update(): zwraca stan dla awatara (jadący: poza 'ride', bez IK stóp)
    update(delta, ctrlState) {
        if (!this.active) {
            if (this._look > 1.0) { this._look = Math.max(1.0, this._look - delta * 2); if (this._cam) this._cam.lookHeight = this._look; }
            this._tick(delta);
            return ctrlState;
        }
        if (!this.hasMount()) { this.dismount(); return ctrlState; }               // przedmiot zdjęty z okienka
        const sp = ctrlState.speed || 0;
        this._rig.update(delta, sp);
        this._av.root.position.y = this._seatRootY + (this._rig.body.position.y - CapyModel.BODY_Y) * CapyModel.config.riderBob;   // jeździec tylko lekko się buja (mniej niż grzbiet)
        this._st.speed = 0; this._st.maxSpeed = this.config.speed;
        if (this._cam) { this._look = Math.min(this.config.cameraLook, this._look + delta * 2); this._cam.lookHeight = this._look; }
        this._tick(delta);
        return this._st;
    },

    // Wygląd przycisku: szary bez wierzchowca, zielony gdy gotowy, złoty gdy jedziemy
    _t: 0,
    _tick(delta) {
        this._t += delta; if (this._t < 0.3) return; this._t = 0; this._refresh();
    },
    _refresh() {
        if (!this._btn) return;
        this._btn.classList.toggle('on', this.active);
        this._btn.classList.toggle('ready', !this.active && this.hasMount());
    }
};
if (typeof module !== 'undefined') module.exports = Mount;
