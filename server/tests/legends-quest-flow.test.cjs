// From server/: node --test tests/legends-quest-flow.test.cjs (after yarn build).
//
// Legends' Quest across its units, as the entry file registers them: steps that one unit starts and another
// ends (the pole, the Book of Binding and Holy force, each bringing Nezikchened out), a fight cut short by a
// logout, the quest's NPCs at logout, and the end of the quest over a save and a login. Nothing is stood in;
// clicks, uses and answers go through the real packet path. Ticks in the comments are those of the capture
// "Legends' Quest" (rev 243).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const { HitQueue } = require("../dist/game/content/combat/hit/HitQueue");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, LOC, NPC, ITEM } = require("../plugins/quests/legendsquest/Common.LegendsQuest");
const { registeredCommon, SCHEMA_ATTRIBUTE } = require("../plugins/quests/legendsquest/TalkGuild.LegendsQuest");
const { TEXT: DEMON } = require("../plugins/quests/legendsquest/Demon.LegendsQuest");

const POLE = [2852, 2917];
const BESIDE_POLE = [2851, 2917, 0];
const SHAMAN = [2792, 9327, 0];
const OCTAGRAM = [2791, 9328, 0];
const BOULDER = [2386, 4689, 0];
const BESIDE_BOULDER = [2388, 4690, 0];
const HALL = [2724, 3378, 0];
const QUEST_NPCS = [NPC.GUJUO, NPC.VIYELDI, NPC.ECHNED_ZEKIN, NPC.NEZIKCHENED, NPC.SAN_TOJALON];
let core;
let common;
const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "legends_quest");

before(async () => {
  core = await H.boot();
  common = registeredCommon();
  for (const [x, y] of [POLE, SHAMAN, BOULDER, HALL, [2863, 2928]]) core.RegionManager.loadMapFiles(x, y);
});
after(() => H.shutdown());

function prepare(f) {
  const skills = f.player.getSkillManager();
  for (const name of ["HITPOINTS", "PRAYER", "AGILITY"]) {
    skills.setMaxLevels(core.Skill[name], 99);
    skills.setCurrentLevel(core.Skill[name], 99, false);
  }
}
function player(t, { stage, at, items = [], attributes = {} }) {
  const f = H.actor(t, { at, items });
  prepare(f);
  quest().setStage(f.player, stage);
  for (const [key, value] of Object.entries(attributes)) f.player.setAttribute(key, value);
  tick(f);
  return f;
}

/** A game tick, with the player's own NPCs fighting and the hits landing. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    H.tick(f);
    HitQueue.processAll(core.World.processCycle);
    for (const npc of core.NPC.ownedBy(f.player)) npc.process();
  }
}

/** Logs the player out as the server does, and returns what would be saved. */
function logout(f) {
  const save = PlayerSave.fromPlayer(f.player);
  core.World.getPlayers().removes(f.player);
  assert.equal(f.player.isRegistered(), false);
  return save;
}
/** The same account's next login, from what was saved. */
function login(t, save, at) {
  const f = H.actor(t, { at });
  save.applyToPlayer(f.player);
  f.player.setAttribute("bot-skip-persistence", true);
  f.player.setLocation(new core.Location(...at));
  H.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  f.player.setNeedsPlacement(false);
  tick(f);
  return f;
}

const stage = (f) => quest().getStage(f.player);
const count = (f, id) => f.player.getInventory().getAmount(id);
const texts = (f) => f.messages.map((m) => m.text);
const times = (f, text) => texts(f).filter((entry) => entry === text).length;
const demon = (f) => common.findSpawn(f.player, NPC.NEZIKCHENED);
const points = (f) => Number(f.player.getAttribute(QuestRuntime.QUEST_POINTS_ATTRIBUTE)) || 0;
const totalXp = (f) => Object.values(core.Skill).filter((skill) => typeof skill?.getIndex === "function")
  .reduce((sum, skill) => sum + f.player.getSkillManager().getExperience(skill), 0);
/** Completion scrolls shown, by their title (t8401). */
const scrolls = (f) => H.callsNamed(f, "sendString").filter((c) => c.args[0] === "You have completed the Legends' Quest!").length;
/** The quest's NPCs in the world that are this player's. */
const questNpcsOf = (f) => [...core.World.getNpcs()].filter((npc) => npc && QUEST_NPCS.includes(npc.getId()) && npc.getOwner?.() === f.player);

