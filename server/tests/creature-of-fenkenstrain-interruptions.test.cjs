// Run after `yarn build`: node --test tests/creature-of-fenkenstrain-interruptions.test.cjs
//
// Every talk, box, hand-out and hand-in of the quest cut short at each of its lines, by a real death, a tablet, a spell's
// teleport, a log-out, a walk click, Escape, the run toggle, an emote and a side tab: nothing is lost or doubled, nothing
// stays up or holds the player, and the same scene can be finished afterwards. Then every step that comes some ticks after its
// click, left halfway. Our rule; no public recording shows it.
const { before, after, test } = require("node:test");
const { h, assert, STAGE, VARBIT, setup, enter, beside, play, send, useOnItem, useOnLoc, clickLoc, amount, said, sentAt, npcId, locId } = require("./creature-of-fenkenstrain-harness.cjs");

const FIELD = { ARMS: 0, LEGS: 1, TORSO: 2, HEAD: 3, NEEDLE: 4, COFFIN: 8, WOUND: 11 }, THREADS = 5, SPOKEN = 1 << 9;
const PARTS = [["ARMS", "ARMS"], ["LEGS", "LEGS"], ["TORSO", "TORSO"], ["HEAD", "DECAPITATED_HEAD_2"]];
const FENKENSTRAIN = "fenk_fenkenstrain", GARDENER = "fenk_gardener_multi_2", CREATURE = "fenk_creature";
const AWAY = [3488, 3480, 0], WEST = [3542, 3558], EAST = [3555, 3558], CLOCK = [3540, 3545], MEMORIAL = [3578, 3527], SIGNPOST = [3488, 3485], CHEST = [3500, 9967];
const JOB = ["Yes.", "Braindead", "Grave-digging"], KEY = ["Do you know where the key to the shed is?"], SHOW_ME = ["What happened to your head?"];

before(async () => {
  await setup();
  h.core.RegionManager.loadMapFiles(3500, 9967);
});
after(h.teardown);

const word = (f) => Number(f.player.getAttribute("creature-of-fenkenstrain:state")) >>> 0;
const bit = (f, field) => (word(f) >>> field) & 1;
const threads = (f) => (word(f) >>> THREADS) & 7;
const guides = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === npcId("fenk_gardener_multi") && npc.getOwner?.() === f.player).length;
const talkTo = (name) => async (f) => { f.npc ??= beside(f, name); await h.talk(f, f.npc); };
const click = (id, tile, clickType) => async (f) => { await clickLoc(f, locId(id), tile, clickType); for (let i = 0; i < 6 && !h.shown(f); i++) h.tick(f); };

