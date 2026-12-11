// =====================================================================
//  MIEJSCOWOŚCI: prawdziwe nazwy z OSM (węzły place=city/town/village/hamlet/suburb) + herby.
//  Herb: prawdziwy z Wikidanych (właściwość P94, obraz z Wikimedia Commons), gdy węzeł OSM ma tag wikidata;
//        w innym razie herb wygenerowany z nazwy (tarcza, podział pola, godło) - zawsze ten sam dla tej samej nazwy.
//  Teren: current(x,z) mówi, na terenie której miejscowości stoi gracz (pasek na dole mapy: "Teren miasta X" + herb).
//  Odwiedzone miejscowości: tylko w localStorage telefonu (osobno dla każdej postaci). Nic nie idzie na serwer,
//  nie ma żadnej historii pozycji - zapamiętujemy wyłącznie "tu już byłeś".
//  Mapa (minimap.js) rysuje etykiety przez Places.visible(); herb tylko przy odwiedzonych.
//  Nowy rodzaj miejsca: dopisz do KIND (promień wizyty, rozmiar, od jakiego przybliżenia widać).
// =====================================================================
const Places = {
    KIND: {                                  // r: promień terytorium [m] (0 = bez terytorium), of: dopełniacz do napisu, s: rozmiar etykiety, z: najmniejsze przybliżenie mapy, od którego widać
        city:    { r: 3000, s: 15, z: 0,    of: 'miasta' },
        town:    { r: 1800, s: 13, z: 0.04, of: 'miasta' },
        suburb:  { r: 0,    s: 11, z: 0.5,  of: 'dzielnicy' },      // r = 0: tylko etykieta, nie jest osobnym terytorium
        village: { r: 900,  s: 12, z: 0.1,  of: 'wsi' },
        hamlet:  { r: 500,  s: 10, z: 0.4,  of: 'osady' }
    },
    // Strefy: niebieska (bez PvP, bezpieczna eksploracja), żółta (PvP bez utraty przedmiotów), czerwona (najwięcej potworów i surowców).
    // R = promień "terytorium" miejscowości wg jej wielkości [m]; t = odległość / R do najbliższej miejscowości (każda ma tablicę).
    // t <= blue: niebieska; t <= yellow: żółta; dalej czerwona (także dzicz poza każdym terytorium).
    // Przy pełnym kole żółta i czerwona zajmują tyle samo (yellow^2 = (1 + blue^2) / 2); blue 0,45 = ok. 20% koła, np. miasto: 2,25 km od tablicy.
    ZONE: { R: { city: 5000, town: 3000, village: 1600, hamlet: 900 }, blue: 0.45, yellow: 0.775, names: ['niebieska', 'żółta', 'czerwona'], hubKinds: { city: 1, town: 1, village: 1, hamlet: 1 } },
    TILE_ZOOM: 11,
    _all: new Map(), _tiles: new Map(), _geo: null, _visited: new Map(), _vKey: null, _t: 0, _tileKey: '', _herbs: new Map(),

    init(geo) { this._geo = geo; },

    // ---------- dane ----------
    // co klatkę z pozycją gracza (metry świata); delta w sekundach
    tick(x, z, delta) {
        this._t -= delta; if (this._t > 0 || !this._geo) return;
        this._t = 1;
        const ll = this._geo.mToLatLon(x, z), n = Math.pow(2, this.TILE_ZOOM);
        const cx = Math.floor((ll.lon + 180) / 360 * n), cy = Math.floor((1 - Math.asinh(Math.tan(ll.lat * Math.PI / 180)) / Math.PI) / 2 * n);
        const key = cx + ',' + cy;
        if (key !== this._tileKey) { this._tileKey = key; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this._load(cx + dx, cy + dy); }
        this._visit(x, z);
    },
    _load(tx, ty) {
        const key = tx + ',' + ty, st = this._tiles.get(key);
        if (st === 'loading' || st === 'ok' || (typeof st === 'number' && performance.now() < st)) return;
        this._tiles.set(key, 'loading');
        this._geo.fetchPlacesForTile(tx, ty, this.TILE_ZOOM).then(el => { this.add(el); this._tiles.set(key, 'ok'); })
            .catch(() => this._tiles.set(key, performance.now() + 60000));
    },
    // elements: węzły OSM z tagami place + name
    add(elements) {
        for (const el of elements || []) {
            const t = el.tags || {};
            if (el.type !== 'node' || !t.name || !this.KIND[t.place] || this._all.has(el.id)) continue;
            const m = this._geo.latlonToM(el.lat, el.lon);
            this._all.set(el.id, { id: el.id, name: String(t.name).slice(0, 40), kind: t.place, x: m.x, z: m.z, wd: /^Q\d+$/.test(t.wikidata || '') ? t.wikidata : null });
        }
    },

    // ---------- odwiedziny (lokalnie) ----------
    _key() { return 'woa_visited_' + ((typeof Multiplayer !== 'undefined' && Multiplayer.charId) || 'gosc'); },
    _loadVisited() {
        const k = this._key(); if (k === this._vKey) return;
        this._vKey = k; this._visited = new Map();
        try { const o = JSON.parse(localStorage.getItem(k) || '{}'); for (const id in o) this._visited.set(id, o[id]); } catch (e) { /* brak pamięci - działa bez zapisu */ }
    },
    // Na terenie której miejscowości jest punkt: najbliższa względem swojego promienia (d / r < 1); null = tereny niczyje.
    // Uproszczenie: terytorium to koło (bez granic administracyjnych) - granice gmin można dodać później pod wojny miast.
    current(x, z) {
        let best = null, bs = 1;
        for (const p of this._all.values()) {
            const r = this.KIND[p.kind].r; if (!r) continue;
            const dx = x - p.x, dz = z - p.z, sc = Math.sqrt(dx * dx + dz * dz) / r;
            if (sc < bs) { bs = sc; best = p; }
        }
        return best;
    },
    // Strefa w punkcie: { z: 0 niebieska | 1 żółta | 2 czerwona, t, hub }. Najbliższa miejscowość liczona względem jej wielkości (granice stref między miastami wychodzą naturalnie).
    zoneAt(x, z, list) {
        const Z = this.ZONE; let best = null, bt = 1e9;
        for (const p of list || this._all.values()) {
            const R = Z.R[p.kind]; if (!R) continue;
            const dx = x - p.x, dz = z - p.z, t = Math.sqrt(dx * dx + dz * dz) / R;
            if (t < bt) { bt = t; best = p; }
        }
        return { z: bt <= Z.blue ? 0 : bt <= Z.yellow ? 1 : 2, t: bt, hub: best };
    },
    _visit(x, z) {
        this._loadVisited();
        const p = this.current(x, z);
        if (p && !this._visited.has(String(p.id))) {
            this._visited.set(String(p.id), { n: p.name, t: Date.now() });
            try { const o = {}; for (const [k, v] of this._visited) o[k] = v; localStorage.setItem(this._vKey, JSON.stringify(o)); } catch (e) { }
            if (this.onVisit) this.onVisit(p);
        }
    },
    isVisited(p) { this._loadVisited(); return this._visited.has(String(p.id)); },

    // miejscowości widoczne na mapie przy danym przybliżeniu
    visible(zoom) { const r = []; for (const p of this._all.values()) if (zoom >= this.KIND[p.kind].z) r.push(p); return r; },

    // ---------- herb ----------
    // Zwraca obrazek do ctx.drawImage (canvas lub img); od razu wygenerowany, prawdziwy podmienia się, gdy się pobierze.
    herb(p) {
        let h = this._herbs.get(p.id);
        if (!h) {
            h = { img: this.drawHerb(p.name, p.kind), real: false };
            this._herbs.set(p.id, h);
            if (p.wd) this._fetchReal(p, h);
        }
        return h.img;
    },
    async _fetchReal(p, h) {
        const ck = 'woa_herb_' + p.wd;
        try {
            let file = null; try { file = localStorage.getItem(ck); } catch (e) { }
            if (file === null) {
                const r = await fetch('https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=' + p.wd + '&property=P94&format=json&origin=*');
                const j = await r.json(), c = (j.claims && j.claims.P94) || [];
                const best = c.find(x => x.rank === 'preferred') || c.find(x => x.rank !== 'deprecated');
                file = best && best.mainsnak && best.mainsnak.datavalue ? String(best.mainsnak.datavalue.value) : '';
                try { localStorage.setItem(ck, file); } catch (e) { }
            }
            if (!file) return;
            const im = new Image();
            im.onload = () => { h.img = im; h.real = true; };
            im.src = 'https://commons.wikimedia.org/wiki/Special:FilePath/' + encodeURIComponent(file) + '?width=96';
        } catch (e) { /* offline - zostaje herb generowany */ }
    },

    // Herb z nazwy: tarcza + pole (jedno- lub dwukolorowe) + godło. Zasada heraldyki: metal (złoto/srebro) na barwie i odwrotnie.
    drawHerb(name, kind) {
        const cv = document.createElement('canvas'); cv.width = 64; cv.height = 76;
        const g = cv.getContext('2d');
        let h = 2166136261; for (const ch of name) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
        const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
        const METAL = ['#e8b923', '#f1efe8'], COLOR = ['#b3262d', '#2a5db0', '#2f7d3e', '#1e1e24', '#6a3b8f'];
        const pick = (a) => a[Math.floor(rnd() * a.length)];
        const f1 = pick(rnd() < 0.8 ? COLOR : METAL);
        const f1m = METAL.indexOf(f1) >= 0;
        const f2 = pick((f1m ? COLOR : METAL).filter(c => c !== f1));
        const div = Math.floor(rnd() * 5);                 // 0 jednolite, 1 pionowy, 2 poziomy, 3 skos, 4 szewron
        const charge = Math.floor(rnd() * 5);
        const cc = f1m ? pick(COLOR) : pick(METAL);
        const shield = () => { g.beginPath(); g.moveTo(5, 5); g.lineTo(59, 5); g.lineTo(59, 38); g.quadraticCurveTo(59, 62, 32, 72); g.quadraticCurveTo(5, 62, 5, 38); g.closePath(); };
        g.save(); shield(); g.clip();
        g.fillStyle = f1; g.fillRect(0, 0, 64, 76);
        g.fillStyle = f2;
        if (div === 1) g.fillRect(32, 0, 32, 76);
        else if (div === 2) g.fillRect(0, 38, 64, 38);
        else if (div === 3) { g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 76); g.lineTo(0, 76); g.closePath(); g.fill(); }
        else if (div === 4) { g.beginPath(); g.moveTo(0, 76); g.lineTo(32, 36); g.lineTo(64, 76); g.lineTo(64, 60); g.lineTo(32, 22); g.lineTo(0, 60); g.closePath(); g.fill(); }
        g.restore();
        // godło w środku
        g.save(); g.translate(32, 36); g.fillStyle = cc; g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 1.6; g.lineJoin = 'round';
        g.beginPath();
        if (charge === 0) { for (let i = 0; i < 10; i++) { const r = i % 2 ? 6 : 14, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r + 2); } g.closePath(); }
        else if (charge === 1) { g.rect(-3.5, -14, 7, 28); g.rect(-11, -6, 22, 7); }
        else if (charge === 2) { g.moveTo(-10, 14); g.lineTo(-10, -4); g.lineTo(-10, -12); g.lineTo(-6, -12); g.lineTo(-6, -8); g.lineTo(-2, -8); g.lineTo(-2, -12); g.lineTo(2, -12); g.lineTo(2, -8); g.lineTo(6, -8); g.lineTo(6, -12); g.lineTo(10, -12); g.lineTo(10, 14); g.closePath(); g.moveTo(-3, 14); g.lineTo(-3, 5); g.arc(0, 5, 3, Math.PI, 0); g.lineTo(3, 14); }
        else if (charge === 3) { g.moveTo(0, -15); g.lineTo(10, 2); g.lineTo(5, 2); g.lineTo(12, 11); g.lineTo(2, 11); g.lineTo(2, 16); g.lineTo(-2, 16); g.lineTo(-2, 11); g.lineTo(-12, 11); g.lineTo(-5, 2); g.lineTo(-10, 2); g.closePath(); }
        else { g.arc(0, 0, 13, 0.55, Math.PI * 2 - 0.55); g.arc(5, 0, 11, Math.PI * 2 - 0.9, 0.9, true); g.closePath(); }
        g.fill('evenodd'); g.stroke(); g.restore();
        shield(); g.lineWidth = 2.5; g.strokeStyle = '#3a2e12'; g.stroke();
        return cv;
    }
};
if (typeof module !== 'undefined') module.exports = Places;
