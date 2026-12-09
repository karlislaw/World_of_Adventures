// =====================================================================
//  CAPY MODEL - kapibara-wierzchowiec (siatka z Meshy w capy_data.js) z kośćmi, animacjami proceduralnymi
//  (idle, bieg, sprint), siodłem, uprzężą i dynamicznymi lejcami.
//  Użycie: const c = CapyModel.create(); grupa.add(c.root); co klatkę c.update(dt, predkosc_m_s);
//          c.dispose() po usunięciu. Jeźdźca sadza Mount (mount.js) na punkcie CapyModel.config.seat.
//  Układ: przód = +Z, kopyta na y = 0, grzbiet ok. 0,95 m, długość ok. 1,9 m (po skali config.scale).
//  Siatka i materiał są wspólne dla wszystkich kapibar, kości, siodło i lejce osobne dla każdej.
//  Kolory jak reszta gry: bez konwersji sRGB (renderer gry jest liniowy).
// =====================================================================
const CapyModel = {
    config: {
        scale: 1.0,
        seat: { y: 1.03, z: -0.06 },
        riderBob: 0.2,                          // ile podskoku grzbietu przenosi się na jeźdźca (0 = stoi nieruchomo, 1 = cały)            // gdzie siedzą biodra jeźdźca [m, przed skalą]
        strideLen: 1.6,                         // [m] droga na jeden cykl nóg (częstość kroków = prędkość / strideLen)
        runSpeed: 5.5, sprintSpeed: 8.0         // [m/s] od tej prędkości animacja przechodzi w bieg / sprint
    },
    _shared: null,
    BODY_Y: -0.54,

    _dec(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; },

    // Wspólna geometria z wagami skinningu (liczona raz)
    _build() {
        if (this._shared) return this._shared;
        const Q = new Int16Array(this._dec(CapyData.Q)), CB = new Uint8Array(this._dec(CapyData.CB)), IX = new Uint16Array(this._dec(CapyData.IX));
        const N = Q.length / 3, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
        for (let i = 0; i < N * 3; i++) pos[i] = Q[i] / 32767 * 0.96;
        for (let i = 0; i < N * 3; i++) col[i] = CB[i] / 255;
        const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
        const si = new Uint16Array(N * 4), sw = new Float32Array(N * 4);
        for (let i = 0; i < N; i++) {
            const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
            const tm = ss(-.70, -.80, z) * (1 - ss(.08, .14, Math.abs(x))), k = 1 - tm;
            const wh = ss(.50, .66, z) * ss(0, .14, y);
            const wn = Math.max(0, ss(.35, .55, z) * ss(.12, .28, y) - wh);
            const sc = Math.min(1, Math.max(0, (-.72 - z) / .2));
            const sx = ss(.04, .09, Math.abs(x)), sd = x > 0 ? 1 : 0;
            const mF = ss(.12, .20, z) * (1 - ss(.40, .48, z)) * sx * ss(.10, -.10, y) * k, lF = ss(-.12, -.28, y);
            const mH = ss(-.28, -.36, z) * (1 - ss(-.62, -.70, z)) * sx * ss(.12, -.10, y) * k, lH = ss(-.10, -.30, y);
            const w = new Array(13).fill(0);
            w[1] = wn * k; w[2] = wh * k; w[3] = tm * (1 - sc); w[4] = tm * sc;
            w[5 + 2 * sd] = mF * (1 - lF); w[6 + 2 * sd] = mF * lF;
            w[9 + 2 * sd] = mH * (1 - lH); w[10 + 2 * sd] = mH * lH;
            w[0] = Math.max(0, 1 - w.reduce((a, b) => a + b, 0));
            const ord = w.map((v, j) => [v, j]).sort((a, b) => b[0] - a[0]).slice(0, 4);
            const s = ord.reduce((a, o) => a + o[0], 0) || 1;
            for (let j = 0; j < 4; j++) { si[i * 4 + j] = ord[j][1]; sw[i * 4 + j] = ord[j][0] / s; }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
        geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
        geo.setIndex(new THREE.BufferAttribute(IX, 1));
        geo.computeVertexNormals();
        const mk = (c, r) => new THREE.MeshStandardMaterial({ color: c, roughness: r == null ? 0.8 : r });
        this._shared = {
            geo,
            mat: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, skinning: true }),
            eye: new THREE.MeshStandardMaterial({ color: 0x140c07, roughness: 0.12, metalness: 0.1 }),
            glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
            pad: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
            leather: mk(0x5a3418, 0.6), strap: mk(0x2e1d10, 0.7), rein: mk(0x6a2a16, 0.8),
            gold: new THREE.MeshStandardMaterial({ color: 0xd8b24e, roughness: 0.4, metalness: 0.3 }),
            eyeGeo: new THREE.SphereGeometry(0.017, 14, 10), glintGeo: new THREE.SphereGeometry(0.0045, 8, 6),
            sphere: new THREE.SphereGeometry(1, 14, 10), stirrup: new THREE.TorusGeometry(.032, .006, 6, 14), ring: new THREE.TorusGeometry(.014, .004, 6, 12)
        };
        return this._shared;
    },

    create() {
        const sh = this._build(), bones = [], bw = [], own = [];       // own: geometrie tej kapibary (do dispose)
        const B = (parent, x, y, z) => {
            const b = new THREE.Bone(), p = parent ? bw[bones.indexOf(parent)] : [0, 0, 0];
            b.position.set(x - p[0], y - p[1], z - p[2]);
            if (parent) parent.add(b);
            bones.push(b); bw.push([x, y, z]); return b;
        };
        const body = B(null, 0, this.BODY_Y, 0.15), neck = B(body, 0, 0.28, 0.30), head = B(neck, 0, 0.30, 0.55);
        const tl = []; { let par = body; for (const p of [[0, .05, -.72], [0, -.08, -.85]]) { par = B(par, ...p); tl.push(par); } }   // kości 3, 4
        const legs = [];    // [przód -x, przód +x, tył -x, tył +x]; kości 5..12
        for (const [s, u, l] of [[-1, [.15, 0, .30], [.13, -.28, .28]], [1, [.15, 0, .30], [.13, -.28, .28]], [-1, [.18, .05, -.40], [.17, -.30, -.48]], [1, [.18, .05, -.40], [.17, -.30, -.48]]]) {
            const up = B(body, s * u[0], u[1], u[2]), lo = B(up, s * l[0], l[1], l[2]); legs.push({ up, lo });
        }

        const S = this.config.scale, root = new THREE.Group(), holder = new THREE.Group();
        const mesh = new THREE.SkinnedMesh(sh.geo, sh.mat);
        mesh.position.y = 0.54; mesh.add(body); mesh.castShadow = true; mesh.frustumCulled = false;
        holder.scale.setScalar(S); holder.add(mesh); root.add(holder);
        root.updateMatrixWorld(true);              // skala i pozycje rodziców muszą być aktualne w chwili bind
        const skel = new THREE.Skeleton(bones);
        mesh.bind(skel);

        // oczy na kości głowy
        const eyes = [];
        for (const s of [-1, 1]) {
            const g = new THREE.Group();
            g.position.set(s * 0.134, 0.40 - 0.30, 0.68 - 0.55); g.rotation.y = s * 0.9;
            const ball = new THREE.Mesh(sh.eyeGeo, sh.eye); ball.scale.set(1, 1, 0.75);
            const glint = new THREE.Mesh(sh.glintGeo, sh.glint); glint.position.set(0.005, 0.007, 0.011);
            g.add(ball, glint); head.add(g); eyes.push(g);
        }

        // ---- siodło, uprząż (obiekty na kościach; współrzędne w układzie siatki, więc odejmujemy pozycję kości) ----
        const att = (bone, idx, obj, p) => { obj.position.set(p[0] - bw[idx][0], p[1] - bw[idx][1], p[2] - bw[idx][2]); obj.castShadow = true; bone.add(obj); return obj; };
        const tube = (pts, closed, r, mat, bone, idx) => {
            const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => new THREE.Vector3(...q)), closed), closed ? 24 : 14, r, 6, closed);
            own.push(g); return att(bone, idx, new THREE.Mesh(g, mat), [0, 0, 0]);
        };
        const ell = (mat, c, r, bone, idx) => { const m = new THREE.Mesh(sh.sphere, mat); m.scale.set(...r); return att(bone, idx, m, c); };
        const tbz = [-.4, -.3, -.1, .05, .15, .25, .35], tby = [.405, .41, .395, .375, .385, .42, .47];
        const tb = z => { if (z <= tbz[0]) return tby[0]; for (let i = 1; i < tbz.length; i++) if (z <= tbz[i]) { const f = (z - tbz[i - 1]) / (tbz[i] - tbz[i - 1]); return tby[i - 1] + f * (tby[i] - tby[i - 1]); } return tby[tby.length - 1]; };
        {   // czaprak z jasną lamówką
            const NZ = 8, NT = 14, rx = .25, ry = .32, o = .02, ps = [], cs = [], ix = [];
            const trim = new THREE.Color(0xd9b25b), base = new THREE.Color(0x7a1f26);
            for (let i = 0; i <= NZ; i++) {
                const z = -.28 + .48 * i / NZ;
                for (let j = 0; j <= NT; j++) {
                    const th = (-55 + 110 * j / NT) * Math.PI / 180;
                    ps.push((rx + o) * Math.sin(th), tb(z) - ry + (ry + o) * Math.cos(th), z);
                    const c = (j === 0 || j === NT || i === 0 || i === NZ) ? trim : base; cs.push(c.r, c.g, c.b);
                }
            }
            for (let i = 0; i < NZ; i++) for (let j = 0; j < NT; j++) { const a = i * (NT + 1) + j, b = a + 1, c = a + NT + 1, d = c + 1; ix.push(a, c, b, b, c, d); }
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(ps, 3));
            g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
            g.setIndex(ix); g.computeVertexNormals(); own.push(g);
            att(body, 0, new THREE.Mesh(g, sh.pad), [0, 0, 0]);
        }
        ell(sh.leather, [0, tb(-.04) + .03, -.04], [.15, .04, .2], body, 0);       // siedzisko
        ell(sh.leather, [0, tb(.14) + .06, .15], [.04, .065, .045], body, 0);      // łęk przedni
        ell(sh.leather, [0, tb(-.22) + .05, -.21], [.14, .06, .04], body, 0);      // łęk tylny
        {   // popręg pod brzuchem
            const gp = []; for (let a = 52; a <= 308; a += 14) { const th = a * Math.PI / 180; gp.push([.29 * Math.sin(th), .055 + .33 * Math.cos(th), .07]); }
            tube(gp, false, .014, sh.strap, body, 0);
        }
        for (const sd of [-1, 1]) {   // puśliska i strzemiona
            tube([[sd * .215, .25, -.04], [sd * .30, .13, -.04], [sd * .335, -.02, -.04]], false, .008, sh.leather, body, 0);
            const st = new THREE.Mesh(sh.stirrup, sh.gold); st.rotation.y = Math.PI / 2; att(body, 0, st, [sd * .335, -.07, -.04]);
        }
        {   // uzda: nachrapnik, potylicznik, policzkowe, kółka
            const ring = (z, rx, ry, cy) => { const q = []; for (let a = 0; a < 360; a += 30) { const th = a * Math.PI / 180; q.push([rx * Math.sin(th), cy + ry * Math.cos(th), z]); } return q; };
            tube(ring(.80, .11, .16, .283), true, .009, sh.strap, head, 2);
            const hr = [.207, .212, .213, .212, .185, .173, .177, .19, .194, .193, .186, .189, .19, .189, .186, .193, .194, .19, .177, .173, .185, .212, .213, .212];
            tube(hr.map((r, i) => { const th = i * 15 * Math.PI / 180; return [(r + .008) * Math.sin(th), .30 + (r + .008) * Math.cos(th), .62]; }), true, .009, sh.strap, head, 2);
            for (const sd of [-1, 1]) {
                tube([[sd * .192, .36, .62], [sd * .15, .345, .71], [sd * .112, .325, .80]], false, .007, sh.strap, head, 2);
                const rg = new THREE.Mesh(sh.ring, sh.gold); rg.rotation.y = Math.PI / 2; att(head, 2, rg, [sd * .12, .30, .80]);
            }
        }
        // lejce: wstęga liczona co klatkę w układzie korzenia (kółka uzdy -> łęk siodła)
        const RN = 18;
        const reins = [-1, 1].map(sd => {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RN + 1) * 12), 3));
            const ix = []; for (let i = 0; i < RN; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; ix.push(a, a + 4, b, b, a + 4, b + 4); }
            g.setIndex(ix); own.push(g);
            const m = new THREE.Mesh(g, sh.rein); m.frustumCulled = false; root.add(m);
            const pts = [[.12, .30, .80, 1], [.17, .335, .72, 1], [.245, .40, .55, .6], [.225, .50, .36, .15], [.035, .52, .15, 0]]
                .map(q => ({ p: new THREE.Vector3(sd * q[0] * S, (q[1] + .54) * S, q[2] * S), w: q[3] }));
            return { m, pts, sd };
        });
        return new CapyRig({ root, body, neck, head, tl, legs, eyes, reins, RN, skel, own, S });
    }
};

