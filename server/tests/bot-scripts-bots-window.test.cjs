"use strict";

// The ::bots window: its layout follows the custom interface rules (ids ascending, parents first,
// text fits its box, nothing overlaps or leaves the panel), and its tabs act through BotScripts'
// control surface.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../plugins/bots/interface/Layout.BotsWindow.Bots");
const { makeHandlers, registerBotsWindow, sessions } = require("../plugins/bots/interface/BotsWindow.Bots");

const K = L.COMPONENT;
const built = L.buildInterface();
const byId = new Map(built.widgets.map((widget) => [widget.id & 0xffff, widget]));

test("layout: ids ascend from 0 to at most 2047, parents come first, JSON is small", () => {
  const ids = built.widgets.map((widget) => widget.id & 0xffff);
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b));
  assert.equal(ids[0], 0);
  assert.ok(ids.at(-1) <= 2047);
  assert.equal(new Set(ids).size, ids.length);
  for (const widget of built.widgets) {
    if (widget.parentId === -1 || widget.parentId === undefined) continue;
    assert.ok((widget.parentId & 0xffff) < (widget.id & 0xffff), `parent of ${widget.id & 0xffff} comes first`);
  }
  assert.ok(JSON.stringify(built).length < 2 * 1024 * 1024);
});

const box = (component) => {
  const widget = byId.get(component);
  return { x: widget.rawX ?? 0, y: widget.rawY ?? 0, width: widget.rawWidth ?? widget.width, height: widget.rawHeight ?? widget.height, widget };
};
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("layout: text uses the stock fonts and fits; nothing leaves its parent; row and field texts never overlap", () => {
  for (const widget of built.widgets.filter((entry) => entry.type === 4)) {
    assert.ok([494, 495, 496].includes(widget.fontId ?? 494), `font of ${widget.id & 0xffff}`);
    if (widget.text) assert.ok(L.textWidth(widget.fontId ?? 494, widget.text) <= (widget.rawWidth ?? widget.width), `"${widget.text}" fits`);
  }
  for (const widget of built.widgets) {
    const parent = byId.get((widget.parentId ?? -1) & 0xffff);
    if (!parent || widget.parentId === -1 || (widget.id & 0xffff) <= K.PANEL) continue;
    const own = box(widget.id & 0xffff);
    const room = { width: parent.rawWidth ?? parent.width ?? L.PANEL.width, height: parent.scrollHeight ?? parent.rawHeight ?? parent.height ?? L.PANEL.height };
    if (!room.width || !own.width) continue;
    const tall = parent === byId.get(K.LIST_VIEW) || parent === byId.get(K.INSPECT_VIEW); // scrolled content
    assert.ok(own.x >= 0 && own.x + own.width <= room.width, `${widget.id & 0xffff} inside its parent's width`);
    if (!tall) assert.ok(own.y >= 0 && own.y + own.height <= room.height, `${widget.id & 0xffff} inside its parent's height`);
  }
  for (let slot = 0; slot < L.ROW.slots; slot++) assert.ok(!overlaps(box(K.ROW_LABEL[slot]), box(K.ROW_DETAIL[slot])));
  for (let slot = 0; slot < L.FIELD.slots; slot++) {
    // The value and the checkbox share a place: only one of them is shown.
    assert.ok(!overlaps(box(K.FIELD_LABEL[slot]), box(K.FIELD_VALUE[slot])), `field ${slot}`);
    assert.ok(!overlaps(box(K.FIELD_LABEL[slot]), box(K.FIELD_CHECK_ON[slot])), `field ${slot}`);
  }
  for (const [, slots] of Object.entries(L.PAGE_BUTTONS)) {
    slots.forEach((variants, slot) => variants.forEach((label) => assert.ok(L.textWidth(L.FONT.BOLD, label) <= L.BUTTONS[slot].width - 8, label)));
  }
  L.TABS.forEach((name) => assert.ok(L.textWidth(L.FONT.BODY, name) <= L.TAB_BOX.width - 8));
  assert.equal(L.fit(L.FONT.BODY, "a very long bot name that cannot fit", 60).endsWith("..."), true);
});

