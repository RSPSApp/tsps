// From server/: node --test tests/underground-pass-sweep.test.cjs (after yarn build).
//
// Underground Pass sweep probes (tsps-quest bug classes): logout, double clicks and full inventories in the
// middle of the quest's delays, through real packets and ticks, with a disk-format save and reload where the
// state has to survive; and steps tried at the wrong stage.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { STAGE, BIT, NPC, ITEM, BITS_ATTRIBUTE, SCHEMA_ATTRIBUTE, LEGACY_BITS_ATTRIBUTE, migrateLegacy } = require("../plugins/quests/undergroundpass/Common.UndergroundPass");
const { LOC } = require("../plugins/quests/undergroundpass/Lair.UndergroundPass");
const Upper = require("../plugins/quests/undergroundpass/Upper.UndergroundPass");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { ShutdownDeaths } = require("../dist/game/task/impl/ShutdownDeaths");

let core;
let codec;
const upass = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "underground_pass");
const ALL_ELEMENTS = (1 << BIT.VENOM) | (1 << BIT.DOVE) | (1 << BIT.ASHES) | (1 << BIT.SHADOW);

before(async () => {
  core = await H.boot();
  for (const [x, y] of [[2158, 4566], [2136, 4578], [2143, 4647], [2482, 9607], [2396, 9595], [2368, 9719], [2173, 4725],
    [2443, 9718], [2460, 9699], [2579, 3292], [2315, 9801], [2442, 9608], [2430, 9675], [2418, 9681], [2451, 9689]]) {
    core.RegionManager.loadMapFiles(x, y);
  }
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
});
after(() => H.shutdown());

function player(t, { stage = STAGE.LAIR, items = [], at, bits = 0, worn = [] } = {}) {
  const f = H.actor(t, { items, at, worn });
  upass().setStage(f.player, stage);
  f.player.setAttribute(BITS_ATTRIBUTE, bits);
  f.player.setAttribute(SCHEMA_ATTRIBUTE, 1); // as the first login sets it: these saves are not the old plugin's
  return f;
}
const bitOn = (f, bit) => ((Number(f.player.getAttribute(BITS_ATTRIBUTE)) >>> bit) & 1) === 1;
const count = (f, id) => f.player.getInventory().getAmount(id);
const stage = (f) => upass().getStage(f.player);
const xy = (f) => H.xy(f.player.getLocation());
const texts = (f) => f.messages.map((entry) => entry.text);

/** Item on loc as the client sends it, with no ticks after (H.useOnObject waits up to 10 for a box). */
async function use(f, itemId, objectId, [x, y]) {
  const slot = f.player.getInventory().getSlotForItemId(itemId);
  await f.connection.dispatch([{ type: "item_on_object", objectId, x, y, itemId, slot, widgetId: core.Inventory.INTERFACE_ID }]);
}

/** The production logout (hooks, task sweep; this fixture's save is skipped), then the disk format and a login. */
function relog(t, f) {
  f.player.onLogout();
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  const g = H.actor(t, { at: [3222, 3218, 0] });
  codec.hydratePlayerSave(raw).applyToPlayer(g.player);
  H.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  return g;
}

// ---- interruption ---------------------------------------------------------------------------------------------------

const exits = require("./underground-pass-exits-harness.cjs")(() => core);
const obstacle = (f) => f.player.getAttribute("agility.obstacle");
const agility = (f) => f.player.getSkillManager().getExperience(core.Skill.AGILITY);

function reload(t, f) {
  const g = H.actor(t);
  PlayerSave.fromPlayer(f.player).applyToPlayer(g.player);
  return g;
}

async function doors(t) {
  const bits = (1 << BIT.CAVE_UNICORN) | BIT.BADGE.reduce((all, b) => all | (1 << b), 0);
  const f = player(t, { stage: STAGE.BOULDER, at: [2370, 9719, 0], bits });
  await H.objectOption(f, 3221, [2368, 9719]);
  assert.ok(obstacle(f));
  return f;
}

