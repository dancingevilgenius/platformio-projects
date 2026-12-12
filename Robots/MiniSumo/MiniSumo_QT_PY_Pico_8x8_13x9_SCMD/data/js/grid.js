// --- Formatting helpers ---
function pad2(n) { return n.toString().padStart(2, ' '); }
function pad3(n) { return n.toString().padStart(3, ' '); }
function padLatency(ms) { return ms.toFixed(1).padStart(5, ' '); }

// --- Snackbar ---
function showSnackbar(message, type = "success") {
    const container = document.getElementById("snackbar-container");
    const bar = document.createElement("div");
    bar.className = "snackbar";

    if (type === "success") bar.classList.add("snackbar-success");
    if (type === "warning") bar.classList.add("snackbar-warning");
    if (type === "error")   bar.classList.add("snackbar-error");

    bar.textContent = message;

    bar.addEventListener("click", () => {
        bar.classList.remove("show");
        setTimeout(() => bar.remove(), 300);
    });

    container.appendChild(bar);
    void bar.offsetWidth;
    bar.classList.add("show");

    setTimeout(() => {
        bar.classList.remove("show");
        setTimeout(() => bar.remove(), 300);
    }, 6000);
}

// --- WebSocket globals ---
let socket = null;
let reconnectTimer = null;
let lastPingTime = 0;

let frameCount = 0;
let lastFPSUpdate = performance.now();

let cells = [];
let sensorView = "both";

function rowOfCell(index) {
    return Math.floor(index / 8);
}

function isRowEnabled(row) {
    if (sensorView === "edge") return row === 6 || row === 7;
    if (sensorView === "opponent") return row <= 4;
    return true;
}

function triggeredColor(index) {
    const row = rowOfCell(index);
    if (row === 7) return 0xFF0000;
    if (row === 6) return 0xFFFF00;
    return 0x00FF00;
}

function applySensorView(view, notifyServer) {
    sensorView = view;
    for (let i = 0; i < cells.length; i++) {
        if (!isRowEnabled(rowOfCell(i))) updateCellColor(i, 0);
    }
    if (notifyServer) sendCommand("SENSORS:" + view);
}

// --- WebSocket connection ---
function connectWebSocket() {
    const host = window.location.hostname;
    socket = new WebSocket(`ws://${host}/ws`);
    socket.binaryType = "arraybuffer";

    socket.onopen = () => {
        socket.send("UA:" + navigator.userAgent);
        lastPingTime = performance.now();
        socket.send("PING");
        if (reconnectTimer) clearTimeout(reconnectTimer);
    };

    socket.onclose = () => {
        reconnectTimer = setTimeout(connectWebSocket, 500);
    };

    socket.onerror = () => socket.close();

    socket.onmessage = (event) => {

        // --- TEXT MESSAGES ---
        if (typeof event.data === "string") {

            // FIXED: Accept "PONG" or "PONG:<id>"
            if (event.data.startsWith("PONG")) {
                const latency = performance.now() - lastPingTime;
                document.getElementById("lat").textContent = padLatency(latency);
                return;
            }

            // SNACK messages
            if (event.data === "CALIBRATE_DRIVE_DONE") {
                resetCalibrateSelect();
                showSnackbar("Motor test complete", "success");
                return;
            }

            if (event.data.startsWith("MODE:")) {
                const mode = event.data.substring(5);
                const modeSelect = document.getElementById("modeSelect");
                if (modeSelect) {
                    beginApplyingSettings();
                    modeSelect.value = isBitmaskMode(mode) ? "1" : "0";
                    const pkt = (modeSelect.value === "0") ? 256 : 8;
                    document.getElementById("pkt").textContent = pad3(pkt);
                }
                return;
            }

            if (event.data.startsWith("SENSORS:")) {
                const view = event.data.substring(8);
                const sensorSelect = document.getElementById("sensorSelect");
                if (sensorSelect && (view === "both" || view === "edge" || view === "opponent")) {
                    sensorSelect.value = view;
                    applySensorView(view, false);
                }
                return;
            }

            if (event.data.startsWith("EDGE_MIN:")) {
                const parts = event.data.substring(9).split(",");
                setEdgeMinSelect("redMinSelect", parts[0]);
                setEdgeMinSelect("yellowMinSelect", parts[1]);
                if (parts.length > 2) setEdgeMinSelect("opponentMaxSelect", parts[2]);
                return;
            }

            if (event.data.startsWith("HYSTERESIS_MM:")) {
                const hysteresisSelect = document.getElementById("hysteresisSelect");
                const mm = event.data.substring(14);
                if (hysteresisSelect && [...hysteresisSelect.options].some((opt) => opt.value === mm)) {
                    hysteresisSelect.value = mm;
                }
                return;
            }

            if (event.data.startsWith("SNACK:")) {
                const parts = event.data.split(":");
                const type = parts[1];
                const msg  = parts.slice(2).join(":");
                showSnackbar(msg, type);
                return;
            }

            return;
        }

        // --- BINARY FRAMES ---
        const buf = event.data;

        // DO NOT update PKT here — PKT is UI-driven
        // document.getElementById("pkt").textContent = pad3(buf.byteLength);

        frameCount++;
        updateFPS();   // backend FPS measurement

        // 256-byte RGB frame
        if (buf.byteLength === 256) {
            const view = new DataView(buf);
            for (let i = 0; i < 64; i++) {
                const rgb = view.getUint32(i * 4, true);
                updateCellColor(i, rgb);
            }
        }

        // 8-byte bitmask frame
        else if (buf.byteLength === 8) {
            const view = new DataView(buf);
            const bits = view.getBigUint64(0, true);

            for (let i = 0; i < 64; i++) {
                const on = ((bits >> BigInt(i)) & 1n) === 1n;
                updateCellColor(i, on ? triggeredColor(i) : 0);
            }
        }
    };
}