class CapyRig {
    constructor(p) {
        Object.assign(this, p);
        this.t = 0; this.state = 0; this.phi = 0; this.blinkAt = 2; this.blinkT = -1; this.sniff = 0; this.nextSniff = 5;
        this.Dh = new THREE.Matrix4(); this.Db = new THREE.Matrix4(); this.Ri = new THREE.Matrix4(); this.v1 = new THREE.Vector3(); this.v2 = new THREE.Vector3();
        this.seatY = CapyModel.config.seat.y * p.S; this.seatZ = CapyModel.config.seat.z * p.S;
    }

    // speed [m/s]: 0 = stoi, ~runSpeed = bieg, ~sprintSpeed = sprint (płynnie pomiędzy)
    update(delta, speed) {
        const C = CapyModel.config, dt = Math.min(delta, 0.05);
        this.t += dt;
        const t = this.t, b = Math.sin(t * 1.3), body = this.body, neck = this.neck, head = this.head;
        const target = speed < 0.2 ? 0 : speed <= C.runSpeed ? Math.max(0.35, speed / C.runSpeed) : 1 + Math.min(1, (speed - C.runSpeed) / (C.sprintSpeed - C.runSpeed));
        this.state += (target - this.state) * Math.min(1, dt * 4);
        const st = this.state, wa = Math.min(st, 1), wr = Math.max(0, st - 1), mv = Math.min(1, st);
        body.scale.set(1 + 0.006 * b, 1 + 0.014 * b, 1 + 0.006 * b);
        const freq = Math.min(5.2, Math.max(1.2, speed / C.strideLen));     // kroków na sekundę z faktycznej prędkości (nogi nie ślizgają się)
        this.phi += dt * Math.PI * 2 * freq * Math.min(1, st * 4);
        const phi = this.phi, amp = 0.55 * wa + 0.35 * wr, fold = 0.6 * wa + 0.5 * wr;
        const P = [0, Math.PI * (1 - wr) + 0.5 * wr, (1 - wr) * Math.PI + wr * (Math.PI + 0.5), wr * Math.PI];
        this.legs.forEach((l, i) => {
            const ph = phi + P[i];
            l.up.rotation.x = -Math.sin(ph) * amp * (i < 2 ? 1 : 0.9);
            l.lo.rotation.x = Math.max(0, Math.cos(ph)) * fold;
        });
        body.position.y = CapyModel.BODY_Y + (0.02 * wa + 0.035 * wr) * Math.sin(2 * phi);
        body.rotation.x = Math.sin(phi - 0.6) * 0.10 * wr + Math.sin(2 * phi) * 0.015 * wa;
        body.rotation.z = Math.sin(t * 0.37) * 0.008 * (1 - mv) + Math.sin(phi * 0.5) * 0.05 * wr;
        // głowa i szyja (węszenie w spoczynku)
        this.nextSniff -= dt; if (this.nextSniff < 0) { this.sniff = 1; this.nextSniff = 6 + Math.random() * 7; }
        this.sniff = Math.max(0, this.sniff - dt * 0.45);
        const sp2 = this.sniff > 0 ? Math.sin((1 - this.sniff) * Math.PI) : 0, sn = sp2 * (0.5 + 0.5 * Math.sin(t * 14));
        neck.rotation.y = (Math.sin(t * 0.31) * 0.12 + Math.sin(t * 0.13 + 1) * 0.08) * (1 - 0.8 * mv);
        neck.rotation.x = 0.012 * b - sp2 * 0.05 + 0.04 * wa + 0.08 * wr + Math.sin(2 * phi + 1) * 0.02 * mv;
        head.rotation.x = Math.sin(t * 0.27) * 0.05 * (1 - mv) - sp2 * 0.12 + sn * 0.03 + 0.06 * wr;
        head.rotation.y = Math.sin(t * 0.31 - 0.6) * 0.06 * (1 - mv);
        head.rotation.z = Math.sin(2 * phi) * 0.08 * wr;
        // mruganie
        this.blinkAt -= dt;
        if (this.blinkAt < 0 && this.blinkT < 0) { this.blinkT = 0; this.blinkAt = 2.5 + Math.random() * 4.5; }
        let bl = 0;
        if (this.blinkT >= 0) { this.blinkT += dt; bl = Math.sin(Math.min(this.blinkT / 0.2, 1) * Math.PI); if (this.blinkT > 0.2) this.blinkT = -1; }
        for (const e of this.eyes) e.scale.y = 1 - 0.9 * bl;
        // ogon
        this.tl.forEach((s, i) => { s.rotation.z = Math.sin(t * (1.1 + 4 * wr) - i * 0.8) * (0.1 + 0.3 * wr); s.rotation.x = 0.1 * wr; });
        this.root.updateMatrixWorld(true);
        this._reins(wa + wr, t);
    }