/** Exercise removal before the logout hook, then read the actual save made by the world. */
async function savedCrossing(t, f, exit) {
  const { World, GameConstants } = core;
  const { player } = f;
  player.setAttribute("bot-skip-persistence", false);
  if (exit === "shutdown") {
    H.PM.emitServerShutdown({});
    ShutdownDeaths.finish();
    World.savePlayers("shutdown");
    ShutdownDeaths.resume();
  } else {
    if (exit === "immediate removal") World.removeNow(player);
    else if (exit === "queued removal") player.requestLogout();
    else await f.connection.dispatch([{ type: "logout" }]);
    World.process();
    // The logout button is refused until death settles. Press it again after respawn.
    if (player.isFinishingDeath()) {
      for (let i = 0; i < 20 && player.isFinishingDeath(); i++) World.process();
      await f.connection.dispatch([{ type: "logout" }]);
      World.process();
    }
    assert.equal(player.isRegistered(), false);
  }
  assert.ok(!obstacle(f));
  await GameConstants.PLAYER_PERSISTENCE.flush();
  const save = GameConstants.PLAYER_PERSISTENCE.load(player.getUsername());
  assert.ok(save);
  const g = H.actor(t);
  save.applyToPlayer(g.player);
  H.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername(), isNewAccount: false });
  return g;
}

for (const exit of ["logout packet", "queued removal", "immediate removal", "shutdown"]) {
  test(`world crossing: uninterrupted lair doors on ${exit}`, async (t) => {
    const g = await savedCrossing(t, await doors(t), exit);
    assert.deepEqual(xy(g), [2173, 4725, 1]);
    assert.equal(stage(g), STAGE.LAIR);
  });
}

for (const exit of ["logout packet", "shutdown"]) {
  for (const [name, interrupt] of Object.entries({ ...exits.LEAVE, "a modal": exits.WINDOWS["a modal"][0] })) {
    test(`world crossing: ${name} before ${exit} cancels the lair doors`, async (t) => {
      const f = await doors(t);
      interrupt(f);
      const g = await savedCrossing(t, f, exit);
      assert.equal(stage(g), STAGE.BOULDER);
      assert.notDeepEqual(xy(g), [2173, 4725, 1]);
    });
  }

  test(`world crossing: relocation before ${exit} cancels pipe XP`, async (t) => {
    const f = await pipe(t);
    const xp = agility(f);
    exits.LEAVE["moved away"](f);
    const g = await savedCrossing(t, f, exit);
    assert.deepEqual(xy(g), exits.LUMBRIDGE);
    assert.equal(agility(g), xp);
  });

  test(`world crossing: teleport before ${exit} preserves the untied rope`, async (t) => {
    const f = await rope(t);
    exits.LEAVE["a teleport's cast"](f);
    const g = await savedCrossing(t, f, exit);
    assert.equal(count(g, ITEM.ROPE), 1);
  });
}

async function pipe(t) {
  const f = player(t, { stage: STAGE.BRIDGE, at: [2451, 9688, 0] });
  await H.objectOption(f, Upper.LOC.PIPE, [2451, 9689]);
  H.tick(f);
  await H.continueLine(f);
  await H.choose(f, "Yes.");
  assert.ok(obstacle(f));
  return f;
}

async function rope(t) {
  const f = player(t, { stage: STAGE.BRIDGE, at: [2459, 9699, 0], items: [ITEM.ROPE] });
  await use(f, ITEM.ROPE, Upper.LOC.ROCK_NO_ROPE, [2460, 9699]);
  H.tick(f);
  assert.ok(obstacle(f));
  return f;
}

