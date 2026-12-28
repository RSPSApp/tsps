// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-stale-lines.test.cjs
//
// The stale line: a talk, menu or box of the quest still up on a player who has been moved away. Every way through every one
// of them is walked with real packets, and at each line and each answer the player is moved off and clicks it: it closes, and
// nothing starts, advances, is given, taken, opened or said. Then each is closed there and another box opened at once: that box
// stays, and nothing of the talk happens behind it. Our rule; no public recording shows it.
const { before, after, test } = require("node:test");
const { h, assert, PLACES, STAGE, VARP_QUEST, VARP_STATE, VARBIT, setup, enter, beside, send, spadeDig, useOnItem, useOnLoc, clickLoc, itemId, npcId, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const SPOKEN = 1 << 9, UNLOCKED_SHED = 1 << 22, ALL_PARTS = 0b1111, PICKPOCKET = 3;
const PARTS = ["ARMS", "LEGS", "TORSO", "DECAPITATED_HEAD_2"], SEWING = ["NEEDLE", ...Array(5).fill("THREAD")];
const FENKENSTRAIN = "fenk_fenkenstrain", IN_TOWER = "fenk_fenkenstrain_in_tower", GARDENER = "fenk_gardener_multi_2", CREATURE = "fenk_creature", ROLOGARTH = "fenk_creature_released";
const WEST = [3542, 3558], EAST = [3555, 3558], CLOCK = [3540, 3545], MEMORIAL = [3578, 3527], SIGNPOST = [3488, 3485], CHEST = [3500, 9967], CANES = [3551, 3564], CUPBOARD = [3546, 3563];
const BY_WEST = [3542, 3557, 1], BY_EAST = [3555, 3557, 1], BY_CLOCK = [3540, 3544, 1], JAR = [3492, 3474, 0];
const MOST_STEPS = 60;

before(async () => {
  await setup();
  h.core.RegionManager.loadMapFiles(3500, 9967);
});
after(h.teardown);

const settle = (f) => { for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f); };
const talkTo = (name, option = 1) => async (f) => { await h.talk(f, beside(f, name), option); };
const click = (id, tile, option) => async (f) => { await clickLoc(f, locId(id), tile, option); settle(f); };
const then = (act) => async (f) => { await act(f); settle(f); };

/** Roavar's jar, taken off the bar as the client does. */
async function takeJar(f) {
  const jar = h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(itemId("PICKLED_BRAIN"), 1), new h.core.Location(...JAR));
  await send(f, { type: "ground_item_action", itemId: itemId("PICKLED_BRAIN"), x: JAR[0], y: JAR[1], option: "Take" });
  settle(f);
  h.core.ItemOnGroundManager.deregister(jar);
}

