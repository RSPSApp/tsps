// Run after `yarn build`: node --test tests/heroes-quest-playthrough.test.cjs
//
// Heroes' Quest from its first line to its reward, by a solo Phoenix member, a solo Black Arm member and a pair of both. Real
// Player, PlayerSession and ClientConnection, plugins, cache and map: every step is one click or answer, sent once (nothing is
// tried again), and ticks are World.process's. Given by the test: the way between scenes, prerequisites, levels, supplies,
// gear and actor positions. Each combat poll sets Hitpoints to 99. No food is supplied, so survival and food use were not tested. No proof, key, candlestick or stage is given.
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PHOENIX = 1, BLACK_ARM = 2, GANG = "shield-of-arrav.gang";
const NPC = {
  ACHIETTIES: [4923, [2904, 3511, 0]], STRAVEN: [5212, [3246, 9780, 0]], ALFONSE: [4920, [2793, 3189, 0]], CHARLIE: [4921, [2795, 3191, 0]],
  GERRANT: [2891, [3014, 3225, 0]], KATRINE: [5210, [3186, 3385, 0]], GRUBOR: [4916, [2812, 3171, 0]], TROBERT: [4917, [2808, 3171, 0]],
  GARV: [4915, [2776, 3185, 0]], GRIP: [4919, [2774, 3197, 0]], ICE_QUEEN: [4922, [2864, 9962, 0]], FIREBIRD: [4927, [2851, 3377, 0]],
  EEL_SPOT: [4928, [2890, 9766, 0]],
};
const EAST_DOOR = [1535, 2782, 3194];
const RANGE = [12269, 3077, 3495];

