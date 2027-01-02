// Run after `yarn build`: node --test tests/settings-highlight-colours.test.cjs
// All Settings > Activities: the colours of marked, hovered, current and destination tiles, of highlighted NPCs and NPC
// names, and of the Farming compost overlay, and the two buttons that clear the player's marks. Every plugin loaded; the
// rows are clicked, and the colours picked, with the client's own packets. client/tests/highlight-colour-settings.test.ts
// runs what the client does with them.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const boss = require("./helpers/boss-world.cjs");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");

const FIELD = [3222, 3218, 0];
const SETTINGS_TAB = 116, ALL_SETTINGS_BUTTON = 32;
const ALL_SETTINGS = 134, CATEGORIES = 24, ROWS = 20;
const ACTIVITIES = 0;
const PICKER_SCRIPT = 4185, CANCEL = 2147483647;
const COLOUR_ROW = 9, BUTTON_ROW = 6;
/** Setting, its varp (cache script 4181) and its name in the cache. */
const COLOURS = [
  [113, 3108, "Tile highlight colour"], [174, 3155, "Highlight hovered tile - Colour"], [177, 3156, "Highlight current tile - Colour"],
  [180, 3157, "Highlight destination tile - Colour"], [262, 3540, "NPC highlight - Highlighting colour"],
  [263, 3541, "NPC highlight - Text colour"], [266, 3542, "NPC names text colour"], [504, 5745, "Farming compost overlay text colour"],
];
/** Setting, the cache script that empties the client's marks, and its name in the cache. */
const CLEARS = [[117, 4764, "Clear your highlighted tiles"], [267, 6686, "Clear your highlighted NPCs"]];
const rows = new Map(); // setting id -> { slot, params }

before(async () => {
  await boss.start([FIELD]);
  const [, category] = [...CacheDefinitions.getEnumValues(422)].find(([id]) => Number(id) === ACTIVITIES);
  for (const [slot, struct] of CacheDefinitions.getEnumValues(Number(CacheDefinitions.getStructParams(Number(category)).get(745)))) {
    const params = CacheDefinitions.getStructParams(Number(struct));
    rows.set(Number(params.get(1077)), { slot: Number(slot), params });
  }
});
after(boss.stop);

/** A player with All Settings open on Activities, and the client scripts the server runs for them. */
async function inActivities(t) {
  const it = boss.player(t, FIELD), sender = it.getPacketSender(), scripts = [];
  const send = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...args) => { scripts.push([id, ...args]); return send(id, ...args); };
  const click = async (child, slot, group = ALL_SETTINGS) => {
    scripts.length = 0;
    await boss.click(it, group, child, slot);
    boss.tick();
  };
  await click(ALL_SETTINGS_BUTTON, -1, SETTINGS_TAB);
  await click(CATEGORIES, ACTIVITIES);
  return { it, sender, scripts, clickRow: (id) => click(ROWS, rows.get(id).slot) };
}

async function pick(it, colour) {
  await boss.send(it, { type: "dialogue_amount", amount: colour });
  boss.tick();
}
const pickerColour = (scripts) => scripts.find(([id]) => id === PICKER_SCRIPT)?.[2];

test("the rows are the cache's: eight colours and two buttons", () => {
  for (const [id, , name] of COLOURS) {
    const { params } = rows.get(id);
    assert.deepEqual([params.get(1078), params.get(1086)], [COLOUR_ROW, name]);
  }
  for (const [id, , name] of CLEARS) {
    const { params } = rows.get(id);
    assert.deepEqual([params.get(1078), params.get(1086)], [BUTTON_ROW, name]);
  }
});

test("each colour row opens the picker on its default, keeps the colour chosen and is back at the next login", async (t) => {
  const { it, sender, scripts, clickRow } = await inActivities(t);
  for (const [n, [id, varp, name]] of COLOURS.entries()) {
    await clickRow(id);
    assert.equal(pickerColour(scripts), rows.get(id).params.get(1230), `${name}: the picker opens on the cache's default`);
    const colour = 0x102030 + n;
    await pick(it, colour);
    assert.equal(sender.getVarp(varp), colour + 1, `${name}: varp ${varp} holds the colour + 1`);
    await clickRow(id);
    assert.equal(pickerColour(scripts), colour, `${name}: the picker opens on the colour chosen`);
    await pick(it, CANCEL);
    assert.equal(sender.getVarp(varp), colour + 1, `${name}: Cancel keeps it`);
  }
  scripts.length = 0;
  await clickRow(262);
  await pick(it, 0x102030);
  assert.equal(scripts.filter(([ran]) => ran === 6684).length, 1, "the tagged NPCs' highlight is styled again: no listener of the cache applies its colour");
  await clickRow(113);
  await pick(it, -1);
  assert.equal(sender.getVarp(3108), 0, "Default goes back to the cache's colour");
  await clickRow(113);
  await pick(it, 0x102030);
  const next = boss.player(t, FIELD);
  next.setAttribute("settings:values", JSON.parse(JSON.stringify(it.getAttribute("settings:values"))));
  PluginManager.emitPlayerLogin({ player: next, username: next.getUsername() });
  for (const [n, [, varp, name]] of COLOURS.entries()) assert.equal(next.getPacketSender().getVarp(varp), varp === 3540 ? 0x102031 : 0x102030 + n + 1, `${name}: back at login`);
});

test("the clear buttons run the cache's script that empties the marks, and change no setting", async (t) => {
  const { it, scripts, clickRow } = await inActivities(t);
  const saved = JSON.stringify(it.getAttribute("settings:values"));
  for (const [id, script, name] of CLEARS) {
    await clickRow(id);
    assert.deepEqual(scripts.filter(([ran]) => ran === 4764 || ran === 6686), [[script]], name);
  }
  assert.equal(JSON.stringify(it.getAttribute("settings:values")), saved);
});
