"use strict";

// The ::bots window: its layout follows the custom interface rules (ids ascending, parents first,
// text fits its box, nothing overlaps or leaves the panel), and its tabs act through BotScripts'
// control surface.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../plugins/bot-scripts/interface/Layout.BotsWindow.BotScripts");
const { makeHandlers, registerBotsWindow, sessions } = require("../plugins/bot-scripts/interface/BotsWindow.BotScripts");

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
    const parts = [box(K.FIELD_LABEL[slot]), box(K.FIELD_VALUE[slot]), box(K.FIELD_CHECK_ON[slot])];
    parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => assert.ok(!overlaps(a, b), `field ${slot}`)));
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
  const bots = [{ username: "sb1", name: "Sb1", at: { x: 3201, y: 3211, z: 0 }, script: { id: "roam", params: { radius: 6, run: false } }, state: "running its script", takeover: null }];
  const plans = [{ id: "oaks", name: "Varrock oaks", description: "", source: "default", rows: [{ script: "skilling", count: 4 }], deployed: null }];
  let mine = null;
  const control = (action, args = {}) => {
    calls.push([action, args]);
    switch (action) {
      case "list": return bots;
      case "scripts": return [{ id: "roam", name: "Roam", group: "world", description: "Walks around", params: { radius: { type: "number", default: 6, min: 1, max: 30 }, run: { type: "boolean", default: false } } },
        { id: "skilling", name: "Skilling", description: "", params: {} }];
      case "plans": return plans;
      case "playing": return { username: args.username, bot: false, run: mine };
      case "params": Object.assign(bots[0].script.params, args.params); return bots[0];
      case "deploy": return { spawned: Array.from({ length: args.count }, (_, i) => `n${i}`) };
      case "play": mine = { status: "running", name: args.script, origin: args.origin }; return {};
      case "unplay": mine = null; return {};
      case "hold": bots[0].takeover = { by: "hold" }; return bots[0];
      case "release": bots[0].takeover = null; return bots[0];
      case "remove": return {};
      case "removeall": return { removed: ["sb1"] };
      case "plan-parameters": return plans.find((entry) => entry.id === args.id).rows.map((r, row) => ({
        row, script: r.script, name: r.script === "skilling" ? "Skilling" : r.script, count: (args.rows?.[row] ?? r).count, countVariable: null, location: null,
        params: r.script === "roam" ? [{ key: "radius", label: "radius", type: "number", default: 6, value: (args.rows?.[row] ?? r).params?.radius ?? 6, variable: null }] : [],
      }));
      case "plan-update": Object.assign(plans.find((entry) => entry.id === args.id), args.changes); return {};
      case "script-triggers": return [{ id: "oaks-wait", plan: "oaks", ask: true, row: plans[0].rows[0] }];
      case "script-arm": {
        const plan = { id: `script-${args.script}`, name: args.script, auto: true, source: "saved", rows: [{ script: args.script, count: args.count ?? 4, params: args.params }], trigger: { id: args.trigger ?? "oaks-wait", ask: true }, armed: { variables: {}, ask: args.ask ?? true }, deployed: null };
        plans.push(plan);
        return plan;
      }
      case "script-disarm": plans.splice(plans.findIndex((entry) => entry.id === `script-${args.script}`), 1); return { removed: ["t9"] };
      case "plan-preview": return { rows: plans[0].rows.map((r) => ({ ...r, where: args.location })), bots: 4, players: 0, problems: [] };
      case "plan-players": return plans[0].rows.map((r) => ({ script: r.script, params: {}, players: args.players }));
      case "plan-deploy": plans[0].deployed = { bots: args.players ? [] : ["a", "b"], players: args.players ?? [] }; return args.players ? { bots: [], players: args.players, problems: [] } : { bots: ["a", "b"], players: [], problems: [] };
      case "plan-stop": plans[0].deployed = null; return { removed: ["a", "b"] };
      case "plan-save": plans.push({ ...args.plan, source: "saved", deployed: null }); return args.plan;
      case "plan-delete": return {};
      case "plan-arm": {
        const plan = plans.find((entry) => entry.id === args.id);
        plan.armed = { variables: args.variables ?? {}, ask: args.ask === true };
        return plan;
      }
      case "plan-disarm": {
        const plan = plans.find((entry) => entry.id === args.id);
        plan.armed = null;
        return { ...plan, removed: ["t1"] };
      }
      default: throw new Error(`unexpected ${action}`);
    }
  };
  return { control, calls, bots, plans };
}

