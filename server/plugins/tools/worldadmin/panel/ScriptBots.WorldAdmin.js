"use strict";
// The Bots section: the bots of the ScriptBots framework (plugins/scriptbots), Living World
// accounts among them (the living_world script). Everything goes through /api/script-bots, which
// asks ScriptBots' control surface; the Bots (legacy) section is the PlayerBots framework and is
// separate. Text from the API is only ever set as textContent.
//
// Left: the bots, grouped by script, with a search. Right: the selected bot (vitals, its script
// and parameters changed live, skills, inventory, equipment, watch in a game client, hold,
// remove) or, with none selected, deploying a script (typed parameters, a place picked on the
// map) and the deployment plans.
window.LocalScriptBots = {
  mount(container, el, api, flash) {
    const REFRESH_MS = 5000;
    const MAP = { size: 256, zoom: 4 };
    const SKILL_ORDER = ["Attack", "Hitpoints", "Mining", "Strength", "Agility", "Smithing", "Defence", "Herblore", "Fishing", "Ranged", "Thieving", "Cooking", "Prayer", "Crafting", "Firemaking", "Magic", "Fletching", "Woodcutting", "Runecrafting", "Slayer", "Farming", "Construction", "Hunter", "Sailing"];
    let data = null;
    let busy = false;
    let timer = null;
    let online = false;
    let selected = null;
    let detail = null;
    let filter = "";
    let viewer = "";
    const open = new Set(); // scripts whose group is folded open
    const form = { script: "", count: 1, x: 3222, y: 3218, z: 0, params: {}, planName: "", planCounts: {} };
    const icons = new Map();

    async function call(action, args, done) {
      if (busy) return null;
      busy = true;
      let result = null;
      try {
        const response = await api("/api/script-bots/control", { action, ...args });
        if (!response.ok) flash("error", (response.body && response.body.error) || "HTTP " + response.status);
        else {
          result = response.body.result;
          if (done) flash("info", typeof done === "function" ? done(result) : done);
        }
      } catch (error) {
        flash("error", error.message);
      } finally {
        busy = false;
        await refresh();
      }
      return result;
    }

    async function post(path, body, done) {
      try {
        const response = await api(path, body);
        if (!response.ok) flash("error", (response.body && response.body.error) || "HTTP " + response.status);
        else if (done) flash("info", done);
      } catch (error) {
        flash("error", error.message);
      }
      await refresh();
    }

    const scripts = () => (data && data.scripts) || [];
    const scriptOf = id => scripts().find(script => script.id === id);
    const botOf = username => ((data && data.bots) || []).find(bot => bot.username === username);

    // ---- parameters: typed fields from a script's declared parameters -----------------------

    function tileText(tile) { return tile && typeof tile === "object" ? [tile.x, tile.y, tile.z === undefined ? 0 : tile.z].join(" ") : ""; }
    function parseTile(text) {
      const parts = String(text).trim().split(/[\s,]+/).filter(Boolean).map(Number);
      if (!parts.length) return undefined;
      if (parts.length < 2 || parts.some(n => !Number.isInteger(n))) throw new Error("A place is x y plane, e.g. 3222 3218 0");
      return { x: parts[0], y: parts[1], z: parts[2] === undefined ? 0 : parts[2] };
    }

    /** One input for a parameter; `values` holds the typed values, `set` stores one. */
    function paramInput(key, spec, values, set) {
      const current = values[key] !== undefined ? values[key] : spec.default;
      const label = spec.label || key;
      let input;
      switch (spec.type) {
        case "choice":
          input = el("select", { onchange: event => set(key, event.target.value) }, (spec.choices || []).map(choice => {
            const option = el("option", { value: String(choice), text: String(choice) });
            option.selected = String(choice) === String(current);
            return option;
          }));
          break;
        case "boolean":
          input = el("input", { type: "checkbox", checked: !!current, onchange: event => set(key, event.target.checked) });
          break;
        case "number":
          input = el("input", { type: "number", value: current === undefined ? "" : current, min: spec.min, max: spec.max, step: 1,
            onchange: event => set(key, event.target.value === "" ? undefined : Number(event.target.value)) });
          break;
        case "tile":
          input = el("input", { type: "text", value: tileText(current), placeholder: "x y plane",
            onchange: event => { try { set(key, parseTile(event.target.value)); } catch (error) { flash("error", error.message); } } });
          break;
        case "list":
          input = el("input", { type: "text", value: Array.isArray(current) ? current.join(", ") : "", placeholder: "a, b, c",
            onchange: event => set(key, event.target.value.split(",").map(part => part.trim()).filter(Boolean)) });
          break;
        default:
          input = el("input", { type: "text", value: current === undefined ? "" : String(current),
            onchange: event => set(key, event.target.value === "" ? undefined : event.target.value) });
      }
      return el("label", { className: "sb-param", title: spec.label || key }, [el("span", { text: label }), input]);
    }

    function paramsFields(script, values, set) {
      const specs = (script && script.params) || {};
      const keys = Object.keys(specs);
      if (!keys.length) return el("p", { className: "host-player-empty", text: "This script has no parameters." });
      return el("div", { className: "sb-params" }, keys.map(key => paramInput(key, specs[key], values, set)));
    }

    const cleaned = values => Object.fromEntries(Object.entries(values).filter(entry => entry[1] !== undefined));

    // ---- the minimap place picker ------------------------------------------------------------

    function mapPicker(get, set) {
      const wrap = el("div", { className: "sb-map" });
      function draw() {
        const { x, y, z } = get();
        const url = "/api/rsps/minimap?x=" + x + "&y=" + y + "&z=" + z + "&zoom=" + MAP.zoom + "&size=" + MAP.size;
        const img = el("img", { src: url, alt: "Map around " + x + ", " + y, title: "Click a tile to use it", draggable: false });
        img.addEventListener("click", event => {
          const box = img.getBoundingClientRect();
          const scale = MAP.size / box.width;
          const px = (event.clientX - box.left) * scale;
          const py = (event.clientY - box.top) * scale;
          set({ x: Math.round(x + (px - MAP.size / 2) / MAP.zoom), y: Math.round(y - (py - MAP.size / 2) / MAP.zoom), z });
          draw();
        });
        const pan = (dx, dy, text) => el("button", { type: "button", text, onclick: () => { const at = get(); set({ x: at.x + dx, y: at.y + dy, z: at.z }); draw(); } });
        wrap.replaceChildren(
          el("div", { className: "sb-map-frame" }, [img, el("i", { className: "sb-map-pin" })]),
          el("div", { className: "sb-map-pan" }, [pan(0, 24, "N"), pan(0, -24, "S"), pan(-24, 0, "W"), pan(24, 0, "E")]),
        );
      }
      draw();
      return wrap;
    }

    // ---- rendering ---------------------------------------------------------------------------

    function groups() {
      const text = filter.trim().toLowerCase();
      const map = new Map();
      for (const bot of (data.bots || [])) {
        if (text && !(bot.name + " " + bot.script.id + " " + (bot.playing ? bot.playing.label : "")).toLowerCase().includes(text)) continue;
        if (!map.has(bot.script.id)) map.set(bot.script.id, []);
        map.get(bot.script.id).push(bot);
      }
      return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    }

    function botList() {
      const bots = data.bots || [];
      const search = el("input", { type: "search", placeholder: "Search bots", "aria-label": "Search bots", value: filter,
        oninput: event => { filter = event.target.value; renderList(); } });
      const list = el("div", { className: "sb-list" });
      function renderList() {
        const all = groups();
        list.replaceChildren(...(all.length ? all.map(([script, members]) => {
          const folded = !(filter.trim() || open.has(script));
          return el("div", { className: "sb-group" }, [
            el("button", { type: "button", className: "sb-group-head", "aria-expanded": String(!folded),
              onclick: () => { if (open.has(script)) open.delete(script); else open.add(script); renderList(); },
              text: (folded ? "▸ " : "▾ ") + script + " (" + members.length + ")" }),
            ...(folded ? [] : members.map(bot => el("button", { type: "button", className: "sb-bot" + (bot.username === selected ? " selected" : ""),
              onclick: () => select(bot.username),
              title: bot.state + (bot.lastError ? " · " + bot.lastError : "") }, [
              el("span", { text: bot.name }),
              el("small", { text: bot.playing ? bot.playing.label : bot.state }),
            ]))),
          ]);
        }) : [el("p", { className: "host-player-empty", text: bots.length ? "No bots match." : "No ScriptBots bots are logged in." })]));
      }
      renderList();
      return el("aside", { className: "sb-side" }, [
        el("div", { className: "sb-side-head" }, [el("h2", { text: "Bots (" + bots.length + ")" }),
          el("button", { type: "button", disabled: !online || !bots.length, text: "Remove all",
            onclick: () => call("removeall", {}, result => "Removed " + result.removed.length) })]),
        search, list,
        el("button", { type: "button", className: "sb-new", text: "Deploy / plans", onclick: () => select(null) }),
      ]);
    }

    function item(slotItem) {
      if (!slotItem) return el("span", { className: "sb-slot empty", "aria-label": "Empty" });
      const slot = el("span", { className: "sb-slot", title: slotItem.name + (slotItem.amount > 1 ? " × " + slotItem.amount : "") }, [el("span", { text: slotItem.name.slice(0, 3) })]);
      if (!icons.has(slotItem.id)) {
        icons.set(slotItem.id, api("/api/bots/item-icon?id=" + slotItem.id).then(response => (response.ok ? response.body.src : null), () => null));
      }
      icons.get(slotItem.id).then(src => {
        if (!src) return;
        slot.replaceChildren(el("img", { src, alt: slotItem.name }));
        if (slotItem.amount > 1) slot.append(el("b", { text: slotItem.amount >= 100000 ? Math.floor(slotItem.amount / 1000) + "K" : String(slotItem.amount) }));
      });
      return slot;
    }

    function inventoryGrid() {
      const bySlot = new Map(((detail && detail.inventory) || []).map(entry => [entry.slot, entry]));
      return el("div", { className: "sb-inventory", "aria-label": "28 inventory slots" }, Array.from({ length: 28 }, (_, slot) => item(bySlot.get(slot))));
    }

    function equipmentList() {
      const worn = (detail && detail.equipment) || [];
      if (!worn.length) return el("p", { className: "host-player-empty", text: "Nothing worn." });
      return el("div", { className: "sb-worn" }, worn.map(entry => el("div", { className: "sb-worn-row" }, [item(entry), el("span", { text: entry.name })])));
    }

    function skillsGrid() {
      const skills = (detail && detail.skills) || [];
      const byName = new Map(skills.map(skill => [skill.name, skill]));
      const ordered = SKILL_ORDER.filter(name => byName.has(name)).concat(skills.map(skill => skill.name).filter(name => !SKILL_ORDER.includes(name)));
      return el("div", { className: "sb-skills" }, ordered.map(name => {
        const skill = byName.get(name);
        return el("div", { className: "sb-skill", title: name + ": " + skill.xp.toLocaleString() + " xp" }, [
          el("span", { text: name }), el("b", { text: skill.level === skill.max ? String(skill.max) : skill.level + "/" + skill.max }),
        ]);
      }));
    }

    function watchControls(bot) {
      const viewers = (data && data.viewers) || [];
      const watching = viewers.find(entry => entry.watching === bot.username);
      if (watching) {
        return el("div", { className: "sb-watch" }, [
          el("span", { text: watching.username + " is watching" }),
          el("button", { type: "button", disabled: !online, text: "Stop watching", onclick: () => post("/api/script-bots/unwatch", { viewer: watching.username }, "Stopped watching") }),
        ]);
      }
      if (!viewers.length) {
        return el("p", { className: "host-player-empty", text: "To watch this bot, log in to the game client as a real player (" + (data.clientUrl || "") + "), then refresh." });
      }
      const free = viewers.filter(entry => !entry.watching);
      if (!free.some(entry => entry.username === viewer)) viewer = free.length ? free[0].username : "";
      return el("div", { className: "sb-watch" }, [
        el("select", { "aria-label": "Game client", onchange: event => { viewer = event.target.value; } },
          free.map(entry => { const option = el("option", { value: entry.username, text: entry.username }); option.selected = entry.username === viewer; return option; })),
        el("button", { type: "button", disabled: !online || !viewer, text: "Watch in game client",
          onclick: () => post("/api/script-bots/watch", { bot: bot.username, viewer }, "Watching " + bot.name) }),
      ]);
    }

    function botPane(bot) {
      const script = scriptOf(bot.script.id);
      const live = Object.assign({}, bot.script.params);
      const stat = (label, value) => el("div", { className: "sb-stat" }, [el("span", { text: label }), el("b", { text: String(value) })]);
      const d = detail || {};
      const changeScript = el("select", { "aria-label": "Script", onchange: event => { void call("assign", { username: bot.username, script: event.target.value, params: {} }, "Now running " + event.target.value); } },
        scripts().map(entry => { const option = el("option", { value: entry.id, text: entry.name ? entry.id + " · " + entry.name : entry.id }); option.selected = entry.id === bot.script.id; return option; }));
      return el("section", { className: "sb-main" }, [
        el("div", { className: "sb-title" }, [
          el("h2", { text: bot.name }),
          el("div", { className: "script-bots-actions" }, [
            el("button", { type: "button", disabled: !online, text: bot.takeover ? "Release" : "Hold", onclick: () => call(bot.takeover ? "release" : "hold", { username: bot.username }) }),
            el("button", { type: "button", disabled: !online, text: "Remove", onclick: async () => { await call("remove", { username: bot.username }, "Removed " + bot.name); select(null); } }),
          ]),
        ]),
        el("p", { className: "sb-sub", text: bot.state + (bot.playing ? " · " + bot.playing.label : "") + (bot.status ? " · " + (typeof bot.status === "string" ? bot.status : JSON.stringify(bot.status)) : "") + (bot.lastError ? " · " + bot.lastError : "") }),
        el("div", { className: "sb-stats" }, [
          stat("Where", bot.at.x + ", " + bot.at.y + ", " + bot.at.z),
          stat("Hitpoints", d.maxHitpoints ? d.hitpoints + "/" + d.maxHitpoints : "…"),
          stat("Combat", d.combatLevel === undefined ? "…" : d.combatLevel),
          stat("Total", d.totalLevel === undefined ? "…" : d.totalLevel),
          stat("Run", d.runEnergy === undefined ? "…" : Math.round(d.runEnergy)),
          stat("Via", bot.deployedVia || "?"),
        ]),
        el("h3", { text: "Script" }),
        el("label", { className: "sb-param" }, [el("span", { text: "Script" }), changeScript]),
        paramsFields(script, live, (key, value) => { live[key] = value; }),
        el("button", { type: "button", className: "primary", disabled: !online || !script || !Object.keys(script.params || {}).length, text: "Apply parameters",
          onclick: () => call("params", { username: bot.username, params: cleaned(live), replace: true }, "Parameters applied") }),
        el("h3", { text: "Game client" }), watchControls(bot),
        el("h3", { text: "Skills" }), skillsGrid(),
        el("div", { className: "sb-two" }, [
          el("div", null, [el("h3", { text: "Inventory" }), inventoryGrid()]),
          el("div", null, [el("h3", { text: "Equipment" }), equipmentList()]),
        ]),
      ]);
    }

    function deployPane() {
      const list = scripts();
      if (!form.script && list.length) form.script = list[0].id;
      const chosen = scriptOf(form.script);
      const number = (key, label, min, max) => el("label", null, [el("span", { text: label }), el("input", {
        type: "number", value: form[key], min, max, step: 1, required: true,
        onchange: event => { form[key] = Number(event.target.value); render(); },
      })]);
      const deployForm = el("form", { className: "script-bots-deploy", onsubmit(event) {
        event.preventDefault();
        void call("deploy", { script: form.script, count: form.count, params: cleaned(form.params), location: { x: form.x, y: form.y, z: form.z } },
          result => "Logged in " + result.spawned.length + ": " + result.spawned.join(", "));
      } }, [
        el("label", null, [el("span", { text: "Script" }), el("select", {
          onchange: event => { form.script = event.target.value; form.params = {}; render(); },
        }, list.map(script => {
          const option = el("option", { value: script.id, text: script.name ? script.id + " · " + script.name : script.id });
          option.selected = script.id === form.script;
          return option;
        }))]),
        number("count", "How many", 1, 50), number("x", "X", 0, 16383), number("y", "Y", 0, 16383), number("z", "Plane", 0, 3),
        el("button", { type: "submit", className: "primary", disabled: !online || !list.length, text: "Deploy" }),
      ]);
      return el("section", { className: "sb-main" }, [
        el("h2", { text: "Deploy a script" }),
        chosen && chosen.description ? el("p", { className: "sb-sub", text: chosen.description }) : el("span"),
        deployForm,
        paramsFields(chosen, form.params, (key, value) => { form.params[key] = value; }),
        el("h3", { text: "Where they log in" }),
        mapPicker(() => ({ x: form.x, y: form.y, z: form.z }), at => { form.x = at.x; form.y = at.y; form.z = at.z; syncInputs(); }),
        el("h2", { text: "Deployment plans" }), plansTable(), savePlan(),
      ]);
    }

    function syncInputs() {
      for (const [key, input] of [["x", 0], ["y", 1], ["z", 2]].map(([key, index]) => [key, container.querySelectorAll(".script-bots-deploy input[type=number]")[index + 1]])) {
        if (input) input.value = form[key];
      }
    }

    function plansTable() {
      const plans = data.plans || [];
      if (!plans.length) return el("p", { className: "host-player-empty", text: "No deployment plans." });
      const head = ["Plan", "Rows", "State", ""].map(text => el("th", { scope: "col", text }));
      const rows = plans.map(plan => {
        const counts = form.planCounts[plan.id] || (form.planCounts[plan.id] = {});
        return el("tr", null, [
          el("td", { title: plan.description || "", text: plan.name + " (" + plan.source + ")" }),
          el("td", null, plan.rows.map((row, index) => el("span", { className: "sb-plan-row" }, [
            row.players ? el("span", { text: row.players.length + " " + row.script }) : el("input", {
              type: "number", min: 1, max: 100, value: counts[index] !== undefined ? counts[index] : row.count, "aria-label": "Count for " + row.script,
              disabled: !!plan.deployed, onchange: event => { counts[index] = Number(event.target.value); },
            }),
            row.players ? el("span") : el("span", { text: " " + row.script + (row.location ? " @" + row.location.x + "," + row.location.y : "") }),
          ]))),
          el("td", { text: plan.deployed ? "deployed (" + plan.deployed.bots.length + " bots" + (plan.deployed.players && plan.deployed.players.length ? ", " + plan.deployed.players.length + " players" : "") + ")" : "idle" }),
          el("td", { className: "script-bots-actions" }, [
            el("button", { type: "button", disabled: !online || !!plan.deployed, text: "Deploy here",
              onclick: () => {
                const changed = Object.keys(counts).length ? plan.rows.map((row, index) => Object.assign({}, row, counts[index] !== undefined ? { count: counts[index] } : {})) : null;
                void (async () => {
                  const location = { x: form.x, y: form.y, z: form.z };
                  if (changed) await call("plan-save", { plan: { id: plan.id, name: plan.name, description: plan.description, rows: changed.map(row => (row.players ? { script: row.script, players: row.players, params: row.params } : { script: row.script, count: row.count, params: row.params, location: row.location, setup: row.setup, prefix: row.prefix })) } });
                  await call("plan-deploy", { id: plan.id, location }, result => plan.name + ": " + result.bots.length + " bots" + (result.problems.length ? "; " + result.problems[0] : ""));
                })();
              } }),
            el("button", { type: "button", disabled: !online || !plan.deployed, text: "Stop", onclick: () => call("plan-stop", { id: plan.id }, "Stopped " + plan.name) }),
            el("button", { type: "button", disabled: !online || !!plan.deployed, text: "Delete", onclick: () => call("plan-delete", { id: plan.id }, "Deleted " + plan.name) }),
          ]),
        ]);
      });
      return el("table", { className: "host-player-table" }, [el("thead", null, [el("tr", null, head)]), el("tbody", null, rows)]);
    }

    /** Saves the bots logged in now as a plan: one row per script, parameters and place. */
    function savePlan() {
      return el("form", { className: "script-bots-deploy", onsubmit(event) {
        event.preventDefault();
        const groupsOf = new Map();
        for (const bot of (data.bots || [])) {
          const key = JSON.stringify([bot.script.id, bot.script.params, Math.round(bot.at.x / 16), Math.round(bot.at.y / 16), bot.at.z]);
          const group = groupsOf.get(key) || { script: bot.script.id, count: 0, params: bot.script.params, location: { x: bot.at.x, y: bot.at.y, z: bot.at.z } };
          group.count += 1;
          groupsOf.set(key, group);
        }
        const rows = [...groupsOf.values()].slice(0, 12);
        if (!rows.length) { flash("error", "No bots in the game to save"); return; }
        const name = form.planName.trim();
        const id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
        if (!/^[a-z]/.test(id)) { flash("error", "Start the name with a letter"); return; }
        void call("plan-save", { plan: { id, name: name.slice(0, 48), description: "Saved from the panel", rows } }, "Saved " + name + ": " + rows.length + " rows");
      } }, [
        el("label", null, [el("span", { text: "Save the bots in the game as a plan" }), el("input", {
          type: "text", value: form.planName, placeholder: "Plan name", maxlength: 48, oninput: event => { form.planName = event.target.value; },
        })]),
        el("button", { type: "submit", disabled: !online || !(data.bots || []).length, text: "Save bots as plan" }),
      ]);
    }

    async function select(username) {
      selected = username;
      detail = null;
      render();
      if (username) await loadDetail();
    }

    async function loadDetail() {
      if (!selected) return;
      const name = selected;
      try {
        const response = await api("/api/script-bots/bot?username=" + encodeURIComponent(name));
        if (selected !== name) return;
        detail = response.ok ? response.body : null;
        if (!response.ok) flash("error", (response.body && response.body.error) || "HTTP " + response.status);
      } catch {
        detail = null;
      }
      if (!container.contains(document.activeElement) || document.activeElement === document.body) render();
    }

    function render() {
      if (!data) {
        container.replaceChildren(el("p", { className: "empty", text: "Loading…" }));
        return;
      }
      if (!data.available) {
        container.replaceChildren(el("p", { className: "host-player-empty", text: data.error || "The ScriptBots plugin is not running." }));
        return;
      }
      const bot = selected && botOf(selected);
      if (selected && !bot) selected = null;
      container.replaceChildren(el("div", { className: "script-bots sb-layout" }, [
        el("p", { className: "script-bots-note", text: "Bots of the ScriptBots framework: each runs one bot script and plays only through client clicks. Bots (legacy) is the PlayerBots framework." }),
        el("div", { className: "sb-cols" }, [botList(), bot ? botPane(bot) : deployPane()]),
      ]));
    }

    async function refresh() {
      try {
        const response = await api("/api/script-bots");
        data = response.ok ? response.body : { available: false, error: (response.body && response.body.error) || "HTTP " + response.status };
      } catch (error) {
        data = { available: false, error: error.message };
      }
      // A redraw while typing would lose focus: only when nothing in the panel is focused.
      if (!container.contains(document.activeElement) || document.activeElement === document.body) render();
      if (selected) void loadDetail();
    }

    render();
    return {
      // Called on every status poll too: only a change restarts the refresh.
      show(visible, serverOnline) {
        const changed = online !== !!serverOnline;
        online = !!serverOnline;
        if (visible && timer && !changed) return;
        clearInterval(timer);
        timer = null;
        if (!visible) return;
        void refresh();
        timer = setInterval(() => { void refresh(); }, REFRESH_MS);
      },
      refresh,
    };
  },
};
