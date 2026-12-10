// Vision capture harness: headless Chromium + CDP against a tsps dev client.
// Screenshots (Page.captureScreenshot) and short clips (Page.startScreencast,
// assembled with ffmpeg when available). Drives the client through its own
// handles: ?username=&password= auto-login, window.__osrsClient for the camera.
//
// Run: node client/tests/vision-capture.browser.cjs [--url <client URL>]
//   --user visionbot --pass vision1234 --out shot.png [--yaw 1024 --pitch 300]
//   [--clip-secs 5 --clip-fps 10 --clip-out clip.mp4]
//   [--animation-smoothing on|off] [--check-animation-smoothing 1]
//   [--check-mobile-keyboard 1] (use --url with ?mobile=1)
//   [--check-world-map-zoom 1 --world-map-zoom-rounds 3 --world-map-zoom-start-out 0 --world-map-zoom-burst 0 --world-map-pan 0 --world-map-pan-step 15 --world-map-view x,y;x,y] (opens the world map, wheels in/out;
//     samples the zoom drawn and the share of solid-black 8x8 blocks over the map)
//   [--check-modified-stats-drag 1] (desktop login; exercises native stat changes, Alt-drag, reload and reset)
//   [--check-mobile-combat-hud 1] (mobile client in Wilderness; checks rotation and captures each layout)
//   [--check-responsive-gameframe 1] (desktop login, narrow/portrait windows keep the desktop layout)
//   [--check-responsive-mobile-start 1] (phone-emulated login, disable emulation, then repeat resize switches)
//   [--check-npc-specific-effects 1] (Vale Totems developer scene; native ::entvisit, records real received effects)
// VISION_CHROME_FLAGS is an optional JSON array for software rendering in CI.
// --url defaults to this worktree's client (PORT in the root .env, see
// docs/worktrees.md), then http://localhost:3000; VISION_CLIENT_URL overrides.
//
// Notes:
// - Plain `--headless=new` with NO webgpu/swiftshader flags: on modern Chromium
//   extra flags (notably --enable-unsafe-webgpu) actively disable the adapter.
//   Verified with hardware D3D11 on Windows; SwiftShader remains the fallback.
// - Screenshots are file paths by design (MCP tools return text); the agent
//   reads the PNGs back with its file tools for inspection.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const Ws = require("../node_modules/ws");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}

// Ordered browser candidates: explicit path first, then Chrome before Edge on
// each platform (both Chromium; either works). The harness probes each for a
// WebGPU adapter and uses the first that has one — a present binary without
// WebGPU (seen on some installs) is skipped, never fatal.
function findBrowsers() {
  if (process.env.VISION_CHROME_PATH && fs.existsSync(process.env.VISION_CHROME_PATH)) {
    return [process.env.VISION_CHROME_PATH];
  }
  return [
    // Windows.
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    // macOS.
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    // Linux.
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ].filter((p) => { try { return fs.existsSync(p); } catch { return false; } });
}

// Default client URL: explicit --url, then VISION_CLIENT_URL, then this
// worktree's own client port (scripts/wt writes PORT into root .env),
// falling back to the main checkout default (docs/worktrees.md).
function defaultUrl() {
  if (process.env.VISION_CLIENT_URL) return process.env.VISION_CLIENT_URL;
  try {
    const root = path.resolve(__dirname, "..", "..");
    const env = fs.readFileSync(path.join(root, ".env"), "utf8");
    const match = env.match(/^PORT=(\d+)\s*$/m);
    if (match) return `http://localhost:${match[1]}`;
  } catch {}
  return "http://localhost:3000";
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

// Kill only browsers this harness launched, identified by their unique
// --user-data-dir (mkdtemp profile unique to this invocation). Never touches
// other Chrome/Edge processes: the user's own windows keep running, even if
// they spawn tabs mid-capture. (A blanket PID-diff kill used to catch them.)
const PROFILE_MARKER = `vision-cap-${process.pid}-`;

function killOurBrowserProcesses() {
  if (process.platform !== "win32") return;
  try {
    const { execFileSync } = require("node:child_process");
    const out = execFileSync("powershell", ["-NoProfile", "-Command",
      `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${PROFILE_MARKER}*' } | ForEach-Object { $_.ProcessId }`],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15000 });
    for (const line of out.split(/\r?\n/)) {
      const pid = line.trim();
      if (/^\d+$/.test(pid)) {
        try { execFileSync("taskkill", ["/PID", pid, "/T", "/F"], { stdio: "ignore", timeout: 10000 }); } catch {}
      }
    }
  } catch {}
}

function killBrowser(proc) {
  if (proc && proc.pid != null) {
    try {
      if (process.platform === "win32") {
        require("node:child_process").execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"],
          { stdio: "ignore", timeout: 15000 });
      } else {
        try { process.kill(-proc.pid, "SIGKILL"); } catch { try { proc.kill("SIGKILL"); } catch {} }
      }
    } catch {
      try { proc.kill(); } catch {}
    }
  }
  // Sweep any of ours that outlived the tree kill (re-parented children).
  killOurBrowserProcesses();
  if (proc?.visionProfile) {
    try { fs.rmSync(proc.visionProfile, { recursive: true, force: true }); } catch {}
    delete proc.visionProfile;
  }
}

function createCdp(url) {
  const ws = new Ws(url, { maxPayload: 512 * 1024 * 1024 });
  let id = 0;
  const pending = new Map();
  const graphicsErrors = new Set();
  ws.on("message", (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (msg.id != null && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      p(msg);
    } else if (msg.method === "Page.screencastFrame" && ws.onScreencastFrame) {
      ws.onScreencastFrame(msg.params);
    } else if (msg.method === "Runtime.consoleAPICalled" || msg.method === "Log.entryAdded") {
      const message = msg.params.entry?.text ?? msg.params.args?.map(a => a.value ?? a.description ?? "").join(" ") ?? "";
      if (/validation error|invalid.*pipeline|shader.*error|error.*shader|GPUValidationError|Error while parsing WGSL|device lost|context lost/i.test(message)) graphicsErrors.add(message);
    }
  });
  return {
    ws,
    graphicsErrors,
    opened: new Promise((res, rej) => { ws.on("open", res); ws.on("error", rej); }),
    close() { try { ws.close(); } catch {} },
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const myId = ++id;
        pending.set(myId, resolve);
        ws.send(JSON.stringify({ id: myId, method, params }), (err) => {
          if (err) { pending.delete(myId); reject(err); }
        });
        setTimeout(() => {
          if (pending.has(myId)) { pending.delete(myId); reject(new Error(`cdp timeout: ${method}`)); }
        }, 60000);
      });
    },
    async evaluate(expression) {
      // CDP wraps the value twice: { result: { result: { value } } }.
      const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text || JSON.stringify(r.result.exceptionDetails));
      if (r.error) throw new Error(r.error.message || JSON.stringify(r.error));
      return r.result?.result?.value;
    },
  };
}

const CLIENT_JS = `(() => window.osrsClient ?? window.__WEBGPU_RENDERER__?.osrsClient ?? window.__osrsClient ?? null)()`;
// The client holds no plugin references; find one by its descriptor name.
const SMOOTHING_JS = `((pm) => pm.getPlugins().find((p) => pm.getDescriptor(p).name === "Animation Smoothing"))(${CLIENT_JS}.runeLite.pluginManager)`;

// Boots one candidate headless, navigates it to the target URL and probes for
// WebGPU there: navigator.gpu is a secure-context API, so it must be checked
// on the game page (localhost is trustworthy) — on about:blank (opaque
// origin) it is hidden and every browser looks "WebGPU-less".
// Returns { ok, proc, cdp, adapter } on success; cleans up and returns
// { ok: false, reason } otherwise. Adapter label distinguishes hardware from
// SwiftShader.
async function tryBrowser(bin, viewport, budgetMs, targetHref) {
  const debugPort = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE_MARKER));
  const proc = spawn(bin, [
    "--headless=new", "--no-first-run", "--no-default-browser-check",
    "--mute-audio", "--hide-scrollbars",
    ...JSON.parse(process.env.VISION_CHROME_FLAGS || "[]"),
    `--window-size=${viewport[0] | 0},${viewport[1] | 0}`,
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: process.env.VISION_DEBUG ? ["ignore", "ignore", "inherit"] : "ignore", detached: true });
  proc.visionProfile = profile;
  proc.unref();
  let cdp = null;
  const cleanup = () => {
    try { cdp?.close?.(); } catch {}
    killBrowser(proc);
  };
  try {
    const tab = await waitForTab(debugPort, Math.min(Math.max(15000, budgetMs), 30000));
    cdp = createCdp(tab.webSocketDebuggerUrl);
    await cdp.opened;
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    if (arg("check-responsive-mobile-start", "0") === "1") {
      cdp.desktopUserAgent = await cdp.evaluate("navigator.userAgent");
      await cdp.send("Emulation.setUserAgentOverride", {
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
      });
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    }
    if (arg("check-modified-stats-drag", "0") === "1") {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: viewport[0], height: viewport[1], deviceScaleFactor: 2, mobile: false });
    }
    await cdp.send("Page.navigate", { url: targetHref });
    // Probe on the secure page; poll briefly in case the document is mid-load.
    let webgpu = false;
    let attempts = 0;
    const gpuEnd = Date.now() + 30000;
    while (!webgpu && Date.now() < gpuEnd) {
      attempts++;
      try {
        webgpu = await cdp.evaluate(`!!navigator.gpu`);
      } catch (e) {
        webgpu = false;
        if (process.env.VISION_DEBUG) console.log(`[vision] gpu poll #${attempts} threw: ${String(e?.message ?? e).slice(0, 120)}`);
      }
      if (process.env.VISION_DEBUG) console.log(`[vision] gpu poll #${attempts}: ${webgpu}`);
      if (!webgpu) await sleep(1000);
    }
    if (!webgpu) {
      cleanup();
      cdp = null;
      return { ok: false, reason: "no WebGPU adapter on the game page" };
    }
    let adapter = "adapter";
    try {
      adapter = await cdp.evaluate(`(async () => { try {
        const a = await navigator.gpu.requestAdapter();
        if (!a) return "none";
        const i = a.info || {};
        return ("adapter " + (i.vendor || "") + " " + (i.device || a.backend || "")).trim();
      } catch (e) { return "error"; } })()`);
    } catch {}
    return { ok: true, proc, cdp, adapter };
  } catch (error) {
    cleanup();
    cdp = null;
    return { ok: false, reason: String(error?.message ?? error).slice(0, 120) };
  }
}