let I, core;
before(async () => {
  h.key = "heroes_quest";
  await h.setup([[2904, 3511], [3246, 9780], [2793, 3189], [3014, 3225], [3186, 3385], [2812, 3171], [2774, 3192], [2851, 3377], [2864, 9962], [2890, 9766], [3077, 3495]],
    { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const count = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getSlotForItemId(id);
const give = (f, id, amount = 1) => f.player.getInventory().add(new core.Item(id, amount), false);
const tileOf = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const lying = (id) => [...core.World.getItems()].filter((item) => item.getItem().getId() === id && !item.isPendingRemoval());

/** The players of one run, and one tick of the world for all of them. */
function party(t, ...gangs) {
  const players = gangs.map((gang) => {
    const f = h.actor(t, { at: [2904, 3510, 0], done: ["shield_of_arrav", "lost_city", "merlins_crystal", "dragon_slayer_i", "druidic_ritual"],
      attributes: { [GANG]: gang, [h.QuestRuntime.QUEST_POINTS_ATTRIBUTE]: 60 } });
    f.player.setAttribute(GANG, gang);
    const skills = f.player.getSkillManager(), { Skill } = core;
    for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.HITPOINTS, Skill.COOKING, Skill.FISHING, Skill.MINING, Skill.HERBLORE]) {
      skills.setMaxLevels(skill, 99);
      skills.setCurrentLevel(skill, 99, false);
    }
    return f;
  });
  const run = (ticks) => {
    for (let i = 0; i < ticks; i++) {
      for (const f of players) {
        f.tick++;
        f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
      }
      core.World.process();
    }
  };
  const until = (what, done, most) => {
    for (let i = 0; i < most && !done(); i++) run(1);
    assert.ok(done(), what);
  };
  run(2);
  return { players, run, until };
}

/** What one player does, each a click of theirs. */
function hands({ run, until }, f) {
  const send = (packet) => f.connection.dispatch([packet]);
  const me = {
    f,
    /** The way there: given. */
    async travel(x, y) { f.player.moveTo(new core.Location(x, y, 0)); run(2); },
    stage: (stage) => assert.equal(h.stage(f), stage),
    has: (...items) => { for (const name of items) assert.equal(count(f, I[name]), 1, name); },
    /** One Continue or choice after another, until the chat closes. */
    async answer(picks) {
      const queue = [...picks];
      for (let i = 0; h.shown(f); i++) {
        assert.ok(i < 60, "the talk ends");
        const line = h.shown(f), group = f.player.getPacketSender().getChatboxGroupId();
        if (line.who === "menu") {
          const option = line.text.split("|").indexOf(queue[0]);
          assert.ok(option >= 0, `"${queue[0]}" in ${line.text}`);
          queue.shift();
          await send({ type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: option + 1 });
        } else await send({ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : group === 229 ? 4 : 0), childIndex: -1 });
        run(1);
      }
      assert.deepEqual(queue, [], "every choice was offered");
    },
    async talk(who, picks = []) {
      const [id, tile] = NPC[who];
      await me.travel(tile[0], who === "STRAVEN" ? tile[1] + 1 : tile[1] - 1);
      await me.speak(h.spawn(f, id, tile), picks, who);
    },
    async speak(npc, picks, who = "") {
      await send({ type: "npc_option", index: npc.getIndex(), clickType: 1 });
      until(`${who} speaks`, () => h.shown(f), 8);
      await me.answer(picks);
      core.World.getNpcs().remove(npc);
    },
    async click(id, x, y) { await send({ type: "object_option", id, x, y, clickType: 1 }); },
    async through(id, x, y, to) {
      await me.click(id, x, y);
      until(`through ${id}`, () => String(tileOf(f)) === String(to), 25);
      run(3);
    },
    async useOnDoor(item, id, x, y, to) {
      await send({ type: "item_on_object", objectId: id, x, y, itemId: I[item], slot: slotOf(f, I[item]), widgetId: 149 << 16 });
      until(`${item} on ${id}`, () => String(tileOf(f)) === String(to), 25);
      run(3);
    },
    async mix(a, b) {
      await send({ type: "inventory_use_on", itemId: I[a], slot: slotOf(f, I[a]), target: { kind: "inventory", slot: slotOf(f, I[b]), itemId: I[b] } });
      run(1);
    },
    async take(item) {
      until(`${item} on the floor`, () => lying(I[item]).length === 1, 4);
      const pile = lying(I[item])[0], at = pile.getPosition();
      await send({ type: "ground_item_action", itemId: I[item], x: at.getX(), y: at.getY(), optionIndex: 3 });
      until(`${item} taken`, () => count(f, I[item]) === 1, 20);
    },
    /** Fights a monster of its full Hitpoints to its end. */
    async kill(who, from, bow) {
      const [id, tile] = NPC[who], equipment = f.player.getEquipment(), bare = () => new core.Item(-1, 0);
      equipment.setItem(core.Equipment.WEAPON_SLOT, bow ? new core.Item(I.MAGIC_SHORTBOW, 1) : bare());
      equipment.setItem(core.Equipment.AMMUNITION_SLOT, bow ? new core.Item(I.RUNE_ARROW, 500) : bare());
      core.WeaponInterfaceManager.assign(f.player);
      if (from) await me.travel(...from);
      const npc = h.spawn(f, id, tile);
      await send({ type: "npc_option", index: npc.getIndex(), clickType: 2 });
      // Reset Hitpoints even on the last poll. No eating packets.
      until(`${who} dies`, () => { f.player.setHitpoints(99); return !npc.isRegistered(); }, 900);
      equipment.setItem(core.Equipment.WEAPON_SLOT, bare());
      equipment.setItem(core.Equipment.AMMUNITION_SLOT, bare());
      core.WeaponInterfaceManager.assign(f.player);
    },
  };
  return me;
}

/** A trade of one item, by the client's own packets: each asks the other, the offer, and both accept both screens. */
async function trade(f, g, id, amount, run) {
  // Trading's own delay between two requests is in real time.
  await new Promise((resolve) => setTimeout(resolve, 2100));
  for (const [one, other] of [[f, g], [g, f]]) { await one.connection.dispatch([{ type: "player_option", index: other.player.getIndex(), option: 2 }]); run(2); }
  await f.connection.dispatch([{ type: "trade_action", action: "offer", itemId: id, slot: slotOf(f, id), quantity: amount }]);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  for (const action of ["accept", "confirm_accept"]) for (const one of [f, g]) { await one.connection.dispatch([{ type: "trade_action", action }]); await new Promise((resolve) => setTimeout(resolve, 1100)); run(2); }
  // Nor can either walk or use anything in the second after a trade.
  await new Promise((resolve) => setTimeout(resolve, 1100));
}

/** The feather and the eel, and the three proofs to Achietties. */
async function proofsAndReward(p, { until, run }) {
  const { f } = p;
  for (const slot of [core.Equipment.HEAD_SLOT, core.Equipment.BODY_SLOT, core.Equipment.LEG_SLOT]) f.player.getEquipment().setItem(slot, new core.Item(-1, 0));
  await p.talk("GERRANT", ["I want to find out how to catch a lava eel."]);
  p.has("BLAMISH_SNAIL_SLIME");
  for (const item of ["HARRALANDER_POTION_UNF_", "FISHING_ROD", "FISHING_BAIT"]) give(f, I[item], item === "FISHING_BAIT" ? 50 : 1);
  await p.mix("BLAMISH_SNAIL_SLIME", "HARRALANDER_POTION_UNF_");
  await p.mix("BLAMISH_OIL", "FISHING_ROD");
  await p.answer([]);
  p.has("OILY_FISHING_ROD");
  await p.travel(2890, 9767);
  const spot = h.spawn(f, ...NPC.EEL_SPOT);
  await f.connection.dispatch([{ type: "npc_option", index: spot.getIndex(), clickType: 1 }]);
  until("an eel", () => count(f, I.RAW_LAVA_EEL) > 0, 900);
  await p.travel(3077, 3494);
  const [range, x, y] = RANGE;
  await f.connection.dispatch([{ type: "item_on_object", objectId: range, x, y, itemId: I.RAW_LAVA_EEL, slot: slotOf(f, I.RAW_LAVA_EEL), widgetId: 149 << 16 }]);
  until("a cooked eel", () => count(f, I.LAVA_EEL) === 1, 15);
  await p.kill("ICE_QUEEN", [2860, 9962], true);
  await p.take("ICE_GLOVES");
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: slotOf(f, I.ICE_GLOVES), itemId: I.ICE_GLOVES, option: "Wear" }]);
  run(2);
  await p.kill("FIREBIRD", [2850, 3377], false);
  await p.take("FIRE_FEATHER");
  p.has("FIRE_FEATHER", "LAVA_EEL", "THIEVES_ARMBAND");
  await p.talk("ACHIETTIES");
  p.stage(15);
  for (const item of ["FIRE_FEATHER", "LAVA_EEL", "THIEVES_ARMBAND"]) assert.equal(count(f, I[item]), 0);
}

