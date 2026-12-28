// The Final Dawn: where Queen Zyanyi, Servius and their guard are at every stage. The world holds the cache's varbit forms:
// on the Sunrise Palace's top floor at stages 3-24 (rsprox 232/3128 and 237/1162) and by the throne at 68 (237/4101).
// Servius is on the ground floor until 3 and in the Teomat at 68. In between nobody needs any of them in the palace.
// From server/: node --test tests/final-dawn-queen-place.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const SPAWNS = require("../data/definitions/npc-spawns.json");

const UPSTAIRS = 14293, UPSTAIRS_FORM = 14294, THRONE = 14295, THRONE_FORM = 14296, SERVIUS = 14054;
const SERVIUS_UPSTAIRS = 14376, SERVIUS_TEOMAT = 14312, SERVIUS_FORM = 14377, SERVIUS_DOWNSTAIRS_FORM = 13694;
const SERVIUS_NAME = "Servius, Teokan of Ralos";
/** Row, its form for the player, and where it stands; the top floor's and the throne's. */
const GUARD_UPSTAIRS = [[14378, 14380, 1671, 3156, 2], [14381, 14367, 1675, 3160, 2], [14382, 14368, 1672, 3155, 2], [14383, 14369, 1674, 3155, 2], [14384, 14370, 1671, 3160, 2]];
const GUARD_THRONE = [[14379, 14380, 1675, 3175, 0], [14385, 14371, 1683, 3169, 0], [14386, 14372, 1683, 3174, 0], [14387, 14369, 1678, 3169, 0], [14388, 14370, 1678, 3174, 0]];
/** vmq4_itzla_palace: the prince, by the throne once the quest is over (237/4101 ticks 379-381). */
const ITZLA = 14285, ITZLA_FORM = 14286;
const BASEMENT_QUEEN = 14251, GATE_QUEEN = 14261;
const STAIRS_UP = 52626, STAIRS_DOWN = 52627, TRAPDOOR = 56512, WINDOW = 56498;
const DONE = ["the_heart_of_darkness", "perilous_moons"];
const STAGES = [0, 1, ...Array.from({ length: 53 }, (_, i) => i + 3), ...Array.from({ length: 9 }, (_, i) => i + 60)];

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1680, 3169], [1451, 3172], [1236, 3105], [1650, 3093], [1650, 9493], [1436, 3129], [1440, 9525], [1440, 9480], [1400, 9525]], { definitions: true });
});
after(() => h.teardown());

const rows = (id) => SPAWNS.filter((row) => row.id === id);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const actor = (t, stage, tile) => h.actor(t, { stage, at: tile, done: DONE });
/** The world's own spawn of an NPC, from its row. */
function stand(f, id) {
  const [row] = rows(id);
  assert.ok(row, `${id} has a spawn`);
  return h.spawn(f, id, [row.x, row.y, row.level]);
}
const own = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id
  && (npc.__questSceneOwner === f.player || npc.getOwner?.() === f.player));

/** The player's save, read back from its file format by a new login. */
function relogin(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec));
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const next = h.actor(t, { at: [3222, 3218, 0], done: [] });
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(next.player);
  // As the server does once a save is on the player: the quests send their varbits, each in its own turn.
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: next.player, username: next.player.getUsername() });
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  h.ticks(next, 3);
  return next;
}
async function talkTo(f, npc) {
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 12 && !h.shown(f); i++) h.tick(f);
  return h.shown(f);
}
async function climb(f, id, tile, to) {
  await f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: 1 }]);
  for (let i = 0; i < 20 && at(f)[2] !== to; i++) h.tick(f);
  h.ticks(f, 2);
  assert.equal(at(f)[2], to, `floor ${to}`);
}
/** Clicks on, taking the Queen's trip, until the meeting with Katlo is over. */
async function travel(f) {
  for (let i = 0; i < 600 && h.stage(f) !== 28; i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, "Yes, let's go.");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(h.stage(f), 28);
}