// --- Periodic PING ---
setInterval(() => {
    if (socket && socket.readyState === WebSocket.OPEN) {
        lastPingTime = performance.now();
        socket.send("PING");
    }
}, 2000);

// --- Backend FPS measurement ---
function updateFPS() {
    const now = performance.now();
    const elapsed = now - lastFPSUpdate;

    if (elapsed >= 1000) {
        const fps = Math.round((frameCount / elapsed) * 1000);
        document.getElementById("fps").textContent = pad2(fps);
        frameCount = 0;
        lastFPSUpdate = now;
    }
}

// --- Update grid cell color ---
function updateCellColor(index, rgb) {
    const cell = cells[index];
    if (!cell) return;

    if (!isRowEnabled(rowOfCell(index))) {
        cell.classList.add("is-filtered");
        cell.style.background = "#1a1a1a";
        return;
    }

    cell.classList.remove("is-filtered");

    if (rgb === 0) {
        cell.style.background = "#444"; // lighter inactive color
        return;
    }

    let r = (rgb >> 16) & 0xFF;
    let g = (rgb >> 8) & 0xFF;
    let b = rgb & 0xFF;

    cell.style.background = `rgb(${r},${g},${b})`;
}

// --- Send WS command ---
function fillCmSelect(select, minCm, maxCm, selectedCm) {
    select.innerHTML = "";
    for (let cm = minCm; cm <= maxCm; cm++) {
        const opt = document.createElement("option");
        opt.value = cm + " cm";
        opt.textContent = cm + " cm";
        if (cm === selectedCm) opt.selected = true;
        select.appendChild(opt);
    }
}

function setEdgeMinSelect(id, cm) {
    const select = document.getElementById(id);
    if (!select) return;
    const value = String(cm).replace(" cm", "") + " cm";
    if ([...select.options].some((opt) => opt.value === value)) {
        select.value = value;
    }
}

let applyingSettings = false;
let applyingSettingsTimer = 0;

function isBitmaskMode(mode) {
    const m = String(mode || "").trim().toLowerCase();
    return m === "1" || m === "bit" || m.startsWith("bit");
}

function beginApplyingSettings() {
    applyingSettings = true;
    if (applyingSettingsTimer) clearTimeout(applyingSettingsTimer);
    applyingSettingsTimer = setTimeout(() => {
        applyingSettings = false;
        applyingSettingsTimer = 0;
    }, 750);
}

function postSetting(fields) {
    fetch("/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(fields)
    }).catch(() => showSnackbar("Could not save settings", "error"));
}

