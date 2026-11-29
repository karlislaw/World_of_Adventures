// =====================================================================
//  Crafting: menu wytwarzania przedmiotów (na razie sam szkielet)
//
//  - otwiera go młotek pod plecakiem lub młotek obok "×" w ekwipunku,
//  - w tym menu przycisk plecaka (obok "×") wraca do ekwipunku,
//  - świat nie jest rysowany, gdy menu jest otwarte (Crafting.isOpen),
//  - receptury: Crafting.recipes (puste; szczegóły dopiszemy później).
// =====================================================================
const Crafting = {
    isOpen: false,

    // { id, name, in: { stick: 2, fibre: 1 }, out: { id, n } } - do uzupełnienia
    recipes: [],

    init() {
        this._buildDom();
    },

    open() {
        if (this.isOpen) return;
        if (typeof Inventory !== 'undefined' && Inventory.isOpen) Inventory.close();
        this.isOpen = true;
        this._dom.panel.style.display = 'block';
        this._renderMaterials();
    },

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this._dom.panel.style.display = 'none';
    },

    // Pokazuje, ile materiałów ma gracz (na razie podgląd; później lista receptur)
    _renderMaterials() {
        const el = this._dom.mats;
        el.innerHTML = '';
        const ids = ['stick', 'fibre', 'stone'];
        for (const id of ids) {
            const it = Inventory.items[id];
            if (!it) continue;
            const row = document.createElement('div');
            row.className = 'cr-row';
            row.innerHTML = '<span class="cr-ic">' + it.icon + '</span><span>' + it.name + '</span><b>' + Inventory.count(id) + '</b>';
            el.appendChild(row);
        }
    },

    _buildDom() {
        const css = document.createElement('style');
        css.textContent = `
            #craft-panel { position: fixed; left: 0; top: 0; right: 0; bottom: 0; z-index: 40; display: none; overflow: auto;
                background: rgba(8,12,16,.97); color: #e8eef4; font-family: sans-serif; touch-action: pan-y; }
            .cr-box { max-width: 900px; margin: 0 auto; padding: 10px 14px 20px; }
            .cr-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
            .cr-head h2 { margin: 0; font-size: 18px; }
            .cr-hbtns { display: flex; gap: 8px; }
            .cr-btn { width: 40px; height: 40px; font-size: 22px; line-height: 1; border-radius: 10px; border: 2px solid rgba(255,255,255,.4);
                background: rgba(255,255,255,.08); color: #fff; touch-action: manipulation; cursor: pointer; }
            .cr-btn svg { width: 24px; height: 24px; vertical-align: middle; }
            .cr-sub { color: #9fb0c0; font-size: 13px; margin: 0 0 10px; }
            .cr-row { display: flex; align-items: center; gap: 10px; padding: 6px 10px; margin-bottom: 6px; border-radius: 8px;
                background: rgba(255,255,255,.07); font-size: 14px; }
            .cr-row b { margin-left: auto; }
            .cr-ic svg { width: 28px; height: 28px; display: block; }
            .cr-empty { margin-top: 16px; padding: 16px; border: 2px dashed #4b5966; border-radius: 10px; color: #9fb0c0; font-size: 13px; text-align: center; }
        `;
        document.head.appendChild(css);

        const panel = document.createElement('div');
        panel.id = 'craft-panel';
        panel.innerHTML = '<div class="cr-box"><div class="cr-head"><h2>Crafting</h2><div class="cr-hbtns">' +
            '<button class="cr-btn cr-bag" aria-label="Ekwipunek"></button><button class="cr-btn cr-x" aria-label="Zamknij">×</button></div></div>' +
            '<p class="cr-sub">Twoje materiały</p><div class="cr-mats"></div>' +
            '<div class="cr-empty">Receptury pojawią się tutaj wkrótce.</div></div>';
        document.body.appendChild(panel);
        panel.querySelector('.cr-bag').innerHTML = Inventory.ICON_BAG;
        panel.querySelector('.cr-bag').addEventListener('click', () => { this.close(); Inventory.open(); });
        panel.querySelector('.cr-x').addEventListener('click', () => this.close());
        this._dom = { panel, mats: panel.querySelector('.cr-mats') };
    }
};
if (typeof module !== 'undefined') module.exports = Crafting;