/** [name, player, start, menu picks, what always holds, what holds once it is finished]; `at` replaces the harness's place. */
const SCENES = [
  ["the signpost", { place: "signpost" }, click("fenk_signpost", SIGNPOST), ["Yes."],
    (f) => assert.equal(h.stage(f), 0), (f) => assert.ok(h.quest().isStarted(f.player))],
  ["the interview", {}, talkTo(FENKENSTRAIN), JOB,
    (f) => assert.ok([0, 1].includes(h.stage(f))), (f) => assert.equal(h.stage(f), STAGE.PARTS)],
  ["the west bookcase", { stage: STAGE.PARTS, at: [3542, 3557, 1] }, click("fenk_bookcase", WEST), ["The Joy of Gravedigging"],
    (f) => assert.ok(amount(f, "MARBLE_AMULET") <= 1), (f) => assert.equal(amount(f, "MARBLE_AMULET"), 1)],
  ["the east bookcase", { stage: STAGE.PARTS, at: [3555, 3557, 1] }, click("fenk_bookcase", EAST), ["Handy Maggot Avoidance Techniques"],
    (f) => assert.ok(amount(f, "OBSIDIAN_AMULET") <= 1), (f) => assert.equal(amount(f, "OBSIDIAN_AMULET"), 1)],
  ["the clock", { stage: STAGE.PARTS, at: [3540, 3544, 1] }, click("fenk_clock", CLOCK), [],
    (f) => assert.equal(amount(f, "LETTER"), bit(f, FIELD.WOUND)), (f) => assert.equal(amount(f, "LETTER"), 1)],
  ["the star amulet", { stage: STAGE.PARTS, items: ["MARBLE_AMULET", "OBSIDIAN_AMULET"] },
    async (f) => { if (amount(f, "MARBLE_AMULET")) await useOnItem(f, "MARBLE_AMULET", "OBSIDIAN_AMULET"); }, [],
    (f) => assert.equal(amount(f, "MARBLE_AMULET") + amount(f, "STAR_AMULET"), 1), (f) => assert.equal(amount(f, "STAR_AMULET"), 1)],
  ["the star in the lid", { place: "memorial", stage: STAGE.PARTS, items: ["STAR_AMULET"] },
    async (f) => { if (amount(f, "STAR_AMULET")) await useOnLoc(f, "STAR_AMULET", locId("fenk_coffin"), MEMORIAL); }, [],
    (f) => assert.equal(amount(f, "STAR_AMULET") + bit(f, FIELD.COFFIN), 1), (f) => assert.equal(bit(f, FIELD.COFFIN), 1)],
  ["the gardener's offer", { place: "garden", stage: STAGE.PARTS, amulet: true }, talkTo(GARDENER), SHOW_ME,
    (f) => assert.equal(f.player.getPacketSender().getVarbit(VARBIT.DIRECTIONS), guides(f)), (f) => assert.equal(guides(f), 1)],
  ["the brain into the head", { stage: STAGE.PARTS, items: ["PICKLED_BRAIN", "DECAPITATED_HEAD"] },
    async (f) => { if (amount(f, "PICKLED_BRAIN")) await useOnItem(f, "PICKLED_BRAIN", "DECAPITATED_HEAD"); }, [],
    (f) => assert.equal(amount(f, "PICKLED_BRAIN") + amount(f, "DECAPITATED_HEAD_2"), 1), (f) => assert.equal(amount(f, "DECAPITATED_HEAD_2"), 1)],
  ["the chest", { stage: STAGE.PARTS, at: [3501, 9967, 0] }, click("fenk_chest_open", CHEST), [],
    (f) => assert.ok(amount(f, "CAVERN_KEY") <= 1), (f) => assert.equal(amount(f, "CAVERN_KEY"), 1)],
  ["the parts handed in", { stage: STAGE.PARTS, items: PARTS.map(([, item]) => item) }, talkTo(FENKENSTRAIN), ["I have some body parts for you."],
    (f) => { for (const [field, item] of PARTS) assert.equal(amount(f, item) + bit(f, FIELD[field]), 1, item); },
    (f) => assert.equal(h.stage(f), STAGE.SEWING)],
  ["the needle and thread", { stage: STAGE.SEWING, items: ["NEEDLE", ...Array(5).fill("THREAD")] }, talkTo(FENKENSTRAIN), [],
    (f) => assert.deepEqual([amount(f, "NEEDLE") + bit(f, FIELD.NEEDLE), amount(f, "THREAD") + threads(f)], [1, 5]),
    (f) => assert.equal(h.stage(f), STAGE.CONDUCTOR)],
  ["the shed's key", { place: "garden", stage: STAGE.CONDUCTOR, amulet: true, bits: SPOKEN }, talkTo(GARDENER), KEY,
    (f) => assert.ok(amount(f, "SHED_KEY") <= 1), (f) => assert.equal(amount(f, "SHED_KEY"), 1)],
  ["the conductor", { place: "roof", stage: STAGE.CONDUCTOR, items: ["CONDUCTOR"] }, click("fenk_conductor_broken", [3548, 3536]), [],
    (f) => assert.equal(amount(f, "CONDUCTOR"), h.stage(f) === STAGE.CONDUCTOR ? 1 : 0), (f) => assert.equal(h.stage(f), STAGE.REPAIRED)],
  ["the tower key", { stage: STAGE.REPAIRED }, talkTo(FENKENSTRAIN), [],
    (f) => assert.ok(amount(f, "TOWER_KEY") <= (h.stage(f) === STAGE.LOOSE ? 1 : 0)),
    (f) => assert.deepEqual([h.stage(f), amount(f, "TOWER_KEY")], [STAGE.LOOSE, 1])],
  ["the creature", { place: "tower", stage: STAGE.LOOSE }, talkTo(CREATURE), [],
    (f) => assert.ok([STAGE.LOOSE, STAGE.CONVINCED].includes(h.stage(f))), (f) => assert.equal(h.stage(f), STAGE.CONVINCED)],
];

