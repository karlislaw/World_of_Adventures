// =====================================================================
//  CZAT (klient) - przycisk funkcyjny + okno z kanałami: Okolica (gracze w ~250 m) i Świat (wszyscy grający).
//  Serwer (chat.js) czyści tekst i pilnuje limitów; historii nie przechowuje - tu trzymamy tylko ostatnie wiadomości tej sesji.
//  Wyciszanie: klik w nick nadawcy wycisza go (lista w zakładce "Wyciszeni", tam też można odciszyć); zapis lokalny na tym urządzeniu.
//  Nowy kanał (np. drużyna): dopisz do ChatUI.channels i do CHANNELS w serwerowym chat.js.
// =====================================================================
const ChatUI = {
    isOpen: false,
    channels: [['local', 'Okolica'], ['global', 'Świat'], ['party', 'Drużyna']],
    tab: 'local',
    max: 100,
    ERR: { rate: 'Pisz wolniej.', dup: 'Ta wiadomość już była wysłana.', empty: '', channel: 'Nieznany kanał.', noparty: 'Nie jesteś w drużynie.', nopos: 'Czat okolicy działa po wejściu do świata.' },
    ICON: '<svg viewBox="0 0 32 32" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M5 8 H27 V21 H15 L9 26 V21 H5 Z" fill="rgba(255,255,255,.18)"/></svg>',

    init() {
        if (typeof document === 'undefined' || this._el) return;
        this._log = { local: [], global: [], party: [] };
        this._unread = 0;
        this._muted = new Set(this._loadMuted());
        const css = document.createElement('style');
        css.textContent = `
            body.menu-open #chat-win { display: none !important; }
            #chat-btn { position: relative; }
            #chat-btn .cb-badge { position: absolute; top: -4px; right: -4px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; background: #e0412f; color: #fff; font: bold 11px/18px sans-serif; text-align: center; display: none; }
            #chat-win { position: fixed; inset: 0; z-index: 30; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.55); font-family: sans-serif; color: #fff; }
            #chat-win.open { display: flex; }
            #chat-win .ch-card { width: min(96vw, 560px); height: min(86dvh, 86vh, 600px); box-sizing: border-box; display: flex; flex-direction: column; border-radius: 12px; background: rgba(20,28,34,.97); border: 2px solid rgba(255,255,255,.3); }
            #chat-win .ch-head { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; font-weight: bold; border-bottom: 1px solid rgba(255,255,255,.2); }
            #chat-win .ch-x { width: 36px; height: 36px; font-size: 22px; border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: transparent; color: #fff; cursor: pointer; }
            #chat-win .ch-tabs { display: flex; gap: 6px; padding: 8px 10px 0; }
            #chat-win .ch-tabs button { flex: 1; padding: 8px 0; font-size: 12px; border-radius: 8px 8px 0 0; border: 2px solid rgba(255,255,255,.25); border-bottom: 0; background: rgba(255,255,255,.06); color: #cfd8e0; cursor: pointer; touch-action: manipulation; }
            #chat-win .ch-tabs button.on { background: rgba(95,224,138,.18); border-color: #5fe08a; color: #fff; }
            #chat-win .ch-list { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px; font-size: 14px; word-break: break-word; -webkit-user-select: text; user-select: text; }
            #chat-win .ch-msg { padding: 3px 0; }
            #chat-win .ch-from { font-weight: bold; color: #8fd0ff; cursor: pointer; }
            #chat-win .ch-me .ch-from { color: #ffd23f; cursor: default; }
            #chat-win .ch-sys { color: #ffb4a8; font-size: 13px; padding: 3px 0; }
            #chat-win .ch-empty { color: #9fb0c0; text-align: center; padding: 26px 8px; font-size: 14px; }
            #chat-win .ch-mu { display: flex; justify-content: space-between; align-items: center; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,.1); }
            #chat-win .ch-mu button { padding: 6px 12px; border-radius: 8px; border: 2px solid #5fe08a; background: rgba(95,224,138,.15); color: #fff; cursor: pointer; }
            #chat-win .ch-form { display: flex; gap: 6px; padding: 8px 10px 10px; border-top: 1px solid rgba(255,255,255,.2); }
            #chat-win .ch-form input { flex: 1; min-width: 0; padding: 10px; font-size: 16px; border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: rgba(0,0,0,.35); color: #fff; }
            #chat-win .ch-form button { padding: 0 16px; border-radius: 8px; border: 2px solid #5fe08a; background: rgba(95,224,138,.2); color: #fff; font-weight: bold; cursor: pointer; touch-action: manipulation; }
        `;
        document.head.appendChild(css);

        let side = document.getElementById('side-btns');
        if (!side) { side = document.createElement('div'); side.id = 'side-btns'; document.body.appendChild(side); }
        const b = document.createElement('button');
        b.id = 'chat-btn'; b.className = 'side-btn'; b.setAttribute('aria-label', 'Czat');
        b.innerHTML = this.ICON + '<span class="cb-badge"></span>';
        b.addEventListener('click', () => this.toggle());
        side.appendChild(b);
        this._badge = b.querySelector('.cb-badge');

        const el = document.createElement('div');
        el.id = 'chat-win';
        el.innerHTML = '<div class="ch-card"><div class="ch-head"><span>Czat</span><button class="ch-x" aria-label="Zamknij">×</button></div><div class="ch-tabs"></div><div class="ch-list"></div>' +
            '<form class="ch-form"><input type="text" maxlength="200" autocomplete="off" enterkeyhint="send" placeholder="Napisz wiadomość…"><button type="submit">Wyślij</button></form></div>';
        document.body.appendChild(el);
        el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
        el.querySelector('.ch-x').addEventListener('click', () => this.close());
        const tabs = el.querySelector('.ch-tabs');
        for (const [id, label] of this.channels.concat([['muted', 'Wyciszeni']])) {
            const t = document.createElement('button'); t.textContent = label; t.dataset.tab = id;
            t.addEventListener('click', () => { this.tab = id; this.render(); });
            tabs.appendChild(t);
        }
        this._el = el; this._tabs = tabs; this._list = el.querySelector('.ch-list'); this._input = el.querySelector('input'); this._form = el.querySelector('form');
        this._form.addEventListener('submit', (e) => { e.preventDefault(); this._send(); });
        this._list.addEventListener('click', (e) => {
            const f = e.target.closest && e.target.closest('.ch-from[data-nick]'); if (f) this.mute(f.dataset.nick);
            const u = e.target.closest && e.target.closest('button[data-un]'); if (u) this.unmute(u.dataset.un);
        });
    },

    // zmiana postaci / powrót do menu: czyścimy rozmowy tej sesji
    reset() { if (!this._log) return; this._log = { local: [], global: [], party: [] }; this._unread = 0; this._paintBadge(); if (this.isOpen) this.close(); },

    _loadMuted() { try { return JSON.parse(localStorage.getItem('woa_chat_muted') || '[]').filter((x) => typeof x === 'string'); } catch (e) { return []; } },
    _saveMuted() { try { localStorage.setItem('woa_chat_muted', JSON.stringify([...this._muted])); } catch (e) { /* brak zapisu - trudno */ } },
    mute(nick) { this._muted.add(nick.toLowerCase()); this._saveMuted(); this._sys('Wyciszono: ' + nick + ' (odciszysz w zakładce „Wyciszeni”).'); this.render(); },
    unmute(nick) { this._muted.delete(nick.toLowerCase()); this._saveMuted(); this.render(); },

    toggle() { this.isOpen ? this.close() : this.open(); },
    open() {
        if (!this._el) return;
        for (const w of [typeof Inventory !== 'undefined' && Inventory, typeof Crafting !== 'undefined' && Crafting, typeof Hud !== 'undefined' && Hud, typeof Sheet !== 'undefined' && Sheet, typeof MapWin !== 'undefined' && MapWin]) if (w && w.isOpen) w.close();
        this.isOpen = true; this._unread = 0; this._paintBadge();
        this._el.classList.add('open'); this.render();
        this._input.focus({ preventScroll: true });
    },
    close() { this.isOpen = false; if (this._el) { this._el.classList.remove('open'); this._input.blur(); } },

    _paintBadge() { if (this._badge) { this._badge.style.display = this._unread ? 'block' : 'none'; this._badge.textContent = this._unread > 9 ? '9+' : this._unread; } },

    // wiadomość z serwera: { ch, from, text, t }
    receive(m) {
        if (!m || !this._log || !this._log[m.ch] || typeof m.text !== 'string') return;
        const mine = typeof Multiplayer !== 'undefined' && Multiplayer.nick && String(m.from).toLowerCase() === Multiplayer.nick.toLowerCase();
        if (!mine && this._muted.has(String(m.from).toLowerCase())) return;
        this._push(m.ch, { from: String(m.from), text: m.text, mine });
        if (!this.isOpen && !mine) { this._unread++; this._paintBadge(); }
    },
    _sys(text) { this._push(this.tab === 'muted' ? 'local' : this.tab, { sys: true, text }); },
    onError(e) {
        const t = this.ERR[e && e.reason]; if (!t) return;
        this._push(this.tab === 'muted' ? 'local' : this.tab, { sys: true, text: t }); this.render();
    },
    _push(ch, row) { const l = this._log[ch]; l.push(row); if (l.length > this.max) l.shift(); if (this.isOpen && this.tab === ch) this.render(); },

    _send() {
        const text = this._input.value.trim();
        if (!text || this.tab === 'muted') return;
        if (typeof Multiplayer === 'undefined' || !Multiplayer.sendChat || !Multiplayer.sendChat(this.tab, text)) { this._push(this.tab, { sys: true, text: 'Brak połączenia z serwerem.' }); return; }
        this._input.value = '';
    },

    render() {
        if (!this._list) return;
        for (const t of this._tabs.children) t.classList.toggle('on', t.dataset.tab === this.tab);
        const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const L = this._list, stick = L.scrollHeight - L.scrollTop - L.clientHeight < 40;
        this._form.style.display = this.tab === 'muted' ? 'none' : 'flex';
        if (this.tab === 'muted') {
            const a = [...this._muted];
            L.innerHTML = a.length ? a.map((n) => '<div class="ch-mu"><span>' + esc(n) + '</span><button data-un="' + esc(n) + '">Odcisz</button></div>').join('') : '<div class="ch-empty">Nikogo nie wyciszono.<br>Kliknij nick w wiadomości, aby wyciszyć gracza.</div>';
            return;
        }
        const rows = this._log[this.tab];
        const hint = { local: 'Tu piszesz do graczy w pobliżu (ok. 250 m).', global: 'Tu piszesz do wszystkich grających.', party: 'Tu piszesz do członków swojej drużyny.' }[this.tab];
        L.innerHTML = rows.length ? rows.map((r) => r.sys ? '<div class="ch-sys">' + esc(r.text) + '</div>' :
            '<div class="ch-msg' + (r.mine ? ' ch-me' : '') + '"><span class="ch-from"' + (r.mine ? '' : ' data-nick="' + esc(r.from) + '"') + '>' + esc(r.from) + ':</span> ' + esc(r.text) + '</div>').join('') : '<div class="ch-empty">' + hint + '</div>';
        if (stick) L.scrollTop = L.scrollHeight;
    }
};
if (typeof module !== 'undefined') module.exports = ChatUI;