const START = ["Yes.", "I'll start looking for all those things then."];
async function phoenixToTheGarden(p) {
  await p.talk("ACHIETTIES", START); p.stage(1);
  await p.talk("STRAVEN"); p.stage(2);
  await p.talk("ALFONSE", ["Do you sell Gherkins?"]); p.stage(3);
  await p.travel(2788, 3187);
  await p.through(2628, 2788, 3189, [2788, 3190]);
  await p.speak(h.spawn(p.f, ...NPC.CHARLIE), ["I'm looking for a gherkin...", "I want to steal Scarface Pete's candlesticks."]); p.stage(4);
}
/** Through the kitchen's panel and the garden, and in by the mansion's east door, which stays open once it is. */
async function toTheGarden(p) {
  await p.through(core.CacheDefinitions.getLocId("herokitchenpanel"), 2787, 3190, [2786, 3190]);
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const [id, x, y] = EAST_DOOR;
  if (!MapObjects.getObjectsAt(new core.Location(x, y, 0), null).some((object) => object.getId() === id)) return;
  await p.click(id, x, y);
  p.run(12);
}

async function blackArmToTheKey(p) {
  const { f } = p;
  await p.talk("ACHIETTIES", START); p.stage(1);
  await p.talk("KATRINE", ["Is there any way I can get the rank of master thief?"]); p.stage(7);
  await p.talk("GRUBOR", ["Four leaved clover."]); p.stage(8);
  await p.talk("TROBERT", ["So can you help me get Scarface Pete's candlesticks?", "I volunteer to undertake that mission!"]); p.stage(9);
  for (const [slot, id] of [[core.Equipment.HEAD_SLOT, I.BLACK_FULL_HELM], [core.Equipment.BODY_SLOT, I.BLACK_PLATEBODY], [core.Equipment.LEG_SLOT, I.BLACK_PLATELEGS]]) {
    f.player.getEquipment().setItem(slot, new core.Item(id, 1));
  }
  await p.travel(2774, 3185);
  const garv = h.spawn(f, ...NPC.GARV);
  await p.click(2627, 2774, 3187);
  for (let i = 0; i < 8 && !h.shown(f); i++) p.run(1);
  await p.answer([]); p.run(4);
  core.World.getNpcs().remove(garv);
  p.stage(10);
  assert.deepEqual(tileOf(f), [2774, 3188], "Garv's door has let them in");
  await p.speak(h.spawn(f, 4919, [2774, 3192, 0]), ["So what do my duties involve?", "Anything I can do now?"], "Grip"); p.stage(11);
  p.has("MISCELLANEOUS_KEY");
}
/** The keyring, the treasure room and its chest. */
async function treasure(p) {
  await p.take("GRIPS_KEYRING");
  await p.travel(2763, 3197);
  await p.through(2621, 2764, 3197, [2764, 3197]);
  await p.click(2632, 2766, 3199); p.run(5);
  await p.click(2633, 2766, 3199); p.run(5);
  p.stage(12);
  assert.equal(count(p.f, I.PETES_CANDLESTICK), 2);
  await p.answer([]);
}