test("the world holds the varbit forms on the recorded tiles, and nobody who shows to everyone", () => {
  assert.deepEqual(rows(UPSTAIRS).map((row) => [row.x, row.y, row.level]), [[1673, 3156, 2]]);
  assert.deepEqual(rows(THRONE).map((row) => [row.x, row.y, row.level]), [[1680, 3174, 0]]);
  assert.deepEqual(rows(SERVIUS_UPSTAIRS).map((row) => [row.x, row.y, row.level]), [[1671, 3157, 2]]);
  assert.deepEqual(rows(SERVIUS_TEOMAT).map((row) => [row.x, row.y, row.level]), [[1451, 3172, 0]]);
  for (const [id, , ...tile] of [...GUARD_UPSTAIRS, ...GUARD_THRONE]) {
    assert.deepEqual(rows(id).map((row) => [row.x, row.y, row.level]), [tile], `${id}`);
  }
  for (const id of [THRONE_FORM, UPSTAIRS_FORM, SERVIUS_FORM, SERVIUS_DOWNSTAIRS_FORM, 12652, 14380]) assert.equal(rows(id).length, 0, `${id}`);
});

test("a save at every stage: she is upstairs at 3-24 and on the throne at 68, and only then answers", async (t) => {
  for (const stage of STAGES) {
    const f = relogin(t, actor(t, stage, [1673, 3158, 2]));
    // A login at 8 left the Enforcer's fight: back to 7, where the painting can be used (final-dawn-way-back.test.cjs);
    // one at 54 opens the chambers (final-dawn-letters-statue.test.cjs).
    assert.equal(h.stage(f), { 8: 7, 25: 26, 54: 55 }[stage] ?? stage, `the save's stage ${stage}`);
    const upstairs = stand(f, UPSTAIRS), throne = stand(f, THRONE);
    const isUp = stage >= 3 && stage <= 24, sits = stage === 68;
    assert.equal(upstairs.getContentId(f.player) === UPSTAIRS_FORM, isUp, `upstairs at ${stage}`);
    assert.equal(throne.getContentId(f.player) === THRONE_FORM, sits, `throne at ${stage}`);
    f.player.moveTo(new h.core.Location(1673, 3158, 2));
    h.ticks(f, 2);
    assert.equal((await talkTo(f, upstairs))?.who === "Queen Zyanyi Arkan", isUp, `talks upstairs at ${stage}`);
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.moveTo(new h.core.Location(1680, 3172, 0));
    h.ticks(f, 2);
    assert.equal((await talkTo(f, throne))?.who === "Queen Zyanyi Arkan", sits, `talks on the throne at ${stage}`);
    for (const npc of f.npcs.splice(0)) h.core.World.getNpcs().remove(npc);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  }
});

test("a save at every stage: Servius is downstairs before 3, upstairs at 3-24 and in the Teomat at 68, and the guards with the Queen", async (t) => {
  const places = [
    [SERVIUS, SERVIUS_DOWNSTAIRS_FORM, [1681, 3168, 0], (stage) => stage < 3],
    [SERVIUS_UPSTAIRS, SERVIUS_FORM, [1672, 3158, 2], (stage) => stage >= 3 && stage <= 24],
    [SERVIUS_TEOMAT, SERVIUS_FORM, [1451, 3171, 0], (stage) => stage === 68],
  ];
  for (const stage of STAGES) {
    const f = relogin(t, actor(t, stage, [1673, 3158, 2]));
    // A client that connects again gets the quests' varbits again, and no login: Heart of Darkness must not bring him back.
    h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player, username: f.player.getUsername() });
    for (const [id, form, tile, here] of places) {
      const servius = stand(f, id);
      assert.equal(servius.getContentId(f.player) === form, here(stage), `${id} at ${stage}`);
      f.player.getPacketSender().sendInterfaceRemoval();
      f.player.moveTo(new h.core.Location(...tile));
      h.ticks(f, 2);
      const line = await talkTo(f, servius);
      // These players lack the levels to start; the meeting's test below starts the quest.
      if (stage > 0) assert.equal([SERVIUS_NAME, "Queen Zyanyi Arkan"].includes(line?.who), here(stage), `${id} answers at ${stage}`);
    }
    for (const [id, form] of GUARD_UPSTAIRS) assert.equal(stand(f, id).getContentId(f.player) === form, stage >= 3 && stage <= 24, `${id} at ${stage}`);
    for (const [id, form] of GUARD_THRONE) assert.equal(stand(f, id).getContentId(f.player) === form, stage === 68, `${id} at ${stage}`);
    for (const npc of f.npcs.splice(0)) h.core.World.getNpcs().remove(npc);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  }
});

