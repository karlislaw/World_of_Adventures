// =====================================================================
//  MENU - ekran główny w stylu Valheim / Enshrouded.
//  - Poziomo: lewa strona (1/4) to przyciski START i PEŁNY EKRAN, 
//    prawa strona (3/4) to trójwymiarowa postać z możliwością obrotu palcem/myszką.
//  - Pionowo: przyciski wskakują na górę, a postać wyświetla się pod nimi.
// =====================================================================
const Menu = {
    isOpen: true,
    _yaw: 0,
    _yawVel: 0,
    _drag: null,

    init(onStartGame) {
        this._onStart = onStartGame;
        this._buildDom();
        this._ensurePreview();
        document.body.classList.add('menu-open');   // chowa HUD (joystick, przyciski, debug), dopóki menu jest otwarte
        if (typeof Auth !== 'undefined') Auth.onChange(() => this._refresh());
        // wygląd z konta (po zalogowaniu albo wczytaniu z serwera) od razu na postaci w menu
        if (typeof Appearance !== 'undefined') Appearance.onChange((a) => {
            if (this._previewAvatar && !this._cr) Player.applyAppearance(this._previewAvatar, a);
        });
        this._refresh();
    },

    // START jest nieaktywny, dopóki świat w tle się nie załaduje ORAZ gracz nie jest zalogowany kontem Google
    setReady(ready, label) {
        this._ready = ready;
        this._label = label;
        this._refresh();
    },

    // komunikat pod przyciskami (błąd logowania, nazwa zalogowanego gracza)
    setStatus(text, isError) {
        const el = this._dom && this._dom.status;
        if (!el) return;
        el.textContent = text || '';
        el.classList.toggle('err', !!isError);
    },

    _refresh() {
        if (!this._dom) return;
        const logged = typeof Auth !== 'undefined' && Auth.isLoggedIn;
        const st = this._dom.start, lg = this._dom.login;
        st.disabled = !(this._ready && logged) || !!this._waiting;
        st.textContent = !logged ? 'Zaloguj się, aby grać' : this._ready ? 'Start' : (this._label || 'Ładowanie świata...');
        lg.textContent = logged ? 'Wyloguj' : 'Zaloguj';
        lg.disabled = !!this._loggingIn;
        this._dom.character.disabled = !logged;                               // kreator tylko dla zalogowanego
        if (this._previewAvatar) this._previewAvatar.root.visible = logged;   // bez logowania żadnej postaci nie pokazujemy
        if (this._loggingIn) lg.textContent = 'Logowanie...';
        if (logged && !this._statusIsErr) this.setStatus('Zalogowano: ' + Auth.user.name);
        else if (!logged && !this._statusIsErr) this.setStatus('');
    },

    _startGame() {
        this.close();
        if (this._onStart) this._onStart();
    },

    // ---- Kreator postaci: zmiany widać od razu na obracanej postaci z menu ----
    _openCreator(first) {
        if (typeof Appearance === 'undefined') return;
        this._cr = { draft: Object.assign({}, Appearance.current), first: !!first };
        this._dom.container.classList.add('creating');
        this._renderCreator();
        this._applyDraft();
    },

    _closeCreator() {
        this._cr = null;
        this._dom.container.classList.remove('creating');
    },

    _applyDraft() {
        if (this._previewAvatar && this._cr) Player.applyAppearance(this._previewAvatar, this._cr.draft);
    },

    // Jeden wiersz koloru: gotowe kolory, przycisk pełnej palety i (po kliknięciu) trzy suwaki
    _colorRow(el, mk, d, field, label, pal) {
        el.appendChild(mk('div', 'cr-label', label));
        const box = mk('div', 'cr-sw');
        const mark = () => {
            let hit = false;
            pal.forEach((hex, i) => { const on = d[field] === hex; box.children[i].classList.toggle('on', on); hit = hit || on; });
            custom.classList.toggle('on', !hit);
        };
        pal.forEach((hex) => {
            const b = mk('button');
            b.style.background = Appearance.css(hex);
            b.setAttribute('aria-label', label);
            b.addEventListener('click', () => { d[field] = hex; setSliders(); mark(); this._applyDraft(); });
            box.appendChild(b);
        });
        const custom = mk('button', 'cr-rainbow');
        custom.setAttribute('aria-label', label + ': pełna paleta');
        box.appendChild(custom);
        el.appendChild(box);

        const panel = mk('div', 'cr-hsv');
        panel.style.display = 'none';
        const sliders = {};
        const bg = () => {
            const h = Appearance.hexToHsv(d[field]).h;
            const full = Appearance.css(Appearance.hsvToHex(h, 1, 1));
            sliders.s.style.background = 'linear-gradient(90deg,#fff,' + full + ')';
            sliders.v.style.background = 'linear-gradient(90deg,#000,' + full + ')';
        };
        const setSliders = () => {
            const c = Appearance.hexToHsv(d[field]);
            sliders.h.value = Math.round(c.h); sliders.s.value = Math.round(c.s * 100); sliders.v.value = Math.round(c.v * 100);
            bg();
        };
        const onSlide = () => {
            d[field] = Appearance.hsvToHex(+sliders.h.value, sliders.s.value / 100, sliders.v.value / 100);
            bg(); mark(); this._applyDraft();
        };
        for (const [k, max] of [['h', 360], ['s', 100], ['v', 100]]) {
            const r = mk('input', 'cr-range cr-range-' + k);
            r.type = 'range'; r.min = 0; r.max = max; r.step = 1;
            r.addEventListener('input', onSlide);
            sliders[k] = r;
            panel.appendChild(r);
        }
        el.appendChild(panel);
        custom.addEventListener('click', () => {
            panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
            setSliders();
        });
        setSliders();
        mark();
    },

    _renderCreator() {
        const el = this._dom.creator, cr = this._cr, d = cr.draft;
        el.innerHTML = '';
        const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
        el.appendChild(mk('div', 'cr-title', 'Twoja postać'));

        // fryzura: strzałki + nazwa
        el.appendChild(mk('div', 'cr-label', 'Fryzura'));
        const pick = mk('div', 'cr-pick');
        const prev = mk('button', '', '◀'), next = mk('button', '', '▶'), name = mk('span', '', Appearance.hairStyles[d.hair].name);
        const step = (k) => { const n = Appearance.hairStyles.length; d.hair = (d.hair + k + n) % n; name.textContent = Appearance.hairStyles[d.hair].name; this._applyDraft(); };
        prev.addEventListener('click', () => step(-1));
        next.addEventListener('click', () => step(1));
        pick.append(prev, name, next);
        el.appendChild(pick);

        // skóra: odcienie z listy
        el.appendChild(mk('div', 'cr-label', 'Skóra'));
        const skinBox = mk('div', 'cr-sw');
        Appearance.palettes.skin.forEach((hex, i) => {
            const b = mk('button');
            b.style.background = Appearance.css(hex);
            b.setAttribute('aria-label', 'Skóra ' + (i + 1));
            if (d.skin === i) b.classList.add('on');
            b.addEventListener('click', () => {
                d.skin = i;
                for (const sib of skinBox.children) sib.classList.remove('on');
                b.classList.add('on');
                this._applyDraft();
            });
            skinBox.appendChild(b);
        });
        el.appendChild(skinBox);

        // włosy, koszulka, spodnie, buty: gotowe kolory + pełna paleta (suwaki barwa / nasycenie / jasność)
        const rows = [['hairColor', 'Kolor włosów', Appearance.palettes.hair], ['shirt', 'Koszulka', Appearance.palettes.shirt],
            ['pants', 'Spodnie', Appearance.palettes.pants], ['shoes', 'Buty', Appearance.palettes.shoes]];
        for (const [field, label, pal] of rows) this._colorRow(el, mk, d, field, label, pal);

        const act = mk('div', 'cr-act');
        const cancel = mk('button', '', cr.first ? 'Wróć' : 'Anuluj'), ok = mk('button', 'cr-ok', cr.first ? 'Zagraj' : 'Zapisz');
        cancel.addEventListener('click', () => {
            if (this._previewAvatar) Player.applyAppearance(this._previewAvatar, Appearance.current);   // cofnij podgląd
            this._closeCreator();
        });
        ok.addEventListener('click', () => {
            const first = cr.first;
            Appearance.save(cr.draft);
            this._closeCreator();
            if (first) this._startGame();
        });
        act.append(cancel, ok);
        el.appendChild(act);
    },

    _onLoginClick() {
        if (typeof Auth === 'undefined') return;
        if (Auth.isLoggedIn) { this._statusIsErr = false; Auth.logout(); return; }
        this._loggingIn = true;
        this._statusIsErr = false;
        this.setStatus('Otwieranie logowania Google...');
        this._refresh();
        Auth.login().then(() => {
            this._loggingIn = false;
            this._refresh();
        }).catch((err) => {
            this._loggingIn = false;
            this._statusIsErr = true;
            this.setStatus(err.message || 'Logowanie nieudane', true);
            this._refresh();
        });
    },

    open() {
        this.isOpen = true;
        this._dom.container.style.display = 'flex';
        document.body.classList.add('menu-open');
        this._ensurePreview();
        this._resizePreview();
        if (this.onOpen) this.onOpen();
    },

    close() {
        this.isOpen = false;
        this._dom.container.style.display = 'none';
        document.body.classList.remove('menu-open');
        if (this._previewRenderer) {
            // Zwolnienie renderera menu (drugi kontekst WebGL), by nie zużywać zasobów GPU w grze;
            // przy ponownym open() powstanie od nowa
            const cv = this._previewRenderer.domElement;
            if (this._previewRenderer.dispose) this._previewRenderer.dispose();
            if (this._previewRenderer.forceContextLoss) this._previewRenderer.forceContextLoss();
            if (cv.parentNode) cv.parentNode.removeChild(cv);
            this._previewRenderer = null;
            this._previewScene = null;
            if (this._previewAvatar && this._previewAvatar.dispose) this._previewAvatar.dispose();
            this._previewAvatar = null;
        }
    },

    _buildDom() {
        // Style CSS obsługujące układ responsywny (poziomo/pionowo) i szare tło w klimacie survivalu
        const css = document.createElement('style');
        css.textContent = `
            #main-menu-overlay {
                position: fixed;
                top: 0; left: 0; width: 100%; height: 100%;
                background-color: transparent;
                z-index: 1000;
                display: flex;
                flex-direction: row;
                font-family: sans-serif;
                color: #e8eef4;
                user-select: none;
                -webkit-user-select: none;
            }
            /* Układ domyślny (Poziomy / Landscape): Lewa strona 1/4, Prawa 3/4 */
            .menu-left {
                width: 25%;
                min-width: 240px;
                height: 100%;
                background: transparent;      /* panel przezroczysty: widać świat, same przyciski mają tło */
                display: flex;
                flex-direction: column;
                justify-content: center;
                align-items: center;
                padding: 20px;
                box-sizing: border-box;
                z-index: 2;
            }
            .menu-right {
                flex: 1;
                height: 100%;
                position: relative;
                background: transparent;
                pointer-events: auto;         /* musi łapać dotyk, inaczej nie da się obracać postaci */
                touch-action: none;
                cursor: grab;
            }
            .menu-logo {
                font-size: 24px;
                font-weight: bold;
                letter-spacing: 1px;
                margin-bottom: 40px;
                color: #fff;
                text-align: center;
                text-shadow: 0 2px 4px rgba(0,0,0,0.5);
            }
            .menu-btn {
                width: 100%;
                max-width: 220px;
                padding: 14px 0;
                margin: 10px 0;
                font-size: 16px;
                font-weight: bold;
                text-transform: uppercase;
                letter-spacing: 1px;
                border-radius: 8px;
                border: 2px solid rgba(255,255,255,0.3);
                background: rgba(20, 28, 34, 0.6);     /* półprzezroczyste tło samych przycisków */
                color: #fff;
                cursor: pointer;
                touch-action: manipulation;
                transition: all 0.2s ease;
            }
            .menu-btn:disabled { opacity: .5; cursor: default; }
            .menu-status { min-height: 16px; max-width: 220px; margin-top: 6px; font-size: 12px; text-align: center; color: #cfe8d6;
                text-shadow: 0 1px 3px rgba(0,0,0,.8); word-break: break-word; }
            .menu-status.err { color: #ff9a8a; }
            /* w menu nie pokazujemy elementów HUD gry */
            body.menu-open #joystick-zone, body.menu-open #side-btns, body.menu-open #act-btns,
            body.menu-open #inv-toast, body.menu-open #debug-info { display: none !important; }
            .menu-btn:not(:disabled):hover, .menu-btn:not(:disabled):active {
                background: rgba(95, 224, 138, 0.2);
                border-color: #5fe08a;
                box-shadow: 0 0 15px rgba(95,224,138,0.4);
            }
            .menu-hint {
                position: absolute;
                bottom: 20px;
                right: 20px;
                font-size: 12px;
                color: rgba(255,255,255,0.4);
                pointer-events: none;
            }

            /* Kreator postaci: zastępuje przyciski w lewej kolumnie */
            .menu-creator { display: none; flex-direction: column; width: 100%; max-width: 260px; max-height: 100%; overflow-y: auto;
                padding: 10px; box-sizing: border-box; border-radius: 10px; background: rgba(20,28,34,.72); border: 2px solid rgba(255,255,255,.25); touch-action: pan-y; }
            #main-menu-overlay.creating .menu-creator { display: flex; }
            #main-menu-overlay.creating .menu-logo, #main-menu-overlay.creating .menu-btn, #main-menu-overlay.creating .menu-status { display: none; }
            .cr-title { font-weight: bold; font-size: 15px; margin-bottom: 6px; text-align: center; }
            .cr-label { font-size: 12px; color: #9fb0c0; margin: 8px 0 4px; }
            .cr-pick { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
            .cr-pick button, .cr-act button { border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: rgba(255,255,255,.1); color: #fff;
                font-size: 15px; font-weight: bold; padding: 6px 12px; touch-action: manipulation; cursor: pointer; }
            .cr-pick span { flex: 1; text-align: center; font-size: 14px; }
            .cr-sw { display: flex; flex-wrap: wrap; gap: 6px; }
            .cr-sw button { width: 28px; height: 28px; border-radius: 50%; border: 2px solid rgba(255,255,255,.35); padding: 0; touch-action: manipulation; cursor: pointer; }
            .cr-sw button.on { border-color: #5fe08a; box-shadow: 0 0 8px rgba(95,224,138,.9); }
            .cr-sw button.cr-rainbow { background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red); }
            .cr-hsv { margin-top: 6px; }
            .cr-range { -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 16px; margin: 8px 0; border-radius: 8px;
                border: 1px solid rgba(255,255,255,.35); outline: none; touch-action: pan-y; }
            .cr-range::-webkit-slider-thumb { -webkit-appearance: none; width: 22px; height: 22px; border-radius: 50%; background: #fff; border: 2px solid #333; }
            .cr-range::-moz-range-thumb { width: 22px; height: 22px; border-radius: 50%; background: #fff; border: 2px solid #333; }
            .cr-range-h { background: linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00); }
            .cr-act { display: flex; gap: 8px; margin-top: 12px; position: sticky; bottom: -10px; padding: 6px 0 2px; background: rgba(20,28,34,.92); }
            .cr-act button { flex: 1; text-transform: uppercase; font-size: 13px; }
            .cr-act .cr-ok { border-color: #5fe08a; background: rgba(95,224,138,.2); }
            @media (max-aspect-ratio: 1/1) { .menu-creator { max-width: none; max-height: 55vh; } #main-menu-overlay.creating .menu-left { padding: 8px; } }
            @media (min-aspect-ratio: 1/1) and (max-height: 420px) { .menu-creator { padding: 6px; } .cr-label { margin: 4px 0 2px; } .cr-sw button { width: 24px; height: 24px; } .cr-act { margin-top: 6px; } }

            /* Niski ekran poziomy (np. okno przeglądarki z paskiem adresu): mniejsze odstępy, żeby przyciski się mieściły */
            @media (min-aspect-ratio: 1/1) and (max-height: 420px) {
                .menu-left { padding: 10px; }
                .menu-logo { font-size: 18px; margin-bottom: 14px; }
                .menu-btn { padding: 8px 0; margin: 4px 0; font-size: 13px; }
                .menu-logo { margin-bottom: 8px; }
            }

            /* Układ pionowy (Portrait / Ekran obrócony pionowo): Przyciski u góry, postać na dole */
            @media (max-aspect-ratio: 1/1) {   /* tylko prawdziwy pion; wąskie okno poziome (nie pełny ekran) zostaje w układzie poziomym */
                #main-menu-overlay {
                    flex-direction: column;
                }
                .menu-left {
                    width: 100%;
                    height: auto;
                    padding: 15px;
                    flex-direction: row;
                    justify-content: space-around;
                    align-items: center;
                }
                .menu-logo {            /* w pionie napis zajmuje własny wiersz nad przyciskami */
                    flex-basis: 100%; font-size: 20px; margin: 0 0 2px; letter-spacing: 1px;
                }
                .menu-left { flex-wrap: wrap; gap: 6px; }
                .menu-btn {
                    max-width: none;
                    width: calc(33% - 8px);
                    padding: 10px 0;
                    margin: 0;
                    font-size: 12px;
                    letter-spacing: 0;
                }
                .menu-status { flex-basis: 100%; max-width: none; margin-top: 0; }
                .menu-right {
                    width: 100%;
                    flex: 1;
                }
                .menu-hint {
                    bottom: 10px;
                    left: 50%;
                    transform: translateX(-50%);
                    right: auto;
                }
            }
        `;
        document.head.appendChild(css);

        // Główny kontener menu
        const overlay = document.createElement('div');
        overlay.id = 'main-menu-overlay';
        overlay.innerHTML = `
            <div class="menu-left">
                <div class="menu-logo">WORLD OF ADVENTURES</div>
                <button class="menu-btn" id="btn-start">Start</button>
                <button class="menu-btn" id="btn-character">Postać</button>
                <button class="menu-btn" id="btn-login">Zaloguj</button>
                <button class="menu-btn" id="btn-fullscreen">Pełny ekran</button>
                <div class="menu-status" id="menu-status"></div>
                <div class="menu-creator" id="menu-creator"></div>
            </div>
            <div class="menu-right" id="menu-avatar-view">
                <div class="menu-hint">↔ Przeciągnij, aby obrócić postać</div>
            </div>
        `;
        document.body.appendChild(overlay);

        // Obsługa przycisku START
        overlay.querySelector('#btn-start').addEventListener('click', () => {
            if (typeof Auth !== 'undefined' && !Auth.isLoggedIn) return;   // bramka: bez logowania gra nie startuje
            const go = () => {
                if (typeof Appearance !== 'undefined' && !Appearance.hasSaved()) this._openCreator(true);   // pierwszy raz: najpierw kreator
                else this._startGame();
            };
            if (typeof Multiplayer !== 'undefined' && Multiplayer.serverUrl() && !Multiplayer.cloudReady) {
                // najpierw wczytujemy zapis postaci z konta (serwer może się budzić nawet minutę)
                this._waiting = true;
                this._dom.start.disabled = true;
                this.setStatus('Łączenie z serwerem… pierwsze uruchomienie może potrwać około minuty');
                Multiplayer.connect();
                Multiplayer.whenProfile(75000).then(() => {
                    this._waiting = false;
                    this.setStatus('');
                    this._refresh();
                    go();
                });
                return;
            }
            go();
        });
        overlay.querySelector('#btn-character').addEventListener('click', () => this._openCreator(false));

        overlay.querySelector('#btn-login').addEventListener('click', () => this._onLoginClick());

        // Obsługa przycisku PEŁNY EKRAN
        overlay.querySelector('#btn-fullscreen').addEventListener('click', () => {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(err => {
                    console.warn("Błąd włączenia pełnego ekranu:", err);
                });
            } else {
                if (document.exitFullscreen) {
                    document.exitFullscreen();
                }
            }
        });

        this._dom = {
            container: overlay,
            start: overlay.querySelector('#btn-start'),
            login: overlay.querySelector('#btn-login'),
            status: overlay.querySelector('#menu-status'),
            character: overlay.querySelector('#btn-character'),
            creator: overlay.querySelector('#menu-creator'),
            view: overlay.querySelector('#menu-avatar-view')
        };

        this._bindRotate(this._dom.view);
    },

    // Inicjalizacja podglądu 3D postaci (analogicznie do ekwipunku)
    _ensurePreview() {
        if (this._previewRenderer) return;
        
        this._previewRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        this._previewRenderer.setClearColor(0x000000, 0);
        this._previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        
        const cv = this._previewRenderer.domElement;
        cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;';
        this._dom.view.appendChild(cv);

        this._previewScene = new THREE.Scene();
        this._previewScene.add(new THREE.AmbientLight(0xffffff, 0.8));
        
        const dl = new THREE.DirectionalLight(0xffffff, 0.9);
        dl.position.set(2, 4, 5);
        this._previewScene.add(dl);

        // Kamera skierowana na postać
        this._previewCamera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
        this._previewCamera.position.set(0, 1.05, 4.5);
        this._previewCamera.lookAt(0, 0.95, 0);

        // Tworzenie instancji postaci do menu
        this._previewAvatar = Player.create(this._cr ? this._cr.draft : (typeof Appearance !== 'undefined' ? Appearance.current : undefined));
        this._previewScene.add(this._previewAvatar.root);
        this._previewAvatar.root.visible = typeof Auth === 'undefined' || Auth.isLoggedIn;   // bez logowania żadnej postaci nie pokazujemy

        // Pętla renderująca samą postać w menu
        const animatePreview = () => {
            if (!this.isOpen) return;
            requestAnimationFrame(animatePreview);

            const dt = 0.016;
            // Spokojna animacja bezczynności (idle)
            this._previewAvatar.update(dt, { speed: 0, maxSpeed: 6, slope: 0, grounded: true });

            // Bezwładność obrotu palcem/myszką
            if (!this._drag && this._yawVel !== 0) {
                this._yaw += this._yawVel * dt;
                this._yawVel *= Math.exp(-4 * dt);
                if (Math.abs(this._yawVel) < 0.02) this._yawVel = 0;
            }
            this._previewAvatar.root.rotation.y = this._yaw;

            // Dopasowanie rozmiarów canvasu do kontenera
            const f = this._dom.view;
            if (this._lastW !== f.clientWidth || this._lastH !== f.clientHeight) {
                this._lastW = f.clientWidth;
                this._lastH = f.clientHeight;
                this._resizePreview();
            }

            this._previewRenderer.render(this._previewScene, this._previewCamera);
        };
        requestAnimationFrame(animatePreview);
    },

    _resizePreview() {
        if (!this._previewRenderer) return;
        const f = this._dom.view;
        const w = Math.max(100, f.clientWidth), h = Math.max(100, f.clientHeight);
        this._previewRenderer.setSize(w, h, false);
        this._previewCamera.aspect = w / h;
        this._previewCamera.updateProjectionMatrix();
    },

    // Obsługa dotyku / myszy do obracania postaci w menu
    _bindRotate(view) {
        view.addEventListener('pointerdown', (e) => {
            this._drag = { id: e.pointerId, x: e.clientX, t: Date.now() };
            this._yawVel = 0;
            try { view.setPointerCapture(e.pointerId); } catch (err) {}
        });
        view.addEventListener('pointermove', (e) => {
            const d = this._drag;
            if (!d || d.id !== e.pointerId) return;
            const dx = e.clientX - d.x, now = Date.now(), dt = Math.max(0.008, (now - d.t) / 1000);
            this._yaw += dx * 0.012;
            const v = (dx * 0.012) / dt;
            this._yawVel = this._yawVel * 0.5 + v * 0.5;
            d.x = e.clientX; d.t = now;
        });
        const end = (e) => {
            if (this._drag && this._drag.id === e.pointerId) {
                if (Date.now() - this._drag.t > 120) this._yawVel = 0;
                this._drag = null;
            }
        };
        view.addEventListener('pointerup', end);
        view.addEventListener('pointercancel', end);
    }
};