async function settled(f) { for (let i = 0; i < 10 && f.player.busy(); i++) tick(f); }
async function useOnPole(f) {
  await settled(f);
  await H.useOnObject(f, ITEM.YOMMI_TOTEM, LOC.TOTEM_POLE, POLE);
  await H.continueLine(f);
}
async function useBook(f, shaman) {
  await settled(f);
  await H.useOnNpc(f, ITEM.BINDING_BOOK, shaman);
  for (let i = 0; i < 12 && !demon(f); i++) {
    if (H.shown(f)) await H.continueLine(f);
    else tick(f);
  }
}
async function raiseEchned(f, boulder) {
  await settled(f);
  await H.talk(f, boulder);
  await H.continueLine(f);
  for (let i = 0; i < 4 && !H.shown(f); i++) tick(f);
  return common.findSpawn(f.player, NPC.ECHNED_ZEKIN);
}

// ---- Nezikchened, from each step that brings him out ----------------------------------------------------------

test("the pole: its box continued brings Nezikchened out at stage 32, and his fight at the pole is the one that ends the stage (t8012-8014, t8135)", async (t) => {
  const f = player(t, { stage: STAGE.TOTEM, at: BESIDE_POLE, items: [ITEM.YOMMI_TOTEM] });
  await H.useOnObject(f, ITEM.YOMMI_TOTEM, LOC.TOTEM_POLE, POLE);
  assert.equal(H.shown(f).who, "StatementDialogue");
  assert.deepEqual([stage(f), demon(f)], [STAGE.TOTEM, null]);
  await H.continueLine(f);
  assert.equal(stage(f), STAGE.DEMON_TOTEM);
  assert.ok(demon(f));
  assert.equal(H.shown(f), null);
  assert.equal(times(f, `Nezikchened: ${DEMON.DEFILE}`), 1);
  tick(f, 18);
  demon(f).setHitpoints(0);
  tick(f, 1);
  assert.equal(stage(f), STAGE.DEMON_FINAL);
  tick(f, 19);
  assert.equal(demon(f), null);

  // The same totem on the pole now replaces it, and Gujuo comes (t8156-8159).
  await useOnPole(f);
  tick(f, 1);
  assert.equal(stage(f), STAGE.REPLACED);
  assert.equal(count(f, ITEM.YOMMI_TOTEM), 0);
  assert.equal(demon(f), null);
  assert.ok(common.findSpawn(f.player, NPC.GUJUO));
});

test("Holy force on Echned Zekin: each of its lines once, Echned gone, Nezikchened out, the scroll kept (t6872)", async (t) => {
  const f = player(t, { stage: STAGE.DAGGER, at: BESIDE_BOULDER, items: [ITEM.HOLY_FORCE] });
  const boulder = H.spawn(f, NPC.BOULDER, BOULDER);
  const echned = await raiseEchned(f, boulder);
  assert.ok(echned);
  // He is in the player's view: the harness sends no NPC updates.
  t.mock.method(f.player, "getLocalNpcs", () => [echned, boulder]);
  const slot = f.player.getInventory().getSlotForItemId(ITEM.HOLY_FORCE);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: echned.getIndex(), itemId: ITEM.HOLY_FORCE, slot, widgetId: core.Inventory.INTERFACE_ID << 16 }]);
  for (let i = 0; i < 12 && !demon(f); i++) tick(f);
  const npc = demon(f);
  assert.ok(npc, "Nezikchened is out");
  tick(f, 3);
  for (const text of [
    "The spirit lets out an unearthly, blood-curdling scream.", "A terrible fear comes over you... ",
    DEMON.LOSS, DEMON.WEAKENED, `Nezikchened: ${DEMON.PERISH}`, DEMON.DREAD,
  ]) assert.equal(times(f, text), 1, text);
  assert.equal(common.findSpawn(f.player, NPC.ECHNED_ZEKIN), null);
  assert.equal(H.shown(f), null, "Echned's conversation is closed");
  assert.equal(count(f, ITEM.HOLY_FORCE), 1);
  assert.equal(stage(f), STAGE.DAGGER);

  npc.setHitpoints(0);
  tick(f, 1);
  assert.equal(stage(f), STAGE.DEMON_SPRING);
});

