// =====================================================================
//  APPEARANCE - wygląd postaci: dane + fryzury z brył + zapis na koncie
//
//  Wygląd to 6 liczb (numery z gotowych palet), nie dowolne kolory:
//    { hair, hairColor, skin, shirt, pants, shoes }
//  Dzięki temu zapis ma kilkadziesiąt bajtów, serwer łatwo go sprawdza, a inni gracze dostają go w kilku bajtach.
//
//  Fryzura to lista brył w układzie środka głowy (+Y góra, +Z przód, promień głowy 0.20 m):
//    { k: 'sphere'|'cone'|'cylinder'|'box', p: [x,y,z], s: [sx,sy,sz], r: [rx,ry,rz], m: true }
//    k  kształt jednostkowy (kula/stożek/walec o promieniu 1 i wysokości 1, kostka 1x1x1), s = skala,
//    r  obrót (radiany, kolejność XYZ jak w THREE), m = dodaj lustrzane odbicie po drugiej stronie (x -> -x).
//  Gotowe fryzury to po prostu zapisane listy brył; edytor własnych fryzur będzie zmieniał tę samą listę.
//  Fryzura 'strands' to dotychczasowe kolorowe pasma z hair.js (nie zmienia koloru).
//
//  Czysta logika (bez THREE) jest na górze pliku, część THREE (buildHair) na dole.
// =====================================================================
const Appearance = {

    palettes: {
        skin:  [0xf3d2b8, 0xe0ac86, 0xc68642, 0x9b6a43, 0x6d4630, 0x4a2f22],
        hair:  [0x2a1c14, 0x5b3a22, 0xb88a4a, 0xe8d28a, 0xb8321e, 0x8a8f99],
        shirt: [0x2f9e6b, 0x2f6fd6, 0xc0392b, 0xd4a017, 0x8e44ad, 0xe8e8e8, 0x2b2b2b, 0xe67e22],
        pants: [0x34495e, 0x2b2b2b, 0x6b4a2b, 0x4b5d3a, 0x7f8c8d, 0x1f3a6b],
        shoes: [0x222222, 0x6b4a2b, 0xe8e8e8, 0xc0392b]
    },

    hairStyles: [
        { id: 'strands', name: 'Pasma', strands: true, parts: [] },
        { id: 'bald', name: 'Łysy', parts: [] },
        { id: 'short', name: 'Krótkie', parts: [
            { k: 'sphere', p: [0, 0.05, -0.03], s: [0.213, 0.185, 0.215] },
            { k: 'sphere', p: [0, 0.14, 0.1], s: [0.12, 0.05, 0.07] }
        ] },
        { id: 'long', name: 'Długie', parts: [
            { k: 'sphere', p: [0, 0.05, -0.03], s: [0.213, 0.185, 0.215] },
            { k: 'sphere', p: [0, -0.1, -0.12], s: [0.19, 0.3, 0.1] },
            { k: 'sphere', p: [0.17, -0.02, -0.02], s: [0.05, 0.14, 0.1], m: true }
        ] },
        { id: 'ponytail', name: 'Kucyk', parts: [
            { k: 'sphere', p: [0, 0.05, -0.03], s: [0.213, 0.185, 0.215] },
            { k: 'sphere', p: [0, 0.02, -0.215], s: [0.05, 0.05, 0.05] },
            { k: 'cone', p: [0, -0.12, -0.25], s: [0.06, 0.24, 0.06], r: [3.342, 0, 0] }
        ] },
        { id: 'mohawk', name: 'Irokez', parts: [
            { k: 'cone', p: [0, 0.17, 0.11], s: [0.035, 0.08, 0.05] },
            { k: 'cone', p: [0, 0.17, 0.055], s: [0.035, 0.12, 0.05] },
            { k: 'cone', p: [0, 0.17, 0], s: [0.035, 0.15, 0.05] },
            { k: 'cone', p: [0, 0.17, -0.055], s: [0.035, 0.12, 0.05] },
            { k: 'cone', p: [0, 0.17, -0.11], s: [0.035, 0.08, 0.05] }
        ] },
        { id: 'bun', name: 'Kok', parts: [
            { k: 'sphere', p: [0, 0.05, -0.03], s: [0.213, 0.185, 0.215] },
            { k: 'sphere', p: [0, 0.2, -0.05], s: [0.09, 0.09, 0.09] }
        ] },
        { id: 'spiky', name: 'Kolce', parts: [
            { k: 'sphere', p: [0, 0.05, -0.03], s: [0.213, 0.185, 0.215] },
            { k: 'cone', p: [0.0, 0.17, 0.12], s: [0.04, 0.14, 0.04], r: [0.55, 0, -0.0] },
            { k: 'cone', p: [0.094, 0.17, 0.075], s: [0.04, 0.14, 0.04], r: [0.343, 0, -0.43] },
            { k: 'cone', p: [0.117, 0.17, -0.027], s: [0.04, 0.14, 0.04], r: [-0.122, 0, -0.536] },
            { k: 'cone', p: [0.052, 0.17, -0.108], s: [0.04, 0.14, 0.04], r: [-0.496, 0, -0.239] },
            { k: 'cone', p: [-0.052, 0.17, -0.108], s: [0.04, 0.14, 0.04], r: [-0.496, 0, 0.239] },
            { k: 'cone', p: [-0.117, 0.17, -0.027], s: [0.04, 0.14, 0.04], r: [-0.122, 0, 0.536] },
            { k: 'cone', p: [-0.094, 0.17, 0.075], s: [0.04, 0.14, 0.04], r: [0.343, 0, 0.43] },
            { k: 'cone', p: [0, 0.2, 0], s: [0.045, 0.17, 0.045] }
        ] },
        { id: 'afro', name: 'Afro', parts: [
            { k: 'sphere', p: [0, 0.07, -0.11], s: [0.29, 0.26, 0.27] }
        ] }
    ],

    FIELDS: ['hair', 'hairColor', 'skin', 'shirt', 'pants', 'shoes'],

    _listeners: [],
    current: null,

    init() {
        this.current = this.load();
        if (typeof Auth !== 'undefined') Auth.onChange(() => { this.current = this.load(); this._emit(); });
        return this;
    },

    defaults() { return { hair: 0, hairColor: 0, skin: 1, shirt: 0, pants: 0, shoes: 0 }; },

    // ile wariantów ma dane pole
    sizeOf(field) {
        if (field === 'hair') return this.hairStyles.length;
        const pal = field === 'hairColor' ? this.palettes.hair : this.palettes[field];
        return pal.length;
    },

    // Zwraca poprawny wygląd z dowolnego wejścia (złe/brakujące pola -> domyślne)
    sanitize(a) {
        const d = this.defaults(), out = {};
        for (const f of this.FIELDS) {
            const v = a && Number.isInteger(a[f]) ? a[f] : d[f];
            out[f] = v >= 0 && v < this.sizeOf(f) ? v : d[f];
        }
        return out;
    },

    // krótki zapis do wysyłania innym graczom: [6 liczb]
    encode(a) { a = this.sanitize(a); return this.FIELDS.map((f) => a[f]); },
    decode(arr) {
        const o = {};
        if (Array.isArray(arr)) this.FIELDS.forEach((f, i) => { o[f] = arr[i]; });
        return this.sanitize(o);
    },
    same(a, b) { return this.FIELDS.every((f) => a[f] === b[f]); },

    // ---- zapis na koncie (przeglądarka; docelowo serwer/baza) ----
    _key() {
        let id = 'guest';
        try { if (typeof Auth !== 'undefined' && Auth.user && Auth.user.sub) id = Auth.user.sub; } catch (e) {}
        return 'geo_appearance_v1:' + id;
    },
    hasSaved() { try { return !!localStorage.getItem(this._key()); } catch (e) { return false; } },
    load() {
        try {
            const raw = localStorage.getItem(this._key());
            if (raw) return this.sanitize(JSON.parse(raw));
        } catch (e) {}
        return this.defaults();
    },
    save(a) {
        this.current = this.sanitize(a);
        try { localStorage.setItem(this._key(), JSON.stringify(this.current)); } catch (e) {}
        this._emit();
        return this.current;
    },
    onChange(fn) { this._listeners.push(fn); },
    _emit() { for (const fn of this._listeners) { try { fn(this.current); } catch (e) { console.error(e); } } },

    colors(a) {
        a = this.sanitize(a);
        return {
            skin: this.palettes.skin[a.skin], shirt: this.palettes.shirt[a.shirt], pants: this.palettes.pants[a.pants],
            shoes: this.palettes.shoes[a.shoes], hair: this.palettes.hair[a.hairColor]
        };
    },

    // ---- THREE ----
    _geo: null,
    _unitGeo(kind) {
        if (!this._geo) {
            this._geo = {
                sphere: new THREE.SphereGeometry(1, 14, 10),
                cone: new THREE.ConeGeometry(1, 1, 10),
                cylinder: new THREE.CylinderGeometry(1, 1, 1, 10),
                box: new THREE.BoxGeometry(1, 1, 1)
            };
        }
        return this._geo[kind] || this._geo.sphere;
    },

    // Grupa brył fryzury (środek = środek głowy). Wszystkie bryły dzielą materiał `material`.
    buildHair(styleIndex, material) {
        const g = new THREE.Group();
        const style = this.hairStyles[styleIndex];
        if (!style) return g;
        const add = (p, s, r, k) => {
            const m = new THREE.Mesh(this._unitGeo(k), material);
            m.position.set(p[0], p[1], p[2]);
            m.scale.set(s[0], s[1], s[2]);
            m.rotation.set(r[0], r[1], r[2]);
            g.add(m);
        };
        for (const part of style.parts) {
            const r = part.r || [0, 0, 0];
            add(part.p, part.s, r, part.k);
            if (part.m) add([-part.p[0], part.p[1], part.p[2]], part.s, [r[0], -r[1], -r[2]], part.k);
        }
        return g;
    }
};
if (typeof module !== 'undefined') module.exports = Appearance;
