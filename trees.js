// =====================================================================
//  TREES - modele gatunków drzew (tylko główny wątek, wymaga THREE).
//
//  Które gatunki występują w którym biomie, ustala biomes.js (TREE_SPECIES i pole `trees` w BIOMES).
//  Tu jest wygląd: każdy gatunek to jedna niskopoligonowa geometria z kolorami wierzchołków
//  (pień, konary i korona z "bryłek" liści), rysowana instancjami (jedna InstancedMesh na gatunek w chunku).
//
//  Dodanie gatunku: dopisz nazwę do TREE_SPECIES (biomes.js, na końcu!), wpis w TreeModels.species
//  (builder, wysokość, promień pnia, nagrody) i użyj go w `trees` wybranych biomów.
// =====================================================================
const TreeModels = {
    // Parametry zbieralne po uderzeniu kamieniem; wysokość h [m] i promień pnia r [m] przy skali 1
    species: {
        pine:    { name: 'sosna',   h: 5.4, r: 0.25, drops: [{ id: 'stick', chance: 0.75 }] },
        birch:   { name: 'brzoza',  h: 5.0, r: 0.17, drops: [{ id: 'stick', chance: 0.70 }, { id: 'fibre', chance: 0.15 }] },
        oak:     { name: 'dąb',     h: 4.8, r: 0.42, drops: [{ id: 'stick', chance: 0.65 }] },
        alder:   { name: 'olsza',   h: 4.8, r: 0.22, drops: [{ id: 'stick', chance: 0.70 }] },
        willow:  { name: 'wierzba', h: 3.8, r: 0.35, drops: [{ id: 'stick', chance: 0.80 }, { id: 'fibre', chance: 0.35 }] },   // giętkie witki
        linden:  { name: 'lipa',    h: 5.2, r: 0.27, drops: [{ id: 'stick', chance: 0.45 }, { id: 'fibre', chance: 0.55 }] },   // łyko lipowe = włókna
        maple:   { name: 'klon',    h: 4.8, r: 0.30, drops: [{ id: 'stick', chance: 0.70 }] },
        robinia: { name: 'robinia', h: 4.6, r: 0.20, drops: [{ id: 'stick', chance: 0.80 }] }
    },

    // Buduje geometrie wszystkich gatunków: zwraca tablicę w kolejności TREE_SPECIES
    buildAll() {
        const out = [];
        for (let i = 0; i < TREE_SPECIES.length; i++) {
            const id = TREE_SPECIES[i];
            out.push(this['_' + id]());
        }
        return out;
    },

    // ---------------- narzędzia budowy ----------------
    _rng(seed) {
        let a = seed >>> 0;
        return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    },

    _B() {
        const self = this;
        const b = {
            pos: [], col: [],
            rng: self._rng(1234),
            hash(x, y, z, seed) {                       // ta sama wartość dla pokrywających się wierzchołków
                let h = Math.imul(Math.round(x * 997) + 31, 73856093) ^ Math.imul(Math.round(y * 997) + 17, 19349663) ^ Math.imul(Math.round(z * 997) + 7, 83492791) ^ Math.imul(seed, 2654435761);
                h = Math.imul(h ^ (h >>> 13), 1274126177);
                return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
            },
            // wrzuca geometrię (indeksowaną lub nie) jako płaskie ściany; kolor liczy colorFn(y01, faceRand)
            push(geo, m, colorFn, seed) {
                const g = geo.index ? geo.toNonIndexed() : geo;
                g.applyMatrix4(m);
                const p = g.attributes.position.array;
                let ymin = Infinity, ymax = -Infinity;
                for (let i = 1; i < p.length; i += 3) { if (p[i] < ymin) ymin = p[i]; if (p[i] > ymax) ymax = p[i]; }
                const span = Math.max(1e-4, ymax - ymin);
                for (let f = 0; f < p.length; f += 9) {
                    const cy = (p[f + 1] + p[f + 4] + p[f + 7]) / 3;
                    const fr = this.hash(p[f] + p[f + 3] + p[f + 6], cy, p[f + 2] + p[f + 5] + p[f + 8], seed || 1);
                    const c = colorFn((cy - ymin) / span, fr);
                    for (let k = 0; k < 3; k++) { this.pos.push(p[f + k * 3], p[f + k * 3 + 1], p[f + k * 3 + 2]); this.col.push(c[0], c[1], c[2]); }
                }
                if (g !== geo) g.dispose();
                geo.dispose();
            },
            // pień / konar: ścięty stożek od (x,y,z), pochylony o tiltX/tiltZ [rad]
            limb(rTop, rBot, h, x, y, z, tiltX, tiltZ, color, seg, hSeg, bandFn) {
                const g = new THREE.CylinderGeometry(rTop, rBot, h, seg || 5, hSeg || 1, true);
                g.translate(0, h / 2, 0);
                const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tiltX || 0, 0, tiltZ || 0));
                m.setPosition(x, y, z);
                this.push(g, m, (t, r) => {
                    const k = 0.9 + 0.2 * r;
                    const c = bandFn ? bandFn(t, r) : color;
                    return [c[0] * k, c[1] * k, c[2] * k];
                }, 3);
            },
            // bryłka liści: pogięty, spłaszczony ikosaedr; ciemniejszy dół, jaśniejszy wierzch
            blob(rx, ry, rz, x, y, z, detail, color, light) {
                const g = new THREE.IcosahedronGeometry(1, detail || 0);
                const pa = g.attributes.position;
                for (let i = 0; i < pa.count; i++) {
                    const px = pa.getX(i), py = pa.getY(i), pz = pa.getZ(i);
                    const j = 0.82 + 0.36 * this.hash(px, py, pz, 5);
                    pa.setXYZ(i, px * rx * j, py * ry * (0.9 + 0.2 * j), pz * rz * j);
                }
                const m = new THREE.Matrix4().makeTranslation(x, y, z);
                const lt = light == null ? 0.4 : light;
                this.push(g, m, (t, r) => {
                    const k = 0.72 + lt * t + 0.14 * r;
                    return [color[0] * k, color[1] * k, color[2] * k];
                }, 9);
            },
            // zwisająca witka (stożek czubkiem w dół)
            strand(x, y, z, len, rad, color, tilt) {
                const g = new THREE.ConeGeometry(rad, len, 4, 1, true);
                g.rotateX(Math.PI);
                g.translate(0, -len / 2, 0);
                const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt || 0, 0, 0));
                m.setPosition(x, y, z);
                this.push(g, m, (t, r) => { const k = 0.8 + 0.3 * t + 0.15 * r; return [color[0] * k, color[1] * k, color[2] * k]; }, 4);
            },
            done() {
                const geo = new THREE.BufferGeometry();
                geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
                geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
                geo.computeVertexNormals();
                return geo;
            }
        };
        return b;
    },

    // ---------------- gatunki ----------------

    // Sosna: prosty pień, u dołu szara kora, wyżej rudawa; parasolowata, rzadka korona wysoko, niebieskawa zieleń
    _pine() {
        const b = this._B();
        b.limb(0.14, 0.22, 2.6, 0, 0, 0, 0, 0, [0.30, 0.22, 0.16], 5);
        b.limb(0.07, 0.14, 2.4, 0, 2.5, 0, 0.03, 0, [0.62, 0.36, 0.20], 5);
        b.limb(0.05, 0.08, 1.0, 0.1, 3.2, 0, 0, -0.9, [0.40, 0.28, 0.18], 4);      // konar w bok
        const g = [0.13, 0.31, 0.20];
        b.blob(1.15, 0.52, 1.1, 0.0, 4.4, 0.0, 0, g, 0.5);
        b.blob(0.85, 0.40, 0.8, 0.75, 3.7, 0.2, 0, g, 0.5);
        b.blob(0.75, 0.36, 0.75, -0.6, 3.5, -0.3, 0, g, 0.5);
        b.blob(0.60, 0.40, 0.6, 0.1, 5.0, 0.1, 0, [0.16, 0.34, 0.22], 0.5);
        return b.done();
    },

    // Brzoza: smukły, biały pień z czarnymi przebarwieniami, lekka, jasnozielona korona
    _birch() {
        const b = this._B();
        const bands = (t, r) => (r > 0.62 || (Math.floor(t * 9) % 3 === 1 && r > 0.3)) ? [0.10, 0.09, 0.08] : [0.88, 0.86, 0.80];
        b.limb(0.05, 0.12, 4.0, 0, 0, 0, 0.04, 0.03, null, 5, 7, bands);
        b.limb(0.03, 0.05, 1.2, 0.05, 2.8, 0, 0, 0.7, [0.80, 0.78, 0.72], 4);
        const g = [0.42, 0.56, 0.20];
        b.blob(0.80, 0.70, 0.80, 0.1, 4.2, 0.0, 0, g, 0.5);
        b.blob(0.65, 0.55, 0.65, 0.65, 3.5, 0.3, 0, g, 0.5);
        b.blob(0.65, 0.55, 0.65, -0.6, 3.6, -0.2, 0, [0.38, 0.52, 0.18], 0.5);
        b.blob(0.55, 0.50, 0.55, 0.1, 4.9, 0.1, 0, [0.46, 0.60, 0.22], 0.5);
        b.blob(0.50, 0.45, 0.50, 0.3, 2.9, -0.5, 0, [0.38, 0.52, 0.18], 0.5);
        return b.done();
    },

    // Dąb: gruby, krótki pień, potężne poziome konary i szeroka, ciemna, ciężka korona
    _oak() {
        const b = this._B();
        b.limb(0.20, 0.36, 1.9, 0, 0, 0, 0, 0, [0.27, 0.20, 0.14], 6);
        b.limb(0.10, 0.17, 1.4, 0.1, 1.6, 0, 0, -0.75, [0.27, 0.20, 0.14], 5);
        b.limb(0.10, 0.17, 1.3, -0.1, 1.7, 0.05, 0.1, 0.8, [0.27, 0.20, 0.14], 5);
        b.limb(0.08, 0.14, 1.1, 0, 1.8, 0.1, 0.8, 0.1, [0.27, 0.20, 0.14], 5);
        const g = [0.17, 0.35, 0.10];
        b.blob(1.5, 1.05, 1.5, 0.0, 3.3, 0.0, 1, g, 0.45);
        b.blob(1.0, 0.80, 1.0, 1.15, 2.85, 0.4, 0, g, 0.45);
        b.blob(1.0, 0.85, 1.0, -1.15, 2.95, -0.3, 0, [0.15, 0.32, 0.09], 0.45);
        b.blob(0.9, 0.70, 0.9, 0.2, 4.0, -0.5, 0, [0.20, 0.38, 0.11], 0.45);
        b.blob(0.9, 0.70, 0.9, -0.3, 2.7, 0.95, 0, [0.15, 0.32, 0.09], 0.45);
        return b.done();
    },

    // Olsza: ciemny, prosty pień i gęsta, wąska, ciemnozielona korona
    _alder() {
        const b = this._B();
        b.limb(0.09, 0.17, 2.4, 0, 0, 0, 0.02, 0, [0.23, 0.19, 0.16], 5);
        const g = [0.11, 0.26, 0.13];
        b.blob(1.0, 1.5, 1.0, 0.0, 3.4, 0.0, 1, g, 0.4);
        b.blob(0.75, 0.65, 0.75, 0.45, 2.45, 0.2, 0, g, 0.4);
        b.blob(0.60, 0.60, 0.60, -0.3, 4.3, 0.0, 0, [0.14, 0.30, 0.15], 0.4);
        return b.done();
    },

    // Wierzba: niski, pochylony, gruby pień, szeroka korona z zwisającymi witkami
    _willow() {
        const b = this._B();
        b.limb(0.18, 0.32, 1.7, 0, 0, 0, 0.1, 0.12, [0.35, 0.30, 0.24], 6);
        b.limb(0.08, 0.14, 1.0, 0.1, 1.6, 0, 0.5, -0.5, [0.35, 0.30, 0.24], 4);
        const g = [0.50, 0.60, 0.28];
        b.blob(1.5, 0.78, 1.5, 0.15, 2.75, 0.1, 0, g, 0.45);
        b.blob(1.0, 0.60, 1.0, 0.85, 2.45, 0.5, 0, g, 0.45);
        b.blob(0.95, 0.55, 0.95, -0.8, 2.5, -0.4, 0, [0.46, 0.56, 0.26], 0.45);
        // zwisające "kotary": wydłużone bryłki jasnej zieleni opadające od brzegu korony
        const R = this._rng(77);
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + R() * 0.4, rr = 1.05 + R() * 0.55, len = 0.7 + R() * 0.45;
            b.blob(0.30, len, 0.30, Math.cos(a) * rr + 0.15, 2.45 - len * 0.55, Math.sin(a) * rr, 0, [0.55, 0.65, 0.32], 0.2);
        }
        return b.done();
    },

    // Lipa: prosty pień i regularna, gęsta, owalna korona w średniej zieleni
    _linden() {
        const b = this._B();
        b.limb(0.12, 0.21, 2.1, 0, 0, 0, 0, 0, [0.30, 0.25, 0.20], 5);
        const g = [0.21, 0.43, 0.15];
        b.blob(1.35, 1.5, 1.35, 0.0, 3.5, 0.0, 1, g, 0.45);
        b.blob(1.0, 0.7, 1.0, 0.45, 2.6, 0.3, 0, g, 0.45);
        b.blob(0.8, 0.6, 0.8, -0.4, 4.35, -0.1, 0, [0.26, 0.48, 0.17], 0.45);
        return b.done();
    },

    // Klon: rozwidlony pień i szeroka, kopulasta korona w żółtawej zieleni z rudym akcentem na szczycie
    _maple() {
        const b = this._B();
        b.limb(0.14, 0.24, 1.5, 0, 0, 0, 0, 0, [0.34, 0.29, 0.24], 5);
        b.limb(0.08, 0.13, 1.5, 0, 1.4, 0, 0, 0.35, [0.34, 0.29, 0.24], 5);
        b.limb(0.08, 0.13, 1.4, 0, 1.4, 0, 0.1, -0.4, [0.34, 0.29, 0.24], 5);
        const g = [0.34, 0.50, 0.14];
        b.blob(1.1, 0.95, 1.1, -0.75, 3.2, 0.0, 0, g, 0.45);
        b.blob(1.1, 0.95, 1.1, 0.75, 3.3, 0.2, 0, g, 0.45);
        b.blob(1.0, 0.80, 1.0, 0.0, 2.7, 0.75, 0, [0.30, 0.46, 0.12], 0.45);
        b.blob(0.95, 0.75, 0.95, 0.0, 3.95, -0.2, 0, [0.52, 0.50, 0.14], 0.45);
        return b.done();
    },

    // Robinia: powyginany, ciemny pień i rzadka, ażurowa korona z niebieskawych kępek liści
    _robinia() {
        const b = this._B();
        b.limb(0.07, 0.15, 1.8, 0, 0, 0, 0.12, 0.1, [0.20, 0.17, 0.14], 5);
        b.limb(0.05, 0.08, 1.8, 0.2, 1.7, 0.1, -0.15, -0.3, [0.20, 0.17, 0.14], 5);
        b.limb(0.04, 0.06, 1.0, 0.0, 2.8, 0.0, 0.5, 0.7, [0.20, 0.17, 0.14], 4);
        const g = [0.34, 0.52, 0.30];
        b.blob(0.65, 0.5, 0.65, 0.3, 3.9, 0.1, 0, g, 0.5);
        b.blob(0.55, 0.45, 0.55, -0.5, 3.5, 0.2, 0, g, 0.5);
        b.blob(0.60, 0.45, 0.60, 0.8, 3.3, -0.3, 0, [0.30, 0.48, 0.28], 0.5);
        b.blob(0.50, 0.40, 0.50, -0.1, 4.5, -0.2, 0, [0.38, 0.56, 0.32], 0.5);
        b.blob(0.50, 0.40, 0.50, -0.2, 3.0, -0.6, 0, [0.30, 0.48, 0.28], 0.5);
        return b.done();
    }
};
if (typeof module !== 'undefined') module.exports = TreeModels;