test("Prince Itzla walks by the throne once the quest is over, and sells a lost Arkan blade back there", async (t) => {
  assert.deepEqual(rows(ITZLA).map((row) => [row.x, row.y, row.level]), [[1680, 3170, 0]]);
  assert.equal(rows(ITZLA_FORM).length, 0, "the form that shows to everyone has no row");
  for (const stage of STAGES) {
    const f = actor(t, stage, [1680, 3168, 0]);
    assert.equal(stand(f, ITZLA).getContentId(f.player) === ITZLA_FORM, stage === 68, `there at ${stage}`);
    for (const npc of f.npcs.splice(0)) h.core.World.getNpcs().remove(npc);
  }
  const { COINS, ARKAN_BLADE } = h.core.ItemIdentifiers;
  const f = actor(t, 68, [1680, 3168, 0]);
  f.player.getInventory().adds(COINS, 250000);
  const itzla = stand(f, ITZLA);
  h.ticks(f, 3);
  const said = await h.converse(f, () => talkTo(f, itzla), ["You don't happen to have another sword do you?", "Yes."]);
  assert.ok(said.includes("Prince Itzla Arkan: Use it well, iknami."), JSON.stringify(said));
  assert.deepEqual([f.player.getInventory().getAmount(COINS), f.player.getInventory().getAmount(ARKAN_BLADE)], [0, 1]);
});