test("the Book of Binding on Ungadulu: stage 11 with its box, then Nezikchened out and Ungadulu down (t3387-3393)", async (t) => {
  const f = player(t, { stage: STAGE.SACRED_WATER, at: OCTAGRAM, items: [ITEM.BINDING_BOOK] });
  const shaman = H.spawn(f, NPC.UNGADULU, SHAMAN);
  await H.useOnNpc(f, ITEM.BINDING_BOOK, shaman);
  assert.equal(stage(f), STAGE.BOOK_USED);
  assert.equal(demon(f), null);
  await useBook(f, shaman);
  const npc = demon(f);
  assert.ok(npc);
  assert.deepEqual(H.xy(npc.getLocation()), [SHAMAN[0] - 1, SHAMAN[1], 0]);
  assert.equal(times(f, `Nezikchened: ${DEMON.FAITH}`), 1);
  assert.equal(stage(f), STAGE.BOOK_USED);
  assert.equal(H.shown(f), null);

  npc.setHitpoints(0);
  tick(f, 1);
  assert.equal(stage(f), STAGE.DEMON_FIRE);
  tick(f, 18);
  assert.equal(demon(f), null);
  await H.talk(f, shaman);
  assert.ok(H.shown(f), "the freed shaman speaks");
  assert.equal(shaman.getId(), NPC.UNGADULU);
});

// ---- a fight cut short by a logout ----------------------------------------------------------------------------

test("a fight cut short by a logout can be started again after the login: the octagram, the spring and the pole", async (t) => {
  const fights = [
    { name: "octagram", stage: STAGE.SACRED_WATER, left: STAGE.BOOK_USED, won: STAGE.DEMON_FIRE, at: OCTAGRAM, item: ITEM.BINDING_BOOK,
      start: async (f) => useBook(f, H.spawn(f, NPC.UNGADULU, SHAMAN)) },
    { name: "spring", stage: STAGE.DAGGER, left: STAGE.DAGGER, won: STAGE.DEMON_SPRING, at: BESIDE_BOULDER, item: ITEM.HOLY_FORCE,
      start: async (f) => { await raiseEchned(f, H.spawn(f, NPC.BOULDER, BOULDER)); await H.itemOption(f, ITEM.HOLY_FORCE, "Cast Spell"); } },
    { name: "totem", stage: STAGE.TOTEM, left: STAGE.DEMON_TOTEM, won: STAGE.DEMON_FINAL, at: BESIDE_POLE, item: ITEM.YOMMI_TOTEM, start: useOnPole },
  ];
  for (const fight of fights) {
    await t.test(fight.name, async (t) => {
      const f = player(t, { stage: fight.stage, at: fight.at, items: [fight.item] });
      await fight.start(f);
      const first = demon(f);
      assert.ok(first, "out the first time");
      tick(f, 3);
      first.setHitpoints(20);
      const save = logout(f);
      assert.equal(first.isRegistered(), false, "gone with the player");

      const g = login(t, save, fight.at);
      assert.equal(stage(g), fight.left);
      assert.equal(count(g, fight.item), 1);
      assert.equal(demon(g), null);
      assert.equal(common.isBusy(g.player), false);
      prepare(g);
      await fight.start(g);
      const second = demon(g);
      assert.ok(second, "out again");
      assert.equal(second.getHitpoints(), 150, "a fresh fight");
      tick(g, 18);
      second.setHitpoints(0);
      tick(g, 1);
      assert.equal(stage(g), fight.won);
    });
  }
});

test("a logout removes every quest NPC of the player and nobody else's", async (t) => {
  const f = player(t, { stage: STAGE.AGREED, at: [2863, 2928, 0], items: [ITEM.BULLROARER] });
  const other = player(t, { stage: STAGE.AGREED, at: [2863, 2926, 0] });
  const kept = common.spawn(other.player, NPC.GUJUO, [2864, 2926, 0]);
  const original = Math.random;
  Math.random = () => 0.5;
  t.after(() => { Math.random = original; });
  await H.itemOption(f, ITEM.BULLROARER, "Swing");
  tick(f, 3);
  assert.ok(common.findSpawn(f.player, NPC.GUJUO), "Gujuo is on his way");
  for (const id of QUEST_NPCS.filter((entry) => entry !== NPC.GUJUO)) assert.ok(common.spawn(f.player, id, [2862, 2927, 0]));
  assert.deepEqual(questNpcsOf(f).map((npc) => npc.getId()).sort(), [...QUEST_NPCS].sort());
  logout(f);
  assert.deepEqual(questNpcsOf(f), []);
  // What was still to come for the player does not bring anyone back.
  tick(other, 20);
  assert.deepEqual(questNpcsOf(f), []);
  assert.equal(common.findSpawn(other.player, NPC.GUJUO), kept);
  common.despawn(other.player);
});

