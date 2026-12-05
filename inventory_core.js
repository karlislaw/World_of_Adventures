// =====================================================================
//  INVENTORY CORE - czysta logika plecaka i okienek ekwipunku (bez DOM i THREE).
//  Ten SAM plik działa w grze (inventory.js, podgląd natychmiastowy) i na serwerze (jedyne źródło prawdy),
//  więc obie strony liczą identycznie. Kopia w obu repozytoriach musi być taka sama.
//
//  state  = { grid: [null | {id, count}], equip: { slotId: id | null } }
//  items  = { id: { stack, slots: [slotId, ...] } }   (katalog przedmiotów)
//  Każda operacja zwraca { ok: true } albo { ok: false, reason }, reason: 'full' | 'bad'
// =====================================================================
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const InventoryCore = {

    create(cells, slotIds) {
        const equip = {};
        for (const s of slotIds) equip[s] = null;
        return { grid: new Array(cells).fill(null), equip };
    },

    allowed(items, id, slot) {
        const it = items[id];
        return !!it && it.slots.indexOf(slot) >= 0;
    },

    // Czy jest miejsce na jedną sztukę
    canAdd(state, items, id) {
        const it = items[id];
        if (!it) return false;
        for (const c of state.grid) if (!c || (c.id === id && c.count < it.stack)) return true;
        return false;
    },

    // Dodaje n sztuk (najpierw dokłada do stosów, potem zajmuje puste pola). Zwraca, ile weszło.
    add(state, items, id, n) {
        const it = items[id];
        if (!it) return 0;
        let left = n;
        for (const c of state.grid) {
            if (left > 0 && c && c.id === id && c.count < it.stack) {
                const t = Math.min(left, it.stack - c.count);
                c.count += t; left -= t;
            }
        }
        for (let i = 0; i < state.grid.length && left > 0; i++) {
            if (!state.grid[i]) {
                const t = Math.min(left, it.stack);
                state.grid[i] = { id, count: t }; left -= t;
            }
        }
        return n - left;
    },

    // Przenosi / łączy / zamienia pola siatki a -> b
    moveGrid(state, items, a, b) {
        const g = state.grid;
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= g.length || b >= g.length || a === b) return { ok: false, reason: 'bad' };
        const A = g[a], B = g[b];
        if (!A) return { ok: false, reason: 'bad' };
        if (!B) { g[b] = A; g[a] = null; }
        else if (B.id === A.id) {
            const max = items[A.id].stack, t = Math.min(A.count, max - B.count);
            B.count += t; A.count -= t;
            if (A.count <= 0) g[a] = null;
        } else { g[a] = B; g[b] = A; }
        return { ok: true };
    },

    // Bierze jedną sztukę ze stosu w polu i zakłada. Zajęte okienko: stary przedmiot wraca do siatki.
    equipFromGrid(state, items, i, slot) {
        const g = state.grid;
        if (!Number.isInteger(i) || i < 0 || i >= g.length || !has(state.equip, slot)) return { ok: false, reason: 'bad' };
        const cell = g[i];
        if (!cell || !this.allowed(items, cell.id, slot)) return { ok: false, reason: 'bad' };
        const old = state.equip[slot], id = cell.id;
        if (old && cell.count > 1 && !this.canAdd(state, items, old)) return { ok: false, reason: 'full' };
        cell.count--;
        if (cell.count <= 0) g[i] = null;
        if (old) {
            if (!g[i]) g[i] = { id: old, count: 1 };
            else this.add(state, items, old, 1);
        }
        state.equip[slot] = id;
        return { ok: true };
    },

    // Zdejmuje przedmiot z okienka do siatki (do pola `prefer`, jeśli się da; prefer < 0 = gdziekolwiek)
    unequip(state, items, slot, prefer) {
        if (!has(state.equip, slot)) return { ok: false, reason: 'bad' };
        const id = state.equip[slot];
        if (!id) return { ok: false, reason: 'bad' };
        const it = items[id], g = state.grid;
        const p = Number.isInteger(prefer) && prefer >= 0 && prefer < g.length ? prefer : -1;
        const c = p >= 0 ? g[p] : null;
        if (p >= 0 && !c) g[p] = { id, count: 1 };
        else if (c && c.id === id && c.count < it.stack) c.count++;
        else if (!this.add(state, items, id, 1)) return { ok: false, reason: 'full' };
        state.equip[slot] = null;
        return { ok: true };
    },

    // Zamienia zawartość dwóch okienek (np. prawa ręka <-> lewa ręka), jeśli oba przedmioty pasują
    swapSlots(state, items, sa, sb) {
        if (!has(state.equip, sa) || !has(state.equip, sb) || sa === sb) return { ok: false, reason: 'bad' };
        const a = state.equip[sa], b = state.equip[sb];
        if (!a && !b) return { ok: false, reason: 'bad' };
        if ((a && !this.allowed(items, a, sb)) || (b && !this.allowed(items, b, sa))) return { ok: false, reason: 'bad' };
        state.equip[sb] = a || null; state.equip[sa] = b || null;
        return { ok: true };
    },

    // Zwraca poprawną kopię dowolnego wejścia (np. z bazy): nieznane przedmioty znikają, stosy są przycięte do limitu,
    // przedmioty w okienkach muszą do nich pasować.
    sanitize(raw, items, cells, slotIds) {
        const st = this.create(cells, slotIds);
        if (raw && Array.isArray(raw.grid)) {
            for (let i = 0; i < cells; i++) {
                const c = raw.grid[i];
                if (c && items[c.id] && Number.isInteger(c.count) && c.count > 0) st.grid[i] = { id: c.id, count: Math.min(c.count, items[c.id].stack) };
            }
        }
        if (raw && raw.equip) for (const s of slotIds) {
            const id = raw.equip[s];
            st.equip[s] = id && this.allowed(items, id, s) ? id : null;
        }
        return st;
    }
};
if (typeof module !== 'undefined') module.exports = InventoryCore;
