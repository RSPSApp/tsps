"use strict";
// The Bots section's plan views: plan templates (edit, copy, rename, make, run), running plans (edit them
// live, stop them) and the plans the server starts with. A plan is edited as nested boxes, the way it is data:
// the box around everything is the plan (its name, variables, trigger), a row is a box inside it, a script's
// parameters a box inside the row, and any value that is itself an object or a list is one more box, to any
// depth. Nothing here lists the fields a plan can have: a field the editor has never heard of shows up as a box
// or a value of its own, so the editor keeps working when sdk.plan grows. Only what it can name (a script, a
// trigger, a category, a script's typed parameters) it dresses up with a picker.
//
//   window.LocalBotsPlans = { plansView(ctx), runsView(ctx), startupView(ctx), el, pretty }
//   ctx: { data (the overview), call(path, body), run(path, body, done), say(text, bad), draw(), ui, flash }
(function () {
  var STYLE = [
    ".nb{border:1px solid var(--line);border-left:4px solid var(--nb,var(--accent));border-radius:8px;padding:8px 10px;margin:4px 0;background:var(--panel-deep);display:flex;flex-direction:column;gap:6px}",
    ".nb .nb{background:rgba(255,255,255,.02)}",
    ".nb[data-depth='0']{--nb:#caa95e}.nb[data-depth='1']{--nb:#75b6d8}.nb[data-depth='2']{--nb:#75d892}.nb[data-depth='3']{--nb:#d88ad0}.nb[data-depth='4']{--nb:#f6c765}.nb[data-depth='5']{--nb:#ff9b94}",
    ".nb-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.nb-head>.nb-title{font-weight:600;flex:1 1 auto}",
    ".nb-field{display:grid;grid-template-columns:minmax(90px,170px) 1fr auto;gap:6px;align-items:center}",
    ".nb-field>label{color:var(--muted);overflow-wrap:anywhere}",
    ".nb-hint{color:var(--muted);font-size:.82em}",
    ".nb-add{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.nb-add input,.nb-add select{width:auto!important;min-width:0!important;flex:0 0 auto!important}.nb-add input{width:140px!important}",
    ".bp-item{height:auto!important;min-height:34px;align-items:center}",
    ".bp label.bp-row{display:inline-flex;align-items:center;gap:6px}",
    ".bp-colour{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px}",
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
  var clone = function (value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); };
  var kindOf = function (value) { return Array.isArray(value) ? "list" : value === null || value === undefined ? "empty" : typeof value === "object" ? "object" : typeof value; };
  var FRESH = { text: function () { return ""; }, number: function () { return 0; }, yesno: function () { return true; }, object: function () { return {}; }, list: function () { return []; } };

  // ---- a scalar value as an input ---------------------------------------------------------------

  function scalar(value, set, label) {
    if (typeof value === "boolean") return el("input", { type: "checkbox", checked: value, "aria-label": label, onchange: function (e) { set(e.target.checked); } });
    if (typeof value === "number") return el("input", { type: "number", value: String(value), "aria-label": label, onchange: function (e) { set(e.target.value === "" ? 0 : Number(e.target.value)); } });
    var text = value == null ? "" : String(value);
    var long = text.length > 60 || text.indexOf("\n") >= 0;
    return el(long ? "textarea" : "input", { type: "text", rows: long ? 3 : undefined, value: long ? undefined : text, "aria-label": label, onchange: function (e) { set(e.target.value); }, text: long ? text : undefined });
  }

  /** A script parameter by its spec ({ type, choices, min, max, default, label }) the way the script declares it. */
  function typedParam(key, spec, values, onChange) {
    var current = values[key];
    var set = function (next) { if (next === undefined) delete values[key]; else values[key] = next; onChange(); };
    var shown = current === undefined ? spec.default : current;
    var input;
    if (spec.type === "boolean") input = el("input", { type: "checkbox", checked: !!shown, "aria-label": key, onchange: function (e) { set(e.target.checked); } });
    else if (spec.type === "choice") {
      input = el("select", { "aria-label": key, onchange: function (e) { set(e.target.value); } }, (spec.choices || []).map(function (choice) { return el("option", { value: String(choice), selected: String(shown) === String(choice), text: pretty(choice) }); }));
    } else if (spec.type === "number") {
      input = el("input", { type: "number", min: spec.min, max: spec.max, step: spec.step || 1, value: shown == null ? "" : String(shown), "aria-label": key, onchange: function (e) { set(e.target.value === "" ? undefined : Number(e.target.value)); } });
    } else if (spec.type === "tile") {
      var at = shown && typeof shown === "object" ? shown : {};
      input = el("span", { class: "bp-tile" }, ["x", "y", "z"].map(function (axis) {
        return el("input", { type: "number", placeholder: axis, value: at[axis] == null ? "" : String(at[axis]), "aria-label": key + " " + axis, onchange: function (e) {
          var next = Object.assign({}, values[key] || {}); if (e.target.value === "") delete next[axis]; else next[axis] = Number(e.target.value);
          set(next.x === undefined && next.y === undefined ? undefined : next);
        } });
      }));
    } else {
      var isList = spec.type === "list" || Array.isArray(spec.default);
      input = el("input", { type: "text", value: Array.isArray(shown) ? shown.join(", ") : shown == null ? "" : String(shown), "aria-label": key, onchange: function (e) {
        var text = e.target.value.trim();
        set(!text ? undefined : isList ? text.split(",").map(function (part) { return part.trim(); }).filter(Boolean) : text);
      } });
    }
    return el("div", { class: "nb-field" }, [el("label", { text: spec.label || pretty(key), title: key }), input, current !== undefined ? el("button", { type: "button", class: "small", title: "Back to the default (" + JSON.stringify(spec.default) + ")", onclick: function () { set(undefined); }, text: "Reset" }) : el("span")]);
  }

  // ---- the nested box: any value, to any depth ----------------------------------------------------

  /**
   * `box` draws `value` (an object or a list) as a box and every object or list inside it as a box of its own. `ctx.hint` may
   * give a field a better editor: hint(path, key, value, parent) -> a node, or nothing for the generic one.
   */
  function box(title, value, options) {
    options = options || {};
    var depth = options.depth || 0;
    var path = options.path || [];
    var changed = options.onChange || function () {};
    var redraw = options.redraw || function () {};
    var isList = Array.isArray(value);
    var body = el("div", { class: "nb-body", style: "display:flex;flex-direction:column;gap:6px" });
    var keys = isList ? value.map(function (_, i) { return i; }) : Object.keys(value);

    keys.forEach(function (key) {
      var child = value[key];
      var childPath = path.concat(isList ? "[]" : key);
      var label = isList ? "#" + (key + 1) : key;
      var remove = el("button", { type: "button", class: "small danger", title: "Remove", "aria-label": "Remove " + label, onclick: function () {
        if (isList) value.splice(key, 1); else delete value[key];
        changed(); redraw();
      }, text: "×" });
      var hinted = options.hint && options.hint(childPath, key, child, value, { changed: changed, redraw: redraw });
      if (hinted) { body.append(hinted); return; }
      var kind = kindOf(child);
      if (kind === "object" || kind === "list") {
        body.append(box(label, child, { depth: depth + 1, path: childPath, hint: options.hint, onChange: changed, redraw: redraw, extra: [remove] }));
      } else if (kind === "empty") {
        body.append(el("div", { class: "nb-field" }, [el("label", { text: label }), el("span", { class: "nb-hint", text: "(empty)" }), remove]));
      } else {
        body.append(el("div", { class: "nb-field" }, [el("label", { text: label, title: String(label) }), scalar(child, function (next) { value[key] = next; changed(); }, String(label)), remove]));
      }
    });
    if (!keys.length) body.append(el("span", { class: "nb-hint", text: isList ? "Nothing in this list yet." : "Nothing here yet." }));

    // add: a list gets a new item; an object a field (its name, then its kind)
    var kind = el("select", { "aria-label": "Kind of value" }, [["text", "Text"], ["number", "Number"], ["yesno", "Yes / no"], ["object", "Box"], ["list", "List"]].map(function (k) { return el("option", { value: k[0], text: k[1] }); }));
    var name = isList ? null : el("input", { type: "text", placeholder: "name", "aria-label": "Name of the new field" });
    var adder = el("div", { class: "nb-add" }, [name, kind, el("button", { type: "button", class: "small", onclick: function () {
      if (isList) value.push(FRESH[kind.value]());
      else {
        var key = name.value.trim();
        if (!key || /^(__proto__|constructor|prototype)$/.test(key)) return;
        if (Object.prototype.hasOwnProperty.call(value, key)) return;
        value[key] = FRESH[kind.value]();
      }
      changed(); redraw();
    }, text: isList ? "+ Add item" : "+ Add field" })]);
    return el("div", { class: "nb", "data-depth": String(depth % 6) }, [
      el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: title }), options.extra || null]),
      body, options.noAdd ? null : adder,
    ]);
  }

  // ---- a plan as nested boxes --------------------------------------------------------------------

  function scriptOf(ctx, id) { return ctx.data.scripts.filter(function (s) { return s.id === id; })[0] || null; }
  var BLANK_ROW = function (ctx) { return { script: (ctx.data.scripts[0] || {}).id || "", count: 1, params: {} }; };

  function rowSummary(ctx, row) {
    var script = scriptOf(ctx, row.script);
    var who = row.players ? (row.players.length + " player" + (row.players.length === 1 ? "" : "s")) : (row.count == null ? "?" : row.count) + " bot" + (row.count === 1 ? "" : "s");
    var bits = [script ? script.name : row.script || "(no script)", who];
    if (row.location && typeof row.location === "object") bits.push("at " + row.location.x + ", " + row.location.y);
    var set = Object.keys(row.params || {});
    if (set.length) bits.push(set.length + " setting" + (set.length === 1 ? "" : "s"));
    return bits.join(" · ");
  }

  var isGroup = function (row) { return !!row && Array.isArray(row.rows); };
  var leafCount = function (rows) { return (rows || []).reduce(function (sum, row) { return sum + (isGroup(row) ? leafCount(row.rows) : 1); }, 0); };
  function planLeaves(plan) { return leafCount(plan.rows); }

  /**
   * The settings that belong to a group or a script row, as the run dialog asks for them: { "<scope>.<name>": spec } where the
   * scope is the row's id or its path of positions ("2", "2.1"), the key sdk.plan reads (a label says whose setting it is).
   */
  function scopedSpecs(plan) {
    var out = {};
    (function walk(rows, prefix) {
      (rows || []).forEach(function (row, index) {
        var key = row.id || (prefix + (index + 1));
        var whose = isGroup(row) ? (row.name || "Group " + key) : "Row " + key;
        Object.keys(row.variables || {}).forEach(function (name) {
          var spec = clone(row.variables[name]);
          spec.label = whose + ": " + (spec.label || pretty(name));
          out[key + "." + name] = spec;
        });
        if (isGroup(row)) walk(row.rows, key + ".");
      });
    })(plan.rows, "");
    return out;
  }

  /** A list of rows (the plan's, or a group's): its rows and the two + buttons. `path` names the list for open/closed state. */
  function rowsBox(ctx, plan, list, state, path, title) {
    var full = planLeaves(plan) >= 12;
    var open = function (index) { state.open[path + (path ? "." : "") + (index + 1)] = true; };
    var holder = el("div", { class: "nb", "data-depth": "1" }, [el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: title }),
      el("button", { type: "button", class: "small", disabled: full, onclick: function () { list.push(BLANK_ROW(ctx)); open(list.length - 1); state.changed(); state.redraw(); }, text: "+ Add a script row" }),
      el("button", { type: "button", class: "small", disabled: full, title: "A group has its own settings and rows, and can hold more groups", onclick: function () { list.push({ name: "Group", rows: [BLANK_ROW(ctx)] }); open(list.length - 1); state.changed(); state.redraw(); }, text: "+ Add a group" })])]);
    list.forEach(function (_, index) { holder.append(rowBox(ctx, plan, list, index, state, path + (path ? "." : "") + (index + 1))); });
    return holder;
  }

  /** One row (or group): a box with a summary and an Edit button that opens its own boxes (a script row: the script's parameters; a group: its rows). */
  function rowBox(ctx, plan, list, index, state, path) {
    var row = list[index];
    var group = isGroup(row);
    var open = !!state.open[path];
    var script = group ? null : scriptOf(ctx, row.script);
    var redraw = state.redraw;
    var changed = state.changed;
    var label = (group ? "Group " : "Row ") + path + ": " + (group ? ((row.name || "group") + " · " + leafCount(row.rows) + " row" + (leafCount(row.rows) === 1 ? "" : "s")) : rowSummary(ctx, row));
    var head = [
      el("button", { type: "button", class: "small", "aria-expanded": String(open), onclick: function () { state.open[path] = !open; redraw(); }, text: open ? "Close" : "Edit" }),
      el("button", { type: "button", class: "small", title: "Copy this " + (group ? "group" : "row"), disabled: planLeaves(plan) + leafCount([row]) > 12, onclick: function () { list.splice(index + 1, 0, clone(row)); if (row.id) delete list[index + 1].id; changed(); redraw(); }, text: "Copy" }),
      el("button", { type: "button", class: "small", disabled: index === 0, title: "Move up", onclick: function () { list.splice(index - 1, 0, list.splice(index, 1)[0]); state.open = {}; changed(); redraw(); }, text: "↑" }),
      el("button", { type: "button", class: "small danger", disabled: list.length <= 1, onclick: function () { list.splice(index, 1); state.open = {}; changed(); redraw(); }, text: "Remove" }),
    ];
    if (!open) {
      return el("div", { class: "nb", "data-depth": "1" }, [el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: label }), head])]);
    }
    var hint = function (hintPath, key, value, parent) {
      if (parent !== row || hintPath.length !== 1) return null;
      // a group's rows: the nested list
      if (group && key === "rows") return rowsBox(ctx, plan, row.rows, state, path, "Rows in this group");
      // the row's script: a picker; its parameters: the script's own settings, typed, then anything else as boxes
      if (!group && key === "script") {
        return el("div", { class: "nb-field" }, [el("label", { text: "Script" }), el("select", { "aria-label": "Script", onchange: function (e) { row.script = e.target.value; row.params = {}; changed(); redraw(); } }, ctx.data.scripts.map(function (s) { return el("option", { value: s.id, selected: s.id === row.script, text: s.name }); })), el("span")]);
      }
      if (!group && key === "params") return paramsBox(ctx, script, row, state);
      return null;
    };
    return box(label, row, { depth: 1, path: [], hint: hint, onChange: changed, redraw: redraw, extra: head });
  }

  /** A row's script parameters: the script's settings typed, and any other key the row carries as the generic boxes. */
  function paramsBox(ctx, script, row, state) {
    var values = row.params = row.params || {};
    var specs = script ? script.params || {} : {};
    var known = Object.keys(specs);
    var body = el("div", { class: "nb", "data-depth": "2" }, [el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: (script ? script.name : "Script") + " settings" }), script && script.description ? el("span", { class: "nb-hint", text: script.description }) : null])]);
    if (!known.length) body.append(el("span", { class: "nb-hint", text: "This script has no settings." }));
    known.forEach(function (key) { body.append(typedParam(key, specs[key], values, state.changed)); });
    var extra = {};
    Object.keys(values).forEach(function (key) { if (known.indexOf(key) < 0) extra[key] = values[key]; });
    if (Object.keys(extra).length) {
      body.append(box("Other settings", extra, { depth: 3, path: ["params"], noAdd: true, onChange: function () {
        Object.keys(values).forEach(function (key) { if (known.indexOf(key) < 0) delete values[key]; });
        Object.assign(values, extra); state.changed();
      }, redraw: function () {
        Object.keys(values).forEach(function (key) { if (known.indexOf(key) < 0 && !(key in extra)) delete values[key]; });
        state.changed(); state.redraw();
      } }));
    }
    return body;
  }

  /**
   * The editor for one plan (a plain object, edited in place): the big box is the plan; its name, variables and trigger
   * come first, then its rows, then every other field it has. `state`: { open, changed, redraw }.
   */
  function planBox(ctx, plan, state, options) {
    options = options || {};
    var data = ctx.data;
    var changed = state.changed;
    var redraw = state.redraw;
    var rows = plan.rows = plan.rows || [];
    var outer = el("div", { class: "nb", "data-depth": "0" });
    outer.append(el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: "Plan" }), el("span", { class: "nb-hint", text: options.hint || "" })]));
    var field = function (label, node) { return el("div", { class: "nb-field" }, [el("label", { text: label }), node, el("span")]); };
    outer.append(field("Name", el("input", { type: "text", value: plan.name || "", "aria-label": "Plan name", onchange: function (e) { plan.name = e.target.value; changed(); } })));
    outer.append(field("Description", el("input", { type: "text", value: plan.description || "", "aria-label": "Plan description", onchange: function (e) { plan.description = e.target.value; changed(); } })));
    outer.append(field("Category", el("select", { "aria-label": "Category", onchange: function (e) { if (e.target.value) plan.category = e.target.value; else delete plan.category; changed(); } },
      [el("option", { value: "", text: "(none)" })].concat((data.categories || []).map(function (c) { return el("option", { value: c, selected: plan.category === c, text: pretty(c) }); })))));

    // plan variables: named settings a row can use as "$name"; each one a small box of its own
    var variables = plan.variables = plan.variables || {};
    outer.append(box("Plan settings (variables a row can use as $name)", variables, { depth: 1, path: ["variables"], onChange: changed, redraw: redraw }));

    // the trigger: which one, and its own arguments, as boxes
    var trigger = plan.trigger;
    var pick = el("select", { "aria-label": "Trigger", onchange: function (e) {
      if (!e.target.value) delete plan.trigger; else plan.trigger = Object.assign({}, plan.trigger && plan.trigger.id === e.target.value ? plan.trigger : {}, { id: e.target.value });
      changed(); redraw();
    } }, [el("option", { value: "", text: "None: log in when the plan is run" })].concat((data.triggers || []).map(function (t) { return el("option", { value: t.id, selected: !!trigger && trigger.id === t.id, text: t.name || t.id, title: t.description || "" }); })));
    var triggerBox = el("div", { class: "nb", "data-depth": "1" }, [el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: "Trigger: when a run logs its bots in" })]), field("Trigger", pick)]);
    if (trigger && typeof trigger === "object") {
      var rest = {}; Object.keys(trigger).forEach(function (k) { if (k !== "id") rest[k] = trigger[k]; });
      triggerBox.append(box("Trigger settings", rest, { depth: 2, path: ["trigger"], onChange: function () { Object.keys(trigger).forEach(function (k) { if (k !== "id") delete trigger[k]; }); Object.assign(trigger, rest); changed(); }, redraw: function () { Object.keys(trigger).forEach(function (k) { if (k !== "id" && !(k in rest)) delete trigger[k]; }); changed(); redraw(); } }));
    }
    outer.append(triggerBox);

    // the rows
    var rowsHolder = rowsBox(ctx, plan, rows, state, "", "Rows: what runs, how many, where (a group has its own settings and rows)");
    outer.append(rowsHolder);

    // every other field of the plan, as it is
    var known = { id: 1, name: 1, description: 1, category: 1, variables: 1, trigger: 1, rows: 1 };
    var others = {}; Object.keys(plan).forEach(function (k) { if (!known[k] && !(options.skip || {})[k]) others[k] = plan[k]; });
    if (Object.keys(others).length) {
      outer.append(box("Other plan fields", others, { depth: 1, path: ["other"], noAdd: true, onChange: function () { Object.keys(others).forEach(function (k) { plan[k] = others[k]; }); changed(); }, redraw: function () {
        Object.keys(plan).forEach(function (k) { if (!known[k] && !(options.skip || {})[k] && !(k in others)) delete plan[k]; }); changed(); redraw();
      } }));
    }
    return outer;
  }

  // ---- views -------------------------------------------------------------------------------------

  var CATEGORY_ORDER = ["skilling", "combat", "quests", "minigames", "world", "tools"];
  var editors = {}; // plan id -> { plan (edited copy), original, open }

  function editorFor(plan) {
    var held = editors[plan.id];
    if (!held || held.source !== JSON.stringify(plan)) held = editors[plan.id] = { plan: clone(stripRuntime(plan)), source: JSON.stringify(plan), open: {}, dirty: false };
    return held;
  }
  function stripRuntime(plan) {
    var out = {};
    Object.keys(plan).forEach(function (k) { if (["deployed", "instances", "source", "solo", "auto"].indexOf(k) < 0) out[k] = plan[k]; });
    return out;
  }

  /** The changes (as bot_plan update takes them) that turn `original` into `edited`. */
  function changesFor(original, edited) {
    var changes = {};
    ["name", "description", "rows"].forEach(function (k) { if (JSON.stringify(original[k]) !== JSON.stringify(edited[k])) changes[k] = edited[k] === undefined ? "" : edited[k]; });
    if (JSON.stringify(original.category) !== JSON.stringify(edited.category)) changes.category = edited.category === undefined ? null : edited.category;
    if (JSON.stringify(original.trigger) !== JSON.stringify(edited.trigger)) changes.trigger = edited.trigger === undefined ? null : edited.trigger;
    var before = original.variables || {};
    var after = edited.variables || {};
    var variables = {};
    Object.keys(after).forEach(function (k) { if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) variables[k] = after[k]; });
    Object.keys(before).forEach(function (k) { if (!(k in after)) variables[k] = null; });
    if (Object.keys(variables).length) changes.variables = variables;
    return changes;
  }

  function slug(text) { return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }

  /** Save and run controls for a plan being edited. */
  function actionsFor(ctx, held, plan, extra) {
    var ui = ctx.ui;
    var changes = changesFor(JSON.parse(held.source), held.plan);
    var dirty = Object.keys(changes).length > 0;
    var follow = el("input", { type: "checkbox", checked: ui.follow !== false, "aria-label": "Apply to running copies", onchange: function (e) { ui.follow = e.target.checked; } });
    var running = (plan.instances || []).length;
    var saveButton, discardButton;
    var buttons = [
      saveButton = el("button", { type: "button", class: "primary", disabled: ui.busy || !dirty, onclick: function () {
        var now = changesFor(JSON.parse(held.source), held.plan);
        ctx.run("/api/bot-scripts/plan/update", { id: plan.id, changes: now, applyToRuns: running > 0 && ui.follow !== false }, function (result) {
          delete editors[plan.id];
          var did = (result.runs || []).map(function (r) { return r.run + ": +" + r.added.length + " -" + r.removed.length + (r.params.length ? " settings→" + r.params.length : ""); });
          ctx.say("Saved " + held.plan.name + (did.length ? " (" + did.join("; ") + ")" : ""));
        });
      }, text: dirty ? "Save changes" : "Saved" }),
      discardButton = el("button", { type: "button", disabled: !dirty, onclick: function () { delete editors[plan.id]; ctx.draw(); }, text: "Discard" }),
    ];
    // a change to the plan updates the buttons where they are (a redraw would swallow the click that caused the change)
    held.refresh = function () {
      var isDirty = Object.keys(changesFor(JSON.parse(held.source), held.plan)).length > 0;
      saveButton.disabled = ui.busy || !isDirty; saveButton.textContent = isDirty ? "Save changes" : "Saved"; discardButton.disabled = !isDirty;
    };
    if (running) buttons.push(el("label", { class: "bp-row", title: "Bots join, leave or restart in the " + running + " running copies of this plan" }, [follow, el("span", { text: "Apply to the " + running + " running cop" + (running === 1 ? "y" : "ies") })]));
    return el("div", { class: "bp-actions" }, buttons.concat(extra || []));
  }

  /** Make a plan: from scratch, or as a copy of another (the templates are never changed by it). */
  function newPlanView(ctx) {
    var ui = ctx.ui;
    var draft = ui.newPlan;
    var state = { open: { 0: true }, changed: function () { draft.dirty = true; }, redraw: function () { ctx.draw(); } };
    var idField = el("input", { type: "text", value: draft.plan.id || "", placeholder: "short-id (letters, numbers, dashes)", "aria-label": "Plan id", onchange: function (e) { draft.plan.id = slug(e.target.value); ctx.draw(); } });
    var isValid = function () { return /^[a-z0-9][a-z0-9-]{0,39}$/.test(draft.plan.id || "") && !!draft.plan.name && (draft.plan.rows || []).length > 0; };
    var valid = isValid();
    var make;
    state.changed = function () { draft.dirty = true; if (make) { make.disabled = ui.busy || !isValid(); } };
    return el("div", { class: "bp-card" }, [
      el("h3", { text: draft.from ? "New plan, copied from " + draft.from : "New plan" }),
      el("div", { class: "nb-field" }, [el("label", { text: "Id" }), idField, el("span")]),
      planBox(ctx, draft.plan, state, { hint: draft.from ? "A copy: change what you like, the original stays as it is." : "" }),
      el("div", { class: "bp-actions" }, [
        make = el("button", { type: "button", class: "primary", disabled: ui.busy || !valid, onclick: function () {
          ctx.run("/api/bot-scripts/plan/put", { plan: draft.plan }, function () { ui.selected.plans = draft.plan.id; ui.newPlan = null; ctx.say("Made " + draft.plan.name); });
        }, text: "Make plan" }),
        el("button", { type: "button", onclick: function () { ui.newPlan = null; ctx.draw(); }, text: "Cancel" }),
        !valid ? el("span", { class: "bp-muted", text: "Needs an id, a name and at least one row." }) : null,
      ]),
    ]);
  }

  function runControls(ctx, plan) {
    var ui = ctx.ui;
    var trigger = plan.trigger ? plan.trigger.id : "";
    var where = el("span", { class: "bp-tile" }, ["x", "y"].map(function (axis) { return el("input", { type: "number", placeholder: axis, "aria-label": "Log in at " + axis, value: ui.runAt && ui.runAt[axis] != null ? String(ui.runAt[axis]) : "", onchange: function (e) { ui.runAt = Object.assign({}, ui.runAt, { [axis]: e.target.value === "" ? undefined : Number(e.target.value) }); } }); }));
    var mode = el("select", { "aria-label": "When to log the bots in" }, [el("option", { value: "now", text: "Run now" })].concat(trigger ? [el("option", { value: "trigger", selected: true, text: "Wait for its trigger" })] : []));
    return el("div", { class: "bp-row" }, [mode, el("span", { class: "bp-muted", text: "log in at" }), where, el("button", { type: "button", class: "primary", disabled: ui.busy, onclick: function () {
      var at = ui.runAt && ui.runAt.x != null && ui.runAt.y != null ? { x: ui.runAt.x, y: ui.runAt.y, z: 0 } : undefined;
      ctx.run("/api/bot-scripts/plan/run", { id: plan.id, trigger: mode.value === "trigger" ? undefined : "now", location: at }, function (r) { ctx.say(r.waiting ? plan.name + " waits for " + r.waiting : "Started " + plan.name + ": " + ((r.bots || []).length + (r.players || []).length) + " logged in"); });
    }, text: "Run" })]);
  }

  /** Plans: the list of templates and the nested editor of the chosen one. */
  function plansView(ctx) {
    var ui = ctx.ui;
    var data = ctx.data;
    var filter = (ui.filter || "").toLowerCase();
    var plans = data.plans.filter(function (p) { return !p.auto && (!filter || (p.name + " " + p.id + " " + (p.description || "") + " " + (p.category || "")).toLowerCase().indexOf(filter) >= 0); });
    var chosen = data.plans.filter(function (p) { return p.id === ui.selected.plans; })[0] || null;
    var items = [el("button", { type: "button", class: "primary", onclick: function () { ui.newPlan = { plan: { id: "", name: "", description: "", rows: [BLANK_ROW(ctx)] }, from: null, dirty: false }; ui.selected.plans = null; ctx.draw(); }, text: "+ New plan" })];
    var search = el("input", { type: "search", placeholder: "Find a plan", "aria-label": "Find a plan", value: ui.filter || "", oninput: function (e) { ui.filter = e.target.value; var pos = e.target.selectionStart; ctx.draw(); var again = document.querySelector("[aria-label='Find a plan']"); if (again) { again.focus(); again.setSelectionRange(pos, pos); } } });
    var order = CATEGORY_ORDER.concat(["", "__other"]);
    order.forEach(function (category) {
      var inCategory = plans.filter(function (p) { return category === "__other" ? CATEGORY_ORDER.indexOf(p.category || "") < 0 && p.category : (p.category || "") === category; });
      if (!inCategory.length) return;
      items.push(el("div", { class: "bp-group", text: category === "" ? "Other" : category === "__other" ? "More" : pretty(category) }));
      inCategory.forEach(function (p) {
        items.push(el("button", { type: "button", class: "bp-item", role: "option", "aria-selected": String(!!chosen && p.id === chosen.id && !ui.newPlan), onclick: function () { ui.selected.plans = p.id; ui.newPlan = null; ctx.draw(); } },
          [el("span", { text: p.name }), el("small", { text: p.instances && p.instances.length ? p.instances.length + " running" : p.rows.length + (p.rows.length === 1 ? " row" : " rows") })]));
      });
    });
    var list = el("div", { class: "bp-list", role: "listbox", "aria-label": "Plans" }, [search].concat(items));
    var main;
    if (ui.newPlan) main = newPlanView(ctx);
    else if (!chosen) main = el("div", { class: "bp-card" }, [el("p", { class: "bp-muted", text: "Choose a plan to edit or run it, copy it to make your own, or start a new one." })]);
    else {
      var held = editorFor(chosen);
      var state = { open: held.open, changed: function () { held.dirty = true; if (held.refresh) held.refresh(); }, redraw: function () { ctx.draw(); } };
      var rename = el("button", { type: "button", onclick: function () {
        var name = prompt("New name for " + chosen.name, chosen.name);
        if (name && name.trim() && name.trim() !== chosen.name) ctx.run("/api/bot-scripts/plan/update", { id: chosen.id, changes: { name: name.trim() }, applyToRuns: false }, function () { delete editors[chosen.id]; ctx.say("Renamed to " + name.trim()); });
      }, text: "Rename" });
      var copy = el("button", { type: "button", onclick: function () {
        var plan = clone(stripRuntime(chosen));
        plan.name = chosen.name + " (copy)"; plan.id = slug(chosen.id + "-copy");
        var taken = {}; data.plans.forEach(function (p) { taken[p.id] = 1; });
        var base = plan.id; for (var n = 2; taken[plan.id]; n++) plan.id = base + "-" + n;
        ui.newPlan = { plan: plan, from: chosen.name, dirty: true };
        ctx.draw();
      }, text: "Make a copy" });
      var remove = el("button", { type: "button", class: "danger", onclick: function () {
        if (confirm("Delete " + chosen.name + (chosen.instances.length ? "? Its " + chosen.instances.length + " running copies stop." : "?"))) ctx.run("/api/bot-scripts/plan/delete", { id: chosen.id }, function () { ui.selected.plans = null; delete editors[chosen.id]; ctx.say("Deleted " + chosen.name); });
      }, text: "Delete" });
      main = el("div", { class: "bp-card" }, [
        el("h3", { text: chosen.name }),
        chosen.description ? el("p", { class: "bp-muted", text: chosen.description }) : null,
        ctx.runCard ? ctx.runCard(chosen) : runControls(ctx, chosen),
        el("div", { class: "bp-actions" }, [rename, copy, remove]),
        planBox(ctx, held.plan, state, { hint: chosen.source === "default" ? "A shipped plan: saving keeps your version beside it." : "" }),
        actionsFor(ctx, held, chosen),
      ]);
    }
    return el("div", { class: "bp-body" }, [list, main]);
  }

  /** Running plans: each run (castle-wars_1), its bots, Stop, and the plan edited live. */
  function runsView(ctx) {
    var ui = ctx.ui;
    var data = ctx.data;
    var runs = [];
    data.plans.forEach(function (p) { (p.instances || []).forEach(function (i) { runs.push({ plan: p, run: i }); }); });
    var chosen = runs.filter(function (r) { return r.run.name === ui.selected.runs; })[0] || null;
    var list = el("div", { class: "bp-list", role: "listbox", "aria-label": "Running plans" }, [
      el("div", { class: "bp-actions" }, [el("button", { type: "button", class: "danger", disabled: runs.length < 2, onclick: function () { if (confirm("Stop all " + runs.length + " running plans?")) ctx.run("/api/bot-scripts/plan/stop-all", {}, function (r) { ctx.say("Stopped " + r.instances.length + " runs"); }); }, text: "Stop all" })]),
    ].concat(runs.length ? runs.map(function (r) {
      var count = r.run.bots.length + r.run.players.length;
      return el("button", { type: "button", class: "bp-item", role: "option", "aria-selected": String(!!chosen && chosen.run.name === r.run.name), onclick: function () { ui.selected.runs = r.run.name; ctx.draw(); } },
        [el("span", { text: r.run.name }), el("small", { text: r.run.trigger ? "waiting" : count + " in game" })]);
    }) : [el("p", { class: "bp-muted", text: "Nothing is running. Run a plan from the Plans tab." })]));
    var main;
    if (!chosen) main = el("div", { class: "bp-card" }, [el("p", { class: "bp-muted", text: "Choose a running plan to change it while it runs, or stop it." })]);
    else {
      var plan = chosen.plan;
      var stop = el("button", { type: "button", class: "danger", onclick: function () { ctx.run("/api/bot-scripts/plan/stop", { id: chosen.run.name }, function (r) { ui.selected.runs = null; ctx.say("Stopped " + chosen.run.name + ": " + r.removed.length + " bots logged out"); }); }, text: "Stop this run" });
      var members = chosen.run.bots.concat(chosen.run.players);
      var head = [
        el("h3", { text: chosen.run.name + (plan.auto ? "" : " · " + plan.name) }),
        el("p", { class: "bp-muted", text: chosen.run.trigger ? "Waiting for " + chosen.run.trigger.id + ": nothing is logged in yet." : members.length + " in the game: " + members.slice(0, 12).join(", ") + (members.length > 12 ? "…" : "") }),
        el("div", { class: "bp-actions" }, [stop]),
      ];
      if (plan.auto) {
        // a single script's run: its settings change live; "Keep as plan" makes it a plan of its own
        var rows = clone(chosen.run.rows);
        var held = (editors["run:" + chosen.run.name] = editors["run:" + chosen.run.name] || { rows: rows, open: { 0: true } });
        var state = { open: held.open, changed: function () {}, redraw: function () { ctx.draw(); } };
        var temp = { name: plan.name, rows: held.rows };
        var body = rows.map(function (_, i) { return rowBox(ctx, temp, i, state); });
        main = el("div", { class: "bp-card" }, head.concat(body, [el("div", { class: "bp-actions" }, [
          el("button", { type: "button", class: "primary", disabled: ui.busy, onclick: function () {
            var calls = held.rows.map(function (row, i) { return ctx.call("/api/bot-scripts/run/params", { id: chosen.run.name, rows: [i], params: row.params || {}, replace: true }); });
            Promise.all(calls).then(function () { delete editors["run:" + chosen.run.name]; ctx.say("Changed the settings of " + chosen.run.name + " live"); ctx.refresh(); }).catch(function (e) { ctx.say(e.message, true); });
          }, text: "Apply settings live" }),
          el("button", { type: "button", onclick: function () {
            var id = prompt("Keep this run as a plan with the id:", slug(plan.name) || "my-plan");
            if (id) ctx.run("/api/bot-scripts/run/save", { run: chosen.run.name, id: slug(id), name: id }, function () { ctx.say("Kept as plan " + slug(id)); });
          }, text: "Keep as a plan" }),
        ])]));
      } else {
        var heldPlan = editorFor(plan);
        var planState = { open: heldPlan.open, changed: function () { heldPlan.dirty = true; if (heldPlan.refresh) heldPlan.refresh(); }, redraw: function () { ctx.draw(); } };
        main = el("div", { class: "bp-card" }, head.concat([
          el("p", { class: "bp-muted", text: "Changes are saved into the plan, and bots join, leave or restart in the running copies as you save." }),
          planBox(ctx, heldPlan.plan, planState, {}),
          actionsFor(ctx, heldPlan, plan),
        ]));
      }
    }
    return el("div", { class: "bp-body" }, [list, main]);
  }

  /** Plans that run when the server starts (BOT_PLANS_RUN in the .env). */
  function startupView(ctx) {
    var ui = ctx.ui;
    if (!ui.startup) {
      ctx.call("/api/bot-scripts/startup").then(function (s) { ui.startup = { server: s, run: clone(s.run), dirty: false }; ctx.draw(); }).catch(function (e) { ctx.say(e.message, true); });
      return el("p", { class: "bp-muted", text: "Loading…" });
    }
    var s = ui.startup;
    var ids = ctx.data.plans.filter(function (p) { return !p.auto; });
    var rows = s.run.map(function (entry, i) {
      return el("div", { class: "bp-row" }, [
        el("select", { "aria-label": "Plan " + (i + 1), onchange: function (e) { entry.id = e.target.value; s.dirty = true; ctx.draw(); } }, ids.map(function (p) { return el("option", { value: p.id, selected: p.id === entry.id, text: p.name + " (" + p.id + ")" }); })),
        el("label", { class: "bp-row" }, [el("input", { type: "checkbox", checked: !!entry.now, onchange: function (e) { entry.now = e.target.checked; s.dirty = true; } }), el("span", { text: "log in at once (no trigger)" })]),
        el("button", { type: "button", class: "danger small", onclick: function () { s.run.splice(i, 1); s.dirty = true; ctx.draw(); }, text: "Remove" }),
      ]);
    });
    return el("div", { class: "bp-card" }, [
      el("h3", { text: "Plans that run when the server starts" }),
      el("p", { class: "bp-muted", text: s.server.set ? "Set in " + (s.server.file || "the .env") + " as BOT_PLANS_RUN." : "Not set in the .env: the built-in default runs. Saving writes BOT_PLANS_RUN." }),
      el("div", { class: "bp-section" }, rows.length ? rows : [el("p", { class: "bp-muted", text: "No plan runs at start." })]),
      el("div", { class: "bp-actions" }, [
        el("button", { type: "button", disabled: !ids.length, onclick: function () { s.run.push({ id: ids[0].id, now: false }); s.dirty = true; ctx.draw(); }, text: "+ Add a plan" }),
        el("button", { type: "button", class: "primary", disabled: ui.busy || !s.dirty, onclick: function () {
          ctx.call("/api/bot-scripts/startup", { run: s.run }).then(function (saved) { ui.startup = { server: saved, run: clone(saved.run), dirty: false }; ctx.say("Saved. " + saved.note); }).catch(function (e) { ctx.say(e.message, true); });
        }, text: "Save" }),
        el("button", { type: "button", disabled: !s.dirty, onclick: function () { ui.startup = null; ctx.draw(); }, text: "Discard" }),
      ]),
      el("p", { class: "bp-muted", text: "A plan without “log in at once” waits for its trigger (a minigame filling up). Changes take effect the next time the server starts." }),
    ]);
  }

  if (!document.getElementById("bots-plans-style")) document.head.append(el("style", { id: "bots-plans-style", text: STYLE }));
  window.LocalBotsPlans = { scopedSpecs: scopedSpecs, plansView: plansView, runsView: runsView, startupView: startupView, box: box, changesFor: changesFor, el: el, pretty: pretty };
})();