function applyLoadedSettings(data) {
    beginApplyingSettings();
    const modeSelect = document.getElementById("modeSelect");
    const sensorSelect = document.getElementById("sensorSelect");
    if (modeSelect && data.mode) {
        modeSelect.value = isBitmaskMode(data.mode) ? "1" : "0";
        const pkt = (modeSelect.value === "0") ? 256 : 8;
        document.getElementById("pkt").textContent = pad3(pkt);
    }
    if (sensorSelect && (data.sensors === "both" || data.sensors === "edge" || data.sensors === "opponent")) {
        sensorSelect.value = data.sensors;
        applySensorView(data.sensors, false);
    }
    if (data.edgeRedMinCm != null) setEdgeMinSelect("redMinSelect", data.edgeRedMinCm);
    if (data.edgeYellowMinCm != null) setEdgeMinSelect("yellowMinSelect", data.edgeYellowMinCm);
    if (data.opponentMaxCm != null) setEdgeMinSelect("opponentMaxSelect", data.opponentMaxCm);
    const hysteresisSelect = document.getElementById("hysteresisSelect");
    if (hysteresisSelect && data.hysteresisMm != null) {
        const mm = String(data.hysteresisMm);
        if ([...hysteresisSelect.options].some((opt) => opt.value === mm)) {
            hysteresisSelect.value = mm;
        }
    }
    const powerSelect = document.getElementById("powerSelect");
    if (powerSelect && data.powerPercent != null) {
        powerSelect.value = String(data.powerPercent);
    }
}

function loadSettings() {
    fetch("/settings")
        .then((res) => res.json())
        .then(applyLoadedSettings)
        .catch(() => {});
}

function sendCommand(cmd) {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(cmd);
    }
}

function runHealthChecks() {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send("HEALTHCHECK");
    } else {
        showSnackbar("WebSocket not connected", "warning");
    }
}

let mainThrottleLeft = null;
let mainThrottleRight = null;
let settingsThrottleLeft = null;
let settingsThrottleRight = null;
let motorTestRunning = false;
let motorTestReversed = false;
let motorTestReverseTimer = null;
const MOTOR_TEST_PHASE_MS = 3000;

function motorTestPercents(choice, powerPercent) {
    const power = Number(powerPercent) || 0;
    const half = Math.round(power / 2);
    if (choice === "driveLeft") return { left: power, right: 0 };
    if (choice === "driveRight") return { left: 0, right: power };
    if (choice === "driveBoth") return { left: power, right: power };
    if (choice === "fwRightTurn") return { left: power, right: half };
    if (choice === "fwLeftTurn") return { left: half, right: power };
    return { left: 0, right: 0 };
}

function applyMotorTestThrottles(choice, powerPercent, reverse) {
    const cmd = motorTestPercents(choice, powerPercent);
    const sign = reverse ? -1 : 1;
    if (mainThrottleLeft) mainThrottleLeft.setFromSigned(sign * cmd.left);
    if (mainThrottleRight) mainThrottleRight.setFromSigned(sign * cmd.right);
    if (settingsThrottleLeft) settingsThrottleLeft.setFromSigned(sign * cmd.left);
    if (settingsThrottleRight) settingsThrottleRight.setFromSigned(sign * cmd.right);
}

function clearMotorTestThrottles() {
    if (mainThrottleLeft) mainThrottleLeft.setPercents(0, 0);
    if (mainThrottleRight) mainThrottleRight.setPercents(0, 0);
    if (settingsThrottleLeft) settingsThrottleLeft.setPercents(0, 0);
    if (settingsThrottleRight) settingsThrottleRight.setPercents(0, 0);
}

function createThrottleBars() {
    mainThrottleLeft = new ThrottleBar("mainThrottleLeft", 316, 22, 0, 0);
    mainThrottleRight = new ThrottleBar("mainThrottleRight", 316, 22, 0, 0);
    settingsThrottleLeft = new ThrottleBar("settingsThrottleLeft", 180, 28, 0, 0);
    settingsThrottleRight = new ThrottleBar("settingsThrottleRight", 180, 28, 0, 0);
}