test("a Phoenix member alone, from Achietties's greeting to her reward", async (t) => {
  const group = party(t, PHOENIX), [f] = group.players, p = { ...hands(group, f), run: group.run };
  await phoenixToTheGarden(p);
  await toTheGarden(p);
  await p.through(2622, 2781, 3197, [2781, 3197]);
  await p.kill("GRIP", [2780, 3198], true); p.stage(5);
  p.has("PETES_CANDLESTICK");
  await p.talk("STRAVEN"); p.stage(6);
  await proofsAndReward(p, group);
});

test("a Black Arm member alone, from Achietties's greeting to her reward", async (t) => {
  const group = party(t, BLACK_ARM), [f] = group.players, p = { ...hands(group, f), run: group.run };
  await blackArmToTheKey(p);
  await p.kill("GRIP", [2776, 3197], false);
  await treasure(p);
  await p.talk("KATRINE"); p.stage(13);
  await proofsAndReward(p, group);
});

test("the two together, from Achietties's greeting to her reward: ordinary trades and a public keyring", async (t) => {
  const group = party(t, BLACK_ARM, PHOENIX), [b, p] = group.players.map((f) => ({ ...hands(group, f), run: group.run }));
  await blackArmToTheKey(b);
  await phoenixToTheGarden(p);
  // Out by the front door to meet there (138 ticks 404-409).
  await b.through(2627, 2774, 3187, [2774, 3187]);
  await p.travel(2778, 3186);
  await b.travel(2777, 3186);
  await trade(b.f, p.f, I.MISCELLANEOUS_KEY, 1, group.run);
  p.has("MISCELLANEOUS_KEY");
  assert.equal(count(b.f, I.MISCELLANEOUS_KEY), 0);
  await b.through(2627, 2774, 3187, [2774, 3188]);
  await p.travel(2788, 3190);
  await toTheGarden(p);
  await p.useOnDoor("MISCELLANEOUS_KEY", 2622, 2781, 3197, [2781, 3197]);
  await b.travel(2776, 3197);
  await p.kill("GRIP", [2780, 3198], true); p.stage(5);
  p.has("PETES_CANDLESTICK"); // The existing solo award still applies when playing together.
  await treasure(b);
  await b.through(2621, 2764, 3197, [2763, 3197]);
  await b.travel(2774, 3188);
  await b.through(2627, 2774, 3187, [2774, 3187]);
  await p.travel(2778, 3186);
  await b.travel(2777, 3186);
  const before = count(p.f, I.PETES_CANDLESTICK);
  await trade(b.f, p.f, I.PETES_CANDLESTICK, 1, group.run);
  assert.deepEqual([b, p].map(({ f }) => count(f, I.PETES_CANDLESTICK)), [1, before + 1]);
  await p.talk("STRAVEN"); p.stage(6);
  await b.talk("KATRINE"); b.stage(13);
  await proofsAndReward(p, group);
  await proofsAndReward(b, group);
});
