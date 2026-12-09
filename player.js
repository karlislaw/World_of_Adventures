// =====================================================================
//  PLAYER - model ciała gracza i animacje programowe.
//  Wszystko o wyglądzie postaci jest tutaj: z czego jest zbudowana (body),
//  jak się porusza (animations), jak stopy dopasowują się do terenu (footIK)
//  i jakie ma proporcje/kolory (config).
//  Ruch, joystick i kamera zostają w player_controller.js.
//
//  Plik ładowany tylko w głównym wątku (index.html) - worker go nie używa.
//
//  Użycie (main.js):
//    Player.init();                                  // raz, po załadowaniu THREE
//    avatar = Player.create();                       // zwraca PlayerAvatar
//    playerGroup.add(avatar.root);                   // początek układu = stopy postaci
//    avatar.update(delta, playerController.state);   // co klatkę
//
//  Kontrakt ze światem - state podawany do update():
//    speed         [m/s] rzeczywista prędkość poruszania się (0 = stoi)
//    maxSpeed      [m/s] prędkość przy pełnym wychyleniu joysticka
//    slope         nachylenie terenu przed postacią (wzrost/odległość, + = pod górę)
//    grounded      czy stoi na ziemi (na razie zawsze true; pod przyszły skok/upadek)
//    groundHeight  funkcja (x, z) -> wysokość terenu w świecie; bez niej stopy się nie dopasowują
//
//  Układ postaci: patrzy w stronę +Z, lewa strona = +X, prawa = -X, góra = +Y.
//  Rotacje: dodatnie rotation.x pochyla "górne" części do przodu (czubek stopy w dół),
//  a "dolne" (nogi, ręce zwisające w dół) odchyla do tyłu.
// =====================================================================
const Player = {

    // =================================================================
    //  USTAWIENIA - wygląd i charakter ruchu. Tu zmieniasz liczby, nie kod.
    // =================================================================
    config: {
        scale: 1.0,                  // skala całej postaci (1.0 = ok. 1,75 m)
        smooth: true,                // true = gładkie cieniowanie (okrągłe), false = fasetki jak w terenie

        colors: {                    // kolory części (klucze używane w body().color)
            skin:  0xe0ac86,
            hair:  0x3b2a1e,         // zwykła czapka włosów (gdy Hair.config.enabled = false)
            hairBase: 0x2f6fd6,      // podkład pod pasmami fryzury (hair.js), żeby nie prześwitywała czaszka
            shirt: 0x2f9e6b,
            pants: 0x34495e,
            shoes: 0x222222,
            eyes:  0x050505
        },

        // Proporcje [m], wzorowane na modelu z Minecrafta (głowa ~1/4 wysokości, tułów szeroki
        // jak głowa, nogi i ręce grube, krótkie). Zmiana tych liczb przestawia cały model i kości.
        // Kończyny to kapsuły: końce są kulami w przegubach, więc stawy wyglądają gładko.
        dims: {
            headR: 0.20,            // promień głowy (średnica = szerokość tułowia)
            neckOverlap: 0.06,       // o ile głowa wchodzi w tułów

            torsoR: 0.225,           // połowa szerokości tułowia
            torsoDepth: 0.65,         // spłaszczenie tułowia na głębokość (0.5 = głębokość połowa szerokości)
            torsoTop: 0.665,         // górny koniec tułowia, licząc od przegubu bioder
            torsoBottom: -0.04,      // dolny koniec, płaski jak w Minecrafcie (tuż pod przegubem bioder)
            torsoBevel: 0.04,        // zaokrąglenie dolnej krawędzi tułowia

            legR: 0.105,             // grubość nogi
            legX: 0.105,             // odstęp nogi od osi (= legR, nogi stykają się)
            thigh: 0.29,             // udo (przegub biodra -> kolano)
            shin: 0.29,              // łydka (kolano -> kostka)
            footH: 0.09,             // wysokość stopy (od kostki do podeszwy); szerokość stopy = grubość nogi (2 * legR)
            footFront: 0.195,        // jak daleko stopa sięga przed kostkę (tył stopy jest półokręgiem o promieniu legR, równo z łydką)
            footBevel: 0.025,        // zaokrąglenie krawędzi stopy (podeszwa i góra są płaskie)

            armR: 0.09,              // grubość ręki
            sleeveExtra: 0.003,      // o ile rękaw (ramię) jest grubszy od przedramienia, żeby nie migotał w łokciu
            shoulderX: 0.29,         // odstęp barku od osi
            shoulderY: 0.52,         // wysokość barku nad przegubem bioder
            upperArm: 0.23,          // ramię (bark -> łokieć)
            forearm: 0.23,           // przedramię (łokieć -> nadgarstek)
            handR: 0.10,             // dłoń (kula)

            eyeR: 0.035,             // oko (czarna kula)
            eyeX: 0.085,             // rozstaw oczu (połowa)
            eyeY: 0.02,              // wysokość oczu nad środkiem głowy
            eyeSink: 0.01            // o ile oko jest wciśnięte w głowę
        },

        capSegments: 6,              // gładkość zaokrągleń kapsuł
        runSpeed: 6.0,               // zapasowa prędkość maksymalna, gdy state.maxSpeed brak
        blendSpeed: 10,              // jak szybko przechodzimy między animacjami (1/s)
        walkThreshold: 0.15,         // ułamek maxSpeed, od którego animacja chodu ma pełną wagę

        // Parametry chodu: [przy bardzo wolnym marszu, przy pełnej prędkości].
        // Wartości są interpolowane liniowo po t = speed / maxSpeed.
        // Wymach nóg i długość cyklu są dobrane do długości nogi (thigh + shin),
        // żeby stopa w fazie podporu poruszała się mniej więcej tak szybko jak postać.
        gait: {
            stride:   [1.4, 2.8],    // [m] droga na pełny cykl (dwa kroki)
            legSwing: [0.4, 0.8],    // [rad] wymach uda
            knee:     [0.5, 1.5],    // [rad] maks. zgięcie kolana
            armSwing: [0.4, 1.0],    // [rad] wymach ramienia
            elbow:    [0.3, 1.3],    // [rad] zgięcie łokcia
            lean:     [0.03, 0.2],   // [rad] pochylenie tułowia do przodu
            bob:      [0.03, 0.10],  // [m] pionowe ugięcie bioder przy każdym kroku
            twist:    [0.08, 0.25]   // [rad] skręt barków względem bioder
        },

        slopeLean: 0.5,              // [rad na 1.0 nachylenia] dodatkowe pochylenie na zboczu
        slopeLeanMax: 0.35,          // [rad] limit tego pochylenia

        // Jazda konna: pozy [rad] (patrz animations.ride)
        ride: { thigh: 0.8, splay: 0.22, knee: 0.55, foot: 0.1, arm: 0.35, forearm: 0.55, lean: 0.25 },

        idle: {
            breathHz: 0.25,          // oddechów na sekundę
            breath: 0.02,            // [rad] amplituda oddechu (tułów)
            sway: 0.06,              // [rad] delikatne kołysanie barków
            headLook: 0.12           // [rad] rozglądanie się głową
        },

        // Dopasowanie stóp do terenu (IK nóg). Animacja chodu liczy pozy "jak po płaskim",
        // a ta warstwa poprawia je: kostka dostaje wysokość terenu pod stopą (noga zgina się
        // lub prostuje), stopa przechyla się wzdłuż stoku, a biodra opadają, gdy jedna stopa
        // musi sięgnąć niżej niż noga dosięgnie.
        footIK: {
            enabled: true,
            snap: 0.08,              // [m] stopa uniesiona nad ziemię mniej niż tyle "przykleja się" do terenu
            probe: 0.2,              // [m] odległość próbkowania terenu przed/za kostką (nachylenie stopy)
            maxPitch: 0.7,           // [rad] maks. przechylenie stopy
            maxDrop: 0.35,           // [m] maks. obniżenie bioder
            pelvisSpeed: 12,         // jak szybko biodra wracają w górę (1/s)
            pelvisDownSpeed: 40,     // jak szybko opadają, gdy stopa musi sięgnąć niżej (1/s) - szybciej, żeby stopa nie wisiała
            footSpeed: 35            // jak szybko stopa dochodzi do nowego przechyłu (1/s)
        }
    },

    // =================================================================
    //  CIAŁO - opis części, zbudowany z config.dims. Model jest składany pętlą z tej listy,
    //  więc nowa część (plecak, czapka, miecz) to jeden wpis.
    //
    //  name    nazwa części (dostęp: avatar.parts.name)
    //  parent  nazwa rodzica; 'root' = korzeń. Przyrostek '@' = ta sama strona
    //          co dziecko (np. 'armUpper@' dla armLowerL to armUpperL)
    //  at      położenie przegubu (pivotu) względem rodzica [x, y, z]
    //  shape   (opcjonalnie; bez niego część jest tylko przegubem)
    //          'capsule'  [promień, długość całkowita, (zaokrąglenie dołu)]   (kapsuła pionowa;
    //                     z trzecią liczbą dół jest płaski z zaokrągloną krawędzią, 0 = ostra krawędź)
    //          'pill'     [promień, wysokość, zaokrąglenie krawędzi, (rozciągnięcie do przodu)]
    //                     krążek: płaska góra i dół; tył to półokrąg o danym promieniu, a przód (+z)
    //                     jest wydłużony do rozciągnięcie * promień
    //          'sphere'   [promień]
    //          'cap'      [promień, kąt] czasza kuli od bieguna (np. włosy)
    //          'box'      [szer, wys, głęb]
    //          'cylinder' [r góra, r dół, wys]
    //  offset  przesunięcie bryły względem przegubu (część obraca się wokół przegubu)
    //  scale   [x, y, z] skala bryły (np. spłaszczony tułów)
    //  rotate  [x, y, z] obrót samej bryły (np. leżąca stopa)
    //  custom  'hair' = zamiast bryły wstawia pasma fryzury z hair.js (część jest tylko przegubem w środku głowy)
    //  color   klucz z config.colors
    //  mirror  true = powstają dwie części: nazwaL (x dodatnie) i nazwaR (x ujemne)
    //
    //  Rodzic musi być na liście wcześniej niż dziecko.
    // =================================================================
    _strands() { return typeof Hair !== 'undefined' && Hair.config.enabled; },

    body(d) {
        const torsoLen = d.torsoTop - d.torsoBottom;
        const ankleUp = d.legR - d.footH;   // kula kostki (dół łydki) leży o tyle nad przegubem stopy, żeby jej spód dotykał podeszwy
        const eyeZ = Math.sqrt(d.headR * d.headR - d.eyeX * d.eyeX - d.eyeY * d.eyeY) - d.eyeSink;
        return [
            { name: 'hips',     parent: 'root',  at: [0, d.footH + d.thigh + d.shin, 0] },
            { name: 'torso',    parent: 'hips',  at: [0, 0, 0],
              shape: 'capsule', size: [d.torsoR, torsoLen, d.torsoBevel], offset: [0, (d.torsoTop + d.torsoBottom) / 2, 0],
              scale: [1, 1, d.torsoDepth], color: 'shirt' },

            { name: 'head',     parent: 'torso', at: [0, d.torsoTop - d.neckOverlap, 0],
              shape: 'sphere', size: [d.headR], offset: [0, d.headR, 0], color: 'skin' },
            // włosy: pasma z hair.js na podkładzie (czasza przechylona do tyłu: odsłania czoło, sięga za uszy);
            // bez hair.js lub z Hair.config.enabled = false zostaje sama czapka
            ...(this._strands()
                ? [{ name: 'hairBase', parent: 'head', at: [0, d.headR, 0],
                     shape: 'cap', size: [d.headR * 1.02, 1.55], rotate: [-0.45, 0, 0], color: 'hairBase' },
                   { name: 'hairStrands', parent: 'head', at: [0, d.headR, 0], custom: 'hair' }]
                : [{ name: 'hair', parent: 'head', at: [0, d.headR, 0],
                     shape: 'cap', size: [d.headR * 1.06, 1.35], offset: [0, 0, -0.02], rotate: [-0.3, 0, 0], color: 'hair' }]),
            { name: 'eye',      parent: 'head',  at: [d.eyeX, d.headR + d.eyeY, eyeZ],
              shape: 'sphere', size: [d.eyeR], offset: [0, 0, 0], color: 'eyes', mirror: true },

            { name: 'armUpper', parent: 'torso',     at: [d.shoulderX, d.shoulderY, 0],
              shape: 'capsule', size: [d.armR + d.sleeveExtra, d.armR + d.sleeveExtra + d.upperArm, 0],
              offset: [0, (d.armR + d.sleeveExtra - d.upperArm) / 2, 0], color: 'shirt', mirror: true },   // rękaw: płaski dół w łokciu, łokieć to kula przedramienia
            { name: 'armLower', parent: 'armUpper@', at: [0, -d.upperArm, 0],
              shape: 'capsule', size: [d.armR, d.forearm + 2 * d.armR], offset: [0, -d.forearm / 2, 0], color: 'skin', mirror: true },
            { name: 'hand',     parent: 'armLower@', at: [0, -d.forearm, 0],
              shape: 'sphere', size: [d.handR], offset: [0, -0.06, 0], color: 'skin', mirror: true },

            { name: 'legUpper', parent: 'hips',      at: [d.legX, 0, 0],
              shape: 'capsule', size: [d.legR, d.thigh + 2 * d.legR], offset: [0, -d.thigh / 2, 0], color: 'pants', mirror: true },
            { name: 'legLower', parent: 'legUpper@', at: [0, -d.thigh, 0],
              shape: 'capsule', size: [d.legR, d.shin - ankleUp + 2 * d.legR],
              offset: [0, -(d.shin - ankleUp) / 2, 0], color: 'pants', mirror: true },   // okrągły dół = kula kostki, schowana w stopie
            { name: 'foot',     parent: 'legLower@', at: [0, -d.shin, 0],
              shape: 'pill', size: [d.legR, d.footH, d.footBevel, d.footFront / d.legR],
              offset: [0, -d.footH / 2, 0], color: 'shoes', mirror: true }
        ];
    },

    // =================================================================
    //  ANIMACJE - każda to funkcja (pose, c), która ustawia pozy części:
    //    pose.set(nazwa, rx, ry, rz)   obrót części [rad] (nieznana nazwa jest ignorowana)
    //    pose.dy                       przesunięcie bioder w pionie [m]
    //  c: time, phase (faza cyklu chodu), t (0..1 prędkość), speed, slope, g (parametry chodu),
    //     lean (pochylenie ze zbocza).
    //  Wszystkie aktywne animacje są mieszane wagami (patrz chooseWeights).
    //  Pozy zakładają płaski teren; dopasowanie do nierówności robi potem footIK.
    //  Nowa animacja: dopisz tu funkcję, a w chooseWeights - kiedy ma być włączona.
    // =================================================================
    animations: {

        idle(pose, c) {
            const I = Player.config.idle;
            const breath = Math.sin(c.time * Math.PI * 2 * I.breathHz);
            const sway = Math.sin(c.time * 0.7) * I.sway;

            pose.set('torso', breath * I.breath, sway * 0.3, 0);
            pose.set('head', Math.sin(c.time * 0.37) * 0.04, Math.sin(c.time * 0.5) * I.headLook, 0);
            pose.set('armUpperL', 0, 0, 0.06 + breath * 0.02 + sway * 0.2);
            pose.set('armUpperR', 0, 0, -0.06 - breath * 0.02 + sway * 0.2);
            pose.set('armLowerL', -0.12, 0, 0);
            pose.set('armLowerR', -0.12, 0, 0);
            pose.dy = breath * 0.003;
        },

        // Jazda konna (state.mounted): udo do przodu i na boki, łydki zwisają, tułów lekko pochylony, ręce na lejcach.
        // Wartości w config.ride; samo posadzenie na siodle robi mount.js (pozycja korzenia postaci).
        ride(pose, c) {
            const R = Player.config.ride, sway = Math.sin(c.time * 0.8) * 0.01;
            for (const [side, k] of [['L', 1], ['R', -1]]) {
                pose.set('legUpper' + side, -R.thigh, 0, k * R.splay);
                pose.set('legLower' + side, R.knee, 0, 0);
                pose.set('foot' + side, R.foot, 0, 0);
                pose.set('armUpper' + side, -R.arm, 0, k * 0.1);
                pose.set('armLower' + side, -R.forearm, 0, 0);
            }
            pose.set('hips', 0, 0, 0);
            pose.set('torso', R.lean + sway, 0, 0);
            pose.set('head', -R.lean * 0.6 + Math.sin(c.time * 0.37) * 0.03, Math.sin(c.time * 0.5) * 0.08, 0);
            pose.dy = 0;
        },

        walk(pose, c) {
            const g = c.g;
            const ph = c.phase;
            const sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);   // + = ta noga do przodu
            const cL = Math.cos(ph), cR = Math.cos(ph + Math.PI);

            // nogi: udo wymachuje, kolano zgina się, gdy noga przechodzi pod ciałem do przodu
            pose.set('legUpperL', -sL * g.legSwing, 0, 0);
            pose.set('legUpperR', -sR * g.legSwing, 0, 0);
            pose.set('legLowerL', g.knee * Math.max(0, cL) + 0.08, 0, 0);
            pose.set('legLowerR', g.knee * Math.max(0, cR) + 0.08, 0, 0);
            pose.set('footL', 0.15 * sL, 0, 0);
            pose.set('footR', 0.15 * sR, 0, 0);

            // ręce przeciwnie do nóg (lewa ręka z prawą nogą)
            pose.set('armUpperL', -sR * g.armSwing, 0, 0.05);
            pose.set('armUpperR', -sL * g.armSwing, 0, -0.05);
            pose.set('armLowerL', -g.elbow * (0.6 + 0.4 * sR), 0, 0);
            pose.set('armLowerR', -g.elbow * (0.6 + 0.4 * sL), 0, 0);

            // biodra i barki skręcają się w przeciwne strony, tułów pochyla się do przodu
            const lean = g.lean + c.lean;
            pose.set('hips', 0, -sL * g.twist * 0.5, 0);
            pose.set('torso', lean, sL * g.twist, 0);
            pose.set('head', -lean * 0.6, -sL * g.twist * 0.5, 0);   // głowa patrzy przed siebie

            // ciało opada przy rozstawie nóg, unosi się, gdy nogi się mijają
            pose.dy = -g.bob * (1 - Math.cos(2 * ph)) * 0.5;
        }
    },

    // Które animacje mają być włączone teraz i z jaką wagą (suma powinna dawać 1).
    // Tu dopisujesz warunki dla nowych animacji, np. skok gdy !state.grounded.
    chooseWeights(state, t) {
        if (state.mounted) return { idle: 0, walk: 0, ride: 1 };
        const walk = state.speed > 0.1 ? Math.min(1, t / this.config.walkThreshold) : 0;
        return { idle: 1 - walk, walk: walk, ride: 0 };
    },

    // =================================================================
    //  BUDOWA (THREE)
    // =================================================================

    // Tworzy współdzielone materiały i cache geometrii. Wywołać raz, po załadowaniu THREE.
    init() {
        this._geoCache = new Map();
        this._materials = {};
        for (const key of Object.keys(this.config.colors)) {
            this._materials[key] = new THREE.MeshStandardMaterial({
                color: this.config.colors[key], roughness: 0.85, flatShading: !this.config.smooth
            });
        }
        // wektory robocze dla IK (bez alokacji w każdej klatce)
        this._tmp = { p: new THREE.Vector3(), f: new THREE.Vector3(), ik: { hip: 0, knee: 0 } };
        if (this._strands()) Hair.init();
    },

    // Zmiana koloru w locie (dla wszystkich postaci naraz), np. Player.setColor('shirt', 0xcc3333)
    setColor(key, hex) {
        this.config.colors[key] = hex;
        if (this._materials[key]) this._materials[key].color.set(hex);
    },

    // Kapsuła pionowa (środek w początku układu): półkula + walec + półkula, zrobiona z LatheGeometry.
    // Gdy podano bevel (też 0), dolny koniec jest płaski (z zaokrągloną krawędzią) zamiast półkuli: nogi wychodzą
    // wtedy z płaskiej płaszczyzny jak w Minecrafcie, a nie spod zaokrąglonego brzucha.
    _capsule(r, length, bevel) {
        const seg = this.config.capSegments;
        const pts = [];
        const top = length / 2 - r;                       // środek górnej półkuli
        if (bevel !== undefined) {                    // płaski dół (bevel = 0: ostra krawędź)
            const bottom = -length / 2;
            pts.push(new THREE.Vector2(0, bottom));
            if (bevel > 0) {
                for (let i = 0; i <= seg; i++) {          // dolna krawędź: ćwierć okręgu o promieniu bevel
                    const a = -Math.PI / 2 + (i / seg) * (Math.PI / 2);
                    pts.push(new THREE.Vector2(r - bevel + bevel * Math.cos(a), bottom + bevel + bevel * Math.sin(a)));
                }
            } else {
                pts.push(new THREE.Vector2(r, bottom));
            }
        } else {
            for (let i = 0; i <= seg; i++) {              // dolna półkula: od bieguna do równika
                const a = -Math.PI / 2 + (i / seg) * (Math.PI / 2);
                pts.push(new THREE.Vector2(Math.max(0, r * Math.cos(a)), -top + r * Math.sin(a)));
            }
        }
        for (let i = 0; i <= seg; i++) {                  // górna półkula: od równika do bieguna
            const a = (i / seg) * (Math.PI / 2);
            pts.push(new THREE.Vector2(Math.max(0, r * Math.cos(a)), top + r * Math.sin(a)));
        }
        return new THREE.LatheGeometry(pts, seg * 2 + 4);
    },

    // Krążek (środek w początku układu): płaska góra i dół, zaokrąglona krawędź, ściana walcowa
    _pill(r, h, bevel, front) {
        const n = Math.max(2, Math.round(this.config.capSegments / 2));
        const b = Math.min(bevel, r, h / 2);
        const pts = [new THREE.Vector2(0, -h / 2)];
        for (let i = 0; i <= n; i++) {                    // dolna krawędź
            const a = -Math.PI / 2 + (i / n) * (Math.PI / 2);
            pts.push(new THREE.Vector2(r - b + b * Math.cos(a), -h / 2 + b + b * Math.sin(a)));
        }
        for (let i = 0; i <= n; i++) {                    // górna krawędź
            const a = (i / n) * (Math.PI / 2);
            pts.push(new THREE.Vector2(r - b + b * Math.cos(a), h / 2 - b + b * Math.sin(a)));
        }
        pts.push(new THREE.Vector2(0, h / 2));
        const geo = new THREE.LatheGeometry(pts, this.config.capSegments * 2 + 4);

        // przód (z > 0) wydłużamy do front * r; tył zostaje półokręgiem pasującym do nogi.
        // Normalne skalujemy macierzą odwrotną transponowaną (nz / k), żeby cieniowanie zostało gładkie.
        if (front && front !== 1) {
            const pos = geo.attributes.position, nor = geo.attributes.normal;
            for (let i = 0; i < pos.count; i++) {
                const z = pos.getZ(i);
                if (z > 1e-9) {
                    pos.setZ(i, z * front);
                    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i) / front;
                    const l = Math.hypot(nx, ny, nz) || 1;
                    nor.setXYZ(i, nx / l, ny / l, nz / l);
                }
            }
            pos.needsUpdate = true; nor.needsUpdate = true;
        }
        return geo;
    },

    _geometry(spec) {
        const key = spec.shape + ':' + spec.size.join(',');
        let geo = this._geoCache.get(key);
        if (!geo) {
            const s = spec.size;
            const n = this.config.capSegments;
            switch (spec.shape) {
                case 'capsule':  geo = this._capsule(s[0], s[1], s[2]); break;
                case 'pill':     geo = this._pill(s[0], s[1], s[2] || 0, s[3] || 1); break;
                case 'sphere':   geo = new THREE.SphereGeometry(s[0], n * 2 + 4, n + 4); break;
                case 'cap':      geo = new THREE.SphereGeometry(s[0], n * 2 + 4, n + 2, 0, Math.PI * 2, 0, s[1]); break;
                case 'box':      geo = new THREE.BoxGeometry(s[0], s[1], s[2]); break;
                case 'cylinder': geo = new THREE.CylinderGeometry(s[0], s[1], s[2], 10); break;
                default: throw new Error('Player: nieznany kształt ' + spec.shape);
            }
            this._geoCache.set(key, geo);
        }
        return geo;
    },

    // Składa postać z listy body(). Zwraca PlayerAvatar (root = Group ze stopami w y=0)
    create(appearance) {
        const app = (typeof Appearance !== 'undefined') ? Appearance.sanitize(appearance) : null;
        // własne materiały tej postaci (kolory skóry, ubrań, butów, włosów); oczy i podkład pasm są wspólne
        const mats = Object.assign({}, this._materials);
        for (const key of ['skin', 'shirt', 'pants', 'shoes', 'hair']) {
            mats[key] = new THREE.MeshStandardMaterial({ color: this.config.colors[key], roughness: 0.85, flatShading: !this.config.smooth });
        }
        const root = new THREE.Group();
        root.scale.setScalar(this.config.scale);
        const parts = { root };
        let hair = null;

        for (const spec of this.body(this.config.dims)) {
            if (spec.name === 'hairBase') this._hairBaseSpec = spec;                       // fryzurę składa _applyHair
            if (spec.name === 'hairBase' || spec.name === 'hairStrands' || spec.name === 'hair') continue;
            for (const side of (spec.mirror ? ['L', 'R'] : [''])) {
                const sign = side === 'R' ? -1 : 1;
                const name = spec.name + side;
                const parentName = spec.parent.endsWith('@') ? spec.parent.slice(0, -1) + side : spec.parent;
                const parent = parts[parentName];
                if (!parent) throw new Error(`Player: część "${name}" ma nieznanego rodzica "${parentName}"`);

                const pivot = new THREE.Group();
                pivot.name = name;
                pivot.position.set(spec.at[0] * sign, spec.at[1], spec.at[2]);

                if (spec.shape) {
                    const mesh = new THREE.Mesh(this._geometry(spec), mats[spec.color]);
                    const o = spec.offset || [0, 0, 0];
                    mesh.position.set(o[0] * sign, o[1], o[2]);
                    if (spec.scale) mesh.scale.set(spec.scale[0], spec.scale[1], spec.scale[2]);
                    if (spec.rotate) mesh.rotation.set(spec.rotate[0], spec.rotate[1], spec.rotate[2]);
                    pivot.add(mesh);
                }
                if (spec.custom === 'hair') {
                    hair = Hair.create(this.config.dims.headR);   // pasma w układzie środka głowy
                    pivot.add(hair.mesh);
                }

                parent.add(pivot);
                parts[name] = pivot;
            }
        }
        const av = new PlayerAvatar(root, parts, { hair });
        av.mats = mats;
        av.hairRoot = new THREE.Group();                               // środek głowy
        av.hairRoot.position.set(0, this.config.dims.headR, 0);
        parts.head.add(av.hairRoot);
        av.hairStyle = -1;
        if (app) this.applyAppearance(av, app);
        return av;
    },

    // Ustawia wygląd istniejącej postaci (kolory + fryzura). Można wołać wielokrotnie (podgląd w kreatorze).
    applyAppearance(av, appearance) {
        if (!av || !av.mats || typeof Appearance === 'undefined') return;
        const app = Appearance.sanitize(appearance);
        const c = Appearance.colors(app);
        for (const key of ['skin', 'shirt', 'pants', 'shoes', 'hair']) av.mats[key].color.set(c[key]);
        let style = app.hair;
        if (Appearance.hairStyles[style].strands && !this._strands()) style = Appearance.hairStyles.findIndex((h) => h.id === 'short');   // brak hair.js: zwykła krótka fryzura
        if (av.hairStyle !== style) this._applyHair(av, style);
    },

    // Wymienia fryzurę: usuwa starą (i jej zasoby), składa nową z brył albo z pasm hair.js
    _applyHair(av, style) {
        const R = this.config.dims.headR;
        for (let i = av.hairRoot.children.length - 1; i >= 0; i--) {
            const ch = av.hairRoot.children[i];
            av.hairRoot.remove(ch);
            if (ch.userData.ownGeometry && ch.geometry && ch.geometry.dispose) ch.geometry.dispose();
        }
        if (av.hair && av.hair.material && av.hair.material.dispose) av.hair.material.dispose();
        av.hair = null;
        const def = Appearance.hairStyles[style];
        if (def.strands) {
            const base = new THREE.Mesh(this._geometry(this._hairBaseSpec), this._materials.hairBase);
            const sp = this._hairBaseSpec;
            if (sp.rotate) base.rotation.set(sp.rotate[0], sp.rotate[1], sp.rotate[2]);
            av.hairRoot.add(base);
            av.hair = Hair.create(R);
            av.hair.mesh.userData.ownGeometry = true;
            av.hairRoot.add(av.hair.mesh);
        } else {
            av.hairRoot.add(Appearance.buildHair(style, av.mats.hair));
        }
        av.hairStyle = style;
    }
};