function resetCalibrateSelect() {
    const sel = document.getElementById("calibrateSelect");
    if (!sel) return;
    if (motorTestReverseTimer) {
        clearTimeout(motorTestReverseTimer);
        motorTestReverseTimer = null;
    }
    sel.disabled = false;
    sel.value = "";
    motorTestRunning = false;
    motorTestReversed = false;
    clearMotorTestThrottles();
}

function runCalibrateChoice() {
    const sel = document.getElementById("calibrateSelect");
    if (!sel) return;
    const choice = sel.value;
    if (!choice) {
        clearMotorTestThrottles();
        return;
    }

    const actions = {
        driveLeft: "calibrateDriveLeft",
        driveRight: "calibrateDriveRight",
        driveBoth: "calibrateDriveBoth",
        fwRightTurn: "calibrateFwRightTurn",
        fwLeftTurn: "calibrateFwLeftTurn"
    };
    const action = actions[choice];
    if (!action) return;

    const powerSelect = document.getElementById("powerSelect");
    const power = powerSelect ? parseInt(powerSelect.value, 10) : 0;
    motorTestRunning = true;
    motorTestReversed = false;
    applyMotorTestThrottles(choice, power, false);
    sel.disabled = true;
    sendAction(action);
    if (motorTestReverseTimer) clearTimeout(motorTestReverseTimer);
    motorTestReverseTimer = setTimeout(() => {
        motorTestReverseTimer = null;
        if (!motorTestRunning) return;
        motorTestReversed = true;
        const livePower = document.getElementById("powerSelect");
        applyMotorTestThrottles(choice, livePower ? parseInt(livePower.value, 10) : power, true);
    }, MOTOR_TEST_PHASE_MS);
    setTimeout(() => {
        if (sel.disabled) resetCalibrateSelect();
    }, 7000);
}

function sendAction(action, extra) {
    const body = Object.assign({ action: action }, extra || {});
    fetch("/controller", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    }).catch(() => showSnackbar("Could not reach the robot", "error"));
}

let countdownTimer = null;

function resetMatchButtons() {
    const countdown = document.getElementById("countdown");
    document.getElementById("btnStart").disabled = false;
    document.getElementById("btnStop").disabled = true;
    countdown.hidden = true;
    countdown.textContent = "";
}

function beginCountdown() {
    const countdown = document.getElementById("countdown");
    const stopBtn = document.getElementById("btnStop");
    if (countdownTimer) clearInterval(countdownTimer);

    document.getElementById("btnStart").disabled = true;
    stopBtn.disabled = false;
    const sideInput = document.querySelector('input[name="startingSide"]:checked');
    sendAction("start", { startingSide: sideInput ? sideInput.value : "center" });

    let remaining = 5;
    countdown.hidden = false;
    countdown.textContent = String(remaining);

    countdownTimer = setInterval(() => {
        remaining -= 1;
        countdown.textContent = String(remaining);
        if (remaining <= 0) {
            clearInterval(countdownTimer);
            countdownTimer = null;
            countdown.hidden = true;
        }
    }, 1000);
}

function stopMatch() {
    if (countdownTimer) {
        clearInterval(countdownTimer);
        countdownTimer = null;
    }
    sendAction("stop");
    resetMatchButtons();
}