function fakePlayer(name = "Admin") {
  return {
    interfaceId: -1, strings: new Map(), hidden: new Map(),
    setInterfaceId(id) { this.interfaceId = id; },
    getInterfaceId() { return this.interfaceId; },
    getUsername: () => name,
    getLocation: () => ({ getX: () => 3200, getY: () => 3210, getZ: () => 0 }),
    setEnteredSyntaxAction(action) { this.input = action; },
    getPacketSender() {
      const player = this;
      return {
        sendString(value, id) { player.strings.set(id, value); },
        sendInterfaceDisplayState(id, hidden) { player.hidden.set(id, hidden); },
        sendSubInterface(parent, group, type, options) { player.sub = { parent, group, options }; },
        sendEnterInputPrompt(prompt) { player.prompt = prompt; },
      };
    },
  };
}

function fakeControl() {
  const calls = [];
  const bots = [{ username: "sb1", name: "Sb1", at: { x: 3201, y: 3211, z: 0 }, script: { id: "roam", params: {} } }];
  const plans = [
    { id: "oaks", name: "Varrock oaks", description: "", source: "shipped", rows: [{ script: "roam", count: 4, params: { radius: 3 } }], trigger: { id: "oaks-wait", ask: true }, deployed: null },
    { id: "default-roam", name: "Roam setup", description: "", source: "shipped", rows: [{ script: "roam", count: 1 }], deployed: null },
    { id: "mine", name: "Mine", description: "", source: "saved", rows: [{ script: "roam", count: 2 }], deployed: null },
  ];
  let mine = null;
  const control = (action, args = {}) => {
    calls.push([action, args]);
    switch (action) {
      case "list": return bots;
      case "scripts": return [
        { id: "roam", name: "Roam", group: "world", description: "Walks around", params: { radius: { type: "number", default: 6, min: 1, max: 30 }, run: { type: "boolean", default: false } } },
        { id: "chop", name: "Chop trees", group: "skilling", description: "", params: {} },
      ];
      case "plans": return plans;
      case "playing": return { run: mine };
      case "deploy": return { spawned: Array.from({ length: args.count }, (_, i) => `n${i}`), plan: "run-roam-1" };
      case "play": mine = { status: "running", name: args.script }; return {};
      case "unplay": mine = null; return {};
      case "remove": return {};
      case "script-triggers": return [{ id: "oaks-wait", ask: true }];
      case "triggers": return [{ id: "oaks-wait", ask: true }, { id: "other-wait", ask: false }];
      case "script-run": {
        const id = `script-${args.script}`;
        const plan = { id, name: args.script, auto: true, source: "saved", rows: [{ script: args.script, count: 4 }], deployed: null, instances: [{ name: id, bots: [], players: [], variables: {}, trigger: { id: args.trigger, ask: args.ask === true } }] };
        plans.push(plan);
        return { ok: true, instance: id, waiting: args.trigger };
      }
      case "plan-stop-all": {
        const stopped = plans.flatMap((p) => (p.instances ?? []).map((entry) => entry.name));
        for (const p of plans) { p.instances = []; p.deployed = null; }
        return { instances: stopped, removed: ["a", "b"], stopped: [] };
      }
      case "plan-parameters": return plans.find((p) => p.id === args.id).rows.map((r, row) => ({
        row, script: r.script, name: "Roam", count: (args.rows?.[row] ?? r).count, countVariable: null,
        params: [{ key: "radius", label: "radius", type: "number", value: (args.rows?.[row] ?? r).params?.radius ?? 6, variable: null }],
      }));
      case "plan-preview": return { rows: [], bots: 4, players: 0, problems: [] };
      case "plan-deploy": {
        // Every run is a copy with a name of its own: oaks_1, oaks_2...; with a trigger it waits.
        const plan = plans.find((p) => p.id === args.id);
        plan.instances ??= [];
        let n = 1;
        while (plan.instances.some((entry) => entry.name === `${plan.id}_${n}`)) n++;
        const trigger = args.trigger && args.trigger !== "now" ? { id: args.trigger, ask: args.ask === true } : args.trigger === undefined && plan.trigger ? plan.trigger : null;
        plan.instances.push({ name: `${plan.id}_${n}`, bots: trigger ? [] : ["a", "b"], players: [], variables: {}, trigger });
        plan.deployed = { bots: plan.instances.flatMap((entry) => entry.bots), players: [] };
        return { instance: `${plan.id}_${n}`, bots: trigger ? [] : ["a", "b"], players: [], problems: [], ...(trigger ? { waiting: trigger.id } : {}) };
      }
      case "plan-stop": {
        const plan = plans.find((p) => p.id === args.id) ?? plans.find((p) => p.instances?.some((entry) => entry.name === args.id));
        const gone = plan.instances.filter((entry) => entry.name === args.id || plan.id === args.id).map((entry) => entry.name);
        plan.instances = plan.instances.filter((entry) => !gone.includes(entry.name));
        plan.deployed = plan.instances.length ? { bots: ["a", "b"], players: [] } : null;
        return { removed: ["a", "b"], stopped: [], instances: gone };
      }
      case "plan-save": plans.push({ ...args.plan, source: "saved", deployed: null }); return args.plan;
      case "plan-update": Object.assign(plans.find((p) => p.id === args.id), args.changes); return {};
      case "plan-delete": plans.splice(plans.findIndex((p) => p.id === args.id), 1); return { removed: args.id };
      default: throw new Error(`unexpected ${action}`);
    }
  };
  return { control, calls, plans };
}

