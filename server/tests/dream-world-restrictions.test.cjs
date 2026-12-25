// Run after `yarn build`: node --test tests/dream-world-restrictions.test.cjs
// The Dream World of Lunar Diplomacy and Dream Mentor: a teleport is refused with two message boxes (Wiki,
// Transcript:Lunar Diplomacy 15345870, "Trying to teleport out"), and Dream Mentor's fights allow no Prayer (Wiki,
// Dream Mentor 15350904). Real packets and plugins.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ARENA_ENTRY = [1824, 5156, 2], DREAM_EXIT = [2074, 3913, 0];
const BRAZIER = { id: 17025, at: [2072, 3911], beside: [2074, 3911, 0] };
const CEREMONIAL = [9084, 9096, 9097, 9098, 9099, 9100, 9101, 9102, 9104];
const SOAKED_KINDLING = 9095, RING_OF_LIFE = 2570, DEFENCE_CAPE = 9753, VARROCK_TABLET = 8007, GLORY = 1712, OUR_LIVES = 11398, LECTERN = [1824, 5166];
const DREAM_POTION = 11154, ESCAPE_CRYSTAL = 22517, CYRISUS = { id: 6125, at: [2074, 3911, 0] };
const REFUSAL = ["StatementDialogue: You can't teleport now, you need to wake up first!", "StatementDialogue: Now is not the time!"];
const PROTECT_FROM_MELEE = 18;
/** Varrock Teleport's runes, [id, amount]: without them the cast is refused for the runes, wherever the player is. */
const VARROCK_RUNES = [[563, 1], [556, 3], [554, 1]];
let core;