// --- UI Controls (RUN / FPS / MODE) ---
function setupControls() {
    const btnRun = document.getElementById("btnRun");
    const fpsSlider = document.getElementById("fpsSlider");
    const modeSelect = document.getElementById("modeSelect");
    const sensorSelect = document.getElementById("sensorSelect");
    const redMinSelect = document.getElementById("redMinSelect");
    const yellowMinSelect = document.getElementById("yellowMinSelect");
    const opponentMaxSelect = document.getElementById("opponentMaxSelect");

    fillCmSelect(redMinSelect, 10, 20, 16);
    fillCmSelect(yellowMinSelect, 15, 30, 20);
    fillCmSelect(opponentMaxSelect, 15, 75, 57);

    let running = true;

    btnRun.onclick = () => {
        running = !running;
        btnRun.textContent = running ? "Pause" : "Resume";
        sendCommand("RUN:" + (running ? "1" : "0"));
    };

    const fpsSliderValue = document.getElementById("fpsSliderValue");
    const showFpsValue = () => {
        if (fpsSliderValue) fpsSliderValue.textContent = fpsSlider.value;
    };
    showFpsValue();
    fpsSlider.oninput = () => {
        showFpsValue();
        sendCommand("FPS:" + fpsSlider.value);
    };

    // Mode dropdown updates PKT + backend
    modeSelect.onchange = () => {
        if (applyingSettings) return;
        const pkt = (modeSelect.value === "0") ? 256 : 8;
        document.getElementById("pkt").textContent = pad3(pkt);
        postSetting({ mode: modeSelect.value === "1" ? "bitmask" : "full" });
    };

    sensorSelect.onchange = () => {
        if (applyingSettings) return;
        applySensorView(sensorSelect.value, false);
        postSetting({ sensors: sensorSelect.value });
    };

    redMinSelect.onchange = () => {
        if (applyingSettings) return;
        postSetting({ edgeRedMinCm: parseInt(redMinSelect.value, 10) });
    };
    yellowMinSelect.onchange = () => {
        if (applyingSettings) return;
        postSetting({ edgeYellowMinCm: parseInt(yellowMinSelect.value, 10) });
    };
    opponentMaxSelect.onchange = () => {
        if (applyingSettings) return;
        postSetting({ opponentMaxCm: parseInt(opponentMaxSelect.value, 10) });
    };
    const hysteresisSelect = document.getElementById("hysteresisSelect");
    hysteresisSelect.onchange = () => {
        if (applyingSettings) return;
        postSetting({ hysteresisMm: parseInt(hysteresisSelect.value, 10) });
    };
    const powerSelect = document.getElementById("powerSelect");
    powerSelect.onchange = () => {
        if (applyingSettings) return;
        const power = parseInt(powerSelect.value, 10);
        postSetting({ powerPercent: power });
        const sel = document.getElementById("calibrateSelect");
        if (motorTestRunning && sel && sel.value) {
            applyMotorTestThrottles(sel.value, power, motorTestReversed);
        }
    };

    loadSettings();
}

// --- Mode dropdown (Grid <-> DPad) ---
document.addEventListener("DOMContentLoaded", () => {
    cells = Array.from(document.querySelectorAll(".grid-cell"));

    createThrottleBars();
    setupControls();
    connectWebSocket();

    const dropdown = document.getElementById("modeDropdown");
    if (dropdown) {
        dropdown.onchange = () => {
            if (dropdown.value === "dpad") {
                window.location = "/index_dpad.html";
            }
        };
    }

    const settingsPopup = document.getElementById("settingsPopup");
    const tabSensors = document.getElementById("settingsTabSensors");
    const tabMotors = document.getElementById("settingsTabMotors");
    const panelSensors = document.getElementById("settingsPanelSensors");
    const panelMotors = document.getElementById("settingsPanelMotors");
    const showSettingsTab = (tab) => {
        const sensors = tab !== "motors";
        tabSensors.classList.toggle("is-active", sensors);
        tabMotors.classList.toggle("is-active", !sensors);
        tabSensors.setAttribute("aria-selected", sensors ? "true" : "false");
        tabMotors.setAttribute("aria-selected", sensors ? "false" : "true");
        panelSensors.hidden = !sensors;
        panelMotors.hidden = sensors;
    };
    const openSettings = () => {
        showSettingsTab("sensors");
        settingsPopup.hidden = false;
    };
    const closeSettings = () => { settingsPopup.hidden = true; };
    document.getElementById("settingsBtn").onclick = openSettings;
    tabSensors.onclick = () => showSettingsTab("sensors");
    tabMotors.onclick = () => showSettingsTab("motors");
    document.getElementById("settingsArrow").onclick = closeSettings;
    document.getElementById("healthCheckBtn").onclick = runHealthChecks;
    document.getElementById("calibrateSelect").onchange = runCalibrateChoice;
    document.getElementById("btnStart").onclick = beginCountdown;
    document.getElementById("btnStop").onclick = stopMatch;

    // Initialize PKT display on load
    const modeSelect = document.getElementById("modeSelect");
    const pkt = (modeSelect.value === "0") ? 256 : 8;
    document.getElementById("pkt").textContent = pad3(pkt);

    window.addEventListener("pageshow", loadSettings);
});