/** [name, player, start]; `at` replaces the harness's place. */
const SCENES = [
  ["the signpost", { place: "signpost" }, click("fenk_signpost", SIGNPOST)],
  ["the signpost read again", { place: "signpost", stage: STAGE.PARTS }, click("fenk_signpost", SIGNPOST)],
  ["the signpost after the quest", { place: "signpost", stage: STAGE.COMPLETE }, click("fenk_signpost", SIGNPOST)],
  ["the interview", {}, talkTo(FENKENSTRAIN)],
  ["the interview after the signpost", { bits: 1 << 23 }, talkTo(FENKENSTRAIN)],
  ["Dr Fenkenstrain without a part", { stage: STAGE.PARTS }, talkTo(FENKENSTRAIN)],
  ["the parts handed in", { stage: STAGE.PARTS, items: PARTS }, talkTo(FENKENSTRAIN)],
  ["one part handed in", { stage: STAGE.PARTS, items: ["TORSO"] }, talkTo(FENKENSTRAIN)],
  ["the hand-in to be finished", { stage: STAGE.PARTS, bits: ALL_PARTS }, talkTo(FENKENSTRAIN)],
  ["the needle and thread", { stage: STAGE.SEWING, items: SEWING }, talkTo(FENKENSTRAIN)],
  ["the needle alone", { stage: STAGE.SEWING, items: ["NEEDLE"] }, talkTo(FENKENSTRAIN)],
  ["the thread alone", { stage: STAGE.SEWING, items: ["THREAD"] }, talkTo(FENKENSTRAIN)],
  ["a costume needle", { stage: STAGE.SEWING, items: ["COSTUME_NEEDLE"] }, talkTo(FENKENSTRAIN)],
  ["neither needle nor thread", { stage: STAGE.SEWING }, talkTo(FENKENSTRAIN)],
  ["Dr Fenkenstrain on the conductor", { stage: STAGE.CONDUCTOR }, talkTo(FENKENSTRAIN)],
  ["Dr Fenkenstrain shown the conductor", { stage: STAGE.CONDUCTOR, items: ["CONDUCTOR"] }, talkTo(FENKENSTRAIN)],
  ["the tower key", { stage: STAGE.REPAIRED }, talkTo(FENKENSTRAIN)],
  ["Dr Fenkenstrain after his creature", { stage: STAGE.LOOSE, items: ["TOWER_KEY"] }, talkTo(FENKENSTRAIN)],
  ["Dr Fenkenstrain at the end", { stage: STAGE.CONVINCED }, talkTo(FENKENSTRAIN)],
  ["Dr Fenkenstrain's pocket", { stage: STAGE.PARTS }, talkTo(FENKENSTRAIN, PICKPOCKET)],
  ["a zombie head for Dr Fenkenstrain", { stage: STAGE.PARTS, items: ["ZOMBIE_HEAD"] }, then(async (f) => {
    const npc = beside(f, FENKENSTRAIN), slot = f.player.getInventory().getSlotForItemId(itemId("ZOMBIE_HEAD"));
    await send(f, { type: "item_on_npc", itemId: itemId("ZOMBIE_HEAD"), slot, widgetId: 149 << 16, targetIndex: npc.getIndex() });
  })],
  ["Dr Fenkenstrain in the tower", { place: "tower", stage: STAGE.COMPLETE }, talkTo(IN_TOWER)],
  ["the creature", { place: "tower", stage: STAGE.LOOSE }, talkTo(CREATURE)],
  ["the creature again", { place: "tower", stage: STAGE.CONVINCED }, talkTo(CREATURE)],
  ["Lord Rologarth", { stage: STAGE.COMPLETE }, talkTo(ROLOGARTH)],
  ...[["before the quest", STAGE.NOT_STARTED], ["at stage 1", STAGE.PARTS], ["at stage 3", STAGE.CONDUCTOR], ["at stage 5", STAGE.LOOSE], ["after the quest", STAGE.COMPLETE]].flatMap(([when, stage]) => [
    [`the gardener ${when}, without the amulet`, { place: "garden", stage }, talkTo(GARDENER)],
    [`the gardener ${when}, with the amulet`, { place: "garden", stage, amulet: true }, talkTo(GARDENER)],
  ]),
  ["the gardener once he has been heard, for the head", { place: "garden", stage: STAGE.PARTS, amulet: true, bits: SPOKEN }, talkTo(GARDENER)],
  ["the gardener with the shed open", { place: "garden", stage: STAGE.CONDUCTOR, amulet: true, bits: SPOKEN | UNLOCKED_SHED }, talkTo(GARDENER)],
  ["Roavar's jar", { place: "pub", stage: STAGE.PARTS, coins: 60 }, takeJar],
  ["Roavar's jar without the coins", { place: "pub", stage: STAGE.PARTS }, takeJar],
  ["the west bookcase", { stage: STAGE.PARTS, at: BY_WEST }, click("fenk_bookcase", WEST)],
  ["the west bookcase emptied", { stage: STAGE.PARTS, at: BY_WEST, items: ["MARBLE_AMULET"] }, click("fenk_bookcase", WEST)],
  ["the east bookcase", { stage: STAGE.PARTS, at: BY_EAST }, click("fenk_bookcase", EAST)],
  ["the east bookcase emptied", { stage: STAGE.PARTS, at: BY_EAST, items: ["OBSIDIAN_AMULET"] }, click("fenk_bookcase", EAST)],
  ["the clock", { stage: STAGE.PARTS, at: BY_CLOCK }, click("fenk_clock", CLOCK)],
  ["the star amulet's box", { stage: STAGE.PARTS, items: ["MARBLE_AMULET", "OBSIDIAN_AMULET"] }, then((f) => useOnItem(f, "MARBLE_AMULET", "OBSIDIAN_AMULET"))],
  ["the box of the star in its lid", { place: "memorial", stage: STAGE.PARTS, items: ["STAR_AMULET"] }, then((f) => useOnLoc(f, "STAR_AMULET", locId("fenk_coffin"), MEMORIAL))],
  ["the box of the brain in the head", { stage: STAGE.PARTS, items: ["PICKLED_BRAIN", "DECAPITATED_HEAD"] }, then((f) => useOnItem(f, "PICKLED_BRAIN", "DECAPITATED_HEAD"))],
  ["the torso's box", { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] }, then(spadeDig)],
  ["the head's box", { place: "head", stage: STAGE.PARTS, items: ["SPADE"] }, then(spadeDig)],
  ["the chest's box", { stage: STAGE.PARTS, at: [3501, 9967, 0] }, click("fenk_chest_open", CHEST)],
  ["the canes' box for a full pack", { at: [3551, 3563, 0], full: true }, click("fenk_canepile", CANES)],
  ["the cupboard's box", { at: [3547, 3564, 0] }, async (f) => { await clickLoc(f, locId("fenk_broomcupboard"), CUPBOARD); h.ticks(f, 2); await click("fenk_broomcupboard_open", CUPBOARD, 2)(f); }],
  ["the mould's box", { place: "chimney", stage: STAGE.CONDUCTOR, items: ["EXTENDED_BRUSH_3"] }, then((f) => useOnLoc(f, "EXTENDED_BRUSH_3", locId("fenk_fireplace"), [3544, 3555]))],
  ["the conductor's box", { place: "roof", stage: STAGE.CONDUCTOR, items: ["CONDUCTOR"] }, click("fenk_conductor_broken", [3548, 3536])],
];

