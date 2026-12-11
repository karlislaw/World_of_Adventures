// =====================================================================
//  MENU - ekran startowy: logowanie, konto, postacie konta (lista, nowa, edycja, usuwanie), wejście do gry.
//  Ekrany (this._screen):
//    login    tytuł gry + przycisk "Zaloguj" na środku
//    account  "Konto <nazwa Google>": przyciski "Wyloguj" (z nazwą konta pod napisem) i "Postać"
//    chars    "Postacie konta <nazwa>": "Stwórz nową postać"; gdy są postacie: nick, obracana postać (idle), strzałki < >,
//             "Graj", "Edytuj", "Usuń" (usuwanie: wpisanie nicku + 3 dni odliczania, można anulować)
//    create   nowa postać: pole nicku + kreator wyglądu + "Zatwierdź"
//    edit     edycja wyglądu (nick jako tytuł, bez pola tekstowego)
//  Postacie trzyma serwer (Multiplayer.listChars/createChar/editChar/deleteChar/undeleteChar/playChar).
//  Nowy element wyglądu w kreatorze: dopisz wiersz w _renderCreatorPanel.
// =====================================================================
const Menu = {
    isOpen: true,
    _screen: 'login',
    _yaw: 0,
    _yawVel: 0,
    _drag: null,
    _sel: 0,                 // indeks wybranej postaci na liście
    _msg: '', _msgErr: false,

    NICK_MIN: 3, NICK_MAX: 16,
    REASONS: {
        nick_bad: 'Nick: 3-16 znaków (litery, cyfry, spacja, _ i -; na początku i końcu litera lub cyfra).',
        nick_taken: 'Ten nick jest już zajęty.',
        limit: 'Konto ma już maksymalną liczbę postaci.',
        nick_mismatch: 'Wpisany nick nie zgadza się z nickiem postaci.',
        deleting: 'Ta postać jest w trakcie usuwania.',
        busy: 'Ta postać gra teraz na innym urządzeniu. Spróbuj za chwilę.',
        missing: 'Nie znaleziono postaci. Odśwież listę.',
        offline: 'Brak połączenia z serwerem. Spróbuj za chwilę.',
        timeout: 'Serwer nie odpowiada. Spróbuj za chwilę.',
        no_server: 'Nie ustawiono adresu serwera gry.',
        auth: 'Sesja logowania wygasła. Zaloguj się ponownie.',
        server: 'Błąd serwera. Spróbuj za chwilę.'
    },

    init(onStartGame) {
        this._onStart = onStartGame;
        this._buildDom();
        this._ensurePreview();
        document.body.classList.add('menu-open');   // chowa HUD (joystick, przyciski, debug), dopóki menu jest otwarte
        if (typeof Auth !== 'undefined') Auth.onChange((u) => {
            if (!u) { this._msg = ''; this._go('login'); }
            else if (this._screen === 'login') this._go('account');
        });
        this._screen = (typeof Auth !== 'undefined' && Auth.isLoggedIn) ? 'account' : 'login';
        this._go(this._screen);
        setInterval(() => { if (this.isOpen && this._screen === 'chars') this._renderChars(true); }, 30000);   // odliczanie usuwania
    },

    // Gra może wystartować, gdy świat w tle jest gotowy (pozycja GPS + mapa)
    setReady(ready, label) {
        this._ready = ready;
        this._label = label;
        if (this._screen === 'chars') this._renderChars(true);
        this._paintStatus();
    },

    // Po szybkiej podróży (przeładowanie gry): bez klikania w menu wchodzi postacią do gry, gdy konto jest zalogowane, a świat gotowy.
    // Przy niepowodzeniu (do 2 min) chowa ekran podróży, żeby można było wejść ręcznie.
    async autoPlay(charId) {
        const sleep = (ms) => new Promise(r => setTimeout(r, ms)), t0 = Date.now(), say = (t) => { if (typeof TravelScreen !== 'undefined') TravelScreen.setText(t); };
        const fail = (why) => { console.warn('[autoPlay]', why); if (typeof TravelScreen !== 'undefined') TravelScreen.finish(true); };
        let last = ''; try { last = localStorage.getItem('woa_lastchar') || ''; } catch (e) { }
        try {
            say('Logowanie…');
            while (Date.now() - t0 < 120000 && this.isOpen) {
                if (typeof Auth !== 'undefined' && Auth.isLoggedIn && typeof Multiplayer !== 'undefined' && Multiplayer.serverUrl()) {
                    say('Łączę z serwerem…');
                    await Multiplayer.ensureConnected();
                    say('Pobieram postacie…');
                    await Multiplayer.listChars();
                    const list = this._chars().filter(x => !x.deleteAt);
                    const c = list.find(x => x.id === charId) || list.find(x => x.id === last) || (list.length === 1 ? list[0] : null);
                    if (!c) return fail('nie znaleziono postaci ' + charId + ' wśród ' + list.length);
                    say('Czekam na świat…');
                    while (!this._ready && Date.now() - t0 < 120000) await sleep(300);
                    if (!this.isOpen) return;
                    say('Wchodzę do gry…');
                    await Multiplayer.playChar(c.id);
                    this.setStatus('');
                    this._startGame();
                    return;
                }
                await sleep(400);
            }
            fail('limit czasu (zalogowany: ' + !!(typeof Auth !== 'undefined' && Auth.isLoggedIn) + ')');
        } catch (e) { fail((e && e.message) || e); }
    },

    // komunikat u dołu ekranu (błąd, postęp)
    setStatus(text, isError) { this._msg = text || ''; this._msgErr = !!isError; this._paintStatus(); },
    _paintStatus() {
        const el = this._dom && this._dom.status;
        if (!el) return;
        let t = this._msg;
        if (!t && this._screen === 'chars' && this._chars().length && !this._ready) t = this._label || 'Ładowanie świata...';
        el.textContent = t;
        el.classList.toggle('err', !!this._msg && this._msgErr);
    },

    _chars() { return (typeof Multiplayer !== 'undefined' && Multiplayer.chars) || []; },
    _accountName() { return (typeof Auth !== 'undefined' && Auth.user && Auth.user.name) || 'Gracz'; },
    _err(e) { return this.REASONS[e && e.message] || ('Błąd: ' + ((e && e.message) || 'nieznany')); },

    // Ten sam wzorzec nicku co na serwerze (characters.js); serwer i tak sprawdza ponownie
    cleanNick(raw) {
        const n = String(raw || '').normalize('NFC').replace(/\s+/g, ' ').trim(), len = Array.from(n).length;
        if (len < this.NICK_MIN || len > this.NICK_MAX || !/^[\p{L}\p{N}][\p{L}\p{N} _-]*[\p{L}\p{N}]$/u.test(n)) return null;
        return ['admin', 'administrator', 'moderator', 'system', 'serwer', 'server', 'gracz', 'gm'].includes(n.toLowerCase()) ? null : n;
    },

    // ---------- nawigacja ----------
    _go(screen) {
        this._screen = screen;
        const d = this._dom;
        if (!d) return;
        clearTimeout(this._busyT);
        d.body.innerHTML = '';
        d.view.remove();
        this._showAvatar(null);
        const titles = { login: 'WORLD OF ADVENTURES', account: 'Konto ' + this._accountName(), chars: 'Postacie konta ' + this._accountName(),
            create: 'Nowa postać', edit: (this._editing && this._editing.nick) || 'Edycja postaci' };
        d.title.textContent = titles[screen] || '';
        d.container.dataset.screen = screen;
        if (screen === 'login') this._renderLogin();
        else if (screen === 'account') this._renderAccount();
        else if (screen === 'chars') this._renderChars();
        else this._renderCreator();
        this._paintStatus();
    },

    _mk(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; },
    _btn(label, fn, cls) { const b = this._mk('button', 'mm-btn' + (cls ? ' ' + cls : ''), label); b.addEventListener('click', fn); return b; },

    _renderLogin() {
        const b = this._btn('Zaloguj', () => this._onLoginClick());
        this._loginBtn = b;
        this._dom.body.appendChild(b);
        this.setStatus('');
    },

    _onLoginClick() {
        if (typeof Auth === 'undefined' || this._loggingIn) return;
        this._loggingIn = true;
        this._loginBtn.disabled = true; this._loginBtn.textContent = 'Logowanie...';
        this.setStatus('Otwieranie logowania Google...');
        Auth.login().then(() => {
            this._loggingIn = false;
            this.setStatus('');
            // od razu budzimy serwer (Render po uśpieniu potrzebuje do ok. minuty), zanim gracz kliknie "Postać"
            if (typeof Multiplayer !== 'undefined' && Multiplayer.serverUrl()) Multiplayer.ensureConnected().catch(() => {});
            this._go('account');
        }).catch((err) => {
            this._loggingIn = false;
            if (this._screen === 'login') { this._loginBtn.disabled = false; this._loginBtn.textContent = 'Zaloguj'; }
            this.setStatus((err && err.message) || 'Logowanie nieudane', true);
        });
    },

    _renderAccount() {
        const d = this._dom, out = this._btn('', () => { this._msg = ''; if (typeof Multiplayer !== 'undefined') Multiplayer.disconnect(); Auth.logout(); }, 'two');
        out.appendChild(this._mk('span', '', 'Wyloguj'));
        out.appendChild(this._mk('small', '', this._accountName()));
        this._charBtn = this._btn('Postać', () => this._enterChars());
        d.body.append(out, this._charBtn);
    },

    // Łączy z serwerem (jeśli trzeba), pobiera listę postaci i pokazuje ekran postaci
    _enterChars() {
        if (typeof Multiplayer === 'undefined') return;
        this._charBtn.disabled = true;
        this.setStatus('Łączenie z serwerem… pierwsze uruchomienie może potrwać około minuty');
        Multiplayer.ensureConnected().then(() => Multiplayer.listChars()).then(() => {
            this.setStatus('');
            this._sel = Math.max(0, Math.min(this._sel, this._chars().length - 1));
            this._go('chars');
        }).catch((e) => {
            if (this._screen !== 'account') return;
            this._charBtn.disabled = false;
            this.setStatus(this._err(e), true);
            if (e && e.message === 'auth') { Auth.logout(); }
        });
    },

    // ---------- lista postaci ----------
    _renderChars(soft) {
        const d = this._dom, list = this._chars();
        if (this._screen !== 'chars') return;
        if (this._sel >= list.length) this._sel = Math.max(0, list.length - 1);
        d.body.innerHTML = '';
        d.view.remove();
        const wrap = this._mk('div', 'mm-chars');
        const max = (typeof Multiplayer !== 'undefined' && Multiplayer.maxChars) || 3;
        const nb = this._btn('Stwórz nową postać', () => this._openCreate());
        if (list.length >= max) { nb.disabled = true; nb.title = 'Limit postaci na koncie: ' + max; nb.textContent = 'Limit postaci (' + max + ')'; }
        wrap.appendChild(nb);
        if (!list.length) { wrap.classList.add('empty'); d.body.appendChild(wrap); this._showAvatar(null); return; }

        const c = list[this._sel], deleting = c.deleteAt > 0;
        const stage = this._mk('div', 'mm-stagewrap');
        d.view.querySelector('.mm-nick').textContent = c.nick;
        stage.appendChild(d.view);
        if (list.length > 1) {
            const go = (k) => { this._sel = (this._sel + k + list.length) % list.length; this._yaw = 0; this._yawVel = 0; this._renderChars(); };
            const l = this._mk('button', 'mm-arrow left', '<'), r = this._mk('button', 'mm-arrow right', '>');
            l.setAttribute('aria-label', 'Poprzednia postać'); r.setAttribute('aria-label', 'Następna postać');
            l.addEventListener('click', () => go(-1)); r.addEventListener('click', () => go(1));
            stage.append(l, r);
            stage.appendChild(this._mk('div', 'mm-count', (this._sel + 1) + ' / ' + list.length));
        }
        wrap.appendChild(stage);

        const act = this._mk('div', 'mm-actions');
        if (deleting) {
            const left = c.deleteAt - Date.now(), days = Math.floor(left / 864e5), hrs = Math.floor((left % 864e5) / 36e5), mins = Math.floor((left % 36e5) / 6e4);
            act.appendChild(this._mk('div', 'mm-del', 'Postać zostanie usunięta za ' + (days ? days + ' d ' : '') + hrs + ' godz. ' + (days ? '' : mins + ' min')));
            act.appendChild(this._btn('Anuluj usuwanie', () => this._undelete(c), 'go'));
        } else {
            const play = this._btn('Graj', () => this._play(c), 'go');
            play.disabled = !this._ready;
            act.appendChild(play);
        }
        const ed = this._btn('Edytuj', () => this._openEdit(c)), del = this._btn('Usuń', () => this._askDelete(c), 'danger');
        ed.disabled = del.disabled = deleting;
        act.append(ed, del);
        wrap.appendChild(act);
        d.body.appendChild(wrap);
        this._showAvatar(c.look);
        this._paintStatus();
    },

    _play(c) {
        try { localStorage.setItem('woa_lastchar', c.id); } catch (e) { }
        this.setStatus('Wchodzę do gry…');
        Multiplayer.playChar(c.id).then(() => {
            this.setStatus('');
            this._startGame();
        }).catch((e) => this.setStatus(this._err(e), true));
    },

    _undelete(c) {
        Multiplayer.undeleteChar(c.id).then(() => { this.setStatus('Usuwanie anulowane.'); this._renderChars(); })
            .catch((e) => this.setStatus(this._err(e), true));
    },

    // Usuwanie: trzeba wpisać nick; potem postać jest zablokowana na 3 dni i można to jeszcze anulować
    _askDelete(c) {
        const m = this._dom.modal;
        m.innerHTML = '';
        const box = this._mk('div', 'mm-box');
        box.appendChild(this._mk('div', 'mm-box-title', 'Usunąć postać „' + c.nick + '”?'));
        box.appendChild(this._mk('p', '', 'Aby potwierdzić, wpisz nick postaci. Postać zostanie zablokowana i usunięta na stałe po 3 dniach. Do tego czasu możesz anulować usuwanie.'));
        const inp = this._mk('input', 'mm-input'); inp.type = 'text'; inp.autocomplete = 'off'; inp.autocapitalize = 'off'; inp.placeholder = 'Nick postaci';
        const row = this._mk('div', 'mm-actions');
        const no = this._btn('Anuluj', () => { m.style.display = 'none'; });
        const yes = this._btn('Usuń postać', () => {
            yes.disabled = true;
            Multiplayer.deleteChar(c.id, inp.value).then(() => { m.style.display = 'none'; this.setStatus('Postać zostanie usunięta za 3 dni.'); this._renderChars(); })
                .catch((e) => { yes.disabled = inp.value.trim() !== c.nick; err.textContent = this._err(e); });
        }, 'danger');
        yes.disabled = true;
        const err = this._mk('div', 'mm-err');
        inp.addEventListener('input', () => { yes.disabled = inp.value.normalize('NFC').trim() !== c.nick; });
        row.append(no, yes);
        box.append(inp, err, row);
        m.appendChild(box);
        m.style.display = 'flex';
        setTimeout(() => inp.focus(), 50);
    },

    // ---------- kreator (nowa postać / edycja) ----------
    _openCreate() { this._editing = null; this._draft = Appearance.defaults(); this._go('create'); },
    _openEdit(c) { this._editing = c; this._draft = Appearance.decode(c.look); this._go('edit'); },

    _renderCreator() {
        const d = this._dom, wrap = this._mk('div', 'mm-create');
        const stage = this._mk('div', 'mm-stagewrap');
        d.view.querySelector('.mm-nick').textContent = '';
        stage.appendChild(d.view);
        const panel = this._mk('div', 'mm-panel');
        this._renderCreatorPanel(panel);
        wrap.append(panel, stage);
        d.body.appendChild(wrap);
        this._applyDraft();
    },

    _applyDraft() { if (this._previewAvatar && this._draft) { Player.applyAppearance(this._previewAvatar, this._draft); this._previewAvatar.root.visible = true; } },

    // Pokazuje wygląd (tablica 6 liczb) na obracanej postaci albo chowa ją (null)
    _showAvatar(look) {
        this._look = look || null;
        const av = this._previewAvatar;
        if (!av) return;
        av.root.visible = !!look;
        if (look) Player.applyAppearance(av, Array.isArray(look) ? Appearance.decode(look) : look);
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


    _renderCreatorPanel(el) {
        const mk = (tag, cls, text) => this._mk(tag, cls, text), d = this._draft, editing = !!this._editing;
        el.innerHTML = '';
        let nickInput = null;
        if (!editing) {
            el.appendChild(mk('div', 'cr-label', 'Nick postaci'));
            nickInput = mk('input', 'mm-input');
            nickInput.type = 'text'; nickInput.maxLength = this.NICK_MAX; nickInput.autocomplete = 'off'; nickInput.autocapitalize = 'off';
            nickInput.placeholder = '3-16 znaków';
            el.appendChild(nickInput);
        }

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

        const err = mk('div', 'mm-err');
        const act = mk('div', 'cr-act');
        const back = mk('button', '', 'Wstecz'), ok = mk('button', 'cr-ok', 'Zatwierdź');
        back.addEventListener('click', () => this._go('chars'));
        ok.addEventListener('click', () => {
            err.textContent = '';
            const look = Appearance.encode(d);
            let p;
            if (editing) p = Multiplayer.editChar(this._editing.id, look).then(() => { this.setStatus('Zapisano wygląd.'); this._go('chars'); });
            else {
                const nick = this.cleanNick(nickInput.value);
                if (!nick) { err.textContent = this.REASONS.nick_bad; return; }
                p = Multiplayer.createChar(nick, look).then((c) => {
                    const i = this._chars().findIndex((x) => x.id === (c && c.id)); if (i >= 0) this._sel = i;
                    this.setStatus('');
                    this._go('chars');
                });
            }
            ok.disabled = true;
            p.catch((e) => { ok.disabled = false; err.textContent = this._err(e); });
        });
        act.append(back, ok);
        el.append(err, act);
    },


    _startGame() {
        this.close();
        if (this._onStart) this._onStart();
    },

    // Otwarcie menu z gry ("Powrót do menu"): wracamy na listę postaci (odświeżoną z serwera)
    open(screen) {
        this.isOpen = true;
        this._dom.container.style.display = 'flex';
        document.body.classList.add('menu-open');
        this._ensurePreview();
        this._resizePreview();
        if (typeof Auth !== 'undefined' && !Auth.isLoggedIn) { this._go('login'); }
        else if (screen === 'chars' && typeof Multiplayer !== 'undefined' && Multiplayer.connected) {
            this._go('account');
            this.setStatus('Wczytuję postacie…');
            Multiplayer.listChars().then(() => { this.setStatus(''); this._go('chars'); }).catch((e) => this.setStatus(this._err(e), true));
        } else this._go(this._screen === 'create' || this._screen === 'edit' ? 'account' : this._screen);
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
        const css = document.createElement('style');
        css.textContent = `
            #main-menu-overlay { position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column; align-items: center; background: transparent;
                font-family: sans-serif; color: #e8eef4; user-select: none; -webkit-user-select: none; }
            .mm-title { flex: none; padding: 12px 58px 6px; max-width: 100%; box-sizing: border-box; font-size: 24px; font-weight: bold; letter-spacing: 1px; text-align: center;
                color: #fff; text-shadow: 0 2px 4px rgba(0,0,0,.6); word-break: break-word; }
            .mm-body { flex: 1; min-height: 0; width: 100%; box-sizing: border-box; padding: 0 14px; display: flex; flex-direction: column; align-items: center; justify-content: center; }
            .mm-status { flex: none; min-height: 18px; max-width: 520px; padding: 4px 16px 10px; font-size: 13px; text-align: center; color: #cfe8d6; text-shadow: 0 1px 3px rgba(0,0,0,.9); word-break: break-word; }
            .mm-status.err { color: #ff9a8a; }
            .mm-back { position: absolute; top: 10px; left: 10px; width: 40px; height: 40px; border-radius: 10px; border: 2px solid rgba(255,255,255,.4); background: rgba(20,28,34,.6);
                color: #fff; font-size: 22px; padding: 0; touch-action: manipulation; cursor: pointer; display: none; }
            #main-menu-overlay[data-screen=chars] .mm-back { display: block; }
            .mm-full { position: absolute; top: 10px; right: 10px; width: 40px; height: 40px; border-radius: 10px; border: 2px solid rgba(255,255,255,.4); background: rgba(20,28,34,.6);
                color: #fff; font-size: 20px; padding: 0; touch-action: manipulation; cursor: pointer; }
            .mm-btn { width: 100%; max-width: 260px; padding: 14px 0; margin: 8px 0; font-size: 16px; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; border-radius: 8px;
                border: 2px solid rgba(255,255,255,.3); background: rgba(20,28,34,.6); color: #fff; cursor: pointer; touch-action: manipulation; transition: all .2s ease; }
            .mm-btn:disabled { opacity: .5; cursor: default; }
            .mm-btn:not(:disabled):hover, .mm-btn:not(:disabled):active { background: rgba(95,224,138,.2); border-color: #5fe08a; box-shadow: 0 0 15px rgba(95,224,138,.4); }
            .mm-btn.two { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 9px 0; }
            .mm-btn.two small { font-size: 11px; font-weight: normal; text-transform: none; letter-spacing: 0; color: #cfe8d6; max-width: 90%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .mm-btn.go { border-color: #5fe08a; background: rgba(95,224,138,.18); }
            .mm-btn.danger { border-color: #ff8a7a; }
            .mm-btn.danger:not(:disabled):hover, .mm-btn.danger:not(:disabled):active { background: rgba(255,120,100,.22); border-color: #ff8a7a; box-shadow: 0 0 15px rgba(255,120,100,.4); }
            .mm-chars, .mm-create { width: 100%; height: 100%; min-height: 0; display: flex; flex-direction: column; align-items: center; gap: 8px; }
            .mm-chars.empty { justify-content: center; }
            .mm-chars .mm-btn { margin: 0; }
            .mm-stagewrap { position: relative; flex: 1; min-height: 0; width: 100%; }
            .mm-stage { position: absolute; inset: 0; touch-action: none; cursor: grab; }
            .mm-nick { position: absolute; top: 2px; left: 0; right: 0; text-align: center; font-size: 20px; font-weight: bold; color: #fff; text-shadow: 0 2px 4px rgba(0,0,0,.8); pointer-events: none; z-index: 2; word-break: break-word; }
            .mm-hint { position: absolute; bottom: 4px; left: 0; right: 0; text-align: center; font-size: 12px; color: rgba(255,255,255,.45); pointer-events: none; }
            .mm-arrow { position: absolute; top: 50%; transform: translateY(-50%); width: 52px; height: 72px; z-index: 3; border-radius: 10px; border: 2px solid rgba(255,255,255,.4);
                background: rgba(20,28,34,.6); color: #fff; font-size: 30px; font-weight: bold; padding: 0; touch-action: manipulation; cursor: pointer; }
            .mm-arrow.left { left: 0; } .mm-arrow.right { right: 0; }
            .mm-count { position: absolute; bottom: 20px; left: 0; right: 0; text-align: center; font-size: 12px; color: rgba(255,255,255,.6); pointer-events: none; }
            .mm-actions { flex: none; width: 100%; max-width: 440px; display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
            .mm-actions .mm-btn { flex: 1; min-width: 0; max-width: none; padding: 11px 0; font-size: 14px; }
            .mm-actions .mm-btn.go { flex-basis: 100%; }
            .mm-del { flex-basis: 100%; text-align: center; font-size: 13px; color: #ffb4a8; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
            .mm-panel { display: flex; flex-direction: column; width: 100%; max-width: 300px; min-height: 0; overflow-y: auto; padding: 10px; box-sizing: border-box; border-radius: 10px;
                background: rgba(20,28,34,.78); border: 2px solid rgba(255,255,255,.25); touch-action: pan-y; }
            .mm-input { width: 100%; box-sizing: border-box; padding: 10px; font-size: 16px; border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: rgba(0,0,0,.35); color: #fff; user-select: text; -webkit-user-select: text; }
            .mm-err { min-height: 16px; margin-top: 6px; font-size: 12px; color: #ff9a8a; }
            .mm-modal { position: absolute; inset: 0; z-index: 10; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.6); }
            .mm-box { width: min(92vw, 380px); box-sizing: border-box; padding: 14px; border-radius: 12px; background: rgba(20,28,34,.96); border: 2px solid rgba(255,255,255,.3); }
            .mm-box-title { font-weight: bold; font-size: 17px; margin-bottom: 6px; }
            .mm-box p { font-size: 13px; color: #c5d1db; margin: 6px 0 10px; }
            /* poziomo: kreator po lewej, postać po prawej; wąski pion: postać u góry, kreator niżej */
            @media (min-aspect-ratio: 1/1) { .mm-create { flex-direction: row; align-items: stretch; } .mm-panel { flex: none; width: min(46%, 300px); max-width: none; } .mm-actions .mm-btn.go { flex-basis: auto; } }
            @media (max-aspect-ratio: 1/1) { .mm-create { flex-direction: column-reverse; } .mm-create .mm-stagewrap { flex: none; height: 34vh; } .mm-panel { flex: 1; max-width: none; } .mm-title { font-size: 20px; } }
            @media (min-aspect-ratio: 1/1) and (max-height: 420px) { .mm-title { font-size: 18px; padding-top: 8px; } .mm-btn { padding: 9px 0; font-size: 14px; } .mm-nick { font-size: 16px; } .mm-status { padding-bottom: 4px; } }
            /* w menu nie pokazujemy elementów HUD gry */
            body.menu-open #joystick-zone, body.menu-open #side-btns, body.menu-open #act-btns,
            body.menu-open #inv-toast, body.menu-open #debug-info { display: none !important; }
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
            .cr-act { display: flex; gap: 8px; margin-top: 8px; position: sticky; bottom: -10px; padding: 6px 0 2px; background: rgba(20,28,34,.95); }
            .cr-act button { flex: 1; text-transform: uppercase; font-size: 13px; }
            .cr-act .cr-ok { border-color: #5fe08a; background: rgba(95,224,138,.2); }
            .cr-act button:disabled { opacity: .5; }
        `;
        document.head.appendChild(css);

        const overlay = document.createElement('div');
        overlay.id = 'main-menu-overlay';
        overlay.innerHTML = '<div class="mm-title"></div><button class="mm-back" aria-label="Wstecz">←</button><button class="mm-full" aria-label="Pełny ekran">⛶</button><div class="mm-body"></div><div class="mm-status"></div><div class="mm-modal"></div>';
        document.body.appendChild(overlay);

        // obracana postać: jeden element przenoszony między ekranami (płótno 3D rysuje się w nim)
        const view = document.createElement('div');
        view.className = 'mm-stage';
        view.innerHTML = '<div class="mm-nick"></div><div class="mm-hint">↔ Przeciągnij, aby obrócić postać</div>';

        overlay.querySelector('.mm-back').addEventListener('click', () => this._go('account'));
        overlay.querySelector('.mm-full').addEventListener('click', () => {
            if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch((err) => console.warn('Błąd włączenia pełnego ekranu:', err));
            else if (document.exitFullscreen) document.exitFullscreen();
        });

        this._dom = { container: overlay, title: overlay.querySelector('.mm-title'), body: overlay.querySelector('.mm-body'), status: overlay.querySelector('.mm-status'),
            modal: overlay.querySelector('.mm-modal'), view };
        this._bindRotate(view);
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
        this._previewAvatar = Player.create(Appearance.defaults());
        this._previewScene.add(this._previewAvatar.root);
        this._previewAvatar.root.visible = false;      // pokazujemy ją dopiero na ekranach postaci (_showAvatar)
        if (this._look) this._showAvatar(this._look);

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