for (const [name, [open, up]] of Object.entries({ ...exits.WINDOWS, "another chat": [exits.otherBox, exits.otherUp] })) {
  for (const exit of ["shutdown", "logout"]) {
    test(`crossing: ${name} before ${exit} cancels the lair doors across a reload`, async (t) => {
      const f = await doors(t);
      open(f);
      assert.ok(up(f));
      if (exit === "logout") f.player.onLogout();
      else H.PM.emitServerShutdown({});
      const g = reload(t, f);
      assert.equal(stage(g), STAGE.BOULDER);
      assert.deepEqual(xy(g), [2370, 9719, 0]);
      assert.ok(!obstacle(f));
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      if (exit === "shutdown") assert.ok(up(f), "replacement stays open");
    });
  }
}

for (const exit of ["normal completion", "shutdown", "logout"]) {
  test(`crossing: uninterrupted lair doors save the landing and stage on ${exit}`, async (t) => {
    const f = await doors(t);
    if (exit === "shutdown") H.PM.emitServerShutdown({});
    else if (exit === "logout") f.player.onLogout();
    else H.ticks(f, 5);
    const g = reload(t, f);
    assert.equal(stage(g), STAGE.LAIR);
    assert.deepEqual(xy(g), [2173, 4725, 1]);
    assert.ok(!obstacle(f));
  });
}

for (const [name, leave] of Object.entries(exits.LEAVE)) {
  test(`crossing: ${name} before fast-forward saves no pipe landing or XP`, async (t) => {
    const f = await pipe(t);
    const task = obstacle(f);
    assert.ok(task);
    leave(f);
    const tile = xy(f), xp = agility(f), moving = f.player.getForceMovement();
    task.fastForward();
    const g = reload(t, f);
    assert.equal(agility(g), xp);
    assert.deepEqual(xy(g), tile);
    assert.ok(!obstacle(f));
    if (moving) assert.equal(f.player.getForceMovement(), moving);
  });
}

test("crossing: a teleport before logout leaves the untied rope in the saved pack", async (t) => {
  const f = await rope(t);
  exits.LEAVE["a teleport's cast"](f);
  const g = relog(t, f);
  assert.equal(count(g, ITEM.ROPE), 1);
  assert.deepEqual(xy(g), [2459, 9699, 0]);
});


test("interruption: logging out while the doll falls settles the ending (stage 10, the staff, the cave) after a reload", async (t) => {
  const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL] });
  await use(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 3);
  assert.equal(stage(f), STAGE.TEMPLE, "mid-scene");
  const g = relog(t, f);
  assert.equal(stage(g), STAGE.DOLL);
  assert.equal(count(g, ITEM.STAFF), 1);
  assert.deepEqual(xy(g), [2482, 9607, 0]);
});

test("interruption: logging out between the amulets going on the shadow chest and the shadow keeps the shadow", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, at: [2136, 4577, 1], items: [ITEM.DOLL, ...ITEM.AMULETS] });
  await H.objectOption(f, LOC.SHADOW_CHEST, [2136, 4578]);
  for (const id of ITEM.AMULETS) assert.equal(count(f, id), 0);
  const g = relog(t, f);
  assert.ok(bitOn(g, BIT.SHADOW), "the amulets are spent, so the shadow is on the doll");
});

test("interruption: a logout mid-push leaves the world's boulder home and pushable", async (t) => {
  const f = player(t, { stage: STAGE.WELL, at: [2397, 9594, 0], items: [ITEM.RAILING] });
  const rock = H.spawn(f, 4543, [2396, 9595, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: rock.getIndex(), clickType: 1 }]);
  H.ticks(f, 3);
  f.player.onLogout();
  H.ticks(f, 10);
  assert.deepEqual(H.xy(rock.getLocation()), [2396, 9595, 0]);
  assert.notEqual(rock.getAttribute("upass.rolling"), true);
  const g = player(t, { stage: STAGE.WELL, at: [2397, 9594, 0], items: [ITEM.RAILING] });
  await g.connection.dispatch([{ type: "npc_option", index: rock.getIndex(), clickType: 1 }]);
  H.ticks(g, 14);
  assert.equal(stage(g), STAGE.BOULDER);
});