/** Where the player is moved: another town, and a few steps off in the same place. */
const AWAY = [["to another town", () => [3222, 3218, 0]], ["eight tiles off", ([x, y, z]) => [x + 8, y, z]]];

/** What a click may not change, and what the client is sent of the quest and its boxes. */
function state(f) {
  const { player } = f;
  return {
    stage: h.stage(f), word: Number(player.getAttribute("creature-of-fenkenstrain:state")) >>> 0,
    pack: player.getInventory().getItems().map((item) => (item ? [item.getId(), item.getAmount()] : null)),
    ground: [...h.core.World.getItems()].filter((stack) => stack.getOwner() === player.getUsername()).length,
    guides: [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === npcId("fenk_gardener_multi") && npc.getOwner?.() === player).length,
    messages: f.messages.length,
  };
}
const QUEST_VARBITS = new Set([185, 186, 187, 188, 189, 190, 191, 192, 193, 195, 197, 198, 199, 200, 203, VARBIT.BUSY, VARBIT.QUEST_LIST]);
const questPackets = (f, from) => f.calls.slice(from).filter(({ name, args }) => ["sendSubInterface", "sendString", "sendSoundEffect", "sendNpcHeadOnInterface", "sendItemOnInterface"].includes(name)
  || (name === "sendVarbit" && QUEST_VARBITS.has(args[0])) || (name === "sendConfig" && [VARP_QUEST, VARP_STATE].includes(args[0])));

/** The scene opened and played along `path`: null continues a line, words answer a menu. */
async function along(t, [, { at, coins = 0, full = false, ...options }, start], path) {
  h.core.World.getNpcs().releaseHeldSlots(); // as the end of a world cycle does
  const f = enter(t, options);
  if (coins) f.player.getInventory().adds(itemId("COINS"), coins);
  if (full) while (f.player.getInventory().getFreeSlots()) f.player.getInventory().add(new h.core.Item(itemId("VIAL"), 1), false);
  if (at) { f.player.moveTo(new h.core.Location(...at)); h.ticks(f, 2); }
  await start(f);
  for (const answer of path) await (answer === null ? h.continueLine(f) : h.choose(f, answer));
  return f;
}