const teleport = (type) => async (f) => {
  h.core.TeleportHandler.teleport(f.player, new h.core.Location(...AWAY), h.core.TeleportType[type], false);
  h.ticks(f, 8);
};
/** A click on the emotes' tab (216) or the prayers' (541). */
const button = (group, child) => ({ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, slot: 0 });
/** [name, what cuts in]; the run toggle closes an open chat too (NetworkBuilder). */
const CUTS = [
  ["a death", async (f) => {
    f.player.setHitpoints(0);
    f.player.appendDeath();
    for (let i = 0; i < 30 && f.player.isDyingReturn(); i++) h.tick(f);
    assert.equal(f.player.isDyingReturn(), false, "respawned");
  }],
  ["a tablet", teleport("TELE_TAB")],
  ["a spell's teleport", teleport("NORMAL")],
  ["a walk click", async (f) => { const at = f.player.getLocation(); await send(f, { type: "move", worldX: at.getX(), worldY: at.getY() - 1, modifierFlags: 0 }); h.ticks(f, 3); }],
  ["Escape", async (f) => { await send(f, { type: "interface_close" }); h.ticks(f, 3); }],
  ["the run toggle", async (f) => { await send(f, { type: "varp_transmit", varpId: 173, value: 1 }); h.ticks(f, 3); }],
  ["an emote", async (f) => { await send(f, button(216, 2)); h.ticks(f, 3); }],
  ["a side tab", async (f) => { await send(f, button(541, 9)); h.ticks(f, 3); }],
  ["a log-out", async (f) => { f.player.onLogout(); h.ticks(f, 3); }],
];
const LOSES_ITEMS = "a death", LEAVES = "a log-out";

/** The scene opened and played to its line `cut`; false once it has fewer. */
async function reach(f, [, , start, picks], cut) {
  await start(f);
  let line = 0;
  const lines = await play(f, picks, () => line++ === cut);
  return lines.length > cut;
}

for (const scene of SCENES) {
  const [name, { at, ...options }, , picks, always, finished] = scene;
  const place = (f) => { if (at) { f.player.moveTo(new h.core.Location(...at)); h.ticks(f, 2); } };
  for (const [cutName, cutIn] of CUTS) {
    test(`${name}, cut short by ${cutName} at each line`, async (t) => {
      for (let cut = 0; cut < 40; cut++) {
        h.core.World.getNpcs().releaseHeldSlots(); // as the end of a world cycle does
        const f = enter(t, options);
        place(f);
        const home = f.player.getLocation().clone();
        if (!(await reach(f, scene, cut))) { assert.ok(cut > 0, "it opened"); return; }
        // What a death takes is the death's: only what it leaves up or gives is checked.
        const kept = cutName !== LOSES_ITEMS;
        if (kept) always(f);
        await cutIn(f);
        if (cutName === LEAVES) { always(f); assert.equal(guides(f), 0); continue; }
        assert.equal(h.shown(f), null, `closed at line ${cut}`);
        assert.deepEqual([f.player.getPacketSender().getVarbit(VARBIT.BUSY), f.player.getMovementQueue().isMovementBlocked()], [0, false], `free at line ${cut}`);
        if (!kept) continue;
        always(f);
        // Back, and played to its end.
        f.player.moveTo(home);
        h.ticks(f, 2);
        f.npc = null;
        for (let again = 0; again < 2; again++) {
          let done = true;
          try { finished(f); } catch { done = false; }
          if (done) break;
          await scene[2](f);
          await play(f, picks);
        }
        always(f);
        finished(f);
      }
    });
  }
}

test("every part given and the talk cut short before he says so: talking again finishes it", async (t) => {
  const f = enter(t, { stage: STAGE.PARTS, bits: 0b1111 });
  await talkTo(FENKENSTRAIN)(f);
  const lines = (await play(f, ["I have some body parts for you."])).map(({ text }) => text);
  assert.ok(lines.includes("Oh bother! I haven't got a needle or thread!"), lines.join("|"));
  assert.equal(h.stage(f), STAGE.SEWING);
});

for (const [cutName, cutIn] of CUTS.filter(([name]) => ["a death", "a tablet", "a spell's teleport", "a log-out"].includes(name))) {
  test(`the gardener on his way, cut short by ${cutName}: he is gone and back in his garden`, async (t) => {
    for (const walked of [0, 1, 4]) {
      h.core.World.getNpcs().releaseHeldSlots();
      const f = enter(t, { place: "garden", stage: STAGE.PARTS, amulet: true, bits: SPOKEN });
      await talkTo(GARDENER)(f);
      await play(f, SHOW_ME);
      assert.equal(guides(f), 1);
      h.ticks(f, walked);
      await cutIn(f);
      h.ticks(f, 3);
      assert.deepEqual([guides(f), (word(f) >>> 31) & 1], [0, 0]);
    }
  });
}