function _clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function _smooth01(x) { const t = _clamp(x, 0, 1); return t * t * (3 - 2 * t); }

// Dwukostkowe IK nogi w płaszczyźnie przód-tył. (vy, vz) = wektor od przegubu biodra do celu
// (kostki) w układzie bioder. Wynik: out.hip = obrót uda, out.knee = zgięcie kolana (>= 0),
// w konwencji tego pliku (dodatni obrót uda odchyla stopę do tyłu, dodatnie kolano zgina łydkę do tyłu).
function _solveLeg(a, b, vy, vz, out) {
    const D = _clamp(Math.hypot(vy, vz), Math.abs(a - b) + 1e-4, a + b - 1e-4);   // nie sięgniemy dalej niż noga ma
    const thetaT = Math.atan2(-vz, -vy);                                         // kierunek do celu: 0 = prosto w dół
    const alpha = Math.acos(_clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1)); // kąt przy biodrze
    const phi = Math.acos(_clamp((a * a + b * b - D * D) / (2 * a * b), -1, 1));   // kąt wewnętrzny w kolanie
    out.hip = thetaT - alpha;
    out.knee = Math.PI - phi;
}

// Poza jednej animacji: obroty części + przesunięcie bioder
class AvatarPose {
    constructor(names) {
        this.names = names;
        this.rot = {};
        for (const n of names) this.rot[n] = [0, 0, 0];
        this.dy = 0;
    }
    reset() {
        for (const n of this.names) { const r = this.rot[n]; r[0] = r[1] = r[2] = 0; }
        this.dy = 0;
    }
    set(name, x, y, z) {
        const r = this.rot[name];
        if (r) { r[0] = x; r[1] = y; r[2] = z; }
    }
}

