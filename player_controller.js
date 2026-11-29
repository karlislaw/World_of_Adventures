class PlayerController {
    constructor(playerGroup, cameraController, domElement) {
        this.playerGroup = playerGroup;
        this.cameraController = cameraController;
        this.domElement = domElement;

        this.moveVector = { x: 0, z: 0 };
        this.speed = 6.0;

        // Stan podawany awatarowi (player.js); kontroler nie wie nic o wyglądzie postaci
        this.state = { speed: 0, maxSpeed: this.speed, slope: 0, grounded: true, groundHeight: null };

        this.touchId = null;
        this.joystickCenter = { x: 0, y: 0 };

        this.joystickZone = document.getElementById('joystick-zone');
        this.joystickKnob = document.getElementById('joystick-knob');

        this.initListeners();
    }

    initListeners() {
        this.joystickZone.addEventListener('touchstart', (e) => {
            if (e.cancelable) e.preventDefault();
            if (this.touchId !== null) return;
            const touch = e.changedTouches[0];
            this.touchId = touch.identifier;
            const rect = this.joystickZone.getBoundingClientRect();
            this.joystickCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
            this.updateJoystick(touch);
        }, { passive: false });

        window.addEventListener('touchmove', (e) => {
            if (this.touchId === null) return;
            for (const touch of e.changedTouches) {
                if (touch.identifier === this.touchId) {
                    this.updateJoystick(touch);
                    break;
                }
            }
        }, { passive: false });

        const release = (e) => {
            for (const touch of e.changedTouches) {
                if (touch.identifier === this.touchId) {
                    this.touchId = null;
                    this.moveVector = { x: 0, z: 0 };
                    this.joystickKnob.style.transform = 'translate(0px, 0px)';
                    break;
                }
            }
        };
        window.addEventListener('touchend', release);
        window.addEventListener('touchcancel', release);
    }

    updateJoystick(touch) {
        const maxRadius = 40;
        let dx = touch.clientX - this.joystickCenter.x;
        let dy = touch.clientY - this.joystickCenter.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist > maxRadius) {
            dx = (dx / dist) * maxRadius;
            dy = (dy / dist) * maxRadius;
        }

        this.joystickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.moveVector.x = dx / maxRadius;
        this.moveVector.z = dy / maxRadius;
    }

    update(delta, getGroundHeightFn) {
        const mag = Math.sqrt(this.moveVector.x ** 2 + this.moveVector.z ** 2);
        let realSpeed = 0, slopeTarget = 0;

        if (mag > 0.12) {
            const azimuth = this.cameraController.azimuth;

            const forwardX = -Math.sin(azimuth);
            const forwardZ = -Math.cos(azimuth);
            const rightX = Math.cos(azimuth);
            const rightZ = -Math.sin(azimuth);

            const inputX = this.moveVector.x;
            const inputZ = -this.moveVector.z;   // góra ekranu = przód

            const moveX = rightX * inputX + forwardX * inputZ;
            const moveZ = rightZ * inputX + forwardZ * inputZ;

            this.playerGroup.position.x += moveX * this.speed * delta;
            this.playerGroup.position.z += moveZ * this.speed * delta;
            realSpeed = Math.min(mag, 1) * this.speed;

            // nachylenie terenu tuż przed postacią (+ = pod górę)
            if (getGroundHeightFn) {
                const p = this.playerGroup.position, L = 1.5;
                slopeTarget = (getGroundHeightFn(p.x + moveX / mag * L, p.z + moveZ / mag * L) -
                               getGroundHeightFn(p.x, p.z)) / L;
            }

            // Płynny obrót postaci w kierunku ruchu (najkrótszą drogą)
            const target = Math.atan2(moveX, moveZ);
            let diff = target - this.playerGroup.rotation.y;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            this.playerGroup.rotation.y += diff * Math.min(1, delta * 12);
        }

        // Wysokość terenu liczona ZAWSZE (także w miejscu), żeby gracz nie wisiał / nie tonął
        if (getGroundHeightFn) {
            const p = this.playerGroup.position;
            const ground = getGroundHeightFn(p.x, p.z);
            const diffY = ground - p.y;
            if (Math.abs(diffY) > 3) p.y = ground;
            else p.y += diffY * (1 - Math.exp(-20 * delta));
        }

        this.state.speed = realSpeed;
        this.state.groundHeight = getGroundHeightFn || null;   // pod dopasowanie stóp do terenu
        this.state.slope += (slopeTarget - this.state.slope) * Math.min(1, delta * 6);
    }
}
