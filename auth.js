// =====================================================================
//  AUTH - logowanie kontem Google (Google Identity Services, bez własnego backendu)
//
//  Jak to działa: przycisk "Zaloguj" otwiera okno Google (OAuth2 token client, zakresy openid/email/profile),
//  po zgodzie pobieramy z Google profil (imię, e-mail, zdjęcie, identyfikator `sub`) i zapamiętujemy go
//  w przeglądarce, dopóki gracz nie kliknie "Wyloguj".
//
//  UWAGA: to bramka po stronie przeglądarki. Pilnuje, żeby bez zalogowania nie dało się wejść do gry
//  w normalnym użyciu, ale nie jest zabezpieczeniem przed kimś, kto zmodyfikuje kod strony.
//  Prawdziwe wymuszenie logowania wymaga serwera, który sprawdza token Google (patrz Auth.verifyOnServer).
//
//  Wymagany jest Client ID typu "Web application" z Google Cloud Console (APIs & Services -> Credentials),
//  z adresem strony gry w "Authorized JavaScript origins". Wpisz go w Auth.config.clientId,
//  albo ustaw: localStorage 'geo_google_client_id', parametr adresu ?gclient=... lub window.GEO_GOOGLE_CLIENT_ID.
// =====================================================================
const Auth = {
    config: {
        clientId: '634531396440-0l7cg08lpeddo7mlg9pmls3p3jo196o7.apps.googleusercontent.com',   // Client ID z Google Cloud (nie jest tajny)
        scope: 'openid email profile',
        storeKey: 'geo_auth_v1',
        gsiUrl: 'https://accounts.google.com/gsi/client',
        userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
        timeoutMs: 120000                                // ile czekać na dokończenie logowania w oknie Google
    },

    user: null,              // { sub, name, email, picture, at } po zalogowaniu
    _token: null,            // ostatni access token (tylko w pamięci, nie zapisujemy go)
    _tokenExp: 0,            // do kiedy token jest ważny [ms]
    _tokenPromise: null,
    _tokenClient: null,
    _listeners: [],

    init() {
        try {
            const u = JSON.parse(localStorage.getItem(this.config.storeKey));
            if (u && u.sub) this.user = u;
        } catch (e) {}
        if (this.user && this.clientId()) this._loadGsi().catch(() => {});   // biblioteka gotowa przed kliknięciem START (okno musi otworzyć się od razu po kliknięciu)
        return this;
    },

    get isLoggedIn() { return !!this.user; },

    // Funkcja wywoływana przy każdej zmianie stanu logowania (zalogowano / wylogowano)
    onChange(fn) { this._listeners.push(fn); },
    _emit() { for (const fn of this._listeners) { try { fn(this.user); } catch (e) { console.error(e); } } },

    // Client ID z dowolnego z miejsc (pierwsze niepuste wygrywa)
    clientId() {
        let id = this.config.clientId;
        try {
            if (!id && typeof window !== 'undefined' && window.GEO_GOOGLE_CLIENT_ID) id = window.GEO_GOOGLE_CLIENT_ID;
            if (!id && typeof location !== 'undefined') id = new URLSearchParams(location.search).get('gclient') || '';
            if (!id) id = localStorage.getItem('geo_google_client_id') || '';
        } catch (e) {}
        return (id || '').trim();
    },

    _loadGsi() {
        if (this._gsiPromise) return this._gsiPromise;
        this._gsiPromise = new Promise((resolve, reject) => {
            if (window.google && window.google.accounts && window.google.accounts.oauth2) return resolve();
            const s = document.createElement('script');
            s.src = this.config.gsiUrl;
            s.async = true;
            s.onload = () => resolve();
            s.onerror = () => { this._gsiPromise = null; reject(new Error('Nie udało się wczytać biblioteki logowania Google (brak internetu?)')); };
            document.head.appendChild(s);
        });
        return this._gsiPromise;
    },

    // Otwiera okno logowania Google. Zwraca Promise z użytkownikiem; odrzuca z czytelnym komunikatem po polsku.
    login() {
        const clientId = this.clientId();
        if (!clientId) return Promise.reject(new Error('Brak Google Client ID: wpisz go w auth.js (Auth.config.clientId)'));
        return this._loadGsi().then(() => new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Logowanie przerwane (przekroczono czas)')), this.config.timeoutMs);
            const fail = (msg) => { clearTimeout(timer); reject(new Error(msg)); };
            this._tokenClient = google.accounts.oauth2.initTokenClient({
                client_id: clientId,
                scope: this.config.scope,
                callback: (resp) => {
                    if (!resp || resp.error || !resp.access_token) {
                        return fail(resp && resp.error === 'access_denied' ? 'Odmówiono zgody na logowanie' : 'Logowanie nieudane' + (resp && resp.error ? ' (' + resp.error + ')' : ''));
                    }
                    this._token = resp.access_token;
                    this._tokenExp = Date.now() + ((resp.expires_in || 3600) - 60) * 1000;
                    this._fetchProfile(resp.access_token).then((u) => { clearTimeout(timer); resolve(u); }, (e) => fail(e.message));
                },
                error_callback: (err) => {
                    const t = err && err.type;
                    fail(t === 'popup_closed' ? 'Zamknięto okno logowania' : t === 'popup_failed_to_open' ? 'Przeglądarka zablokowała okno logowania' : 'Logowanie nieudane' + (t ? ' (' + t + ')' : ''));
                }
            });
            this._tokenClient.requestAccessToken({ prompt: this.user ? '' : 'select_account' });
        }));
    },

    // Ważny token albo null (po przeładowaniu strony tokenu nie ma - trzeba go odnowić: refreshToken)
    token() { return this._token && Date.now() < this._tokenExp ? this._token : null; },

    // Odnawia token po cichu (Google nie pyta ponownie o zgodę). Wołać z kliknięcia (np. START), bo przeglądarka
    // może blokować okienko otwierane bez gestu. Zawsze się kończy: zwraca token albo null (bez wyjątku).
    refreshToken() {
        const t = this.token();
        if (t || !this.user) return Promise.resolve(t);
        if (this._tokenPromise) return this._tokenPromise;
        const clientId = this.clientId();
        if (!clientId || !(window.google && google.accounts && google.accounts.oauth2)) {
            // biblioteka jeszcze się nie wczytała: spróbujemy po jej wczytaniu (okienko może się nie otworzyć)
            this._tokenPromise = this._loadGsi().then(() => { this._tokenPromise = null; return this.refreshToken(); }, () => { this._tokenPromise = null; return null; });
            return this._tokenPromise;
        }
        this._tokenPromise = new Promise((resolve) => {
            const timer = setTimeout(() => { this._tokenPromise = null; resolve(null); }, 20000);
            const done = (tok) => { clearTimeout(timer); this._tokenPromise = null; resolve(tok); };
            const tc = google.accounts.oauth2.initTokenClient({
                client_id: clientId,
                scope: this.config.scope,
                hint: this.user.email || undefined,
                callback: (resp) => {
                    if (resp && resp.access_token) {
                        this._token = resp.access_token;
                        this._tokenExp = Date.now() + ((resp.expires_in || 3600) - 60) * 1000;
                        done(this._token);
                    } else done(null);
                },
                error_callback: () => done(null)
            });
            tc.requestAccessToken({ prompt: '' });
        });
        return this._tokenPromise;
    },

    _fetchProfile(token) {
        return fetch(this.config.userInfoUrl, { headers: { Authorization: 'Bearer ' + token } })
            .then((r) => { if (!r.ok) throw new Error('Google nie zwróciło profilu (' + r.status + ')'); return r.json(); })
            .then((p) => {
                if (!p || !p.sub) throw new Error('Nieprawidłowa odpowiedź Google');
                this.user = { sub: p.sub, name: p.name || p.email || 'Gracz', email: p.email || '', picture: p.picture || '', at: Date.now() };
                try { localStorage.setItem(this.config.storeKey, JSON.stringify(this.user)); } catch (e) {}
                this._emit();
                return this.user;
            });
    },

    logout() {
        const tok = this._token;
        this._token = null;
        this.user = null;
        try { localStorage.removeItem(this.config.storeKey); } catch (e) {}
        try { if (tok && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(tok, () => {}); } catch (e) {}
        this._emit();
    },

    // Miejsce na prawdziwe wymuszenie logowania: wyślij token na swój serwer, który sprawdzi go w Google
    // (np. GET https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=... i porówna `aud` z Client ID).
    verifyOnServer() { return Promise.resolve(this.isLoggedIn); }
};
if (typeof module !== 'undefined') module.exports = Auth;
