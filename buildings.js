// =====================================================================
//  BUILDINGS - budynki z OSM.
//  Wszystko o budynkach jest tutaj: umieszczenie na terenie (generowanie) i wygląd (materiały, bryła).
//  Dane o samym obrysie i wysokości (z tagów OSM) przygotowuje osm_parser.js.
//
//  Plik ładowany w DWÓCH miejscach:
//   - terrain_worker.js (importScripts)  -> używa Buildings.generate() i isBlocked()
//   - index.html (główny wątek)          -> używa Buildings.init() i build()
//  Dlatego część "generowanie" NIE WOLNO używać THREE, a obiekty THREE powstają dopiero w init().
//
//  Kontrakt danych (generate -> build), lista obiektów:
//    { x, y, z, h, pts }
//      x, z  - środek budynku względem rogu chunka [m]
//      y     - wysokość podstawy (najniższy punkt terenu pod obrysem)
//      h     - wysokość ścian [m]
//      pts   - obrys względem środka: [x0, z0, x1, z1, ...]
// =====================================================================
const Buildings = {

    config: {
        sink: 1.0       // [m] o ile budynek wchodzi w ziemię, żeby nie wisiał na zboczu
    },

    // =================================================================
    //  CZĘŚĆ 1: GENEROWANIE (worker, bez THREE)
    //
    //  ctx:
    //    ox, oz              róg chunka [m]
    //    ownBuildings        budynki, których środek leży w tym chunku (z osm_parser.js:
    //                        { cx, cz, pts, h, r }, współrzędne świata)
    //    heightAt(gx,gz)     wysokość terenu
    // =================================================================
    generate(ctx) {
        const out = [];
        for (const b of ctx.ownBuildings) {
            // podstawa na najniższym punkcie terenu pod obrysem
            let minH = Infinity;
            const p = b.pts;
            for (let i = 0; i < p.length; i += 2) {
                const hh = ctx.heightAt(b.cx + p[i], b.cz + p[i + 1]);
                if (hh < minH) minH = hh;
            }
            if (!isFinite(minH)) minH = ctx.heightAt(b.cx, b.cz);
            out.push({ x: b.cx - ctx.ox, y: minH, z: b.cz - ctx.oz, h: b.h, pts: p });
        }
        return out;
    },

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

    // =================================================================
    //  CZĘŚĆ 2: WYGLĄD (główny wątek, THREE)
    // =================================================================

    // Tworzy współdzielone materiały. Wywołać raz, po załadowaniu THREE.
    init() {
        this.wallMaterial = new THREE.MeshStandardMaterial({ color: 0xb08968, roughness: 0.85, flatShading: true });
        this.roofMaterial = new THREE.MeshStandardMaterial({ color: 0x8b3a3a, roughness: 0.75, flatShading: true });
        // ExtrudeGeometry: grupa 0 = pokrywy (dach/spód), grupa 1 = ściany
        this.materials = [this.roofMaterial, this.wallMaterial];
    },

    // Dodaje budynki chunka do grupy. list = wynik generate()
    build(list, group) {
        if (!list) return;
        for (const b of list) {
            const mesh = this._makeMesh(b);
            if (mesh) group.add(mesh);
        }
    },

    // Obrys z OSM wyciągnięty w górę
    _makeMesh(b) {
        const shapePts = [];
        for (let i = 0; i < b.pts.length; i += 2) {
            shapePts.push(new THREE.Vector2(b.pts[i], -b.pts[i + 1]));
        }
        try {
            const sink = this.config.sink;
            const geom = new THREE.ExtrudeGeometry(new THREE.Shape(shapePts), { depth: b.h + sink, bevelEnabled: false });
            geom.rotateX(-Math.PI / 2);                  // wyciągnięcie w górę (+Y)
            const mesh = new THREE.Mesh(geom, this.materials);
            mesh.position.set(b.x, b.y - sink, b.z);
            return mesh;
        } catch (err) {
            return null;                                 // zepsuty poligon z OSM - pomijamy
        }
    }
};
