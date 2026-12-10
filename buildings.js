// =====================================================================
//  BUILDINGS - budynki z OSM w stylu fantasy / średniowiecznym.
//  Wszystko o budynkach jest tutaj: generowanie bryły (ściany, dach, okna, drzwi, detale), wygląd i kolizje.
//  Dane o obrysie, wysokości i typie (tagi OSM) przygotowuje osm_parser.js.
//
//  Plik ładowany w DWÓCH miejscach:
//   - terrain_worker.js (importScripts)  -> Buildings.generate() zbiera siatkę budynków chunka (bez THREE!), isBlocked()
//   - index.html (główny wątek)          -> Buildings.init(), build(), resolveCollision()
//
//  Wejście generate(): ctx.ownBuildings = { cx, cz, pts, h, r, k, rs, bc } (współrzędne świata),
//    k = tag building (house, church, barn...), rs = roof:shape, bc = building:colour (#rrggbb) albo undefined.
//  Wyjście generate() (przesyłane do głównego wątku, bufory idą jako transfer):
//    { p: Float32Array (pozycje, trójkąty bez indeksów, współrzędne względem rogu chunka),
//      n: Float32Array (normalne płaskie), c: Float32Array (kolory wierzchołków),
//      cols: [ { pts:[x,z,...] (świat), bb:[minx,minz,maxx,maxz], door:{x,z,nx,nz} | null } ] }   // obrysy do kolizji + drzwi (pod przyszłe wnętrza)
//
//  Wygląd: kolory w tabeli STYLE poniżej (ściany/dach/belki wg typu budynku), kształt dachu z obrysu i tagu roof:shape.
//  Nowy typ budynku: dopisz do KINDS (typ OSM -> styl). Nowy detal: dopisz w _wallDetails / _roof.
// =====================================================================
const Buildings = {

    config: {
        sink: 1.0,            // [m] o ile budynek wchodzi w ziemię, żeby nie wisiał na zboczu
        foundation: 0.9, wallT: 0.35,      // [m] wysokość kamiennego cokołu
        floorH: 3.2,          // [m] wysokość kondygnacji (okna co kondygnację)
        eaves: 0.45,          // [m] okap dachu
        playerRadius: 0.4, cutHeight: 1.2, cutMargin: 2     // [m] promień gracza przy kolizji ze ścianami
    },

    // Style: ściany (paleta), dach (paleta), belki, cokół, pochylenie dachu, czy ma okna / belkowanie
    STYLE: {
        house:  { wall: [0xe0d2b4, 0xd8c39a, 0xcdb99a, 0xe8dcc0, 0xc9a98a], roof: [0x8a3f33, 0x7a4a3a, 0xa8553f, 0xb59a5a, 0x6b6f73], beam: 0x4a3426, stone: 0x8d8a82, pitch: 0.8, timber: true, windows: 1 },
        barn:   { wall: [0x8a6a4a, 0x7d6045, 0x94754f], roof: [0x6e4f35, 0x5e4630, 0x8a7a50], beam: 0x4a3426, stone: 0x7d7a72, pitch: 0.55, timber: false, windows: 0.25 },
        church: { wall: [0xb7b2a8, 0xaaa59b, 0xc2bdb2], roof: [0x4a5560, 0x55606b, 0x5b4a45], beam: 0x7c776d, stone: 0x8b867c, pitch: 1.15, timber: false, windows: 1 },
        stone:  { wall: [0x9a9488, 0x8f8a7e, 0xa59f92], roof: [0x55606b, 0x4a5560, 0x6b4a40], beam: 0x6f6a60, stone: 0x7f7a70, pitch: 0.45, timber: false, windows: 0.8 },
        shed:   { wall: [0x8a6a4a, 0x9a7a55, 0x7d6045], roof: [0x6e4f35, 0x5e4630], beam: 0x4a3426, stone: 0x7d7a72, pitch: 0.35, timber: false, windows: 0 }
    },
    KINDS: {
        church: 'church', chapel: 'church', cathedral: 'church', monastery: 'church', temple: 'church', mosque: 'church', synagogue: 'church',
        barn: 'barn', farm: 'barn', farm_auxiliary: 'barn', stable: 'barn', cowshed: 'barn', sty: 'barn', greenhouse: 'barn', silo: 'stone',
        industrial: 'stone', warehouse: 'stone', commercial: 'stone', retail: 'stone', office: 'stone', school: 'stone', university: 'stone', hospital: 'stone',
        civic: 'stone', public: 'stone', government: 'stone', fire_station: 'stone', train_station: 'stone', hotel: 'stone', supermarket: 'stone', kindergarten: 'stone',
        garage: 'shed', garages: 'shed', carport: 'shed', shed: 'shed', hut: 'shed', cabin: 'shed', roof: 'shed', service: 'shed', kiosk: 'shed'
    },

    // =================================================================
    //  CZĘŚĆ 1: GENEROWANIE (worker, bez THREE)
    // =================================================================
    generate(ctx) {
        const g = new _Mesh(), cols = [];
        for (const b of ctx.ownBuildings) {
            const fl = this.floorLevel(b, ctx.heightAt), minH = fl.minH, gy = fl.gy;
            try {
                const info = this._building(g, b, minH - this.config.sink, gy, ctx.ox, ctx.oz);
                if (info) cols.push(info);
            } catch (err) { /* zepsuty obrys z OSM - pomijamy ten budynek */ }
        }
        return g.finish(cols);
    },

    // Poziom podłogi budynku (gy) i najniższy punkt (minH): z wysokości terenu w narożnikach i we wnętrzu (siatka co ~2 m).
    // gy leży najwyżej 1,5 m nad najniższym narożnikiem. Wynik jest zapamiętany w b._fl (te same dane liczy teren i budynek).
    floorLevel(b, heightAt) {
        if (b._fl) return b._fl;
        const p = b.pts;
        let minH = Infinity;
        for (let i = 0; i < p.length; i += 2) { const hh = heightAt(b.cx + p[i], b.cz + p[i + 1]); if (hh < minH) minH = hh; }
        if (!isFinite(minH)) minH = heightAt(b.cx, b.cz);
        let hi = minH, bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
        for (let i = 0; i < p.length; i += 2) { bx0 = Math.min(bx0, p[i]); bx1 = Math.max(bx1, p[i]); bz0 = Math.min(bz0, p[i + 1]); bz1 = Math.max(bz1, p[i + 1]); }
        const stp = Math.max(1.5, Math.max(bx1 - bx0, bz1 - bz0) / 12);
        for (let x = bx0 + stp / 2; x < bx1; x += stp) for (let z = bz0 + stp / 2; z < bz1; z += stp) {
            if (this.padDist(p, x, z) > 0) continue;
            const hh = heightAt(b.cx + x, b.cz + z); if (isFinite(hh) && hh > hi) hi = hh;
        }
        return (b._fl = { minH, gy: Math.min(hi, minH + 1.5) });
    },
    // Odległość punktu od obrysu na zewnątrz (0 = wewnątrz); p = [x,z,...] względem tego samego początku co punkt
    padDist(p, x, z) {
        const n = p.length / 2;
        let inside = false, bd = 1e18;
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = p[2 * i], zi = p[2 * i + 1], xj = p[2 * j], zj = p[2 * j + 1];
            if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
            const dx = xj - xi, dz = zj - zi, l2 = dx * dx + dz * dz;
            let t = l2 > 0 ? ((x - xi) * dx + (z - zi) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
            const qx = xi + dx * t - x, qz = zi + dz * t - z, d2 = qx * qx + qz * qz; if (d2 < bd) bd = d2;
        }
        return inside ? 0 : Math.sqrt(bd);
    },
    // Teren pod budynkiem jest wyrównany do podłogi (pad) wraz z pasem 1 m wokół, dalej płynnie wraca do terenu
    config_pad: { margin: 1.0, fade: 1.0, drop: 0.12 },
    // Zmienia siatkę wysokości chunka (worker): hg[(z+1)*G+(x+1)], indeksy x,z in [-1..C+1]
    flattenGrid(hg, G, ox, oz, C, near, heightAt) {
        const P = this.config_pad;
        for (const b of near) {
            if (!b.pts || b.pts.length < 6) continue;
            let fl; try { fl = this.floorLevel(b, heightAt); } catch (e) { continue; }
            if (!b._bb) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < b.pts.length; i += 2) { x0 = Math.min(x0, b.pts[i]); x1 = Math.max(x1, b.pts[i]); z0 = Math.min(z0, b.pts[i + 1]); z1 = Math.max(z1, b.pts[i + 1]); } b._bb = [b.cx + x0, b.cz + z0, b.cx + x1, b.cz + z1]; }
            if (ox + C + 1 < b._bb[0] - P.margin - 1 || ox - 1 > b._bb[2] + P.margin + 1 || oz + C + 1 < b._bb[1] - P.margin - 1 || oz - 1 > b._bb[3] + P.margin + 1) continue;
            const y = fl.gy - P.drop;
            for (let z = -1; z <= C + 1; z++) for (let x = -1; x <= C + 1; x++) {
                const dd = this.padDist(b.pts, ox + x - b.cx, oz + z - b.cz);
                if (dd <= P.margin) hg[(z + 1) * G + (x + 1)] = y;
            }
        }
    },
    // Główny wątek: wysokość terenu z uwzględnieniem wyrównania pod budynkami (spójna z siatką z workera)
    padTerrain(x, z, terrainY) {
        const P = this.config_pad;
        for (const ent of this._live) for (const c of ent.cols) {
            if (c.gy == null) continue;
            const bb = c.bb; if (x < bb[0] - P.margin - P.fade - 0.1 || x > bb[2] + P.margin + P.fade + 0.1 || z < bb[1] - P.margin - P.fade - 0.1 || z > bb[3] + P.margin + P.fade + 0.1) continue;
            const dd = this.padDist(c.pts, x, z), y = c.gy - P.drop;
            if (dd <= P.margin) return y;
            if (dd < P.margin + P.fade) { const w = (dd - P.margin) / P.fade; return y + (terrainY - y) * w; }
        }
        return terrainY;
    },

    // bufory do transferu z workera
    transferList(data) { return data ? [data.p.buffer, data.n.buffer, data.c.buffer] : []; },

    // Czy punkt jest zajęty przez budynek (z marginesem). Używane przez rośliny.
    // near - lista budynków { cx, cz, r } z okolicy chunka
    isBlocked(near, gx, gz, margin) {
        for (const b of near) {
            const dx = gx - b.cx, dz = gz - b.cz;
            const rr = b.r + margin;
            if (dx * dx + dz * dz < rr * rr) return true;
        }
        return false;
    },

    _hash(x, z) { let h = (Math.floor(x * 7.3) * 374761393 + Math.floor(z * 5.1) * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; },
    _rgb(hex, k) { k = k || 1; return [Math.min(1, (hex >> 16 & 255) / 255 * k), Math.min(1, (hex >> 8 & 255) / 255 * k), Math.min(1, (hex & 255) / 255 * k)]; },
    _pick(arr, r) { return arr[Math.min(arr.length - 1, Math.floor(r * arr.length))]; },

    // Jeden budynek: ściany z cokołem, belki, okna, drzwi, dach, komin. Zwraca wpis do kolizji.
    _building(g, b, baseY, groundY, ox, oz) {
        const C = this.config;
        let pts = b.pts.slice();
        const n = pts.length / 2;
        if (n < 3) return null;
        // obrys przeciwnie do wskazówek (A>0), żeby normalne "na zewnątrz" liczyły się jednakowo
        let A = 0;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; A += pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1]; }
        if (Math.abs(A) < 4) return null;
        if (A < 0) { const r = []; for (let i = n - 1; i >= 0; i--) r.push(pts[2 * i], pts[2 * i + 1]); pts = r; A = -A; }
        const area = A / 2;

        const seed = this._hash(b.cx, b.cz), seed2 = this._hash(b.cz + 11.7, b.cx - 3.3);
        const kind = this.KINDS[b.k] || (b.k === 'yes' || !b.k ? (area > 450 ? 'stone' : area < 14 ? 'shed' : 'house') : 'house');
        const S = this.STYLE[kind];
        const custom = typeof b.bc === 'string' && /^#[0-9a-f]{6}$/i.test(b.bc) ? parseInt(b.bc.slice(1), 16) : null;
        const wallHex = custom != null ? custom : this._pick(S.wall, seed), wallVar = 0.94 + seed2 * 0.1;
        const wallCol = this._rgb(wallHex, wallVar), stoneCol = this._rgb(S.stone, 0.92 + seed * 0.12), beamCol = this._rgb(S.beam), glass = this._rgb(0x1b2430), doorCol = this._rgb(0x4a3020);
        const roofHex = this._pick(S.roof, seed2), roofCol = this._rgb(roofHex);
        const topY = groundY + Math.max(3, b.h), yB = baseY, yF = groundY + C.foundation;
        const ox0 = b.cx - ox, oz0 = b.cz - oz;        // środek budynku względem rogu chunka
        const P = (lx, lz) => [ox0 + lx, 0, oz0 + lz];

        // ---- ściany: cokół + ściana + belki + okna ----
        let longest = -1, longL = 0, doorEdge = -1;
        const E = [];
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, x0 = pts[2 * i], z0 = pts[2 * i + 1], x1 = pts[2 * j], z1 = pts[2 * j + 1];
            const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
            if (L < 0.05) continue;
            const e = { x0, z0, x1, z1, L, ux: dx / L, uz: dz / L, nx: dz / L, nz: -dx / L };
            E.push(e);
            if (L > longL) { longL = L; longest = E.length - 1; }
        }
        // drzwi: na jednej z dłuższych ścian (deterministycznie); z reguły na najdłuższej
        if (E.length) { doorEdge = longest; const alt = E.findIndex((e, k) => k !== longest && e.L > longL * 0.85); if (alt >= 0 && seed > 0.6) doorEdge = alt; if (longL < 2.2) doorEdge = -1; }
        let door = null;
        const floors = Math.max(1, Math.round((topY - yF) / C.floorH));
        const T = C.wallT;
        E.forEach((e, ei) => {
            const fh = (topY - yF) / floors;
            const isDoor = ei === doorEdge;
            // otwory (dziury w ścianie): drzwi + okna; a,b wzdłuż krawędzi, ya,yb wysokość
            const holes = [];
            const dc = e.L * (0.3 + 0.4 * this._hash(b.cx + ei, b.cz)), dh = Math.min(2.2, fh * 0.75);
            if (isDoor) holes.push({ a: dc - 0.55, b: dc + 0.55, ya: groundY + 0.1, yb: groundY + 0.1 + dh, door: true });
            if (S.windows > 0 && e.L > 2.4) {
                const per = Math.max(1, Math.floor((e.L - 0.8) / (kind === 'church' ? 4.2 : 2.7)));
                const tall = kind === 'church', hw = tall ? 0.4 : 0.5;
                for (let f = 0; f < floors; f++) for (let k = 0; k < per; k++) {
                    const c = e.L * (k + 0.5) / per;
                    if (isDoor && f === 0 && Math.abs(c - dc) < 1.5) continue;
                    if (this._hash(b.cx + ei * 3 + k, b.cz + f) > S.windows) continue;
                    const y0 = yF + f * fh + 0.9;
                    holes.push({ a: c - hw, b: c + hw, ya: y0, yb: y0 + (tall ? 2.0 : 1.2) });
                }
            }
            const q = (y0, y1, col, off) => this._wallStrip(g, ox0, oz0, e, y0, y1, col, off || 0, holes);
            q(yB, yF, stoneCol);                              // cokół (od dołu schowany w ziemi)
            for (let f = 0; f < floors; f++) {
                const y0 = yF + f * fh, y1 = y0 + fh;
                const bandH = f > 0 && S.timber ? 0.22 : 0;
                q(y0, y1, wallCol);
                if (bandH) this._wallQuad(g, ox0, oz0, e, y0 - bandH / 2, y0 + bandH / 2, beamCol, 0.05);   // belka stropowa
            }
            // cokół lekko wystaje przed ścianę (grubość muru widoczna u dołu)
            this._plinth(g, ox0, oz0, e, yF, stoneCol, holes);
            if (S.timber && e.L > 3) {                          // słupy belkowania: narożniki + co ~2,8 m
                const m = Math.max(0, Math.round(e.L / 2.8) - 1);
                for (let k = 0; k <= m + 1; k++) { const t = k / (m + 1); if (!this._inHole(holes, t * e.L, 0.1)) this._post(g, ox0, oz0, e, t * e.L, 0.14, yF, topY, beamCol); }
            } else { this._post(g, ox0, oz0, e, 0.1, 0.12, yF, topY, stoneCol); this._post(g, ox0, oz0, e, e.L - 0.1, 0.12, yF, topY, stoneCol); }
            for (const h of holes) {
                this._reveal(g, ox0, oz0, e, h, T, h.door ? doorCol : glass, beamCol, wallCol, stoneCol, !h.door);
                if (h.door) {
                    door = { x: b.cx + e.x0 + e.ux * dc, z: b.cz + e.z0 + e.uz * dc, nx: e.nx, nz: e.nz, ux: e.ux, uz: e.uz, hw: 0.55, y: groundY + 0.1, fy: groundY + 0.105, st: { top: groundY + 0.1, hw: 0.8, depth: 0.55 } };   // st: stopień przed drzwiami (na nim można stanąć)
                    this._step(g, ox0, oz0, e, dc, stoneCol, yB, groundY + 0.1);   // równo z progiem drzwi
                }
            }
        });

        // ---- podłoga wnętrza (tylko gdy są drzwi) ----
        if (door) {
            const idx = this._earClip(pts, n), fy = door.fy, fc = this._rgb(0x6a4d34, 0.9 + seed * 0.2);
            for (let i = 0; i < idx.length; i += 3) {
                const a = idx[i], b2 = idx[i + 1], c2 = idx[i + 2];
                g.floorTri([ox0 + pts[2 * a], fy, oz0 + pts[2 * a + 1]], [ox0 + pts[2 * b2], fy, oz0 + pts[2 * b2 + 1]], [ox0 + pts[2 * c2], fy, oz0 + pts[2 * c2 + 1]], fc);
            }
        }

        // ---- piętro + schody (gdy budynek ma 2+ kondygnacje i prosty, dość duży obrys) ----
        let stairs = null;
        if (door && floors >= 2) stairs = this._upper(g, { pts, n, area, ox0, oz0, door, bcx: b.cx, bcz: b.cz, topY, seed });

        // ---- dach ----
        const roofPts = pts.slice();
        this._roof(g, { pts: roofPts, n, area, ox0, oz0, topY, kind, S, wallCol, roofCol, roofHex, beamCol, stoneCol, seed, seed2, rs: b.rs, wallH: topY - groundY });

        // kolizja: obrys w świecie + drzwi
        let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9;
        const wp = [];
        for (let i = 0; i < n; i++) { const x = b.cx + pts[2 * i], z = b.cz + pts[2 * i + 1]; wp.push(x, z); minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
        return { pts: wp, bb: [minx, minz, maxx, maxz], door, stairs, gy: groundY };
    },

    // Piętro: strop z otworem na schody + prosty bieg schodów wzdłuż dłuższej osi. Zwraca opis do kolizji albo null.
    _upper(g, r) {
        const { pts, n, area, ox0, oz0, door } = r, C = this.config;
        // wypukły obrys?
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, k = (i + 2) % n;
            if ((pts[2 * j] - pts[2 * i]) * (pts[2 * k + 1] - pts[2 * j + 1]) - (pts[2 * j + 1] - pts[2 * i + 1]) * (pts[2 * k] - pts[2 * j]) < -1e-6) return null;
        }
        // oś: najdłuższa krawędź
        let L = 0, ax = 1, az = 0;
        for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = pts[2 * j] - pts[2 * i], dz = pts[2 * j + 1] - pts[2 * i + 1], l = Math.hypot(dx, dz); if (l > L) { L = l; ax = dx / l; az = dz / l; } }
        const px = -az, pz = ax;
        let t0 = 1e9, t1 = -1e9, u0 = 1e9, u1 = -1e9;
        for (let i = 0; i < n; i++) { const t = pts[2 * i] * ax + pts[2 * i + 1] * az, u = pts[2 * i] * px + pts[2 * i + 1] * pz; t0 = Math.min(t0, t); t1 = Math.max(t1, t); u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
        if (area / ((t1 - t0) * (u1 - u0)) < 0.8) return null;       // zbyt nieregularny
        const fy = door.fy, rise = 3.0, riser = 0.2, tread = 0.27, steps = Math.round(rise / riser), run = steps * tread, w = 1.1, y1 = fy + rise;
        if (r.topY - y1 < 2.4 || t1 - t0 < run + 2.6 || u1 - u0 < 3.4) return null;
        const M = C.wallT + 0.05;
        // odległość punktu do obrysu i test wnętrza (obrys wypukły CCW)
        const inside = (x, z, m) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n, ex = pts[2 * j] - pts[2 * i], ez = pts[2 * j + 1] - pts[2 * i + 1], l = Math.hypot(ex, ez) || 1; if ((ex * (z - pts[2 * i + 1]) - ez * (x - pts[2 * i])) / l < m) return false; } return true; };
        const dpx = door.x - r.bcx - door.nx * 1.3, dpz = door.z - r.bcz - door.nz * 1.3;     // punkt tuż za drzwiami
        let best = null;
        for (const dir of [1, -1]) for (const sd of [1, -1]) {
            // dir: kierunek wspinaczki wzdłuż osi; szczyt schodów 1,4 m od ściany końcowej (miejsce na podest)
            const topT = dir > 0 ? t1 - 1.4 : t0 + 1.4, botT = topT - dir * run, uc = sd > 0 ? u1 - M - w / 2 : u0 + M + w / 2;
            const bx = ax * botT + px * uc, bz = az * botT + pz * uc;
            const fa = [ax * dir, az * dir];                                    // kierunek biegu
            const pt = (tt, uu) => [bx + fa[0] * tt + px * uu, bz + fa[1] * tt + pz * uu];
            let ok = true;
            for (const [tt, uu] of [[0, -w / 2], [0, w / 2], [run, -w / 2], [run, w / 2]]) { const q = pt(tt, uu); if (!inside(q[0], q[1], M - 0.03)) ok = false; }
            for (const [tt, uu] of [[-0.9, 0], [run + 0.8, 0]]) { const q = pt(tt, uu); if (!inside(q[0], q[1], 0.45)) ok = false; }
            if (!ok) continue;
            // punkt za drzwiami musi być wolny od schodów (z zapasem)
            const dd = (() => { const tt = (dpx - bx) * fa[0] + (dpz - bz) * fa[1], uu = (dpx - bx) * px + (dpz - bz) * pz; const ex = Math.max(-tt, 0, tt - run), eu = Math.max(Math.abs(uu) - w / 2, 0); return Math.hypot(ex, eu); })();
            if (dd < 1.1) continue;
            if (!best || dd > best.dd) best = { dd, bx, bz, fa };
        }
        if (!best) return null;
        const { bx, bz, fa } = best, qx = -fa[1], qz = fa[0];                  // qx,qz: prostopadła do biegu
        // schody w lokalnych współrzędnych budynku -> bufor (przesunięcie o ox0,oz0)
        const V = (tt, uu, y) => [ox0 + bx + fa[0] * tt + qx * uu, y, oz0 + bz + fa[1] * tt + qz * uu];
        const wood = this._rgb(0x7a5a3a, 0.95 + r.seed * 0.1), dark = this._rgb(0x5a4128), floorC = this._rgb(0x6a4d34, 0.9 + r.seed * 0.2);
        const hw = w / 2;
        for (let k = 0; k < steps; k++) {
            const ta = k * tread, tb = ta + tread, ya = fy + riser * k, yb = fy + riser * (k + 1);
            g.quad2(V(ta, -hw, yb), V(tb, -hw, yb), V(tb, hw, yb), V(ta, hw, yb), wood, [0, 1, 0]);          // stopień (góra)
            g.quad2(V(ta, -hw, ya), V(ta, hw, ya), V(ta, hw, yb), V(ta, -hw, yb), dark, [-fa[0], 0, -fa[1]]);  // podstopień
            g.quad2(V(ta, -hw, fy), V(tb, -hw, fy), V(tb, -hw, yb), V(ta, -hw, yb), dark, [-qx, 0, -qz]);      // bok
            g.quad2(V(ta, hw, fy), V(tb, hw, fy), V(tb, hw, yb), V(ta, hw, yb), dark, [qx, 0, qz]);
        }
        g.quad2(V(run, -hw, fy), V(run, hw, fy), V(run, hw, y1), V(run, -hw, y1), dark, [fa[0], 0, fa[1]]);     // tył ostatniego stopnia
        // strop: obrys przycięty prostokątem otworu (4 wypukłe kawałki)
        const poly = []; for (let i = 0; i < n; i++) poly.push([pts[2 * i], pts[2 * i + 1]]);
        const sx = bx, sz = bz;
        const hp = (nx, nz, c) => ({ nx, nz, c: c + 0 });               // zostaje n·p >= c
        const dotS = (nx, nz) => nx * sx + nz * sz;
        const A = [hp(-fa[0], -fa[1], -dotS(fa[0], fa[1]))];                                 // t <= 0
        const B = [hp(fa[0], fa[1], dotS(fa[0], fa[1]) + run)];                              // t >= run
        const mid = [hp(fa[0], fa[1], dotS(fa[0], fa[1])), hp(-fa[0], -fa[1], -(dotS(fa[0], fa[1]) + run))];
        const Cc = mid.concat([hp(-qx, -qz, -(dotS(qx, qz) - hw))]);                         // 0<=t<=run, u <= -hw
        const D = mid.concat([hp(qx, qz, dotS(qx, qz) + hw)]);                               // u >= hw
        for (const planes of [A, B, Cc, D]) {
            let q = poly;
            for (const h of planes) q = this._clip(q, h);
            for (let i = 1; i + 1 < q.length; i++) {
                const a = q[0], b2 = q[i], c2 = q[i + 1];
                g.tri([ox0 + a[0], y1, oz0 + a[1]], [ox0 + b2[0], y1, oz0 + b2[1]], [ox0 + c2[0], y1, oz0 + c2[1]], floorC, [0, -1, 0]);      // góra (jak podłoga: odwracana)
                g.tri([ox0 + a[0], y1, oz0 + a[1]], [ox0 + b2[0], y1, oz0 + b2[1]], [ox0 + c2[0], y1, oz0 + c2[1]], floorC, [0, 1, 0]);       // spód
            }
        }
        // krawędzie otworu (grubość stropu)
        const th = 0.2;
        g.quad2(V(0, -hw, y1 - th), V(run, -hw, y1 - th), V(run, -hw, y1), V(0, -hw, y1), dark, [-qx, 0, -qz]);
        g.quad2(V(0, hw, y1 - th), V(run, hw, y1 - th), V(run, hw, y1), V(0, hw, y1), dark, [qx, 0, qz]);
        g.quad2(V(0, -hw, y1 - th), V(0, hw, y1 - th), V(0, hw, y1), V(0, -hw, y1), dark, [-fa[0], 0, -fa[1]]);
        // opis do kolizji (współrzędne świata: bottom centre, kierunek biegu, prostopadła)
        return { x: r.bcx + bx, z: r.bcz + bz, ax: fa[0], az: fa[1], px: qx, pz: qz, run, w, rise, y1 };
    },
    // obcina wypukły wielokąt [[x,z],...] do półpłaszczyzny n·p >= c
    _clip(poly, h) {
        const out = [], m = poly.length;
        for (let i = 0; i < m; i++) {
            const a = poly[i], b = poly[(i + 1) % m], da = h.nx * a[0] + h.nz * a[1] - h.c, db = h.nx * b[0] + h.nz * b[1] - h.c;
            if (da >= 0) out.push(a);
            if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
        }
        return out;
    },

    // Pas ściany z dziurami: kawałki poza otworami + nad/pod otworami
    _wallStrip(g, ox0, oz0, e, y0, y1, col, off, holes) {
        const hs = holes.filter(h => h.yb > y0 && h.ya < y1).sort((p, q) => p.a - q.a);
        const seg = (a, b, ya, yb) => { if (b - a < 0.01 || yb - ya < 0.01) return; this._wallPart(g, ox0, oz0, e, a, b, ya, yb, col, off); };
        let x = 0;
        for (const h of hs) {
            seg(x, h.a, y0, y1);
            seg(h.a, h.b, y0, Math.max(y0, h.ya));
            seg(h.a, h.b, Math.min(y1, h.yb), y1);
            x = Math.max(x, h.b);
        }
        seg(x, e.L, y0, y1);
    },
    _wallPart(g, ox0, oz0, e, a, b, y0, y1, col, off) {
        const P = (s, y) => [ox0 + e.x0 + e.ux * s + e.nx * off, y, oz0 + e.z0 + e.uz * s + e.nz * off];
        g.quad(P(a, y0), P(b, y0), P(b, y1), P(a, y1), col, [e.nx, 0, e.nz]);
    },
    _inHole(holes, s, w) { return holes.some(h => s + w > h.a && s - w < h.b); },
    // Cokół wystaje o 8 cm: pionowy pas + górna półka (pomija otwór drzwi)
    _plinth(g, ox0, oz0, e, yF, col, holes) {
        const o = 0.08, P = (s, y, off) => [ox0 + e.x0 + e.ux * s + e.nx * off, y, oz0 + e.z0 + e.uz * s + e.nz * off];
        // półka nie może przecinać drzwi: dzielimy ją na kawałki poza otworami sięgającymi poniżej półki
        const cuts = holes.filter(h => h.ya < yF + 0.05).sort((p, q) => p.a - q.a);
        let x = 0;
        const seg = (a, b) => { if (b - a > 0.02) g.quad(P(a, yF + 0.02, o), P(b, yF + 0.02, o), P(b, yF + 0.02, 0), P(a, yF + 0.02, 0), col, [0, 1, 0]); };
        for (const h of cuts) { seg(x, h.a); x = Math.max(x, h.b); }
        seg(x, e.L);
    },
    // Wnęka otworu: boki, nadproże, parapet (grubość muru T) + szyba/skrzydło cofnięte w głąb + ramka z przodu
    _reveal(g, ox0, oz0, e, h, T, fill, frame, wallCol, stoneCol, window_) {
        const P = (s, y, off) => [ox0 + e.x0 + e.ux * s + e.nx * off, y, oz0 + e.z0 + e.uz * s + e.nz * off];
        const dark = [wallCol[0] * 0.72, wallCol[1] * 0.72, wallCol[2] * 0.72];
        const d = window_ ? T * 0.8 : T * 0.6, fr = 0.1;
        // boki
        g.quad(P(h.a, h.ya, 0), P(h.a, h.ya, -T), P(h.a, h.yb, -T), P(h.a, h.yb, 0), dark, [e.ux, 0, e.uz]);
        g.quad(P(h.b, h.ya, -T), P(h.b, h.ya, 0), P(h.b, h.yb, 0), P(h.b, h.yb, -T), dark, [-e.ux, 0, -e.uz]);
        // nadproże (od dołu) i parapet / próg (od góry)
        g.quad(P(h.a, h.yb, 0), P(h.a, h.yb, -T), P(h.b, h.yb, -T), P(h.b, h.yb, 0), dark, [0, -1, 0]);
        g.quad(P(h.a, h.ya, -T), P(h.a, h.ya, 0), P(h.b, h.ya, 0), P(h.b, h.ya, -T), stoneCol, [0, 1, 0]);
        // szyba / skrzydło drzwi w głębi
        if (window_) g.quad(P(h.a, h.ya, -d), P(h.b, h.ya, -d), P(h.b, h.yb, -d), P(h.a, h.yb, -d), fill, [e.nx, 0, e.nz]);   // szyba (skrzydło drzwi jest ruchome - patrz update)
        // ramka (cztery belki wokół otworu, z przodu ściany)
        const o = 0.03, bar = (a, b, ya, yb) => g.quad(P(a, ya, o), P(b, ya, o), P(b, yb, o), P(a, yb, o), frame, [e.nx, 0, e.nz]);
        bar(h.a - fr, h.a, h.ya - fr, h.yb + fr); bar(h.b, h.b + fr, h.ya - fr, h.yb + fr);
        bar(h.a, h.b, h.yb, h.yb + fr); if (window_) bar(h.a, h.b, h.ya - fr, h.ya);
    },
    // Pionowy pas ściany [y0,y1] wzdłuż krawędzi e, przesunięty o off na zewnątrz
    _wallQuad(g, ox0, oz0, e, y0, y1, col, off) {
        const ax = ox0 + e.x0 + e.nx * off, az = oz0 + e.z0 + e.nz * off, bx = ox0 + e.x1 + e.nx * off, bz = oz0 + e.z1 + e.nz * off;
        g.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, [e.nx, 0, e.nz]);
    },
    // Słup (cienka belka pionowa) w odległości s od początku krawędzi
    _post(g, ox0, oz0, e, s, w, y0, y1, col) {
        const o = 0.06, a = Math.max(0, s - w / 2), b = Math.min(e.L, s + w / 2);
        const ax = ox0 + e.x0 + e.ux * a + e.nx * o, az = oz0 + e.z0 + e.uz * a + e.nz * o, bx = ox0 + e.x0 + e.ux * b + e.nx * o, bz = oz0 + e.z0 + e.uz * b + e.nz * o;
        g.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, [e.nx, 0, e.nz]);
    },
    // Otwór (okno/drzwi) o połowie szerokości hw wokół punktu c: ciemna płyta + ramka z belki
    _opening(g, ox0, oz0, e, c, hw, y0, y1, fill, frame, off, mullion) {
        const fr = 0.1;
        const quad = (a, b, ya, yb, col, o) => {
            const ax = ox0 + e.x0 + e.ux * a + e.nx * o, az = oz0 + e.z0 + e.uz * a + e.nz * o, bx = ox0 + e.x0 + e.ux * b + e.nx * o, bz = oz0 + e.z0 + e.uz * b + e.nz * o;
            g.quad([ax, ya, az], [bx, ya, bz], [bx, yb, bz], [ax, yb, az], col, [e.nx, 0, e.nz]);
        };
        quad(c - hw - fr, c + hw + fr, y0 - fr, y1 + fr, frame, off - 0.02);   // ramka
        quad(c - hw, c + hw, y0, y1, fill, off);                               // szyba / skrzydło
        if (mullion) quad(c - 0.03, c + 0.03, y0, y1, frame, off + 0.01);   // słupek okna
    },
    _step(g, ox0, oz0, e, c, col, yB, yTop) {   // kamienny stopień przed drzwiami (od dołu sięga ziemi na stoku)
        const ax = ox0 + e.x0 + e.ux * (c - 0.8), az = oz0 + e.z0 + e.uz * (c - 0.8), bx = ox0 + e.x0 + e.ux * (c + 0.8), bz = oz0 + e.z0 + e.uz * (c + 0.8), d = 0.55;
        const ox = e.nx * d, oz = e.nz * d;
        g.quad([ax, yTop, az], [bx, yTop, bz], [bx + ox, yTop, bz + oz], [ax + ox, yTop, az + oz], col, [0, 1, 0]);
        g.quad([ax + ox, yB, az + oz], [bx + ox, yB, bz + oz], [bx + ox, yTop, bz + oz], [ax + ox, yTop, az + oz], col, [e.nx, 0, e.nz]);
        g.quad([ax, yB, az], [ax + ox, yB, az + oz], [ax + ox, yTop, az + oz], [ax, yTop, az], col, [-e.ux, 0, -e.uz]);
        g.quad([bx + ox, yB, bz + oz], [bx, yB, bz], [bx, yTop, bz], [bx + ox, yTop, bz + oz], col, [e.ux, 0, e.uz]);
    },

    // ---- dach: dwuspadowy / czterospadowy / piramidowy (obrys ~prostokątny), wachlarz (gwiaździsty), płaski z attyką (reszta) ----
    _roof(g, r) {
        const C = this.config, { pts, n, area, ox0, oz0, topY, S, roofCol, seed, kind } = r;
        // minimalny prostokąt obejmujący (OBB) po kierunkach krawędzi
        let best = null;
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, dx = pts[2 * j] - pts[2 * i], dz = pts[2 * j + 1] - pts[2 * i + 1], L = Math.hypot(dx, dz);
            if (L < 0.5) continue;
            const ux = dx / L, uz = dz / L;
            let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
            for (let k = 0; k < n; k++) { const a = pts[2 * k] * ux + pts[2 * k + 1] * uz, b = -pts[2 * k] * uz + pts[2 * k + 1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
            const ar = (a1 - a0) * (b1 - b0);
            if (!best || ar < best.ar) best = { ar, ux, uz, a0, a1, b0, b1 };
        }
        if (!best) return;
        const rectish = area / best.ar > 0.8 && n <= 10;
        let shape = r.rs === 'flat' || r.rs === 'skillion' ? 'flat' : null;
        if (rectish && shape !== 'flat') {
            // oś długa U i prostopadła V (V = (-Uz, Ux)); zakresy współrzędnych w tych osiach
            let U, la0, la1, lb0, lb1;
            if (best.a1 - best.a0 >= best.b1 - best.b0) { U = [best.ux, best.uz]; la0 = best.a0; la1 = best.a1; lb0 = best.b0; lb1 = best.b1; }
            else { U = [-best.uz, best.ux]; la0 = best.b0; la1 = best.b1; lb0 = -best.a1; lb1 = -best.a0; }
            const A2 = (la1 - la0) / 2, B2 = (lb1 - lb0) / 2;
            const hip = r.rs === 'hipped' || r.rs === 'pyramidal' || r.rs === 'half-hipped' || (r.rs !== 'gabled' && (kind === 'house' && seed > 0.62));
            const squareish = B2 / A2 > 0.8;
            this._roofRect(g, { ox0, oz0, topY, ca: (la0 + la1) / 2, cb: (lb0 + lb1) / 2, A2, B2, U, hip: hip || squareish, pitch: S.pitch * (kind === 'church' && squareish ? 1.6 : 1), roofCol, wallCol: r.wallCol, beamCol: r.beamCol, stoneCol: r.stoneCol, chimney: kind !== 'church' && this._hash(seed * 91, seed * 17) > 0.45 });
            return;
        }
        // nieregularny obrys: wachlarz do punktu nad środkiem, jeśli obrys jest gwiaździsty względem środka ciężkości, inaczej dach płaski z attyką
        let gx = 0, gz = 0; for (let i = 0; i < n; i++) { gx += pts[2 * i]; gz += pts[2 * i + 1]; } gx /= n; gz /= n;
        if (shape !== 'flat' && area < 260 && this._starShaped(pts, n, gx, gz)) {
            let rad = 0; for (let i = 0; i < n; i++) rad = Math.max(rad, Math.hypot(pts[2 * i] - gx, pts[2 * i + 1] - gz));
            const h = Math.min(5.5, rad * S.pitch * 0.9), apex = [ox0 + gx, topY + h, oz0 + gz];
            for (let i = 0; i < n; i++) {
                const j = (i + 1) % n, ax = pts[2 * i], az = pts[2 * i + 1], bx = pts[2 * j], bz = pts[2 * j + 1];
                const e = C.eaves / Math.max(1, Math.hypot(ax - gx, az - gz)), f = C.eaves / Math.max(1, Math.hypot(bx - gx, bz - gz));
                const A = [ox0 + ax + (ax - gx) * e, topY - 0.15, oz0 + az + (az - gz) * e], B = [ox0 + bx + (bx - gx) * f, topY - 0.15, oz0 + bz + (bz - gz) * f];
                g.tri(A, B, apex, this._shade(roofCol, i), null, true);
            }
            return;
        }
        this._flatRoof(g, r);
    },
    _shade(c, i) { const k = i % 2 ? 0.93 : 1; return [c[0] * k, c[1] * k, c[2] * k]; },
    _starShaped(pts, n, gx, gz) {
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, ax = pts[2 * i] - gx, az = pts[2 * i + 1] - gz, bx = pts[2 * j] - gx, bz = pts[2 * j + 1] - gz;
            if (ax * bz - az * bx < -1e-6) return false;        // krawędź "wstecz" względem środka -> wklęsłość
        }
        return true;
    },

    // Prostokątny dach: grzbiet wzdłuż osi u, okap config.eaves, tło dachówek (paski), szczyty w kolorze ściany, komin
    _roofRect(g, o) {
        const C = this.config, { ox0, oz0, topY, ca, cb, A2, B2, U, hip, pitch, roofCol, wallCol, chimney } = o;
        const ev = C.eaves, a = A2 + ev, b = B2 + ev;
        const rh = Math.min(6.5, Math.max(1.0, B2 * pitch));
        const rl = hip ? Math.max(0, A2 - B2 * 0.9) : A2 + ev;           // półdługość grzbietu
        const ux = U[0], uz = U[1], vx = -uz, vz = ux;                   // oś długa i prostopadła
        const L = (s, t, y) => [ox0 + (ca + s) * ux + (cb + t) * vx, y, oz0 + (ca + s) * uz + (cb + t) * vz];
        const y0 = topY - 0.15, y1 = topY + rh;
        const stripes = (p0, p1, p2, p3, nrm) => {      // połać z paskami dachówek wzdłuż spadku (p0,p1 = dolna krawędź, p3,p2 = górna)
            const rows = Math.max(2, Math.min(8, Math.round(Math.hypot(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]) / 0.65)));
            for (let k = 0; k < rows; k++) {
                const t0 = k / rows, t1 = (k + 1) / rows, mix = (A, B, t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
                const col = k % 2 ? [roofCol[0] * 0.9, roofCol[1] * 0.9, roofCol[2] * 0.9] : roofCol;
                g.quad(mix(p0, p3, t0), mix(p1, p2, t0), mix(p1, p2, t1), mix(p0, p3, t1), col, nrm);
            }
        };
        const norm = (p, q, r2) => { const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = r2[0] - p[0], by = r2[1] - p[1], bz = r2[2] - p[2]; let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; } return [nx / l, ny / l, nz / l]; };
        // dwie długie połacie
        for (const sgn of [1, -1]) {
            const e0 = L(-a, sgn * b, y0), e1 = L(a, sgn * b, y0), r1 = L(rl, 0, y1), r0 = L(-rl, 0, y1);
            stripes(e0, e1, r1, r0, norm(e0, e1, r1));
        }
        if (hip) {
            for (const sgn of [1, -1]) {
                const c0 = L(sgn * a, -b, y0), c1 = L(sgn * a, b, y0), t0 = L(sgn * rl, 0, y1);
                g.tri(c0, c1, t0, [roofCol[0] * 0.95, roofCol[1] * 0.95, roofCol[2] * 0.95], norm(c0, c1, t0), true);
            }
        } else {
            for (const sgn of [1, -1]) {            // szczyty (ściana trójkątna) + deska wiatrowa
                const w0 = L(sgn * A2, -B2, topY - 0.15), w1 = L(sgn * A2, B2, topY - 0.15), wt = L(sgn * A2, 0, y1 - 0.08);
                g.tri(w0, w1, wt, wallCol, [sgn * ux, 0, sgn * uz], true);
            }
        }
        if (chimney) {
            const s = hip ? Math.min(rl * 0.5, 2) : A2 * 0.45, sz = 0.35, cy0 = topY, cy1 = y1 + 1.1, sc = o.stoneCol, cap = [sc[0] * 0.7, sc[1] * 0.7, sc[2] * 0.7];
            const c = [L(s - sz, -sz, 0), L(s + sz, -sz, 0), L(s + sz, sz, 0), L(s - sz, sz, 0)];
            for (let i = 0; i < 4; i++) {
                const p = c[i], q = c[(i + 1) % 4], nx = q[2] - p[2], nz = -(q[0] - p[0]);
                const l = Math.hypot(nx, nz) || 1;
                g.quad([p[0], cy0, p[2]], [q[0], cy0, q[2]], [q[0], cy1, q[2]], [p[0], cy1, p[2]], sc, [nx / l, 0, nz / l]);
            }
            g.quad([c[0][0], cy1, c[0][2]], [c[1][0], cy1, c[1][2]], [c[2][0], cy1, c[2][2]], [c[3][0], cy1, c[3][2]], cap, [0, 1, 0]);
        }
    },

    // Dach płaski z attyką (blanki) dla dużych / nieregularnych obrysów: wypełnienie obrysu (ear clipping) + niski mur
    _flatRoof(g, r) {
        const { pts, n, ox0, oz0, topY, stoneCol, roofCol } = r;
        const idx = this._earClip(pts, n), y = topY + 0.05;
        for (let i = 0; i < idx.length; i += 3) {
            const a = idx[i], b = idx[i + 1], c = idx[i + 2];
            g.tri([ox0 + pts[2 * a], y, oz0 + pts[2 * a + 1]], [ox0 + pts[2 * b], y, oz0 + pts[2 * b + 1]], [ox0 + pts[2 * c], y, oz0 + pts[2 * c + 1]], roofCol, [0, 1, 0], true);
        }
        const hgt = 0.55;
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, x0 = pts[2 * i], z0 = pts[2 * i + 1], x1 = pts[2 * j], z1 = pts[2 * j + 1], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1, nx = dz / L, nz = -dx / L;
            g.quad([ox0 + x0, topY, oz0 + z0], [ox0 + x1, topY, oz0 + z1], [ox0 + x1, topY + hgt, oz0 + z1], [ox0 + x0, topY + hgt, oz0 + z0], stoneCol, [nx, 0, nz]);
        }
    },
    _earClip(pts, n) {      // obrys CCW (A>0): proste obcinanie uszu, wystarczające dla obrysów budynków
        const V = []; for (let i = 0; i < n; i++) V.push(i);
        const out = [], cross = (a, b, c) => (pts[2 * b] - pts[2 * a]) * (pts[2 * c + 1] - pts[2 * a + 1]) - (pts[2 * b + 1] - pts[2 * a + 1]) * (pts[2 * c] - pts[2 * a]);
        const inTri = (p, a, b, c) => cross(a, b, p) >= -1e-9 && cross(b, c, p) >= -1e-9 && cross(c, a, p) >= -1e-9;
        let guard = n * n + 10;
        while (V.length > 3 && guard-- > 0) {
            let cut = false;
            for (let i = 0; i < V.length; i++) {
                const a = V[(i + V.length - 1) % V.length], b = V[i], c = V[(i + 1) % V.length];
                if (cross(a, b, c) <= 1e-9) continue;
                let ok = true;
                for (const p of V) { if (p === a || p === b || p === c) continue; if (inTri(p, a, b, c)) { ok = false; break; } }
                if (!ok) continue;
                out.push(a, b, c); V.splice(i, 1); cut = true; break;
            }
            if (!cut) break;
        }
        if (V.length === 3) out.push(V[0], V[1], V[2]);
        return out;
    },

    // =================================================================
    //  CZĘŚĆ 2: WYGLĄD I KOLIZJE (główny wątek, THREE)
    // =================================================================
    _live: [],          // żywe chunki: { group, cols, mesh }
    _in: null,          // wpis kolizji budynku, w którym stoi gracz
    _leaves: [], _pool: [], _t: 0, _scene: null, _cut: null, cutRadius: 12,   // cutRadius: ustawia main.js co klatkę

    init() {
        // Cięcie: gdy gracz jest w budynku, wszystko co budynkowe (ściany, dachy, parapety, inne budynki, drzwi) w zasięgu kamery
        // powyżej config.cutHeight nad podłogą znika - kamera widzi postać. Poza budynkiem wysokość cięcia jest ogromna (nic nie ucina).
        // Cięcie działa tylko w promieniu cutRadius od gracza (ustawia main.js = odległość kamery + zapas): dalsze budynki wyglądają normalnie.
        // uCut = (x gracza, z gracza, wysokość cięcia, promień); fragmenty wyżej niż cięcie i bliżej niż promień są odrzucane.
        this.cutU = { value: new THREE.Vector4(0, 0, 1e4, 0) };
        this.material = this._cutMat(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
        this.materialIn = this._cutMat(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.BackSide }));   // w środku: ściany zwrócone do kamery znikają
        this.leafMat = this._cutMat(new THREE.MeshLambertMaterial({ color: 0x4a3020 }));
        this.leafGeo = new THREE.BoxGeometry(1.1, 2.1, 0.07); this.leafGeo.translate(0.55, 1.05, 0);   // zawias w punkcie 0
    },

    _cutMat(m) {
        const U = this.cutU;
        m.onBeforeCompile = (sh) => {
            sh.uniforms.uCut = U;
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBPos;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
            sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBPos;\nuniform vec4 uCut;')
                .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n{ vec2 dd = vBPos.xz - uCut.xy; if (vBPos.y > uCut.z && dot(dd, dd) < uCut.w * uCut.w) discard; }');
        };
        m.customProgramCacheKey = () => 'woaBuildingCut';
        return m;
    },

    // Dodaje budynki chunka do grupy. data = wynik generate()
    build(data, group) {
        if (!data || !data.p || !data.p.length) return;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(data.p, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(data.n, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(data.c, 3));
        const mesh = new THREE.Mesh(geo, this.material);
        mesh.castShadow = false;
        group.add(mesh);
        if (data.cols && data.cols.length) { this._live.push({ group, cols: data.cols, mesh }); group.userData.buildingCols = data.cols; }
    },

    // Wypycha pozycję (obiekt z x,z) poza ściany budynków. Zwraca true, gdy coś przesunęło.
    // canEnter = true tylko dla gracza: wolno mu wejść drzwiami, a w środku trzyma go wewnątrz ścian.
    resolveCollision(pos, radius, canEnter) {
        const pr = radius == null ? this.config.playerRadius : radius;
        let moved = false;
        for (let i = this._live.length - 1; i >= 0; i--) { if (!this._live[i].group.parent) { if (this._in && this._live[i].cols.indexOf(this._in) >= 0) this._in = null; this._live.splice(i, 1); } }   // chunk usunięty
        for (const ent of this._live) {
            for (const c of ent.cols) {
                const bb = c.bb;
                if (pos.x < bb[0] - pr - 1 || pos.x > bb[2] + pr + 1 || pos.z < bb[1] - pr - 1 || pos.z > bb[3] + pr + 1) continue;
                const D = c.door;
                if (!canEnter || !D) { if (this._push(c.pts, pos, pr)) moved = true; continue; }
                const rx = pos.x - D.x, rz = pos.z - D.z, s = rx * D.ux + rz * D.uz, d = rx * D.nx + rz * D.nz;   // s: wzdłuż ściany, d: na zewnątrz
                const inGap = Math.abs(s) < D.hw;
                if (c.in) {
                    if (c.lvl !== 1 && inGap && d > -pr - 0.05) { if (d > 0.35) this._setIn(ent, c, false); }       // w progu / wychodzi (z piętra nie ma wyjścia)
                    else {
                        if (this._pushIn(c.pts, pos, pr)) moved = true;
                        if (c.stairs && this._stairs(c, pos, pr)) moved = true;
                    }
                } else if (inGap && d < pr && d > -0.25) {
                    // w drzwiach - przechodzi swobodnie
                } else if (inGap && d <= -0.25 && d > -3) { this._setIn(ent, c, true); }
                else if (this._push(c.pts, pos, pr)) moved = true;
            }
        }
        return moved;
    },
    // Schody i otwór w stropie: wejście na bieg tylko od dołu (lvl 0) lub od góry (lvl 1), poza tym przeszkoda
    _stairs(c, pos, pr) {
        const S = c.stairs, dx = pos.x - S.x, dz = pos.z - S.z, t = dx * S.ax + dz * S.az, u = dx * S.px + dz * S.pz, hw = S.w / 2;
        if (c.onSt) {
            if (t < 0) { c.onSt = false; c.lvl = 0; }
            else if (t > S.run) { c.onSt = false; c.lvl = 1; }
            else if (Math.abs(u) > hw) { const k = (Math.abs(u) - hw) * (u > 0 ? -1 : 1); pos.x += S.px * k; pos.z += S.pz * k; return true; }
            return false;
        }
        const lim = hw + pr;
        if (t >= 0 && t <= S.run && Math.abs(u) <= hw) { c.onSt = true; return false; }
        if (Math.abs(u) >= lim) return false;
        const dL = u + lim, dR = lim - u;
        if (c.lvl !== 1) {
            if (t < 0 || t >= S.run + pr) return false;
            const dT = S.run + pr - t, m = Math.min(dL, dR, dT);
            if (m === dT) { pos.x += S.ax * dT; pos.z += S.az * dT; } else if (m === dL) { pos.x -= S.px * dL; pos.z -= S.pz * dL; } else { pos.x += S.px * dR; pos.z += S.pz * dR; }
            return true;
        }
        if (t <= -pr || t >= S.run) return false;
        const dB = t + pr, m = Math.min(dL, dR, dB);
        if (m === dB) { pos.x -= S.ax * dB; pos.z -= S.az * dB; } else if (m === dL) { pos.x -= S.px * dL; pos.z -= S.pz * dL; } else { pos.x += S.px * dR; pos.z += S.pz * dR; }
        return true;
    },
    _setIn(ent, c, on) {
        c.in = on; c.lvl = 0; c.onSt = false;
        if (on) { if (this._in && this._in !== c) { this._in.in = false; } this._in = c; }
        else if (this._in === c) this._in = null;
        for (const e of this._live) e.mesh.material = (on && e === ent) ? this.materialIn : this.material;
    },
    // Wysokość podłogi, gdy gracz jest w budynku (inaczej null = teren)
    floorAt() { const c = this._in; return c && c.door ? (c.lvl === 1 && c.stairs ? c.stairs.y1 : c.door.fy) : null; },
    // Wysokość pod stopami (terrainY = wysokość terenu): podłoga w budynku, wierzch stopnia przed drzwiami, inaczej null (= teren)
    heightAt(x, z, terrainY) {
        terrainY = terrainY == null ? terrainY : this.padTerrain(x, z, terrainY);
        if (this._in && this._in.door) {
            const c = this._in, S = c.stairs;
            if (S) {
                if (c.onSt) { const t = ((x - S.x) * S.ax + (z - S.z) * S.az) / S.run; return c.door.fy + S.rise * Math.max(0, Math.min(1, t)); }
                if (c.lvl === 1) return S.y1;
            }
            return c.door.fy;
        }
        for (const ent of this._live) for (const c of ent.cols) {
            const D = c.door; if (!D) continue;
            const bb = c.bb; if (x < bb[0] - 1.5 || x > bb[2] + 1.5 || z < bb[1] - 1.5 || z > bb[3] + 1.5) continue;
            const rx = x - D.x, rz = z - D.z, s = rx * D.ux + rz * D.uz, d = rx * D.nx + rz * D.nz;
            if (Math.abs(s) < D.st.hw && d > -0.05 && d < D.st.depth + 0.05) return Math.max(terrainY == null ? -1e9 : terrainY, D.st.top);
        }
        return null;
    },
    // Trzyma punkt wewnątrz wielokąta (margines pr)
    _pushIn(p, pos, pr) {
        const n = p.length / 2;
        let bd = 1e18, bx = 0, bz = 0;
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, ax = p[2 * i], az = p[2 * i + 1], dx = p[2 * j] - ax, dz = p[2 * j + 1] - az, l2 = dx * dx + dz * dz;
            let t = l2 > 0 ? ((pos.x - ax) * dx + (pos.z - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
            const qx = ax + dx * t, qz = az + dz * t, d2 = (pos.x - qx) * (pos.x - qx) + (pos.z - qz) * (pos.z - qz);
            if (d2 < bd) { bd = d2; bx = qx; bz = qz; }
        }
        let inside = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = p[2 * i], zi = p[2 * i + 1], xj = p[2 * j], zj = p[2 * j + 1];
            if ((zi > pos.z) !== (zj > pos.z) && pos.x < (xj - xi) * (pos.z - zi) / (zj - zi) + xi) inside = !inside;
        }
        const d = Math.sqrt(bd);
        if (inside && d >= pr) return false;
        if (d < 1e-5) return false;
        const ix = inside ? (pos.x - bx) / d : (bx - pos.x) / d, iz = inside ? (pos.z - bz) / d : (bz - pos.z) / d;   // kierunek do wnętrza
        pos.x = bx + ix * pr; pos.z = bz + iz * pr;
        return true;
    },

    // Drzwi: ruchome skrzydła (pula) w pobliżu gracza, otwierają się same do środka
    update(delta, pos, scene) {
        if (!pos || !this.leafGeo) return;
        this._scene = this._scene || scene;
        if (!this._scene) return;
        // przezroczystość wnętrza: płaszczyzna cięcia opada do (podłoga + wzrost 2/3 gracza), po wyjściu wraca wysoko
        const tgt = this._in && this._in.door ? (this._in.lvl === 1 && this._in.stairs ? this._in.stairs.y1 : this._in.door.fy) + this.config.cutHeight : pos.y + 60;
        if (this._cut == null) this._cut = tgt;
        this._cut += Math.max(-60 * delta, Math.min(60 * delta, tgt - this._cut));
        this.cutU.value.set(pos.x, pos.z, (!this._in && this._cut > pos.y + 30) ? 1e4 : this._cut, this.cutRadius);
        this._t -= delta;
        if (this._t <= 0) {
            this._t = 0.3;
            const cand = [];
            for (const ent of this._live) for (const c of ent.cols) {
                if (!c.door) continue;
                const dx = c.door.x - pos.x, dz = c.door.z - pos.z, d2 = dx * dx + dz * dz;
                if (d2 < 3600) cand.push([d2, c]);
            }
            cand.sort((a, b) => a[0] - b[0]);
            const want = cand.slice(0, 10).map(x => x[1]);
            for (let i = this._leaves.length - 1; i >= 0; i--) {
                if (want.indexOf(this._leaves[i].c) < 0) { this._leaves[i].mesh.visible = false; this._pool.push(this._leaves[i].mesh); this._leaves.splice(i, 1); }
            }
            for (const c of want) {
                if (this._leaves.some(l => l.c === c)) continue;
                let m = this._pool.pop();
                if (!m) { m = new THREE.Mesh(this.leafGeo, this.leafMat); this._scene.add(m); }
                m.visible = true;
                this._leaves.push({ c, mesh: m, a: c.in ? 1.75 : 0 });
            }
        }
        const T = this.config.wallT * 0.6;
        for (const l of this._leaves) {
            const D = l.c.door, dx = D.x - pos.x, dz = D.z - pos.z;
            const target = (dx * dx + dz * dz < 2.6 * 2.6) ? 1.75 : 0;
            const step = delta * 3.5;
            l.a += Math.max(-step, Math.min(step, target - l.a));
            const co = Math.cos(l.a), si = Math.sin(l.a);
            const ddx = D.ux * co - D.nx * si, ddz = D.uz * co - D.nz * si;
            l.mesh.position.set(D.x - D.ux * D.hw - D.nx * T, D.y, D.z - D.uz * D.hw - D.nz * T);
            l.mesh.rotation.y = Math.atan2(-ddz, ddx);
        }
    },

    // Wypycha punkt poza wielokąt (plus promień): najbliższy punkt na obrysie + kierunek na zewnątrz
    _push(p, pos, pr) {
        const n = p.length / 2;
        let bd = 1e18, bx = 0, bz = 0;
        for (let i = 0; i < n; i++) {
            const j = (i + 1) % n, ax = p[2 * i], az = p[2 * i + 1], dx = p[2 * j] - ax, dz = p[2 * j + 1] - az, l2 = dx * dx + dz * dz;
            let t = l2 > 0 ? ((pos.x - ax) * dx + (pos.z - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
            const qx = ax + dx * t, qz = az + dz * t, d2 = (pos.x - qx) * (pos.x - qx) + (pos.z - qz) * (pos.z - qz);
            if (d2 < bd) { bd = d2; bx = qx; bz = qz; }
        }
        let inside = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = p[2 * i], zi = p[2 * i + 1], xj = p[2 * j], zj = p[2 * j + 1];
            if ((zi > pos.z) !== (zj > pos.z) && pos.x < (xj - xi) * (pos.z - zi) / (zj - zi) + xi) inside = !inside;
        }
        const d = Math.sqrt(bd);
        if (!inside && d >= pr) return false;
        let nx, nz;
        if (d < 1e-5) { nx = 1; nz = 0; }
        else if (inside) { nx = (bx - pos.x) / d; nz = (bz - pos.z) / d; }      // w środku: na zewnątrz = ku najbliższej ścianie
        else { nx = (pos.x - bx) / d; nz = (pos.z - bz) / d; }
        pos.x = bx + nx * pr; pos.z = bz + nz * pr;
        return true;
    }
};

// Bufor trójkątów budowany w workerze: tri / quad z kolorem i normalną płaską
class _Mesh {
    constructor() { this.p = []; this.n = []; this.c = []; }
    tri(a, b, c, col, nrm, autoUp) {
        let nx, ny, nz;
        if (nrm) { nx = nrm[0]; ny = nrm[1]; nz = nrm[2]; }
        else { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; nx = uy * vz - uz * vy; ny = uz * vx - ux * vz; nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; if (autoUp && ny < 0) { nx = -nx; ny = -ny; nz = -nz; } }
        { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          if ((uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz < 0) { const t = b; b = c; c = t; } }   // winding zgodny z normalną (front = na zewnątrz)
        for (const v of [a, b, c]) { this.p.push(v[0], v[1], v[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); }
    }
    // podłoga: widoczna z góry także gdy budynek jest przeźroczysty (BackSide)
    floorTri(a, b, c, col) { this.tri(a, b, c, col, [0, -1, 0]); }   // front od dołu => od góry tył: shader odwraca normalną w górę
    quad(a, b, c, d, col, nrm) { this.tri(a, b, c, col, nrm); this.tri(a, c, d, col, nrm); }
    // dwustronny (widoczny także od tyłu, np. w trybie BackSide wnętrza)
    quad2(a, b, c, d, col, nrm) { this.quad(a, b, c, d, col, nrm); this.quad(a, b, c, d, col, [-nrm[0], -nrm[1], -nrm[2]]); }
    finish(cols) { return { p: new Float32Array(this.p), n: new Float32Array(this.n), c: new Float32Array(this.c), cols }; }
}
if (typeof module !== 'undefined') module.exports = Buildings;