/** Another chat than the quest's, as a chain and as a lone box. */
const OTHER = "Another matter.";
const OTHERS = {
  "a talk's line": (f) => f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, OTHER))),
  "a lone box": (f) => h.core.StatementDialogue.send(f.player, OTHER),
};

for (const scene of SCENES) {
  test(`${scene[0]}: closed at any line and another box opened at once, nothing of it happens`, async (t) => {
    async function explore(path, menus) {
      assert.ok(path.length < MOST_STEPS, "it ends");
      const f = await along(t, scene, path), shown = h.shown(f);
      if (!shown || (shown.who !== "menu" && !shown.text) || (shown.who === "menu" && menus.includes(shown.text))) return;
      f.player.getPacketSender().sendInterfaceRemoval();
      const [kind, open] = Object.entries(OTHERS)[path.length % 2], label = `${kind} at ${JSON.stringify(path)}`;
      open(f);
      const was = state(f), entry = f.player.getDialogueManager().getCurrent(), group = f.player.getPacketSender().getChatboxGroupId(), from = f.calls.length;
      assert.ok(group > 0, label);
      h.ticks(f, 25);
      assert.deepEqual(state(f), was, label);
      assert.deepEqual(questPackets(f, from).map(({ name, args }) => [name, ...args.slice(0, 2)]), [], label);
      assert.equal(f.player.getDialogueManager().getCurrent(), entry, `the same line: ${label}`);
      assert.equal(f.player.getPacketSender().getChatboxGroupId(), group, `still up: ${label}`);
      for (const answer of shown.who === "menu" ? shown.text.split("|") : [null]) await explore([...path, answer], shown.who === "menu" ? [...menus, shown.text] : menus);
    }
    await explore([], []);
  });

  test(`${scene[0]}: moved away at any line or answer, the click does nothing`, async (t) => {
    let clicks = 0;
    async function explore(path, menus) {
      assert.ok(path.length < MOST_STEPS, "it ends");
      const f = await along(t, scene, path), shown = h.shown(f);
      if (!shown || (shown.who !== "menu" && !shown.text)) return;
      if (shown.who === "menu" && menus.includes(shown.text)) return; // asked again
      const answers = shown.who === "menu" ? shown.text.split("|") : [null];
      for (const answer of answers) {
        for (const [where, tile] of AWAY) {
          const g = await along(t, scene, path);
          const here = g.player.getLocation();
          g.player.moveTo(new h.core.Location(...tile([here.getX(), here.getY(), here.getZ()])));
          h.tick(g);
          const was = state(g), from = g.calls.length, label = `${where} at ${JSON.stringify([...path, answer])}`;
          if (h.shown(g)) {
            await (answer === null ? h.continueLine(g) : h.choose(g, answer));
            clicks++;
          }
          h.ticks(g, 3);
          assert.deepEqual(state(g), was, label);
          assert.deepEqual(questPackets(g, from).map(({ name, args }) => [name, ...args.slice(0, 2)]), [], label);
          assert.equal(h.shown(g), null, `closed: ${label}`);
          assert.equal(g.player.getInterfaceId() > 0, false, `nothing opened: ${label}`);
          assert.deepEqual([g.player.getPacketSender().getVarbit(VARBIT.BUSY), g.player.getMovementQueue().isMovementBlocked()], [0, false], `free: ${label}`);
        }
        await explore([...path, answer], shown.who === "menu" ? [...menus, shown.text] : menus);
      }
    }
    await explore([], []);
    assert.ok(clicks > 0, "it opened");
  });
}

test("a step aside beside him, or him wandering off, is no leaving: the talk goes on", async (t) => {
  const f = enter(t, { stage: STAGE.CONVINCED });
  const npc = beside(f, FENKENSTRAIN);
  await h.talk(f, npc);
  const first = h.shown(f).text, [x, y] = PLACES.castle;
  f.player.moveTo(new h.core.Location(x, y + 1, 0));
  h.tick(f);
  await h.continueLine(f);
  assert.notEqual(h.shown(f)?.text ?? first, first);
  npc.moveTo(new h.core.Location(x + 6, y, 0));
  h.tick(f);
  const second = h.shown(f).text;
  await h.continueLine(f);
  assert.notEqual(h.shown(f)?.text, second);
});
