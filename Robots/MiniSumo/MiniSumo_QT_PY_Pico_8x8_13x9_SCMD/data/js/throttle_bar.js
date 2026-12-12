class ThrottleBar {
    constructor(host, height, width, forwardPct, reversePct) {
        this.host = typeof host === "string" ? document.getElementById(host) : host;
        this.height = Number(height) || 316;
        this.width = Number(width) || 22;
        this.forwardPct = ThrottleBar.clampPct(forwardPct);
        this.reversePct = ThrottleBar.clampPct(reversePct);

        if (!this.host) return;

        this.host.classList.add("throttle-bar");
        this.host.style.height = `${this.height}px`;
        this.host.style.width = `${this.width}px`;
        this.host.setAttribute("role", "img");
        this.host.innerHTML =
            '<div class="throttle-bar-half throttle-bar-half-fw">' +
                '<div class="throttle-bar-fill"></div>' +
            "</div>" +
            '<div class="throttle-bar-mid"></div>' +
            '<div class="throttle-bar-half throttle-bar-half-rv">' +
                '<div class="throttle-bar-fill"></div>' +
            "</div>";

        this.fwEl = this.host.querySelector(".throttle-bar-half-fw .throttle-bar-fill");
        this.rvEl = this.host.querySelector(".throttle-bar-half-rv .throttle-bar-fill");
        this.render();
    }

    static clampPct(value) {
        const n = Number(value);
        if (!Number.isFinite(n) || n <= 0) return 0;
        if (n > 100) return 100;
        return n;
    }

    setPercents(forwardPct, reversePct) {
        this.forwardPct = ThrottleBar.clampPct(forwardPct);
        this.reversePct = ThrottleBar.clampPct(reversePct);
        this.render();
    }

    setFromSigned(percent) {
        const n = Number(percent);
        if (!Number.isFinite(n) || n === 0) this.setPercents(0, 0);
        else if (n > 0) this.setPercents(n, 0);
        else this.setPercents(0, -n);
    }

    render() {
        if (this.fwEl) this.fwEl.style.height = `${this.forwardPct}%`;
        if (this.rvEl) this.rvEl.style.height = `${this.reversePct}%`;
    }
}