const fakeFavourites = () => {
  const sets = { scripts: new Set(), plans: new Set() };
  return { of: (_, kind) => sets[kind], toggle: (_, kind, id) => (sets[kind].delete(id) ? false : (sets[kind].add(id), true)), sets };
};

const click = (component) => ({ buttonId: L.uid(component), opId: 1 });
const text = (player, component) => player.strings.get(L.uid(component));
const shown = (player, component) => player.hidden.get(L.uid(component)) === false;
const setup = (tab) => {
  const fake = fakeControl();
  const favourites = fakeFavourites();
  const ui = makeHandlers({ control: fake.control, favourites });
  const player = fakePlayer();
  ui.open(player, tab);
  return { ...fake, favourites, ui, player };
};
const rowOf = (player, label) => Array.from({ length: L.ROW.slots }, (_, i) => i).find((i) => text(player, K.ROW_LABEL[i]) === label || text(player, K.ROW_HEADER[i]) === label);
/** A row that is drawn now (hidden slots keep their last text). */
const listed = (player, label) => {
  const i = rowOf(player, label);
  return i !== undefined && (shown(player, K.ROW_BAND[i]) || shown(player, K.ROW_HEADER[i])) ? i : undefined;
};
const button = (tab, slot, variant = 0) => click(K.BUTTON_LABEL[tab][slot][variant]);
/** What the client sends as the search box changes (the runtime's search socket). */
const typed = (ui, player, query, { session } = {}) => {
  const event = { player, packet: { groupId: L.GROUP_ID, childId: K.SEARCH_REQUEST, widgetId: L.uid(K.SEARCH_REQUEST), opId: 1, target: JSON.stringify({ session: session ?? sessions.get(player).session, sequence: 1, query }) } };
  ui.searchRequest(event);
  return event.handled ? undefined : false;
};

test("Bot scripts tab: sections, search, star moves to the top", () => {
  const { ui, player, favourites } = setup(L.TAB.SCRIPTS);
  assert.equal(text(player, K.ROW_HEADER[0]), "SKILLING");
  assert.equal(text(player, K.ROW_LABEL[1]), "Chop trees");
  assert.equal(text(player, K.ROW_HEADER[2]), "WORLD LIFE");
  assert.equal(text(player, K.ROW_DETAIL[3]), "1 running");
  ui.clickRow({ player, ...click(K.ROW_BAND[3]) });
  assert.equal(text(player, K.TITLE), "Roam");
  ui.clickButton({ player, ...button(L.TAB.SCRIPTS, 2) });
  assert.ok(favourites.sets.scripts.has("roam"));
  assert.equal(text(player, K.ROW_HEADER[0]), "FAVOURITES");
  assert.equal(text(player, K.ROW_LABEL[1]), "Roam");
  assert.ok(shown(player, K.ROW_STAR[1]));
  // Search: typed in the box itself, the list narrows with every change
  typed(ui, player, "cho");
  assert.equal(rowOf(player, "Roam"), undefined);
  assert.ok(rowOf(player, "Chop trees") !== undefined);
  typed(ui, player, "");
  assert.ok(rowOf(player, "Roam") !== undefined);
  assert.equal(typed(ui, player, "chop", { session: "someone else's" }), undefined);
  assert.ok(rowOf(player, "Roam") !== undefined, "a request for another session is ignored");
});

