"use strict";
// The Bots section of the host panel: deploy bot scripts and bot plans on new bots or on players,
// set their parameters, and make and edit plans. It talks to /api/bot-scripts (BotScripts.WorldAdmin.js)
// and draws with the page's own theme variables. Four tabs: World (the map beside a sidebar: every player, or one player's
// details with a bot's controls), Plans (Run or Edit one, by category; the solo plans, one per script and the only ones
// with Run on: new bots or one player, folded under their own heading), Running and Startup.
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
    ".bp-note{display:flex;gap:8px;align-items:center}.bp-note>span{flex:1}.bp-note>button{border:0!important;background:none!important;padding:0 4px!important;color:inherit!important}",
    ".bp-tabs button[role=tab]{border:0;border-bottom:2px solid transparent;border-radius:0;background:none;color:var(--muted)}",
    ".bp-tabs button[role=tab][aria-selected=true]{background:none;color:var(--text);border-bottom-color:var(--accent);font-weight:600}",
    ".bp-tabs-wrap{flex-wrap:wrap;gap:2px}",
    ".bp-count{display:inline-block;min-width:18px;margin-left:6px;padding:0 6px;border-radius:9px;background:var(--panel-deep);border:1px solid var(--line);font-size:.8em;font-weight:400;text-align:center}",
    ".bp-toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}",
    ".bp-head{display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap}.bp-head>div:first-child{flex:1 1 260px;display:flex;flex-direction:column;gap:4px}",
    ".bp-badge{display:inline-block;font-size:.78em;padding:1px 8px;border-radius:10px;border:1px solid var(--line);color:var(--muted);margin-right:6px}.bp-badge.live{color:var(--edited);border-color:var(--edited)}",
    ".bp-step{display:grid;grid-template-columns:28px 1fr;gap:4px 10px;align-items:start}.bp-step>b{width:24px;height:24px;border-radius:50%;background:var(--panel-deep);border:1px solid var(--line);display:grid;place-items:center;font-size:.8em;color:var(--muted)}",
    ".bp-step>div{display:flex;flex-direction:column;gap:8px;min-width:0}.bp-step h4{margin:2px 0 0;font-size:.95em}",
    ".bp-footer{position:sticky;bottom:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 0 2px;background:var(--panel);border-top:1px solid var(--rule)}",
    ".bp h5{margin:0;color:var(--muted);font-size:.8em;font-weight:600}",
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
  var CATEGORIES = { skilling: "Skilling", combat: "Combat", quests: "Quests", minigames: "Minigames", world: "World life", tools: "Tools" };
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
    } else if (type === "object" || type === "list" || type === "box") {
      // variables inside variables: nested typed inputs (panel/BotsPlans.WorldAdmin.js)
      input = window.LocalBotsPlans.valueInput(spec, values[key], function (next) { change(next); }, key);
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
  function targetPicker(target, data, rerender, forPlan, solo) {
    var single = forPlan && solo;
    var seg = !forPlan || solo ? el("div", { class: "bp-seg", role: "group", "aria-label": "Run on" }, [["bots", "New bots"], ["players", "Players in the game"]].map(function (entry) {
      return el("button", { type: "button", "aria-selected": String(target.kind === entry[0]), onclick: function () { target.kind = entry[0]; rerender(); }, text: entry[1] });
    })) : null;
    var body;
    if (target.kind === "bots") {
      var count = el("input", { type: "number", min: 1, max: data.maxDeployCount, onchange: function (e) { target.count = Math.max(1, Math.min(data.maxDeployCount, Number(e.target.value) || 1)); } });
      count.value = target.count;
      var tile = { x: target.location.x, y: target.location.y, z: target.location.z };
      var spec = { type: "tile", label: "Log in at" };
      var holder = { at: tile };
      body = [
        forPlan ? null : el("div", { class: "bp-field" }, [el("label", { text: "How many" }), count, el("span", { class: "hint", text: "Up to " + data.maxDeployCount + " at once" })]),
        paramInput("at", forPlan ? { type: "tile", label: "Log in at", description: "for rows without a place of their own" } : spec, holder, function () { if (holder.at) target.location = holder.at; }),
      ];
    } else {
      var online = data.players.filter(function (p) { return !p.bot; }).concat(data.players.filter(function (p) { return p.bot; }));
      var text = el("input", { type: "text", placeholder: "A player's name", onchange: function (e) {
        target.players = e.target.value.split(",").map(function (n) { return n.trim(); }).filter(Boolean).slice(0, single ? 1 : 100);
        rerender();
      } });
      text.value = target.players.join(", ");
      body = [
        el("div", { class: "bp-players", role: "group", "aria-label": "Players online" }, online.length ? online.map(function (p) {
          var on = target.players.indexOf(p.username) >= 0;
          return el("button", { type: "button", class: "bp-chip", "aria-pressed": String(on), title: p.bot ? "A bot: its script is replaced" : "A player: the script runs on their character", onclick: function () {
            target.players = on ? target.players.filter(function (n) { return n !== p.username; }) : single ? [p.username] : target.players.concat(p.username);
            rerender();
          }, text: p.name + (p.bot ? " (bot)" : "") });
        }) : el("span", { class: "bp-muted", text: "Nobody is online. Type names below." })),
        el("div", { class: "bp-field" }, [el("label", { text: "Or type names" }), text]),
        el("p", { class: "bp-muted", text: single ? "A solo plan runs on one player, on their own character." : "Each player runs their own copy of the script, on their own character." }),
      ];
    }
    return el("div", { style: "display:flex;flex-direction:column;gap:8px" }, [seg].concat(body));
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
    var ui = { tab: "world", data: null, selected: { running: null, scripts: null, plans: null, runs: null }, drafts: {}, targets: {}, editor: null, filter: "", note: null, visible: false, online: true, busy: false };
    var timer = null;
    // where you were (tab, plan, run) survives a reload of the page
    var SAVED = "tsps.botsPanel";
    try { var was = JSON.parse(localStorage.getItem(SAVED) || "{}"); if (was.tab) ui.tab = was.tab; ui.selected.plans = was.plan || null; ui.selected.runs = was.run || null; ui.planMode = was.planMode; } catch (e) { /* no storage: start fresh */ }
    function remember() { try { localStorage.setItem(SAVED, JSON.stringify({ tab: ui.tab, plan: ui.selected.plans, run: ui.selected.runs, planMode: ui.planMode })); } catch (e) { /* no storage */ } }
    // Escape lets go of the picked player (not while typing in a field)
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape" || !ui.visible || ui.tab !== "world" || !ui.selectedPlayer || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) return;
      ui.selectedPlayer = null; draw();
    });
    /** The World tab with only `run`'s players shown and the map fitted to them. */
    function showRun(run) {
      ui.tab = "world"; ui.selectedPlayer = null; ui.note = null;
      ui.worldFilter = { only: run, text: "" };
      if (ui.map) ui.map.fitted = false;
      draw();
    }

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
    function say(text, bad) {
      if (!bad && flash) { ui.note = null; flash("info", text); draw(); return; }
      ui.note = { bad: !!bad, ok: !bad, text: text }; draw();
    }
    function targetOf(key) { return ui.targets[key] || (ui.targets[key] = newTarget(ui.data)); }
    function draftOf(key) { return ui.drafts[key] || (ui.drafts[key] = {}); }
    function scriptById(id) { return ui.data.scripts.filter(function (s) { return s.id === id; })[0] || null; }

    // ----- A player's controls (shown in the World tab's detail; a bot's script, settings and so on) -----
    function playerControls(username) {
      var bot = ui.data.bots.filter(function (b) { return b.username === username; })[0] || null;
      if (!bot) {
        var known = ((ui.world || {}).players || []).filter(function (p) { return p.username === username; })[0];
        if (known && known.script) {
          return el("div", { class: "bp-section" }, [el("h4", { text: "A script running on a player" }),
            el("p", { class: "bp-muted", text: "Scripts run on players (not bots) end when they finish. Stop it here." }),
            el("button", { type: "button", class: "danger", onclick: function () { run("/api/bot-scripts/bot", { username: username, action: "stop" }, function () { say("Stopped the script on " + username); }); }, text: "Stop its script" })]);
        }
        return el("p", { class: "bp-muted", text: username + " is a player: nothing runs on it." });
      }
      var script = scriptById(bot.script.id);
      var scriptSelect = el("select", { "aria-label": "Script" }, ui.data.scripts.map(function (s) {
        var option = el("option", { value: s.id, text: s.name });
        option.selected = s.id === bot.script.id;
        return option;
      }));
      return el("div", {}, [
        el("p", { class: "bp-muted", text: (bot.held ? "Held still. " : "") + (bot.playing || (bot.status && typeof bot.status === "object" ? bot.status.status : bot.status) || bot.state) }),
        bot.lastError ? el("p", { class: "bp-note bad", text: bot.lastError }) : null,
        el("div", { class: "bp-section" }, [el("h4", { text: "Script" }), el("div", { class: "bp-row" }, [scriptSelect,
          el("button", { type: "button", onclick: function () { run("/api/bot-scripts/bot", { username: bot.username, action: "assign", script: scriptSelect.value }, function () { say(bot.name + " now runs " + scriptSelect.value); }); }, text: "Switch" })])]),
        el("div", { class: "bp-section" }, [el("h4", { text: "Settings (change while it runs)" }),
          script ? paramsForm(script.params, bot.script.params || {}, function (key, value) {
            var one = {}; one[key] = value === undefined ? script.params[key].default : value;
            call("/api/bot-scripts/bot", { username: bot.username, action: "params", params: one }).then(function () { flash("info", bot.name + ": " + (script.params[key].label || key) + " updated"); }).catch(function (e) { say(e.message, true); });
          }) : null]),
        watchSection(bot),
        el("div", { class: "bp-actions" }, [
          el("button", { type: "button", onclick: function () { run("/api/bot-scripts/bot", { username: bot.username, action: bot.held ? "release" : "hold" }, function () { say(bot.held ? bot.name + " runs its script again" : bot.name + " is held still"); }); }, text: bot.held ? "Let it run again" : "Hold still" }),
          el("button", { type: "button", class: "danger", onclick: function () { run("/api/bot-scripts/bot", { username: bot.username, action: "remove" }, function () { ui.selectedPlayer = null; say("Logged out " + bot.name); }); }, text: "Log out" }),
        ]),
      ]);
    }
    function logoutAll() {
      var count = ui.data.bots.length;
      if (count && confirm("Log out all " + count + " bots?")) run("/api/bot-scripts/bot", { action: "removeall" }, function (r) { say("Logged out " + r.removed.length + " bots"); });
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

    // ----- Plans (the nested editor is panel/BotsPlans.WorldAdmin.js; this is its Run part: settings, trigger, who) -----
    function runCard(plan) {
      var vars = draftOf("plan:" + plan.id);
      var target = targetOf("plan:" + plan.id);
      // Only a plan of one bot (solo) runs on a player: any other always logs new bots in.
      if (!plan.solo) target.kind = "bots";
      var ready = target.kind === "bots" || target.players.length === 1;
      var preview = el("div", { class: "bp-note", text: "Checking…" });
      var chosen = planTrigger(plan);
      call("/api/bot-scripts/plan/preview", Object.assign({ id: plan.id, variables: vars }, chosen.id ? (chosen.own ? { ask: chosen.ask } : { trigger: chosen.id, ask: chosen.ask }) : { trigger: "now" }, targetBody(target))).then(function (r) {
        var bots = r.bots + (r.bots === 1 ? " bot" : " bots");
        preview.replaceChildren(el("strong", { text: r.waits ? "Waits for " + r.waits + ", then fills up to " + bots + ". " : "Logs in " + bots + (r.players ? " and uses " + r.players + (r.players === 1 ? " player" : " players") : "") + ". " }),
          r.problems && r.problems.length ? r.problems.join("; ") : (r.rows || []).map(function (row) { return row.count + " " + row.script; }).join(", "));
        if (r.problems && r.problems.length) preview.className = "bp-note bad";
      }).catch(function (e) { preview.className = "bp-note bad"; preview.textContent = e.message; });
      var groups = window.LocalBotsPlans.scopedGroups(plan, ui.data.scripts);
      var planVars = Object.keys(plan.variables || {}).length;
      var steps = [];
      if (planVars || groups.length) {
        steps.push(["Settings", [planVars ? paramsForm(plan.variables, vars, draw) : null].concat(groups.map(function (group) {
          return el("div", { class: "bp-section" }, [el("h5", { text: group.title }), paramsForm(group.specs, vars, draw)]);
        }))]);
      }
      if (target.kind !== "players") steps.push(["When", [planTriggerSection(plan)]]);
      steps.push([plan.solo ? "Who" : "Where", [targetPicker(target, ui.data, draw, true, plan.solo)]]);
      var running = (plan.instances || []).length;
      return el("div", { style: "display:flex;flex-direction:column;gap:14px" }, steps.map(function (step, i) {
        return el("div", { class: "bp-step" }, [el("b", { text: String(i + 1) }), el("div", {}, [el("h4", { text: step[0] })].concat(step[1]))]);
      }).concat([
        preview,
        el("div", { class: "bp-actions" }, [
          el("button", { type: "button", class: "primary", disabled: ui.busy || !ready, onclick: function (e) {
            e.target.disabled = true; e.target.textContent = "Starting…";
            var chosen = target.kind === "players" ? null : planTrigger(plan);
            run("/api/bot-scripts/plan/run", Object.assign({ id: plan.id, variables: vars }, chosen && chosen.id ? (chosen.own ? { ask: chosen.ask } : { trigger: chosen.id, ask: chosen.ask }) : { trigger: "now" }, targetBody(target)), function (r) {
              say((r.name || plan.name) + (r.waiting ? ": waiting for " + r.waiting : ": " + (r.players && r.players.length ? r.players.length + (r.players.length === 1 ? " player" : " players") : r.bots.length + (r.bots.length === 1 ? " bot" : " bots")) + " logging in") + (r.problems.length ? ". " + r.problems[0] : ""), false);
            });
          }, text: target.kind === "players" ? (target.players[0] ? "Run on " + target.players[0] : "Pick a player") : "Run" }),
          running ? el("button", { type: "button", onclick: function () { ui.tab = "runs"; ui.selected.runs = plan.instances[0].name; draw(); }, text: running + " running: manage" }) : null,
          running ? el("button", { type: "button", onclick: function () { showRun(plan.instances[0].name); }, text: "Show on map" }) : null,
        ]),
      ]));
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

    /** The trigger a plan run uses: the draft's, else the plan's own, else now: { id, ask } (id null: now). */
    function planTrigger(plan) {
      var key = "plan:" + plan.id;
      var drafted = ui.drafts["trigger:" + key];
      // the whole trigger can be one setting ("$name" of an object variable: id, ask, question, args): its value as the settings have it now
      var whole = typeof plan.trigger === "string" && /^\$/.test(plan.trigger) ? plan.trigger.slice(1) : null;
      var setting = whole ? (draftOf(key)[whole] !== undefined ? draftOf(key)[whole] : (plan.variables && plan.variables[whole] || {}).default) || {} : null;
      var id = drafted === undefined ? (whole ? setting.id : plan.trigger ? plan.trigger.id : "now") : drafted;
      if (id === "now") return { id: null, ask: false };
      var asked = ui.drafts["asktrigger:" + key];
      if (whole && drafted === undefined) return { id: id, ask: asked === undefined ? setting.ask === true : !!asked, own: true, question: setting.question || "" };
      // a trigger picked by a plan setting ("$name"): shown as what the settings pick now; the run uses the plan's own
      var own = drafted === undefined && !!plan.trigger;
      if (own && /^\$/.test(id)) {
        var picked = draftOf(key)[id.slice(1)];
        id = picked !== undefined ? picked : (plan.variables && plan.variables[id.slice(1)] || {}).default || id;
      }
      return { id: id, ask: asked === undefined ? !!(plan.trigger && plan.trigger.ask) && own : !!asked, own: own };
    }

    /** A plan's trigger argument: its own by default, "Now" for no trigger, or any other trigger. */
    function planTriggerSection(plan) {
      var chosen = planTrigger(plan);
      var trigger = (ui.data.triggers || []).filter(function (t) { return t.id === chosen.id; })[0];
      return el("div", { style: "display:flex;flex-direction:column;gap:6px" }, [
        triggerPicker("plan:" + plan.id, chosen.id || "now", chosen.ask),
        el("span", { class: "bp-muted", title: trigger && trigger.description || "", text: chosen.id ? "Bots log in as it fires and leave when no one is left." + (chosen.ask && chosen.question ? " Asks: “" + chosen.question + "”" : "") : "The bots log in as soon as you press Run." })]);
    }

    // ----- frame -----
    /** What the plan and world views get: the data, the calls, and the Run part of a plan (its settings, trigger, who). */
    function context() {
      return { data: ui.data, ui: ui, call: call, run: run, say: say, draw: draw, refresh: refresh, flash: flash, runCard: runCard, botControls: playerControls, logoutAll: logoutAll, showRun: showRun };
    }
    var TABS = [["world", "World"], ["plans", "Plans"], ["runs", "Running"], ["startup", "Startup"]];
    function draw() {
      remember();
      if (!ui.data) { container.replaceChildren(el("p", { class: "bp-muted", text: ui.note ? ui.note.text : "Loading bots…" })); return; }
      var runs = 0;
      ui.data.plans.forEach(function (p) { runs += (p.instances || []).length; });
      var counts = { world: ui.world ? ui.world.players.length : ui.data.bots.length, runs: runs };
      var ctx = context();
      var view;
      if (ui.tab === "plans") view = window.LocalBotsPlans.plansView(ctx);
      else if (ui.tab === "runs") view = window.LocalBotsPlans.runsView(ctx);
      else if (ui.tab === "startup") view = window.LocalBotsPlans.startupView(ctx);
      else view = window.LocalBotsWorld.worldView(ctx);
      if (ui.tab !== "world") ui.worldPaint = null;
      container.replaceChildren(el("div", { class: "bp" }, [
        el("div", { class: "bp-tabs", role: "tablist" }, TABS.map(function (t) {
          return el("button", { type: "button", role: "tab", "aria-selected": String(ui.tab === t[0]), onclick: function () { ui.tab = t[0]; ui.note = null; ui.startup = null; draw(); } }, [t[1], counts[t[0]] !== undefined ? el("span", { class: "bp-count", text: String(counts[t[0]]) }) : null]);
        })),
        ui.note ? el("div", { class: "bp-note " + (ui.note.bad ? "bad" : ui.note.ok ? "ok" : ""), role: "status" }, [el("span", { text: ui.note.text }), el("button", { type: "button", "aria-label": "Dismiss", onclick: function () { ui.note = null; draw(); }, text: "×" })]) : null,
        view,
      ]));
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
      timer = setInterval(function () {
        if (ui.tab === "world") { window.LocalBotsWorld.refresh(context()); return; }
        if (ui.tab === "runs" && !ui.busy && !container.contains(document.activeElement)) refresh();
      }, 2500);
    };
  }

  window.LocalBotsPanel = { mount: mount };
})();