// Jedna postać: trzyma części, fazę chodu i wagi animacji
class PlayerAvatar {
    // Zwalnia zasoby tej postaci (własne materiały i pasma włosów); wołać po usunięciu jej ze sceny
    dispose() {
        if (this.hair) {
            if (this.hair.mesh.geometry && this.hair.mesh.geometry.dispose) this.hair.mesh.geometry.dispose();
            if (this.hair.material && this.hair.material.dispose) this.hair.material.dispose();
            this.hair = null;
        }
        if (this.mats) for (const key of ['skin', 'shirt', 'pants', 'shoes', 'hair']) { if (this.mats[key].dispose) this.mats[key].dispose(); }
    }

    constructor(root, parts, extras) {
        this.root = root;
        this.parts = parts;
        this.hair = (extras && extras.hair) || null;   // uchwyt do włosów z hair.js (kołysanie)

        const names = Object.keys(parts).filter(n => n !== 'root');
        this.names = names;
        this.hipsBaseY = parts.hips ? parts.hips.position.y : 0;

        this.time = 0;
        this.phase = 0;           // faza cyklu chodu [0..2π)
        this.weights = {};
        this.poses = {};
        for (const a of Object.keys(Player.animations)) {
            this.weights[a] = 0;
            this.poses[a] = new AvatarPose(names);
        }
        this.weights.idle = 1;

        this._g = {};             // bieżące parametry chodu (używane ponownie, bez alokacji)
        this._ctx = { time: 0, phase: 0, t: 0, speed: 0, slope: 0, lean: 0, g: this._g };

        // nogi do IK (jeśli ktoś usunie część nogi z body(), IK po prostu się wyłączy)
        this.legs = [];
        for (const side of ['L', 'R']) {
            const upper = parts['legUpper' + side], lower = parts['legLower' + side];
            if (upper && lower) {
                this.legs.push({ upper, lower, foot: parts['foot' + side] || null,
                                 fr: 0, tx: 0, ty: 0, tz: 0, lift: 0, slope: 0, abs: 0, gw: 1 });
            }
        }
        this.pelvisDrop = 0;      // bieżące obniżenie bioder przez IK [m, świat]
    }