const { encodeLocAddChange } = require("../dist/net/protocol/ClientProtocol");
const cut = (name) => CUTS.find(([entry]) => entry === name);
/** What takes a player away between a click and what comes of it. */
const EXITS = [cut("a death"), cut("a tablet"), cut("a spell's teleport"),
  ["a log-out", async (f) => { f.player.onLogout(); f.gone = true; }], ["a move", async (f) => { f.player.moveTo(new h.core.Location(...AWAY)); h.ticks(f, 3); }]];
/** Ticks on: for a player who has logged out only the world's tasks run. */
const wait = (f, ticks) => { if (f.gone) for (let i = 0; i < ticks; i++) h.core.TaskManager.process(); else h.ticks(f, ticks); };
const GRAVE = [3502, 3576], DIG_OPTION = 2, ROOF = [3548, 3536, 2], SHAPE = 10, FACE = 2, OFF_ROUTE = [3500, 3500, 0];

for (const [exitName, exit] of EXITS) {
  test(`a grave clicked from afar, then ${exitName} on any tick before the dig: no dig`, async (t) => {
    for (let before = 0; before < 40; before++) {
      h.core.World.getNpcs().releaseHeldSlots();
      const f = enter(t, { place: "torso", stage: STAGE.PARTS, items: ["SPADE"] });
      f.player.moveTo(new h.core.Location(3504, 3571, 0));
      h.ticks(f, 2);
      await clickLoc(f, locId("fenk_grave"), GRAVE, DIG_OPTION);
      h.ticks(f, before);
      if (said(f).includes("You start digging...")) { assert.ok(before > 2); return; }
      await exit(f);
      wait(f, 10);
      assert.equal(said(f).includes("You start digging..."), false);
      assert.deepEqual([amount(f, "TORSO"), f.player.getPacketSender().getVarbit(VARBIT.BUSY), f.player.getMovementQueue().isMovementBlocked()], [0, 0, false]);
    }
    assert.fail("the dig never began");
  });

  test(`the conductor repaired, then ${exitName} before it melts: nothing is sent elsewhere`, async (t) => {
    const broken = encodeLocAddChange(locId("fenk_conductor_broken"), ...ROOF, SHAPE, FACE);
    for (let before = 0; before < 4; before++) {
      const f = enter(t, { place: "roof", stage: STAGE.CONDUCTOR, items: ["CONDUCTOR"] });
      await click("fenk_conductor_broken", ROOF)(f);
      assert.equal(h.stage(f), STAGE.REPAIRED);
      h.ticks(f, before);
      const onRoof = [];
      const move = f.player.moveTo.bind(f.player);
      f.player.moveTo = (tile) => { onRoof.push(sentAt(f, broken).length); return move(tile); };
      await exit(f);
      wait(f, 8);
      // Dying or casting they are on the roof still, and see it.
      assert.equal(sentAt(f, broken).length, onRoof[0] ?? 0, `${before} ticks on`);
      assert.equal(h.stage(f), STAGE.REPAIRED);
    }
  });

  test(`the gardener off his route, then ${exitName} between his words: he is gone, and in his garden again`, async (t) => {
    for (const before of [1, 4, 8]) {
      h.core.World.getNpcs().releaseHeldSlots();
      const f = enter(t, { place: "garden", stage: STAGE.PARTS, amulet: true, bits: SPOKEN });
      await talkTo(GARDENER)(f);
      await play(f, SHOW_ME);
      assert.equal(guides(f), 1);
      f.player.moveTo(new h.core.Location(...OFF_ROUTE));
      const guide = [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === npcId("fenk_gardener_multi") && npc.getOwner?.() === f.player);
      guide.moveTo(new h.core.Location(OFF_ROUTE[0] + 1, OFF_ROUTE[1], 0));
      h.ticks(f, before);
      await exit(f);
      wait(f, 12);
      assert.deepEqual([guides(f), (word(f) >>> 31) & 1], [0, 0]);
    }
  });
}
