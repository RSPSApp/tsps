"use strict";
// The Bots section of the host panel: deploy bot scripts and bot plans on new bots or on players,
// set their parameters, and make and edit plans. It talks to /api/bot-scripts (BotScripts.WorldAdmin.js)
// and draws with the page's own theme variables. Three views: Running (the bots in the game),
// Scripts (pick one, set its parameters, run it) and Plans (run, edit or make a plan).
//
//   window.LocalBotsPanel.mount(container, { api, flash }) -> (visible, serverOnline) => void
(function () {
  var STYLE = [
    ".bp{display:flex;flex-direction:column;gap:12px;color:var(--text)}",
    ".bp-tabs{display:flex;gap:6px;border-bottom:1px solid var(--rule);padding-bottom:8px}",
    ".bp button{font:inherit;color:var(--text);background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:6px 12px;cursor:pointer}",
    ".bp button:hover:not(:disabled){border-color:var(--accent)}.bp button:disabled{opacity:.5;cursor:default}",
    ".bp button[aria-selected=true],.bp button.primary{background:var(--accent);color:#16171a;border-color:var(--accent);font-weight:600}",
    ".bp button.danger{color:var(--error)}.bp button.small{padding:2px 8px;font-size:.85em}",
    ".bp-body{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:14px;align-items:start}",
    "@media(max-width:800px){.bp-body{grid-template-columns:1fr}}",
    ".bp-list{display:flex;flex-direction:column;gap:2px;max-height:68vh;overflow:auto;border:1px solid var(--rule);border-radius:8px;padding:6px;background:var(--panel-deep)}",
    ".bp-list input[type=search]{margin-bottom:6px}",
    ".bp-group{margin:8px 4px 2px;color:var(--muted);font-size:.78em;text-transform:uppercase;letter-spacing:.06em}",
    ".bp-item{display:flex;justify-content:space-between;gap:8px;text-align:left;width:100%;border:1px solid transparent!important;background:transparent!important}",
    ".bp-item[aria-selected=true]{background:var(--info-bg)!important;border-color:var(--accent)!important;color:var(--text)!important;font-weight:400!important}",
    ".bp-item small,.bp-muted{color:var(--muted)}",
    ".bp-card{border:1px solid var(--rule);border-radius:8px;padding:14px;background:var(--panel);display:flex;flex-direction:column;gap:12px}",
    ".bp-card h3{margin:0;font-size:1.1em}.bp-card p{margin:0}",
    ".bp-section{display:flex;flex-direction:column;gap:8px;border-top:1px solid var(--rule);padding-top:10px}",
    ".bp-section>h4{margin:0;color:var(--muted);font-size:.8em;text-transform:uppercase;letter-spacing:.06em}",
    ".bp-field{display:grid;grid-template-columns:150px 1fr;gap:8px;align-items:center}",
    ".bp-field>label{color:var(--muted)}.bp-field .hint{grid-column:2;color:var(--muted);font-size:.82em;margin-top:-4px}",
    ".bp-seg{display:inline-flex;gap:0}.bp-seg button{border-radius:0}.bp-seg button:first-child{border-radius:6px 0 0 6px}.bp-seg button:last-child{border-radius:0 6px 6px 0}",
    ".bp input[type=text],.bp input[type=number],.bp input[type=search],.bp select,.bp textarea{font:inherit;color:var(--text);background:var(--field);border:1px solid var(--line);border-radius:6px;padding:5px 8px;min-width:0;width:100%;box-sizing:border-box}",
    ".bp-tile{display:flex;gap:6px}.bp-tile input{width:80px}",
    ".bp-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}",
    ".bp-actions{display:flex;gap:8px;flex-wrap:wrap}",
    ".bp-row input,.bp-row select{width:auto;flex:1 1 120px}",
    ".bp-players{display:flex;flex-wrap:wrap;gap:6px}.bp-chip{border:1px solid var(--line);border-radius:14px;padding:2px 10px;cursor:pointer;background:var(--panel-deep)}",
    ".bp-chip[aria-pressed=true]{background:var(--edited-bg);border-color:var(--edited);color:var(--edited)}",
    ".bp-table{width:100%;border-collapse:collapse}.bp-table td,.bp-table th{padding:4px 6px;border-bottom:1px solid var(--rule);text-align:left;vertical-align:top}",
    ".bp-plan-row{border:1px solid var(--rule);border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:8px;background:var(--panel-deep)}",
    ".bp-note{padding:8px 10px;border-radius:6px;background:var(--info-bg)}.bp-note.bad{background:var(--error-bg);color:var(--error)}.bp-note.ok{background:var(--edited-bg);color:var(--edited)}",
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

  var pretty = function (id) { return String(id == null ? "" : id).replace(/_/g, " ").replace(/^./, function (c) { return c.toUpperCase(); }); };
  var GROUPS = { world: "World", skilling: "Skilling", combat: "Combat", pvp: "PvP", minigame: "Minigames", other: "Other" };
  /** A row's count with a "$name" replaced by the plan setting's value (as set, else its default). */
  function resolved(value, plan, values) {
    var name = typeof value === "string" && value.charAt(0) === "$" ? value.slice(1) : null;
    if (!name || !plan.variables || !plan.variables[name]) return value;
    return values[name] !== undefined ? values[name] : plan.variables[name].default;
  }
  var VAR_TYPES = ["number", "choice", "boolean", "string", "tile"];

  // ---- parameter forms: one input per parameter spec ------------------------------------------

  /** One labelled input for a parameter spec; `get`/`set` read and write the value in `values`. */
  function paramInput(key, spec, values, onChange) {
    var value = values[key] !== undefined ? values[key] : spec.default;
    var type = spec.type || "string";
    var input;
    function change(next) {
      if (next === undefined || next === "") delete values[key]; else values[key] = next;
      if (onChange) onChange(key, next);
    }
    if (type === "boolean") {
      input = el("input", { type: "checkbox", onchange: function (e) { change(e.target.checked); } });
      input.checked = value === true;
    } else if (type === "choice") {
      input = el("select", { onchange: function (e) { change(e.target.value); } }, (spec.choices || []).map(function (choice) {
        var option = el("option", { value: choice, text: pretty(choice) });
        option.selected = String(value) === String(choice);
        return option;
      }));
    } else if (type === "number") {
      input = el("input", { type: "number", min: spec.min, max: spec.max, step: spec.step || 1, onchange: function (e) { change(e.target.value === "" ? undefined : Number(e.target.value)); } });
      input.value = value === undefined ? "" : value;
    } else if (type === "tile") {
      var tile = Object.assign({ x: "", y: "", z: 0 }, value && typeof value === "object" ? value : {});
      var fields = ["x", "y", "z"].map(function (axis) {
        var field = el("input", { type: "number", min: 0, "aria-label": key + " " + axis, placeholder: axis, onchange: function () {
          tile[axis] = field.value === "" ? "" : Number(field.value);
          change(tile.x === "" || tile.y === "" ? undefined : { x: tile.x, y: tile.y, z: tile.z === "" ? 0 : tile.z });
        } });
        field.value = tile[axis];
        return field;
      });
      input = el("div", { class: "bp-tile" }, fields);
    } else {
      var isList = type === "list";
      input = el("input", { type: "text", onchange: function (e) {
        var text = e.target.value.trim();
        change(!text ? undefined : isList ? text.split(",").map(function (part) { return part.trim(); }).filter(Boolean) : text);
      } });
      input.value = Array.isArray(value) ? value.join(", ") : value == null ? "" : value;
    }
    var hint = [spec.min !== undefined && spec.max !== undefined ? "from " + spec.min + " to " + spec.max : "", spec.description || ""].filter(Boolean).join(". ");
    return el("div", { class: "bp-field" }, [el("label", { text: spec.label || pretty(key) }), input, hint ? el("span", { class: "hint", text: hint }) : null]);
  }

  function paramsForm(specs, values, onChange) {
    var keys = Object.keys(specs || {});
    if (!keys.length) return el("p", { class: "bp-muted", text: "This script has no settings." });
    return el("div", { class: "bp-section-body", style: "display:flex;flex-direction:column;gap:8px" }, keys.map(function (key) { return paramInput(key, specs[key], values, onChange); }));
  }

  // ---- who runs it: new bots, or players ------------------------------------------------------

  /** The "Run on" picker. `target` = { kind: "bots"|"players", count, location, players: [] }. */
  function targetPicker(target, data, rerender, forPlan) {
    var seg = el("div", { class: "bp-seg", role: "group", "aria-label": "Run on" }, [["bots", "New bots"], ["players", "Players in the game"]].map(function (entry) {
      return el("button", { type: "button", "aria-selected": String(target.kind === entry[0]), onclick: function () { target.kind = entry[0]; rerender(); }, text: entry[1] });
    }));
    var body;
    if (target.kind === "bots") {
      var count = el("input", { type: "number", min: 1, max: data.maxDeployCount, onchange: function (e) { target.count = Math.max(1, Math.min(data.maxDeployCount, Number(e.target.value) || 1)); } });
      count.value = target.count;
      var tile = { x: target.location.x, y: target.location.y, z: target.location.z };
      var spec = { type: "tile", label: "Log in at" };
      var holder = { at: tile };
      body = [
        forPlan ? null : el("div", { class: "bp-field" }, [el("label", { text: "How many" }), count, el("span", { class: "hint", text: "Up to " + data.maxDeployCount + " at once" })]),
        paramInput("at", forPlan ? { type: "tile", label: "Log in at (rows without a place)" } : spec, holder, function () { if (holder.at) target.location = holder.at; }),
      ];
    } else {
      var online = data.players.filter(function (p) { return !p.bot; }).concat(data.players.filter(function (p) { return p.bot; }));
      var text = el("input", { type: "text", placeholder: "Names, comma apart", onchange: function (e) {
        target.players = e.target.value.split(",").map(function (n) { return n.trim(); }).filter(Boolean);
        rerender();
      } });
      text.value = target.players.join(", ");
      body = [
        el("div", { class: "bp-players", role: "group", "aria-label": "Players online" }, online.length ? online.map(function (p) {
          var on = target.players.indexOf(p.username) >= 0;
          return el("button", { type: "button", class: "bp-chip", "aria-pressed": String(on), title: p.bot ? "A bot: its script is replaced" : "A player: the script runs on their character", onclick: function () {
            target.players = on ? target.players.filter(function (n) { return n !== p.username; }) : target.players.concat(p.username);
            rerender();
          }, text: p.name + (p.bot ? " (bot)" : "") });
        }) : el("span", { class: "bp-muted", text: "Nobody is online. Type names below." })),
        el("div", { class: "bp-field" }, [el("label", { text: "Or type names" }), text]),
        el("p", { class: "bp-muted", text: "Each player runs their own copy of the script, on their own character." }),
      ];
    }
    return el("div", { class: "bp-section" }, [el("h4", { text: "Run on" }), seg].concat(body));
  }

  function newTarget(data) {
    return { kind: "bots", count: 1, location: Object.assign({}, data.defaultLocation), players: [] };
  }

  /** The request body fields that say who runs it. */
  function targetBody(target) {
    return target.kind === "players" ? { target: "players", players: target.players } : { target: "bots", count: target.count, location: target.location };
  }

  // ---- the panel -----------------------------------------------------------------------------

  function mount(container, host) {
    if (!document.getElementById("bots-panel-style")) document.head.append(el("style", { id: "bots-panel-style", text: STYLE }));
    var api = host.api, flash = host.flash;
    var ui = { tab: "running", data: null, selected: { running: null, scripts: null, plans: null }, drafts: {}, targets: {}, editor: null, filter: "", note: null, visible: false, online: true, busy: false };
    var timer = null;

    function call(path, body) {
      return api(path, body).then(function (res) {
        if (!res.ok) throw new Error((res.body && (res.body.error || res.body.message)) || "Request failed (" + res.status + ")");
        return res.body;
      });
    }
    function run(path, body, done) {
      ui.busy = true;
      return call(path, body).then(function (result) {
        ui.busy = false;
        if (done) done(result);
        return refresh();
      }).catch(function (error) {
        ui.busy = false;
        ui.note = { bad: true, text: error.message };
        draw();
      });
    }
    function refresh() {
      return call("/api/bot-scripts/overview").then(function (data) { ui.data = data; draw(); }).catch(function (error) {
        ui.note = { bad: true, text: error.message };
        draw();
      });
    }
    function say(text, bad) { ui.note = { bad: !!bad, ok: !bad, text: text }; draw(); }
    function targetOf(key) { return ui.targets[key] || (ui.targets[key] = newTarget(ui.data)); }
    function draftOf(key) { return ui.drafts[key] || (ui.drafts[key] = {}); }
    function scriptById(id) { return ui.data.scripts.filter(function (s) { return s.id === id; })[0] || null; }

    // ----- Running -----
    function running() {
      var bots = ui.data.bots;
      var bot = bots.filter(function (b) { return b.username === ui.selected.running; })[0] || null;
      var list = el("div", { class: "bp-list", role: "listbox", "aria-label": "Bots in the game" }, bots.length ? bots.map(function (b) {
        return el("button", { type: "button", class: "bp-item", role: "option", "aria-selected": String(!!bot && b.username === bot.username), onclick: function () { ui.selected.running = b.username; draw(); } },
          [el("span", { text: b.name }), el("small", { text: b.playing || pretty(b.script.id) })]);
      }) : el("p", { class: "bp-muted", text: "No bots yet. Run a script on new bots from Scripts or Plans." }));
      var detail;
      if (!bot) {
        detail = el("div", { class: "bp-card" }, [el("h3", { text: "Bots in the game" }), el("p", { class: "bp-muted", text: bots.length + " running. Pick one to change its script and settings." }),
          el("div", { class: "bp-actions" }, [el("button", { type: "button", class: "danger", disabled: !bots.length, onclick: function () { if (confirm("Log out all " + bots.length + " bots?")) run("/api/bot-scripts/bot", { action: "removeall" }, function (r) { say("Logged out " + r.removed.length + " bots"); }); }, text: "Log everyone out" })]),
          planRunsCard(),
          stopPlayerCard()]);
      } else {
        var script = scriptById(bot.script.id);
        var scriptSelect = el("select", { "aria-label": "Script" }, ui.data.scripts.map(function (s) {
          var option = el("option", { value: s.id, text: s.name });
          option.selected = s.id === bot.script.id;
          return option;
        }));
        detail = el("div", { class: "bp-card" }, [
          el("h3", { text: bot.name }),
          el("p", { class: "bp-muted", text: (bot.held ? "Held still. " : "") + (bot.playing || bot.status || bot.state) + " · at " + bot.at.x + ", " + bot.at.y }),
          bot.lastError ? el("p", { class: "bp-note bad", text: bot.lastError }) : null,
          el("div", { class: "bp-section" }, [el("h4", { text: "Script" }), el("div", { class: "bp-row" }, [scriptSelect,
            el("button", { type: "button", onclick: function () { run("/api/bot-scripts/bot", { username: bot.username, action: "assign", script: scriptSelect.value }, function () { say(bot.name + " now runs " + scriptSelect.value); }); }, text: "Switch script" })])]),
          el("div", { class: "bp-section" }, [el("h4", { text: "Settings (change while it runs)" }),
            script ? paramsForm(script.params, bot.script.params || {}, function (key, value) {
              var one = {}; one[key] = value === undefined ? script.params[key].default : value;
              call("/api/bot-scripts/bot", { username: bot.username, action: "params", params: one }).then(function () { flash("info", bot.name + ": " + (script.params[key].label || key) + " updated"); }).catch(function (e) { say(e.message, true); });
            }) : null]),
          watchSection(bot),
          el("div", { class: "bp-actions" }, [
            el("button", { type: "button", onclick: function () { run("/api/bot-scripts/bot", { username: bot.username, action: bot.held ? "release" : "hold" }, function () { say(bot.held ? bot.name + " runs its script again" : bot.name + " holds still"); }); }, text: bot.held ? "Release" : "Hold still" }),
            el("button", { type: "button", class: "danger", onclick: function () { run("/api/bot-scripts/bot", { username: bot.username, action: "remove" }, function () { ui.selected.running = null; say("Logged out " + bot.name); }); }, text: "Log out" }),
          ]),
        ]);
      }
      return el("div", { class: "bp-body" }, [list, detail]);
    }

    /** Watch a bot from your own logged-in player (read-only: your client shows the bot's view). */
    function watchSection(bot) {
      var real = ui.data.players.filter(function (p) { return !p.bot; });
      if (bot.watchedBy) {
        return el("div", { class: "bp-section" }, [el("h4", { text: "Watch" }), el("div", { class: "bp-row" }, [
          el("span", { text: bot.watchedBy + " is watching" }),
          el("button", { type: "button", onclick: function () { run("/api/bot-scripts/unwatch", { viewer: bot.watchedBy }, function () { say("Stopped watching " + bot.name); }); }, text: "Stop watching" })])]);
      }
      var select = el("select", { "aria-label": "Watch as" }, real.map(function (p) { return el("option", { value: p.username, text: p.name }); }));
      return el("div", { class: "bp-section" }, [el("h4", { text: "Watch" }),
        el("p", { class: "bp-muted", text: real.length ? "Your game client shows this bot, read-only. Log in to the game first if you are not listed." : "Log in to the game with your client to watch a bot." }),
        el("div", { class: "bp-row" }, [select, el("button", { type: "button", disabled: !real.length, onclick: function () {
          run("/api/bot-scripts/watch", { bot: bot.username, viewer: select.value }, function () { say(select.value + " is watching " + bot.name); });
        }, text: "Watch" })])]);
    }

    /** Every plan that runs (copies, waiting ones too), each with Stop, and Stop all. */
    function planRunsCard() {
      var copies = [];
      ui.data.plans.forEach(function (p) { (p.instances || []).forEach(function (c) { copies.push(c); }); });
      return el("div", { class: "bp-section" }, [el("h4", { text: "Plan runs (" + copies.length + ")" }),
        copies.length ? null : el("p", { class: "bp-muted", text: "Nothing runs. Run a plan from Plans: a plan with a trigger waits for it." })]
        .concat(copies.map(function (c) {
          return el("div", { class: "bp-row" }, [
            el("span", { text: c.name + ": " + (c.trigger ? "waiting for " + c.trigger.id + ", " : "") + c.bots.length + " bots" + (c.players.length ? ", " + c.players.length + " players" : "") }),
            el("button", { type: "button", class: "danger", onclick: function () { run("/api/bot-scripts/plan/stop", { id: c.name }, function (r) { say("Stopped " + c.name + ": " + r.removed.length + " bots logged out"); }); }, text: "Stop" })]);
        }), copies.length > 1 ? [el("div", { class: "bp-actions" }, [el("button", { type: "button", class: "danger", onclick: function () {
          if (confirm("Stop all " + copies.length + " plan runs?")) run("/api/bot-scripts/plan/stop-all", {}, function (r) { say("Stopped " + r.instances.length + " runs: " + r.removed.length + " bots logged out"); });
        }, text: "Stop all runs" })])] : []).filter(Boolean));
    }

    function stopPlayerCard() {
      var real = ui.data.players.filter(function (p) { return !p.bot; });
      var select = el("select", { "aria-label": "Player" }, real.map(function (p) { return el("option", { value: p.username, text: p.name }); }));
      return el("div", { class: "bp-section" }, [el("h4", { text: "A script running on a player" }),
        el("p", { class: "bp-muted", text: "Scripts you run on players (not bots) end when they finish. Stop one here." }),
        el("div", { class: "bp-row" }, [select, el("button", { type: "button", disabled: !real.length, onclick: function () { run("/api/bot-scripts/bot", { username: select.value, action: "stop" }, function () { say("Stopped the script on " + select.value); }); }, text: "Stop it" })])]);
    }

    // ----- Scripts -----
    function scripts() {
      var filter = ui.filter.toLowerCase();
      var visible = ui.data.scripts.filter(function (s) { return !filter || (s.name + " " + s.id + " " + s.description).toLowerCase().indexOf(filter) >= 0; });
      var script = scriptById(ui.selected.scripts);
      var search = el("input", { type: "search", placeholder: "Find a script", "aria-label": "Find a script", oninput: function (e) { ui.filter = e.target.value; var pos = e.target.selectionStart; draw(); var again = container.querySelector("input[type=search]"); again.focus(); again.setSelectionRange(pos, pos); } });
      search.value = ui.filter;
      var items = [search];
      var last = null;
      visible.slice().sort(function (a, b) { return (a.group + a.name).localeCompare(b.group + b.name); }).forEach(function (s) {
        if (s.group !== last) { items.push(el("div", { class: "bp-group", text: GROUPS[s.group] || pretty(s.group) })); last = s.group; }
        items.push(el("button", { type: "button", class: "bp-item", role: "option", "aria-selected": String(!!script && s.id === script.id), onclick: function () { ui.selected.scripts = s.id; draw(); } }, [el("span", { text: s.name })]));
      });
      var detail;
      if (!script) {
        detail = el("div", { class: "bp-card" }, [el("h3", { text: "Bot scripts" }), el("p", { class: "bp-muted", text: "Pick a script, set it up, then run it on new bots or on players." })]);
      } else {
        var draft = draftOf("script:" + script.id);
        var target = targetOf("script:" + script.id);
        var ready = target.kind === "bots" || target.players.length > 0;
        detail = el("div", { class: "bp-card" }, [
          el("h3", { text: script.name }), script.description ? el("p", { class: "bp-muted", text: script.description }) : null,
          targetPicker(target, ui.data, draw),
          el("div", { class: "bp-section" }, [el("h4", { text: "Settings" }), paramsForm(script.params, draft)]),
          el("div", { class: "bp-actions" }, [
            el("button", { type: "button", class: "primary", disabled: ui.busy || !ready, title: ready ? "" : "Pick at least one player", onclick: function () {
              var waits = target.kind === "bots" ? triggerPicked("script:" + script.id) : null;
              run("/api/bot-scripts/run", Object.assign({ script: script.id, params: draft }, waits ? { trigger: waits.id, ask: waits.ask } : {}, targetBody(target)), function (r) {
                var problems = (r.problems || []).join("; ");
                say(r.played ? script.name + " runs on " + r.played.length + " players" + (problems ? ". " + problems : "") : r.waiting ? script.name + " runs as " + r.instance + ", waiting for " + r.waiting : "Logged in " + r.spawned.length + " bots on " + script.name + (problems ? ". " + problems : ""), !!problems && !(r.played || r.spawned || r.waiting).length);
              });
            }, text: target.kind === "players" ? "Run on " + (target.players.length || "…") + " player(s)" : triggerPicked("script:" + script.id) ? "Run, waiting for " + triggerPicked("script:" + script.id).id : "Log in " + target.count + " bot(s)" }),
            el("button", { type: "button", onclick: function () { delete ui.drafts["script:" + script.id]; draw(); }, text: "Reset settings" }),
          ]),
          target.kind === "bots" ? scriptTriggerSection(script) : null,
        ]);
      }
      return el("div", { class: "bp-body" }, [el("div", { class: "bp-list", role: "listbox", "aria-label": "Scripts" }, items), detail]);
    }

    // ----- Plans -----
    function plans() {
      if (ui.editor) return planEditor();
      var plan = ui.data.plans.filter(function (p) { return p.id === ui.selected.plans; })[0] || null;
      var list = el("div", { class: "bp-list", role: "listbox", "aria-label": "Plans" }, [
        el("button", { type: "button", class: "primary", onclick: function () { ui.editor = { fresh: true, id: "", name: "", description: "", variables: {}, rows: [{ script: ui.data.scripts[0] && ui.data.scripts[0].id, count: 1, params: {} }] }; draw(); }, text: "+ New plan" }),
      ].concat(ui.data.plans.map(function (p) {
        return el("button", { type: "button", class: "bp-item", role: "option", "aria-selected": String(!!plan && p.id === plan.id), onclick: function () { ui.selected.plans = p.id; draw(); } },
          [el("span", { text: p.name }), el("small", { text: p.instances && p.instances.length ? p.instances.length + " running" : p.rows.reduce(function (n, r) { return n + (r.players ? r.players.length : Number(resolved(r.count, p, {})) || 0); }, 0) + " bots" })]);
      })));
      var detail;
      if (!plan) {
        detail = el("div", { class: "bp-card" }, [el("h3", { text: "Bot plans" }), el("p", { class: "bp-muted", text: "A plan is a set of scripts with how many run each and where. Pick one to run it, or make a new plan." })]);
      } else {
        var vars = draftOf("plan:" + plan.id);
        var target = targetOf("plan:" + plan.id);
        var ready = target.kind === "bots" || target.players.length > 0;
        var preview = el("div", { class: "bp-note", text: "Checking…" });
        call("/api/bot-scripts/plan/parameters", { id: plan.id, variables: vars }).then(function (r) {
          (r.rows || []).forEach(function (row) {
            var cell = container.querySelector('td[data-row="' + row.row + '"]');
            if (!cell) return;
            cell.textContent = row.params.map(function (p) {
              var value = p.value === undefined ? "–" : typeof p.value === "object" ? JSON.stringify(p.value) : String(p.value);
              return p.label + " " + value + (p.variable ? " ($" + p.variable + ")" : p.set ? "" : " (default)");
            }).join(" · ") || "no settings";
          });
        }).catch(function () { /* the preview below says what is wrong */ });
        var chosen = planTrigger(plan);
        call("/api/bot-scripts/plan/preview", Object.assign({ id: plan.id, variables: vars }, chosen.id ? { trigger: chosen.id, ask: chosen.ask } : { trigger: "now" }, targetBody(target))).then(function (r) {
          preview.replaceChildren(el("strong", { text: r.waits ? "Waits for " + r.waits + ", then fills up to " + r.bots + " bots. " : "Would log in " + r.bots + " bots" + (r.players ? " and use " + r.players + " players" : "") + ". " }),
            r.problems && r.problems.length ? r.problems.join("; ") : (r.rows || []).map(function (row) { return row.count + " " + row.script; }).join(", "));
          if (r.problems && r.problems.length) preview.className = "bp-note bad";
        }).catch(function (e) { preview.className = "bp-note bad"; preview.textContent = e.message; });
        detail = el("div", { class: "bp-card" }, [
          el("h3", { text: plan.name }), plan.description ? el("p", { class: "bp-muted", text: plan.description }) : null,
          el("table", { class: "bp-table" }, [el("tbody", {}, plan.rows.map(function (row, index) {
            var s = scriptById(row.script);
            // Its script's parameters as this plan sets them, filled in below (sdk.plan.parameters).
            var params = el("td", { class: "bp-muted", "data-row": String(index), text: "…" });
            return el("tr", {}, [el("td", { text: (row.players ? row.players.length : resolved(row.count, plan, vars)) + "×" }), el("td", { text: s ? s.name : row.script || "setup only" }),
              el("td", { class: "bp-muted", text: row.players ? row.players.join(", ") : row.location ? row.location.x + ", " + row.location.y : "where you run it" }), params]);
          }))]),
          Object.keys(plan.variables || {}).length ? el("div", { class: "bp-section" }, [el("h4", { text: "Plan settings" }), paramsForm(plan.variables, vars, draw)]) : null,
          planTriggerSection(plan),
          el("h4", { text: "Run" }),
          targetPicker(target, ui.data, draw, true),
          preview,
          runsSection(plan),
          el("div", { class: "bp-actions" }, [
            el("button", { type: "button", class: "primary", disabled: ui.busy || !ready, onclick: function () {
              var chosen = target.kind === "players" ? null : planTrigger(plan);
              run("/api/bot-scripts/plan/run", Object.assign({ id: plan.id, variables: vars }, chosen && chosen.id ? { trigger: chosen.id, ask: chosen.ask } : { trigger: "now" }, targetBody(target)), function (r) {
                say(r.instance + (r.waiting ? ": waiting for " + r.waiting : ": " + (r.players && r.players.length ? r.players.length + " players" : r.bots.length + " bots")) + (r.problems.length ? ". " + r.problems[0] : ""), false);
              });
            }, text: target.kind === "players" ? "Run on players" : "Run" }),
            el("button", { type: "button", onclick: function () { ui.editor = JSON.parse(JSON.stringify(Object.assign({ variables: {} }, plan))); ui.editor.fresh = false; draw(); }, text: "Edit" }),
            el("button", { type: "button", class: "danger", onclick: function () { if (confirm("Delete the plan " + plan.name + "?")) run("/api/bot-scripts/plan/delete", { id: plan.id }, function () { ui.selected.plans = null; say("Deleted " + plan.name); }); }, text: "Delete" }),
          ]),
        ]);
      }
      return el("div", { class: "bp-body" }, [list, detail]);
    }

    /** The trigger a script or plan run waits for (`key`'s draft), or null to run now: { id, ask }. */
    function triggerPicked(key) {
      var id = ui.drafts["trigger:" + key];
      if (!id || id === "now") return null;
      var ask = ui.drafts["asktrigger:" + key];
      return { id: id, ask: ask === undefined ? false : !!ask };
    }

    /** One trigger picker: "Now" (log in at once) or any trigger, and whether it asks the waiting player first. */
    function triggerPicker(key, current, defaultAsk, onchange) {
      var options = [{ id: "now", name: "Now (log the bots in at once)" }].concat((ui.data.triggers || []).map(function (t) { return { id: t.id, name: t.name || t.id }; }));
      var pick = el("select", { "aria-label": "Trigger", onchange: function (e) { ui.drafts["trigger:" + key] = e.target.value; ui.drafts["asktrigger:" + key] = undefined; draw(); if (onchange) onchange(); } }, options.map(function (t) {
        var option = el("option", { value: t.id, text: t.name });
        option.selected = t.id === current;
        return option;
      }));
      var ask = el("input", { type: "checkbox", onchange: function (e) { ui.drafts["asktrigger:" + key] = e.target.checked; } });
      var asked = ui.drafts["asktrigger:" + key];
      ask.checked = asked === undefined ? !!defaultAsk : !!asked;
      ui.drafts["asktrigger:" + key] = ask.checked;
      return el("div", { class: "bp-row" }, [pick, current === "now" ? null : el("label", { class: "bp-row" }, [ask, el("span", { text: "Ask the waiting player first" })])]);
    }

    /** A script run with a trigger: its bots log in as the trigger fires, with the settings above. */
    function scriptTriggerSection(script) {
      var current = ui.drafts["trigger:script:" + script.id] || "now";
      return el("div", { class: "bp-section" }, [el("h4", { text: "Trigger" }),
        el("p", { class: "bp-muted", text: current === "now" ? "Log the bots in at once, or pick a trigger: the run then waits and its bots log in when it fires (count and place come from the plan that uses it)." : "The run waits: its bots log in when the trigger fires. Run again for another copy." }),
        triggerPicker("script:" + script.id, current, false)]);
    }

    /** The trigger a plan run uses: the draft's, else the plan's own, else now: { id, ask } (id null: now). */
    function planTrigger(plan) {
      var key = "plan:" + plan.id;
      var drafted = ui.drafts["trigger:" + key];
      var id = drafted === undefined ? (plan.trigger ? plan.trigger.id : "now") : drafted;
      if (id === "now") return { id: null, ask: false };
      var asked = ui.drafts["asktrigger:" + key];
      return { id: id, ask: asked === undefined ? !!(plan.trigger && plan.trigger.id === id && plan.trigger.ask) : !!asked };
    }

    /** A plan's trigger argument: its own by default, "Now" for no trigger, or any other trigger. */
    function planTriggerSection(plan) {
      var chosen = planTrigger(plan);
      var trigger = (ui.data.triggers || []).filter(function (t) { return t.id === chosen.id; })[0];
      return el("div", { class: "bp-section" }, [el("h4", { text: "Trigger" }),
        el("p", { class: "bp-muted", text: chosen.id ? (trigger && trigger.description ? trigger.description + " " : "") + "Run waits for it: its bots log in as it fires and leave when no one is left." : "No trigger: Run logs the bots in at once." }),
        triggerPicker("plan:" + plan.id, chosen.id || "now", chosen.ask)]);
    }

    /** The copies of a plan that run (castle-wars_1...), each with Stop. */
    function runsSection(plan) {
      var copies = plan.instances || [];
      if (!copies.length) return null;
      return el("div", { class: "bp-section" }, [el("h4", { text: "Running (" + copies.length + ")" })].concat(copies.map(function (c) {
        return el("div", { class: "bp-row" }, [
          el("span", { text: c.name + ": " + (c.trigger ? "waiting for " + c.trigger.id + ", " : "") + c.bots.length + " bots" + (c.players.length ? ", " + c.players.length + " players" : "") }),
          el("button", { type: "button", class: "danger", onclick: function () { run("/api/bot-scripts/plan/stop", { id: c.name }, function (r) { say("Stopped " + c.name + ": " + r.removed.length + " bots logged out"); }); }, text: "Stop" })]);
      })));
    }

    function planEditor() {
      var plan = ui.editor;
      var scriptsAll = ui.data.scripts;
      var name = el("input", { type: "text", maxlength: 48, oninput: function (e) {
        plan.name = e.target.value;
        if (plan.fresh) plan.id = plan.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
      } });
      name.value = plan.name;
      var description = el("input", { type: "text", maxlength: 200, oninput: function (e) { plan.description = e.target.value; } });
      description.value = plan.description || "";
      var rowCards = plan.rows.map(function (row, index) {
        var script = scriptById(row.script);
        var pick = el("select", { "aria-label": "Script of row " + (index + 1), onchange: function (e) { row.script = e.target.value; row.params = {}; draw(); } }, scriptsAll.map(function (s) {
          var option = el("option", { value: s.id, text: s.name });
          option.selected = s.id === row.script;
          return option;
        }));
        var count = el("input", { type: "text", "aria-label": "How many", placeholder: "1, or $variable", style: "width:110px", onchange: function (e) {
          var text = e.target.value.trim();
          row.count = /^\$/.test(text) ? text : Number(text) || 1;
        } });
        count.value = row.count === undefined ? "" : row.count;
        var tile = { at: row.location };
        return el("div", { class: "bp-plan-row" }, [
          el("div", { class: "bp-row" }, [el("strong", { text: "Row " + (index + 1) }), pick, row.players ? el("span", { class: "bp-muted", text: "players: " + row.players.join(", ") }) : [el("span", { class: "bp-muted", text: "×" }), count],
            el("button", { type: "button", class: "small danger", disabled: plan.rows.length < 2, onclick: function () { plan.rows.splice(index, 1); draw(); }, text: "Remove" })]),
          paramInput("at", { type: "tile", label: "Where (optional)" }, tile, function () { row.location = tile.at; }),
          script ? el("details", {}, [el("summary", { text: "Settings of " + script.name }), paramsForm(script.params, row.params || (row.params = {}), null)]) : null,
        ]);
      });
      var variables = Object.keys(plan.variables || {}).map(function (key) {
        var spec = plan.variables[key];
        var type = el("select", { "aria-label": "Type of " + key, onchange: function (e) { spec.type = e.target.value; if (spec.type === "choice" && !spec.choices) spec.choices = ["a", "b"]; draw(); } }, VAR_TYPES.map(function (t) { var o = el("option", { value: t, text: t }); o.selected = spec.type === t; return o; }));
        var label = el("input", { type: "text", "aria-label": "Label of " + key, placeholder: "Label", onchange: function (e) { spec.label = e.target.value; } });
        label.value = spec.label || "";
        var def = el("input", { type: spec.type === "number" ? "number" : "text", "aria-label": "Default of " + key, placeholder: "Default", onchange: function (e) { spec.default = spec.type === "number" ? Number(e.target.value) : spec.type === "boolean" ? e.target.value === "true" : e.target.value; } });
        def.value = spec.default === undefined ? "" : spec.default;
        var choices = spec.type === "choice" ? el("input", { type: "text", "aria-label": "Choices of " + key, placeholder: "Choices, comma apart", onchange: function (e) { spec.choices = e.target.value.split(",").map(function (c) { return c.trim(); }).filter(Boolean); } }) : null;
        if (choices) choices.value = (spec.choices || []).join(", ");
        return el("div", { class: "bp-row" }, [el("code", { text: "$" + key }), type, label, def, choices, el("button", { type: "button", class: "small danger", onclick: function () { delete plan.variables[key]; draw(); }, text: "Remove" })]);
      });
      var valid = plan.name.trim() && plan.id && plan.rows.length && plan.rows.every(function (r) { return r.script; });
      var triggerPick = el("select", { onchange: function (e) { plan.trigger = e.target.value ? { id: e.target.value, ask: !!(plan.trigger && plan.trigger.ask) } : null; draw(); } },
        [el("option", { value: "", text: "None: deployed by hand only" })].concat((ui.data.triggers || []).map(function (t) { return el("option", { value: t.id, text: t.name }); })));
      triggerPick.value = plan.trigger ? plan.trigger.id : "";
      var triggerAsk = el("input", { type: "checkbox", disabled: !plan.trigger, onchange: function (e) { if (plan.trigger) plan.trigger.ask = e.target.checked; } });
      triggerAsk.checked = !!(plan.trigger && plan.trigger.ask);
      return el("div", { class: "bp-card" }, [
        el("h3", { text: plan.fresh ? "New plan" : "Edit " + plan.name }),
        el("div", { class: "bp-field" }, [el("label", { text: "Name" }), name]),
        el("div", { class: "bp-field" }, [el("label", { text: "Description" }), description]),
        el("div", { class: "bp-section" }, [el("h4", { text: "Rows: what runs, how many, where" })].concat(rowCards, [el("div", { class: "bp-actions" }, [el("button", { type: "button", onclick: function () { if (plan.rows.length < 12) { plan.rows.push({ script: scriptsAll[0] && scriptsAll[0].id, count: 1, params: {} }); draw(); } }, text: "+ Add a row" })])])),
        el("div", { class: "bp-section" }, [el("h4", { text: "Plan settings (optional, asked when the plan runs)" })].concat(variables, [el("div", { class: "bp-actions" }, [el("button", { type: "button", onclick: function () {
          var n = 1; while (plan.variables["setting" + n]) n++;
          plan.variables["setting" + n] = { type: "number", label: "Setting " + n, default: 1, min: 0, max: 50 };
          draw();
        }, text: "+ Add a setting" }), el("span", { class: "bp-muted", text: "Use it in a row as $name (count or a script setting)." })])])),
        el("div", { class: "bp-section" }, [el("h4", { text: "Trigger (optional): when a run of this plan logs its bots in" }),
          el("div", { class: "bp-field" }, [el("label", { text: "Trigger" }), triggerPick]),
          el("label", { class: "bp-row" }, [triggerAsk, el("span", { text: "Ask the waiting player first by default" })]),
          el("p", { class: "bp-muted", text: "A row's count is how many players the trigger fills that row's place to. Run the plan after saving: it waits for the trigger." })]),
        el("div", { class: "bp-actions" }, [
          el("button", { type: "button", class: "primary", disabled: ui.busy || !valid, onclick: function () {
            var body = { id: plan.id, name: plan.name, description: plan.description, variables: plan.variables, trigger: plan.trigger || null, rows: plan.rows.map(function (r) { return { script: r.script, count: r.count, players: r.players, params: r.params, location: r.location }; }) };
            run("/api/bot-scripts/plan/save", body, function () { ui.selected.plans = plan.id; ui.editor = null; say("Saved " + plan.name); });
          }, text: "Save plan" }),
          el("button", { type: "button", onclick: function () { ui.editor = null; draw(); }, text: "Cancel" }),
        ]),
      ]);
    }

    // ----- frame -----
    function draw() {
      if (!ui.data) { container.replaceChildren(el("p", { class: "bp-muted", text: ui.note ? ui.note.text : "Loading bots…" })); return; }
      var tabs = [["running", "Running (" + ui.data.bots.length + ")"], ["scripts", "Scripts"], ["plans", "Plans"]];
      var focus = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute("aria-label");
      var view = ui.tab === "scripts" ? scripts() : ui.tab === "plans" ? plans() : running();
      container.replaceChildren(el("div", { class: "bp" }, [
        el("div", { class: "bp-tabs", role: "tablist" }, tabs.map(function (t) {
          return el("button", { type: "button", role: "tab", "aria-selected": String(ui.tab === t[0]), onclick: function () { ui.tab = t[0]; ui.editor = null; ui.note = null; draw(); }, text: t[1] });
        })),
        ui.note ? el("div", { class: "bp-note " + (ui.note.bad ? "bad" : ui.note.ok ? "ok" : ""), role: "status", text: ui.note.text }) : null,
        view,
      ]));
      void focus;
    }

    return function update(visible, serverOnline) {
      ui.visible = visible;
      ui.online = serverOnline !== false;
      clearInterval(timer);
      timer = null;
      if (!visible) return;
      if (!ui.online) { container.replaceChildren(el("p", { class: "bp-muted", text: "Start the server to manage bots." })); return; }
      refresh();
      // Keep bots and who is online fresh, but never while a form is being edited.
      timer = setInterval(function () { if (ui.tab === "running" && !ui.busy && !container.contains(document.activeElement)) refresh(); }, 5000);
    };
  }

  window.LocalBotsPanel = { mount: mount };
})();