    update(delta, state) {
        const cfg = Player.config;
        const speed = state.speed || 0;
        const maxSpeed = state.maxSpeed || cfg.runSpeed;
        const t = Math.min(1, speed / maxSpeed);
        this.time += delta;

        // parametry chodu dla bieżącej prędkości
        for (const k of Object.keys(cfg.gait)) {
            const r = cfg.gait[k];
            this._g[k] = r[0] + (r[1] - r[0]) * t;
        }

        // faza liczona z przebytego dystansu: im szybciej, tym szybszy cykl
        if (speed > 0.05) {
            this.phase = (this.phase + Math.PI * 2 * speed * delta / this._g.stride) % (Math.PI * 2);
        }

        const c = this._ctx;
        c.time = this.time; c.phase = this.phase; c.t = t; c.speed = speed;
        c.slope = state.slope || 0;
        c.lean = Math.max(-cfg.slopeLeanMax, Math.min(cfg.slopeLeanMax, c.slope * cfg.slopeLean));

        // wagi: płynne dochodzenie do wartości docelowych
        const targets = Player.chooseWeights(state, t);
        const k = 1 - Math.exp(-cfg.blendSpeed * delta);
        for (const a of Object.keys(this.weights)) {
            this.weights[a] += ((targets[a] || 0) - this.weights[a]) * k;
        }

        // pozy aktywnych animacji
        for (const a of Object.keys(this.poses)) {
            if (this.weights[a] < 0.001) continue;
            this.poses[a].reset();
            Player.animations[a](this.poses[a], c);
        }

        // mieszanie póz i zastosowanie do części
        let dy = 0;
        for (const a of Object.keys(this.poses)) {
            if (this.weights[a] >= 0.001) dy += this.weights[a] * this.poses[a].dy;
        }
        for (const n of this.names) {
            let rx = 0, ry = 0, rz = 0;
            for (const a of Object.keys(this.poses)) {
                const w = this.weights[a];
                if (w < 0.001) continue;
                const r = this.poses[a].rot[n];
                rx += w * r[0]; ry += w * r[1]; rz += w * r[2];
            }
            this.parts[n].rotation.set(rx, ry, rz);
        }
        if (this.parts.hips) this.parts.hips.position.y = this.hipsBaseY + dy;

        // dopasowanie stóp do terenu (po tym, jak poza jest już ustawiona)
        if (cfg.footIK.enabled && state.groundHeight && this.parts.hips && this.legs.length) {
            this._footIK(delta, state.groundHeight);
        }

        // włosy: bezwładność liczona po ostatecznym ustawieniu głowy
        if (this.hair) Hair.follow(this.hair, this.parts.head, delta, this.time);
    }

