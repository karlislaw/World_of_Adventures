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
        if (typeof Appearance !== 'undefined') Appearance.onChange(() => this.sendLook());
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

    // Wołać po kliknięciu START
    connect() {
        const url = this.serverUrl();
        if (!url || this._socket || !this._scene) return;
        this._setHud('Łączenie z serwerem… (pierwsze uruchomienie może potrwać ok. minuty)');
        const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), this.config.loadTimeoutMs));
        Promise.race([this._loadClient(url), timeout]).then(() => {
            if (this._socket) return;
            const auth = { name: (typeof Auth !== 'undefined' && Auth.user && Auth.user.name) || 'Gracz' };
            if (typeof Auth !== 'undefined' && Auth._token) auth.token = Auth._token;
            const sock = this._socket = io(url, { auth, reconnection: true, reconnectionDelay: 2000, reconnectionDelayMax: 15000 });
            sock.on('connect', () => { this.connected = true; this._refreshHud(); this.sendLook(); });
            sock.on('disconnect', () => { this.connected = false; this._clearRemote(); this._setHud('Rozłączono, łączę ponownie…'); });
            sock.on('connect_error', (e) => this._setHud(e && e.message === 'auth' ? 'Serwer odrzucił logowanie' : 'Łączenie z serwerem…'));
            sock.on('online', (n) => { this.online = n; this._refreshHud(); });
            sock.on('players', (list) => this._onPlayers(list));
            sock.on('left', (id) => this._removeRemote(id));
            sock.on('correct', (c) => this._onCorrect(c));
            sock.on('attack', (id) => { const r = this._remote.get(id); if (r) r.atk = 0; });
        }).catch(() => this._setHud('Brak połączenia z serwerem (gra jednoosobowa)'));
    },

    // Wygląd własnej postaci (6 liczb) - przy połączeniu i po każdej zmianie w kreatorze
    sendLook() {
        if (this._socket && this.connected && typeof Appearance !== 'undefined') this._socket.emit('look', Appearance.encode(Appearance.current));
    },

    sendAttack() { if (this._socket && this.connected) this._socket.emit('attack'); },

    disconnect() {
        if (this._socket) { try { this._socket.disconnect(); } catch (e) {} this._socket = null; }
        this.connected = false;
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
            this._socket.volatile.emit('state', { lat: ll.lat, lon: ll.lon, rot: this._player.rotation.y, speed: st.speed || 0,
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
