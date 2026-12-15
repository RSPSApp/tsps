"use strict";
// The Bots section's World tab: a map of every player online with the paths they have walked beside a list of all
// players with the plan each belongs to (one filter for both), and below it the selected player's details (levels, items,
// bank, quests, Grand Exchange, and for a bot its script, settings and controls).
// The map draws the same overhead tiles as the legacy bots panel (64-tile regions from the minimap service) and
// puts the players on them as dots and paths; bots of one plan share one colour.
//
//   window.LocalBotsWorld = { worldView(ctx), mapView(ctx, parts?), playersView(ctx, parts?), refresh(ctx) }
//   ctx: { data, call(path, body), say(text, bad), draw(), ui }
(function () {
  var TILES = "https://rsps.app/api/rsps/minimap";
  var REGION = 64;
  var SCALES = [0.5, 1, 2, 3, 4, 6, 8, 12, 16];
  var NO_PLAN = "#9aa0a6";
  var STYLE = [
    ".bw-map{position:relative;height:540px;overflow:hidden;border:1px solid var(--line);border-radius:8px;background:#0d0e10;cursor:grab;touch-action:none;user-select:none}",
    ".bw-map.drag{cursor:grabbing}.bw-tiles,.bw-svg{position:absolute;inset:0}.bw-svg{width:100%;height:100%}",
    ".bw-tiles img{position:absolute;max-width:none;image-rendering:pixelated;pointer-events:none;-webkit-user-drag:none}",
    ".bw-hover{position:absolute;pointer-events:none;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.78);color:#e4dfd3;font-size:.82em;white-space:nowrap;transform:translate(14px,-50%);z-index:1}.bw-dot{cursor:pointer}.bw-status{position:absolute;left:8px;bottom:6px;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.6);color:var(--muted);font-size:.82em}",
    ".bw-layout{display:grid;grid-template-columns:minmax(200px,260px) 1fr;gap:12px;align-items:start}@media(max-width:900px){.bw-layout{grid-template-columns:1fr}}",
    ".bw-filters{display:flex;flex-direction:column;gap:4px;border:1px solid var(--rule);border-radius:8px;padding:8px;background:var(--panel-deep);max-height:600px;overflow:auto}",
    ".bw-world{display:grid;grid-template-columns:1fr minmax(320px,400px);gap:12px;align-items:start}@media(max-width:1000px){.bw-world{grid-template-columns:1fr}}",
    ".bw-side{display:flex;flex-direction:column;gap:8px;min-width:0;max-height:640px;overflow:auto;border:1px solid var(--rule);border-radius:8px;background:var(--panel-deep);padding:8px}",
    ".bw-side .bp-table{width:100%;margin:0}.bw-side .bp-table th button{border:0!important;background:none!important;padding:0!important;color:var(--muted)}",
    ".bw-worldcard .bw-filters{flex-direction:row;flex-wrap:wrap;align-items:center;max-height:none;border:0;padding:0;background:none}.bw-worldcard .bw-filters input[type=search]{flex:1 1 220px;min-width:160px}",
    ".bw-tag{font-size:.75em;color:var(--muted);border:1px solid var(--line);border-radius:8px;padding:0 5px;margin-left:6px}",
    ".bw-back{align-self:flex-start}",
    ".bw-side .bp-field{grid-template-columns:minmax(90px,120px) 1fr}.bw-side .bp-field .hint{grid-column:1/-1}",
    ".bw-sw{width:12px;height:12px;border-radius:50%;flex:0 0 auto}",
    ".bw-planpick{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:6px;background:var(--field);padding-left:10px;position:relative}.bw-planpick:hover,.bw-planpick:focus-within{border-color:var(--accent)}",
    ".bp .bw-planpick select{appearance:none;-webkit-appearance:none;border:0;background:transparent;width:auto;min-width:200px;padding:6px 32px 6px 0;cursor:pointer;outline:none}",
    ".bw-planpick::after{content:'';position:absolute;right:12px;top:50%;width:7px;height:7px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:translateY(-70%) rotate(45deg);pointer-events:none}",
    ".bw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(54px,1fr));gap:4px}",
    ".bw-slot{position:relative;border:1px solid var(--rule);border-radius:4px;min-height:44px;padding:2px;background:var(--field);text-align:center;font-size:.72em;overflow:hidden}",
    ".bw-slot img{display:block;margin:0 auto;max-width:36px;max-height:32px}.bw-slot b{position:absolute;left:3px;top:1px;color:#f6c765;font-size:1.05em}",
    ".bw-skills{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:4px}.bw-skills div{border:1px solid var(--rule);border-radius:4px;padding:3px 6px;background:var(--field)}",
    ".bw-q{display:flex;gap:8px;justify-content:space-between;border-bottom:1px solid var(--rule);padding:2px 0}",
    ".bp-actions label.bp-row{display:inline-flex;align-items:center;gap:6px}.bw-row{cursor:pointer}.bw-row:hover{background:var(--info-bg)}.bw-row[aria-selected=true]{background:var(--info-bg);outline:1px solid var(--accent)}",
  ].join("\n");

  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      var value = props[key];
      if (key === "text") node.textContent = value;
      else if (key.slice(0, 2) === "on") node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, "");
      else if (value !== false && value !== null && value !== undefined) node.setAttribute(key, value);
    });
    [].concat(children || []).flat(2).forEach(function (child) {
      if (child !== null && child !== undefined && child !== false) node.append(child.nodeType ? child : document.createTextNode(String(child)));
    });
    return node;
  }
  var svg = function (tag, attrs) {
    var node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    return node;
  };

  /** One colour per run (castle-wars_1, ...), the same wherever it shows: the map, the list, the filter. */
  function colourOf(run) {
    if (!run) return NO_PLAN;
    var hash = 0;
    for (var i = 0; i < run.length; i++) hash = (hash * 31 + run.charCodeAt(i)) >>> 0;
    return "hsl(" + Math.round((hash * 137.508) % 360) + ",70%," + (55 + (hash >> 9) % 15) + "%)";
  }
  /** A run as people read it: its plan's name, with "#2" on a second copy ("Castle Wars game #2"); the id if the run is gone. */
  function runName(world, run) {
    if (!run) return "No plan";
    var found = ((world || {}).runs || []).filter(function (r) { return r.run === run; })[0];
    var n = /_(\d+)$/.exec(run);
    return found && found.name ? found.name + (n && n[1] !== "1" ? " #" + n[1] : "") : run;
  }

  // ---- fetching the world ------------------------------------------------------------------------

  /** Asks the server where everyone is, then lets the open view repaint in place. */
  function refresh(ctx) {
    var ui = ctx.ui;
    if (ui.worldBusy) return Promise.resolve();
    ui.worldBusy = true;
    return ctx.call("/api/bot-scripts/world").then(function (world) {
      ui.world = world;
      ui.worldBusy = false;
      if (ui.worldPaint) ui.worldPaint();
    }).catch(function (error) { ui.worldBusy = false; ctx.say(error.message, true); });
  }

  /** The runs and how many players each has: when it changes the filter is drawn again. */
  function runSignature(world) { return world ? JSON.stringify([world.runs, (world.players || []).map(function (p) { return p.run; }).sort()]) : ""; }
  function runs(world) { return (world && world.runs ? world.runs : []).map(function (r) { return r.run; }); }
  function visible(ui, player) {
    var f = ui.worldFilter || (ui.worldFilter = { only: "", text: "" });
    var key = player.run || "";
    if (f.only && f.only !== key && !(f.only === "__none" && !player.run)) return false;
    if (f.text && (player.username + " " + (player.run || "") + " " + (player.script || "")).toLowerCase().indexOf(f.text.toLowerCase()) < 0) return false;
    return true;
  }

  /** Run filter, shared by the map and the list: a search box and one dropdown (All plans, No plan, or one run). */
  function filterBox(ctx, onChange) {
    var ui = ctx.ui;
    var world = ui.world || { players: [], runs: [] };
    var f = ui.worldFilter || (ui.worldFilter = { only: "", text: "" });
    var counts = {};
    world.players.forEach(function (p) { counts[p.run || ""] = (counts[p.run || ""] || 0) + 1; });
    var keys = runs(world).filter(function (key) { return counts[key] || f.only === key; });
    var option = function (value, text) { return el("option", { value: value, selected: f.only === value, text: text }); };
    var paintSwatch = function () { swatch.style.background = colourOf(f.only === "__none" ? null : f.only); swatch.style.display = f.only ? "" : "none"; };
    var swatch = el("span", { class: "bw-sw" });
    var select = el("select", { class: "bw-plan", "aria-label": "Plan", onchange: function (e) {
      f.only = e.target.value;
      if (ui.map) ui.map.fitted = false;
      paintSwatch();
      onChange();
    } }, [option("", "All plans (" + world.players.length + ")"), option("__none", "No plan (" + (counts[""] || 0) + ")")]
      .concat(keys.map(function (key) { return option(key, runName(world, key) + " (" + (counts[key] || 0) + ")"); })));
    paintSwatch();
    return el("div", { class: "bw-filters", role: "group", "aria-label": "Players shown" }, [
      el("input", { type: "search", placeholder: "Find a player or plan", "aria-label": "Find a player or plan", value: f.text, oninput: function (e) { f.text = e.target.value; onChange(); } }),
      el("label", { class: "bw-planpick" }, [swatch, select]),
    ]);
  }

  // ---- the map -------------------------------------------------------------------------------------

  /** `parts`: give the map's controls and canvas (and its repaint) for worldView to place, not a card of its own. */
  function mapView(ctx, parts) {
    var ui = ctx.ui;
    var m = ui.map = ui.map || { center: { x: 3222, y: 3218 }, scale: 4, plane: 0, trails: true, followed: false };
    var tiles = el("div", { class: "bw-tiles" });
    var layer = svg("svg", { class: "bw-svg", role: "img", "aria-label": "Players on the world map" });
    var status = el("div", { class: "bw-status", role: "status" });
    var hover = el("div", { class: "bw-hover", hidden: true });
    var view = el("div", { class: "bw-map", tabindex: "0", "aria-label": "World map. Drag to pan, scroll or double-click to zoom, Escape to let go of a player." }, [tiles, layer, status, hover]);
    var cache = {};
    var failed = 0;
    var loaded = 0;

    function size() { return { w: view.clientWidth || 800, h: view.clientHeight || 540 }; }
    function toPx(x, y) { var s = size(); return { x: (x - m.center.x) * m.scale + s.w / 2, y: (m.center.y - y) * m.scale + s.h / 2 }; }

    function paintTiles() {
      var s = size();
      var halfW = s.w / 2 / m.scale, halfH = s.h / 2 / m.scale;
      var x0 = Math.max(0, Math.floor((m.center.x - halfW) / REGION)), x1 = Math.min(99, Math.floor((m.center.x + halfW) / REGION));
      var y0 = Math.max(0, Math.floor((m.center.y - halfH) / REGION)), y1 = Math.min(255, Math.floor((m.center.y + halfH) / REGION));
      var wanted = {};
      var count = 0;
      for (var rx = x0; rx <= x1 && count < 120; rx++) {
        for (var ry = y0; ry <= y1 && count < 120; ry++) {
          count++;
          var key = rx + "," + ry + "," + m.plane;
          wanted[key] = true;
          var img = cache[key];
          if (!img) {
            img = cache[key] = el("img", { alt: "", draggable: "false", decoding: "async", src: TILES + "?x=" + (rx * REGION + 32) + "&y=" + (ry * REGION + 32) + "&z=" + m.plane + "&zoom=4&size=256" });
            img.addEventListener("load", function (e) { loaded++; e.target.style.visibility = ""; setStatus(); });
            img.addEventListener("error", function (e) { failed++; e.target.style.visibility = "hidden"; setStatus(); });
          }
          var at = toPx(rx * REGION, (ry + 1) * REGION);
          img.style.left = at.x + "px"; img.style.top = at.y + "px"; img.style.width = img.style.height = REGION * m.scale + "px";
          if (!img.parentNode) tiles.append(img);
        }
      }
      Array.prototype.slice.call(tiles.children).forEach(function (img) {
        var found = Object.keys(cache).filter(function (k) { return cache[k] === img; })[0];
        if (!wanted[found]) { img.remove(); }
      });
      Object.keys(cache).forEach(function (k) { if (!wanted[k] && Object.keys(cache).length > 400) delete cache[k]; });
    }
    function setStatus() {
      status.textContent = failed && failed >= loaded && !loaded ? "Map terrain unavailable (the dots still show)." : "";
    }

    function paintPlayers() {
      var world = ui.world || { players: [] };
      layer.replaceChildren();
      var shown = world.players.filter(function (p) { return visible(ui, p); });
      shown.forEach(function (p) {
        if (!m.trails || !p.trail || p.trail.length < 2) return;
        // a jump of more than a few seconds' running (a teleport, a death) breaks the path, not a line across the map
        var parts = [[]], prev = null;
        p.trail.forEach(function (t) {
          if (prev && (t[2] !== prev[2] || Math.abs(t[0] - prev[0]) + Math.abs(t[1] - prev[1]) > 40)) parts.push([]);
          prev = t;
          if (t[2] === m.plane) { var q = toPx(t[0] + 0.5, t[1] + 0.5); parts[parts.length - 1].push(q.x.toFixed(1) + "," + q.y.toFixed(1)); }
        });
        parts.forEach(function (points) {
          if (points.length > 1) layer.append(svg("polyline", { points: points.join(" "), fill: "none", stroke: colourOf(p.run), "stroke-width": ui.selectedPlayer === p.username ? 3 : 1.5, "stroke-opacity": ui.selectedPlayer === p.username ? 1 : 0.7, "stroke-linejoin": "round" }));
        });
      });
      var onPlane = 0;
      shown.forEach(function (p) {
        if (p.z !== m.plane) return;
        onPlane++;
        var q = toPx(p.x + 0.5, p.y + 0.5);
        var picked = ui.selectedPlayer === p.username;
        var dot = svg("circle", { class: "bw-dot", cx: q.x, cy: q.y, r: picked ? 7 : p.bot ? 4 : 5.5, fill: colourOf(p.run), stroke: p.bot ? "#101114" : "#ffffff", "stroke-width": picked ? 2.5 : 1.2 });
        dot.addEventListener("click", function (e) { e.stopPropagation(); ui.selectedPlayer = p.username; ctx.draw(); });
        layer.append(dot);
        if (m.scale >= 6 || picked) { var label = svg("text", { x: q.x + 8, y: q.y + 4, fill: "#e4dfd3", "font-size": 11, "paint-order": "stroke", stroke: "#000", "stroke-width": 3 }); label.textContent = p.username; layer.append(label); }
      });
      view.setAttribute("data-shown", String(onPlane));
      if (ui.selectedPlayer !== m.seen) {
        m.seen = ui.selectedPlayer;
        var it = world.players.filter(function (p) { return p.username === ui.selectedPlayer; })[0];
        var on = it && toPx(it.x + 0.5, it.y + 0.5), s = size();
        if (it && (it.z !== m.plane || on.x < 20 || on.y < 20 || on.x > s.w - 20 || on.y > s.h - 20)) { m.center = { x: it.x, y: it.y }; m.plane = it.z; plane.value = String(it.z); return paint(); }
      }
      if (m.followed && ui.selectedPlayer) {
        var me = world.players.filter(function (p) { return p.username === ui.selectedPlayer; })[0];
        if (me) { m.center = { x: me.x, y: me.y }; if (me.z !== m.plane) m.plane = me.z; }
      }
    }
    var filterHolder = el("div", {}, [filterBox(ctx, function () { paint(); })]);
    var signature = runSignature(ui.world);
    function paint() {
      var now = runSignature(ui.world);
      if (now !== signature) { signature = now; filterHolder.replaceChildren(filterBox(ctx, paint)); }
      // the first time there are players the map settles on them
      if (!m.fitted && ui.world && ui.world.players.length) { m.fitted = true; fit(); return; }
      paintTiles(); paintPlayers();
    }
    ui.worldPaint = paint;

    // pan, zoom
    var drag = null;
    view.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, cx: m.center.x, cy: m.center.y, moved: false }; view.setPointerCapture(e.pointerId); view.classList.add("drag"); view.style.cursor = ""; m.followed = false; });
    /** The shown player within ~10px of the pointer, or null: a dot is small, so this is what a click or a hover hits. */
    function nearest(e) {
      var box = view.getBoundingClientRect();
      var best = null, bestD = 100;
      ((ui.world || {}).players || []).forEach(function (p) {
        if (!visible(ui, p) || p.z !== m.plane) return;
        var q = toPx(p.x + 0.5, p.y + 0.5);
        var d = Math.pow(q.x - (e.clientX - box.left), 2) + Math.pow(q.y - (e.clientY - box.top), 2);
        if (d < bestD) { bestD = d; best = p; }
      });
      return best;
    }
    view.addEventListener("pointerleave", function () { hover.hidden = true; });
    view.addEventListener("pointermove", function (e) {
      if (!drag) {
        var p = nearest(e), box = view.getBoundingClientRect();
        view.style.cursor = p ? "pointer" : "";
        hover.hidden = !p;
        if (p) {
          hover.textContent = p.username + (p.run ? " · " + runName(ui.world, p.run) : "") + (p.script ? " · " + p.script : "") + (p.instanced ? " · in an instance" : "");
          hover.style.left = (e.clientX - box.left) + "px"; hover.style.top = (e.clientY - box.top) + "px";
        }
        return;
      }
      hover.hidden = true; view.style.cursor = "";
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      m.center = { x: drag.cx - dx / m.scale, y: drag.cy + dy / m.scale };
      paint();
    });
    function end(e) {
      // a click (no drag) picks the player nearest the pointer: the pointer is captured by the map, so the dots never see it
      if (drag && !drag.moved && e && e.type === "pointerup") {
        var best = nearest(e);
        var pick = best ? best.username : null;
        if (pick !== (ui.selectedPlayer || null)) { ui.selectedPlayer = pick; drag = null; view.classList.remove("drag"); ctx.draw(); return; }
      }
      drag = null; view.classList.remove("drag");
    }
    view.addEventListener("pointerup", end); view.addEventListener("pointercancel", end);
    /** One zoom step; with a point (px from the map's corner) that spot stays under the pointer. */
    function zoom(step, px, py) {
      var i = SCALES.indexOf(m.scale); if (i < 0) i = 3;
      var next = SCALES[Math.max(0, Math.min(SCALES.length - 1, i + step))];
      if (px !== undefined && next !== m.scale) {
        var s = size();
        var x = (px - s.w / 2) / m.scale + m.center.x, y = m.center.y - (py - s.h / 2) / m.scale;
        m.center = { x: x - (px - s.w / 2) / next, y: y + (py - s.h / 2) / next };
        m.followed = false;
      }
      m.scale = next; paint();
    }
    var at = function (e) { var box = view.getBoundingClientRect(); return [e.clientX - box.left, e.clientY - box.top]; };
    view.addEventListener("dblclick", function (e) { e.preventDefault(); var p = at(e); zoom(e.shiftKey ? -1 : 1, p[0], p[1]); });
    // a trackpad sends dozens of small wheel events a gesture: step once per ~a mouse notch of scroll, then rest a moment
    var wheel = 0, rested = 0;
    view.addEventListener("wheel", function (e) {
      e.preventDefault();
      wheel += e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
      if (Math.abs(wheel) < 90 || Date.now() < rested) return;
      var p = at(e); zoom(wheel < 0 ? 1 : -1, p[0], p[1]); wheel = 0; rested = Date.now() + 200;
    }, { passive: false });
    view.addEventListener("keydown", function (e) {
      var step = 24 / m.scale;
      var moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (moves[e.key]) { e.preventDefault(); m.center = { x: m.center.x + moves[e.key][0], y: m.center.y + moves[e.key][1] }; paint(); }
      else if (e.key === "+" || e.key === "=") zoom(1);
      else if (e.key === "-") zoom(-1);
    });

    /** Centre and zoom on the shown players (those with a plan first). */
    function fit() {
        var world = ui.world || { players: [] };
        var shown = world.players.filter(function (p) { return visible(ui, p) && p.z === m.plane && p.run; });
        if (!shown.length) shown = world.players.filter(function (p) { return visible(ui, p) && p.z === m.plane; });
        if (!shown.length) return paint();
        var xs = shown.map(function (p) { return p.x; }), ys = shown.map(function (p) { return p.y; });
        m.center = { x: (Math.min.apply(null, xs) + Math.max.apply(null, xs)) / 2, y: (Math.min.apply(null, ys) + Math.max.apply(null, ys)) / 2 };
        var s = size(), span = Math.max(Math.max.apply(null, xs) - Math.min.apply(null, xs), Math.max.apply(null, ys) - Math.min.apply(null, ys), 16);
        m.scale = SCALES.filter(function (sc) { return span * sc < Math.min(s.w, s.h) * 0.8; }).pop() || SCALES[0];
        paint();
    }
    var plane = el("select", { "aria-label": "Plane", onchange: function (e) { m.plane = Number(e.target.value); tiles.replaceChildren(); cache = {}; paint(); } }, [0, 1, 2, 3].map(function (z) { return el("option", { value: String(z), selected: z === m.plane, text: "Plane " + z }); }));
    var controls = el("div", { class: "bp-actions" }, [
      plane,
      el("button", { type: "button", "aria-label": "Zoom in", onclick: function () { zoom(1); }, text: "+" }),
      el("button", { type: "button", "aria-label": "Zoom out", onclick: function () { zoom(-1); }, text: "−" }),
      el("label", { class: "bp-row" }, [el("input", { type: "checkbox", checked: m.trails, "aria-label": "Show paths", onchange: function (e) { m.trails = e.target.checked; paint(); } }), el("span", { text: "Show paths" })]),
      el("label", { class: "bp-row" }, [el("input", { type: "checkbox", checked: m.followed, "aria-label": "Follow the selected player", onchange: function (e) { m.followed = e.target.checked; paint(); } }), el("span", { text: "Follow selected" })]),
      el("button", { type: "button", onclick: fit, text: "Fit players" }),
    ]);
    if (parts) { setTimeout(function () { if (!ui.world) refresh(ctx); paint(); }, 0); return { controls: controls, view: view, paint: paint }; }
    var picked = ui.selectedPlayer ? detailView(ctx) : null;
    var layout = el("div", { class: "bw-layout" }, [filterHolder, el("div", { style: "display:flex;flex-direction:column;gap:8px" }, [controls, view])]);
    setTimeout(function () { if (!ui.world) refresh(ctx); paint(); }, 0);
    return el("div", { class: "bp-card" }, [layout, picked]);
  }

  // ---- the player list -------------------------------------------------------------------------

  function playersView(ctx, parts) {
    var ui = ctx.ui;
    var sort = ui.playerSort = ui.playerSort || { key: "run", down: false };
    var body = el("tbody");
    var paint = function () {
      var world = ui.world || { players: [] };
      var list = world.players.filter(function (p) { return visible(ui, p); }).sort(function (a, b) {
        var av = sort.key === "run" ? (a.run || "~") : sort.key === "type" ? (a.bot ? "bot" : "player") : sort.key === "script" ? (a.script || "~") : a.username.toLowerCase();
        var bv = sort.key === "run" ? (b.run || "~") : sort.key === "type" ? (b.bot ? "bot" : "player") : sort.key === "script" ? (b.script || "~") : b.username.toLowerCase();
        return (av < bv ? -1 : av > bv ? 1 : a.username.localeCompare(b.username)) * (sort.down ? -1 : 1);
      });
      body.replaceChildren.apply(body, list.length ? list.map(function (p) {
        return el("tr", { class: "bw-row", tabindex: "0", "aria-selected": String(ui.selectedPlayer === p.username), onclick: function () { ui.selectedPlayer = p.username; ctx.draw(); }, onkeydown: function (e) { if (e.key === "Enter") { ui.selectedPlayer = p.username; ctx.draw(); } } }, [
          el("td", { title: p.x + ", " + p.y + (p.z ? " (plane " + p.z + ")" : "") }, [p.username, p.bot ? null : el("span", { class: "bw-tag", text: "player" })]),
          el("td", {}, [el("span", { class: "bw-sw", style: "display:inline-block;margin-right:6px;background:" + colourOf(p.run) }), p.run ? runName(world, p.run) : "—"]),
          el("td", { text: p.script || "—" }),
        ]);
      }) : [el("tr", {}, [el("td", { colspan: "3", class: "bp-muted", text: ui.world ? "No players match." : "Loading…" })])]);
    };
    var filterHolder = el("div", {}, [filterBox(ctx, function () { paint(); })]);
    var signature = runSignature(ui.world);
    var paintRows = paint;
    paint = function () {
      var now = runSignature(ui.world);
      if (now !== signature) { signature = now; filterHolder.replaceChildren(filterBox(ctx, paint)); }
      paintRows();
    };
    ui.worldPaint = paint;
    var head = [["name", "Name"], ["run", "Plan"], ["script", "Script"]].map(function (c) {
      return el("th", { scope: "col", "aria-sort": sort.key === c[0] ? (sort.down ? "descending" : "ascending") : "none" }, c[0] ? [el("button", { type: "button", class: "small", onclick: function () { sort.down = sort.key === c[0] ? !sort.down : false; sort.key = c[0]; ctx.draw(); }, text: c[1] + (sort.key === c[0] ? (sort.down ? " ▼" : " ▲") : "") })] : c[1]);
    });
    var table = el("table", { class: "bp-table", "aria-label": "Players online" }, [el("thead", {}, [el("tr", {}, head)]), body]);
    if (parts) { setTimeout(function () { if (!ui.world) refresh(ctx); paintRows(); }, 0); return { table: table, paint: paintRows }; }
    setTimeout(function () { if (!ui.world) refresh(ctx); paint(); }, 0);
    return el("div", { class: "bp-card" }, [el("div", { class: "bw-layout" }, [filterHolder, el("div", { style: "overflow:auto;max-height:560px" }, [table])]), ui.selectedPlayer ? detailView(ctx) : null]);
  }

  // ---- the world: the map and the list of players side by side, one filter, one player's details below -------------

  function worldView(ctx) {
    var ui = ctx.ui;
    ui.detailPaint = null;
    var map = mapView(ctx, true);
    var list = playersView(ctx, true);
    var signature = runSignature(ui.world);
    var chips = el("div", { style: "flex:1 1 420px;min-width:0" });
    var count = el("strong", { text: ui.world ? ui.world.players.length + " online" : "Loading…" });
    function paintAll() {
      if (ui.world) count.textContent = ui.world.players.length + " online";
      var now = runSignature(ui.world);
      if (now !== signature) { signature = now; chips.replaceChildren(filterBox(ctx, paintAll)); }
      map.paint();
      list.paint();
      if (ui.detailPaint) ui.detailPaint();
    }
    chips.append(filterBox(ctx, paintAll));
    ui.worldPaint = paintAll;
    var bots = (ctx.data.bots || []).length;
    var top = el("div", { class: "bp-toolbar" }, [
      count,
      el("span", { class: "bp-muted", text: bots + " bot" + (bots === 1 ? "" : "s") }),
      chips,
      ctx.logoutAll ? el("button", { type: "button", class: "danger", disabled: !bots, onclick: ctx.logoutAll, text: "Log out all bots" }) : null,
    ]);
    // the sidebar is the list, or (a player picked on the map or in the list) that player, with a way back
    var side = ui.selectedPlayer
      ? el("div", { class: "bw-side" }, [el("button", { type: "button", class: "small bw-back", title: "Escape", onclick: function () { ui.selectedPlayer = null; ctx.draw(); }, text: "← All players" }), detailView(ctx)])
      : el("div", { class: "bw-side" }, [el("p", { class: "bp-muted", style: "margin:0", text: "Pick a player here or on the map." }), list.table]);
    var grid = el("div", { class: "bw-world" }, [
      el("div", { style: "display:flex;flex-direction:column;gap:8px;min-width:0" }, [map.controls, map.view]),
      side,
    ]);
    return el("div", { class: "bp-card bw-worldcard" }, [top, grid]);
  }

  // ---- one player ----------------------------------------------------------------------------------

  var icons = {};
  function icon(ctx, id, name) {
    var img = el("img", { alt: name, title: name, width: "32" });
    if (icons[id] === undefined) icons[id] = ctx.call("/api/bots/item-icon?id=" + id).then(function (r) { return r.src; }, function () { return null; });
    icons[id].then(function (src) { if (src) img.src = src; else img.replaceWith(el("span", { text: name })); });
    return img;
  }
  function slot(ctx, item) {
    return el("div", { class: "bw-slot", title: item.name + (item.amount > 1 ? " × " + item.amount : "") }, [item.amount > 1 ? el("b", { text: item.amount >= 1e7 ? Math.floor(item.amount / 1e6) + "M" : item.amount >= 1e5 ? Math.floor(item.amount / 1e3) + "K" : String(item.amount) }) : null, icon(ctx, item.id, item.name), el("div", { text: item.name })]);
  }
  function itemGrid(ctx, items, empty) { return items.length ? el("div", { class: "bw-grid" }, items.map(function (i) { return slot(ctx, i); })) : el("p", { class: "bp-muted", text: empty }); }
  var xp = function (n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(n); };
  var PLAIN = function (value) { return value && typeof value === "object" ? JSON.stringify(value) : String(value); };

  function detailView(ctx) {
    var ui = ctx.ui;
    var name = ui.selectedPlayer;
    var holder = el("div", { style: "display:flex;flex-direction:column;gap:8px", role: "region", "aria-label": "Player " + name }, [el("p", { class: "bp-muted", text: "Loading " + name + "…" })]);
    var tab = ui.playerTab;
    function show(d) {
      if (!tab || (tab === "bot" && !ctx.botControls)) tab = d.bot && ctx.botControls ? "bot" : "stats";
      var tabs = (ctx.botControls ? [["bot", d.bot ? "Controls" : "Script"]] : []).concat([["stats", "Stats"], ["inventory", "Inventory"], ["equipment", "Worn"], ["bank", "Bank " + d.bank.length], ["quests", "Quests " + d.quests.length], ["ge", "GE " + d.grandExchange.length]]);
      var content;
      if (tab === "bot") content = ctx.botControls(d.name);
      else if (tab === "stats") content = el("div", { class: "bw-skills" }, d.skills.map(function (s) { return el("div", {}, [el("b", { text: s.name + " " }), (s.current != null && s.current !== s.level ? s.current + "/" : "") + s.level, el("div", { class: "bp-muted", text: xp(s.experience || 0) + " xp" })]); }));
      else if (tab === "inventory") content = itemGrid(ctx, d.inventory, "The inventory is empty.");
      else if (tab === "equipment") content = itemGrid(ctx, d.equipment, "Nothing is worn.");
      else if (tab === "bank") content = itemGrid(ctx, d.bank, "The bank is empty.");
      else if (tab === "quests") content = d.quests.length ? el("div", {}, d.quests.map(function (q) {
        var rest = Object.keys(q).filter(function (k) { return k !== "name"; }).map(function (k) { return k + ": " + PLAIN(q[k]); }).join(" · ");
        return el("div", { class: "bw-q" }, [el("span", { text: typeof q === "object" ? (q.name || q.id || PLAIN(q)) : String(q) }), el("span", { class: "bp-muted", text: rest })]);
      })) : el("p", { class: "bp-muted", text: "No quest progress." });
      else content = d.grandExchange.length ? el("table", { class: "bp-table" }, [el("tbody", {}, d.grandExchange.map(function (o) { return el("tr", {}, [el("td", { text: "Slot " + o.slot }), el("td", { text: Object.keys(o).filter(function (k) { return k !== "slot"; }).map(function (k) { return k + ": " + PLAIN(o[k]); }).join(" · ") })]); }))]) : el("p", { class: "bp-muted", text: "No offers." });
      var where = el("span", { class: "bp-muted" });
      var total = d.skills.reduce(function (sum, sk) { return sum + (sk.level || 0); }, 0);
      // where they are now: the world refresh moves it along without fetching the player again
      var place = function () {
        var now = ((ui.world || {}).players || []).filter(function (p) { return p.username === d.username; })[0];
        var pos = now || d.position;
        where.textContent = ui.world && !now ? "Offline" : "at " + pos.x + ", " + pos.y + (pos.z ? ", plane " + pos.z : "") + (d.hitpoints != null ? " · " + d.hitpoints + " hp" : "") + " · total level " + total;
      };
      place();
      ui.detailPaint = place;
      var mine = ((ui.world || {}).players || []).filter(function (p) { return p.username === d.username; })[0];
      var run = mine && mine.run;
      var runChip = run ? el("div", { class: "bp-actions", style: "align-items:center" }, [
        el("span", { class: "bw-sw", style: "background:" + colourOf(run) }), el("span", { text: runName(ui.world, run) + (mine.script ? " · " + mine.script : "") }),
        el("button", { type: "button", class: "small", title: "Show only this plan's players", onclick: function () { if (ctx.showRun) ctx.showRun(run); }, text: "Only this plan" }),
        el("button", { type: "button", class: "small", onclick: function () { ui.tab = "runs"; ui.selected.runs = run; ctx.draw(); }, text: "Open run" }),
      ]) : null;
      holder.replaceChildren(
        el("div", {}, [el("h3", { style: "margin:0", text: d.name + (d.bot ? " (bot)" : "") }), where]),
        runChip,
        el("div", { class: "bp-tabs bp-tabs-wrap", role: "tablist" }, tabs.map(function (t) { return el("button", { type: "button", role: "tab", class: "small", "aria-selected": String(tab === t[0]), onclick: function () { ui.playerTab = t[0]; tab = t[0]; show(d); }, text: t[1] }); })),
        content);
    }
    ctx.call("/api/bot-scripts/player?name=" + encodeURIComponent(name)).then(show).catch(function (e) { holder.replaceChildren(el("p", { class: "bp-note bad", text: e.message })); });
    return holder;
  }

  if (!document.getElementById("bots-world-style")) document.head.append(el("style", { id: "bots-world-style", text: STYLE }));
  window.LocalBotsWorld = { worldView: worldView, mapView: mapView, playersView: playersView, refresh: refresh, colourOf: colourOf, runName: runName };
})();
