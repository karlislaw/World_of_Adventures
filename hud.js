// =====================================================================
//  HUD - górny pasek przycisków i okno ustawień/informacji.
//  Górny rząd (od lewej): koło zębate, plecak, crafting (plecak i crafting dodają się w inventory.js do #side-btns).
//  Koło zębate otwiera okno: tu są wszystkie informacje diagnostyczne (trójkąty, chunki, pozycja - tekst z #debug-info,
//  który ustawia main.js), stan połączenia z serwerem i przycisk "Powrót do menu".
//  Nowa informacja do okna: dopisz element w _buildPanel (albo użyj Hud.addInfo(el)).
// =====================================================================
const Hud = {
    isOpen: false,
    _dom: null,
    _status: '',

    ICON_GEAR: '<svg viewBox="0 0 32 32" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">' +
        '<circle cx="16" cy="16" r="4.5"/>' +
        '<path d="M14 3.5h4l.7 3.3 2.2.9 2.8-1.9 2.8 2.8-1.9 2.8.9 2.2 3.3.7v4l-3.3.7-.9 2.2 1.9 2.8-2.8 2.8-2.8-1.9-2.2.9-.7 3.3h-4l-.7-3.3-2.2-.9-2.8 1.9-2.8-2.8 1.9-2.8-.9-2.2-3.3-.7v-4l3.3-.7.9-2.2-1.9-2.8 2.8-2.8 2.8 1.9 2.2-.9z" fill="rgba(255,255,255,.14)"/></svg>',

    init() {
        if (typeof document === 'undefined' || this._dom) return;
        this._buildStyle();
        this._buildButton();
        this._buildPanel();
        this.setStatus(this._status);
    },

    _buildStyle() {
        const css = document.createElement('style');
        css.textContent = `
            #gear-btn { position: relative; }
            #gear-btn .dot { position: absolute; right: 3px; top: 3px; width: 9px; height: 9px; border-radius: 50%; background: #888; border: 1px solid rgba(0,0,0,.6); display: none; }
            #gear-btn.ok .dot { display: block; background: #5fe08a; }
            #gear-btn.warn .dot { display: block; background: #ffb54a; }
            #hud-panel { position: fixed; inset: 0; z-index: 45; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.45); }
            #hud-panel.open { display: flex; }
            #hud-panel .hp-card { width: min(92vw, 420px); max-height: 86vh; overflow-y: auto; box-sizing: border-box; padding: 14px; border-radius: 12px;
                background: rgba(20,28,34,.94); border: 2px solid rgba(255,255,255,.3); color: #fff; font: 14px sans-serif; }
            #hud-panel .hp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; font-size: 17px; font-weight: bold; }
            #hud-panel .hp-x { width: 36px; height: 36px; border-radius: 10px; border: 2px solid rgba(255,255,255,.4); background: rgba(255,255,255,.08); color: #fff; font-size: 22px; touch-action: manipulation; }
            #hud-panel .hp-sec { margin: 10px 0 4px; font-size: 12px; color: #9fb0c0; text-transform: uppercase; letter-spacing: .5px; }
            #hud-panel .hp-box { padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,.07); font-size: 13px; line-height: 1.45; word-break: break-word; }
            #hud-panel #debug-info { position: static; max-width: none; padding: 0; background: none; border-radius: 0; color: #fff; font-size: 13px; white-space: pre-line; pointer-events: auto; }
            #hud-panel .hp-btn { display: block; width: 100%; margin-top: 14px; padding: 12px; border-radius: 10px; border: 2px solid #5fe08a; background: rgba(95,224,138,.15); color: #fff; font-size: 15px; touch-action: manipulation; cursor: pointer; }
            body.menu-open #hud-panel { display: none !important; }
        `;
        document.head.appendChild(css);
    },

    // Przycisk jako pierwszy w górnym rzędzie (#side-btns tworzy inventory.js; przy braku - własny rząd)
    _buildButton() {
        let side = document.getElementById('side-btns');
        if (!side) { side = document.createElement('div'); side.id = 'side-btns'; document.body.appendChild(side); }
        const b = document.createElement('button');
        b.id = 'gear-btn';
        b.className = 'side-btn';
        b.setAttribute('aria-label', 'Ustawienia i informacje');
        b.innerHTML = this.ICON_GEAR + '<span class="dot"></span>';
        b.addEventListener('click', () => this.toggle());
        side.insertBefore(b, side.firstChild);
        this._btn = b;
    },

    _buildPanel() {
        const p = document.createElement('div');
        p.id = 'hud-panel';
        p.innerHTML = '<div class="hp-card">' +
            '<div class="hp-head"><span>Ustawienia i informacje</span><button class="hp-x" aria-label="Zamknij">×</button></div>' +
            '<div class="hp-sec">Serwer</div><div class="hp-box hp-status"></div>' +
            '<div class="hp-sec">Informacje o grze</div><div class="hp-box hp-info"></div>' +
            '<button class="hp-btn hp-menu">Powrót do menu</button></div>';
        document.body.appendChild(p);
        p.addEventListener('click', (e) => { if (e.target === p) this.close(); });
        p.querySelector('.hp-x').addEventListener('click', () => this.close());
        p.querySelector('.hp-menu').addEventListener('click', () => this.toMenu());
        this._dom = { panel: p, status: p.querySelector('.hp-status'), info: p.querySelector('.hp-info') };
        const dbg = document.getElementById('debug-info');       // tekst z main.js (trójkąty, chunki...) przenosimy do okna
        if (dbg) this._dom.info.appendChild(dbg);
    },

    // Dowolny element informacyjny do okna
    addInfo(el) { if (this._dom) this._dom.info.appendChild(el); },

    // Komunikat o serwerze (z multiplayer.js): wskaźnik na kole zębatym + wiersz w oknie
    setStatus(text) {
        this._status = text || '';
        if (!this._dom) return;
        const t = this._status;
        this._dom.status.textContent = t || 'Gra jednoosobowa (brak połączenia z serwerem)';
        this._btn.classList.toggle('ok', /^Online/.test(t));
        this._btn.classList.toggle('warn', !!t && !/^Online/.test(t));
    },

    toggle() { this.isOpen ? this.close() : this.open(); },
    open() {
        if (!this._dom) return;
        if (typeof Inventory !== 'undefined' && Inventory.isOpen) Inventory.close();
        if (typeof Crafting !== 'undefined' && Crafting.isOpen) Crafting.close();
        this.isOpen = true; this._dom.panel.classList.add('open');
    },
    close() { this.isOpen = false; if (this._dom) this._dom.panel.classList.remove('open'); },

    toMenu() {
        this.close();
        if (typeof Menu !== 'undefined') Menu.open();
    }
};
if (typeof module !== 'undefined') module.exports = Hud;