    // IK stóp. Kroki:
    //  1. Z pozy animacji bierzemy pozycję kostki każdej nogi (świat) i liczymy, ile stopa jest
    //     uniesiona nad poziomem postaci. Stopa blisko ziemi "przykleja się" do terenu pod sobą,
    //     stopa wysoko w powietrzu (zamach) zachowuje swoje uniesienie, ale liczone od terenu.
    //  2. Jeśli którakolwiek kostka musi być niżej, niż noga dosięgnie, biodra opadają.
    //  3. Dwukostkowe IK ustawia udo i kolano tak, by kostka trafiła w cel.
    //  4. Stopa przechyla się wzdłuż stoku (tym mocniej, im bliżej ziemi jest).
    _footIK(delta, ground) {
        const cfg = Player.config, F = cfg.footIK, d = cfg.dims;
        const T = Player._tmp, p = T.p, f = T.f;
        const hips = this.parts.hips;
        const s = this.root.scale.x;
        const sole = d.footH * s;                      // od kostki do podeszwy [świat]

        this.root.updateWorldMatrix(true, true);
        this.root.getWorldPosition(p);
        const rootY = p.y;
        this.root.getWorldDirection(f);                // +Z postaci w świecie
        const fl = Math.hypot(f.x, f.z) || 1;
        const fx = f.x / fl, fz = f.z / fl;

        let minDelta = 0;
        for (const L of this.legs) {
            L.lower.localToWorld(p.set(0, -d.shin, 0));   // kostka według animacji
            const ax = p.x, ay = p.y, az = p.z;

            const lift = ay - (rootY + sole);             // uniesienie stopy ponad poziom postaci
            const liftAdj = lift > 0 ? lift * _smooth01(lift / (F.snap * s)) : 0;
            L.tx = ax; L.tz = az;
            L.lift = lift / s;
            L.slope = (ground(ax + fx * F.probe, az + fz * F.probe) -
                       ground(ax - fx * F.probe, az - fz * F.probe)) / (2 * F.probe);

            // przechył stopy wzdłuż stoku i waga "stopa na ziemi" (1 = przy ziemi, 0 = w powietrzu)
            L.abs = _clamp(-Math.atan(L.slope), -F.maxPitch, F.maxPitch);
            L.gw = 1 - _smooth01((L.lift - 0.03) / 0.09);
            // płaska podeszwa przechylona o kąt a leży pod kostką niżej o sole / cos(a)
            L.ty = ground(ax, az) + sole / Math.cos(L.abs * L.gw) + liftAdj;

            const dl = L.ty - ay;
            if (dl < minDelta) minDelta = dl;
        }

        // biodra opadają, gdy któraś stopa ma sięgnąć niżej niż noga dosięgnie
        const dropTarget = _clamp(minDelta, -F.maxDrop * s, 0);
        const pRate = dropTarget < this.pelvisDrop ? F.pelvisDownSpeed : F.pelvisSpeed;
        this.pelvisDrop += (dropTarget - this.pelvisDrop) * (1 - Math.exp(-pRate * delta));
        hips.position.y += this.pelvisDrop / s;
        hips.updateWorldMatrix(false, true);

        const ik = T.ik;
        for (const L of this.legs) {
            hips.worldToLocal(p.set(L.tx, L.ty, L.tz));
            _solveLeg(d.thigh, d.shin, p.y - L.upper.position.y, p.z - L.upper.position.z, ik);
            L.upper.rotation.x = ik.hip;
            L.lower.rotation.x = ik.knee;

            if (L.foot) {
                // stopa równolegle do stoku; w powietrzu zostaje poza z animacji
                const rel = L.abs - ik.hip - ik.knee - hips.rotation.x;
                const fk = L.foot.rotation.x;
                const want = fk + (rel - fk) * L.gw;
                L.fr += (want - L.fr) * (1 - Math.exp(-F.footSpeed * delta));
                L.foot.rotation.x = L.fr;
            }
        }
    }
}
