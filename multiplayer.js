// =====================================================================
//  Multiplayer: widzenie innych graczy przez serwer Socket.io (Render)
//
//  - łączy się dopiero po kliknięciu START (i tylko zalogowany gracz),
//  - wysyła WYŁĄCZNIE pozycję postaci w grze (lat/lon punktu w świecie gry, obrót, prędkość),
//    nie śledzi niczego poza tym, co robi postać w grze; po wyjściu z gry rozłącza się,
//  - inni gracze to awatary z Player.create(), z interpolacją ruchu i podpisem z nazwą,
//  - adres serwera: Multiplayer.config.serverUrl, albo ?server=..., albo localStorage 'geo_server_url'.
//    Pusty adres = tryb jednoosobowy (nic się nie dzieje).
// =====================================================================
const Multiplayer = {
    config: {
        serverUrl: 'https://world-of-adventures-server.onrender.com',   // np. 'https://world-of-adventures-server.onrender.com'
        sendHz: 10,
        maxAvatars: 12,
        interp: 10,               // [1/s] jak szybko awatar dąży do pozycji z serwera
        maxSpeed: 6,              // do animacji chodu
        loadTimeoutMs: 70000      // Render po uśpieniu budzi się do ~1 min
    },

    connected: false,
    cloudReady: false,            // true po wczytaniu profilu z serwera: wtedy zmiany ekwipunku i wyglądu trafiają na konto
    _profileWaiters: [],
    invAuth: false,               // serwer prowadzi ekwipunek (dostaliśmy 'inv_state'); wtedy wysyłamy tylko operacje
    _opSent: 0,
    _worldOk: false,              // serwer potwierdził wspólny stan świata (dostaliśmy listę 'ents')
    _seq: 0,
    _pending: new Map(),          // seq -> { cb, timer }
    online: 0,
    _socket: null,
    _remote: new Map(),           // id -> { avatar, group, label, tx, tz, rot, speed, name }
    _scene: null, _geo: null, _player: null,
    _sendT: 0, _hud: null, _scriptPromise: null,

    serverUrl() {
        let u = this.config.serverUrl;
        try {
            if (!u && typeof location !== 'undefined') u = new URLSearchParams(location.search).get('server') || '';
            if (!u) u = localStorage.getItem('geo_server_url') || '';
        } catch (e) {}
        return (u || '').trim().replace(/\/+$/, '');
    },

    init(scene, playerGroup, geo) {
        this._scene = scene; this._player = playerGroup; this._geo = geo;
        this._buildHud();
        if (typeof Appearance !== 'undefined') Appearance.onChange(() => { if (!Appearance._fromServer) this.sendLook(); });
        if (typeof Auth !== 'undefined') Auth.onChange((u) => { if (!u) this.disconnect(); });   // wylogowanie = koniec sesji na serwerze
    },

    _buildHud() {
        if (typeof document === 'undefined' || this._hud) return;
        const el = document.createElement('div');
        el.id = 'mp-status';
        el.style.cssText = 'position:fixed;left:10px;top:10px;z-index:9;padding:3px 8px;border-radius:8px;' +
            'background:rgba(0,0,0,.45);color:#fff;font:12px sans-serif;display:none;pointer-events:none';
        document.body.appendChild(el);
        this._hud = el;
    },

    _setHud(text) {
        if (!this._hud) return;
        this._hud.style.display = text ? 'block' : 'none';
        this._hud.textContent = text || '';
    },

    _loadClient(url) {
        if (typeof io !== 'undefined') return Promise.resolve();
        if (this._scriptPromise) return this._scriptPromise;
        this._scriptPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = url + '/socket.io/socket.io.js';
            s.onload = () => resolve();
            s.onerror = () => { this._scriptPromise = null; reject(new Error('Serwer niedostępny')); };
            document.head.appendChild(s);
        });
        return this._scriptPromise;
    },

    // Wołać po kliknięciu START (gest użytkownika jest potrzebny do odnowienia tokenu Google)
    connect() {
        const url = this.serverUrl();
        if (!url || this._socket || this._connecting || !this._scene) return;
        this._connecting = true;
        this._setHud('Łączenie z serwerem… (pierwsze uruchomienie może potrwać ok. minuty)');
        const tokenP = (typeof Auth !== 'undefined') ? Auth.refreshToken() : Promise.resolve(null);   // start okienka od razu, w trakcie kliknięcia
        const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), this.config.loadTimeoutMs));
        Promise.race([Promise.all([this._loadClient(url), tokenP]), timeout]).then(() => {
            this._connecting = false;
            if (this._socket) return;
            const sock = this._socket = io(url, {
                // dane logowania są pobierane przy każdym (ponownym) połączeniu, żeby wysłać aktualny token
                auth: (cb) => cb({
                    name: (typeof Auth !== 'undefined' && Auth.user && Auth.user.name) || 'Gracz',
                    token: (typeof Auth !== 'undefined' && Auth.token()) || undefined
                }),
                reconnection: true, reconnectionDelay: 2000, reconnectionDelayMax: 15000
            });
            sock.on('connect', () => { this.connected = true; this._refreshHud(); });
            sock.on('disconnect', () => { this.connected = false; this.cloudReady = false; this._worldOk = false; this.invAuth = false; this._opSent = 0; this._failPending(); this._clearRemote(); if (typeof Enemies !== 'undefined') Enemies.clear(); this._setHud('Rozłączono, łączę ponownie…'); });
            sock.on('connect_error', (e) => {
                if (e && e.message === 'auth') { this._setHud('Serwer odrzucił logowanie (uruchom grę ponownie)'); this._resolveProfile(); }
                else this._setHud('Łączenie z serwerem…');
            });
            sock.on('online', (n) => { this.online = n; this._refreshHud(); });
            sock.on('players', (list) => this._onPlayers(list));
            sock.on('left', (id) => this._removeRemote(id));
            sock.on('correct', (c) => this._onCorrect(c));
            sock.on('attack', (id) => { const r = this._remote.get(id); if (r) r.atk = 0; });
            sock.on('profile', (p) => this._onProfile(p));
            sock.on('ents', (e) => this._onEnts(e));
            sock.on('inv_state', (s) => this._onInvState(s));
            sock.on('ent', (e) => this._onEnt(e));
            sock.on('harvest_result', (r) => this._onHarvestResult(r));
            sock.on('enemies', (l) => { if (typeof Enemies !== 'undefined') Enemies.apply(l); });
            sock.on('hp', (h) => { if (typeof Enemies !== 'undefined') Enemies.setHp(h); });
            sock.on('respawn', (c) => { this._onCorrect(c); if (typeof Enemies !== 'undefined') Enemies.onDeath(); });
            sock.on('loot', (l) => { if (typeof Enemies !== 'undefined') Enemies.onLoot(l); });
        }).catch(() => { this._connecting = false; this._setHud('Brak połączenia z serwerem (gra jednoosobowa)'); this._resolveProfile(); });
    },

    // Profil z konta (wygląd + ekwipunek zapisane w bazie). Zapis na serwerze ma pierwszeństwo przed lokalnym.
    _onProfile(p) {
        p = p || {};
        this.cloudReady = p.db !== false;
        if (this.cloudReady) {
            if (p.saved) {
                if (Array.isArray(p.look) && typeof Appearance !== 'undefined') Appearance.setFromServer(p.look);
            }
        }
        // Wygląd dla innych graczy: gdy zapis z konta istniał, serwer zna go sam; w pozostałych przypadkach wysyłamy lokalny
        if (!p.saved && typeof Appearance !== 'undefined' && Appearance.hasSaved()) this.sendLook();
        this._resolveProfile();
    },

    // Obietnica rozwiązywana po otrzymaniu profilu (albo po błędzie / czasie): menu czeka na nią przed kreatorem postaci
    whenProfile(timeoutMs) {
        if (!this.serverUrl()) return Promise.resolve();
        return new Promise((resolve) => {
            const t = setTimeout(resolve, timeoutMs || 75000);
            this._profileWaiters.push(() => { clearTimeout(t); resolve(); });
        });
    },
    _resolveProfile() { const w = this._profileWaiters; this._profileWaiters = []; for (const f of w) f(); },

    // ---- Wspólny stan świata (rośliny, kamienie): serwer jest sędzią ----
    get worldSync() { return !!(this._socket && this.connected && this._worldOk); },

    // Lista wyczerpanych obiektów regionu (po wejściu do gry / zmianie regionu): zastępuje poprzedni stan
    _onEnts(e) {
        this._worldOk = true;
        if (typeof Plants !== 'undefined') Plants.remoteDead.clear();
        if (typeof Stones !== 'undefined') Stones.clearRemote();
        for (const d of (e && Array.isArray(e.dead) ? e.dead : [])) this._applyEnt(d.id, true, d.ms, false);
    },
    // Zmiana pojedynczego obiektu (ktoś w pobliżu uderzył drzewo / podniósł kamień)
    _onEnt(e) { if (e && typeof e.id === 'string') this._applyEnt(e.id, !!e.dead, e.ms, true); },
    _applyEnt(id, dead, ms, shake) {
        const kind = id.split('|')[1];
        if (kind === 's') { if (typeof Stones !== 'undefined') Stones.applyRemote(id, dead, ms); }
        else if (typeof Plants !== 'undefined') Plants.applyRemote(id, dead, ms, shake);
    },

    // Prośba o zebranie: req = { id, kind: 'tree'|'bush'|'stone', sp? }. cb({ ok, drops, reason }) po odpowiedzi serwera.
    requestHarvest(req, cb) {
        const seq = ++this._seq;
        const timer = setTimeout(() => { this._pending.delete(seq); cb({ ok: false, reason: 'timeout' }); }, 5000);
        this._pending.set(seq, { cb, timer, id: req.id });
        this._socket.emit('harvest', { seq, id: req.id, kind: req.kind, sp: req.sp });
    },
    _onHarvestResult(r) {
        const p = r && this._pending.get(r.seq);
        if (!p) return;
        clearTimeout(p.timer);
        this._pending.delete(r.seq);
        if (!r.ok && r.reason === 'dead' && p.id) this._applyEnt(p.id, true, r.ms, false);
        p.cb(r);
    },
    _failPending() {
        for (const [, p] of this._pending) { clearTimeout(p.timer); p.cb({ ok: false, reason: 'timeout' }); }
        this._pending.clear();
    },

    // Ekwipunek prowadzi serwer: pełny stan przychodzi jako 'inv_state'. `ack` = numer ostatniej naszej operacji, którą serwer
    // uwzględnił; gdy mamy jeszcze operacje w drodze (ack < wysłane), pomijamy ten stan, bo kolejny będzie nowszy.
    _onInvState(s) {
        if (!s || !s.inv) return;
        this.invAuth = true;
        if ((s.ack || 0) >= this._opSent && typeof Inventory !== 'undefined') Inventory.importData(s.inv);
    },
    sendInvOp(op) {
        if (!this._socket || !this.connected) return;
        op.n = ++this._opSent;
        this._socket.emit('inv_op', op);
    },

    // Wygląd własnej postaci (6 liczb) - przy połączeniu i po każdej zmianie w kreatorze
    sendLook() {
        if (this._socket && this.connected && typeof Appearance !== 'undefined') this._socket.emit('look', Appearance.encode(Appearance.current));
    },

    sendAttack() { if (this._socket && this.connected) this._socket.emit('attack'); },

    disconnect() {
        if (this._socket) { try { this._socket.disconnect(); } catch (e) {} this._socket = null; }
        this.connected = false;
        this.cloudReady = false;
        this._worldOk = false;
        this.invAuth = false;
        this._opSent = 0;
        this._failPending();
        this._connecting = false;
        this._clearRemote();
        this._setHud('');
    },

    _refreshHud() { this._setHud('Online: ' + this.online); },

    _onCorrect(c) {
        if (!c || !this._geo || !this._player) return;
        const m = this._geo.latlonToM(c.lat, c.lon);
        this._player.position.x = m.x; this._player.position.z = m.z;
    },

    _onPlayers(list) {
        if (!Array.isArray(list)) return;
        const seen = new Set();
        for (const p of list.slice(0, this.config.maxAvatars)) {
            if (!p || typeof p.id !== 'string' || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
            seen.add(p.id);
            const m = this._geo.latlonToM(p.lat, p.lon);
            let r = this._remote.get(p.id);
            if (!r) r = this._addRemote(p, m);
            r.tx = m.x; r.tz = m.z; r.rot = Number.isFinite(p.rot) ? p.rot : r.rot; r.speed = p.speed || 0;
            if (typeof Appearance !== 'undefined' && Array.isArray(p.lk)) {
                const look = Appearance.decode(p.lk);
                if (!r.look || !Appearance.same(r.look, look)) { r.look = look; Player.applyAppearance(r.avatar, look); }
            }
            if (r.hl !== (p.hl || '') || r.hr !== (p.hr || '')) {      // zmiana przedmiotów w dłoniach
                r.hl = p.hl || ''; r.hr = p.hr || '';
                if (typeof Inventory !== 'undefined') Inventory._applyHeld(r.avatar, { handL: r.hl || null, handR: r.hr || null });
            }
        }
        for (const id of Array.from(this._remote.keys())) if (!seen.has(id)) this._removeRemote(id);
    },

    _addRemote(p, m) {
        const avatar = Player.create(typeof Appearance !== 'undefined' && Array.isArray(p.lk) ? Appearance.decode(p.lk) : undefined);
        const group = new THREE.Group();
        group.add(avatar.root);
        group.position.set(m.x, 0, m.z);
        const label = this._makeLabel(p.name || 'Gracz');
        group.add(label);
        this._scene.add(group);
        const r = { avatar, group, label, tx: m.x, tz: m.z, rot: p.rot || 0, speed: 0, name: p.name, y: 0, atk: -1, hl: '', hr: '', look: (typeof Appearance !== 'undefined' && Array.isArray(p.lk)) ? Appearance.decode(p.lk) : null };
        this._remote.set(p.id, r);
        return r;
    },

    _makeLabel(text) {
        const c = document.createElement('canvas'); c.width = 256; c.height = 64;
        const g = c.getContext('2d');
        g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(text, 128, 32);
        g.fillStyle = '#fff'; g.fillText(text, 128, 32);
        const tex = new THREE.CanvasTexture(c);
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
        spr.scale.set(1.6, 0.4, 1);
        spr.position.y = 2.2;
        spr.renderOrder = 10;
        return spr;
    },

    _removeRemote(id) {
        const r = this._remote.get(id);
        if (!r) return;
        this._scene.remove(r.group);
        if (r.avatar.dispose) r.avatar.dispose();
        if (r.label.material.map) r.label.material.map.dispose();
        r.label.material.dispose();
        this._remote.delete(id);
    },

    _clearRemote() { for (const id of Array.from(this._remote.keys())) this._removeRemote(id); },

    // Wołać co klatkę (po przesunięciu gracza)
    update(delta, getHeight) {
        if (!this._socket || !this._player) return;
        const c = this.config;

        // wysyłanie własnego stanu
        this._sendT += delta;
        if (this.connected && this._sendT >= 1 / c.sendHz) {
            this._sendT = 0;
            const pos = this._player.position;
            const ll = this._geo.mToLatLon(pos.x, pos.z);
            const st = (typeof playerController !== 'undefined' && playerController.state) || {};
            this._socket.volatile.emit('state', { lat: ll.lat, lon: ll.lon, rot: this._player.rotation.y, speed: st.speed || 0, rk: (typeof geoService !== 'undefined' && geoService.regionKey) || '',
                hl: (typeof Inventory !== 'undefined' && Inventory.equip.handL) || '', hr: (typeof Inventory !== 'undefined' && Inventory.equip.handR) || '' });
        }

        // interpolacja innych graczy
        const k = Math.min(1, delta * c.interp);
        for (const r of this._remote.values()) {
            const g = r.group;
            const dx = r.tx - g.position.x, dz = r.tz - g.position.z;
            if (dx * dx + dz * dz > 400) { g.position.x = r.tx; g.position.z = r.tz; }   // duży skok: bez płynięcia
            else { g.position.x += dx * k; g.position.z += dz * k; }
            const h = getHeight ? getHeight(g.position.x, g.position.z) : 0;
            g.position.y += (h - g.position.y) * Math.min(1, delta * 12);
            let dr = r.rot - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr));
            g.rotation.y += dr * k;
            const moving = Math.hypot(dx, dz) * c.interp;      // faktyczna prędkość pozorna [m/s]
            const speed = Math.min(c.maxSpeed, Math.max(r.speed, moving > 0.3 ? moving : 0));
            r.avatar.update(delta, { speed, maxSpeed: c.maxSpeed, slope: 0, grounded: true, groundHeight: getHeight || null });
            if (r.atk >= 0 && typeof Gather !== 'undefined') {      // zamach innego gracza
                r.atk += delta;
                if (r.atk >= Gather.total) r.atk = -1; else Gather._applyPose(r.avatar, r.atk);
            }
        }
    }
};
if (typeof module !== 'undefined') module.exports = Multiplayer;
