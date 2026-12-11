// =====================================================================
//  TABLICA OGŁOSZEŃ: okno z zadaniami (osobiste i publiczne). Otwiera się po stuknięciu w tablicę (board.js).
//  Zadania publiczne: na razie jedno - "Oczyść cmentarz z nieumarłych" z przyciskiem "Szybka podróż",
//  który przenosi gracza przed wejście na (losowy) cmentarz z Europy. Nieumarłych jeszcze nie ma w grze - to na razie tylko lista i podróż.
//  Szybka podróż = zapamiętanie celu i przeładowanie gry (nowy region świata, nowe chunki), potem postać wchodzi do gry sama.
//  Nowe zadanie: dopisz do _publicList(). Zadania osobiste: _personalList() (puste, na później).
//  Dane cmentarzy: cemetery.js (OSM). Nic z tego nie jest wysyłane na nasz serwer.
// =====================================================================
const Quests = {
    isOpen: false, _tab: 'public', _cem: null, _ent: null, _near: null, _state: 'idle', _seq: 0,

    _build() {
        if (this._el) return;
        const css = document.createElement('style');
        css.textContent = `
            body.menu-open #quest-win { display: none !important; }
            #quest-win { position: fixed; inset: 0; z-index: 35; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.55); font-family: sans-serif; color: #fff; }
            #quest-win.open { display: flex; }
            #quest-win .qw-card { width: min(94vw, 520px); max-height: 86vh; box-sizing: border-box; display: flex; flex-direction: column; border-radius: 12px; background: rgba(32,24,16,.97); border: 2px solid #8a6a3a; box-shadow: 0 6px 24px rgba(0,0,0,.6); }
            #quest-win .qw-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; font-weight: bold; font-size: 18px; border-bottom: 1px solid rgba(255,255,255,.2); }
            #quest-win .qw-x { width: 36px; height: 36px; font-size: 22px; border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: transparent; color: #fff; cursor: pointer; }
            #quest-win .qw-tabs { display: flex; gap: 6px; padding: 8px 12px 0; }
            #quest-win .qw-tab { flex: 1; padding: 9px 6px; font-size: 15px; font-weight: bold; border-radius: 8px 8px 0 0; border: 2px solid #8a6a3a; border-bottom: none; background: rgba(255,255,255,.06); color: #ddd; cursor: pointer; }
            #quest-win .qw-tab.on { background: #8a6a3a; color: #fff; }
            #quest-win .qw-body { padding: 12px; overflow: auto; border-top: 2px solid #8a6a3a; }
            #quest-win .qw-q { background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.18); border-radius: 10px; padding: 12px; margin-bottom: 10px; }
            #quest-win .qw-q h3 { margin: 0 0 6px; font-size: 17px; color: #ffd98a; }
            #quest-win .qw-q p { margin: 4px 0; font-size: 14px; line-height: 1.35; color: #eee; }
            #quest-win .qw-q .qw-dim { color: #b8b0a0; font-size: 13px; }
            #quest-win .qw-row { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
            #quest-win .qw-btn { flex: 1 1 140px; min-height: 44px; padding: 8px 12px; font-size: 15px; font-weight: bold; border-radius: 10px; border: 2px solid #5fd08a; background: #1f5a3a; color: #fff; cursor: pointer; }
            #quest-win .qw-btn.sec { border-color: rgba(255,255,255,.4); background: rgba(255,255,255,.08); font-weight: normal; }
            #quest-win .qw-btn:disabled { opacity: .5; cursor: default; }
            #quest-win .qw-empty { text-align: center; color: #b8b0a0; padding: 24px 8px; font-size: 14px; }
        `;
        document.head.appendChild(css);
        const e = document.createElement('div');
        e.id = 'quest-win';
        e.innerHTML = '<div class="qw-card"><div class="qw-head"><span>Tablica ogłoszeń</span><button class="qw-x" aria-label="Zamknij">×</button></div>' +
            '<div class="qw-tabs"><button class="qw-tab" data-t="personal">Osobiste</button><button class="qw-tab" data-t="public">Publiczne</button></div><div class="qw-body"></div></div>';
        document.body.appendChild(e);
        e.addEventListener('click', (ev) => { if (ev.target === e) this.close(); });
        e.querySelector('.qw-x').addEventListener('click', () => this.close());
        e.querySelector('.qw-tabs').addEventListener('click', (ev) => { const t = ev.target.dataset && ev.target.dataset.t; if (t) { this._tab = t; this._render(); } });
        this._el = e; this._body = e.querySelector('.qw-body');
    },

    toggle() { this.isOpen ? this.close() : this.open(); },
    open() {
        this._build();
        for (const w of [typeof Inventory !== 'undefined' && Inventory, typeof Crafting !== 'undefined' && Crafting, typeof Hud !== 'undefined' && Hud, typeof Sheet !== 'undefined' && Sheet, typeof MapWin !== 'undefined' && MapWin]) if (w && w.isOpen) w.close();
        this.isOpen = true; this._el.classList.add('open');
        this._render();
        if (this._state === 'idle' || this._state === 'error') this._prepare();
    },
    close() { this.isOpen = false; if (this._el) this._el.classList.remove('open'); },

    // szukamy: najbliższego cmentarza od gracza (niezależnie od odległości) i losowego cmentarza z Europy wraz z miejscem przed wejściem
    async _prepare() {
        const seq = ++this._seq; this._state = 'loading'; this._near = null; this._render();
        try {
            if (typeof playerGroup !== 'undefined' && playerGroup && typeof geoService !== 'undefined') {
                const ll = geoService.mToLatLon(playerGroup.position.x, playerGroup.position.z);
                Cemeteries.nearest(geoService, ll.lat, ll.lon).then((n) => { if (seq !== this._seq) return; this._near = n ? { n, from: ll } : false; this._render(); }).catch(() => { if (seq === this._seq) { this._near = false; this._render(); } });
            }
            const cem = await Cemeteries.randomEurope(geoService);
            if (seq !== this._seq) return;
            if (!cem) throw new Error('nie znaleziono');
            this._cem = cem; this._render();
            this._ent = await Cemeteries.entrance(geoService, cem);
            if (seq !== this._seq) return;
            this._state = 'ready';
        } catch (e) { if (seq === this._seq) this._state = 'error'; }
        if (seq === this._seq) this._render();
    },

    _fmtKm(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',') + ' km'; },
    _mk(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; },

    _personalList() { return []; },
    _publicList() {
        const q = this._mk('div', 'qw-q');
        q.appendChild(this._mk('h3', '', 'Oczyść cmentarz z nieumarłych'));
        q.appendChild(this._mk('p', '', 'Nieumarli zalegli na starym cmentarzu. Zbierz drużynę i przepędź ich, zanim wyjdą poza jego mury.'));
        let where;
        if (this._state === 'loading' && !this._cem) where = 'Miejsce: szukam cmentarza…';
        else if (this._state === 'error' && !this._cem) where = 'Miejsce: nie udało się znaleźć cmentarza (sprawdź połączenie i spróbuj ponownie).';
        else if (this._cem) where = 'Miejsce: ' + (this._cem.name || 'cmentarz') + (this._cem.anchor ? ' (okolice: ' + this._cem.anchor + ')' : '') + (this._state === 'loading' ? ' — szukam wejścia…' : '');
        q.appendChild(this._mk('p', 'qw-dim', where));
        if (this._near) {
            const n = this._near.n, f = this._near.from;
            q.appendChild(this._mk('p', 'qw-dim', 'Najbliższy cmentarz od Ciebie: ' + this._fmtKm(n.dist) + ', ' + Cemeteries.compass(f.lat, f.lon, n.lat, n.lon) + (n.name ? ' (' + n.name + ')' : '')));
        } else if (this._near === false) q.appendChild(this._mk('p', 'qw-dim', 'Najbliższego cmentarza od Ciebie nie znaleziono (do 500 km).'));
        q.appendChild(this._mk('p', 'qw-dim', 'Nagroda: wkrótce.'));
        const row = this._mk('div', 'qw-row');
        const go = this._mk('button', 'qw-btn', this._state === 'loading' ? 'Szukam…' : 'Szybka podróż');
        go.disabled = this._state !== 'ready';
        go.addEventListener('click', () => this._travel());
        const re = this._mk('button', 'qw-btn sec', 'Inny cmentarz');
        re.disabled = this._state === 'loading';
        re.addEventListener('click', () => { this._cem = null; this._ent = null; this._state = 'idle'; this._prepare(); });
        row.append(go, re);
        q.appendChild(row);
        q.appendChild(this._mk('p', 'qw-dim', 'Podróż przeładuje grę i postawi Cię przed wejściem na cmentarz. W razie śmierci wrócisz tam, gdzie się pojawiłeś.'));
        return [q];
    },

    _render() {
        if (!this._el) return;
        for (const b of this._el.querySelectorAll('.qw-tab')) b.classList.toggle('on', b.dataset.t === this._tab);
        this._body.textContent = '';
        const list = this._tab === 'personal' ? this._personalList() : this._publicList();
        if (!list.length) this._body.appendChild(this._mk('div', 'qw-empty', 'Brak zadań osobistych. Wkrótce.'));
        for (const x of list) this._body.appendChild(x);
    },

    _travel() {
        if (this._state !== 'ready' || !this._ent || !this._cem) return;
        const t = { lat: this._ent.lat, lon: this._ent.lon, face: { lat: this._ent.faceLat, lon: this._ent.faceLon }, name: this._cem.name || 'cmentarz', charId: (typeof Multiplayer !== 'undefined' && Multiplayer.charId) || '', t: Date.now() };
        try { localStorage.setItem('woa_travel', JSON.stringify(t)); } catch (e) { if (typeof Inventory !== 'undefined') Inventory.toast('Nie mogę zapisać celu podróży'); return; }
        this._body.textContent = ''; this._body.appendChild(this._mk('div', 'qw-empty', 'Podróżuję…'));
        setTimeout(() => location.reload(), 150);
    }
};
if (typeof module !== 'undefined') module.exports = Quests;