const ctxOf = (control) => ({
  control,
  routines: () => [{ id: "oak_trees", skill: "woodcutting", level: 15 }, { id: "yew_trees", skill: "woodcutting", level: 60 }, { id: "copper_ore", skill: "mining", level: 1 }],
  skillLevel: () => 30,
});
const click = (component) => ({ buttonId: L.uid(component), opId: 1 });
const shown = (player, component) => player.hidden.get(L.uid(component)) === false;
const text = (player, component) => player.strings.get(L.uid(component));

test("Bots tab: select a bot, flip a yes/no live, type a number, hold and release, log out", () => {
  const { control, calls, bots } = fakeControl();
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player);
  assert.equal(player.sub.group, L.GROUP_ID);
  assert.equal(text(player, K.ROW_LABEL[0]), "Sb1");
  assert.ok(!shown(player, K.ROW_BAND[1]));
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  assert.equal(text(player, K.TITLE), "Sb1");
  assert.equal(text(player, K.FIELD_LABEL[0]), "Script");
  assert.equal(text(player, K.FIELD_LABEL[2]), "run");
  ui.clickField({ player, ...click(K.FIELD_BAND[2]) });
  assert.equal(bots[0].script.params.run, true);
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) });
  assert.match(player.prompt, /radius \(1-30\)/);
  player.input.execute("12");
  assert.equal(bots[0].script.params.radius, 12);
  assert.equal(text(player, K.FIELD_VALUE[1]), "12");
  ui.clickField({ player, buttonId: L.uid(K.FIELD_BAND[1]), opId: 2, option: "Reset" });
  assert.equal(bots[0].script.params.radius, 6);
  assert.ok(shown(player, K.BUTTON_LABEL[L.TAB.BOTS][0][0]));
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.BOTS][0][0]) });
  assert.ok(shown(player, K.BUTTON_LABEL[L.TAB.BOTS][0][1]), "Release shows once held");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.BOTS][0][1]) });
  assert.equal(bots[0].takeover, null);
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.BOTS][1][0]) });
  assert.deepEqual(calls.find(([action]) => action === "remove")[1], { username: "sb1" });
  // A stale prompt answer after the window moved on does nothing.
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) });
  const stale = player.input;
  ui.clickTab({ player, ...click(K.TAB_LABEL[L.TAB.PLANS]) });
  stale.execute("99");
  assert.notEqual(bots[0].script.params.radius, 99);
});

test("Scripts tab: draft parameters, then deploy new bots here, on yourself or on another player", () => {
  const { control, calls } = fakeControl();
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player, L.TAB.SCRIPTS);
  // Scripts sit under a group header (roam is World life); a header cannot be selected.
  assert.equal(text(player, K.ROW_LABEL[0]), "WORLD LIFE");
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  assert.equal(text(player, K.FIELD_LABEL[0]) || "", "");
  ui.clickRow({ player, ...click(K.ROW_BAND[1]) });
  assert.equal(text(player, K.FIELD_LABEL[0]), "Run on");
  assert.equal(text(player, K.FIELD_VALUE[0]), "New bots");
  assert.equal(text(player, K.FIELD_LABEL[2]), "Usually set");
  assert.match(text(player, K.FIELD_VALUE[2]), /^radius=/);
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) }); // How many
  player.input.execute("5");
  ui.clickField({ player, ...click(K.FIELD_BAND[4]) }); // run: yes/no
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.SCRIPTS][0][0]) });
  assert.deepEqual(calls.find(([action]) => action === "deploy")[1], { script: "roam", count: 5, params: { run: true }, location: { x: 3200, y: 3210, z: 0 }, source: "bots" });
  assert.match(text(player, K.STATUS), /Logged in 5 on roam/);

  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Run on: Me
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.SCRIPTS][0][0]) });
  assert.deepEqual(calls.filter(([action]) => action === "play").at(-1)[1], { username: "Admin", script: "roam", params: { run: true }, origin: "bots" });

  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Run on: A player
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.SCRIPTS][0][0]) });
  assert.match(text(player, K.STATUS), /Type the player's name/);
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) });
  player.input.execute("Zezima");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.SCRIPTS][0][0]) });
  assert.equal(calls.filter(([action]) => action === "play").at(-1)[1].username, "Zezima");

  // You show on the Bots tab while your script runs, and Stop ends it.
  ui.clickTab({ player, ...click(K.TAB_LABEL[L.TAB.BOTS]) });
  assert.equal(text(player, K.ROW_LABEL[0]), "You");
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  assert.ok(shown(player, K.BUTTON_LABEL[L.TAB.BOTS][1][1]));
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.BOTS][1][1]) });
  assert.ok(calls.some(([action, args]) => action === "unplay" && args.username === "Admin"));
});