// ---- the end of the quest -----------------------------------------------------------------------------------

test("an older save finished at stage 70 is at 75 after the login, with no more quest points, XP or scroll", async (t) => {
  const f = player(t, { stage: STAGE.TRAINED_4, at: HALL, attributes: { [QuestRuntime.QUEST_POINTS_ATTRIBUTE]: 111 } });
  const xp = totalXp(f);
  const save = logout(f);
  assert.equal(SCHEMA_ATTRIBUTE in save.attributes, false, "a save from before the mark");
  const g = login(t, save, HALL);
  assert.equal(stage(g), STAGE.COMPLETE);
  assert.equal(quest().isComplete(g.player), true);
  assert.equal(points(g), 111);
  assert.equal(totalXp(g), xp);
  assert.equal(scrolls(g), 0);
  assert.equal(texts(g).some((text) => /completed|Congratulations/i.test(text)), false);

  // And the login after that changes nothing.
  const h = login(t, logout(g), HALL);
  assert.deepEqual([stage(h), points(h), totalXp(h)], [STAGE.COMPLETE, 111, xp]);
});

test("four claims: 30,000 XP each, 70 kept over a login, and Radimus's last line completes once for 4 quest points (t8362-8401)", async (t) => {
  let f = player(t, { stage: STAGE.RETURNED, at: HALL, attributes: { [QuestRuntime.QUEST_POINTS_ATTRIBUTE]: 107 } });
  const start = totalXp(f);
  let radimus = H.spawn(f, NPC.RADIMUS_GUILD, HALL);
  await H.talk(f, radimus);
  for (let i = 0; i < 10 && H.shown(f).who !== "menu"; i++) await H.continueLine(f);
  await H.choose(f, "Yes, I'll train now.");
  for (let claim = 1; claim <= 4; claim++) {
    await H.continueLine(f); // "You can choose N skill(s)..."
    const skill = H.shown(f).text.split(" | ").find((option) => /Attack/.test(option));
    await H.choose(f, skill);
    assert.equal(totalXp(f) - start, claim * 30000);
    assert.equal(stage(f), STAGE.RETURNED + claim * 5);
    if (claim === 4) break;
    await H.continueLine(f);
    tick(f);
  }
  assert.equal(stage(f), STAGE.TRAINED_4);
  assert.equal(points(f), 107);

  // Logged out on the claim's box: the last line is still owed.
  const save = logout(f);
  assert.equal(save.attributes[SCHEMA_ATTRIBUTE], 1);
  f = login(t, save, HALL);
  assert.equal(stage(f), STAGE.TRAINED_4);
  assert.equal(points(f), 107);
  assert.equal(quest().isComplete(f.player), false);
  radimus = H.spawn(f, NPC.RADIMUS_GUILD, HALL);
  await H.talk(f, radimus);
  assert.match(H.shown(f).text, /^Right, that's all the training I can offer you\./);
  assert.equal(stage(f), STAGE.TRAINED_4);
  await H.continueLine(f);
  assert.equal(stage(f), STAGE.COMPLETE);
  assert.equal(points(f), 111);
  assert.equal(totalXp(f) - start, 120000, "the claims' alone");
  tick(f, 2);
  assert.equal(scrolls(f), 1);

  f.player.getPacketSender().sendInterfaceRemoval();
  await H.talk(f, radimus);
  for (let i = 0; i < 4 && H.shown(f) && H.shown(f).who !== "menu"; i++) await H.continueLine(f);
  assert.deepEqual([stage(f), points(f), totalXp(f) - start, scrolls(f)], [STAGE.COMPLETE, 111, 120000, 1]);
});