test("Bot scripts tab: set parameters, deploy new bots, run on me, stop, run with a trigger", () => {
  const { ui, player, calls, plans } = setup(L.TAB.SCRIPTS);
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Roam")]) });
  assert.equal(text(player, K.FIELD_LABEL[0]), "Run on");
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) }); // How many
  player.input.execute("5");
  ui.clickField({ player, ...click(K.FIELD_BAND[3]) }); // run: yes/no
  ui.clickButton({ player, ...button(L.TAB.SCRIPTS, 0) });
  assert.deepEqual(calls.find(([a]) => a === "deploy")[1], { script: "roam", count: 5, params: { run: true }, location: { x: 3200, y: 3210, z: 0 }, source: "bots" });
  assert.match(text(player, K.STATUS), /Logged in 5/);
  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Run on: Me
  ui.clickButton({ player, ...button(L.TAB.SCRIPTS, 0) });
  assert.deepEqual(calls.find(([a]) => a === "play")[1].username, "Admin");
  ui.clickButton({ player, ...button(L.TAB.SCRIPTS, 1) }); // Stop
  assert.ok(calls.some(([a, args]) => a === "remove" && args.username === "sb1"));
  assert.ok(calls.some(([a]) => a === "unplay"));
  // A trigger: Run waits for it (listed under Running)
  const labelOf = (kind) => Array.from({ length: L.FIELD.slots }, (_, i) => i).find((i) => text(player, K.FIELD_LABEL[i]) === kind);
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Roam")]) });
  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Run on: Player
  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Run on: new bots again
  const trig = labelOf("Trigger");
  assert.equal(text(player, K.FIELD_VALUE[trig]), "Now");
  ui.clickField({ player, ...click(K.FIELD_BAND[trig]) });
  assert.equal(text(player, K.FIELD_VALUE[trig]), "oaks-wait");
  ui.clickButton({ player, ...button(L.TAB.SCRIPTS, 0) });
  assert.equal(calls.find(([a]) => a === "script-run")[1].trigger, "oaks-wait");
  assert.ok(plans.some((p) => p.id === "script-roam"));
});

test("Bot scripts tab: To plan saves the script as a plan of your own", () => {
  const { ui, player, calls, plans } = setup(L.TAB.SCRIPTS);
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Roam")]) });
  ui.clickButton({ player, ...button(L.TAB.SCRIPTS, 3) });
  player.input.execute("My roamers");
  const saved = calls.find(([a]) => a === "plan-save")[1].plan;
  assert.equal(saved.id, "my-roamers");
  assert.equal(saved.rows[0].script, "roam");
  assert.ok(plans.some((p) => p.id === "my-roamers"));
});