test("Plans tab: deploy and stop a plan, save the bots as a plan", () => {
  const { control, calls, plans } = fakeControl();
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player, L.TAB.PLANS);
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  assert.equal(text(player, K.FIELD_LABEL[0]), "Run on");
  assert.equal(text(player, K.FIELD_VALUE[0]), "New bots");
  // Each row: its script and count, then its script's parameters (skilling takes none here).
  assert.equal(text(player, K.FIELD_LABEL[1]), "1. Skilling");
  assert.equal(text(player, K.FIELD_VALUE[1]), "4 bots");
  assert.match(text(player, K.SUBTITLE), /Deploy logs in 4 bots/);
  assert.ok(!calls.some(([action]) => action === "plan-deploy"), "previewing starts nothing");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][0][0]) });
  assert.ok(plans[0].deployed);
  assert.ok(shown(player, K.BUTTON_LABEL[L.TAB.PLANS][0][1]));
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][0][1]) });
  assert.equal(plans[0].deployed, null);
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][2][0]) });
  player.input.execute("My Roamers");
  const saved = calls.find(([action]) => action === "plan-save")[1].plan;
  assert.equal(saved.id, "my-roamers");
  assert.deepEqual(saved.rows[0], { script: "roam", count: 1, params: { radius: 6, run: false }, location: { x: 3201, y: 3211, z: 0 } });
});

test("Plans tab: run a plan on yourself or on named players instead of new bots", () => {
  const { control, calls } = fakeControl();
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player, L.TAB.PLANS);
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Run on: Me
  assert.equal(text(player, K.FIELD_VALUE[0]), "Me");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][0][0]) });
  assert.deepEqual(calls.filter(([action]) => action === "plan-deploy").at(-1)[1].players, ["Admin"]);
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][0][1]) }); // Stop
  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Run on: A player
  assert.equal(text(player, K.FIELD_VALUE[0]), "A player");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][0][0]) });
  assert.match(text(player, K.STATUS), /Type the players' names/);
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) }); // Players
  player.input.execute("Ann, Bob");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][0][0]) });
  assert.deepEqual(calls.filter(([action]) => action === "plan-deploy").at(-1)[1].players, ["Ann", "Bob"]);
  assert.match(text(player, K.STATUS), /2 players/);
});

test("Plans tab: arm a plan with a trigger (asking first or not), then disarm it", () => {
  const { control, calls, plans } = fakeControl();
  plans[0] = { ...plans[0], variables: { bots: { type: "number", label: "Bots", default: 4 } }, trigger: { id: "oaks-wait", ask: true }, armed: null };
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player, L.TAB.PLANS);
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  assert.equal(text(player, K.FIELD_LABEL[0]), "Trigger");
  assert.match(text(player, K.FIELD_VALUE[0]), /Off/);
  assert.equal(text(player, K.FIELD_LABEL[1]), "Ask first");
  assert.equal(text(player, K.FIELD_VALUE[1]), "Yes", "the plan's trigger asks first by default");
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) }); // Ask first: No
  assert.equal(text(player, K.FIELD_VALUE[1]), "No");
  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Arm
  assert.deepEqual(calls.filter(([action]) => action === "plan-arm").at(-1)[1], { id: "oaks", variables: {}, ask: false });
  assert.match(text(player, K.FIELD_VALUE[0]), /^Armed/);
  assert.equal(text(player, K.ROW_DETAIL[0]), "armed");
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) }); // Ask first again: re-armed asking
  assert.equal(calls.filter(([action]) => action === "plan-arm").at(-1)[1].ask, true);
  ui.clickField({ player, ...click(K.FIELD_BAND[0]) }); // Disarm
  assert.ok(calls.some(([action]) => action === "plan-disarm"));
  assert.match(text(player, K.STATUS), /disarmed: 1 bots logged out/);
  assert.match(text(player, K.FIELD_VALUE[0]), /Off/);
});

test("Me tab (Auto-skill): jobs by skill with levels, tick one, start skilling on yourself, stop", () => {
  const { control, calls } = fakeControl();
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player, L.TAB.ME);
  assert.equal(text(player, K.ROW_LABEL[0]), "Woodcutting");
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  const labels = [0, 1].map((slot) => text(player, K.FIELD_LABEL[slot]));
  assert.ok(labels.includes("Oak trees") && labels.includes("Yew trees"));
  const yew = labels.indexOf("Yew trees");
  const oak = labels.indexOf("Oak trees");
  assert.match(text(player, K.FIELD_VALUE[yew]), /lvl 60/);
  ui.clickField({ player, ...click(K.FIELD_BAND[yew]) });
  assert.match(text(player, K.STATUS), /level 60/);
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.ME][0][0]) });
  assert.match(text(player, K.STATUS), /Tick a job/);
  ui.clickField({ player, ...click(K.FIELD_BAND[oak]) });
  assert.ok(shown(player, K.FIELD_CHECK_ON[oak]));
  ui.clickField({ player, ...click(K.FIELD_BAND[3]) }); // Pace: human
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.ME][0][0]) });
  const play = calls.filter(([action]) => action === "play").at(-1)[1];
  assert.equal(play.script, "skilling");
  assert.equal(play.params.routine, "oak_trees");
  assert.equal(play.params.pace, "human");
  assert.ok(shown(player, K.BUTTON_LABEL[L.TAB.ME][0][1]), "Restart once running");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.ME][1][0]) });
  assert.ok(calls.some(([action]) => action === "unplay"));
});