test("interruption: a logout during the lair doors' fade saves the stage that matches where the player lands", async (t) => {
  const bits = (1 << BIT.CAVE_UNICORN) | BIT.BADGE.reduce((all, b) => all | (1 << b), 0);
  const f = player(t, { stage: STAGE.BOULDER, at: [2370, 9719, 0], bits });
  await H.objectOption(f, 3221, [2368, 9719]);
  H.ticks(f, 1);
  const g = relog(t, f);
  if (xy(g)[2] === 1) assert.equal(stage(g), STAGE.LAIR, `landed in the lair at ${xy(g)}`);
  else assert.equal(stage(g), STAGE.BOULDER);
});

test("interruption: a logout while the bridge falls saves the stage that matches where the player lands", async (t) => {
  const f = player(t, { stage: STAGE.KOFTIK, at: [2446, 9721, 0], worn: [841] });
  f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(ITEM.STEEL_LIT, 5));
  await H.objectOption(f, Upper.LOC.GUIDE_ROPE, [2443, 9718]);
  H.ticks(f, 4);
  const g = relog(t, f);
  if (xy(g)[0] === Upper.TILE.BRIDGE_WEST[0] && xy(g)[1] === Upper.TILE.BRIDGE_WEST[1]) assert.equal(stage(g), STAGE.BRIDGE);
  else assert.equal(stage(g), STAGE.KOFTIK);
});

test("interruption: a logout mid-swing never lands the player across with the rope still in the pack", async (t) => {
  const random = Math.random;
  Math.random = () => 0;
  t.after(() => { Math.random = random; });
  const f = player(t, { stage: STAGE.BRIDGE, at: [2459, 9699, 0], items: [ITEM.ROPE] });
  await use(f, ITEM.ROPE, Upper.LOC.ROCK_NO_ROPE, [2460, 9699]);
  H.ticks(f, 2);
  const g = relog(t, f);
  if (xy(g)[0] >= Upper.TILE.SWING_TO[0]) assert.equal(count(g, ITEM.ROPE), 0, `across at ${xy(g)}`);
});

test("interruption: a logout while stepping through the temple doors saves no clipping bypass", async (t) => {
  const f = player(t, { stage: STAGE.CHEST, bits: (1 << BIT.READ_IBAN_BOOK) | ALL_ELEMENTS, at: [2144, 4647, 1], items: [ITEM.DOLL],
    worn: [ITEM.ZAMORAK_TOP, ITEM.ZAMORAK_BOTTOM] });
  await H.objectOption(f, 3334, [2143, 4647]);
  H.ticks(f, 1);
  const g = relog(t, f);
  assert.equal(g.player.hasFlag?.("movement:ignore-clipping") ?? false, false);
  assert.equal(f.player.hasFlag?.("movement:ignore-clipping") ?? false, false);
});