test("Bot plans tab: sections, deploy with changed rows, stop, arm, star", () => {
  const { ui, player, calls, plans, favourites } = setup(L.TAB.PLANS);
  assert.equal(text(player, K.ROW_LABEL[0]), "+ New plan");
  for (const header of ["MINIGAMES", "SCRIPT DEFAULTS", "MY PLANS"]) assert.ok(rowOf(player, header) !== undefined, header);
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Varrock oaks")]) });
  assert.equal(text(player, K.TITLE), "Varrock oaks");
  const labels = Array.from({ length: L.FIELD.slots }, (_, i) => text(player, K.FIELD_LABEL[i]));
  const radius = labels.findIndex((label) => label?.trim() === "radius");
  assert.ok(radius > 0);
  ui.clickField({ player, ...click(K.FIELD_BAND[radius]) });
  player.input.execute("9");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 0) });
  const deployed = calls.find(([a]) => a === "plan-deploy")[1];
  assert.deepEqual(deployed.rows, [{ script: "roam", count: 4, params: { radius: 9 } }]);
  assert.equal(plans[0].rows[0].params.radius, 3, "the plan itself is unchanged until Save");
  // Run is one action: the plan's own trigger (oaks-wait) means this copy waits; the plan stays listed to run again.
  assert.equal(deployed.trigger, "oaks-wait");
  assert.equal(deployed.ask, true);
  assert.equal(plans[0].instances[0].name, "oaks_1");
  assert.ok(rowOf(player, "Varrock oaks") !== undefined, "the plan is still listed");
  assert.equal(rowOf(player, "oaks_1"), undefined, "copies are listed under Running, not here");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 0) });
  assert.equal(plans[0].instances.length, 2, "Run again: a second copy side by side");
  // Stop on the plan stops every copy
  assert.ok(shown(player, K.BUTTON_LABEL[L.TAB.PLANS][1][0]), "Stop shows while copies run");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 1) });
  assert.equal(plans[0].instances.length, 0);
  assert.ok(!shown(player, K.BUTTON_LABEL[L.TAB.PLANS][1][0]), "Stop is not drawn with nothing running");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 2) }); // Star
  assert.ok(favourites.sets.plans.has("oaks"));
});

test("Running tab: every run listed, stop one, stop all asks twice", () => {
  const { ui, player, calls, plans } = setup(L.TAB.PLANS);
  ui.clickRow({ player, ...click(K.ROW_BAND[listed(player, "Varrock oaks")]) });
  ui.clickButton({ player, ...button(L.TAB.PLANS, 0) }); // oaks_1, waiting
  ui.clickRow({ player, ...click(K.ROW_BAND[listed(player, "Mine")]) });
  ui.clickButton({ player, ...button(L.TAB.PLANS, 0) }); // mine_1, now
  ui.clickTab({ player, ...click(K.TAB_LABEL[L.TAB.RUNNING]) });
  assert.ok(listed(player, "WAITING FOR A TRIGGER") !== undefined);
  assert.ok(listed(player, "RUNNING") !== undefined);
  assert.ok(listed(player, "oaks_1") !== undefined && listed(player, "mine_1") !== undefined);
  ui.clickRow({ player, ...click(K.ROW_BAND[listed(player, "oaks_1")]) });
  ui.clickButton({ player, ...button(L.TAB.RUNNING, 0) }); // Stop
  assert.deepEqual(calls.filter(([a]) => a === "plan-stop").map(([, args]) => args.id), ["oaks_1"]);
  assert.equal(listed(player, "oaks_1"), undefined);
  ui.clickButton({ player, ...button(L.TAB.RUNNING, 1) });
  assert.ok(!calls.some(([a]) => a === "plan-stop-all"), "first press only asks");
  ui.clickButton({ player, ...button(L.TAB.RUNNING, 1, 1) });
  assert.ok(calls.some(([a]) => a === "plan-stop-all"));
  assert.equal(plans.find((p) => p.id === "mine").instances.length, 0);
  assert.equal(listed(player, "mine_1"), undefined);
});

test("Bot plans tab: save changes, save as a copy, rename, delete needs a second press", () => {
  const { ui, player, calls, plans } = setup(L.TAB.PLANS);
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Mine")]) });
  const labels = () => Array.from({ length: L.FIELD.slots }, (_, i) => text(player, K.FIELD_LABEL[i]));
  const count = labels().findIndex((label) => label?.startsWith("1. "));
  ui.clickField({ player, ...click(K.FIELD_BAND[count]) });
  player.input.execute("7");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 4) }); // Save as
  player.input.execute("Mine copy");
  const copy = plans.find((p) => p.id === "mine-copy");
  assert.equal(copy.rows[0].count, 7);
  assert.equal(plans.find((p) => p.id === "mine").rows[0].count, 2);
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Mine")]) });
  ui.clickField({ player, ...click(K.FIELD_BAND[count]) });
  player.input.execute("3");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 3) }); // Save
  assert.equal(plans.find((p) => p.id === "mine").rows[0].count, 3);
  ui.clickButton({ player, ...button(L.TAB.PLANS, 5) }); // Rename
  player.input.execute("Mine two");
  assert.equal(plans.find((p) => p.id === "mine").name, "Mine two");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 6) });
  assert.ok(plans.some((p) => p.id === "mine"), "first press only asks");
  ui.clickButton({ player, ...button(L.TAB.PLANS, 6) });
  assert.ok(!plans.some((p) => p.id === "mine"));
  assert.ok(calls.some(([a]) => a === "plan-delete"));
});

