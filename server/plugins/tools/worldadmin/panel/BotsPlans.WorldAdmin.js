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
    ".nb{border:1px solid var(--rule);border-left:3px solid var(--nb,var(--rule));border-radius:8px;padding:8px 10px;margin:2px 0;background:var(--panel-deep);display:flex;flex-direction:column;gap:6px}",
    ".nb .nb{background:transparent}.nb[data-depth='1']{--nb:var(--accent)}",
    "details.nb>summary{cursor:pointer;list-style-position:inside}details.nb:not([open])>summary{margin:0}",
    ".nb-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.nb-head>.nb-title{font-weight:600;flex:1 1 auto}",
    ".nb-field{display:grid;grid-template-columns:minmax(90px,170px) 1fr auto;gap:6px;align-items:center}",
    ".nb-field>label{color:var(--muted);overflow-wrap:anywhere}",
    ".nb-hint{color:var(--muted);font-size:.82em}",
    ".nv{border-left-style:dashed}",
    ".nb-body{display:flex;flex-direction:column;gap:6px}",
    ".nb-group{display:flex;flex-direction:column;gap:4px}.nb-group>.nb-head>.nb-title{font-weight:600;font-size:.88em;color:var(--muted)}",
    ".nb-group>.nb-body{margin-left:4px;padding-left:12px;border-left:1px solid var(--rule)}",
    ".bp button.nb-x{background:none;border-color:transparent;color:var(--muted);padding:2px 8px}.bp button.nb-x:hover{color:var(--error);border-color:var(--rule)}",
    ".nb-inline{display:flex;flex-wrap:wrap;gap:4px;align-items:center}.nb-inline input{width:86px!important;min-width:0!important;flex:0 0 auto!important}",
    "details.nb-more>summary{cursor:pointer;color:var(--muted);font-size:.85em;width:max-content}details.nb-more[open]>summary{margin-bottom:4px}",
    ".nb-tag{font-size:.74em;padding:1px 7px;border-radius:10px;border:1px solid var(--line);color:var(--muted);text-transform:uppercase;letter-spacing:.04em;white-space:nowrap}",
    ".nv-fields{display:flex;flex-direction:column;gap:6px;margin-left:4px;padding-left:10px;border-left:1px dotted var(--muted)}",
    ".nv-item{border:1px solid var(--line);border-radius:6px;padding:6px 8px;display:flex;flex-direction:column;gap:6px;background:rgba(255,255,255,.02)}",
    ".nv-item>.nv-itemhead{display:flex;gap:8px;align-items:center}.nv-itemhead>span{flex:1 1 auto;color:var(--muted);font-size:.85em}",
    ".nb-add{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.nb-add input,.nb-add select{width:auto!important;min-width:0!important;flex:0 0 auto!important}.nb-add input{width:140px!important}",
    ".bp-item{height:auto!important;min-height:34px;align-items:center}",
    ".bp label.bp-row{display:inline-flex;align-items:center;gap:6px}",
    ".bp-colour{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px}",
    ".bp-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}",
    ".bp button.bp-pcard{display:flex;flex-direction:column;gap:4px;align-items:stretch;text-align:left;padding:10px 12px;background:var(--panel-deep);min-height:78px}",
    ".bp-pcard>b{display:flex;justify-content:space-between;gap:8px}.bp-pcard>span{color:var(--muted);font-size:.86em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
    ".bp-live{color:var(--edited)!important}.bp-members{display:flex;flex-wrap:wrap;gap:4px}",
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
  function typedParam(key, spec, values, onChange, link) {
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
    var last = current !== undefined ? el("button", { type: "button", class: "small", title: "Back to the default (" + JSON.stringify(spec.default) + ")", onclick: function () { set(undefined); }, text: "Reset" }) : el("span");
    if (link) {
      // set by a setting ($name): shown as that; or offered to become one
      if (typeof current === "string" && /^\$/.test(current)) {
        input = el("span", { class: "nb-hint", text: "Set by the setting " + current + " (asked for when the plan runs)" });
        last = el("button", { type: "button", class: "small", title: "Put the setting's default here and stop asking", onclick: function () { link.unlink(key, current, set); }, text: "Unlink" });
      } else if (link.can(spec)) {
        last = el("button", { type: "button", class: "small", title: "Ask for this when the plan runs: a setting of this row", onclick: function () { link.make(key, spec, current, set); }, text: "Make a setting" });
      }
    }
    return el("div", { class: "nb-field" }, [el("label", { text: spec.label || pretty(key), title: key }), input, last]);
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
    var body = el("div", { class: "nb-body" });
    var keys = isList ? value.map(function (_, i) { return i; }) : Object.keys(value);

    keys.forEach(function (key) {
      var child = value[key];
      var childPath = path.concat(isList ? "[]" : key);
      var label = isList ? "#" + (key + 1) : key;
      var remove = el("button", { type: "button", class: "small nb-x", title: "Remove " + label, "aria-label": "Remove " + label, onclick: function () {
        if (isList) value.splice(key, 1); else delete value[key];
        changed(); redraw();
      }, text: "×" });
      var hinted = options.hint && options.hint(childPath, key, child, value, { changed: changed, redraw: redraw });
      if (hinted) { body.append(hinted); return; }
      var kind = kindOf(child);
      if (kind === "list" && inlineList(child)) {
        body.append(el("div", { class: "nb-field" }, [el("label", { text: label, title: String(label) }), inline(child, label, changed, redraw), remove]));
      } else if (kind === "object" || kind === "list") {
        var name = isList && kind === "object" && previewOf(child) ? label + " · " + previewOf(child) : label;
        body.append(box(name, child, { group: true, depth: depth + 1, path: childPath, hint: options.hint, onChange: changed, redraw: redraw, extra: [remove] }));
      } else if (kind === "empty") {
        body.append(el("div", { class: "nb-field" }, [el("label", { text: label }), el("span", { class: "nb-hint", text: "(empty)" }), remove]));
      } else {
        body.append(el("div", { class: "nb-field" }, [el("label", { text: label, title: String(label) }), scalar(child, function (next) { value[key] = next; changed(); }, String(label)), remove]));
      }
    });
    if (!keys.length) body.append(el("span", { class: "nb-hint", text: isList ? "Nothing in this list yet." : "Nothing here yet." }));

    // add: a list gets a new item; an object a field (its name, then its kind). Folded until asked for.
    var kind = el("select", { "aria-label": "Kind of value" }, [["text", "Text"], ["number", "Number"], ["yesno", "Yes / no"], ["object", "Box"], ["list", "List"]].map(function (k) { return el("option", { value: k[0], text: k[1] }); }));
    var name = isList ? null : el("input", { type: "text", placeholder: "name", "aria-label": "Name of the new field" });
    var adder = el("details", { class: "nb-more" }, [el("summary", { text: isList ? "+ item" : "+ field" }), el("div", { class: "nb-add" }, [name, kind, el("button", { type: "button", class: "small", onclick: function () {
      if (isList) value.push(FRESH[kind.value]());
      else {
        var key = name.value.trim();
        if (!key || /^(__proto__|constructor|prototype)$/.test(key)) return;
        if (Object.prototype.hasOwnProperty.call(value, key)) return;
        value[key] = FRESH[kind.value]();
      }
      changed(); redraw();
    }, text: "Add" })])]);
    if (!options.noAdd) body.append(adder);
    var head = el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: title }), options.extra || null]);
    // nested: a heading and an indent, not another box
    if (options.group) return el("div", { class: "nb-group" }, [head, body]);
    return el("div", { class: "nb", "data-depth": String(depth % 6) }, [head, body]);
  }

  /** A list of plain numbers, or of short text, fits on one line. */
  function inlineList(list) {
    return list.length > 0 && list.length <= 12 && (list.every(function (v) { return typeof v === "number"; }) || list.every(function (v) { return typeof v === "string" && v.length <= 24; }));
  }
  function inline(list, label, changed, redraw) {
    var numbers = typeof list[0] === "number";
    return el("span", { class: "nb-inline" }, list.map(function (item, i) {
      return el("input", { type: numbers ? "number" : "text", value: String(item), title: "Clear to remove", "aria-label": label + " #" + (i + 1), onchange: function (e) {
        if (e.target.value === "") { list.splice(i, 1); changed(); redraw(); return; }
        list[i] = numbers ? Number(e.target.value) : e.target.value; changed();
      } });
    }).concat(el("button", { type: "button", class: "small nb-x", title: "Add an item", "aria-label": "Add to " + label, onclick: function () { list.push(numbers ? 0 : ""); changed(); redraw(); }, text: "+" })));
  }
  /** A list item's first short text, a level or two down, to tell items apart ("#1 · saradomin"). */
  function previewOf(value, depth) {
    depth = depth || 0;
    for (var key in value) {
      var v = value[key];
      if (typeof v === "string" && v && v.length <= 30) return v;
      if (depth < 2 && v && typeof v === "object" && !Array.isArray(v)) { var found = previewOf(v, depth + 1); if (found) return found; }
    }
    return "";
  }

  // ---- variables: a variable box has a type; an object or list holds variables of its own, to any depth -------------------

  var VAR_KINDS = [["number", "Number"], ["string", "Text"], ["boolean", "Yes / no"], ["choice", "Choice"], ["tile", "Tile (x, y, z)"], ["box", "Box (area)"], ["object", "Object (fields)"], ["list", "List (items)"]];
  var NUM = function () { return { type: "number", label: "Value", default: 0 }; };
  var FRESH_SPEC = {
    number: NUM, string: function () { return { type: "string", label: "Value", default: "" }; }, boolean: function () { return { type: "boolean", label: "Value", default: false }; },
    choice: function () { return { type: "choice", label: "Value", choices: ["a", "b"], default: "a" }; },
    tile: function () { return { type: "tile", label: "Tile", default: { x: 3222, y: 3218, z: 0 } }; },
    box: function () { return { type: "box", label: "Area", default: [3200, 3200, 3210, 3210] }; },
    object: function () { return { type: "object", label: "Object", fields: { value: NUM() } }; },
    list: function () { return { type: "list", label: "List", item: NUM(), min: 0, max: 10 }; },
  };
  /** What a spec has when nothing sets it (an object's fields' defaults, a list's `min` items): the same rule as sdk.plan's. */
  function defaultOf(spec) {
    if (spec.type === "object") { var out = {}; Object.keys(spec.fields || {}).forEach(function (k) { out[k] = spec.fields[k].default !== undefined ? clone(spec.fields[k].default) : defaultOf(spec.fields[k]); }); return out; }
    if (spec.type === "list" && !spec.item) return clone(spec.default) || [];
    if (spec.type === "list") { var items = []; for (var i = 0; i < (spec.min || 0); i++) items.push(spec.item.default !== undefined ? clone(spec.item.default) : defaultOf(spec.item)); return items; }
    return clone(spec.default);
  }

  function num(value, set, label, extra) {
    return el("input", Object.assign({ type: "number", value: value === undefined || value === null ? "" : String(value), "aria-label": label, onchange: function (e) { set(e.target.value === "" ? undefined : Number(e.target.value)); } }, extra || {}));
  }

  /**
   * An input for a value of a spec, nested to any depth: an object is a dotted block of its fields, a list is numbered items
   * with + Add item. `set(next)` gets each new value. Used by the run dialog and for a variable's own default.
   */
  function valueInput(spec, value, set, label) {
    var shown = value !== undefined ? value : defaultOf(spec);
    switch (spec.type) {
      case "boolean": return el("input", { type: "checkbox", checked: !!shown, "aria-label": label, onchange: function (e) { set(e.target.checked); } });
      case "choice": return el("select", { "aria-label": label, onchange: function (e) { set(e.target.value); } }, (spec.choices || []).map(function (c) { return el("option", { value: c, selected: String(shown) === String(c), text: pretty(c) }); }));
      case "number": return num(shown, set, label, { min: spec.min, max: spec.max });
      case "tile": {
        var tile = Object.assign({ x: "", y: "", z: 0 }, shown || {});
        return el("span", { class: "bp-tile" }, ["x", "y", "z"].map(function (axis) {
          return num(tile[axis], function (n) { tile[axis] = n === undefined ? "" : n; set({ x: tile.x, y: tile.y, z: tile.z === "" ? 0 : tile.z }); }, label + " " + axis, { placeholder: axis });
        }));
      }
      case "box": {
        var box4 = (shown || [0, 0, 0, 0]).slice();
        return el("span", { class: "bp-tile" }, ["x0", "y0", "x1", "y1"].map(function (name, i) {
          return num(box4[i], function (n) { box4[i] = n === undefined ? 0 : n; set(box4.slice()); }, label + " " + name, { placeholder: name });
        }));
      }
      case "object": {
        var obj = Object.assign({}, defaultOf(spec), shown && typeof shown === "object" ? shown : {});
        return el("div", { class: "nv-fields" }, Object.keys(spec.fields || {}).map(function (key) {
          var field = spec.fields[key];
          return el("div", { class: "nb-field" }, [el("label", { text: field.label || pretty(key), title: key }), valueInput(field, obj[key], function (next) { obj[key] = next; set(Object.assign({}, obj)); }, key), el("span")]);
        }));
      }
      case "list": {
        // a script's plain list (no item spec, e.g. loot: ["Coins"]): names, comma separated
        if (!spec.item) return el("input", { type: "text", value: (Array.isArray(shown) ? shown : []).join(", "), "aria-label": label, onchange: function (e) {
          set(e.target.value.split(",").map(function (part) { return part.trim(); }).filter(Boolean));
        } });
        var items = (Array.isArray(shown) ? shown : []).slice();
        var holder = el("div", { class: "nv-fields" });
        var draw = function () {
          holder.replaceChildren();
          items.forEach(function (item, index) {
            holder.append(el("div", { class: "nv-item" }, [
              el("div", { class: "nv-itemhead" }, [el("span", { text: (spec.item.label || "Item") + " " + (index + 1) }),
                el("button", { type: "button", class: "small danger", "aria-label": "Remove item " + (index + 1), disabled: items.length <= (spec.min || 0), onclick: function () { items.splice(index, 1); set(items.slice()); draw(); }, text: "Remove" })]),
              valueInput(spec.item, item, function (next) { items[index] = next; set(items.slice()); }, label + " " + (index + 1)),
            ]));
          });
          holder.append(el("button", { type: "button", class: "small", disabled: items.length >= (spec.max || 50), onclick: function () { items.push(defaultOf(spec.item)); set(items.slice()); draw(); }, text: "+ Add " + (spec.item.label || "item").toLowerCase() }));
        };
        draw();
        return holder;
      }
      default: return el("input", { type: "text", value: shown === undefined || shown === null ? "" : String(shown), "aria-label": label, onchange: function (e) { set(e.target.value); } });
    }
  }

  /** The editor of one variable's spec: its type, label, limits and default; an object's fields and a list's item are variables inside it. */
  function specBox(name, spec, state, options) {
    options = options || {};
    var changed = state.changed;
    var redraw = state.redraw;
    var structural = function () { if (spec.type === "object" || spec.type === "list") delete spec.default; changed(); };
    var shown = spec.default === undefined ? "" : typeof spec.default === "object" ? JSON.stringify(spec.default) : String(spec.default);
    var head = [el("span", { class: "nb-title", text: (spec.label || name) + (spec.label && spec.label !== name ? " ($" + name + ")" : "") }), el("span", { class: "nb-tag", text: spec.type }),
      shown ? el("span", { class: "nb-hint", text: "default " + (shown.length > 40 ? shown.slice(0, 40) + "…" : shown) }) : null];
    if (options.remove) head.push(el("button", { type: "button", class: "small danger", "aria-label": "Remove variable " + name, onclick: function (e) { e.preventDefault(); options.remove(); }, text: "Remove" }));
    var key = "var:" + name;
    var box = el("details", { class: "nb nv", "data-kind": spec.type, open: !!(state.open && state.open[key]), ontoggle: function (e) { if (state.open) state.open[key] = e.target.open; } }, [el("summary", { class: "nb-head" }, head)]);
    var field = function (label, node) { box.append(el("div", { class: "nb-field" }, [el("label", { text: label }), node, el("span")])); };
    field("Label", el("input", { type: "text", value: spec.label || "", "aria-label": "Label of " + name, onchange: function (e) { spec.label = e.target.value; changed(); } }));
    field("Type", el("select", { "aria-label": "Type of " + name, onchange: function (e) { var fresh = FRESH_SPEC[e.target.value](); fresh.label = spec.label || fresh.label; Object.keys(spec).forEach(function (k) { delete spec[k]; }); Object.assign(spec, fresh); changed(); redraw(); } },
      VAR_KINDS.map(function (kind) { return el("option", { value: kind[0], selected: kind[0] === spec.type, text: kind[1] }); })));
    if (spec.type === "number") {
      field("Smallest", num(spec.min, function (n) { if (n === undefined) delete spec.min; else spec.min = n; changed(); }, "Smallest of " + name));
      field("Largest", num(spec.max, function (n) { if (n === undefined) delete spec.max; else spec.max = n; changed(); }, "Largest of " + name));
    }
    if (spec.type === "choice") {
      field("Choices", el("input", { type: "text", value: (spec.choices || []).join(", "), "aria-label": "Choices of " + name, onchange: function (e) {
        spec.choices = e.target.value.split(",").map(function (c) { return c.trim(); }).filter(Boolean);
        if (spec.choices.indexOf(String(spec.default)) < 0) spec.default = spec.choices[0];
        changed(); redraw();
      } }));
    }
    if (spec.type === "list") {
      field("Fewest items", num(spec.min, function (n) { spec.min = n === undefined ? 0 : n; structural(); }, "Fewest items of " + name));
      field("Most items", num(spec.max, function (n) { spec.max = n === undefined ? 50 : n; structural(); }, "Most items of " + name));
    }
    if (spec.type === "object") {
      box.append(variablesBox(spec.fields = spec.fields || {}, { changed: structural, redraw: redraw, open: state.open }, { title: "Fields of " + name, kindLabel: "field", fresh: "number" }));
    } else if (spec.type === "list") {
      box.append(el("div", { class: "nv-fields" }, [specBox("item of " + name, spec.item = spec.item || NUM(), { changed: structural, redraw: redraw, open: state.open })]));
    } else {
      field("Default", valueInput(spec, spec.default, function (next) { spec.default = next; changed(); }, "Default of " + name));
    }
    return box;
  }

  /** A set of variables ({ name: spec }), each a box of its own; "+ Add variable" at the end. */
  function variablesBox(variables, state, options) {
    options = options || {};
    var holder = el("div", { class: "nb", "data-depth": "1" }, [el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: options.title || "Settings (variables)" }),
      options.hint ? el("span", { class: "nb-hint", text: options.hint }) : null])]);
    Object.keys(variables).forEach(function (name) {
      holder.append(specBox(name, variables[name], state, { remove: function () { delete variables[name]; state.changed(); state.redraw(); } }));
    });
    if (!Object.keys(variables).length) holder.append(el("span", { class: "nb-hint", text: "Nothing here yet." }));
    var nameInput = el("input", { type: "text", placeholder: "name", "aria-label": "New " + (options.kindLabel || "variable") + " name" });
    var kind = el("select", { "aria-label": "Type of the new " + (options.kindLabel || "variable") }, VAR_KINDS.map(function (k) { return el("option", { value: k[0], selected: k[0] === (options.fresh || "number"), text: k[1] }); }));
    holder.append(el("div", { class: "nb-add" }, [nameInput, kind, el("button", { type: "button", class: "small", onclick: function () {
      var key = nameInput.value.trim();
      if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/.test(key) || Object.prototype.hasOwnProperty.call(variables, key)) return;
      var spec = FRESH_SPEC[kind.value]();
      spec.label = pretty(key);
      variables[key] = spec;
      if (state.open) state.open["var:" + key] = true;
      state.changed(); state.redraw();
    }, text: "+ Add " + (options.kindLabel || "variable") })]));
    return holder;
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

  var SETTABLE = { number: 1, string: 1, boolean: 1, choice: 1, tile: 1 };
  /** One spec for all the items of a list: objects of different shapes get every field any of them has (the first one's spec for it). */
  function inferItems(items) {
    var objects = items.every(function (v) { return v && typeof v === "object" && !Array.isArray(v); });
    if (!objects) return inferSpec("item", items[0]);
    var fields = {};
    items.forEach(function (v) { Object.keys(v).forEach(function (k) { if (!fields[k]) fields[k] = inferSpec(k, v[k]); }); });
    return { type: "object", label: "Item", fields: fields, default: clone(items[0]) };
  }

  /** A spec for a plain value (its default is the value), nested for objects and lists: how a trigger's args become one setting. */
  function inferSpec(key, value) {
    var label = pretty(key);
    if (typeof value === "number") return { type: "number", label: label, default: value };
    if (typeof value === "boolean") return { type: "boolean", label: label, default: value };
    if (Array.isArray(value)) {
      if (key === "box" && value.length === 4) return { type: "box", label: label, default: value.slice() };
      return { type: "list", label: label, item: value.length ? inferItems(value) : { type: "string", label: "Item", default: "" }, min: value.length, max: Math.max(10, value.length), default: clone(value) };
    }
    if (value && typeof value === "object") {
      var fields = {};
      Object.keys(value).forEach(function (k) { fields[k] = inferSpec(k, value[k]); });
      if (!Object.keys(fields).length) fields.value = { type: "string", label: "Value", default: "" };
      return { type: "object", label: label, fields: fields, default: clone(value) };
    }
    return { type: "string", label: label, default: value === undefined || value === null ? "" : String(value) };
  }

  /** The plan's trigger as one setting (an object variable: id, ask, question, args) and `"trigger": "$name"` in its place. */
  function triggerToSetting(plan, triggers) {
    var t = plan.trigger;
    var ids = (triggers || []).map(function (x) { return x.id; });
    if (ids.indexOf(t.id) < 0) ids.unshift(t.id);
    var fields = {
      id: { type: "choice", label: "Trigger", choices: ids, default: t.id },
      ask: { type: "boolean", label: "Ask the waiting player first", default: t.ask === true },
      question: { type: "string", label: "Question", default: t.question || "" },
    };
    var value = { id: t.id, ask: t.ask === true, question: t.question || "" };
    if (t.args && typeof t.args === "object") { fields.args = inferSpec("args", t.args); value.args = clone(t.args); }
    plan.variables = plan.variables || {};
    var name = "trigger";
    for (var n = 2; plan.variables[name]; n++) name = "trigger" + n;
    plan.variables[name] = { type: "object", label: "Trigger", fields: fields, default: value };
    plan.trigger = "$" + name;
  }

  /** `"trigger": "$name"` back to a fixed trigger with the setting's default values; the setting goes if nothing else uses it. */
  function triggerFromSetting(plan) {
    var name = String(plan.trigger).slice(1);
    var spec = (plan.variables || {})[name];
    var v = spec ? (spec.default || {}) : {};
    var next = { id: v.id || "", ask: v.ask === true };
    if (v.question) next.question = v.question;
    if (v.args) next.args = clone(v.args);
    plan.trigger = next.id ? next : undefined;
    if (!plan.trigger) delete plan.trigger;
    var rest = JSON.stringify(Object.assign({}, plan, { variables: undefined }));
    if (spec && rest.indexOf('"$' + name) < 0) { delete plan.variables[name]; if (!Object.keys(plan.variables).length) delete plan.variables; }
  }

  /** The settings (variables) a script row owns: "Make a setting" makes one from a field and puts its "$name" there; Unlink takes it back. */
  function settingLink(row, state) {
    var unique = function (base) {
      var name = String(base).replace(/[^a-zA-Z0-9_]/g, "_").replace(/^[0-9]/, "_$&").slice(0, 28) || "value";
      var all = row.variables || {};
      for (var i = 2, tryName = name; all[tryName]; i++) tryName = name + i;
      return tryName;
    };
    return {
      can: function (spec) { return !!SETTABLE[spec.type || "string"]; },
      make: function (key, spec, current, set) {
        var variable = { type: spec.type || "string", label: spec.label || pretty(key), default: current !== undefined ? current : spec.default };
        ["min", "max", "choices"].forEach(function (k) { if (spec[k] !== undefined) variable[k] = clone(spec[k]); });
        if (variable.default === undefined) variable.default = variable.type === "number" ? 1 : variable.type === "boolean" ? false : variable.type === "choice" ? (variable.choices || [""])[0] : variable.type === "tile" ? { x: 3222, y: 3218, z: 0 } : "";
        var name = unique(key === "count" ? "bots" : key);
        row.variables = row.variables || {};
        row.variables[name] = variable;
        set("$" + name);
        state.redraw();
      },
      unlink: function (key, ref, set) {
        var name = ref.slice(1).split(".")[0];
        var spec = (row.variables || {})[name];
        set(spec && spec.default !== undefined ? clone(spec.default) : undefined);
        if (spec && JSON.stringify(row).indexOf('"$' + name) < 0) { delete row.variables[name]; if (!Object.keys(row.variables).length) delete row.variables; }
        state.redraw();
      },
    };
  }

  /** The same settings grouped by whose they are, for the run dialog: [{ title, specs: { "<scope>.<name>": spec } }]. */
  function scopedGroups(plan, scripts) {
    var out = [];
    (function walk(rows, prefix) {
      (rows || []).forEach(function (row, index) {
        var key = row.id || (prefix + (index + 1));
        var names = Object.keys(row.variables || {});
        if (names.length) {
          var script = !isGroup(row) && (scripts || []).filter(function (x) { return x.id === row.script; })[0];
          var specs = {};
          names.forEach(function (name) { specs[key + "." + name] = row.variables[name]; });
          out.push({ title: isGroup(row) ? "Group " + (row.name || key) : "Row " + key + (script ? ": " + script.name : row.script ? ": " + row.script : ""), specs: specs });
        }
        if (isGroup(row)) walk(row.rows, key + ".");
      });
    })(plan.rows, "");
    return out;
  }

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
      el("span", { class: "nb-tag kind-" + (group ? "group" : "row"), text: group ? "group" : "row" }),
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
      if (key === "variables" && row.variables && typeof row.variables === "object") return variablesBox(row.variables, state, { title: "Settings of this " + (group ? "group" : "row") + " (they replace a plan setting of the same name here)" });
      if (group && key === "rows") return rowsBox(ctx, plan, row.rows, state, path, "Rows in this group");
      // the row's script: a picker; its parameters: the script's own settings, typed, then anything else as boxes
      if (!group && key === "script") {
        return el("div", { class: "nb-field" }, [el("label", { text: "Script" }), el("select", { "aria-label": "Script", onchange: function (e) { row.script = e.target.value; row.params = {}; changed(); redraw(); } }, ctx.data.scripts.map(function (s) { return el("option", { value: s.id, selected: s.id === row.script, text: s.name }); })), el("span")]);
      }
      if (!group && key === "params") return paramsBox(ctx, script, row, state);
      if (!group && key === "count" && !row.players) {
        // the number of bots: a number, or a setting of this row asked for when the plan runs
        var held = { count: row.count };
        var spec = { type: "number", label: "Bots", min: 1, max: row.near ? 1000 : 100, default: 1 };
        return typedParam("count", spec, held, function () { row.count = held.count === undefined ? 1 : held.count; changed(); }, settingLink(row, state));
      }
      return null;
    };
    var editor = box(label, row, { depth: 1, path: [], hint: hint, onChange: changed, redraw: redraw, extra: head });
    // settings (variables) of this row or group: they exist inside it, and replace a plan setting of the same name
    if (!row.variables) editor.append(el("div", { class: "nb-add" }, [el("button", { type: "button", class: "small", onclick: function () { row.variables = {}; changed(); redraw(); }, text: "+ Add settings (variables) to this " + (group ? "group" : "row") })]));
    return editor;
  }

  /** A row's script parameters: the script's settings typed, and any other key the row carries as the generic boxes. */
  function paramsBox(ctx, script, row, state) {
    var values = row.params = row.params || {};
    var specs = script ? script.params || {} : {};
    var known = Object.keys(specs);
    var body = el("div", { class: "nb", "data-depth": "2" }, [el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: (script ? script.name : "Script") + " settings" }), script && script.description ? el("span", { class: "nb-hint", text: script.description }) : null])]);
    if (!known.length) body.append(el("span", { class: "nb-hint", text: "This script has no settings." }));
    known.forEach(function (key) { body.append(typedParam(key, specs[key], values, state.changed, settingLink(row, state))); });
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
    var outer = el("div", { style: "display:flex;flex-direction:column;gap:8px" });
    if (options.hint) outer.append(el("p", { class: "bp-muted", text: options.hint }));
    var field = function (label, node) { return el("div", { class: "nb-field" }, [el("label", { text: label }), node, el("span")]); };
    outer.append(field("Name", el("input", { type: "text", value: plan.name || "", "aria-label": "Plan name", onchange: function (e) { plan.name = e.target.value; changed(); } })));
    outer.append(field("Description", el("input", { type: "text", value: plan.description || "", "aria-label": "Plan description", onchange: function (e) { plan.description = e.target.value; changed(); } })));
    outer.append(field("Category", el("select", { "aria-label": "Category", onchange: function (e) { if (e.target.value) plan.category = e.target.value; else delete plan.category; changed(); } },
      [el("option", { value: "", text: "(none)" })].concat((data.categories || []).map(function (c) { return el("option", { value: c, selected: plan.category === c, text: pretty(c) }); })))));

    // plan variables: named settings a row can use as "$name"; each one a small box of its own
    var variables = plan.variables = plan.variables || {};
    outer.append(variablesBox(variables, state, { title: "Settings", hint: "asked for when the plan runs; a row, a group or the trigger uses one as $name ($name.field, $name.1.field for a part)" }));

    // the trigger: which one, and its own arguments, as boxes
    var trigger = plan.trigger;
    var pick = el("select", { "aria-label": "Trigger", onchange: function (e) {
      if (!e.target.value) delete plan.trigger; else plan.trigger = Object.assign({}, plan.trigger && plan.trigger.id === e.target.value ? plan.trigger : {}, { id: e.target.value });
      changed(); redraw();
    } }, [el("option", { value: "", text: "None: log in when the plan is run" })].concat(trigger && /^\$/.test(trigger.id || "") ? [el("option", { value: trigger.id, selected: true, text: "Picked by the setting " + trigger.id })] : [], (data.triggers || []).map(function (t) { return el("option", { value: t.id, selected: !!trigger && trigger.id === t.id, text: t.name || t.id, title: t.description || "" }); })));
    var wholeSetting = typeof trigger === "string" && /^\$/.test(trigger);
    var headButtons = [];
    if (wholeSetting) headButtons.push(el("button", { type: "button", class: "small", title: "Make the trigger a fixed one again, with this setting's values", onclick: function () { triggerFromSetting(plan); changed(); redraw(); } }, ["Unlink"]));
    else if (trigger && typeof trigger === "object" && !/^\$/.test(trigger.id || "")) headButtons.push(el("button", { type: "button", class: "small", title: "Make the whole trigger (which one, ask, question, args) a setting of the plan", onclick: function () { triggerToSetting(plan, data.triggers); changed(); redraw(); } }, ["Make a setting"]));
    var triggerBox = el("div", { class: "nb", "data-depth": "1" }, [el("div", { class: "nb-head" }, [el("span", { class: "nb-title", text: "Trigger" }), el("span", { class: "nb-hint", text: "when a run logs its bots in" }), el("span", {}, headButtons)]),
      wholeSetting ? el("p", { class: "bp-muted", text: "The whole trigger is the setting " + trigger + " (which trigger, ask, question and args). Change its values under the plan settings above, or when running." }) : field("Trigger", pick)]);
    if (trigger && typeof trigger === "object") {
      var rest = {}; Object.keys(trigger).forEach(function (k) { if (k !== "id") rest[k] = trigger[k]; });
      triggerBox.append(box("Trigger settings", rest, { depth: 2, path: ["trigger"], onChange: function () { Object.keys(trigger).forEach(function (k) { if (k !== "id") delete trigger[k]; }); Object.assign(trigger, rest); changed(); }, redraw: function () { Object.keys(trigger).forEach(function (k) { if (k !== "id" && !(k in rest)) delete trigger[k]; }); changed(); redraw(); } }));
    }
    outer.append(triggerBox);

    // the rows
    var rowsHolder = rowsBox(ctx, plan, rows, state, "", "Rows");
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
    return el("div", { class: "bp-footer" }, buttons.concat(extra || []));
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
    var trigger = plan.trigger ? (plan.trigger.id || plan.trigger) : "";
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
    var item = function (p) {
      var running = p.instances && p.instances.length;
      var held = editors[p.id];
      var unsaved = held && held.source === JSON.stringify(p) && Object.keys(changesFor(JSON.parse(held.source), held.plan)).length > 0;
      return el("button", { type: "button", class: "bp-item", role: "option", title: p.description || "", "aria-selected": String(!!chosen && p.id === chosen.id && !ui.newPlan), onclick: function () { var same = ui.selected.plans === p.id; ui.selected.plans = p.id; ui.newPlan = null; if (!same) ui.planMode = unsaved ? "edit" : "run"; ctx.draw(); } },
        [el("span", { text: p.name + (unsaved ? " •" : ""), title: unsaved ? "Unsaved changes" : "" }), el("small", { class: running ? "bp-live" : "", text: running ? "● " + running + " running" : "" })]);
    };
    var inGroup = function (list, category) { return list.filter(function (p) { return category === "__other" ? CATEGORY_ORDER.indexOf(p.category || "") < 0 && p.category : (p.category || "") === category; }); };
    var full = plans.filter(function (p) { return !p.solo; });
    var solo = plans.filter(function (p) { return p.solo; });
    order.forEach(function (category) {
      var inCategory = inGroup(full, category);
      if (!inCategory.length) return;
      items.push(el("div", { class: "bp-group", text: category === "" ? "Other" : category === "__other" ? "More" : pretty(category) }));
      inCategory.forEach(function (p) { items.push(item(p)); });
    });
    if (solo.length) {
      var openSolo = !!filter || ui.soloOpen || (!!chosen && chosen.solo);
      items.push(el("details", { open: openSolo, ontoggle: function (e) { ui.soloOpen = e.target.open; } }, [
        el("summary", { class: "bp-group", style: "cursor:pointer", text: "One script, one bot (" + solo.length + ")" }),
      ].concat(solo.map(item))));
    }
    var list = el("div", { class: "bp-list", role: "listbox", "aria-label": "Plans" }, [search].concat(items));
    var main;
    if (ui.newPlan) main = newPlanView(ctx);
    else if (!chosen) {
      // nothing picked: every plan (not the solo ones) as a card with what it does, by category
      var open = function (p) { ui.selected.plans = p.id; ui.newPlan = null; ui.planMode = "run"; ctx.draw(); };
      var sections = [];
      order.forEach(function (category) {
        var inCategory = inGroup(full, category);
        if (!inCategory.length) return;
        sections.push(el("div", { class: "bp-group", text: category === "" ? "Other" : category === "__other" ? "More" : pretty(category) }));
        sections.push(el("div", { class: "bp-cards" }, inCategory.map(function (p) {
          var running = (p.instances || []).length;
          return el("button", { type: "button", class: "bp-pcard", onclick: function () { open(p); } }, [
            el("b", {}, [el("span", { text: p.name }), running ? el("small", { class: "bp-live", text: "● " + running + " running" }) : null]),
            el("span", { text: p.description || "" }),
          ]);
        })));
      });
      main = el("div", { class: "bp-card" }, [el("p", { class: "bp-muted", text: "Pick a plan to run it, change it or duplicate it. The solo plans (one script on one bot or player) are on the left." })].concat(sections.length ? sections : [el("p", { class: "bp-muted", text: "No plan matches." })]));
    }
    else {
      var held = editorFor(chosen);
      var state = { open: held.open, changed: function () { held.dirty = true; if (held.refresh) held.refresh(); }, redraw: function () { ctx.draw(); } };
      var copy = el("button", { type: "button", onclick: function () {
        var plan = clone(stripRuntime(chosen));
        plan.name = chosen.name + " (copy)"; plan.id = slug(chosen.id + "-copy");
        var taken = {}; data.plans.forEach(function (p) { taken[p.id] = 1; });
        var base = plan.id; for (var n = 2; taken[plan.id]; n++) plan.id = base + "-" + n;
        ui.newPlan = { plan: plan, from: chosen.name, dirty: true };
        ctx.draw();
      }, text: "Duplicate" });
      var remove = el("button", { type: "button", class: "danger", onclick: function () {
        if (confirm("Delete " + chosen.name + (chosen.instances.length ? "? Its " + chosen.instances.length + " running copies stop." : "?"))) ctx.run("/api/bot-scripts/plan/delete", { id: chosen.id }, function () { ui.selected.plans = null; delete editors[chosen.id]; ctx.say("Deleted " + chosen.name); });
      }, text: "Delete" });
      var mode = ui.planMode === "edit" ? "edit" : "run";
      var dirty = Object.keys(changesFor(JSON.parse(held.source), held.plan)).length > 0;
      var running = (chosen.instances || []).length;
      main = el("div", { class: "bp-card" }, [
        el("div", { class: "bp-head" }, [
          el("div", {}, [
            el("h3", { text: chosen.name }),
            chosen.description ? el("p", { class: "bp-muted", text: chosen.description }) : null,
            el("div", {}, [
              chosen.category ? el("span", { class: "bp-badge", text: pretty(chosen.category) }) : null,
              el("span", { class: "bp-badge", title: chosen.id, text: chosen.source === "default" ? "Shipped" : "Yours" }),
              chosen.solo ? el("span", { class: "bp-badge", text: "One bot" }) : null,
              running ? el("span", { class: "bp-badge live", text: running + " running" }) : null,
            ]),
          ]),
          el("div", { class: "bp-actions" }, [el("button", { type: "button", onclick: function () { ui.selected.plans = null; ctx.draw(); }, text: "All plans" }), copy, remove]),
        ]),
        el("div", { class: "bp-tabs", role: "tablist" }, [["run", "Run"], ["edit", dirty ? "Edit •" : "Edit"]].map(function (t) {
          return el("button", { type: "button", role: "tab", "aria-selected": String(mode === t[0]), title: t[0] === "edit" && dirty ? "Unsaved changes" : "", onclick: function () { ui.planMode = t[0]; ctx.draw(); }, text: t[1] });
        })),
        mode === "run"
          ? (ctx.runCard ? ctx.runCard(chosen) : runControls(ctx, chosen))
          : el("div", { style: "display:flex;flex-direction:column;gap:8px" }, [
            planBox(ctx, held.plan, state, { hint: chosen.source === "default" ? "A shipped plan: saving keeps your version beside it." : "" }),
            actionsFor(ctx, held, chosen),
          ]),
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
    // the runs with someone in the game first; those waiting for a trigger under their own heading
    var inGame = function (r) { return r.run.bots.length + r.run.players.length; };
    runs.sort(function (a, b) { return (inGame(b) > 0) - (inGame(a) > 0) || a.run.name.localeCompare(b.run.name); });
    var chosen = runs.filter(function (r) { return r.run.name === ui.selected.runs; })[0] || runs[0] || null;
    if (chosen) ui.selected.runs = chosen.run.name;
    var colour = function (name) { return window.LocalBotsWorld ? window.LocalBotsWorld.colourOf(name) : "var(--muted)"; };
    var title = function (r) { var n = /_(\d+)$/.exec(r.run.name); return r.plan.name + (n && n[1] !== "1" ? " #" + n[1] : ""); };
    var list = el("div", { class: "bp-list", role: "listbox", "aria-label": "Running plans" }, [
      el("div", { class: "bp-actions" }, [el("button", { type: "button", class: "danger small", disabled: runs.length < 2, onclick: function () { if (confirm("Stop all " + runs.length + " running plans?")) ctx.run("/api/bot-scripts/plan/stop-all", {}, function (r) { ctx.say("Stopped " + r.instances.length + " runs"); }); }, text: "Stop all" })]),
    ].concat(runs.length ? runs.map(function (r, i) {
      var count = inGame(r);
      var heading = (i === 0 || inGame(runs[i - 1]) > 0) && !count ? el("div", { class: "bp-group", text: "Nobody in the game yet" }) : i === 0 ? el("div", { class: "bp-group", text: "In the game" }) : null;
      return [heading, el("button", { type: "button", class: "bp-item", role: "option", title: r.run.name, "aria-selected": String(!!chosen && chosen.run.name === r.run.name), onclick: function () { ui.selected.runs = r.run.name; ctx.draw(); } },
        [el("span", {}, [el("span", { class: "bp-colour", style: "background:" + colour(r.run.name) }), title(r)]), el("small", { class: count ? "bp-live" : "", text: count ? count + " in game" : r.run.trigger ? "waiting" : "empty" })])];
    }) : [el("p", { class: "bp-muted", text: "Nothing is running. Run one from Plans." })]));
    var main;
    if (!chosen) main = el("div", { class: "bp-card" }, [el("p", { class: "bp-muted", text: "Nothing is running. Run a plan from Plans and it shows here: who is in it, its settings live, and Stop." }), el("button", { type: "button", style: "align-self:flex-start", onclick: function () { ui.tab = "plans"; ctx.draw(); }, text: "Go to Plans" })]);
    else {
      var plan = chosen.plan;
      var stop = el("button", { type: "button", class: "danger", onclick: function () { ctx.run("/api/bot-scripts/plan/stop", { id: chosen.run.name }, function (r) { ui.selected.runs = null; ctx.say("Stopped " + chosen.run.name + ": " + r.removed.length + " bots logged out"); }); }, text: "Stop this run" });
      var members = chosen.run.bots.concat(chosen.run.players);
      var head = [
        el("div", { class: "bp-head" }, [
          el("div", {}, [
            el("h3", {}, [el("span", { class: "bp-colour", style: "background:" + colour(chosen.run.name) }), title(chosen)]),
            el("div", {}, [
              el("span", { class: "bp-badge", title: "The run's id", text: chosen.run.name }),
              chosen.run.trigger ? el("span", { class: "bp-badge", text: "Trigger: " + chosen.run.trigger.id }) : null,
              el("span", { class: "bp-badge live", text: members.length + " in the game" }),
            ]),
          ]),
          el("div", { class: "bp-actions" }, [members.length && ctx.showRun ? el("button", { type: "button", onclick: function () { ctx.showRun(chosen.run.name); }, text: "Show on map" }) : null, stop]),
        ]),
        members.length ? el("div", { class: "bp-members" }, members.map(function (name) {
          return el("button", { type: "button", class: "bp-chip", title: "Show " + name + " in World", onclick: function () { ui.tab = "world"; ui.selectedPlayer = name; ui.playerTab = null; ctx.draw(); }, text: name });
        })) : el("p", { class: "bp-muted", text: chosen.run.trigger ? "Nobody yet: its bots log in when the trigger fires." : "Nobody in the game." }),
      ];
      if (plan.auto) {
        // a single script's run: its settings change live; "Keep as plan" makes it a plan of its own
        var rows = clone(chosen.run.rows);
        var held = (editors["run:" + chosen.run.name] = editors["run:" + chosen.run.name] || { rows: rows, open: { "1": true } });
        var state = { open: held.open, changed: function () {}, redraw: function () { ctx.draw(); } };
        var temp = { name: plan.name, rows: held.rows };
        var body = rows.map(function (_, i) { return rowBox(ctx, temp, temp.rows, i, state, String(i + 1)); });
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
          el("details", { class: "bp-section", open: !!ui.liveEditOpen, ontoggle: function (e) { ui.liveEditOpen = e.target.open; } }, [
            el("summary", { style: "cursor:pointer;font-weight:600", text: "Change the plan while it runs" }),
            el("p", { class: "bp-muted", text: "Saving changes the plan, and bots join, leave or restart in its running copies." }),
            planBox(ctx, heldPlan.plan, planState, {}),
            actionsFor(ctx, heldPlan, plan),
          ]),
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
  window.LocalBotsPlans = { scopedGroups: scopedGroups, valueInput: valueInput, defaultOf: defaultOf, scopedSpecs: scopedSpecs, plansView: plansView, runsView: runsView, startupView: startupView, box: box, changesFor: changesFor, el: el, pretty: pretty };
})();
