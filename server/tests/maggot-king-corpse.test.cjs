// From server/: node --test tests/maggot-king-corpse.test.cjs (after yarn build).
//
// The Maggot King's corpse after a kill in each of his phases and on each row he can die on, in a real, headless
// world: the player clicks it from the arena, walks to it, gets the loot, and the next king comes.
// Supplied: the account, where the player stands during the fight, their hitpoints, his, his larvae's deaths, how
// many attacks a phase has left, and the length of his death.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");
const { bossVisit } = require("./helpers/boss-visit.cjs");

// Every kill here would otherwise write the world's records in data/saves.
const Scoreboard = require("../plugins/bosses/maggotking/Scoreboard.MaggotKing");
const SCOREBOARD_FILE = path.join(os.tmpdir(), `maggot-corpse-scoreboard-${process.pid}.json`);
Scoreboard._useFile(SCOREBOARD_FILE);
after(() => fs.rmSync(SCOREBOARD_FILE, { force: true }));

const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PickupItemPacketListener } = require("../dist/net/packet/impl/PickupItemPacketListener");
const Common = require("../plugins/bosses/maggotking/Common.MaggotKing");
const Instance = require("../plugins/bosses/maggotking/Instance.MaggotKing");
const { FLOOR, ROWS } = require("../plugins/bosses/maggotking/Fight.MaggotKing");
/** Ticks from his death animation to his corpse: the server's own definition, which the headless world doesn't load. */
const { deathTicks: DEATH_TICKS } = require("../data/definitions/npc-combat-defs.json").npcs["15742"];
const MIDDLE = 2911;
const BRIMSTONE_KEY = 23083;
/** The table each option rolls, by the NPC it is filed under. */
const TABLES = { "Open-stomach": "MAGGOT_KING_CORPSE", "Take-eggs": "MAGGOT_KING" };
/** His hitpoints as he screeches decide the next phase: ranged or magic above 980, melee after either below it. */
const TO_FAR = 1400;
const TO_MELEE = 900;

async function enter(t) {
  const v = await bossVisit(t, { at: Common.data.outside, quests: { "The Blood Moon Rises": "complete" }, equipment: ["Sunspear"], poisonImmunity: 3600 });
  v.input(() => v.clickObject(v.core.ObjectIdentifiers.DARKWOOD_TREES_4, Common.data.entrance, "Enter"));
  v.until(() => Instance.sessionOf(v.player)?.boss, 12, "he is there");
  v.session = Instance.sessionOf(v.player);
  v.session.boss.getCurrentDefinition().deathTicks = DEATH_TICKS;
  /** The loot of each corpse as it is rolled and as it is handed over. */
  v.rolled = [];
  v.delivered = 0;
  const observer = v.PM.createApi(`MaggotCorpse-${v.username}`);
  observer.onCustomEvent("npc-drops:roll-table", ({ player, npcId }) => { if (player === v.player) v.rolled.push(npcId); });
  observer.onCustomEvent("npc-drops:report", ({ player }) => { if (player === v.player) v.delivered++; });
  return v;
}

const tileOf = (v, mobile) => v.session.worldTile(mobile.getLocation());

/** Plays on from the player's tile, a screech after each phase's first attack and no larva left to feed him, until `until` holds. */
function fightUntil(v, hitpoints, until, tile = [MIDDLE, FLOOR.minY]) {
  const { boss, fight } = v.session;
  for (let i = 0; i < 200; i++) {
    if (until(fight)) return;
    boss.setHitpoints(hitpoints);
    for (const { npc } of fight.larvae) if (npc.getHitpoints() > 0) v.lethalHit(npc);
    if (fight.phase !== "screech") fight.attacksLeft = Math.min(fight.attacksLeft, 1);
    v.stand(v.session.tile([...tile, 0]));
    v.tick();
  }
  assert.fail(`not reached: ${JSON.stringify({ phase: fight.phase, at: tileOf(v, boss) })}`);
}

const row = (v) => tileOf(v, v.session.boss)[1];

/** Kills him where he is; the tile he died on. */
function kill(v) {
  const { boss } = v.session;
  v.lethalHit(boss);
  v.until(() => v.session.corpse, 15, "his corpse is there");
  return tileOf(v, boss);
}

