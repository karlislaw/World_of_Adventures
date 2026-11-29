// =====================================================================
//  HAIR - fryzura postaci: bob do brody z grzywką, w niebiesko-różowo-fioletowe pasma.
//  Zbudowana jak trawa w plants.js: tysiące cienkich wstążek rysowanych jednym
//  wywołaniem (InstancedBufferGeometry), a kształt, kolor i kołysanie liczy vertex shader.
//
//  Podział jak w Plants:
//    generate()  - CZYSTE dane (bez THREE): dla każdego pasma losuje, gdzie wyrasta, jak długie jest,
//                  jak się układa i jakiego jest koloru. Deterministyczne (seed).
//    init()/create() - część THREE: materiał, geometria wstążki, mesh.
//    follow()    - co klatkę: sprężyna "bezwładności" włosów + czas do shadera.
//
//  Układ współrzędnych: początek = środek głowy, +Y góra, +Z przód (twarz).
//  Pasmo opisują dwa kąty korzenia na kuli głowy: phi (azymut, 0 = prosto do przodu,
//  dodatni w stronę +X) i theta (kąt od czubka głowy, 90° = równik).
//  Pasmo idzie po kuli południkiem w dół do równika, a potem zwisa pionowo
//  (z lekkim rozchyleniem flare i podwinięciem końcówek curl). Funkcja hairCurve
//  w shaderze i Hair.curveAt() w JS to ten sam wzór (JS służy do testów).
//
//  Plik ładowany tylko w głównym wątku (index.html), przed player.js.
// =====================================================================
const Hair = {

    config: {
        enabled: true,           // false = Player użyje zwykłej czapki włosów (bez pasm)
        seed: 20241103,          // zmiana liczby = inne ułożenie pasm, ta sama fryzura
        segments: 7,             // na ile odcinków dzielona jest wstążka (gładkość zagięcia)

        // Oświetlenie ma zgadzać się ze sceną z main.js (AmbientLight 0.7, DirectionalLight 0.8 z (50,100,50)),
        // bo shader liczy je sam, tak jak trawa.
        light: { ambient: 0.7, direct: 0.8, dir: [50, 100, 50] },

        // Kolory pasm (hex, jak w innych częściach modelu)
        palette: {
            deepBlue: 0x2a62c8,  // nasada niebieskich pasm
            blue:     0x3f93f0,
            sky:      0x86d0ff,  // jasne końcówki
            purple:   0x8051dc,
            magenta:  0xd23fd2,
            pink:     0xf58be0
        },

        // Fryzura. Długości w ułamkach promienia głowy, licząc od równika (ujemne = poniżej).
        style: {
            count: 260,              // pasma na głowie (bez grzywki i czubka) - mniej, ale grubsze
            bangs: 40,               // pasma grzywki
            width: [0.06, 0.1],      // [m] szerokość wstążki przy nasadzie (było 0.032-0.058 przy 520 pasmach)
            bangWidth: [0.06, 0.09],

            crownCount: 40,          // pasma wyrastające z samego czubka (równomiernie wokół), żeby nie było łysinki
            crownTheta: [0, 22],     // [°] gdzie od czubka wyrastają
            crownWidth: [0.08, 0.12],
            crownFrontEnd: 36,       // [°] z przodu pasma czubka kończą się tu (pod nimi startuje grzywka)
            surfaceMargin: 0.012,    // [m] odstęp wstążek od powierzchni głowy
            layerDepth: 0.03,        // [m] różnica warstw: pasma od góry głowy leżą na tych od dołu

            faceExclude: 52,         // [°] od przodu: w tym sektorze rośnie tylko grzywka
            faceBand: 85,            // [°] w pasie okalającym twarz korzenie tylko wysoko na głowie...
            faceBandTheta: 60,       // [°] ...nie niżej niż ten kąt (włosy nie wyrastają z policzka)
            rootThetaMax: 88,        // [°] najniższy korzeń (tuż nad równikiem)

            endFront: -1.08,         // pasma okalające twarz: do brody i trochę niżej
            endSide: -0.92,          // boki: do brody (krócej = końcówki nie wchodzą w ramiona)
            endBack: -0.5,           // tył: krótszy, do karku (bob)
            chop: 0.12,              // [ułamek promienia] losowe skracanie, rwane końcówki

            wave: 0.3,               // [rad] falowanie pasm w boki
            flare: [0.01, 0.04],     // [m] rozchylenie końcówek na zewnątrz (objętość)
            curl: [0.0, 0.03],       // [m] podwinięcie końcówek do środka

            bangRootTheta: [28, 42], // [°] gdzie grzywka wyrasta (od czubka); niżej = czubek głowy zostaje niebieski
            bangEndTheta: [63, 71],  // [°] gdzie się kończy: tuż nad oczami (górna krawędź oczu jest na ok. 74°; wyżej niż 71° wstęgi dotykałyby oczu)
            bangSpread: 48,          // [°] szerokość grzywki na czole (± od środka)
            bangSweep: [0.18, 0.45], // [rad] o ile grzywka rozchodzi się na boki ku dołowi
            bangPart: 0.06,          // [rad] przedziałek (przesunięcie od środka)

            streakWidth: 0.35,       // [rad] szerokość pasma koloru wokół głowy
            bangStreakWidth: 0.2,
            streakNoise: 0.2,        // szansa, że pasmo wybije się z koloru swojego pasa
            crownColorTheta: 40,     // [°] wyżej niż to: głównie niebieskie czubek głowy
            lowerTheta: 65           // [°] niżej niż to: spodnia warstwa, różowo-fioletowa
        },

        // Kołysanie: punkt-masa na sprężynie (w świecie) zostaje w tyle za głową,
        // a różnica wchodzi do shadera jako wektor kołysania.
        sway: {
            stiffness: 140,          // sztywność sprężyny
            damping: 9.5,            // tłumienie
            gain: 0.25,              // jak mocno opóźnienie zamienia się na wychylenie włosów
            max: 0.08                // [m] największe wychylenie końcówek
        }
    },

    // =================================================================
    //  CZĘŚĆ 1: GENEROWANIE (czyste dane, bez THREE)
    // =================================================================

    rng(seed) {
        let a = seed >>> 0;
        return function () {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    },

    _hash(n) {
        n = Math.imul(n ^ 0x9E3779B9, 0x85EBCA6B); n ^= n >>> 13;
        n = Math.imul(n, 0xC2B2AE35); n ^= n >>> 16;
        return (n >>> 0) / 4294967296;
    },

    // R = promień głowy. Zwraca tablice na pasma:
    //   geo0 [phi, theta, długość, szerokość]   geo1 [sweep, flare, curl, przesunięcie warstwy]
    //   misc [faza, giętkość]   colA/colB [rgb nasady i końcówki]
    generate(R) {
        const S = this.config.style, P = this.config.palette;
        const rng = this.rng(this.config.seed);
        const D = Math.PI / 180;
        const lerp = (a, b, t) => a + (b - a) * t;
        const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
        const range = (r) => r[0] + rng() * (r[1] - r[0]);
        const rgb = (hex) => [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255];

        const FAM = {                                  // pary kolorów nasada -> końcówka
            blue:   [rgb(P.deepBlue), rgb(P.sky)],
            blueP:  [rgb(P.blue), rgb(P.purple)],
            purple: [rgb(P.purple), rgb(P.magenta)],
            pink:   [rgb(P.magenta), rgb(P.pink)]
        };
        const famNames = ['blue', 'blue', 'blueP', 'purple', 'pink', 'pink'];   // waga: niebieskiego i różowego najwięcej
        const pickFam = (h) => famNames[Math.min(famNames.length - 1, Math.floor(h * famNames.length))];

        const Rs = R + S.surfaceMargin;
        const total = S.count + S.bangs + S.crownCount;
        const out = {
            geo0: new Float32Array(total * 4), geo1: new Float32Array(total * 4), misc: new Float32Array(total * 2),
            colA: new Float32Array(total * 3), colB: new Float32Array(total * 3), count: 0, bangCount: 0
        };
        const put = (phi, theta, L, width, sweep, flare, curl, rOff, flex, famName) => {
            const i = out.count++;
            out.geo0.set([phi, theta, L, width], i * 4);
            out.geo1.set([sweep, flare, curl, rOff], i * 4);
            out.misc.set([rng() * 6.2832, flex], i * 2);
            out.colA.set(FAM[famName][0], i * 3);
            out.colB.set(FAM[famName][1], i * 3);
        };

        // --- pasma włosów (boki, tył, czubek) ---
        const cosMax = Math.cos(S.rootThetaMax * D);
        let made = 0, guard = 0;
        while (made < S.count && guard++ < S.count * 40) {
            const phi = (rng() * 2 - 1) * Math.PI;
            const a = Math.abs(phi);
            if (a < S.faceExclude * D) continue;                       // przód: tylko grzywka
            const theta = Math.acos(1 - rng() * (1 - cosMax));          // równomiernie po czaszy kuli
            if (a < S.faceBand * D && theta > S.faceBandTheta * D) continue;

            // długość: wokół twarzy najdłuższe, boki do brody, tył krótki
            let f = lerp(S.endFront, S.endSide, smooth(65 * D, 100 * D, a));
            f = lerp(f, S.endBack, smooth(105 * D, 165 * D, a));
            f += (rng() * 2 - 1) * S.chop;
            const hang = Math.max(0.012, -f * R);

            // warstwy: im wyżej korzeń, tym dalej od głowy (leży na spodnich pasmach)
            const rOff = S.layerDepth * Math.pow(1 - theta / (Math.PI / 2), 0.6) * (0.5 + 0.5 * rng());
            const arc = Math.max(0, Math.PI / 2 - theta) * (Rs + rOff);
            const L = arc + hang;

            let sweep = (rng() * 2 - 1) * S.wave;
            if (a < 85 * D) sweep = Math.abs(sweep) * Math.sign(phi);   // przy twarzy pasma odchodzą od oczu, nie ku nim

            // kolor: pasma wokół głowy (jak refleksy), czubek niebieski, spód różowo-fioletowy
            let fam = pickFam(this._hash(Math.floor((phi + Math.PI) / S.streakWidth) + 101));
            if (rng() < S.streakNoise) fam = pickFam(rng());
            if (theta < S.crownColorTheta * D) fam = rng() < 0.75 ? 'blue' : 'blueP';
            else if (theta > S.lowerTheta * D) fam = rng() < 0.65 ? 'pink' : 'purple';

            put(phi, theta, L, range(S.width), sweep, range(S.flare), range(S.curl), rOff, 0.6 + 0.4 * rng(), fam);
            made++;
        }

        // --- czubek głowy: pasma równomiernie wokół osi głowy, każde schodzi południkiem w dół ---
        for (let i = 0; i < S.crownCount; i++) {
            const phi = ((i + rng() * 0.8) / S.crownCount * 2 - 1) * Math.PI;   // stratyfikacja: bez dziur
            const theta = range(S.crownTheta) * D;
            const rOff = S.layerDepth * (0.75 + 0.25 * rng());                  // leżą na wierzchu
            const a = Math.abs(phi);
            let L;
            if (a < S.faceExclude * D) {
                L = Math.max(0.01, (S.crownFrontEnd * D - theta) * (Rs + rOff)); // przód: kończą się nad grzywką
            } else {
                let f = lerp(S.endSide, S.endBack, smooth(105 * D, 165 * D, a)) + (rng() * 2 - 1) * S.chop;
                const arc = Math.max(0, Math.PI / 2 - theta) * (Rs + rOff);
                L = arc + Math.max(0.012, -f * R);
            }
            let sweep = (rng() * 2 - 1) * S.wave;
            if (a < 85 * D) sweep = Math.abs(sweep) * Math.sign(phi);
            const fam = rng() < 0.7 ? 'blue' : 'blueP';
            put(phi, theta, L, range(S.crownWidth), sweep, range(S.flare), range(S.curl), rOff, 0.6 + 0.4 * rng(), fam);
        }

        // --- grzywka: z przodu głowy, schodzi na czoło, kończy się nad oczami, rozchodzi się na boki ---
        for (let i = 0; i < S.bangs; i++) {
            const phi = (rng() + rng() - 1) * S.bangSpread * D;        // gęściej przy środku
            const theta = range(S.bangRootTheta) * D;
            const thetaEnd = range(S.bangEndTheta) * D;
            const rOff = S.layerDepth * 0.9 * (0.6 + 0.4 * rng());
            const L = (thetaEnd - theta) * (Rs + rOff);
            const sweep = (phi - S.bangPart >= 0 ? 1 : -1) * range(S.bangSweep);

            let fam;
            const h = this._hash(Math.floor((phi + Math.PI) / S.bangStreakWidth) + 977);
            fam = h < 0.55 ? 'pink' : h < 0.82 ? 'blue' : 'purple';
            if (rng() < S.streakNoise) fam = pickFam(rng());

            put(phi, theta, L, range(S.bangWidth), sweep, 0, 0, rOff, 0.35, fam);
            out.bangCount++;
        }
        return out;
    },

    // Środek pasma w punkcie t (0 = nasada, 1 = koniec). To samo, co hairCurve w shaderze.
    // data = wynik generate(), i = numer pasma, Rs = promień powierzchni (R + surfaceMargin)
    curveAt(data, i, Rs, t, out) {
        const phi0 = data.geo0[i * 4], theta0 = data.geo0[i * 4 + 1], L = data.geo0[i * 4 + 2];
        const sweep = data.geo1[i * 4], flare = data.geo1[i * 4 + 1], curl = data.geo1[i * 4 + 2];
        const R = Rs + data.geo1[i * 4 + 3];
        const s = t * L;
        const arc = Math.max(0, Math.PI / 2 - theta0) * R;
        const phi = phi0 + sweep * t;
        const dx = Math.sin(phi), dz = Math.cos(phi);
        if (s <= arc) {
            const th = theta0 + s / R;
            out.x = dx * Math.sin(th) * R; out.y = Math.cos(th) * R; out.z = dz * Math.sin(th) * R;
        } else {
            const h = s - arc;
            const u = h / Math.max(L - arc, 0.0001);
            const e = Math.min(1, Math.max(0, (u - 0.55) / 0.45));
            const rad = R + flare * u - curl * (e * e * (3 - 2 * e));
            out.x = dx * rad; out.y = -h; out.z = dz * rad;
        }
        return out;
    },

    // =================================================================
    //  CZĘŚĆ 2: WYGLĄD (THREE)
    // =================================================================

    // Geometria wstążki i materiał wzorcowy. Wywołać raz, po załadowaniu THREE.
    init() {
        const seg = this.config.segments;
        const pos = [], idx = [];
        for (let i = 0; i <= seg; i++) { const t = i / seg; pos.push(-1, t, 0, 1, t, 0); }   // (strona, t, 0)
        for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
        const base = new THREE.BufferGeometry();
        base.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
        base.setIndex(idx);
        this._ribbon = base;

        const L = this.config.light;
        this._material = new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
                uTime: { value: 0 },
                uR: { value: 0.2 },
                uSway: { value: new THREE.Vector3() },
                uLightDir: { value: new THREE.Vector3(L.dir[0], L.dir[1], L.dir[2]).normalize() },
                uAmbient: { value: L.ambient },
                uDirect: { value: L.direct }
            }]),
            fog: true,
            side: THREE.DoubleSide,
            vertexShader: `
                uniform float uTime;
                uniform float uR;
                uniform vec3 uSway;
                attribute vec4 aGeo0;   // phi0, theta0, length, width
                attribute vec4 aGeo1;   // sweep, flare, curl, rOff
                attribute vec2 aMisc;   // phase, flex
                attribute vec3 aColA;
                attribute vec3 aColB;
                varying vec3 vColor;
                varying vec3 vNormalW;
                varying float vShine;
                #include <fog_pars_vertex>

                const float HALF_PI = 1.5707963;

                // środek pasma w punkcie t; ten sam wzór co Hair.curveAt() w JS
                vec3 hairCurve(float t) {
                    float L = aGeo0.z;
                    float R = uR + aGeo1.w;
                    float s = t * L;
                    float arc = max(0.0, HALF_PI - aGeo0.y) * R;
                    float phi = aGeo0.x + aGeo1.x * t;
                    vec3 dirH = vec3(sin(phi), 0.0, cos(phi));
                    if (s <= arc) {
                        float th = aGeo0.y + s / R;
                        return vec3(dirH.x * sin(th) * R, cos(th) * R, dirH.z * sin(th) * R);
                    }
                    float h = s - arc;
                    float u = h / max(L - arc, 0.0001);
                    float rad = R + aGeo1.y * u - aGeo1.z * smoothstep(0.55, 1.0, u);
                    return vec3(dirH.x * rad, -h, dirH.z * rad);
                }

                void main() {
                    float t = position.y;
                    float side = position.x;
                    float flex = aMisc.y;

                    vec3 c = hairCurve(t);
                    float tc = clamp(t + 0.02, 0.04, 1.0);
                    vec3 tangent = normalize(hairCurve(tc) - hairCurve(tc - 0.04));
                    vec3 outN = normalize(c);

                    // kołysanie: czubki zostają w tyle bardziej niż nasada (t do kwadratu) + drobne falowanie
                    vec3 sway = uSway * (t * t * flex);
                    sway += vec3(sin(uTime * 1.7 + aMisc.x), 0.0, cos(uTime * 1.3 + aMisc.x * 1.7)) * (0.004 * t * flex);
                    c += sway;
                    float rr = length(c);
                    if (rr < uR) c *= uR / rr;            // pasma nie wchodzą w głowę

                    vec3 sideV = normalize(cross(tangent, outN));
                    float width = aGeo0.w * (1.0 - 0.75 * smoothstep(0.3, 1.0, t));   // zwężające się końcówki
                    vec3 p = c + sideV * (side * width * 0.5);       // width = pełna szerokość wstążki

                    vec3 n = normalize(cross(sideV, tangent));
                    if (dot(n, outN) < 0.0) n = -n;
                    vNormalW = normalize(mat3(modelMatrix) * n);

                    float g = smoothstep(0.0, 1.0, t);
                    vColor = mix(aColA, aColB, g) * (0.8 + 0.2 * g) * (0.92 + 0.16 * fract(aMisc.x * 7.31));
                    vShine = sin(uTime * 1.1 + t * 5.0 + aMisc.x) * 0.5 + 0.5;

                    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
                    gl_Position = projectionMatrix * mvPosition;
                    #include <fog_vertex>
                }
            `,
            fragmentShader: `
                uniform vec3 uLightDir;
                uniform float uAmbient;
                uniform float uDirect;
                varying vec3 vColor;
                varying vec3 vNormalW;
                varying float vShine;
                #include <fog_pars_fragment>
                void main() {
                    float ndl = max(dot(normalize(vNormalW), uLightDir), 0.0);
                    vec3 col = vColor * (uAmbient + uDirect * ndl);
                    col += vColor * (0.10 * vShine * ndl);          // delikatny, przesuwający się połysk
                    gl_FragColor = vec4(col, 1.0);
                    #include <fog_fragment>
                }
            `
        });
    },

    // Buduje włosy dla głowy o promieniu R. Zwraca uchwyt dla follow(); h.mesh dodajemy do głowy
    // (mesh ma środek w środku głowy).
    create(R) {
        const data = this.generate(R);
        const base = this._ribbon;
        const inst = new THREE.InstancedBufferGeometry();
        inst.index = base.index.clone();
        inst.setAttribute('position', base.attributes.position.clone());
        inst.setAttribute('aGeo0', new THREE.InstancedBufferAttribute(data.geo0.slice(0, data.count * 4), 4));
        inst.setAttribute('aGeo1', new THREE.InstancedBufferAttribute(data.geo1.slice(0, data.count * 4), 4));
        inst.setAttribute('aMisc', new THREE.InstancedBufferAttribute(data.misc.slice(0, data.count * 2), 2));
        inst.setAttribute('aColA', new THREE.InstancedBufferAttribute(data.colA.slice(0, data.count * 3), 3));
        inst.setAttribute('aColB', new THREE.InstancedBufferAttribute(data.colB.slice(0, data.count * 3), 3));
        inst.instanceCount = data.count;
        inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), R * 3);

        const material = this._material.clone();
        material.uniforms.uR.value = R + this.config.style.surfaceMargin;
        const mesh = new THREE.Mesh(inst, material);
        mesh.frustumCulled = false;

        return {
            mesh, material, data,
            rest: [0, R * 0.4, 0],                       // gdzie (w układzie głowy) "wisi" masa włosów
            pos: new THREE.Vector3(), vel: new THREE.Vector3(),
            tmp: new THREE.Vector3(), ready: false
        };
    },

    // Co klatkę (po ustawieniu pozy głowy): sprężyna bezwładności i czas do shadera.
    // head = Object3D głowy (jej przegub), h = wynik create().
    follow(h, head, delta, time) {
        const S = this.config.sway;
        head.updateWorldMatrix(true, false);
        const rest = h.rest, t = h.tmp;

        t.set(rest[0], rest[1], rest[2]);
        head.localToWorld(t);                            // punkt spoczynku w świecie
        if (!h.ready) { h.pos.copy(t); h.vel.set(0, 0, 0); h.ready = true; }

        const dt = Math.min(delta, 1 / 30);
        const ax = S.stiffness * (t.x - h.pos.x) - S.damping * h.vel.x;
        const ay = S.stiffness * (t.y - h.pos.y) - S.damping * h.vel.y;
        const az = S.stiffness * (t.z - h.pos.z) - S.damping * h.vel.z;
        h.vel.x += ax * dt; h.vel.y += ay * dt; h.vel.z += az * dt;
        h.pos.x += h.vel.x * dt; h.pos.y += h.vel.y * dt; h.pos.z += h.vel.z * dt;

        // opóźnienie punktu względem spoczynku, w układzie głowy (żeby kołysanie obracało się z głową)
        t.copy(h.pos);
        head.worldToLocal(t);
        t.set(t.x - rest[0], t.y - rest[1], t.z - rest[2]).multiplyScalar(S.gain);
        const len = t.length();
        if (len > S.max) t.multiplyScalar(S.max / len);

        const u = h.material.uniforms;
        u.uSway.value.copy(t);
        u.uTime.value = time;
    }
};