/** A talk, a box and a menu with nothing answered yet, at the stages where the next answer would give something. */
const OPEN = {
  "King Lathas's offer": { stage: STAGE.NOT_STARTED, at: [2579, 3292, 1], npc: [NPC.LATHAS, [2578, 3292, 1]] },
  "King Lathas's thanks": { stage: STAGE.DOLL, at: [2579, 3292, 1], npc: [NPC.LATHAS, [2578, 3292, 1]] },
  "Niloof": { stage: STAGE.LAIR, at: [2316, 9801, 0], npc: [NPC.NILOOF, [2315, 9801, 0]] },
  "Koftik's way out": { stage: STAGE.DOLL, at: [2443, 9608, 0], npc: [NPC.KOFTIK_END, [2442, 9608, 0]] },
  "the spear trap's menu": { stage: STAGE.BRIDGE, at: [2429, 9675, 0], loc: [Upper.LOC.SPEAR_TRAP, [2430, 9675]] },
  "the flat rock's lone box": { stage: STAGE.BRIDGE, at: [2418, 9680, 0], loc: [Upper.LOC.FLAT_ROCK, [2418, 9681]] },
  "the pipe's box": { stage: STAGE.BRIDGE, at: [2451, 9688, 0], loc: [Upper.LOC.PIPE, [2451, 9689]] },
};
for (const [name, open] of Object.entries(OPEN)) {
  test(`interruption: logging out with ${name} open saves the stage reached, and the next login starts it afresh`, async (t) => {
    const start = async (f) => {
      if (open.npc) await H.talk(f, H.spawn(f, ...open.npc));
      else await H.objectOption(f, ...open.loc);
      for (let i = 0; i < 6 && !H.shown(f); i++) H.tick(f);
      return H.shown(f)?.text;
    };
    for (const lines of [0, 1, 3]) {
      const f = player(t, open);
      QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "biohazard").setStage(f.player, 16);
      for (const skill of [core.Skill.RANGED, core.Skill.AGILITY, core.Skill.THIEVING]) f.player.getSkillManager().setMaxLevels(skill, 60).setCurrentLevel(skill, 60, false);
      const first = await start(f);
      assert.ok(first, "it is up");
      for (let i = 0; i < lines && H.shown(f)?.who !== "menu" && H.shown(f); i++) await H.continueLine(f);
      if (!H.shown(f)) continue; // answered to its end
      H.ticks(f, 1);
      const had = [stage(f), Number(f.player.getAttribute(BITS_ATTRIBUTE)) | 0], said = f.messages.length;
      const g = relog(t, f);
      H.ticks(g, 4);
      assert.deepEqual([stage(g), Number(g.player.getAttribute(BITS_ATTRIBUTE)) | 0], had, `${lines} lines in`);
      assert.equal(stage(f), had[0], "nothing runs on for the player who left");
      assert.equal(f.messages.length, said);
      assert.equal(H.shown(g), null, "nothing is up after the login");
      assert.equal(g.player.getMovementQueue().isMovementBlocked?.() ?? false, false);
      assert.deepEqual(xy(g), open.at);
      if (had[0] === open.stage) assert.equal(await start(g), first, "and it opens as before");
    }
  });
}

/** Loc ids on a tile of the shared world. */
const locsAt = (x, y, z = 0) => (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z)) ?? []).map((o) => o.getId());

test("interruption: a logout mid-picklock puts the cell gate back for everyone (world clock)", async (t) => {
  const f = player(t, { stage: STAGE.WELL, at: [2393, 9656, 0] });
  const other = player(t, { stage: STAGE.WELL, at: [2400, 9660, 0] });
  await H.objectOption(f, 3266, [2393, 9656]);
  H.ticks(f, 1);
  f.player.onLogout();
  f.player.setRegistered?.(false);
  H.ticks(other, 10);
  assert.ok(!locsAt(2393, 9656).includes(38848), `no invisible wall left: ${locsAt(2393, 9656)}`);
  assert.ok(!locsAt(2393, 9657).includes(3269), `no open gate left: ${locsAt(2393, 9657)}`);
  assert.ok(locsAt(2393, 9656).includes(3266), "the locked gate is back");
});

test("interruption: a logout mid-dig puts the loose mud back for everyone (world clock)", async (t) => {
  const f = player(t, { stage: STAGE.WELL, at: [2393, 9651, 0], items: [ITEM.SPADE] });
  const other = player(t, { stage: STAGE.WELL, at: [2400, 9660, 0] });
  await use(f, ITEM.SPADE, 3216, [2393, 9650]);
  H.ticks(f, 2);
  f.player.onLogout();
  f.player.setRegistered?.(false);
  H.ticks(other, 10);
  assert.ok(locsAt(2393, 9650).includes(3216), `the mud is back: ${locsAt(2393, 9650)}`);
});

