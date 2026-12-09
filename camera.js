class OrbitCameraController {
    constructor(camera, target, domElement, getGroundHeight = null) {
        this.camera = camera;
        this.target = target;
        this.domElement = domElement;
        this.getGroundHeight = getGroundHeight; // opcjonalnie: kamera nie wejdzie pod teren

        this.distance = 14;
        this.minDistance = 4;
        this.maxDistance = 35;

        this.azimuth = 0;
        this.polar = Math.PI / 3;
        this.minPolar = 0.1;
        this.maxPolar = Math.PI / 2 - 0.05;

        this.isDragging = false;
        this.previousTouchPosition = { x: 0, y: 0 };
        this.previousPinchDist = 0;

        this.initListeners();
    }

    initListeners() {
        // Używamy targetTouches: tylko palce, które zaczęły dotyk NA płótnie (nie na joysticku).
        // Dzięki temu joystick lewą ręką i obrót kamery prawą działają jednocześnie.
        this.domElement.addEventListener('touchstart', (e) => {
            this.syncTouches(e.targetTouches);
        }, { passive: false });

        this.domElement.addEventListener('touchmove', (e) => {
            e.preventDefault();
            const tt = e.targetTouches;

            if (tt.length === 1 && this.isDragging) {
                const currentX = tt[0].clientX;
                const currentY = tt[0].clientY;
                const deltaX = currentX - this.previousTouchPosition.x;
                const deltaY = currentY - this.previousTouchPosition.y;

                this.azimuth -= deltaX * 0.005;
                this.polar -= deltaY * 0.005;
                this.polar = Math.max(this.minPolar, Math.min(this.maxPolar, this.polar));

                this.previousTouchPosition = { x: currentX, y: currentY };
            } else if (tt.length === 2) {
                const currentDist = this.getPinchDistance(tt[0], tt[1]);
                const pinchDelta = currentDist - this.previousPinchDist;

                this.distance -= pinchDelta * 0.05;
                this.distance = Math.max(this.minDistance, Math.min(this.maxDistance, this.distance));

                this.previousPinchDist = currentDist;
            }
        }, { passive: false });

        const end = (e) => this.syncTouches(e.targetTouches);
        this.domElement.addEventListener('touchend', end);
        this.domElement.addEventListener('touchcancel', end);
    }

    syncTouches(tt) {
        if (tt.length === 1) {
            this.isDragging = true;
            this.previousTouchPosition = { x: tt[0].clientX, y: tt[0].clientY };
        } else if (tt.length >= 2) {
            this.isDragging = false;
            this.previousPinchDist = this.getPinchDistance(tt[0], tt[1]);
        } else {
            this.isDragging = false;
        }
    }

    getPinchDistance(t1, t2) {
        const dx = t1.clientX - t2.clientX;
        const dy = t1.clientY - t2.clientY;
        return Math.sqrt(dx * dx + dy * dy);
    }

    update() {
        if (!this.target) return;

        const x = this.target.x + this.distance * Math.sin(this.polar) * Math.sin(this.azimuth);
        let y = this.target.y + this.distance * Math.cos(this.polar);
        const z = this.target.z + this.distance * Math.sin(this.polar) * Math.cos(this.azimuth);

        if (this.getGroundHeight) {
            const minY = this.getGroundHeight(x, z) + 1.0;
            if (y < minY) y = minY;
        }

        this.camera.position.set(x, y, z);
        this.camera.lookAt(this.target.x, this.target.y + (this.lookHeight || 1.0), this.target.z);   // lookHeight: wyżej na wierzchowcu (mount.js)
    }
}
