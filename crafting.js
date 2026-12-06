// =====================================================================
//  Crafting: menu wytwarzania przedmiotów (włócznia, siekiera, kilof, łuk)
//
//  - otwiera go młotek pod plecakiem lub młotek obok "×" w ekwipunku,
//  - w tym menu przycisk plecaka (obok "×") wraca do ekwipunku,
//  - świat nie jest rysowany, gdy menu jest otwarte (Crafting.isOpen),
//  - receptury: InventoryCore.recipes (wspólne z serwerem), lista z przyciskiem "Wytwórz".
// =====================================================================
const Crafting = {
    isOpen: false,

    // Receptury są wspólne z serwerem: InventoryCore.recipes (inventory_core.js); tu tylko ich wyświetlanie.
    // Nowy przedmiot do wytworzenia: dopisz recepturę w inventory_core.js (w grze i na serwerze) oraz przedmiot w inventory.js i items.js.
    get recipes() { return Object.keys(InventoryCore.recipes).map((id) => Object.assign({ id }, InventoryCore.recipes[id])); },

    init() {
        this._buildDom();
    },

    open() {
        if (this.isOpen) return;
        if (typeof Inventory !== 'undefined' && Inventory.isOpen) Inventory.close();
        this.isOpen = true;
        this._dom.panel.style.display = 'block';
        this._render();
    },

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this._dom.panel.style.display = 'none';
    },

    // Materiały gracza (tylko z siatki plecaka - to z niej zużywają się receptury) i lista receptur
    _render() {
        const el = this._dom.mats;
        el.innerHTML = '';
        for (const id of ['stick', 'fibre', 'stone', 'pelt']) {
            const it = Inventory.items[id];
            if (!it) continue;
            const row = document.createElement('div');
            row.className = 'cr-row';
            row.innerHTML = '<span class="cr-ic">' + it.icon + '</span><span>' + it.name + '</span><b>' + InventoryCore.gridCount(Inventory, id) + '</b>';
            el.appendChild(row);
        }
        const list = this._dom.list;
        list.innerHTML = '';
        for (const r of this.recipes) {
            const out = Inventory.items[r.out.id];
            if (!out) continue;
            let ok = true, need = '';
            for (const id of Object.keys(r.in)) {
                const have = InventoryCore.gridCount(Inventory, id), enough = have >= r.in[id];
                if (!enough) ok = false;
                need += '<span class="cr-need' + (enough ? '' : ' lack') + '">' + Inventory.items[id].name + ' ' + have + '/' + r.in[id] + '</span>';
            }
            const row = document.createElement('div');
            row.className = 'cr-recipe';
            row.innerHTML = '<span class="cr-ic big">' + out.icon + '</span><div class="cr-info"><b>' + out.name + '</b><div class="cr-desc">' + out.desc + '</div><div class="cr-needs">' + need + '</div></div>';
            const btn = document.createElement('button');
            btn.className = 'cr-make'; btn.textContent = 'Wytwórz'; btn.disabled = !ok;
            btn.addEventListener('click', () => { Inventory.craft(r.id); this._render(); });
            row.appendChild(btn);
            list.appendChild(row);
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
            .cr-recipe { display: flex; align-items: center; gap: 10px; padding: 10px; margin-bottom: 8px; border-radius: 10px; background: rgba(255,255,255,.07); }
            .cr-ic.big svg { width: 44px; height: 44px; }
            .cr-info { flex: 1; min-width: 0; font-size: 14px; }
            .cr-desc { color: #9fb0c0; font-size: 12px; margin: 2px 0 6px; }
            .cr-need { display: inline-block; margin: 0 6px 4px 0; padding: 2px 8px; border-radius: 10px; background: rgba(120,200,120,.2); font-size: 12px; }
            .cr-need.lack { background: rgba(230,90,70,.28); }
            .cr-make { padding: 10px 12px; border-radius: 10px; border: 2px solid #ffb54a; background: rgba(130,80,20,.85); color: #fff; font-size: 14px; touch-action: manipulation; }
            .cr-make:disabled { opacity: .35; border-color: rgba(255,255,255,.3); background: rgba(255,255,255,.08); }
            .cr-empty { margin-top: 16px; padding: 16px; border: 2px dashed #4b5966; border-radius: 10px; color: #9fb0c0; font-size: 13px; text-align: center; }
        `;
        document.head.appendChild(css);

        const panel = document.createElement('div');
        panel.id = 'craft-panel';
        panel.innerHTML = '<div class="cr-box"><div class="cr-head"><h2>Crafting</h2><div class="cr-hbtns">' +
            '<button class="cr-btn cr-bag" aria-label="Ekwipunek"></button><button class="cr-btn cr-x" aria-label="Zamknij">×</button></div></div>' +
            '<p class="cr-sub">Twoje materiały</p><div class="cr-mats"></div>' +
            '<p class="cr-sub">Receptury</p><div class="cr-list"></div></div>';
        document.body.appendChild(panel);
        panel.querySelector('.cr-bag').innerHTML = Inventory.ICON_BAG;
        panel.querySelector('.cr-bag').addEventListener('click', () => { this.close(); Inventory.open(); });
        panel.querySelector('.cr-x').addEventListener('click', () => this.close());
        this._dom = { panel, mats: panel.querySelector('.cr-mats'), list: panel.querySelector('.cr-list') };
    }
};
if (typeof module !== 'undefined') module.exports = Crafting;
