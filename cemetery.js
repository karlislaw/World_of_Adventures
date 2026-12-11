// =====================================================================
//  CMENTARZE (z OSM): wyszukiwanie najbliższego (bez limitu odległości), losowego z Europy i miejsca przed wejściem.
//  - nearest(geo, lat, lon): najbliższy cmentarz; szuka coraz szerszym promieniem (3, 10, 30, 80, 200, 500 km).
//  - randomEurope(geo): losowy cmentarz z okolic jednego z kilkudziesięciu miast Europy (losujemy miasto, potem cmentarz w promieniu 35 km).
//  - entrance(geo, cem): punkt tuż PRZED wejściem: brama (entrance / barrier=gate) przy ogrodzeniu albo punkt obrysu najbliższy drogi,
//    przesunięty ok. 8 m na zewnątrz; plus punkt, na który patrzy postać (środek cmentarza).
//  Zapytania idą przez geoService (kolejka Overpass, zapis w pamięci przeglądarki nie jest potrzebny - to pojedyncze pytania).
//  Zwracane współrzędne to lat/lon; nic nie jest wysyłane na nasz serwer.
// =====================================================================
const Cemeteries = {
    ANCHORS: [
        ['Warszawa', 52.23, 21.01], ['Kraków', 50.06, 19.94], ['Gdańsk', 54.35, 18.65], ['Berlin', 52.52, 13.40], ['Hamburg', 53.55, 9.99], ['Monachium', 48.14, 11.58],
        ['Paryż', 48.86, 2.35], ['Lyon', 45.76, 4.84], ['Londyn', 51.51, -0.13], ['Edynburg', 55.95, -3.19], ['Dublin', 53.35, -6.26], ['Amsterdam', 52.37, 4.90],
        ['Bruksela', 50.85, 4.35], ['Madryt', 40.42, -3.70], ['Barcelona', 41.39, 2.17], ['Sewilla', 37.39, -5.98], ['Lizbona', 38.72, -9.14], ['Porto', 41.15, -8.61],
        ['Rzym', 41.90, 12.50], ['Mediolan', 45.46, 9.19], ['Neapol', 40.85, 14.27], ['Wiedeń', 48.21, 16.37], ['Praga', 50.08, 14.44], ['Bratysława', 48.15, 17.11],
        ['Budapeszt', 47.50, 19.04], ['Zagrzeb', 45.81, 15.98], ['Lublana', 46.06, 14.51], ['Belgrad', 44.79, 20.45], ['Bukareszt', 44.43, 26.10], ['Sofia', 42.70, 23.32],
        ['Ateny', 37.98, 23.73], ['Saloniki', 40.64, 22.94], ['Kopenhaga', 55.68, 12.57], ['Sztokholm', 59.33, 18.07], ['Oslo', 59.91, 10.75], ['Helsinki', 60.17, 24.94],
        ['Tallin', 59.44, 24.75], ['Ryga', 56.95, 24.11], ['Wilno', 54.69, 25.28], ['Kijów', 50.45, 30.52]
    ],
    HIGHWAYS: 'residential|service|unclassified|living_street|tertiary|secondary|primary|track|pedestrian|footway|path|cycleway',
    M_LAT: 111132,

    // Własna kolejka zapytań (jedno po drugim, z przerwą), niezależna od kolejki ładowania terenu w geoService - wyszukiwanie w tle nie spowalnia gry
    _chain: Promise.resolve(),
    _q(geo, query) {
        const run = this._chain.then(() => geo._overpassTry(query));
        const pause = () => new Promise(r => setTimeout(r, 1500));
        this._chain = run.then(pause, pause);
        return run;
    },
    _dist(a, b, c, d) { const dx = (d - b) * 111320 * Math.cos((a + c) / 2 * Math.PI / 180), dz = (c - a) * 111132; return Math.hypot(dx, dz); },
    // kierunek od punktu 1 do 2 w ujęciu kompasu (N, NE, ...) - po polsku
    compass(lat1, lon1, lat2, lon2) {
        const dx = (lon2 - lon1) * Math.cos((lat1 + lat2) / 2 * Math.PI / 180), dy = lat2 - lat1;
        const a = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
        return ['północ', 'północny wschód', 'wschód', 'południowy wschód', 'południe', 'południowy zachód', 'zachód', 'północny zachód'][Math.round(a / 45) % 8];
    },
    _norm(el) {
        const t = el.tags || {};
        const lat = el.type === 'node' ? el.lat : el.center && el.center.lat, lon = el.type === 'node' ? el.lon : el.center && el.center.lon;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return { id: el.id, type: el.type, name: t.name ? String(t.name).slice(0, 60) : '', lat, lon, religion: t.religion || '' };
    },
    _around(r, lat, lon, n) {
        return `[out:json][timeout:40];(nwr["landuse"="cemetery"](around:${r},${lat},${lon});nwr["amenity"="grave_yard"](around:${r},${lat},${lon}););out center tags ${n};`;
    },

    // Najbliższy cmentarz; null tylko gdy w promieniu 500 km nie ma żadnego (albo sieć zawodzi)
    async nearest(geo, lat, lon) {
        for (const km of [3, 10, 30, 80, 200, 500]) {
            let els; try { els = await this._q(geo, this._around(km * 1000, lat, lon, 60)); } catch (e) { return null; }
            let best = null, bd = 1e12;
            for (const el of els || []) { const c = this._norm(el); if (!c) continue; const d = this._dist(lat, lon, c.lat, c.lon); if (d < bd) { bd = d; best = c; } }
            if (best) { best.dist = bd; return best; }
        }
        return null;
    },

    // Losowy cmentarz z Europy (losowe miasto z listy, potem losowy cmentarz w promieniu 35 km; do 5 prób)
    async randomEurope(geo) {
        const pool = this.ANCHORS.slice();
        for (let tries = 0; tries < 5 && pool.length; tries++) {
            const a = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
            let els; try { els = await this._q(geo, this._around(35000, a[1], a[2], 80)); } catch (e) { continue; }
            const list = (els || []).map(e => this._norm(e)).filter(Boolean);
            if (!list.length) continue;
            const c = list[Math.floor(Math.random() * list.length)];
            c.anchor = a[0];
            return c;
        }
        return null;
    },

    // Miejsce przed wejściem: { lat, lon, faceLat, faceLon, gate: bool }
    async entrance(geo, c) {
        const fallback = { lat: c.lat, lon: c.lon, faceLat: c.lat, faceLon: c.lon, gate: false };
        if (c.type === 'node') return fallback;
        let ring = null;
        try {
            const els = await this._q(geo, `[out:json][timeout:40];${c.type}(${c.id});out geom;`);
            const el = els && els[0];
            if (el && el.type === 'way' && el.geometry) ring = el.geometry.map(p => [p.lon, p.lat]);
            else if (el && el.type === 'relation' && el.members) {
                let best = null;
                for (const m of el.members) if (m.type === 'way' && m.geometry && m.role !== 'inner' && (!best || m.geometry.length > best.length)) best = m.geometry;
                if (best) ring = best.map(p => [p.lon, p.lat]);
            }
        } catch (e) { return fallback; }
        if (!ring || ring.length < 4) return fallback;

        const lat0 = c.lat, lon0 = c.lon, mLon = 111320 * Math.cos(lat0 * Math.PI / 180), mLat = this.M_LAT;
        const to = (lon, lat) => [(lon - lon0) * mLon, (lat - lat0) * mLat];
        const back = (p) => ({ lat: lat0 + p[1] / mLat, lon: lon0 + p[0] / mLon });
        const P = ring.map(p => to(p[0], p[1]));
        if (Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1]) > 1) P.push(P[0]);
        let cx = 0, cy = 0; for (const p of P) { cx += p[0]; cy += p[1]; } cx /= P.length; cy /= P.length;
        const inside = (x, y) => { let r = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r; } return r; };
        // najbliższy punkt obrysu + normalna na zewnątrz
        const edgeAt = (x, y) => {
            let bd = 1e18, bx = 0, by = 0, tx = 1, ty = 0;
            for (let i = 0; i + 1 < P.length; i++) {
                const ax = P[i][0], ay = P[i][1], dx = P[i + 1][0] - ax, dy = P[i + 1][1] - ay, l2 = dx * dx + dy * dy; if (l2 < 1e-6) continue;
                const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), qx = ax + dx * t, qy = ay + dy * t, d2 = (x - qx) * (x - qx) + (y - qy) * (y - qy);
                if (d2 < bd) { bd = d2; bx = qx; by = qy; const l = Math.sqrt(l2); tx = dx / l; ty = dy / l; }
            }
            let nx = -ty, ny = tx;
            if (inside(bx + nx * 2, by + ny * 2)) { nx = -nx; ny = -ny; }
            return { d: Math.sqrt(bd), x: bx, y: by, nx, ny };
        };
        // bramy i drogi w pobliżu
        let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9; for (const p of P) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); }
        const pad = 70, s = lat0 + (miny - pad) / mLat, n = lat0 + (maxy + pad) / mLat, w = lon0 + (minx - pad) / mLon, e = lon0 + (maxx + pad) / mLon, bb = `${s},${w},${n},${e}`;
        let gates = [], roads = [];
        try {
            const els = await this._q(geo, `[out:json][timeout:40];(node["entrance"](${bb});node["barrier"="gate"](${bb});way["highway"~"^(${this.HIGHWAYS})$"](${bb}););out geom;`);
            for (const el of els || []) {
                if (el.type === 'node') gates.push(to(el.lon, el.lat));
                else if (el.type === 'way' && el.geometry) {
                    for (let i = 0; i < el.geometry.length; i++) {
                        const a = to(el.geometry[i].lon, el.geometry[i].lat); roads.push(a);
                        if (i + 1 < el.geometry.length) { const b = to(el.geometry[i + 1].lon, el.geometry[i + 1].lat), L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.floor(L / 8); for (let j = 1; j <= k; j++) roads.push([a[0] + (b[0] - a[0]) * j / (k + 1), a[1] + (b[1] - a[1]) * j / (k + 1)]); }
                    }
                }
            }
        } catch (err) { /* bez bram i dróg: bierzemy punkt obrysu */ }
        const roadD = (x, y) => { let d = 1e12; for (const r of roads) { const q = (r[0] - x) * (r[0] - x) + (r[1] - y) * (r[1] - y); if (q < d) d = q; } return Math.sqrt(d); };
        let pick = null, gate = false;
        const gs = gates.map(g => ({ g, d: edgeAt(g[0], g[1]).d })).filter(o => o.d <= 15);
        if (gs.length) {
            gs.sort((a, b) => (roads.length ? roadD(a.g[0], a.g[1]) - roadD(b.g[0], b.g[1]) : a.d - b.d));
            const ed = edgeAt(gs[0].g[0], gs[0].g[1]); pick = { x: gs[0].g[0], y: gs[0].g[1], nx: ed.nx, ny: ed.ny }; gate = true;
        } else {
            const cand = [];
            for (let i = 0; i + 1 < P.length; i++) {
                const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.floor(L / 4));
                for (let j = 0; j < k; j++) {
                    const x = a[0] + (b[0] - a[0]) * j / k, y = a[1] + (b[1] - a[1]) * j / k;
                    cand.push({ x, y, d: roads.length ? roadD(x, y) : Math.hypot(x - cx, y - cy) });
                }
            }
            if (!cand.length) return fallback;
            const bestD = Math.min(...cand.map(o => o.d)), near = cand.filter(o => o.d <= bestD + 1.5);
            pick = near[Math.floor(near.length / 2)];                  // środek odcinka obrysu najbliższego drogi (nie narożnik)
            const ed = edgeAt(pick.x, pick.y); pick = { x: pick.x, y: pick.y, nx: ed.nx, ny: ed.ny };
            if (roads.length) {                                         // wyjście na zewnątrz: w stronę najbliższej drogi, jeśli to poza cmentarzem
                let rb = null, rd = 1e12; for (const r of roads) { const q = Math.hypot(r[0] - pick.x, r[1] - pick.y); if (q < rd) { rd = q; rb = r; } }
                if (rb && rd > 1) { const dx = (rb[0] - pick.x) / rd, dy = (rb[1] - pick.y) / rd; if (!inside(pick.x + dx * 2, pick.y + dy * 2)) { pick.nx = dx; pick.ny = dy; } }
            }
        }
        let out = [pick.x + pick.nx * 8, pick.y + pick.ny * 8];
        if (inside(out[0], out[1])) out = [pick.x + pick.nx * 16, pick.y + pick.ny * 16];
        const o = back(out), f = back([cx, cy]);
        return { lat: o.lat, lon: o.lon, faceLat: f.lat, faceLon: f.lon, gate };
    }
};
if (typeof module !== 'undefined') module.exports = Cemeteries;