    // Lejce w układzie korzenia: pozycja kółek uzdy idzie za głową, końce przy łęku za ciałem
    _reins(mvm, t) {
        const Dh = this.Dh, Db = this.Db, Ri = this.Ri, v1 = this.v1, v2 = this.v2, bi = this.skel.boneInverses;
        Ri.copy(this.root.matrixWorld).invert();
        Dh.multiplyMatrices(Ri, this.head.matrixWorld).multiply(bi[2]);
        Db.multiplyMatrices(Ri, this.body.matrixWorld).multiply(bi[0]);
        const RN = this.RN;
        for (const r of this.reins) {
            const cp = r.pts.map((q, i) => {
                v1.copy(q.p).applyMatrix4(Dh); v2.copy(q.p).applyMatrix4(Db);
                const v = v2.lerp(v1, q.w).clone();
                if (i === 2 || i === 3) v.y += Math.sin(t * 9 + i * 1.7 + r.sd) * (0.006 + 0.04 * mvm) - 0.01;
                return v;
            });
            const pts = new THREE.CatmullRomCurve3(cp).getPoints(RN);
            const pa = r.m.geometry.attributes.position, R = 0.0055;
            pts.forEach((p, i) => {
                pa.setXYZ(i * 4, p.x + R, p.y, p.z); pa.setXYZ(i * 4 + 1, p.x, p.y + R, p.z);
                pa.setXYZ(i * 4 + 2, p.x - R, p.y, p.z); pa.setXYZ(i * 4 + 3, p.x, p.y - R, p.z);
            });
            pa.needsUpdate = true; r.m.geometry.computeVertexNormals(); r.m.geometry.computeBoundingSphere();
        }
    }

    // Zwalnia własne geometrie (siatka i materiały są wspólne)
    dispose() { for (const g of this.own) if (g.dispose) g.dispose(); this.own = []; }
}
if (typeof module !== 'undefined') module.exports = { CapyModel, CapyRig };