test("Servius takes the report upstairs too, and has his own words before and after it", async (t) => {
  for (const [stage, first, then] of [[3, /^Nilsal, my child\. I wish you luck at the Twilight Temple/, 3], [10, /^You've returned\./, 11], [11, /The Queen has given you a job to do/, 11], [24, /The Queen has given you a job to do/, 24]]) {
    const f = actor(t, stage, [1673, 3158, 2]);
    const servius = stand(f, SERVIUS_UPSTAIRS);
    h.ticks(f, 3);
    assert.match((await talkTo(f, servius)).text, first, `at ${stage}`);
    await h.converse(f, async () => {});
    assert.equal(h.stage(f), then);
  }
});

test("a save at 45 or 46: Servius in Tal Teklan sends the player to the crypt", async (t) => {
  for (const stage of [45, 46]) {
    const f = relogin(t, actor(t, stage, [1680, 3172, 0]));
    f.player.moveTo(new h.core.Location(1236, 3104, 0));
    h.ticks(f, 3);
    const servius = own(f, 14309);
    assert.equal(servius?.getContentId(f.player), SERVIUS_FORM, `he shows at ${stage}`);
    await h.converse(f, () => talkTo(f, servius));
    assert.equal(h.stage(f), 46);
  }
});

/** Somebody who can start the quest, by Servius on the ground floor. */
function starter(t) {
  const f = h.actor(t, { stage: 0, at: [1680, 3167, 0], done: [...DONE, "children_of_the_sun", "twilights_promise"] });
  for (const skill of ["THIEVING", "RUNECRAFTING", "FLETCHING"]) f.player.getSkillManager().setMaxLevels(h.core.Skill[skill], 66);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
}
/** Clicks on through the start and the meeting, up to a line that matches `until` or the meeting's end. */
async function meet(f, until = null) {
  for (let i = 0; i < 400 && h.stage(f) !== 3; i++) {
    const line = h.shown(f);
    if (until && line && until.test(line.text)) return;
    if (line?.who === "menu") await h.choose(f, line.text.split("|").find((option) => /^Yes|help|ready/i.test(option)) ?? line.text.split("|")[0]);
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.equal(until, null, `the line ${until} was shown`);
  assert.equal(h.stage(f), 3);
}

test("a meeting cut short: Servius takes the player to it again, in the same visit or after a new login", async (t) => {
  for (const line of [/^I am told you were with my son/, /^Trust is like a blade/, /^Good luck, my child/]) {
    for (const leaves of [false, true]) {
      let f = starter(t);
      let servius = stand(f, SERVIUS);
      h.ticks(f, 3);
      await talkTo(f, servius);
      await meet(f, line);
      f.player.getPacketSender().sendInterfaceRemoval();
      h.ticks(f, 3);
      assert.equal(h.stage(f), 1);
      if (leaves) {
        f = relogin(t, f);
        servius = stand(f, SERVIUS);
      }
      assert.equal(servius.getContentId(f.player), SERVIUS_DOWNSTAIRS_FORM);
      f.player.moveTo(new h.core.Location(1680, 3167, 0));
      h.ticks(f, 3);
      assert.match((await talkTo(f, servius)).text, /^The Queen is waiting, my child\./);
      await meet(f, /^I am told you were with my son/);
      await meet(f);
      h.ticks(f, 3);
      assert.deepEqual(at(f), [1673, 3158, 2]);
    }
  }
});

test("the meeting with Servius ends beside her upstairs, and the stairs lead out", async (t) => {
  const f = starter(t);
  const servius = stand(f, SERVIUS), queen = stand(f, UPSTAIRS);
  h.ticks(f, 3);
  await talkTo(f, servius);
  await meet(f);
  h.ticks(f, 3);
  assert.deepEqual(at(f), [1673, 3158, 2]);
  assert.notEqual(servius.getContentId(f.player), SERVIUS_DOWNSTAIRS_FORM, "he has left the ground floor");
  assert.match((await talkTo(f, queen)).text, /^You have a job to do\./);
  await h.converse(f, async () => {});
  await climb(f, STAIRS_DOWN, [1671, 3168], 1);
  await climb(f, STAIRS_DOWN, [1671, 3164], 0);
});

test("the report: up both stairs from the ground floor, to the Queen, and down again", async (t) => {
  const f = actor(t, 10, [1675, 3166, 0]);
  const queen = stand(f, UPSTAIRS);
  h.ticks(f, 3);
  await climb(f, STAIRS_UP, [1671, 3164], 1);
  await climb(f, STAIRS_UP, [1671, 3168], 2);
  assert.match((await talkTo(f, queen)).text, /^You've returned\./);
  await h.converse(f, async () => {});
  assert.equal(h.stage(f), 11);
  assert.match((await talkTo(f, queen)).text, /^Adventurer, you should head to this cultist property/);
  await h.converse(f, async () => {});
  await climb(f, STAIRS_DOWN, [1671, 3168], 1);
  await climb(f, STAIRS_DOWN, [1671, 3164], 0);
});

test("stages 25 and 26 from the street: the Queen in the basement takes them on", async (t) => {
  for (const stage of [25, 26]) {
    const f = actor(t, stage, [1653, 3088, 0]);
    h.ticks(f, 3);
    await h.clickObject(f, WINDOW, [1652, 3093]);
    h.ticks(f, 6);
    await h.clickObject(f, TRAPDOOR, [1643, 3092]);
    h.ticks(f, 16);
    assert.ok(own(f, BASEMENT_QUEEN), `she waits at ${stage}`);
    await talkTo(f, own(f, BASEMENT_QUEEN));
    await travel(f);
  }
});

test("a save at 25, 26 or 27 in the palace: the Queen at Cam Torum's gate takes them on", async (t) => {
  for (const stage of [25, 26, 27]) {
    const f = relogin(t, actor(t, stage, [1680, 3172, 0]));
    f.player.moveTo(new h.core.Location(1435, 3126, 0));
    h.ticks(f, 3);
    await h.clickObject(f, 51375, [1435, 3129]);
    h.ticks(f, 12);
    await talkTo(f, own(f, GATE_QUEEN));
    await travel(f);
  }
});

test("the journal names the place where she is", (t) => {
  const journal = (stage) => {
    const f = actor(t, stage, [1680, 3172, 0]);
    return h.quest().buildJournal(f.player, h.quest()).join(" ").replace(/<[^>]+>/g, "");
  };
  assert.match(journal(1), /Servius is waiting on the ground floor of the Sunrise Palace/);
  assert.match(journal(44), /speak with Attala in the keystone chamber/);
  assert.match(journal(45), /report to Servius in Tal Teklan/);
  assert.match(journal(10), /Queen Zyanyi.*top floor of the Sunrise Palace/);
  assert.match(journal(25), /Queen Zyanyi is in the basement of the safe house/);
  assert.match(journal(26), /Queen Zyanyi.*gate of Cam Torum/);
  assert.match(journal(27), /Queen Zyanyi.*gate of Cam Torum/);
});