test("interruption: a double click on Kardia's chest gives its contents once", async (t) => {
  const f = player(t, { stage: STAGE.NILOOF, bits: 1 << BIT.GAVECAT, at: [2157, 4565, 1] });
  await f.connection.dispatch([{ type: "object_option", id: LOC.WITCH_CHEST, x: 2157, y: 4564, clickType: 1 }]);
  await f.connection.dispatch([{ type: "object_option", id: LOC.WITCH_CHEST, x: 2157, y: 4564, clickType: 1 }]);
  H.ticks(f, 1);
  await f.connection.dispatch([{ type: "object_option", id: LOC.WITCH_CHEST, x: 2157, y: 4564, clickType: 1 }]);
  H.ticks(f, 4);
  for (const id of [ITEM.DOLL, ITEM.OLD_JOURNAL, ITEM.SUPER_ATTACK_3, ITEM.RESTORE_3]) assert.equal(count(f, id), 1, String(id));
});

test("interruption: a double click on the altar throws the doll once and ends once", async (t) => {
  const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL] });
  await use(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  await use(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 18);
  assert.equal(count(f, ITEM.STAFF), 1);
  assert.equal(stage(f), STAGE.DOLL);
});

// ---- gating ---------------------------------------------------------------------------------------------------------

test("gating: after the quest the doll, the chest and the paladins' badges are done with", async (t) => {
  const f = player(t, { stage: STAGE.COMPLETE, bits: ALL_ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL] });
  await H.useOnObject(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  H.ticks(f, 2);
  assert.ok(texts(f).includes("Iban is already dead..."));
  assert.equal(count(f, ITEM.DOLL), 1);
  assert.equal(count(f, ITEM.STAFF), 0);

  for (const now of [STAGE.NOT_STARTED, STAGE.KOFTIK, STAGE.LAIR, STAGE.COMPLETE]) {
    const g = player(t, { stage: now });
    const drops = [{ itemId: 526, amount: 1 }];
    H.PM.emitCustomEvent("npc-drops:roll", { player: g.player, npc: null, npcId: 9210, drops });
    assert.ok(!drops.some((drop) => ITEM.BADGES.includes(drop.itemId)), `no badge at stage ${now}`);
  }
  const g = player(t, { stage: STAGE.WELL });
  const drops = [];
  H.PM.emitCustomEvent("npc-drops:roll", { player: g.player, npc: null, npcId: 9210, drops });
  assert.deepEqual(drops.map((drop) => drop.itemId), [ITEM.BADGES[0]]);
});

test("gating: the boulder does not move before the well or after it fell", async (t) => {
  for (const now of [STAGE.BRIDGE, STAGE.BOULDER]) {
    const f = player(t, { stage: now, at: [2397, 9594, 0], items: [ITEM.RAILING] });
    const rock = H.spawn(f, 4543, [2396, 9595, 0]);
    await f.connection.dispatch([{ type: "npc_option", index: rock.getIndex(), clickType: 1 }]);
    H.ticks(f, 12);
    assert.equal(stage(f), now);
    assert.deepEqual(xy(f), [2397, 9594, 0]);
  }
});

// ---- item-loss ------------------------------------------------------------------------------------------------------

test("item-loss: the staff with a full pack lands at the player's feet in the cave", async (t) => {
  const fill = Array.from({ length: 27 }, () => 1511);
  const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL, ...fill] });
  await H.useOnObject(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
  // The doll leaves the pack at the throw, so its slot is free for the staff.
  H.ticks(f, 16);
  assert.equal(stage(f), STAGE.DOLL);
  assert.equal(count(f, ITEM.STAFF), 1);
});