test("Bot plans tab: new plan from the bots in the game", () => {
  const { ui, player, plans } = setup(L.TAB.PLANS);
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  ui.clickButton({ player, ...button(L.TAB.PLANS, 4) });
  player.input.execute("Snapshot");
  const plan = plans.find((p) => p.id === "snapshot");
  assert.equal(plan.rows[0].script, "roam");
  assert.equal(plan.rows[0].count, 1);
});

test("clicks without the window open do nothing; a stale prompt answer is ignored; logout forgets the window", () => {
  const { control, calls } = fakeControl();
  const ui = makeHandlers({ control, favourites: fakeFavourites() });
  const player = fakePlayer();
  assert.equal(ui.clickRow({ player, ...click(K.ROW_BAND[0]) }), false);
  ui.open(player, L.TAB.SCRIPTS);
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Roam")]) });
  ui.clickButton({ player, ...button(L.TAB.SCRIPTS, 3) }); // To plan: asks for a name
  const stale = player.input;
  ui.clickTab({ player, ...click(K.TAB_LABEL[L.TAB.PLANS]) });
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  ui.clickButton({ player, ...button(L.TAB.PLANS, 4) }); // a new prompt
  stale.execute("zzz");
  assert.ok(!calls.some(([a]) => a === "plan-save"), "an answer to an old prompt is ignored");
  player.setInterfaceId(-1);
  assert.equal(ui.clickRow({ player, ...click(K.ROW_BAND[0]) }), false);
  const registered = {};
  const api = {
    registerCustomInterface() {}, onInterfaceActionButton() {},
    onPlayerLogout(handler) { registered.logout = handler; },
  };
  assert.equal(typeof registerBotsWindow(api, control, { favourites: fakeFavourites() }), "function");
  sessions.set(player, {});
  registered.logout({ player });
  assert.equal(sessions.has(player), false);
});

test("a long description is cut to the lines above the inspector's well, never over its fields", () => {
  const long = "Pickpockets people for Thieving: a named NPC or the best its level allows, eating when hurt, opening coin pouches and banking the loot when the pack is full. ".repeat(3);
  const cut = L.clampLines(L.FONT.BODY, long, L.INSPECT.width, L.INSPECT.subtitle.lines);
  assert.ok(L.lineCount(L.FONT.BODY, cut, L.INSPECT.width) <= L.INSPECT.subtitle.lines);
  assert.ok(cut.endsWith("..."));
  assert.equal(L.clampLines(L.FONT.BODY, "Short.", L.INSPECT.width, 3), "Short.");
  assert.ok(L.INSPECT.subtitle.y + L.INSPECT.subtitle.lines * L.INSPECT.subtitle.lineHeight <= L.INSPECT.wellY, "three lines end above the well");
  const { player, ui } = (() => { const s = setup(L.TAB.SCRIPTS); return s; })();
  ui.clickRow({ player, ...click(K.ROW_BAND[rowOf(player, "Roam")]) });
  assert.ok(L.lineCount(L.FONT.BODY, text(player, K.SUBTITLE), L.INSPECT.width) <= L.INSPECT.subtitle.lines);
});

test("the footer and every list row sit inside the panel", () => {
  assert.ok(L.FOOTER.y + L.FOOTER.height <= L.PANEL.height - 4);
  const last = L.BUTTONS[L.BUTTONS.length - 1];
  assert.ok(last.x + last.width <= L.PANEL.width - 8);
  assert.ok(L.LIST.wellY + L.LIST.wellHeight < L.STATUS.y && L.STATUS.y + L.STATUS.height < L.FOOTER.y);
  assert.ok(L.INSPECT.x + L.INSPECT.width <= L.PANEL.width - 8);
});