before(async () => {
  await h.setup([ARENA_ENTRY, DREAM_EXIT, [1763, 5087], [3222, 3218]]);
  core = h.core;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const actor = (t, options) => {
  h.key = "dream_mentor";
  const f = h.actor(t, { done: ["lunar_diplomacy"], ...options });
  for (const skill of [core.Skill.PRAYER, core.Skill.MAGIC, core.Skill.HITPOINTS]) f.player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  return f;
};

/** A player in Dream Mentor's arena, as a login there leaves him. */
function inArena(t, options = {}) {
  const f = actor(t, { stage: 26, at: ARENA_ENTRY, ...options });
  h.ticks(f, 2);
  return f;
}

/** A player in Lunar Diplomacy's dream, through the lit brazier. */
async function inLunarDream(t, items) {
  const f = actor(t, { at: BRAZIER.beside, done: [], items: [SOAKED_KINDLING, ...items], attributes: { "quest.lunar_diplomacy.brazier-lit": true } });
  const lunar = h.quest("lunar_diplomacy");
  lunar.setStage(f.player, 160);
  for (const id of CEREMONIAL) f.player.getEquipment().setItem(core.ItemDefinition.forId(id).getEquipmentType().getSlot(), new core.Item(id, 1));
  await h.converse(f, () => h.dispatch(f, { type: "item_on_object", objectId: BRAZIER.id, x: BRAZIER.at[0], y: BRAZIER.at[1], itemId: SOAKED_KINDLING, slot: slotOf(f, SOAKED_KINDLING), widgetId: 149 << 16 }));
  h.ticks(f, 12);
  assert.ok(lunar.getStage(f.player) >= 165 && at(f)[2] === 2, "in the dream");
  f.said.length = 0;
  return f;
}

const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const click = (f, id, option) => h.dispatch(f, { type: "inventory_action", widgetId: 149 << 16, itemId: id, slot: slotOf(f, id), option, optionIndex: 1 });
function cast(f, name) {
  const { widgetId } = core.CacheDefinitions.getSpellByName(name);
  return h.dispatch(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum: 1 });
}
/** The teleports a player may try: what he clicks, and what he picks from the menu it opens. */
const ATTEMPTS = {
  "a tablet": { start: (f) => click(f, VARROCK_TABLET, "Break") },
  "a glory's menu": { start: (f) => click(f, GLORY, "Rub"), picks: ["Edgeville"] },
  // With an interface open a spell does not get this far: the engine says "You cannot do that right now."
  "a spell": { start: (f) => cast(f, "Varrock Teleport"), alone: true, items: VARROCK_RUNES },
};

for (const [place, enter] of [["Dream Mentor's arena", (t) => inArena(t, { items: [VARROCK_TABLET, GLORY] })],
  ["Lunar Diplomacy's dream", (t) => inLunarDream(t, [VARROCK_TABLET, GLORY])]]) {
  for (const [attempt, { start, picks, alone, items = [] }] of Object.entries(ATTEMPTS)) {
    for (const open of alone ? [false] : [false, true]) {
      test(`${attempt} in ${place} is refused with both boxes${open ? ", with another interface open" : ""}`, async (t) => {
        const f = await enter(t);
        const from = at(f);
        for (const [id, amount] of items) f.player.getInventory().add(new core.Item(id, amount), false);
        if (open) f.player.getPacketSender().sendInterface(84);
        const said = (await h.converse(f, () => start(f), picks)).filter((line) => !line.startsWith("MENU"));
        assert.deepEqual(said, REFUSAL);
        h.ticks(f, 6);
        assert.deepEqual(at(f), from);
        assert.equal(h.shown(f), null, "the chat is closed again");
        assert.deepEqual([VARROCK_TABLET, GLORY].map((id) => f.player.getInventory().getAmount(id)), [1, 1]);
        assert.deepEqual(items.map(([id]) => [id, f.player.getInventory().getAmount(id)]), items, "nothing is spent");
      });
    }
  }
}

/** A hit for 1 at 9 of 99 Hitpoints, through the engine's step that every damage roll on a player takes. */
function lowHit(f, attacker) {
  f.player.setHitpoints(9);
  core.CombatFactory.applyIncomingHitDamage(attacker, f.player, core.CombatType.MELEE, new core.HitDamage(1, core.HitMask.RED));
}

// Ours: no source shows the ring in the dream. Its own try would open the two boxes with every hit.
for (const [place, enter] of [["Dream Mentor's arena", (t) => inArena(t)], ["Lunar Diplomacy's dream", (t) => inLunarDream(t, [])]]) {
  for (const [worn, slot] of [[RING_OF_LIFE, "RING_SLOT"], [DEFENCE_CAPE, "CAPE_SLOT"]]) {
    test(`${worn === RING_OF_LIFE ? "a ring of life" : "a Defence cape"} stays silent in ${place}`, async (t) => {
      const f = await enter(t);
      const { player } = f;
      const from = at(f);
      const worns = player.getEquipment();
      const attacker = h.spawn(f, 3473, from);
      worns.setItem(core.Equipment[slot], new core.Item(worn, 1));
      f.messages.length = 0;
      const shown = [];
      for (let hit = 0; hit < 10; hit++) {
        lowHit(f, attacker);
        shown.push(h.shown(f));
        h.tick(f);
      }
      assert.deepEqual(shown, Array(10).fill(null));
      assert.deepEqual(f.messages, []);
      h.ticks(f, 6);
      assert.equal(worns.get(core.Equipment[slot])?.getId(), worn);
      assert.deepEqual(at(f), from);
    });
  }
}

test("outside the dream the ring of life still saves its wearer", (t) => {
  const f = actor(t, { at: DREAM_EXIT });
  h.ticks(f, 2);
  f.player.getEquipment().setItem(core.Equipment.RING_SLOT, new core.Item(RING_OF_LIFE, 1));
  lowHit(f, h.spawn(f, 3473, DREAM_EXIT));
  assert.ok(f.messages.some(({ text }) => text === "Your ring of life saves you and is destroyed in the process."));
});

// ---------------------------------------------------------------- death

const REVOKED = "You have fallen as a Hardcore Ironman, your Hardcore status has been revoked.";
const CARRIED = [4151, 1333, 1187, 1127, 1079, 1163, 1201]; // more than an unskulled death keeps
const died = [];
let watching = false;

/** Dies, as `mode` when given; whether the death took items. */
function die(f, mode) {
  if (!watching) h.PM.createApi("DreamDeathTest").onCustomEvent("player:died", (event) => died.push(event));
  watching = true;
  h.PM.emitCustomEvent("gravestones:met-death", { player: f.player });
  if (mode) h.PM.emitCustomEvent("ironman:set-mode", { player: f.player, mode });
  died.length = 0;
  f.player.setHitpoints(0);
  for (let i = 0; i < 20 && !died.length; i++) h.tick(f);
  assert.equal(died.length, 1, "the death ran");
  h.ticks(f, 2);
  return died[0].itemsLost;
}
const modeOf = (f) => {
  const query = { player: f.player };
  h.PM.emitCustomEvent("ironman:mode", query);
  return query.mode;
};
/** The message over the Items Kept on Death screen's items. */
function deathScreen(f) {
  const { message } = require("./helpers/death-screen.cjs")(h.PM, f.player);
  f.player.getPacketSender().sendInterfaceRemoval();
  return message;
}
const grave = (f) => f.player.getAttribute("gravestones:grave")?.items?.length ?? 0;
const carried = (f) => CARRIED.filter((id) => f.player.getInventory().contains(id)).length;
const wearing = (f) => CEREMONIAL.filter((id) => f.player.getEquipment().contains(id)).length;

// Wiki (Ironman Mode 15430731): among the safe deaths of a Hardcore Ironman is "the Dream World during Lunar Diplomacy".
test("a death in Lunar Diplomacy's dream is safe: Hardcore status, items and worn gear all stay", async (t) => {
  const f = await inLunarDream(t, CARRIED);
  assert.match(deathScreen(f), /^You're in a <col=ff0000>safe area<\/col>\./, "as the Items Kept on Death screen says");
  assert.equal(die(f, "hardcore"), false);
  assert.equal(modeOf(f), "hardcore");
  assert.ok(!f.messages.some(({ text }) => text === REVOKED));
  assert.deepEqual([carried(f), wearing(f), grave(f)], [CARRIED.length, CEREMONIAL.length, 0]);
  assert.equal(f.player.getPrivateArea?.() ?? null, null, "out of the dream");
  // Only there: his next death outside is a Hardcore's last.
  h.ticks(f, 3);
  assert.equal(deathScreen(f), "");
  assert.equal(die(f), true);
  assert.equal(modeOf(f), "ironman");
});

// Wiki (Group Ironman Mode 15401984): "The Dream World during Lunar Diplomacy" is unsafe for a Hardcore group.
test("a death in Lunar Diplomacy's dream still costs a Hardcore group a life, and counts on a Hardcore World", async (t) => {
  const { Common, Store } = require("../plugins/modes/GroupIronman.plugin")._test;
  const record = { groupId: "g", variant: "hardcore", formed: 1, lives: 2 };
  t.mock.method(Common, "groupOf", () => ({ group: { id: "g", ironman: true, members: [] } }));
  t.mock.method(Store, "get", () => record);
  t.mock.method(Store, "update", () => {});
  t.mock.method(Common, "tellGroup", () => {});
  const f = await inLunarDream(t, CARRIED);
  die(f, "group-hardcore");
  assert.equal(record.lives, 1);
  assert.equal(require("../plugins/modes/hardcore/GroupDeaths.Hardcore").counts(died[0]), true, "what a Hardcore World asks");
  assert.deepEqual([carried(f), wearing(f), grave(f)], [CARRIED.length, CEREMONIAL.length, 0]);
});

// Wiki (Dream Mentor): "as opposed to the dream world in Lunar Diplomacy", its dream is not safe.
test("a death in Dream Mentor's arena still ends Hardcore status", (t) => {
  const f = inArena(t);
  assert.equal(deathScreen(f), "", "the Items Kept on Death screen doesn't call it safe");
  assert.equal(die(f, "hardcore"), true);
  assert.equal(modeOf(f), "ironman");
});

/** Leave on the lectern, with the picks its talk asks for. */
const leave = (f, picks) => h.converse(f, () => h.clickObject(f, OUR_LIVES, LECTERN, 2), picks);

test("prayers go out on entering Dream Mentor's dream and cannot be turned on there", async (t) => {
  const { PrayerHandler } = core;
  const f = actor(t, { stage: 24, at: DREAM_EXIT, items: [DREAM_POTION], attributes: { "quest.dream_mentor.brazier-lit": true, "quest.dream_mentor.armour-style": "melee" } });
  const cyrisus = h.spawn(f, CYRISUS.id, CYRISUS.at);
  const active = () => f.player.getPrayerActive().some(Boolean);
  h.ticks(f, 1);
  PrayerHandler.togglePrayer(f.player, PROTECT_FROM_MELEE);
  assert.equal(active(), true, "outside");
  await h.converse(f, () => h.talk(f, cyrisus), ["Yes, let's go!"]);
  h.ticks(f, 2);
  assert.deepEqual(at(f), ARENA_ENTRY);
  assert.equal(active(), false, "put out by the dream");
  PrayerHandler.togglePrayer(f.player, PROTECT_FROM_MELEE);
  assert.equal(active(), false);
  assert.equal(f.messages.at(-1).text, "You can't use Prayer in the dream.");

  await leave(f, ["Leave"]);
  h.ticks(f, 2);
  assert.deepEqual(at(f), DREAM_EXIT, "the lectern's way out still works");
  PrayerHandler.togglePrayer(f.player, PROTECT_FROM_MELEE);
  assert.equal(active(), true);
});

test("the lectern leads out of the arena at every stage", async (t) => {
  for (const stage of [0, 2, 24, 28, 30]) {
    const f = inArena(t, { stage });
    await leave(f);
    h.ticks(f, 2);
    assert.deepEqual(at(f), DREAM_EXIT, `stage ${stage}`);
  }
});

// Ours, as for the ring. The crystal works in the dream only where a game mode lets it work anywhere (a Hardcore World).
test("the escape crystal's own triggers stay silent in both dreams, and its Teleport option shows the boxes", async (t) => {
  const anywhere = new Set();
  h.PM.createApi("DreamCrystalTest").onCustomEvent("escape-crystal:anywhere", (request) => { if (anywhere.has(request.player)) request.allowed = true; });
  const { activate } = require("../plugins/items/escapecrystal/Activation.EscapeCrystal");
  for (const enter of [(each) => inArena(each, { items: [ESCAPE_CRYSTAL] }), (each) => inLunarDream(each, [ESCAPE_CRYSTAL])]) {
    const f = await enter(t);
    const from = at(f);
    anywhere.add(f.player);
    for (const cause of ["afk", "ring"]) {
      for (let hit = 0; hit < 5; hit++) {
        assert.equal(activate(f.player, cause, 1), false, cause);
        assert.equal(h.shown(f), null, cause);
        h.tick(f);
      }
    }
    assert.deepEqual(await h.converse(f, () => click(f, ESCAPE_CRYSTAL, "Teleport")), REFUSAL);
    h.ticks(f, 6);
    assert.deepEqual(at(f), from);
    assert.equal(f.player.getInventory().getAmount(ESCAPE_CRYSTAL), 1);
  }
});

test("the rules cover every tile of the arena that can be walked on", (t) => {
  const { RegionManager, Location } = core;
  const f = inArena(t);
  const area = f.player.getArea();
  const seen = new Set([ARENA_ENTRY.slice(0, 2).join()]), queue = [ARENA_ENTRY];
  while (queue.length) {
    const [x, y] = queue.pop();
    assert.ok(area.getBoundaries().some((box) => box.inside(new Location(x, y, 2))), `${x},${y}`);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = `${x + dx},${y + dy}`;
      if (seen.has(key) || !RegionManager.canMove(x, y, x + dx, y + dy, 2, 1, 1, null)) continue;
      seen.add(key);
      queue.push([x + dx, y + dy]);
    }
  }
  assert.ok(seen.size > 300 && seen.size < 1025, `${seen.size} tiles`);
});