/** Clicks the corpse's option from where the player stands, through to the loot and the next king. */
function harvest(v, option) {
  const { session } = v;
  const { rolled, delivered } = v;
  const { corpse } = session;
  const seen = rolled.length;
  v.messages.length = 0;
  v.input(() => v.clickNpc(corpse, option));
  v.until(() => session.corpseClaimed, 20, `${option} reaches the corpse at ${tileOf(v, corpse)}: ${v.messages}`);
  v.until(() => v.delivered === delivered + 1, 3, "the loot");
  assert.deepEqual(rolled.slice(seen), [v.core.NpcIdentifiers[TABLES[option]]], "one roll, of the option's own table");
  v.until(() => session.boss, 15, "the next king");
  assert.equal(session.corpse, null);
  assert.ok(session.fight.phase === "ranged" && session.boss.getHitpoints() === 1500, "a fresh one");
}

/** Up to the tick before he sets off for his next row, three ticks into the screech: a hit now kills him on 8038. */
function setOff(v) {
  let screech = 0;
  fightUntil(v, TO_MELEE, (fight) => fight.phase === "screech" && ++screech === 3);
}

const DEATHS = [
  ["the ranged phase", ROWS.far, (v) => fightUntil(v, TO_FAR, (fight) => fight.phase === "ranged" && fight.tick > 3)],
  ["the screech", ROWS.far, (v) => fightUntil(v, TO_FAR, (fight) => fight.phase === "screech")],
  ["the magic phase", ROWS.far, (v) => fightUntil(v, TO_FAR, (fight) => fight.phase === "magic")],
  ["his walk to the wall", ROWS.transit, (v) => setOff(v)],
  ["the melee phase", ROWS.melee, (v) => fightUntil(v, TO_MELEE, () => row(v) === ROWS.melee)],
  ["his walk back from the wall", ROWS.transit, (v) => {
    fightUntil(v, TO_MELEE, () => row(v) === ROWS.melee);
    setOff(v);
  }],
];

for (const [name, diesOn, fightOn] of DEATHS) {
  test(`killed in ${name} (row ${diesOn}), both of the corpse's options can be reached and the next king comes`, async (t) => {
    const v = await enter(t);
    for (const option of Object.keys(TABLES)) {
      fightOn(v);
      const [x, y] = kill(v);
      assert.equal(y, diesOn, "the row he died on");
      assert.deepEqual(tileOf(v, v.session.corpse), [x, ROWS.melee], "his column, against the wall");
      harvest(v, option);
    }
  });
}

test("killed on his far row at either end of the wall, his corpse can be reached from the other end", async (t) => {
  const v = await enter(t);
  for (const [stand, column, other] of [[FLOOR.minX, 2903, FLOOR.maxX], [FLOOR.maxX, 2916, FLOOR.minX]]) {
    // He comes to the player's end for the melee phase and keeps his column as he goes back.
    fightUntil(v, TO_MELEE, () => tileOf(v, v.session.boss).join() === [column, ROWS.melee].join(), [stand, FLOOR.minY]);
    fightUntil(v, TO_MELEE, () => row(v) === ROWS.far, [stand, FLOOR.minY]);
    assert.deepEqual(kill(v), [column, ROWS.far]);
    assert.deepEqual(tileOf(v, v.session.corpse), [column, ROWS.melee]);
    v.stand(v.session.tile([other, FLOOR.minY, 0]));
    harvest(v, "Open-stomach");
  }
});

test("dying at the wall he shoves the player in front of him clear; from his far row he does not", async (t) => {
  for (const [hitpoints, diesOn, back] of [[TO_MELEE, ROWS.melee, 2], [TO_FAR, ROWS.far, 0]]) {
    const v = await enter(t);
    fightUntil(v, hitpoints, () => (diesOn === ROWS.far || row(v) === ROWS.melee) && v.session.fight.screeched);
    const front = [tileOf(v, v.session.boss)[0] + 2, FLOOR.maxY];
    v.stand(v.session.tile([...front, 0]));
    assert.equal(kill(v)[1], diesOn);
    assert.deepEqual(tileOf(v, v.player), [front[0], front[1] - back]);
    harvest(v, "Take-eggs");
  }
});

/** Konar's task: Maggot Kings, 20 of them. */
function konarsTask(v) {
  const sender = v.player.getPacketSender();
  for (const [varp, value] of [["slayer_target", 98], ["slayer_count", 20], ["slayer_count_original", 20]]) sender.sendConfig(CacheDefinitions.getVarpId(varp), value);
  for (const [varbit, value] of [["slayer_master", 8], ["slayer_target_bossid", 33]]) sender.sendVarbit(CacheDefinitions.getVarbitId(varbit), value);
}