test("item-loss: the cat is refused with a full pack and while one is already carried", async (t) => {
  const fill = Array.from({ length: 28 }, () => 1511);
  const full = player(t, { stage: STAGE.NILOOF, at: [2140, 4650, 1], items: fill });
  const cat = H.spawn(full, 9215, [2141, 4650, 1]);
  await full.connection.dispatch([{ type: "npc_option", index: cat.getIndex(), clickType: 1 }]);
  H.ticks(full, 3);
  assert.equal(H.shown(full)?.text, "You don't have enough inventory space to hold the cat.");
  assert.notEqual(cat.isVisible?.(), false, "the cat stays for someone with room");

  const holding = player(t, { stage: STAGE.NILOOF, at: [2140, 4650, 1], items: [ITEM.CAT] });
  await holding.connection.dispatch([{ type: "npc_option", index: cat.getIndex(), clickType: 1 }]);
  H.ticks(holding, 3);
  assert.equal(count(holding, ITEM.CAT), 1);
  assert.match(H.shown(holding)?.text ?? "", /plain cruel/);
});

test("a cancelled shutdown releases the crossing without taking a later movement hold", async (t) => {
  const f = await doors(t), queue = f.player.getMovementQueue();
  queue.setBlockMovement(true);
  H.PM.emitServerShutdown({ timestamp: Date.now() });
  assert.equal(stage(f), STAGE.BOULDER);
  assert.ok(queue.isMovementBlocked());
  assert.ok(!obstacle(f));
  queue.setBlockMovement(false);
  H.ticks(f, 10);
  assert.equal(stage(f), STAGE.BOULDER);
  assert.equal(f.player.getPacketSender().getVarbit(12393), 0);
});

test("malformed saved bit fields cannot grant the four doll elements", (t) => {
  for (const bits of [[ALL_ELEMENTS], { toString: null }, "", " 15 ", "+15", "-1", "15.5", "0xf", "15e0", "4294967296", ALL_ELEMENTS + 0.5, ALL_ELEMENTS + 2 ** 32]) {
    const f = player(t, { stage: STAGE.TEMPLE, bits });
    H.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(f.player.getPacketSender().getVarbit(12393) || 0, 0);
    assert.equal(f.player.getPacketSender().getVarp(162) & ALL_ELEMENTS, 0);
  }
});

for (const exit of ["queued removal", "shutdown"]) {
  for (const moved of [false, true]) test("a thrown doll settles once on " + exit + (moved ? " after relocation" : ""), async (t) => {
    const f = player(t, { stage: STAGE.TEMPLE, bits: ALL_ELEMENTS, at: [2138, 4647, 1], items: [ITEM.DOLL] });
    await use(f, ITEM.DOLL, LOC.ALTAR, [2136, 4647]);
    H.ticks(f, 3);
    assert.equal(count(f, ITEM.DOLL), 0);
    if (moved) exits.LEAVE["moved away"](f);
    const g = await savedCrossing(t, f, exit);
    assert.equal(stage(g), STAGE.DOLL);
    assert.equal(count(g, ITEM.STAFF), 1);
    assert.deepEqual(xy(g), moved ? exits.LUMBRIDGE : [2482, 9607, 0]);
    if (exit === "shutdown") {
      H.ticks(f, 20);
      assert.equal(count(f, ITEM.STAFF), 1);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      assert.deepEqual(xy(f), xy(g));
    }
  });
}

test("decimal saves preserve current quest bits on login", (t) => {
  for (const bits of ["15", "00015", String(ALL_ELEMENTS), "4294967295", -1, -2147483648]) {
    const f = player(t, { bits });
    H.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
    assert.equal(f.player.getPacketSender().getVarp(162) | 0, Number(bits) | 0);
  }
});

test("decimal saves migrate zero schema and legacy bits once", (t) => {
  for (const schema of ["0", 0]) {
    const f = player(t, { stage: 2 });
    f.player.setAttribute(SCHEMA_ATTRIBUTE, schema);
    f.player.setAttribute(LEGACY_BITS_ATTRIBUTE, "00015");
    const expected = migrateLegacy(2, 15);
    for (let i = 0; i < 2; i++) {
      H.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
      assert.equal(f.player.getAttribute(SCHEMA_ATTRIBUTE), 1);
      assert.equal(stage(f), expected.stage);
      assert.equal(f.player.getPacketSender().getVarp(162), expected.bits);
    }
  }
});