async function main() {
  const started = Date.now();
  const summary = { ok: false };
  const out = arg("out", null);
  const clipSecs = Number(arg("clip-secs", "0")) || 0;
  const timeoutMs = Number(arg("timeout-ms", "120000"));
  const deadline = Date.now() + timeoutMs;
  const viewport = (arg("viewport", "1280x800") || "1280x800").split("x").map(Number);
  let proc = null;
  let cdp = null;
  try {
    const target = new URL(arg("url", defaultUrl()));
    if (arg("user", null)) {
      target.searchParams.set("username", arg("user"));
      target.searchParams.set("password", arg("pass", ""));
    }
    if (arg("renderer", "webgpu") !== "none") target.searchParams.set("renderer", arg("renderer", "webgpu"));
    summary.url = target.href.replace(/password=[^&]*/, "password=***");

    const candidates = findBrowsers();
    if (candidates.length === 0) throw new Error("no Chromium found (set VISION_CHROME_PATH)");
    // Reap only this invocation's prior browser candidates before probing.
    killOurBrowserProcesses();
    const tried = [];
    for (const bin of candidates) {
      if (Date.now() > deadline) throw new Error("deadline passed before a browser was ready");
      const attempt = await tryBrowser(bin, viewport, Math.min(deadline - Date.now(), 45000), target.href);
      tried.push(`${bin} (${attempt.ok ? attempt.adapter : attempt.reason})`);
      if (!attempt.ok) {
        // Let the failed candidate's GPU process fully tear down before the
        // next launch contends for the adapter.
        await sleep(2500);
        continue;
      }
      proc = attempt.proc;
      cdp = attempt.cdp;
      summary.browser = bin;
      summary.webgpu = attempt.adapter;
      break;
    }
    if (!cdp) throw new Error(`no WebGPU-capable Chromium found. Tried: ${tried.join("; ")}`);
    summary.browserTried = tried;
    // (tryBrowser already enabled Page events and navigated to the target URL.)

    // Wait for frames, then for a logged-in world (or time out with a login-screen shot).
    // Field paths mirror webgpu-smoke's rendererState: stats.frameCount,
    // mapManager.visibleMaps.length, osrsClient.isLoggedIn().
    const needLogin = !!arg("user", null);
    const state = await waitFor(cdp, deadline, async () => {
      try {
        return await cdp.evaluate(`(() => {
          const c = ${CLIENT_JS};
          const r = window.__WEBGPU_RENDERER__ ?? (c && c.renderer) ?? null;
          if (!r) return { present: false };
          return {
            present: true,
            running: r.running === true,
            frames: Number(r.stats && r.stats.frameCount) || 0,
            loggedIn: !!(c && c.isLoggedIn && c.isLoggedIn()),
            // GameState.LOGGED_IN (30): LOADING_GAME (25) still shows the
            // "Loading - please wait." overlay with a black viewport.
            gameState: c && typeof c.gameState === "number" ? c.gameState : -1,
            maps: (r.mapManager && r.mapManager.visibleMaps) ? r.mapManager.visibleMaps.length : 0,
          };
        })()`);
      } catch { return { present: false }; }
    }, (s) => s && s.present && (s.frames > 0) && (!needLogin || (s.loggedIn && s.maps > 0 && s.gameState === 30)));
    summary.client = state;
    await dismissWelcome(cdp);
    if (arg("check-modified-stats-drag", "0") === "1") {
      summary.modifiedStatsDrag = await checkModifiedStatsDrag(cdp, deadline, target.href);
    }
    const smoothing = arg("animation-smoothing", null);
    if (smoothing !== null) {
      await cdp.evaluate(`(async () => {
        const c = ${CLIENT_JS};
        await c.runeLite.pluginManager.setPluginEnabled(${SMOOTHING_JS}, ${smoothing === "on"});
      })()`);
    }
    // --plugin "Name" turns a plugin on (or "A,B" several, in order), and --plugin-config
    // '{"key":value}' sets the last one's config (by its config group), e.g. to capture the
    // Isometric Camera, alone or with "117 HD".
    const pluginName = arg("plugin", null);
    if (pluginName !== null) {
      summary.plugin = await cdp.evaluate(`(async () => {
        const c = ${CLIENT_JS}, pm = c.runeLite.pluginManager;
        const names = ${JSON.stringify(pluginName)}.split(",").map(n => n.trim()).filter(Boolean);
        const plugins = names.map(name => pm.getPlugins().find(p => pm.getDescriptor(p).name === name));
        if (plugins.some(p => !p)) return "no-such-plugin";
        const last = plugins[plugins.length - 1];
        const group = last.constructor.config && last.constructor.config.group;
        const values = ${arg("plugin-config", "{}")};
        for (const [key, value] of Object.entries(values)) c.runeLite.configManager.setConfiguration(group, key, value);
        for (const plugin of plugins) await pm.setPluginEnabled(plugin, true);
        if (${arg("close-modal", "0") === "1"}) c.closeModalInterface?.();
        return { enabled: names, group, values };
      })()`);
      await sleep(1000);
    }


    // Observe the real helper/session while another account interacts through the server.
    if (arg("quest-helper-watch", "0") === "1") {
      await cdp.evaluate(`(() => {
        const c = ${CLIENT_JS}, pm = c.runeLite.pluginManager;
        const p = pm.getPlugins().find(p => pm.getDescriptor(p).name === "Quest Helper");
        const trace = globalThis.__questHelperTrace = { updates: [], interactions: [] };
        const sample = () => {
          const state = p.getState(), snapshot = p.getSnapshot();
          trace.updates.push({ at: performance.now(), session: p.session.currentSession(), status: state.status,
            result: state.result?.status, sequence: state.result?.sequence,
            players: snapshot?.players?.map(p => ({ index: p.index, name: p.name })) });
        };
        p.subscribe(sample); sample();
        c.npcEcs.mutationListeners.add(event => {
          if (event.kind === "interacting") trace.interactions.push({
            at: performance.now(), index: c.npcEcs.getServerId(event.index), target: c.npcEcs.getInteractionIndex(event.index) });
        });
      })()`);
    }

    const yaw = arg("yaw", null), pitch = arg("pitch", null);
    if (yaw !== null || pitch !== null) {
      summary.camera = await cdp.evaluate(`(() => {
        const c = ${CLIENT_JS};
        if (!c || !c.camera) return "no-camera";
        ${yaw !== null ? `c.camera.snapToYaw(${Number(yaw) | 0});` : ""}
        ${pitch !== null ? `c.camera.snapToPitch(${Number(pitch) | 0});` : ""}
        return { yaw: c.camera.yaw | 0, pitch: c.camera.pitch | 0 };
      })()`);
      await sleep(Number(arg("settle-ms", "1500")));
    } else {
      await sleep(Number(arg("settle-ms", "2500")));
    }

    if (arg("check-npc-specific-effects", "0") === "1") {
      summary.npcSpecificEffects = await checkNpcSpecificEffects(cdp, out, deadline);
    }

    const crossFloorPlayer = arg("check-cross-floor-player", null);
    if (crossFloorPlayer) {
      summary.crossFloorPlayer = await cdp.evaluate(`(() => {
        const c = ${CLIENT_JS}, ecs = c.playerEcs;
        const name = ${JSON.stringify(crossFloorPlayer)}.toLowerCase();
        for (const index of ecs.getAllActiveIndices()) {
          if (String(ecs.getName(index)).toLowerCase() === name) {
            return { name: ecs.getName(index), level: ecs.getLevel(index), viewerLevel: ecs.getLevel(ecs.getIndexForServerId(c.controlledPlayerServerId)) };
          }
        }
        return null;
      })()`);
      if (!summary.crossFloorPlayer || summary.crossFloorPlayer.level === summary.crossFloorPlayer.viewerLevel) {
        throw new Error("cross-floor player was not present on a different floor");
      }
    }

    const crossFloorNpcType = arg("check-cross-floor-npc", null);
    if (crossFloorNpcType !== null) {
      summary.crossFloorNpc = await cdp.evaluate(`(() => {
        const c = ${CLIENT_JS}, ecs = c.npcEcs;
        const typeId = ${Number(crossFloorNpcType) | 0};
        const playerIndex = c.playerEcs.getIndexForServerId(c.controlledPlayerServerId);
        const viewer = playerIndex === undefined ? -1 : c.playerEcs.getLevel(playerIndex) | 0;
        const matches = [];
        for (const id of ecs.getServerLinkedEcsIds()) {
          if (!ecs.isActive(id) || !ecs.isLinked(id) || (ecs.getNpcTypeId(id) | 0) !== typeId) continue;
          const level = ecs.getLevel(id) | 0;
          if (level === viewer) continue;
          matches.push({ typeId, level, viewerLevel: viewer, x: ecs.getWorldX(id), y: ecs.getWorldY(id) });
        }
        return matches;
      })()`);
      if (!summary.crossFloorNpc?.length) {
        throw new Error(`cross-floor NPC type ${Number(crossFloorNpcType) | 0} was not present in the client ECS`);
      }
    }

    if (arg("check-mobile-keyboard", "0") === "1") {
      await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
      const point = await cdp.evaluate(`(() => {
        const c = ${CLIENT_JS}, canvas = c.renderer.canvas;
        // Cache rev 241: toplevel_osm:48 runs the chat keyboard toggle (script 2251).
        const button = c.widgetManager.getWidgetByUid((601 << 16) | 48);
        if (!button || c.widgetManager.isEffectivelyHidden(button.uid)) throw new Error("mobile keyboard button is not visible");
        const rect = canvas.getBoundingClientRect();
        return {
          x: rect.left + (button._absX + button.width * button._absScaleX / 2) * rect.width / canvas.width,
          y: rect.top + (button._absY + button.height * button._absScaleY / 2) * rect.height / canvas.height,
        };
      })()`);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(500);
      summary.mobileKeyboard = await cdp.evaluate(`(async () => {
        const c = ${CLIENT_JS}, keyboard = c.mobileChatKeyboard, canvas = c.renderer.canvas;
        const check = (condition, message) => { if (!condition) throw new Error(message); };
        try {
          const input = document.querySelector("input[data-mobile-chat-input]");
          check(input && document.activeElement === input, "the first keyboard tap did not retain mobile chat focus");
          check(c.varManager.getVarcInt(1226) === 1, "the chat script did not keep its keyboard toggle open");
          c.closeMenu();
          check(document.activeElement === input, "menu cleanup dismissed the mobile chat input");
          // The tap focuses first; the clientscript supplies the hint in a later frame.
          await new Promise(requestAnimationFrame);
          keyboard.show("Type a message", 0);
          c.resetMenu();
          check(document.activeElement === input, "menu reset dismissed the mobile chat input");
          await new Promise(resolve => setTimeout(resolve, 500));
          check(document.activeElement === input, "the frame loop dismissed the mobile chat input");
          keyboard.hide();
          check(document.activeElement !== input && !keyboard.isOpen, "explicit hide did not dismiss chat");
          c.closeMenu();
          check(document.activeElement === canvas, "closing a menu did not restore normal canvas focus");
          keyboard.show();
          c.closeMenu();
          check(document.activeElement === input, "reopened chat lost focus");
          return { tap: true, menuClose: true, menuReset: true, laterFrames: true, hide: true, reopen: true };
        } finally {
          keyboard.hide();
        }
      })()`);
    }

    if (arg("check-responsive-gameframe", "0") === "1" || arg("check-responsive-mobile-start", "0") === "1") {
      const mobileStart = arg("check-responsive-mobile-start", "0") === "1";
      const initialRoot = await cdp.evaluate(`(${CLIENT_JS}).widgetManager.rootInterface`);
      const desktopRoot = mobileStart ? 161 : initialRoot;
      if (mobileStart ? initialRoot !== 601 : ![161, 164, 548].includes(initialRoot)) throw new Error("responsive check started on the wrong layout");
      await cdp.evaluate(`(async () => {
        const c = ${CLIENT_JS}, pm = c.runeLite.pluginManager;
        await pm.setPluginEnabled(pm.getPlugins().find(p => pm.getDescriptor(p).name === "Portrait Mode"), true);
        c.widgetManager.setWidgetFlagsByKey((12 << 16) | 13, 0, 0x7fe);
      })()`);
      const nativeChat = () => cdp.evaluate(`(() => {
        const m = (${CLIENT_JS}).widgetManager;
        const bar = m.getWidgetByUid((162 << 16) | 1), messages = m.getWidgetByUid((162 << 16) | 34);
        return { barYMode: bar.yPositionMode, barY: bar._absY, messagesY: messages._absY };
      })()`);
      if (mobileStart) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: true });
        await sleep(600);
        const phoneRoot = await cdp.evaluate(`(${CLIENT_JS}).widgetManager.rootInterface`);
        if (phoneRoot !== 601) throw new Error("phone emulation should still use the mobile layout at a larger size");
        await cdp.send("Emulation.setUserAgentOverride", { userAgent: cdp.desktopUserAgent });
        await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await cdp.send("Emulation.clearDeviceMetricsOverride");
        const root = await waitFor(cdp, deadline, () => cdp.evaluate(`(${CLIENT_JS}).widgetManager.rootInterface`), value => value === desktopRoot);
        if (root !== desktopRoot) throw new Error("disabling device emulation did not restore the desktop UI without reloading");
        await sleep(600);
        const chat = await nativeChat();
        if (chat.barYMode !== 2 || chat.barY <= chat.messagesY) throw new Error("desktop frame retained the mobile chatbox arrangement: " + JSON.stringify(chat));
        summary.mobileStart = { initialRoot, phoneRootAtDesktopSize: phoneRoot, desktopAfterDisablingEmulation: root, chat };
      }
      summary.responsiveGameframe = [];
      // A small desktop window must keep the desktop gameframe (#2471); only phone
      // emulation above changes the layout.
      for (const [width, height, root] of [[667, 375, desktopRoot], [375, 812, desktopRoot], [656, 495, desktopRoot], [1280, 800, desktopRoot]]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
        const layout = await waitFor(cdp, deadline, () => cdp.evaluate(`(() => {
          const c = ${CLIENT_JS}, m = c.widgetManager;
          return { root: m.rootInterface, orbs: m.getContainerUidForGroup(${root === 601 ? 897 : 160}),
            inventory: m.getContainerUidForGroup(149), flags: m.getServerSetFlags({ id: (12 << 16) | 13, childIndex: 0 }) };
        })()`), value => value.root === root && value.orbs !== undefined && value.inventory !== undefined);
        if (layout.root !== root || layout.orbs === undefined || layout.inventory === undefined) throw new Error("responsive layout did not switch: " + JSON.stringify(layout));
        if (layout.flags !== 0x7fe) throw new Error("layout switch lost mounted interface flags");
        await sleep(600);
        const chat = await nativeChat();
        if (chat.barYMode !== (root === 601 ? 0 : 2)) throw new Error("chatbox did not follow the active gameframe: " + JSON.stringify({ root, chat }));
        summary.responsiveGameframe.push({ width, height, ...layout, chat });
        if (out) {
          const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
          const file = out.replace(/\.png$/, "") + "-" + width + "x" + height + ".png";
          fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
          fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
        }
      }
      // A resize can cross back before the server acknowledges the first request.
      for (const width of [667, 1280, 667, 1280]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false });
      }
      await sleep(750);
      const root = await waitFor(cdp, deadline, () => cdp.evaluate(`(${CLIENT_JS}).widgetManager.rootInterface`), value => value === desktopRoot);
      if (root !== desktopRoot) throw new Error("rapid resize left the wrong gameframe active");
    }

    if (arg("check-mobile-combat-hud", "0") === "1") {
      summary.timerPluginSwitch = await cdp.evaluate(`(async () => {
        const c = ${CLIENT_JS}, pm = c.runeLite.pluginManager;
        await pm.setPluginEnabled(pm.getPlugins().find(p => pm.getDescriptor(p).name === "Portrait Mode"), true);
        const timers = pm.getPlugins().filter(p => pm.getDescriptor(p).name === "Timers");
        if (timers.length !== 1 || pm.getPlugins().some(p => /^(Attack|Vengeance|Poison|Freeze|Antifire|Teleblock|Stamina) Timer$/.test(pm.getDescriptor(p).name))) throw new Error("all timers must share one plugin");
        const plugin = timers[0];
        if (new URLSearchParams(location.search).has("timers")) {
          const count = () => document.querySelectorAll(".status-timer-infobox, .vengeance-timer-infobox").length;
          const attackCount = () => document.querySelectorAll(".attack-timer-infobox").length;
          await pm.setPluginEnabled(plugin, false);
          await new Promise(resolve => setTimeout(resolve, 300));
          if (count() !== 0 || attackCount() !== 0) throw new Error("disabled Timers must hide everything even with ?timers");
          if (c.runeLite.configManager.getConfiguration("runelite", "timersplugin") !== "false") throw new Error("timer switch was not saved");
          await pm.setPluginEnabled(plugin, true);
          await new Promise(resolve => setTimeout(resolve, 500));
          if (count() !== 7 || attackCount() !== 1) throw new Error("enabled Timers must preview all seven infoboxes, including combat");
          return { disabledInfoboxes: 0, disabledAttack: 0, enabledInfoboxes: 7, enabledAttack: 1 };
        }
        await pm.setPluginEnabled(plugin, true);
        return { enabled: true };
      })()`);
      summary.mobileCombatHud = [];
      for (const [width, height, dpr] of [[667, 375, 2], [1320, 1340, 1], [1300, 1340, 1], [1300, 864, 1], [1200, 864, 1], [1100, 864, 1], [1000, 864, 1], [900, 864, 1], [864, 864, 1], [800, 864, 1], [375, 812, 2], [1920, 1080, 1], [667, 375, 2]]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: true });
        await cdp.evaluate(`(() => {
          const c = ${CLIENT_JS};
          if (!new URLSearchParams(location.search).has("timers")) { c.varManager.setVarp(7996, 300); c.varManager.setVarp(7997, 1); }
        })()`);
        await sleep(1000);
        const sidebar = await cdp.evaluate(`(async () => {
          const c = ${CLIENT_JS}, portrait = matchMedia("(orientation: portrait)").matches;
          const canvas = () => c.renderer.canvas.getBoundingClientRect();
          const rail = () => document.querySelector(".rl-sidebar-rail").getBoundingClientRect();
          const buttons = [...document.querySelectorAll(".rl-sidebar-rail-button")];
          {
            const panel = c.widgetManager.getWidgetByUid((601 << 16) | 111);
            const buffer = c.renderer.canvas;
            if (panel._absX < 0 || panel._absX + panel._absWidth > buffer.width + 1 || panel._absY + panel._absHeight > buffer.height + 1) throw new Error("mobile inventory clips outside the canvas: " + JSON.stringify({ width: innerWidth, height: innerHeight, canvas: {width: buffer.width, height: buffer.height}, panel: {x: panel._absX, y: panel._absY, w: panel._absWidth, h: panel._absHeight},
              logical: {width: c.widgetManager.canvasWidth, height: c.widgetManager.canvasHeight},
              parents: [19,20].map(id => { const w = c.widgetManager.getWidgetByUid((601 << 16) | id); return {id, x: w.x, width: w.width, rawWidth: w.rawWidth, scrollWidth: w.scrollWidth};}) }));
            for (const id of [50, 111]) {
              const w = c.widgetManager.getWidgetByUid((601 << 16) | id);
              const gap = buffer.height - w._absY - w._absHeight;
              const edge = 2 * buffer.height / c.widgetManager.canvasHeight;
              if (gap < 0 || gap > edge + 1) throw new Error("mobile inventory and tab buttons must stay bottom-aligned: " + JSON.stringify({width: innerWidth, height: innerHeight, id, gap, edge}));
            }
          }
          if (portrait) {
            if (Math.abs(rail().top - canvas().bottom) > 1 || Math.abs(rail().right - canvas().right) > 1) throw new Error("portrait bar must sit below the full-width game");
            if (Math.abs(buttons[buttons.length - 1].getBoundingClientRect().right - rail().right) > 1) throw new Error("portrait buttons must be right-aligned");
            const handedness = document.querySelector(".portrait-handedness-toggle").getBoundingClientRect();
            const inset = parseFloat(getComputedStyle(document.querySelector(".rl-sidebar-rail")).paddingLeft) || 0;
            if (Math.abs(handedness.left - rail().left - inset) > 1) throw new Error("handedness toggle must sit at the far left of the portrait toolbar");
          } else {
            if (Math.abs(rail().left - canvas().right) > 1) throw new Error("landscape bar must return to the right edge");
            if (getComputedStyle(document.querySelector(".portrait-handedness-toggle")).display !== "none") throw new Error("handedness toggle must only show in portrait");
          }
          if (!portrait && innerWidth === 1100 && innerHeight === 864) {
            const pm = c.runeLite.pluginManager, m = c.widgetManager;
            const p = pm.getPlugins().find(p => pm.getDescriptor(p).name === "Portrait Mode");
            const panel = m.getWidgetByUid((601 << 16) | 111), bottomY = panel.y;
            await pm.setPluginEnabled(p, false);
            await new Promise(resolve => setTimeout(resolve, 250));
            if (panel.y === bottomY) throw new Error("disabling Portrait Mode must restore native panel positioning immediately");
            await pm.setPluginEnabled(p, true);
            await new Promise(resolve => setTimeout(resolve, 250));
            if (panel.y !== bottomY) throw new Error("re-enabling Portrait Mode must restore bottom alignment immediately");
          }
          if (portrait) {
            const pm = c.runeLite.pluginManager;
            const plugin = pm.getPlugins().find(p => pm.getDescriptor(p).name === "Portrait Mode");
            await pm.setPluginEnabled(plugin, false);
            await new Promise(resolve => setTimeout(resolve, 200));
            if (rail().width > 40 || Math.abs(rail().left - canvas().right) > 1) throw new Error("disabling portrait must restore the side rail immediately");
            await pm.setPluginEnabled(plugin, true);
            await new Promise(resolve => setTimeout(resolve, 200));
            if (Math.abs(rail().top - canvas().bottom) > 1) throw new Error("re-enabling portrait must restore the bottom rail immediately");
          }
          const width = canvas().width;
          document.querySelector('.rl-sidebar-rail-button[aria-label="Configuration"]').click();
          await new Promise(resolve => setTimeout(resolve, 200));
          const drawer = document.querySelector(".rl-sidebar-panel").getBoundingClientRect();
          if (portrait && (Math.abs(drawer.right - rail().right) > 1 || Math.abs(drawer.bottom - rail().top) > 1 || Math.abs(drawer.top) > 1)) throw new Error("portrait drawer must open from the right above the bar: " + JSON.stringify(drawer));
          if (canvas().width !== width) throw new Error("opening the mobile drawer must not resize the canvas");
          const result = { portrait, rail: { x: rail().x, y: rail().y, width: rail().width, height: rail().height }, drawer: { x: drawer.x, y: drawer.y, width: drawer.width, height: drawer.height } };
          return result;
        })()`);
        if (out && sidebar.portrait) {
          const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
          const file = out.replace(/\.png$/, "") + "-drawer.png";
          fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
          fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
        }
        await cdp.evaluate(`(${CLIENT_JS}).sidebar.select(null)`);
        await sleep(100);
        if (sidebar.portrait) {
          const handedness = () => cdp.evaluate(`(() => {
            const c = ${CLIENT_JS}, m = c.widgetManager, button = document.querySelector(".portrait-handedness-toggle");
            const rect = button.getBoundingClientRect();
            return { left: button.getAttribute("aria-pressed") === "true", visible: rect.width > 0,
              x: rect.x + rect.width / 2, y: rect.y + rect.height / 2,
              mapX: m.getWidgetByUid((601 << 16) | 22)._absX,
              stonesX: m.getWidgetByUid((601 << 16) | 50)._absX,
              inventoryX: m.getWidgetByUid((601 << 16) | 111)._absX,
              stickX: document.querySelector(".touch-joystick")?.getBoundingClientRect().x,
              leftOpacity: button.querySelector('[data-hand="left"]').getAttribute("opacity"),
              rightOpacity: button.querySelector('[data-hand="right"]').getAttribute("opacity"),
              saved: c.runeLite.configManager.getConfiguration("portraitmode", "leftHanded") };
          })()`);
          const tapHandedness = async () => {
            const p = await handedness();
            await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await sleep(300);
          };
          if ((await handedness()).left) await tapHandedness();
          const right = await handedness();
          if (!right.visible || right.leftOpacity !== "0.25" || right.rightOpacity !== "1" || right.mapX >= right.inventoryX) throw new Error("right-handed portrait state is wrong: " + JSON.stringify(right));
          await tapHandedness();
          const left = await handedness();
          if (!left.left || left.saved !== "true" || left.leftOpacity !== "1" || left.rightOpacity !== "0.25" || left.mapX <= left.inventoryX || left.stonesX <= left.inventoryX || (left.stickX !== undefined && left.stickX <= right.stickX)) throw new Error("portrait handedness did not swap immediately: " + JSON.stringify({right, left}));
          if (out) {
            const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
            fs.writeFileSync(out.replace(/\.png$/, "") + "-left-handed.png", Buffer.from(shot.result.data, "base64"));
          }
          const tabState = () => cdp.evaluate(`(() => {
            const c = ${CLIENT_JS}, m = c.widgetManager, canvas = c.renderer.canvas, rect = canvas.getBoundingClientRect();
            const w = id => m.getWidgetByUid((601 << 16) | id);
            const toggle = w(103), rows = w(50), top = w(87), bottom = w(61), arrow = w(110);
            return { height: rows.height, rawWidth: rows.rawWidth, top: top.y, bottom: bottom.y,
              angle: arrow.spriteAngle, sprite: arrow.spriteId, option: toggle.actions[0],
              x: rect.left + (toggle._absX + toggle._absWidth / 2) * rect.width / canvas.width,
              y: rect.top + (toggle._absY + toggle._absHeight / 2) * rect.height / canvas.height };
          })()`);
          const tapToggle = async () => {
            const p = await tabState();
            await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
            await sleep(300);
          };
          if ((await tabState()).rawWidth === 58) await tapToggle();
          const expanded = await tabState();
          if (expanded.height !== 85 || expanded.angle !== 16384 || expanded.option !== "Show Less") throw new Error("portrait expanded toggle is wrong: " + JSON.stringify(expanded));
          await tapToggle();
          const folded = await tabState();
          if (folded.height !== 58 || folded.bottom >= folded.top + 40 || folded.angle !== 16384 || folded.option !== "Show More" || folded.sprite === expanded.sprite) throw new Error("portrait touch toggle did not fold the top row over the bottom: " + JSON.stringify({expanded, folded}));
          if (out) {
            const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
            fs.writeFileSync(out.replace(/\.png$/, "") + "-folded.png", Buffer.from(shot.result.data, "base64"));
          }
          await tapToggle();
          const restored = await tabState();
          if (restored.height !== 85 || restored.bottom <= folded.bottom || restored.sprite !== expanded.sprite) throw new Error("Show More did not restore the portrait rows");
          summary.portraitTabToggle = { expanded, folded, restored };
          await cdp.evaluate(`(async () => {
            const c = ${CLIENT_JS}, pm = c.runeLite.pluginManager;
            const p = pm.getPlugins().find(p => pm.getDescriptor(p).name === "Portrait Mode");
            await pm.setPluginEnabled(p, false);
            await pm.setPluginEnabled(p, true);
          })()`);
          await sleep(300);
          if (!(await handedness()).left) throw new Error("Portrait Mode must restore the saved handedness after re-enabling");
          await tapHandedness();
          const restoredHand = await handedness();
          if (restoredHand.left || restoredHand.mapX !== right.mapX || restoredHand.inventoryX !== right.inventoryX) throw new Error("right-handed portrait positions were not restored");
          summary.portraitHandedness = { right, left, restored: restoredHand };
        }
        if (out) {
          const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
          const file = out.replace(/\.png$/, "") + "-" + width + "x" + height + ".png";
          fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
          fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
        }
        const geometry = await cdp.evaluate(`(() => {
          const c = ${CLIENT_JS}, canvas = c.renderer.canvas, rect = canvas.getBoundingClientRect();
          const widget = (group, child) => {
            const w = c.widgetManager.getWidgetByUid((group << 16) | child);
            return { x: rect.left + w._absX * rect.width / canvas.width, y: rect.top + w._absY * rect.height / canvas.height,
              width: w._absWidth * rect.width / canvas.width, height: w._absHeight * rect.height / canvas.height };
          };
          const pvp = widget(90, 44), chat = widget(601, 49), controls = widget(601, 41);
          const timer = document.querySelector(".poison-timer-infobox")?.getBoundingClientRect();
          if (!timer || !pvp.width) throw new Error("combat HUD is not visible");
          if (timer.left < pvp.x + pvp.width + 2) throw new Error("poison overlaps the Wilderness indicator: " + JSON.stringify({ pvp, timer,
            nodes: [0, 2, 43, 44].map(id => { const w = c.widgetManager.getWidgetByUid((90 << 16) | id); return { id, x: w.x, y: w.y, scrollX: w.scrollX, scrollY: w.scrollY, absX: w._absX, absY: w._absY }; }) }));
          if (pvp.y < Math.max(chat.y + chat.height, controls.y + controls.height)) throw new Error("Wilderness row overlaps chat: " + JSON.stringify({ pvp, chat, controls }));
          if (Math.abs(timer.top - pvp.y) > 2) throw new Error("native and plugin rows do not line up: " + JSON.stringify({ pvp, timer }));
          const previews = [...document.querySelectorAll(".status-timer-infobox, .vengeance-timer-infobox")]
            .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
          if (new URLSearchParams(location.search).has("timers")) {
            if (previews.length !== 7) throw new Error("enabled ?timers preview must show all seven infoboxes");
            let right = pvp.x + pvp.width;
            for (const preview of previews) {
              const box = preview.getBoundingClientRect();
              if (box.left < right + 1 || box.right > rect.right) throw new Error("timer preview row overlaps or clips");
              right = box.right;
            }
            if (document.querySelector(".vengeance-timer-seconds").textContent !== "0") throw new Error("inactive preview must show zero seconds");
          }
          const stick = document.querySelector(".touch-joystick");
          const stickSize = stick ? parseFloat(getComputedStyle(stick).width) : null;
          const scale = Math.max(1, rect.width / c.widgetManager.canvasWidth * 1.25);
          if (Math.abs(timer.width - 28 * scale) > 0.2) throw new Error("timers must follow native mobile gameframe growth");
          if (stickSize !== null && Math.abs(stickSize - (matchMedia("(orientation: portrait)").matches ? 50.4 : 72) * scale) > 0.2) throw new Error("joystick must keep its 40% reduction while following the gameframe scale");
          return { pvp, timer: { x: timer.x, y: timer.y, width: timer.width, height: timer.height }, chat, controls, timerCount: previews.length, stickSize };
        })()`);
        summary.mobileCombatHud.push({ width, height, ...geometry, sidebar });
      }
    }

    if (arg("check-world-map-zoom", "0") === "1") {
      // Opens the world map from its orb, then zooms in and out a step at a time with the wheel,
      // sampling the map between steps: the zoom drawn (it eases between levels) and how much of
      // the map shows as solid black 8x8 blocks (squares with no tile drawn).
      // Where the map was last drawn (canvas pixels), in CSS pixels for the screenshot clip.
      const mapRect = async () => cdp.evaluate(`(() => {
        const c = ${CLIENT_JS}, view = c.worldMap.worldMapViewport, canvas = c.renderer.canvas;
        if (!view || !(view.width > 0) || !(view.height > 0) || !c.widgetManager.getGroup(595)) return null;
        const rect = canvas.getBoundingClientRect();
        const sx = rect.width / canvas.width, sy = rect.height / canvas.height;
        return { x: rect.left + view.x * sx, y: rect.top + view.y * sy, width: view.width * sx, height: view.height * sy };
      })()`);
      // Time every world map tile load (request to reply) and count tiles actually rendered.
      await cdp.evaluate(`(() => {
        const pool = (${CLIENT_JS}).workerPool;
        const log = globalThis.__wmTileLog = [];
        const load = pool.loadWorldMapTile.bind(pool);
        pool.loadWorldMapTile = (input) => {
          const t0 = performance.now();
          return load(input).then((reply) => { log.push({ t0, ms: performance.now() - t0, tile: !!reply?.tile }); return reply; });
        };
        return 0;
      })()`);
      const opened = await cdp.evaluate(`(() => {
        const c = ${CLIENT_JS}, wm = c.widgetManager;
        for (const w of wm.getGroup(160)?.widgetsByUid?.values() ?? []) {
          if (wm.isEffectivelyHidden(w.uid)) continue;
          const ops = Array.from(w.actions ?? w.ops ?? [], (op) => String(op ?? ""));
          // "Floating World Map" (op 2), the windowed map the server opens; not Fullscreen.
          const opIndex = ops.findIndex((op) => /^floating world map$/i.test(op.replace(/<[^>]*>/g, "").trim()));
          if (opIndex < 0) continue;
          c.handleWidgetAction({ widget: w, option: ops[opIndex], opIndex: opIndex + 1, source: "primary" });
          return ops[opIndex];
        }
        return null;
      })()`);
      if (!opened) {
        const orbs = await cdp.evaluate(`(() => {
          const wm = (${CLIENT_JS}).widgetManager;
          return [...(wm.getGroup(160)?.widgetsByUid?.values() ?? [])]
            .map((w) => ({ uid: w.uid, ops: Array.from(w.actions ?? [], (op) => String(op ?? "")) }))
            .filter((w) => w.ops.some((op) => /map/i.test(op)));
        })()`);
        throw new Error("world map orb not found: " + JSON.stringify(orbs));
      }
      // Every square on screen at the target zoom has its own tile, and the zoom has stopped easing.
      const settled = () => cdp.evaluate(`(() => {
        const c = ${CLIENT_JS}, wm = c.worldMap, s = c.worldMapState;
        if ((s.getTargetZoomScale?.() ?? s.getZoomScale()) !== s.getZoomScale() || wm.retainedWorldMapImageIds.size === 0) return false;
        for (const id of wm.retainedWorldMapImageIds) if (!wm.worldMapImageTiles.has(id)) return false;
        return true;
      })()`);
      const waitSettled = async () => {
        const t0 = Date.now();
        for (let i = 0; i < 300 && !(await settled()); i++) await sleep(50);
        if (!(await settled())) {
          // Timed out: name the squares on screen still without a tile.
          (summary.worldMapStuck ??= []).push(await cdp.evaluate(`(() => {
            const wm = (${CLIENT_JS}).worldMap;
            return [...wm.retainedWorldMapImageIds].filter((id) => !wm.worldMapImageTiles.has(id))
              .map((id) => ({ x: (id >>> 8) & 0xff, y: id & 0xff, ppt: (id >>> 18) & 0xf,
                pending: wm.pendingWorldMapImageIds.has(id), failed: wm.failedWorldMapImageIds.has(id) }));
          })()`));
        }
        return Date.now() - t0;
      };
      let rect = null;
      for (let i = 0; i < 80 && !rect; i++) { await sleep(250); rect = await mapRect(); }
      if (!rect) {
        const state = await cdp.evaluate(`(() => {
          const c = ${CLIENT_JS}, wm = c.widgetManager, group = wm.getGroup(595);
          return { root: wm.rootInterface, group: !!group, widgets: group ? group.widgetsByUid.size : 0,
            maps: [...(group?.widgetsByUid?.values() ?? [])].filter((w) => (w.contentType | 0) === 1400)
              .map((w) => ({ uid: w.uid, hidden: wm.isEffectivelyHidden(w.uid), w: w.width, h: w.height })) };
        })()`);
        throw new Error("world map did not open: " + JSON.stringify({ opened, state }));
      }
      const openFillMs = await waitSettled();
      // Sample the middle of the map, away from its frame and the edge arrows.
      const clip = { x: rect.x + rect.width * 0.2, y: rect.y + rect.height * 0.2, width: rect.width * 0.6, height: rect.height * 0.6, scale: 1 };
      const sample = async (label) => {
        const shot = await cdp.send("Page.captureScreenshot", { format: "png", clip });
        if (!shot?.result?.data) throw new Error("world map screenshot failed: " + JSON.stringify(shot).slice(0, 300) + " clip " + JSON.stringify(clip));
        return cdp.evaluate(`(async () => {
          const c = ${CLIENT_JS};
          const bytes = Uint8Array.from(atob(${JSON.stringify(shot.result.data)}), (ch) => ch.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          const canvas = new OffscreenCanvas(image.width, image.height);
          const g = canvas.getContext("2d");
          g.drawImage(image, 0, 0);
          const { data, width, height } = g.getImageData(0, 0, image.width, image.height);
          let blocks = 0, black = 0;
          for (let by = 0; by + 8 <= height; by += 8) for (let bx = 0; bx + 8 <= width; bx += 8) {
            blocks++;
            let solid = true;
            for (let y = by; y < by + 8 && solid; y++) for (let x = bx; x < bx + 8; x++) {
              const o = (y * width + x) * 4;
              if (data[o] > 4 || data[o + 1] > 4 || data[o + 2] > 4) { solid = false; break; }
            }
            if (solid) black++;
          }
          const s = c.worldMapState;
          return { label: ${JSON.stringify(label)}, t: Math.round(performance.now()), zoom: s.getZoomScale(),
            target: s.zoomPercentage, blackBlocks: black, blocks, blackFraction: black / Math.max(1, blocks) };
        })()`);
      };
      const wheel = (deltaY) => cdp.send("Input.dispatchMouseEvent", {
        type: "mouseWheel", x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, deltaX: 0, deltaY,
      });
      // --world-map-zoom-start-out N: wheel out N steps first (each settled; negative zooms in),
      // to test the far or near zoom levels.
      const startOut = Number(arg("world-map-zoom-start-out", "0")) | 0;
      const startFillMs = [];
      for (let i = 0; i < Math.abs(startOut); i++) {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
        await wheel(startOut > 0 ? 120 : -120);
        startFillMs.push(await waitSettled());
      }
      // --world-map-view "x,y;x,y": centre the map on each world coordinate, wait until every
      // square on screen has its tile, save the map as <out>-view-<i>.png and count its pure-black
      // pixels (r, g and b all under 4).
      const views = arg("world-map-view", null);
      if (views) {
        summary.worldMapViews = [];
        let i = 0;
        for (const view of views.split(";")) {
          const [vx, vy] = view.split(",").map(Number);
          await cdp.evaluate(`(() => { const s = (${CLIENT_JS}).worldMapState; s.jumpToSourceCoordInstant(0, ${vx | 0}, ${vy | 0}); return 0; })()`);
          await sleep(200);
          const fillMs = await waitSettled();
          await sleep(300);
          const shot = await cdp.send("Page.captureScreenshot", { format: "png", clip: { ...rect, scale: 1 } });
          const file = out.replace(/\.png$/, "") + `-view-${i++}.png`;
          fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
          const black = await cdp.evaluate(`(async () => {
            const bytes = Uint8Array.from(atob(${JSON.stringify(shot.result.data)}), (ch) => ch.charCodeAt(0));
            const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
            const g = new OffscreenCanvas(image.width, image.height).getContext("2d");
            g.drawImage(image, 0, 0);
            const d = g.getImageData(0, 0, image.width, image.height).data;
            let n = 0;
            for (let p = 0; p < d.length; p += 4) if (d[p] < 4 && d[p + 1] < 4 && d[p + 2] < 4) n++;
            return n;
          })()`);
          summary.worldMapViews.push({ view, file, fillMs, blackPixels: black });
        }
      }

      // --world-map-tile-bench N: render N squares around the view one at a time on the page,
      // with the client's own (fallback) world map renderer, under the CPU profiler.
      const bench = Number(arg("world-map-tile-bench", "0")) | 0;
      if (bench > 0) {
        await cdp.send("Profiler.enable");
        await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
        await cdp.send("Profiler.start");
        summary.worldMapTileBench = await cdp.evaluate(`(async () => {
          const c = ${CLIENT_JS}, wm = c.worldMap, s = c.worldMapState, area = s.currentArea;
          const r = wm.createFallbackRenderer();
          if (${arg("world-map-tile-bench-wait", "0") === "1"} && c.js5) r.options.waitForGroup = (i, a) => c.js5.requestGroup(i, a, true);
          // Time the steps a cold square awaits: ground sprite decode and cache group reads.
          const stepMs = { decode: 0, decodes: 0, geography: 0 };
          const decode = r.decodeWorldMapSprite.bind(r);
          r.decodeWorldMapSprite = async (...args) => {
            const t = performance.now();
            try { return await decode(...args); } finally { stepMs.decode += performance.now() - t; stepMs.decodes++; }
          };
          const cx = (s.displayX >> 6), cy = (s.displayY >> 6);
          const out = { pixelsPerTile: Math.ceil(s.getTargetZoomScale()), times: [] };

          for (let i = 0; i < ${bench}; i++) {
            const x = cx - 8 + (i % 16), y = cy - 1 + Math.floor(i / 16);
            const t0 = performance.now();
            const tile = await r.loadTile(area, x, y, out.pixelsPerTile);
            out.times.push([x, y, Math.round(performance.now() - t0), !!tile]);
          }
          out.stepMs = stepMs;
          // After the renders (their ground groups are local now): the renderer's ground sprite decode against the browser's, pixel for pixel.
          const compare = { sprites: 0, mismatched: 0 };
          for (const id of out.times.map(([x, y]) => (x << 8) | y)) {
            let archive;
            try { archive = r.groundIndex.getArchive(id); } catch { continue; }
            for (const f of archive.files) {
              const ours = await decode(f.data);
              const bytes = new Uint8Array(f.data.byteLength);
              bytes.set(new Uint8Array(f.data.buffer, f.data.byteOffset, f.data.byteLength));
              const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
              const g = new OffscreenCanvas(bmp.width, bmp.height).getContext("2d", { willReadFrequently: true });
              g.drawImage(bmp, 0, 0);
              const px = g.getImageData(0, 0, bmp.width, bmp.height).data;
              compare.sprites++;
              for (let i = 0; i < bmp.width * bmp.height; i++) {
                const want = (px[i * 4] << 16) | (px[i * 4 + 1] << 8) | px[i * 4 + 2];
                if (ours?.[(Math.floor(i / bmp.width)) * 64 + (i % bmp.width)] !== want) { compare.mismatched++; break; }
              }
            }
          }
          out.compare = compare;
          return out;
        })()`);
        const { result } = await cdp.send("Profiler.stop");
        const byId = new Map(result.profile.nodes.map((n) => [n.id, n]));
        const parent = new Map();
        for (const n of result.profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
        const self = new Map(), incl = new Map();
        result.profile.samples.forEach((id, i) => {
          const dt = (result.profile.timeDeltas[i] ?? 0) / 1000;
          const name = (n) => `${n.callFrame.functionName || "(anon)"}:${n.callFrame.lineNumber + 1}`;
          self.set(name(byId.get(id)), (self.get(name(byId.get(id))) ?? 0) + dt);
          const seen = new Set();
          for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
            const k = name(byId.get(cur));
            if (seen.has(k)) continue;
            seen.add(k);
            incl.set(k, (incl.get(k) ?? 0) + dt);
          }
        });
        summary.worldMapTileBenchSelf = [...self].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, v]) => `${Math.round(v)}ms ${k}`);
        summary.worldMapTileBenchIncl = [...incl].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${Math.round(v)}ms ${k}`);
      }

      // --world-map-zoom-burst N: spin the wheel N steps in quickly, then N out, recording frame
      // gaps (requestAnimationFrame) and a CPU profile summarised by self time.
      const burst = Number(arg("world-map-zoom-burst", "0")) | 0;
      if (burst > 0) {
        await cdp.evaluate(`(() => {
          const frames = globalThis.__wmFrames = [];
          const tick = (t) => { frames.push(t); if (!globalThis.__wmFramesStop) requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
          return 0;
        })()`);
        await cdp.send("Profiler.enable");
        await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
        await cdp.send("Profiler.start");
        const start = await cdp.evaluate("performance.now()");
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
        const wheelTimes = [];
        for (const deltaY of [-120, 120]) {
          for (let i = 0; i < burst; i++) {
            wheelTimes.push(`${deltaY < 0 ? "in" : "out"}@${Math.round((await cdp.evaluate("performance.now()")) - start)}`);
            await wheel(deltaY);
            await sleep(40);
          }
          await sleep(2500);
        }
        const { result } = await cdp.send("Profiler.stop");
        const frames = await cdp.evaluate(`(() => { globalThis.__wmFramesStop = true; return globalThis.__wmFrames; })()`);
        const gaps = frames.slice(1).map((t, i) => t - frames[i]);
        const byId = new Map(result.profile.nodes.map((n) => [n.id, n]));
        const self = new Map();
        result.profile.samples.forEach((id, i) => {
          const n = byId.get(id);
          const f = n.callFrame;
          const key = `${f.functionName || "(anonymous)"} ${String(f.url).split("/").pop()}:${f.lineNumber + 1}`;
          self.set(key, (self.get(key) ?? 0) + (result.profile.timeDeltas[i] ?? 0) / 1000);
        });
        // Callers (three frames up) of the hottest functions, by self time.
        const parent = new Map();
        for (const n of result.profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
        const frameName = (n) => `${n.callFrame.functionName || "(anonymous)"} ${String(n.callFrame.url).split("/").pop()}:${n.callFrame.lineNumber + 1}`;
        const callers = new Map();
        result.profile.samples.forEach((id, i) => {
          const chain = [];
          for (let cur = id; cur !== undefined && chain.length < 4; cur = parent.get(cur)) chain.push(frameName(byId.get(cur)));
          const key = chain.join(" <- ");
          callers.set(key, (callers.get(key) ?? 0) + (result.profile.timeDeltas[i] ?? 0) / 1000);
        });
        // Inclusive time of world map functions (a sample counts once per function on its stack).
        const inclusive = new Map();
        result.profile.samples.forEach((id, i) => {
          const seen = new Set();
          for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
            const name = byId.get(cur).callFrame.functionName;
            if (!/worldmap|prune|retain|standin|bestcached|composite|drawnode/i.test(name) || seen.has(name)) continue;
            seen.add(name);
            inclusive.set(name, (inclusive.get(name) ?? 0) + (result.profile.timeDeltas[i] ?? 0) / 1000);
          }
        });
        summary.worldMapZoomBurstInclusive = [...inclusive.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)
          .map(([k, ms]) => `${Math.round(ms)}ms ${k}`);
        summary.worldMapZoomBurstStacks = [...callers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
          .map(([k, ms]) => `${Math.round(ms)}ms ${k}`);
        summary.worldMapZoomBurst = {
          durationMs: Math.round(frames[frames.length - 1] - start),
          frames: frames.length,
          maxFrameGapMs: Math.round(Math.max(0, ...gaps)),
          gapsOver100ms: gaps.map((g, i) => [g, frames[i] - start]).filter(([g]) => g > 100).map(([g, at]) => `${Math.round(g)}ms@${Math.round(at)}`),
          wheelTimes,
          fpsPer500ms: (() => {
            const out = [];
            for (let t = start; t < frames[frames.length - 1]; t += 500) out.push(frames.filter((f) => f >= t && f < t + 500).length * 2);
            return out;
          })(),
          topSelfMs: [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, ms]) => `${Math.round(ms)}ms ${k}`),
        };
      }
      // --world-map-pan N: drag the map (600px or 70% of its width) N times one way, then N times back
      // (--world-map-pan-step px, default 15, every 16ms), counting at each step the on-screen squares
      // still drawn without their own tile.
      const pans = Number(arg("world-map-pan", "0")) | 0;
      if (pans > 0) {
        const missing = () => cdp.evaluate(`(() => {
          const wm = (${CLIENT_JS}).worldMap;
          let n = 0;
          for (const id of wm.retainedWorldMapImageIds) if (!wm.worldMapImageTiles.has(id)) n++;
          return { x: (${CLIENT_JS}).worldMapState.displayX, missing: n, onScreen: wm.retainedWorldMapImageIds.size, cached: wm.worldMapImageTiles.size,
            pending: wm.pendingWorldMapImageIds.size };
        })()`);
        // Off centre: the "You are here" marker over the middle would take the press.
        const cy = rect.y + rect.height * 0.3;
        const span = Math.min(600, rect.width * 0.7);
        const steps = [];
        const startX = await cdp.evaluate(`(${CLIENT_JS}).worldMapState.displayX`);
        for (const dir of [-1, 1]) {
          for (let pan = 0; pan < pans; pan++) {
            // Hover, press and hold a moment first: the client reads input once per 20ms cycle.
            const cx = rect.x + rect.width * (dir < 0 ? 0.85 : 0.15);
            await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cx, y: cy });
            await sleep(120);
            await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: cx, y: cy, button: "left", buttons: 1, clickCount: 1 });
            await sleep(120);
            const stepPx = Math.max(1, Number(arg("world-map-pan-step", "15")) || 15);
            for (let dx = stepPx; dx <= span; dx += stepPx) {
              await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: cx + dir * dx, y: cy, button: "left", buttons: 1 });
              await sleep(16);
              steps.push(await missing());
            }
            await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: cx + dir * span, y: cy, button: "left", clickCount: 1 });
            await sleep(300);
          }
        }
        summary.worldMapPan = {
          tileLoads: await cdp.evaluate(`(() => {
            const log = globalThis.__wmTileLog, ms = log.filter((l) => l.tile).map((l) => l.ms).sort((a, b) => a - b);
            const q = (f) => Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * f))] ?? 0);
            return { requests: log.length, rendered: ms.length, empty: log.length - ms.length, p50: q(0.5), p90: q(0.9), max: q(1) };
          })()`),
          openFillMs,
          startFillMs,
          zoom: await cdp.evaluate(`(${CLIENT_JS}).worldMapState.zoomPercentage`),
          steps: steps.length,
          startX,
          xRange: [Math.min(...steps.map((s) => s.x)), Math.max(...steps.map((s) => s.x))],
          stepsWithMissing: steps.filter((s) => s.missing > 0).length,
          maxMissing: Math.max(0, ...steps.map((s) => s.missing)),
          missingAt: steps.map((s, i) => [i, s.missing, s.pending]).filter(([, m]) => m > 0).map(([i, m, p]) => `${i}:${m}/${p}`),
          missingSquareSteps: steps.reduce((sum, s) => sum + s.missing, 0),
          onScreen: Math.max(0, ...steps.map((s) => s.onScreen)),
          cachedAtEnd: steps[steps.length - 1]?.cached,
        };
      }
      const samples = [await sample("settled")];
      const zoomTraces = [];
      const rendered = [];
      const rounds = Number(arg("world-map-zoom-rounds", "3")) | 0;
      for (let round = 0; round < rounds; round++) {
        for (const [deltaY, label] of [[-120, "in"], [120, "out"]]) {
          await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
          // The area's composite fills squares whose tile isn't rendered, so black alone can't show
          // a re-render: count the tiles that enter the cache during the step (each is a render).
          // Tile objects, not ids: a square evicted and rendered again keeps its id.
          await cdp.evaluate(`globalThis.__wmTilesBefore = new Set((${CLIENT_JS}).worldMap.worldMapImageTiles.values()); 0`);
          await wheel(deltaY);
          // The zoom drawn, read every few ms while it eases (screenshots are too slow for this).
          const trace = [];
          const traceUntil = Date.now() + 500;
          while (Date.now() < traceUntil) {
            trace.push(await cdp.evaluate(`Math.round((${CLIENT_JS}).worldMapState.getZoomScale() * 1000) / 1000`));
            await sleep(10);
          }
          zoomTraces.push({ step: `${label}${round}`, zooms: trace.filter((z, i) => i === 0 || z !== trace[i - 1]) });
          const until = Date.now() + 1500;
          while (Date.now() < until) samples.push(await sample(`${label}${round}`));
          rendered.push({ step: `${label}${round}`, round, tiles: await cdp.evaluate(`(() => {
            let n = 0;
            for (const tile of (${CLIENT_JS}).worldMap.worldMapImageTiles.values()) if (!globalThis.__wmTilesBefore.has(tile)) n++;
            return n;
          })()`) });
        }
      }
      const worst = samples.reduce((max, s) => (s.blackFraction > max.blackFraction ? s : max), samples[0]);
      summary.worldMapZoom = {
        opened,
        samples,
        zoomTraces,
        worstBlackFraction: worst.blackFraction,
        worstSample: worst.label,
        rendered,
        // Tiles rendered after the first round, when every zoom level has been viewed once.
        revisitRenders: rendered.filter((r) => r.round > 0).reduce((sum, r) => sum + r.tiles, 0),
        zoomsSeen: [...new Set(samples.map((s) => Math.round(s.zoom * 100) / 100))],
      };
    }

    if (arg("check-animation-smoothing", "0") === "1") {
      summary.animationSmoothing = await cdp.evaluate(`(async () => {
        const c = ${CLIENT_JS}, r = c.renderer;
        const pid = c.playerEcs.getIndexForServerId(c.controlledPlayerServerId);
        const poses = new Set(), durations = [];
        let last = performance.now();
        for (let i = 0; i < 120; i++) {
          await new Promise(requestAnimationFrame);
          const now = performance.now(); durations.push(now - last); last = now;
          const cache = r.actors?.playerPose?.poseCache ?? r.playerRenderer?.poseCache;
          if (cache) for (const [key, matrices] of cache) if (matrices && key.includes("~")) poses.add(key);
        }
        const cpu = r.actors?.playerPose?.resolve(pid, false);
        let fractionalVertices = 0;
        if (cpu) for (let i = 16; i < cpu.opaqueVertices.length; i += 20) {
          const v = new DataView(cpu.opaqueVertices.buffer, cpu.opaqueVertices.byteOffset + i, 4).getUint32(0, true);
          if (v) fractionalVertices++;
        }
        durations.sort((a,b) => a-b);
        return { backend: r.constructor.name, enabled: ${SMOOTHING_JS}.isEnabled(),
          poses: poses.size, fractionalVertices, glError: (r.gl ?? r.app?.gl)?.getError?.() ?? 0,
          medianFrameMs: durations[60], p95FrameMs: durations[114] };
      })()`);
      const check = summary.animationSmoothing;
      check.graphicsErrors = [...cdp.graphicsErrors].slice(0, 10);
      const enabled = smoothing !== "off";
      if (check?.enabled !== enabled || (enabled ? check.poses < 2 : check.poses !== 0) || check.glError !== 0 || check.graphicsErrors.length) throw new Error("animation smoothing render check failed: " + JSON.stringify(check));
      if (arg("renderer", "webgpu") === "webgpu" && check.backend !== "WebGPURenderer") throw new Error("WebGPU fell back to " + check.backend);
      if (check.backend === "WebGPURenderer") {
        // Read the submitted scene itself: some headless Vulkan compositors capture a black
        // canvas even when the GPU rendered correctly. Pose-cache activity alone is not proof.
        const scene = await cdp.evaluate(`(async () => {
          const r = ${CLIENT_JS}.renderer;
          const width = r.canvas.width, height = r.canvas.height;
          const bytesPerRow = Math.ceil(width * 4 / 256) * 256;
          const buffer = r.device.createBuffer({size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ});
          await new Promise((resolve, reject) => {
            const render = r.render;
            const timeout = setTimeout(() => { r.render = render; reject(new Error("scene readback timed out")); }, 10000);
            r.render = function(...args) {
              r.render = render;
              try {
                render.apply(r, args);
                const encoder = r.device.createCommandEncoder();
                encoder.copyTextureToBuffer({texture:r.context.getCurrentTexture()}, {buffer,bytesPerRow}, {width,height});
                r.device.queue.submit([encoder.finish()]);
                buffer.mapAsync(GPUMapMode.READ).then(resolve, reject).finally(() => clearTimeout(timeout));
              } catch (e) { clearTimeout(timeout); reject(e); }
            };
          });
          const bytes = new Uint8Array(buffer.getMappedRange());
          const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
          const ctx = canvas.getContext("2d"), pixels = ctx.createImageData(width, height);
          const bgra = r.format.startsWith("bgra"), colours = new Set();
          for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
            const src=y*bytesPerRow+x*4, dst=(y*width+x)*4;
            pixels.data[dst]=bytes[src+(bgra?2:0)]; pixels.data[dst+1]=bytes[src+1];
            pixels.data[dst+2]=bytes[src+(bgra?0:2)]; pixels.data[dst+3]=255;
            if(x%16===0 && y%16===0) colours.add((bytes[src]<<16)|(bytes[src+1]<<8)|bytes[src+2]);
          }
          buffer.unmap(); buffer.destroy(); ctx.putImageData(pixels,0,0);
          return {colours:colours.size,png:canvas.toDataURL("image/png").split(",")[1]};
        })()`);
        check.sceneColours = scene.colours;
        if (scene.colours < 16) throw new Error("WebGPU scene is blank: " + scene.colours + " colours");
        if (out) {
          const scenePath = path.resolve(out.replace(/\.png$/i, "") + "-scene.png");
          fs.mkdirSync(path.dirname(scenePath), { recursive: true });
          fs.writeFileSync(scenePath, Buffer.from(scene.png, "base64"));
          summary.sceneScreenshot = scenePath;
        }
      }
    }

    if (arg("admin-bots-fixtures", null)) {
      const directory = path.resolve(arg("admin-bots-fixtures"));
      summary.adminBots = [];
      await waitFor(cdp, deadline, () => cdp.evaluate(`(${CLIENT_JS}).gameState`), value => value === 10);
      for (const name of ["browse", "setup", "active", "manage", "self"]) {
        const snapshot = JSON.parse(fs.readFileSync(path.join(directory, `${name}.json`), "utf8"));
        await cdp.evaluate(`(async () => {
          const c = ${CLIENT_JS}, data=${JSON.stringify(snapshot)};
          const originalFetch=window.fetch.bind(window);
          window.fetch=(input,init)=>String(input).includes("/interfaces/30022")
            ? Promise.resolve(new Response(JSON.stringify(data.definition),{status:200,headers:{"content-type":"application/json"}}))
            : originalFetch(input,init);
          c.stateMachine.transition(30, true);
          c.handleWidgetPayload({action:"set_root",groupId:${Number(arg("admin-bots-root","164"))}});
          c.handleWidgetPayload({action:"open_sub",groupId:30022,targetUid:(161<<16)|16,type:0,
            postScripts:[{scriptId:917,args:[-1,-3]},{scriptId:227,args:[(30022<<16)|1,"Admin tools"]}]});
          for(let i=0;i<300&&!c.widgetManager.getWidgetByUid(30022<<16);i++)await new Promise(requestAnimationFrame);
          if(!c.widgetManager.getWidgetByUid(30022<<16))throw new Error("Admin widgets did not mount");
          if(${Number(arg("admin-bots-root","164"))} !== 161) {
            // Render the native group as a top-level fixture so a logged-out
            // gameframe's fixed viewport cannot clip its resizable modal.
            c.widgetManager.setRootInterface(30022);
            c.widgetManager.fixtureParentLookup ??= c.widgetManager.getInterfaceParentContainerUid.bind(c.widgetManager);
            c.widgetManager.getInterfaceParentContainerUid = group => group === 30022 ? 0 : c.widgetManager.fixtureParentLookup(group);
            c.customInterfaces.onInterfaceOpened(30022);
            c.runWidgetScopedClientScript((30022<<16)|1,227,[(30022<<16)|1,"Admin tools"],"post");
          }
          for(const [uid,text] of data.texts) {
            if(!c.customInterfaces.handleSetText(uid,text)) {
              const widget=c.widgetManager.getWidgetByUid(uid);
              if(widget){widget.text=text;c.widgetManager.invalidateWidgetRender(widget);}
            }
          }
          for(const [uid,hidden] of data.hidden)c.handleWidgetPayload({action:"set_hidden",uid,hidden});
          for(const [uid,actions] of data.actions)c.handleWidgetPayload({action:"set_actions",uid,actions});
          for(let i=0;i<30;i++)await new Promise(requestAnimationFrame);
          c.customInterfaces.tick();
          const layout=JSON.parse(data.texts.find(([id])=>id===((30022<<16)|16))[1]);
          if(layout.tabs[6].length && !c.customInterfaces.rows.length)throw new Error("Admin browser fixture has no rendered rows");
          window.fetch=originalFetch;
          if(!c.isLoggedIn() || !c.widgetManager.getWidgetByUid(30022<<16))throw new Error("Admin fixture is not visible in the game UI");
        })()`);
        const targetPath = path.join(directory, `${name}.png`);
        const shot = await cdp.send("Page.captureScreenshot", {format:"png"});
        if(!shot.result?.data)throw new Error("Admin screenshot returned no pixels");
        fs.writeFileSync(targetPath, Buffer.from(shot.result.data,"base64"));
        summary.adminBots.push(targetPath);
      }
    }

    // Staging hold: print READY after login+camera so an external driver can
    // arrange the scene (MCP teleports etc.), then the shot fires.
    const holdSecs = Number(arg("hold-secs", "0")) || 0;
    if (holdSecs > 0) {
      console.log("VISION_READY " + JSON.stringify({ camera: summary.camera ?? null }));
      await sleep(Math.min(holdSecs, 300) * 1000);
    }

    if (out) {
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      if (shot.error) throw new Error(shot.error.message || JSON.stringify(shot.error));
      const data = shot.result?.data;
      if (!data) throw new Error("captureScreenshot returned no pixels");
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(out, Buffer.from(data, "base64"));
      summary.screenshot = path.resolve(out);
    }

    if (clipSecs > 0) {
      summary.clip = await recordClip(cdp, {
        secs: clipSecs,
        fps: Number(arg("clip-fps", "10")) || 10,
        out: arg("clip-out", null),
        framesDir: arg("frames-dir", null),
        viewport,
      });
    }
    if (arg("quest-helper-watch", "0") === "1") summary.questHelper = await cdp.evaluate("globalThis.__questHelperTrace");
    // A world-wait timeout with --user means login/loads never finished (server
    // restarting, session torn down, ...): fail loudly instead of handing the
    // caller a loading-screen image as if it were gameplay.
    if (needLogin && !(state && state.loggedIn && state.gameState === 30)) {
      summary.error = "login did not complete within the wait window" +
        (summary.screenshot ? `; login-screen screenshot saved: ${summary.screenshot}` : "");
      summary.ok = false;
    } else {
      summary.ok = true;
    }
  } catch (error) {
    summary.error = String(error?.message ?? error);
  } finally {
    // Config types that threw while decoding (BaseTypeLoader keeps them half-decoded, so they
    // show as missing locs, NPCs or items rather than a crash). Read on failed runs too.
    if (cdp) {
      try {
        const failures = await Promise.race([
          cdp.evaluate("Object.fromEntries(globalThis.__typeDecodeFailures ?? [])"),
          sleep(3000).then(() => null),
        ]);
        if (failures && Object.keys(failures).length) summary.typeDecodeFailures = failures;
      } catch {}
    }
    if (proc) killBrowser(proc);
  }
  summary.ms = Date.now() - started;
  console.log(JSON.stringify(summary));
  process.exit(summary.ok ? 0 : 1);
}

async function checkNpcSpecificEffects(cdp, out, deadline) {
  await cdp.evaluate(`(() => {
    const c = ${CLIENT_JS}, r = c.renderer, ecs = c.npcEcs;
    const manager = r.actors?.gfx?.manager ?? r.gfxManager;
    const data = { events: [], keys: [], outgoing: [], started: performance.now() };
    const socketSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function(payload) {
      const bytes = payload instanceof ArrayBuffer ? new Uint8Array(payload) : ArrayBuffer.isView(payload)
        ? new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength) : null;
      data.outgoing.push({ ms: performance.now()-data.started, bytes:bytes?.length ?? null,
        commandText:bytes ? new TextDecoder().decode(bytes).includes("entvisit") : String(payload).includes("entvisit") });
      return socketSend.call(this, payload);
    };
    const sequence = ecs.handleServerSequence, spot = r.registerNpcSpotAnimation;
    ecs.handleServerSequence = function(index, id, delay, cycle) {
      const serverId = this.getServerId(index);
      data.events.push({ kind: "animation", serverId, id, delay, cycle, ms: performance.now() - data.started,
        typeId: this.getNpcTypeId(index), mapped: this.getEcsIdForServer(serverId) === index });
      return sequence.apply(this, arguments);
    };
    r.registerNpcSpotAnimation = function(event) {
      const result = spot.call(this, event), index = ecs.getEcsIdForServer(event.npcServerId);
      data.events.push({ kind: "spot", ...event, ms: performance.now() - data.started, mapped: index !== undefined,
        typeId: index === undefined ? null : ecs.getNpcTypeId(index),
        slots: manager ? [...manager.getActorInstances("npc", event.npcServerId)].map(s => ({slot:s.slot,id:s.spotId,startCycle:s.startCycle})) : [] });
      return result;
    };
    const keyListener = event => data.keys.push({ key: event.key, trusted: event.isTrusted });
    const canvas = r.canvas;
    canvas.addEventListener("keydown", keyListener, true);
    canvas.focus();
    data.restore = () => { ecs.handleServerSequence = sequence; r.registerNpcSpotAnimation = spot;
      WebSocket.prototype.send = socketSend;
      canvas.removeEventListener("keydown", keyListener, true); };
    window.__npcSpecificEffectCapture = data;
  })()`);
  const captures = [];
  const states = [];
  const attempts = [];
  const snapshot = async label => {
    const value = await cdp.evaluate(`(() => {
      const c = ${CLIENT_JS};
      return { input:c.varManager?.getVarcString(335), root:c.widgetManager?.rootInterface,
        inputDialogType:c.cs2Vm?.inputDialogType, inputDialogString:c.cs2Vm?.inputDialogString,
        focus:document.activeElement?.tagName,
        messages:window.__chatHistory?.getAllMessageNodes().slice(-12).map(m => ({uid:m.uid,type:m.type,text:m.text})) ?? [] };
    })()`);
    states.push({ label, ...value });
    return value;
  };
  const capture = async label => {
    const file = out
      ? path.join(path.dirname(path.resolve(out)), path.basename(out, path.extname(out)) + "-" + label + ".png")
      : path.join(os.tmpdir(), "npc-specific-effects-" + Date.now() + "-" + label + ".png");
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
    if (!shot.result?.data) throw new Error("NPC effects screenshot returned no pixels");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
    captures.push({ label, file });
  };
  try {
    await snapshot("before");
    await capture("npc-before");
    let successfulAttempt;
    // A legitimate roll can retain the same three species. Retry only a newly
    // acknowledged visit with no effect events, without changing RNG or state.
    for (let attempt = 1; attempt <= 5 && Date.now() < deadline; attempt++) {
      const before = await snapshot("attempt-" + attempt + "-before");
      if (before.input !== "") throw new Error("native chat draft was not empty before command");
      const ackBaseline = Math.max(-1, ...before.messages.map(message => message.uid));
      const eventBaseline = await cdp.evaluate("window.__npcSpecificEffectCapture.events.length");
      const entry = { attempt, eventBaseline, ackUid: null, effectEvents: 0, spots: 0 };
      attempts.push(entry);
      // Keyboard events enter through the real canvas/chat input path.
      for (const char of "::entvisit") {
        const code = char === ":" ? "Semicolon" : "Key" + char.toUpperCase();
        const keyCode = char === ":" ? 186 : char.toUpperCase().charCodeAt(0);
        const key = { key: char, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode,
          modifiers: char === ":" ? 8 : 0 };
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: char });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
      }
      const typed = await snapshot("attempt-" + attempt + "-typed");
      if (typed.input !== "::entvisit") throw new Error("native command draft was not preserved exactly");
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      const stopAt = Math.min(deadline, Date.now() + 6000);
      let spotsSeen = 0;
      while (Date.now() < stopAt) {
        const observed = await cdp.evaluate(`(() => {
          const events = window.__npcSpecificEffectCapture.events.slice(${eventBaseline});
          const ack = window.__chatHistory?.getAllMessageNodes().find(message => message.uid > ${ackBaseline}
            && message.text === "The ents visit every totem site.");
          return { ackUid:ack?.uid ?? null, effectEvents:events.length,
            spots:events.filter(event => event.kind === "spot" && event.slot === 2).length };
        })()`);
        Object.assign(entry, observed);
        if (entry.spots > spotsSeen && captures.length < 4) {
          await capture("npc-attempt-" + attempt + "-effects-" + entry.spots);
          spotsSeen = entry.spots;
        }
        await sleep(75);
      }
      await snapshot("attempt-" + attempt + "-after");
      if (entry.ackUid === null) throw new Error("native entvisit had no fresh server acknowledgement");
      if (entry.spots > 0) { successfulAttempt = entry; break; }
      if (entry.effectEvents > 0) throw new Error("acknowledged visit produced effects but no rendered slot2 graphic");
    }
    if (!successfulAttempt) throw new Error("no rendered spirit transition within five acknowledged native visits or the QA deadline");
    const result = await cdp.evaluate(`(() => {
      const data = window.__npcSpecificEffectCapture;
      const r = ${CLIENT_JS}.renderer;
      return { backend:r.constructor.name, events:data.events, keys:data.keys, outgoing:data.outgoing, frames:r.stats?.frameCount,
        graphicsErrors:[], glError:(r.gl ?? r.app?.gl)?.getError?.() ?? 0 };
    })()`);
    result.graphicsErrors = [...cdp.graphicsErrors].slice(0, 10);
    await snapshot("after");
    await capture("npc-after");
    result.states = states;
    result.attempts = attempts;
    result.captures = captures;
    if (!result.keys.some(key => key.key === "Enter" && key.trusted)) throw new Error("native chat Enter was not observed");
    const spots = result.events.slice(successfulAttempt.eventBaseline).filter(event => event.kind === "spot" && event.slot === 2);
    if (spots.length === 0) throw new Error("native entvisit produced no rendered slot2 effects: " + JSON.stringify(result));
    if (spots.some(event => !event.mapped || !event.slots.some(slot => slot.slot === 2 && slot.id === event.spotId))) {
      throw new Error("a received spirit spot did not reach its mapped renderer slot: " + JSON.stringify(result));
    }
    if (result.glError || result.graphicsErrors.length) throw new Error("NPC effects graphics error: " + JSON.stringify(result));
    return result;
  } catch (error) {
    await snapshot("failed");
    await capture("npc-failed");
    throw new Error(String(error?.message ?? error) + "; input/capture state: " + JSON.stringify({ attempts, states, captures }));
  } finally {
    await cdp.evaluate("window.__npcSpecificEffectCapture?.restore(); delete window.__npcSpecificEffectCapture;");
  }
}

async function waitForTab(port, budgetMs) {
  const end = Date.now() + budgetMs;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const tabs = await res.json();
      const page = tabs.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {}
    if (Date.now() > end) throw new Error("no devtools page tab");
    await sleep(500);
  }
}

async function waitFor(cdp, deadline, read, done) {
  let last = null;
  for (;;) {
    last = await read();
    if (done(last)) return last;
    if (Date.now() > deadline) return last;
    await sleep(750);
  }
}

async function checkModifiedStatsDrag(cdp, deadline, loginUrl) {
  const check = async (description, read, expected) => {
    const result = await waitFor(cdp, Math.min(deadline, Date.now() + 20000), read, expected);
    if (!expected(result)) throw new Error(description + ": " + JSON.stringify(result));
  };
  const row = () => cdp.evaluate(`(() => {
    const c = ${CLIENT_JS}, w = c.widgetManager.getWidgetByUid(708 << 16 | 3);
    const canvas = c.renderer.canvas, box = canvas.getBoundingClientRect();
    return { x: box.left + w._absX * box.width / canvas.width, y: box.top + w._absY * box.height / canvas.height };
  })()`);
  const changeLevel = level => cdp.evaluate(`(() => {
    const c = ${CLIENT_JS};
    c.skillsMap.set(0, { baseLevel: 10, currentLevel: ${level}, xp: 1200 });
    c.cs2Vm.invokeEventHandler(c.widgetManager.getWidgetByUid(708 << 16 | 6), "onStatTransmit");
  })()`);
  const hasRow = () => cdp.evaluate(`${CLIENT_JS}.runeLite.overlayRenderer.drawn.some(p => p.overlay.movable.name === "ModifiedStatsOverlay")`);
  const mouse = (type, x, y, button, buttons) => cdp.send("Input.dispatchMouseEvent", {
    type, x, y, button, buttons, modifiers: 1, clickCount: 1,
  });
  const saved = key => cdp.evaluate(`${CLIENT_JS}.runeLite.configManager.getConfiguration("runelite", "ModifiedStatsOverlay_" + ${JSON.stringify(key)}) ?? null`);
  const waitAt = target => check("expected stat row at " + JSON.stringify(target), row, p => Math.abs(p.x - target.x) < 2 && Math.abs(p.y - target.y) < 2);
  const showRow = async () => {
    await check("expected mounted stat row", async () => {
      await dismissWelcome(cdp);
      return cdp.evaluate(`(() => { const m = (${CLIENT_JS})?.widgetManager;
        return m?.getInterfaceParentContainerUid(708) !== undefined && m.rootInterface !== 378; })()`);
    }, Boolean);
    await changeLevel(16);
    await check("expected visible native stat icon", () => cdp.evaluate(`(() => {
      const icons = ${CLIENT_JS}.widgetManager.getWidgetByUid(708 << 16 | 6);
      return icons?.children?.some(child => child?.type === 4 && child.text === "16" && child._absWidth > 0);
    })()`), Boolean);
  };
  await showRow();
  const original = await row();
  const target = { x: 460, y: 308 };
  await mouse("mousePressed", original.x + 20, original.y + 12, "left", 1);
  await mouse("mouseMoved", target.x + 20, target.y + 12, "left", 1);
  await waitAt(target);
  await mouse("mouseReleased", target.x + 20, target.y + 12, "left", 0);
  if (!await saved("preferredLocation")) throw new Error("modified stats position was not saved");

  // Login removes credentials from the address bar. Reopen the original local login URL.
  await cdp.evaluate(`${CLIENT_JS}.performLogout()`);
  await check("expected logout", () => cdp.evaluate(`${CLIENT_JS}.gameState`), state => state === 10);
  await cdp.send("Page.navigate", { url: loginUrl });
  await showRow();
  await waitAt(target);
  // Drop on the top-left snap target, then reset from the actual native icon position.
  await mouse("mousePressed", target.x + 20, target.y + 12, "left", 1);
  await mouse("mouseReleased", 10, 30, "left", 0);
  await check("expected top-left snap", () => saved("preferredPosition"), pos => pos === "TOP_LEFT");
  await check("expected row in top-left corner", row, p => p.x < 80 && p.y < 100);
  const snapped = await row();
  await mouse("mousePressed", snapped.x + 20, snapped.y + 12, "right", 2);
  await mouse("mouseReleased", snapped.x + 20, snapped.y + 12, "right", 0);
  await waitAt(original);
  if (await saved("preferredPosition") || await saved("preferredLocation")) throw new Error("Alt-right-click retained the stats position");
  await changeLevel(10);
  await check("empty row still draggable", hasRow, shown => !shown);
  return { original, moved: target, restoredAfterReload: true, snapped, reset: true, emptyRowHidden: true };
}

async function dismissWelcome(cdp) {
  try {
    const closed = await cdp.evaluate(`(() => {
      const client = window.osrsClient;
      if (!client || !client.widgetManager || client.widgetManager.rootInterface !== 378) return "n/a";
      const widget = client.widgetManager.getWidgetByUid((378 << 16) | 72);
      if (!widget) return "missing-play";
      client.handleWidgetAction({ widget, option: "Play", opIndex: 1, source: "primary" });
      return "dismissed";
    })()`);
    return closed;
  } catch {
    return "error";
  }
}

async function recordClip(cdp, { secs, fps, out, framesDir, viewport }) {
  const frames = [];
  cdp.ws.onScreencastFrame = async (params) => {
    frames.push(Buffer.from(params.data, "base64"));
    try {
      await cdp.send("Page.screencastFrameAck", { sessionId: params.sessionId });
    } catch {}
  };
  const everyNth = Math.max(1, Math.round(30 / Math.max(1, fps)));
  await cdp.send("Page.startScreencast", {
    format: "jpeg", quality: 80,
    maxWidth: viewport[0] | 0, maxHeight: viewport[1] | 0,
    everyNthFrame: everyNth,
  });
  await sleep(Math.max(500, secs * 1000));
  try { await cdp.send("Page.stopScreencast"); } catch {}
  await sleep(500);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dir = framesDir || path.join(process.cwd(), `clip-frames-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  frames.forEach((b, i) => fs.writeFileSync(path.join(dir, `f${String(i).padStart(4, "0")}.jpg`), b));
  const result = { frames: frames.length, framesDir: path.resolve(dir) };
  if (out && frames.length > 0) {
    try {
      const { spawnSync } = require("node:child_process");
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      // Measured capture rate keeps the clip realtime (requested fps only sets density).
      const measuredFps = Math.max(1, Math.round(frames.length / Math.max(1, secs)));
      result.measuredFps = measuredFps;
      // Encoder order: Intel Quick Sync, MediaFoundation, then baseline mpeg4.
      // (libx264 is present but fails to open on some Windows Store builds;
      // mpeg4-in-mp4 does not play in stock Windows players.)
      const attempts = [
        ["-c:v", "h264_qsv", "-pix_fmt", "nv12", "-b:v", "4M"],
        ["-c:v", "h264_mf", "-b:v", "4M"],
        ["-c:v", "mpeg4", "-q:v", "3", "-pix_fmt", "yuv420p"],
      ];
      for (const codecArgs of attempts) {
        const r = spawnSync("ffmpeg", ["-y", "-framerate", String(measuredFps),
          "-i", path.join(dir, "f%04d.jpg"), ...codecArgs, path.resolve(out)],
          { stdio: "ignore" });
        if (r.status === 0 && fs.existsSync(path.resolve(out))
          && fs.statSync(path.resolve(out)).size > 0) {
          result.video = path.resolve(out);
          result.videoCodec = codecArgs[1];
          break;
        }
        result.videoError = `ffmpeg ${codecArgs[1]} exit ${r.status}`;
      }
    } catch (e) {
      result.videoError = String(e?.message ?? e);
    }
  }
  return result;
}

main();
