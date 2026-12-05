// =====================================================================
//  STONES - kamienie do znalezienia: w rzece, przy brzegu i na hałdzie/skałach.
//  Wszystko o kamieniach jest tutaj: gdzie leżą (generowanie) i jak wyglądają (bryła, kolory).
//
//  Plik ładowany w DWÓCH miejscach:
//   - terrain_worker.js (importScripts)  -> używa tylko Stones.generate()
//   - index.html (główny wątek)          -> używa Stones.init(), build(), update()
//  Dlatego część "generowanie" NIE WOLNO używać THREE, a obiekty THREE powstają dopiero w init().
//
//  Kontrakt danych (generate -> build), Float32Array po 10 liczb na kamień:
//    [x, y, z, obrót, rx, ry, rz, rodzaj, odcień, id]
//      x, z   - względem rogu chunka [m];  y - wysokość powierzchni terenu (także dna rzeki)
//      rx,ry,rz - półosie kamienia [m] (kamień to spłaszczona, nierówna bryła)
//      rodzaj - 0 = na brzegu, 1 = w wodzie (płytko), 2 = na hałdzie / skałach / w kamieniołomie
//      odcień - mnożnik jasności koloru (0.8-1.2)
//      id     - numer próby * 8 + numer kamienia w grupie; razem z chunkiem jednoznacznie wskazuje kamień
//               (generowanie jest deterministyczne PER PRÓBA, więc id nie zmienia się, gdy dojdą dane OSM)
//
//  Największe kamienie mają ~15-23 cm, drobne kamyczki w grupie ~6-10 cm.
//  Wszędzie poza drogą; najczęściej na hałdach/skałach/w kamieniołomie i przy wodzie, na zieleni rzadko.
// =====================================================================
const Stones = {

    config: {
        spots: 48,              // ile prób posadzenia grupy kamieni na chunk
        cluster: [1, 3],        // ile kamieni w grupie (min, max); w grupie dobierają się też mniejsze
        edgeChance: 0.6,        // szansa, że miejsce przy brzegu wody dostanie grupę kamieni
        edgeDistance: 2.2,      // [m] jak blisko brzegu (po obu stronach linii wody) kamienie lubią leżeć
        buildingMargin: 0.6,
        radius: {               // półosie [m]: x i z dłuższe, y niższe (kamień leży płasko)
            x: [0.075, 0.115],
            y: [0.045, 0.075],
            z: [0.065, 0.10]
        },
        sink: 0.25,             // jaka część wysokości kamienia siedzi w ziemi
        range: 40,              // [m] kamienie dalej od gracza (+ pół przekątnej chunka) nie są rysowane
        colors: [               // kolory bazowe wg rodzaju [r,g,b]
            [0.52, 0.50, 0.46], // 0: brzeg - jasnoszary
            [0.36, 0.38, 0.37], // 1: w wodzie - mokry, ciemniejszy
            [0.27, 0.26, 0.25]  // 2: hałda - ciemny, węglowy
        ]
    },

    // =================================================================
    //  CZĘŚĆ 1: GENEROWANIE (worker, bez THREE)
    //
    //  ctx (z workera, patrz terrain_worker.js):
    //    ox, oz, size, groundAt, isWaterAt, roadBlendAt, slopeAt, blockedByBuilding
    //    hasWater              czy w chunku jest woda (bez tego nie sprawdzamy brzegów)
    //    terrainYAt(gx,gz)     wysokość narysowanej powierzchni (dno rzeki, brzeg opadający do wody)
    //  Biom może mieć pole `stones` (0..1): szansa na grupę kamieni w miejscu (biomes.js)
    // =================================================================
    generate(ctx) {
        const { cx, cz, ox, oz, size: C } = ctx;
        const cfg = this.config;
        const out = [];
        const D = cfg.edgeDistance;
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];

        for (let n = 0; n < cfg.spots; n++) {
            // osobny generator dla każdej próby: miejsce i wygląd kamieni nie zależą od tego, co zdecydowały inne próby
            const rng = this.rng((Math.imul(cx, 2246822519) ^ Math.imul(cz, 3266489917) ^ Math.imul(n + 1, 668265263)) >>> 0);
            const tx = 0.5 + rng() * (C - 1), tz = 0.5 + rng() * (C - 1);
            const keep = rng();
            const gx = ox + tx, gz = oz + tz;

            if (ctx.roadBlendAt(gx, gz) > 0) continue;                  // nie na drodze

            // 1) brzeg wody: w odległości edgeDistance jest inny stan (woda <-> ląd)
            let kind = -1;
            if (ctx.hasWater) {
                const w0 = ctx.isWaterAt(gx, gz);
                let edge = false;
                for (let i = 0; i < dirs.length && !edge; i++) {
                    if (ctx.isWaterAt(gx + dirs[i][0] * D, gz + dirs[i][1] * D) !== w0) edge = true;
                }
                if (edge && keep < cfg.edgeChance) kind = w0 ? 1 : 0;
            }
            // 2) hałdy, skały, kamieniołomy (biomes.js: pole stones)
            if (kind < 0) {
                if (ctx.isWaterAt(gx, gz)) continue;
                if (keep > (ctx.groundAt(gx, gz).stones || 0)) continue;
                kind = 2;
            }

            if (ctx.blockedByBuilding(gx, gz, cfg.buildingMargin)) continue;
            if (kind !== 1 && ctx.slopeAt(gx, gz) > 1.2) continue;

            const cnt = cfg.cluster[0] + Math.floor(rng() * (cfg.cluster[1] - cfg.cluster[0] + 1));
            for (let i = 0; i < cnt; i++) {
                const k = i === 0 ? 0.85 + rng() * 0.3 : 0.4 + rng() * 0.4;           // pierwszy kamień największy, reszta mniejsza
                const px = tx + (i === 0 ? 0 : (rng() * 2 - 1) * 0.45);
                const pz = tz + (i === 0 ? 0 : (rng() * 2 - 1) * 0.45);
                const r = cfg.radius;
                // losujemy zawsze tyle samo liczb (także dla pominiętych kamieni), żeby kolejne kamienie nie "przeskakiwały"
                const yaw = rng() * Math.PI * 2, ax = rng(), ay = rng(), az = rng(), shade = 0.8 + rng() * 0.4;
                if (i > 0 && ctx.roadBlendAt(ox + px, oz + pz) > 0) continue;   // na drodze nie leży nic
                out.push(px, ctx.terrainYAt(ox + px, oz + pz), pz, yaw,
                    (r.x[0] + ax * (r.x[1] - r.x[0])) * k,
                    (r.y[0] + ay * (r.y[1] - r.y[0])) * k,
                    (r.z[0] + az * (r.z[1] - r.z[0])) * k,
                    kind, shade, n * 8 + i);
            }
        }
        return new Float32Array(out);
    },

    // Deterministyczny generator liczb losowych
    rng(seed) {
        let a = seed >>> 0;
        return function () {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    },

    // =================================================================
    //  CZĘŚĆ 2: WYGLĄD (główny wątek, THREE)
    // =================================================================

    // Zebrane kamienie: klucze "chunkX,chunkZ,id". Zapisuje je inventory.js (localStorage), tu tylko sprawdzamy.
    collected: new Set(),

    // Tryb sieciowy: kamienie podniesione przez kogokolwiek w regionie (eid -> kiedy wracają, ms). Patrz multiplayer.js / serwer.
    deadEid: new Map(),
    _reviveT: 0,

    // Identyfikator kamienia wspólny dla wszystkich graczy: region + pozycja w cm od środka regionu
    eidOf(u, d, i) {
        return geoService.regionKey + '|s|' + Math.round((u.ox + d[i]) * 100) + '|' + Math.round((u.oz + d[i + 2]) * 100);
    },

    isDead(eid) { const t = this.deadEid.get(eid); return !!t && Date.now() < t; },

    // Stan z serwera: kamień podniesiony (dead, ms do powrotu) albo wrócił
    applyRemote(eid, dead, ms) {
        if (dead) this.deadEid.set(eid, Date.now() + (ms || 0)); else this.deadEid.delete(eid);
        this._syncMeshes(eid);
    },
    clearRemote() { this.deadEid.clear(); this._syncMeshes(null); },

    // Ustawia widoczność instancji: eid = jeden kamień, null = wszystkie
    _syncMeshes(eid) {
        if (!this._meshes) return;
        const STRIDE = 10;
        for (const m of this._meshes) {
            const u = m.userData, d = u.stones;
            let changed = false;
            for (let i = 0; i < d.length; i += STRIDE) {
                const id = this.eidOf(u, d, i);
                if (eid && id !== eid) continue;
                const k = i / STRIDE;
                const hide = this.isDead(id) || this.collected.has(u.ckey + ',' + d[i + 9]);
                m.setMatrixAt(k, hide ? this._zero : u.matrices[k]);
                changed = true;
            }
            if (changed) m.instanceMatrix.needsUpdate = true;
        }
    },

    // Tworzy wspólną geometrię i materiał. Wywołać raz, po załadowaniu THREE.
    init() {
        this._zero = new THREE.Matrix4().makeScale(0, 0, 0);       // "usunięta" instancja
        this.geometry = this._buildStoneGeometry();
        this.material = new THREE.MeshStandardMaterial({ roughness: 0.92, flatShading: true });
        this._meshes = [];
    },

    // Dodaje kamienie chunka do grupy. data = wynik generate()
    build(stones, group, chunkSize) {
        const STRIDE = 10;
        const count = stones ? stones.length / STRIDE : 0;
        if (count === 0) return;

        const cfg = this.config;
        const ckey = Math.round(group.position.x / chunkSize) + ',' + Math.round(group.position.z / chunkSize);
        const im = new THREE.InstancedMesh(this.geometry, this.material, count);
        const mat = new THREE.Matrix4();
        const pos = new THREE.Vector3(), scl = new THREE.Vector3();
        const quat = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        const col = new THREE.Color();
        const matrices = new Array(count), udata = { ox: group.position.x, oz: group.position.z };
        for (let i = 0; i < count; i++) {
            const s = i * STRIDE;
            const ry = stones[s + 5];
            // spód bryły jest w y = -0.55*ry; kamień siedzi w ziemi na głębokość sink * wysokość (1.55*ry)
            pos.set(stones[s], stones[s + 1] + ry * (0.55 - cfg.sink * 1.55), stones[s + 2]);
            quat.setFromAxisAngle(up, stones[s + 3]);
            scl.set(stones[s + 4], ry, stones[s + 6]);
            mat.compose(pos, quat, scl);
            matrices[i] = mat.clone();
            // zebrany kamień zostaje na liście (żeby indeksy się zgadzały), ale ma zerowy rozmiar
            im.setMatrixAt(i, (this.collected.has(ckey + ',' + stones[s + 9]) || this.isDead(this.eidOf(udata, stones, s))) ? this._zero : mat);

            const base = cfg.colors[stones[s + 7]] || cfg.colors[0], sh = stones[s + 8];
            col.setRGB(base[0] * sh, base[1] * sh, base[2] * sh);
            im.setColorAt(i, col);
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.frustumCulled = false;            // bounding sphere dotyczy jednego kamienia, nie całego chunka
        im.userData.sharedGeometry = true;   // wspólnej geometrii nie wolno zwalniać przy usuwaniu chunka
        im.userData.cx = group.position.x + chunkSize / 2;
        im.userData.cz = group.position.z + chunkSize / 2;
        im.userData.ox = group.position.x;              // róg chunka w świecie
        im.userData.oz = group.position.z;
        im.userData.ckey = ckey;
        im.userData.stones = stones;                    // surowe dane (do podnoszenia)
        im.userData.matrices = matrices;                // macierze instancji (do przywracania kamieni po powrocie)
        im.userData.half = chunkSize / 2;
        group.add(im);
        this._meshes.push(im);
    },

    // Co klatkę: chunki z kamieniami poza zasięgiem nie są rysowane (kamienie są małe)
    update(playerPos) {
        if (!playerPos || !this._meshes) return;
        this._reviveT += 1 / 60;
        if (this._reviveT > 2 && this.deadEid.size) {       // co kilka sekund: kamienie, którym minął czas, wracają
            this._reviveT = 0;
            for (const [id, t] of this.deadEid) if (Date.now() >= t) { this.deadEid.delete(id); this._syncMeshes(id); }
        }
        const R = this.config.range + 12, R2 = R * R;
        const list = this._meshes;
        for (let i = list.length - 1; i >= 0; i--) {
            const m = list[i];
            if (!m.parent || !m.parent.parent) { list.splice(i, 1); continue; }   // chunk usunięty
            const dx = m.userData.cx - playerPos.x, dz = m.userData.cz - playerPos.z;
            m.visible = dx * dx + dz * dz < R2;
        }
    },

    // Podnoszenie, krok 1: najbliższy leżący kamień w promieniu `radius` [m] od gracza (poziomo) albo null.
    // Nic nie zmienia: do przycisku "Podnieś" (czy jest co podnieść) i do samego podniesienia.
    nearest(playerPos, radius) {
        if (!playerPos || !this._meshes) return null;
        const STRIDE = 10;
        let best = null, bestD = radius * radius;
        for (const m of this._meshes) {
            const u = m.userData;
            if (!m.visible || !m.parent || !m.parent.parent) continue;
            // szybkie odrzucenie: gracz poza chunkiem powiększonym o promień
            if (Math.abs(playerPos.x - u.cx) > u.half + radius || Math.abs(playerPos.z - u.cz) > u.half + radius) continue;
            const d = u.stones;
            for (let i = 0; i < d.length; i += STRIDE) {
                const dx = u.ox + d[i] - playerPos.x, dz = u.oz + d[i + 2] - playerPos.z;
                const dd = dx * dx + dz * dz;
                if (dd > bestD) continue;
                const key = u.ckey + ',' + d[i + 9];
                if (this.collected.has(key) || this.isDead(this.eidOf(u, d, i))) continue;
                bestD = dd;
                best = { mesh: m, index: i / STRIDE, key, kind: d[i + 7], dist: Math.sqrt(dd), eid: this.eidOf(u, d, i) };
            }
        }
        return best;
    },

    // Podnoszenie, krok 2: zabiera kamień znaleziony przez nearest() ze świata (znika, trafia do `collected`).
    take(entry) {
        if (!entry || this.collected.has(entry.key)) return false;
        this.collected.add(entry.key);
        entry.mesh.setMatrixAt(entry.index, this._zero);
        entry.mesh.instanceMatrix.needsUpdate = true;
        return true;
    },

    // Jedna bryła kamienia o promieniu 1 (skalowana później do półosi): nieregularna ikosfera (80 trójkątów),
    // lekko ścięta od spodu, żeby leżała stabilnie
    _buildStoneGeometry() {
        const rng = this.rng(555);
        const ico = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
        const a = ico.attributes.position.array;
        const jitter = new Map();                          // ten sam róg = to samo przesunięcie (bryła zostaje zamknięta)
        for (let i = 0; i < a.length; i += 3) {
            const key = a[i].toFixed(3) + ',' + a[i + 1].toFixed(3) + ',' + a[i + 2].toFixed(3);
            let j = jitter.get(key);
            if (!j) { j = [0.8 + rng() * 0.35, 0.9 + rng() * 0.2]; jitter.set(key, j); }
            a[i] *= j[0]; a[i + 2] *= j[0]; a[i + 1] *= j[1];
            if (a[i + 1] < -0.55) a[i + 1] = -0.55;        // płaski spód
        }
        ico.computeVertexNormals();
        return ico;
    }
};
