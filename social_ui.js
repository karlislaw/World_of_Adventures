// =====================================================================
//  SPOŁECZNOŚĆ (klient) - przycisk funkcyjny + okno: Znajomi | Drużyna | Okolica | Szukaj.
//  Dane przychodzą z serwera (social.js): lista znajomych (z flagą online), zaproszenia, drużyna. Pozycji innych graczy tu nie ma
//  (znajomi i drużyna to tylko nicki i stan online). Lista "Okolica" to gracze, których gra i tak już pokazuje w świecie.
//  Zaproszenie do drużyny przychodzi jako okienko u góry ekranu (przyjmij / odrzuć, ważne minutę).
//  Nowa zakładka: dopisz do SocialUI.tabs i do render().
// =====================================================================
const SocialUI = {
    isOpen: false,
    tab: 'friends',
    tabs: [['friends', 'Znajomi'], ['party', 'Drużyna'], ['near', 'Okolica'], ['find', 'Szukaj']],
    ICON: '<svg viewBox="0 0 32 32" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><circle cx="11.5" cy="11" r="4" fill="rgba(255,255,255,.18)"/><circle cx="22" cy="12.5" r="3.2" fill="rgba(255,255,255,.18)"/><path d="M4 26 C4 18 19 18 19 26 Z" fill="rgba(255,255,255,.18)"/><path d="M20 21 C25 19 29 21 28.5 26 L22 26"/></svg>',
    ERR: {
        nick: 'Nie ma takiej postaci.', self: 'To Ty.', already: 'Jesteście już znajomymi.', pending: 'Zaproszenie już wysłane.',
        limit: 'Osiągnięto limit znajomych lub zaproszeń.', their_limit: 'Ten gracz ma pełną listę znajomych lub zaproszeń.', missing: 'Nie znaleziono zaproszenia.',
        offline: 'Tego gracza nie ma teraz w grze.', in_party: 'Ten gracz jest już w drużynie.', full: 'Drużyna jest pełna (maks. 4).', not_leader: 'Tylko lider może to zrobić.',
        busy: 'Ten gracz ma już inne zaproszenie.', expired: 'Zaproszenie wygasło.', rate: 'Za szybko, spróbuj za chwilę.', server: 'Błąd serwera, spróbuj później.'
    },

    init() {
        if (typeof document === 'undefined' || this._el) return;
        this.data = { friends: [], incoming: [], outgoing: [] };
        this.party = null; this.found = null; this._msg = ''; this._invites = [];
        const css = document.createElement('style');
        css.textContent = `
            body.menu-open #social-win, body.menu-open #social-toast { display: none !important; }
            #social-btn { position: relative; }
            #social-btn .sb-badge { position: absolute; top: -4px; right: -4px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; background: #e0412f; color: #fff; font: bold 11px/18px sans-serif; text-align: center; display: none; }
            #social-win { position: fixed; inset: 0; z-index: 30; display: none; align-items: center; justify-content: center; background: rgba(0,0,0,.55); font-family: sans-serif; color: #fff; }
            #social-win.open { display: flex; }
            #social-win .so-card { width: min(96vw, 560px); height: min(86dvh, 86vh, 600px); box-sizing: border-box; display: flex; flex-direction: column; border-radius: 12px; background: rgba(20,28,34,.97); border: 2px solid rgba(255,255,255,.3); }
            #social-win .so-head { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; font-weight: bold; border-bottom: 1px solid rgba(255,255,255,.2); }
            #social-win .so-x { width: 36px; height: 36px; font-size: 22px; border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: transparent; color: #fff; cursor: pointer; }
            #social-win .so-tabs { display: flex; gap: 5px; padding: 8px 10px 0; }
            #social-win .so-tabs button { flex: 1; padding: 8px 0; font-size: 12px; border-radius: 8px 8px 0 0; border: 2px solid rgba(255,255,255,.25); border-bottom: 0; background: rgba(255,255,255,.06); color: #cfd8e0; cursor: pointer; touch-action: manipulation; }
            #social-win .so-tabs button.on { background: rgba(95,224,138,.18); border-color: #5fe08a; color: #fff; }
            #social-win .so-body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px 12px 12px; font-size: 14px; }
            #social-win h4 { margin: 12px 0 4px; font-size: 12px; color: #9fb0c0; font-weight: bold; text-transform: uppercase; letter-spacing: .5px; }
            #social-win .so-row { display: flex; align-items: center; gap: 6px; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,.1); }
            #social-win .so-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            #social-win .so-dot { width: 9px; height: 9px; border-radius: 50%; background: #66707a; flex: none; }
            #social-win .so-dot.on { background: #5fe08a; box-shadow: 0 0 6px #5fe08a; }
            #social-win .so-row button, #social-win .so-find button { padding: 6px 10px; font-size: 12px; border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: rgba(255,255,255,.08); color: #fff; cursor: pointer; touch-action: manipulation; white-space: nowrap; }
            #social-win .so-row button.ok { border-color: #5fe08a; background: rgba(95,224,138,.18); }
            #social-win .so-row button.bad { border-color: #ff8a7a; }
            #social-win .so-empty { color: #9fb0c0; text-align: center; padding: 22px 8px; }
            #social-win .so-msg { color: #ffd9a0; font-size: 13px; padding: 4px 0; min-height: 16px; }
            #social-win .so-find { display: flex; gap: 6px; }
            #social-win .so-find input { flex: 1; min-width: 0; padding: 10px; font-size: 16px; border-radius: 8px; border: 2px solid rgba(255,255,255,.35); background: rgba(0,0,0,.35); color: #fff; }
            #social-win .so-find button { padding: 0 14px; }
            #social-toast { position: fixed; top: 112px; left: 50%; transform: translateX(-50%); z-index: 31; display: flex; flex-direction: column; gap: 6px; align-items: center; pointer-events: none; font-family: sans-serif; width: min(92vw, 420px); }
            #social-toast .st { pointer-events: auto; width: 100%; box-sizing: border-box; padding: 8px 12px; border-radius: 10px; background: rgba(20,28,34,.94); border: 2px solid #5fe08a; color: #fff; font-size: 14px; text-align: center; }
            #social-toast .st .row { display: flex; gap: 8px; justify-content: center; margin-top: 6px; }
            #social-toast .st button { padding: 6px 14px; border-radius: 8px; border: 2px solid rgba(255,255,255,.4); background: rgba(255,255,255,.1); color: #fff; font-size: 13px; }
            #social-toast .st button.ok { border-color: #5fe08a; background: rgba(95,224,138,.2); }
        `;
        document.head.appendChild(css);

        let side = document.getElementById('side-btns');
        if (!side) { side = document.createElement('div'); side.id = 'side-btns'; document.body.appendChild(side); }
        const b = document.createElement('button');
        b.id = 'social-btn'; b.className = 'side-btn'; b.setAttribute('aria-label', 'Społeczność');
        b.innerHTML = this.ICON + '<span class="sb-badge"></span>';
        b.addEventListener('click', () => this.toggle());
        side.appendChild(b);
        this._badge = b.querySelector('.sb-badge');

        const el = document.createElement('div');
        el.id = 'social-win';
        el.innerHTML = '<div class="so-card"><div class="so-head"><span>Społeczność</span><button class="so-x" aria-label="Zamknij">×</button></div><div class="so-tabs"></div><div class="so-body"></div></div>';
        document.body.appendChild(el);
        el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
        el.querySelector('.so-x').addEventListener('click', () => this.close());
        const tabs = el.querySelector('.so-tabs');
        for (const [id, label] of this.tabs) {
            const t = document.createElement('button'); t.textContent = label; t.dataset.tab = id;
            t.addEventListener('click', () => { this.tab = id; this._msg = ''; this.render(); });
            tabs.appendChild(t);
        }
        this._el = el; this._tabs = tabs; this._body = el.querySelector('.so-body');
        // delegacja kliknięć w akcje: data-a="akcja" + data-id / data-nick
        this._body.addEventListener('click', (e) => { const x = e.target.closest && e.target.closest('button[data-a]'); if (x) this._act(x.dataset.a, x.dataset); });
        this._body.addEventListener('submit', (e) => { e.preventDefault(); const i = this._body.querySelector('input'); if (i) this._search(i.value); });
        const tt = document.createElement('div'); tt.id = 'social-toast'; document.body.appendChild(tt); this._toasts = tt;
    },

    toggle() { this.isOpen ? this.close() : this.open(); },
    open() {
        if (!this._el) return;
        for (const w of [typeof Inventory !== 'undefined' && Inventory, typeof Crafting !== 'undefined' && Crafting, typeof Hud !== 'undefined' && Hud, typeof Sheet !== 'undefined' && Sheet, typeof MapWin !== 'undefined' && MapWin, typeof ChatUI !== 'undefined' && ChatUI]) if (w && w.isOpen) w.close();
        this.isOpen = true; this._el.classList.add('open');
        if (typeof Multiplayer !== 'undefined') Multiplayer.sendSocial('social_list');
        this.render();
    },
    close() { this.isOpen = false; if (this._el) this._el.classList.remove('open'); },
    reset() { if (!this._el) return; this.data = { friends: [], incoming: [], outgoing: [] }; this.party = null; this.found = null; this._msg = ''; this._invites = []; this._toasts.innerHTML = ''; this._paintBadge(); this.close(); },

    // ---- dane z serwera ----
    onSocial(s) { if (!s) return; this.data = { friends: s.friends || [], incoming: s.incoming || [], outgoing: s.outgoing || [] }; this._paintBadge(); this.render(); },
    onParty(p) { this.party = p || null; this.render(); },
    onFound(f) { this.found = f; this.render(); },
    onError(e) { this._msg = this.ERR[e && e.reason] || 'Nie udało się.'; this.toast(this._msg); this.render(); },
    onInvite(i) {
        if (!i || typeof i.pid !== 'string') return;
        const box = document.createElement('div'); box.className = 'st';
        const t = document.createElement('div'); t.textContent = i.from + ' zaprasza Cię do drużyny.';
        const row = document.createElement('div'); row.className = 'row';
        const ok = document.createElement('button'); ok.className = 'ok'; ok.textContent = 'Dołącz';
        const no = document.createElement('button'); no.textContent = 'Odrzuć';
        const done = () => { clearTimeout(timer); box.remove(); };
        ok.addEventListener('click', () => { Multiplayer.sendSocial('party_accept', { pid: i.pid }); done(); });
        no.addEventListener('click', () => { Multiplayer.sendSocial('party_decline', { pid: i.pid }); done(); });
        const timer = setTimeout(done, 60000);
        row.append(ok, no); box.append(t, row); this._toasts.appendChild(box);
    },
    toast(text) {
        if (!text || !this._toasts) return;
        const box = document.createElement('div'); box.className = 'st'; box.textContent = text;
        this._toasts.appendChild(box); setTimeout(() => box.remove(), 4000);
    },
    _paintBadge() { const n = this.data.incoming.length; if (this._badge) { this._badge.style.display = n ? 'block' : 'none'; this._badge.textContent = n > 9 ? '9+' : n; } },

    // ---- akcje ----
    _send(op, payload) {
        if (typeof Multiplayer === 'undefined' || !Multiplayer.sendSocial(op, payload)) { this._msg = 'Brak połączenia z serwerem.'; this.render(); return false; }
        return true;
    },
    _search(q) { q = String(q || '').trim(); this._q = q; if (Array.from(q).length < 2) { this._msg = 'Wpisz co najmniej 2 znaki.'; this.render(); return; } this._msg = ''; this._send('find', { q }); },
    _act(a, d) {
        const me = this._myId();
        if (a === 'add') this._send('friend_add', { nick: d.nick });
        else if (a === 'accept') this._send('friend_accept', { id: d.id });
        else if (a === 'decline') this._send('friend_decline', { id: d.id });
        else if (a === 'cancel') this._send('friend_cancel', { id: d.id });
        else if (a === 'remove') { if (this._confirm === d.id) { this._confirm = null; this._send('friend_remove', { id: d.id }); } else { this._confirm = d.id; this.render(); } }
        else if (a === 'invite') this._send('party_invite', d.id ? { id: d.id } : { nick: d.nick });
        else if (a === 'leave') this._send('party_leave');
        else if (a === 'kick') this._send('party_kick', { id: d.id });
    },
    _myId() { return typeof Multiplayer !== 'undefined' ? Multiplayer.charId : ''; },

    // ---- widok ----
    render() {
        if (!this._body || !this.isOpen) return;
        for (const t of this._tabs.children) t.classList.toggle('on', t.dataset.tab === this.tab);
        const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const btn = (label, a, attrs, cls) => '<button' + (cls ? ' class="' + cls + '"' : '') + ' data-a="' + a + '" ' + attrs + '>' + label + '</button>';
        const row = (dot, name, buttons) => '<div class="so-row">' + (dot === null ? '' : '<span class="so-dot' + (dot ? ' on' : '') + '"></span>') + '<span class="so-name">' + name + '</span>' + buttons + '</div>';
        const msg = '<div class="so-msg">' + esc(this._msg || '') + '</div>';
        const d = this.data, inParty = (id) => !!(this.party && this.party.members.some((m) => m.id === id)), leader = this.party && this.party.leader === this._myId();
        let h = '';
        if (this.tab === 'friends') {
            if (d.incoming.length) h += '<h4>Zaproszenia do Ciebie</h4>' + d.incoming.map((f) => row(null, esc(f.nick), btn('Przyjmij', 'accept', 'data-id="' + esc(f.id) + '"', 'ok') + btn('Odrzuć', 'decline', 'data-id="' + esc(f.id) + '"', 'bad'))).join('');
            h += '<h4>Znajomi (' + d.friends.length + ')</h4>';
            h += d.friends.length ? d.friends.slice().sort((a, b) => (b.on - a.on) || a.nick.localeCompare(b.nick)).map((f) => row(!!f.on, esc(f.nick),
                (f.on && !inParty(f.id) ? btn('Do drużyny', 'invite', 'data-id="' + esc(f.id) + '"') : '') +
                btn(this._confirm === f.id ? 'Na pewno?' : 'Usuń', 'remove', 'data-id="' + esc(f.id) + '"', 'bad'))).join('') : '<div class="so-empty">Nie masz jeszcze znajomych.<br>Dodaj kogoś z zakładki Okolica albo Szukaj.</div>';
            if (d.outgoing.length) h += '<h4>Wysłane zaproszenia</h4>' + d.outgoing.map((f) => row(null, esc(f.nick), btn('Anuluj', 'cancel', 'data-id="' + esc(f.id) + '"'))).join('');
        } else if (this.tab === 'party') {
            const p = this.party;
            h += p ? '<h4>Twoja drużyna (' + p.members.length + '/4)</h4>' + p.members.map((m) => row(true, (m.id === p.leader ? '★ ' : '') + esc(m.nick) + (m.id === this._myId() ? ' (Ty)' : ''),
                leader && m.id !== this._myId() ? btn('Wyrzuć', 'kick', 'data-id="' + esc(m.id) + '"', 'bad') : '')).join('') + '<div style="margin-top:12px">' + btn('Opuść drużynę', 'leave', '', 'bad') + '</div>' +
                '<div class="so-empty" style="padding:10px">Czat drużyny: zakładka „Drużyna” w czacie.' + (leader ? '' : '<br>Zapraszać może lider.') + '</div>'
                : '<div class="so-empty">Nie jesteś w drużynie.<br>Zaproś znajomego, gracza z okolicy albo kogoś znalezionego po nicku.</div>';
        } else if (this.tab === 'near') {
            const mine = (typeof Multiplayer !== 'undefined' && Multiplayer.nick || '').toLowerCase();
            const names = []; if (typeof Multiplayer !== 'undefined' && Multiplayer._remote) for (const r of Multiplayer._remote.values()) if (r.name && r.name.toLowerCase() !== mine) names.push(r.name);
            const friendNicks = new Set(d.friends.map((f) => f.nick.toLowerCase()));
            h += '<h4>Gracze w pobliżu (' + names.length + ')</h4>' + (names.length ? names.sort().map((n) => row(true, esc(n),
                (friendNicks.has(n.toLowerCase()) ? '<span style="color:#9fb0c0;font-size:12px">znajomy</span>' : btn('Dodaj', 'add', 'data-nick="' + esc(n) + '"')) +
                (!this.party || leader ? btn('Do drużyny', 'invite', 'data-nick="' + esc(n) + '"') : ''))).join('') : '<div class="so-empty">Nikogo nie ma w pobliżu.</div>') + msg;
            h = h.replace(/<\/div><div class="so-msg">/, '</div><div class="so-msg">');
        } else {
            h += '<form class="so-find"><input type="text" maxlength="16" autocomplete="off" enterkeyhint="search" placeholder="Nick gracza" value="' + esc(this._q || '') + '"><button type="submit">Szukaj</button></form>' + msg;
            if (this.found) {
                const fn = new Set(d.friends.map((f) => f.id));
                h += this.found.list.length ? this.found.list.map((f) => row(!!f.on, esc(f.nick), (fn.has(f.id) ? '<span style="color:#9fb0c0;font-size:12px">znajomy</span>' : btn('Dodaj', 'add', 'data-nick="' + esc(f.nick) + '"')) + (f.on && !inParty(f.id) ? btn('Do drużyny', 'invite', 'data-id="' + esc(f.id) + '"') : ''))).join('') : '<div class="so-empty">Nie znaleziono nikogo o takim nicku.</div>';
            }
        }
        if (this.tab !== 'near' && this.tab !== 'find') h += msg;
        const keep = this._body.querySelector('input') === document.activeElement;
        if (this.tab === 'find' && keep) return;      // nie niszczymy pola w trakcie pisania (klawiatura)
        this._body.innerHTML = h;
    }
};
if (typeof module !== 'undefined') module.exports = SocialUI;
