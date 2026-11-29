// Globalne pole wysokości zbudowane z kafelków MapTiler terrain-rgb (Web Mercator).
// Używane zarówno w głównym wątku (wysokość gracza), jak i w workerze (generowanie chunków).
// Współrzędne świata: x = wschód [m], z = południe [m], (0,0) = punkt startowy GPS.
// Wysokość zwracana jest względem wysokości punktu startowego (start = y 0).
class HeightField {
    constructor(lat0, lon0, zoom = 14) {
        this.lat0 = lat0;
        this.lon0 = lon0;
        this.zoom = zoom;
        this.n = Math.pow(2, zoom);
        this.mPerLat = 111132.0;
        this.mPerLon = 111320.0 * Math.cos(lat0 * Math.PI / 180);

        this.size = 512;          // rozmiar kafelka w pikselach (ustawiany z pierwszego kafelka)
        this.tiles = new Map();   // klucz liczbowy -> Float32Array wysokości (metry n.p.m.)
        this.base = null;         // wysokość n.p.m. punktu startowego

        this._lastKey = -1;
        this._lastTile = undefined;

        this.originTile = this.worldToTile(0, 0);
    }

    // Ułamki Mercatora (0..1) dla pozycji świata
    _frac(gx, gz) {
        const lat = this.lat0 - gz / this.mPerLat;
        const lon = this.lon0 + gx / this.mPerLon;
        const s = Math.sin(lat * Math.PI / 180);
        return {
            u: (lon + 180) / 360,
            v: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
        };
    }

    worldToTile(gx, gz) {
        const f = this._frac(gx, gz);
        return { tx: Math.floor(f.u * this.n), ty: Math.floor(f.v * this.n) };
    }

    hasTile(tx, ty) {
        return this.tiles.has(tx * 65536 + ty);
    }

    addTile(tx, ty, heights, size) {
        this.size = size;
        this.tiles.set(tx * 65536 + ty, heights);
        this._lastKey = -1;

        // Wysokość bazowa = piksel pod punktem startowym (deterministyczne, niezależne od sąsiadów)
        if (this.base === null && tx === this.originTile.tx && ty === this.originTile.ty) {
            const f = this._frac(0, 0);
            const S = this.n * size;
            this.base = this.raw(Math.floor(f.u * S), Math.floor(f.v * S));
        }
    }

    // Surowa wysokość globalnego piksela (ix, iy)
    raw(ix, iy) {
        const size = this.size;
        const tx = Math.floor(ix / size);
        const ty = Math.floor(iy / size);
        const key = tx * 65536 + ty;
        let tile;
        if (key === this._lastKey) {
            tile = this._lastTile;
        } else {
            tile = this.tiles.get(key);
            this._lastKey = key;
            this._lastTile = tile;
        }
        if (!tile) return this.base !== null ? this.base : 0;
        return tile[(iy - ty * size) * size + (ix - tx * size)];
    }

    // Wysokość n.p.m. (interpolacja bilinearna, szwy między kafelkami są ciągłe)
    sampleAbs(gx, gz) {
        const f = this._frac(gx, gz);
        const S = this.n * this.size;
        const px = f.u * S - 0.5;
        const py = f.v * S - 0.5;
        const x0 = Math.floor(px), y0 = Math.floor(py);
        const wx = px - x0, wy = py - y0;
        const h00 = this.raw(x0, y0), h10 = this.raw(x0 + 1, y0);
        const h01 = this.raw(x0, y0 + 1), h11 = this.raw(x0 + 1, y0 + 1);
        return (h00 * (1 - wx) + h10 * wx) * (1 - wy) + (h01 * (1 - wx) + h11 * wx) * wy;
    }

    // Wysokość względna (start = 0)
    sample(gx, gz) {
        if (this.base === null) return 0;
        return this.sampleAbs(gx, gz) - this.base;
    }
}