test("clicks without the window open do nothing; logout forgets the player's window", () => {
  const { control } = fakeControl();
  const registered = { buttons: [], logout: null, iface: null };
  const api = {
    registerCustomInterface: (iface) => { registered.iface = iface; },
    onInterfaceActionButton: (uids, handler) => registered.buttons.push([uids, handler]),
    onPlayerLogout: (handler) => { registered.logout = handler; },
  };
  const open = registerBotsWindow(api, control, ctxOf(control));
  assert.equal(registered.iface.groupId, L.GROUP_ID);
  const player = fakePlayer();
  open(player);
  player.setInterfaceId(-1);
  const [, clickRow] = registered.buttons[1];
  assert.equal(clickRow({ player, ...click(K.ROW_BAND[0]) }), false);
  assert.ok(sessions.has(player));
  registered.logout({ player });
  assert.equal(sessions.has(player), false);
});

test("Plans tab: every row shows its script's parameters; a change goes with the deploy, and a row count too", () => {
  const { control, calls, plans } = fakeControl();
  plans[0] = { ...plans[0], rows: [{ script: "roam", count: 2, params: { radius: 3 } }] };
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player, L.TAB.PLANS);
  ui.clickRow({ player, ...click(K.ROW_BAND[0]) });
  assert.equal(text(player, K.FIELD_LABEL[1]), "1. roam");
  assert.equal(text(player, K.FIELD_LABEL[2]).trim(), "radius");
  assert.equal(text(player, K.FIELD_VALUE[2]), "3");
  ui.clickField({ player, ...click(K.FIELD_BAND[2]) });
  player.input.execute("9");
  assert.equal(text(player, K.FIELD_VALUE[2]), "9", "the row's parameter as it will deploy");
  ui.clickField({ player, ...click(K.FIELD_BAND[1]) });
  player.input.execute("5");
  ui.clickButton({ player, ...click(K.BUTTON_LABEL[L.TAB.PLANS][0][0]) });
  const deployed = calls.filter(([action]) => action === "plan-deploy").at(-1)[1];
  assert.deepEqual(deployed.rows, [{ script: "roam", count: 5, params: { radius: 9 } }]);
  assert.deepEqual(plans[0].rows[0].params, { radius: 3 }, "the plan itself is unchanged");
});

test("Scripts tab: arm a single script with a trigger (a saved automatic plan), then disarm it", () => {
  const { control, calls, plans } = fakeControl();
  const ui = makeHandlers(ctxOf(control));
  const player = fakePlayer();
  ui.open(player, L.TAB.SCRIPTS);
  ui.clickRow({ player, ...click(K.ROW_BAND[1]) }); // roam
  const fieldIndex = (label) => Array.from({ length: L.FIELD.slots }, (_, i) => text(player, K.FIELD_LABEL[i])).indexOf(label);
  const trigger = fieldIndex("Trigger");
  assert.ok(trigger > 0);
  assert.match(text(player, K.FIELD_VALUE[trigger]), /None/);
  ui.clickField({ player, ...click(K.FIELD_BAND[trigger]) });
  assert.match(text(player, K.STATUS), /Trigger: oaks-wait/);
  ui.clickField({ player, ...click(K.FIELD_BAND[fieldIndex("Arm")]) });
  const armed = calls.find(([action]) => action === "script-arm")[1];
  assert.equal(armed.script, "roam");
  assert.equal(armed.trigger, "oaks-wait");
  assert.ok(plans.some((plan) => plan.id === "script-roam"));
  assert.match(text(player, K.FIELD_VALUE[fieldIndex("Arm")]), /Armed/);
  ui.clickField({ player, ...click(K.FIELD_BAND[fieldIndex("Arm")]) });
  assert.ok(calls.some(([action, args]) => action === "script-disarm" && args.script === "roam"));
  assert.ok(!plans.some((plan) => plan.id === "script-roam"));
});