/** The player's brimstone keys on the ground, wherever they lie. */
const keysOf = (v) => v.core.World.getItems().filter((ground) => ground.getItem().getId() === BRIMSTONE_KEY && ground.getOwner() === v.player.getUsername());

// Wiki, update of 15 July 2026: his brimstone keys "now drop within the player arena, where they can be picked up normally".
for (const [name, diesOn, fightOn] of DEATHS.filter((death, at) => DEATHS.findIndex(([, row]) => row === death[1]) === at)) {
  test(`killed in ${name} (row ${diesOn}) on Konar's task, his key falls in the arena and is taken from there`, async (t) => {
    const v = await enter(t);
    konarsTask(v);
    fightOn(v);
    const random = t.mock.method(Math, "random", () => 0); // the key's roll
    const [x, y] = kill(v);
    random.mock.restore();
    assert.equal(y, diesOn, "the row he died on");
    const keys = keysOf(v);
    assert.equal(keys.length, 1);
    const at = keys[0].getPosition();
    assert.deepEqual(v.session.worldTile(at), [Math.max(x, FLOOR.minX), FLOOR.maxY], "his column, on the arena's last row before him");
    v.input(() => PickupItemPacketListener.pickup(v.player, BRIMSTONE_KEY, at.getX(), at.getY(), keys[0].getId()));
    v.until(() => v.player.getInventory().getAmount(BRIMSTONE_KEY) === 1, 15, "taken by walking to it");
  });
}

// He falls some ticks after the killing hit. The rule for a player who isn't there any more is every boss's
// (docs/npc-drops.md, "Leaving a private room" and "A death with the boss").
/** Kills him on Konar's task, with a key; `ticks` later the player is on the way out. */
async function goneBeforeHeFalls(t, leave, ticks = 1) {
  const v = await enter(t);
  konarsTask(v);
  v.stand(v.session.tile([MIDDLE, FLOOR.minY, 0]));
  const random = t.mock.method(Math, "random", () => 0); // the key's roll
  v.lethalHit(v.session.boss);
  v.ticks(ticks);
  leave(v);
  assert.equal(keysOf(v).length, 0, "he hasn't fallen yet");
  v.ticks(24);
  random.mock.restore();
  v.waiting = (v.player.getAttribute("inventory:window-items") ?? []).filter(({ id }) => id === BRIMSTONE_KEY).length;
  return v;
}

for (const [name, leave] of [
  ["by the exit tree", (v) => v.input(() => v.clickObject(Common.data.exit.id, v.session.tile([2910, 8028, 0]), "Exit"))],
  ["by a teleport", (v) => v.core.TeleportHandler.teleport(v.player, new v.core.Location(3222, 3218, 0), v.core.TeleportType.NORMAL, false)],
]) {
  test(`gone ${name} before he falls, the player finds his key by the way into the lair`, async (t) => {
    const v = await goneBeforeHeFalls(t, leave);
    assert.ok(v.session.ended && v.player.getPrivateArea() === null, "out of the lair");
    const keys = keysOf(v);
    assert.deepEqual(keys.map((key) => [key.getPosition().toString(), key.getPrivateArea()]), [[Common.loc(Common.data.outside).toString(), null]]);
    const [x, y, z] = Common.data.outside;
    v.stand(new v.core.Location(x + 1, y, z));
    v.input(() => PickupItemPacketListener.pickup(v.player, BRIMSTONE_KEY, x, y, keys[0].getId()));
    v.until(() => v.player.getInventory().getAmount(BRIMSTONE_KEY) === 1, 15, "taken by walking to it");
  });
}

test("logged out as he falls, the player has his key at the next login; dead by then, it is lost with the lair", async (t) => {
  const out = await goneBeforeHeFalls(t, (v) => v.player.requestLogout());
  assert.equal(out.player.isRegistered(), false, "gone");
  assert.deepEqual([keysOf(out).length, out.waiting], [0, 1]);
  // Hit with him or in the ticks after: their respawn comes before his fall or after it.
  for (const ticks of [0, 1, 2, 3]) {
    const dead = await goneBeforeHeFalls(t, (v) => {
      v.survives = false;
      v.player.getCombat().getHitQueue().addPendingDamage([new v.core.HitDamage(99, v.core.HitMask.RED)]);
    }, ticks);
    assert.equal(dead.player.getPrivateArea(), null, "respawned");
    assert.deepEqual([keysOf(dead).length, dead.waiting], [0, 0], `${ticks} ticks after the hit`);
  }
});
