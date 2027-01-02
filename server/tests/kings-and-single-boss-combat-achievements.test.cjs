// Run after `yarn build`: node --test tests/kings-and-single-boss-combat-achievements.test.cjs
// The Dagannoth Kings' fight tasks and the single tasks of the lizardman shamans, Bryophyta, Obor, the Deranged
// archaeologist, the King Black Dragon, the Corporeal Beast, demonic gorillas, greater demons, the Thermonuclear smoke
// devil and the undead thralls, each earned and each missed. Real engine: every plugin loaded, real logins through ClientConnection,
// the bosses' own spawns and attacks, the players' real swings, throws and casts, and World.process for every tick, so
// a hit, a freeze or a death reaches a task only as it does in the game. Only the socket is fake, and a boss's
// hitpoints are lowered so that the next hit is the last.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");

const RUN = Math.random().toString(36).slice(2, 6);
const names = [];
let core;
let Items;

before(async function loadWorld() {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.getCoreApi().RegionManager.init();
  new NpcDefinitionLoader().load();
  new NpcSpawnDefinitionLoader().load();
  PM.emitServerStartup({});
});
before(function bind() {
  core = PM.getCoreApi();
  Items = core.ItemIdentifiers;
  const probe = PM.createApi("kings-test");
  // Who has hurt each player, and what each has struck at.
  probe.onCustomEvent("combat:damage-applied", ({ target, hit }) => {
    if (target.hurtBy && hit.getHealthLost() > 0) target.hurtBy.push(hit.getSource());
  });
  probe.onPlayerDealtDamage(({ player, target }) => player.struckAt?.push(target));
});
after(async () => {
  for (const player of [...World.getPlayers()]) if (names.includes(player.getUsername())) World.getPlayers().remove(player);
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  await persistence.flush();
  for (const name of names) await persistence.delete(name).catch(() => {});
  PM.emitServerShutdown({});
});

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** Enters the world on the saved character (a new one the first time), maxed for combat. */
function login(t, tile, name = `ca${RUN}${names.length}`) {
  if (!names.includes(name)) names.push(name);
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  player.setAutoRetaliate(false);
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "PRAYER", "HITPOINTS", "SLAYER"]) {
    player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  }
  const sender = player.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  player.said = [];
  player.hurtBy = [];
  player.struckAt = [];
  sender.sendMessage = (text) => { player.said.push(text); return send(text); };
  t.after(() => { if (World.getPlayerByName(name) === player) World.getPlayers().remove(player); });
  // Past Tutorial Island, whose first screen a new character would be left in.
  PM.emitCustomEvent("account:skip-onboarding", { player });
  if (tile) player.moveTo(new core.Location(...tile));
  tick(2);
  return player;
}

/** World ticks; the players named live through them. */
function tick(n = 1, ...alive) {
  for (let i = 0; i < n; i++) {
    for (const player of alive) player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    World.process();
  }
}

const at = (mobile) => `${mobile.getLocation().getX()},${mobile.getLocation().getY()}`;
/** For a failure: a player's place, last lines and the monsters around them. */
const where = (player) => JSON.stringify({
  at: at(player), said: player.said?.slice(-4),
  near: [...player.getLocalNpcs()].filter((npc) => npc.getMaxHitpoints() > 100).slice(0, 8)
    .map((npc) => `${npc.getId()}@${at(npc)} hp${npc.getHitpoints()}${npc.getCombat().getTarget() === player ? " on them" : ""}`),
});

function until(done, what, limit, ...alive) {
  for (let i = 0; i < limit; i++) {
    if (done()) return;
    tick(1, ...alive);
  }
  assert.ok(done(), `${what} within ${limit} ticks; ${alive.map(where)}`);
}

/** Takes up a weapon, with its styles and special attack. */
function wield(player, id, amount = 1) {
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, amount));
  core.WeaponInterfaceManager.assign(player);
  core.BonusManager.update(player);
}

function carry(player, ...items) {
  for (const [id, amount] of items) player.getInventory().adds(id, amount);
}

function special(player) {
  player.setSpecialPercentage(100);
  if (!player.isSpecialActivated()) core.CombatSpecial.activate(player);
}

function done(player, task) {
  const request = { player, task, done: false };
  PM.emitCustomEvent("combat-achievements:has-task", request);
  return request.done === true;
}

/** The living monster of this id nearest a tile. */
function npcAt(id, x, y, radius = 24) {
  const far = (npc) => Math.max(Math.abs(npc.getLocation().getX() - x), Math.abs(npc.getLocation().getY() - y));
  return [...World.getNpcs()].filter((npc) => npc?.getId?.() === id && npc.isRegistered() && npc.getHitpoints() > 0 && far(npc) <= radius)
    .sort((a, b) => far(a) - far(b))[0];
}

/** Attacks until the monster's hitpoints are gone, its Defence drained and its hitpoints kept at 1; `each` runs before every tick. */
function strikeDown(player, npc, { each = () => {}, attack = () => player.getCombat().attack(npc) } = {}) {
  until(() => {
    if (npc.getHitpoints() <= 0) return true;
    npc.setDefenceLevel(0);
    npc.setHitpoints(1);
    each();
    if (player.getCombat().getTarget() !== npc) attack();
    return false;
  }, "a killing hit", 150, player);
}

const gone = (npc, ...alive) => until(() => !npc.isRegistered(), "its death", 40, ...alive);

function kill(player, npc, options) {
  strikeDown(player, npc, options);
  gone(npc, player);
}

// ------------------------------------------------------------------ The Dagannoth Kings

const SUPREME = 2265;
const PRIME = 2266;
const REX = 2267;
const LAIR = [2910, 4447, 0];

/** The three Kings of the public lair, back from their last deaths and unhurt, and a player they are all attacking. */
function kings(t) {
  const find = (id) => npcAt(id, LAIR[0], LAIR[1]);
  const player = login(t, LAIR);
  until(() => [SUPREME, PRIME, REX].every(find), "the Kings' return", 200, player);
  const all = { supreme: find(SUPREME), prime: find(PRIME), rex: find(REX) };
  // As they stand at their spawns, whatever the last fight left them doing.
  for (const king of Object.values(all)) {
    king.getCombat().reset();
    king.getTimers().cancel(core.TimerKey.FREEZE);
    king.getMovementQueue().setBlockMovement(false); // held by `chainhit`
    king.setHitpoints(king.getMaxHitpoints());
    king.moveTo(king.getSpawnPosition().clone());
  }
  const struck = new Set();
  const probe = PM.createApi("kings-test");
  // Spinolyps hit the player here too.
  probe.onCombatHitResolved(({ attacker, target }) => { if (target === player && Object.values(all).includes(attacker)) struck.add(attacker); });
  until(() => {
    for (const king of Object.values(all)) if (king.getCombat().getTarget() !== player) king.getCombat().attack(player);
    return struck.size === 3;
  }, "all three attacking", 60, player);
  return { player, ...all };
}

test("Kings: each of the three killed while the other two attack the player", (t) => {
  for (const [name, task] of [["supreme", "Death to the Archer King"], ["rex", "Death to the Warrior King"], ["prime", "Death to the Seer King"]]) {
    const fight = kings(t);
    wield(fight.player, Items.ABYSSAL_WHIP);
    kill(fight.player, fight[name]);
    assert.equal(done(fight.player, task), true, task);
    // The next to die has only one King left with it.
    const next = name === "supreme" ? "rex" : "supreme";
    kill(fight.player, fight[next]);
    assert.equal(done(fight.player, next === "rex" ? "Death to the Warrior King" : "Death to the Archer King"), false, `${next} died after ${name}`);
    World.getPlayers().remove(fight.player);
  }
});

test("Kings: a King who is fighting somebody else doesn't count", (t) => {
  const { player, supreme, rex } = kings(t);
  const other = login(t, [2914, 4445, 0]);
  until(() => {
    if (rex.getCombat().getTarget() !== other) rex.getCombat().attack(other);
    return rex.getLocation().getDistance(other.getLocation()) <= 3;
  }, "Rex on the other player", 40, player, other);
  wield(player, Items.ABYSSAL_WHIP);
  tick(10, player, other);
  kill(player, supreme, { each: () => { if (rex.getCombat().getTarget() !== other) rex.getCombat().attack(other); } });
  assert.equal(done(player, "Death to the Archer King"), false);
});

/** Casts at the monster, its Magic drained so that few miss, from the player's own runes, on the spell's book. */
function cast(player, npc, name) {
  npc.setCurrentLevels(core.Skill.MAGIC, 0);
  const spell = core.CombatSpells[name].getSpell();
  player.setSpellbook(spell.getSpellbook());
  for (const rune of spell.itemsRequired(player)) if (!player.getInventory().contains(rune)) player.getInventory().adds(rune.getId(), 1000);
  player.getCombat().castSpellOn(npc, spell);
}

const held = (npc) => npc.getTimers().has(core.TimerKey.FREEZE);

/** Casts until it takes hold, the monster kept unhurt. */
function freeze(player, npc, name = "ICE_BARRAGE") {
  until(() => {
    if (held(npc)) return true;
    npc.setHitpoints(npc.getMaxHitpoints());
    if (player.getCombat().getTarget() !== npc) cast(player, npc, name);
    return false;
  }, `${name} taking hold`, 80, player);
  player.getCombat().reset();
}

/** Zamorak godsword specials until one holds it, the monster kept unhurt and its Defence at 0. */
function iceCleave(player, npc) {
  wield(player, Items.ZAMORAK_GODSWORD);
  until(() => {
    if (held(npc)) return true;
    npc.setHitpoints(npc.getMaxHitpoints());
    npc.setDefenceLevel(0);
    special(player);
    if (player.getCombat().getTarget() !== npc) player.getCombat().attack(npc);
    return false;
  }, "Ice Cleave", 80, player);
  player.getCombat().reset();
}

test("A Frozen King: Rex killed while a spell holds him", (t) => {
  for (const spell of ["ICE_BARRAGE", "ENTANGLE"]) {
    const { player, rex } = kings(t);
    freeze(player, rex, spell);
    wield(player, Items.ABYSSAL_WHIP);
    strikeDown(player, rex);
    // The freeze is over before his death is.
    rex.getTimers().cancel(core.TimerKey.FREEZE);
    gone(rex, player);
    assert.equal(done(player, "A Frozen King"), true, spell);
    World.getPlayers().remove(player);
  }
});

test("A Frozen King: not while he is free, nor held by a Zamorak godsword", (t) => {
  const free = kings(t);
  wield(free.player, Items.ABYSSAL_WHIP);
  kill(free.player, free.rex);
  assert.equal(done(free.player, "A Frozen King"), false, "never held");
  World.getPlayers().remove(free.player);

  const thawed = kings(t);
  freeze(thawed.player, thawed.rex);
  wield(thawed.player, Items.ABYSSAL_WHIP);
  until(() => !held(thawed.rex), "the thaw", 60, thawed.player);
  kill(thawed.player, thawed.rex);
  assert.equal(done(thawed.player, "A Frozen King"), false, "free again when he died");
  World.getPlayers().remove(thawed.player);

  const { player, rex } = kings(t);
  iceCleave(player, rex);
  strikeDown(player, rex, { attack: () => cast(player, rex, "FIRE_BLAST") });
  assert.ok(held(rex), "still held as he died");
  gone(rex, player);
  assert.equal(done(player, "A Frozen King"), false, "a Zamorak godsword's freeze");
});

const EAST = [2916, 4449, 0];

/** Rex between the player and Prime, who is within the axe's bounce of him (three tiles of his south-west tile) while Supreme is not. */
function chainhit(t) {
  const fight = kings(t);
  const { player, rex, prime, supreme } = fight;
  player.moveTo(new core.Location(...EAST));
  for (const king of [prime, supreme]) king.moveTo(king.getSpawnPosition().clone());
  rex.moveTo(new core.Location(2913, 4448, 0));
  // Held there: a step by one of them can take Prime out of the axe's reach, or bring Supreme into it.
  for (const king of [rex, prime, supreme]) king.getMovementQueue().setBlockMovement(true);
  tick(1, player);
  // Their Defence drained, as a player's hammer or godsword would, so that the axe hits them.
  for (const king of [rex, prime]) king.setDefenceLevel(0);
  wield(player, Items.RUNE_THROWNAXE, 1000);
  return fight;
}

/** Specials thrown at Rex until one that bounces off him kills Prime. */
function bounceToDeath(player, rex, prime) {
  player.getCombat().attack(rex);
  until(() => {
    if (prime.getHitpoints() <= 0) return true;
    prime.setHitpoints(1);
    rex.setHitpoints(rex.getMaxHitpoints());
    special(player);
    return false;
  }, "the bounce", 200, player);
}

test("From One King to Another: Prime killed by a rune thrownaxe's special attack off Rex", (t) => {
  const { player, rex, prime } = chainhit(t);
  bounceToDeath(player, rex, prime);
  player.getCombat().reset();
  gone(prime, player);
  assert.equal(done(player, "From One King to Another"), true);
});

/** The axe's special hurts a poisoned Prime off Rex; his poison takes his last hitpoint some ticks later. */
function bounceThenPoison(player, rex, prime, meanwhile = () => {}) {
  prime.setHitpoints(prime.getMaxHitpoints());
  player.getCombat().attack(rex);
  until(() => {
    if (prime.getHitpoints() < prime.getMaxHitpoints()) return true;
    rex.setHitpoints(rex.getMaxHitpoints());
    special(player);
    return false;
  }, "the bounce", 200, player);
  player.getCombat().reset();
  player.setSpecialActivated(false); // or the next axe would be another special
  prime.setHitpoints(1);
  assert.equal(core.CombatFactory.poisonEntity(prime, 30), true, "poisoned");
  meanwhile();
  until(() => prime.getHitpoints() <= 0, "his poison", 40, player);
  assert.equal(prime.getCombat().getHitQueue().getLastAppliedHit().getHitmask(), core.HitMask.GREEN, "killed by poison");
}

test("From One King to Another: poison may take what the bounce leaves, if nothing is thrown after it", (t) => {
  const { player, rex, prime } = chainhit(t);
  bounceThenPoison(player, rex, prime);
  gone(prime, player);
  assert.equal(done(player, "From One King to Another"), true);
  World.getPlayers().remove(player);

  const again = chainhit(t);
  bounceThenPoison(again.player, again.rex, again.prime, () => {
    const attacks = again.player.struckAt = [];
    again.rex.setHitpoints(again.rex.getMaxHitpoints());
    again.player.getCombat().attack(again.rex);
    until(() => attacks.length > 0, "another axe", 20, again.player);
    again.player.getCombat().reset();
    assert.deepEqual([...new Set(attacks)], [again.rex], "at Rex alone, with no special");
  });
  gone(again.prime, again.player);
  assert.equal(done(again.player, "From One King to Another"), false, "another axe thrown before the poison");
});

test("From One King to Another: not straight at Prime, nor with another attack before he is gone", (t) => {
  const direct = chainhit(t);
  kill(direct.player, direct.prime, { each: () => special(direct.player) });
  assert.equal(done(direct.player, "From One King to Another"), false, "thrown at Prime");
  World.getPlayers().remove(direct.player);

  const { player, rex, prime } = chainhit(t);
  bounceToDeath(player, rex, prime);
  let attacks = 0;
  PM.createApi("kings-test").onPlayerDealtDamage((event) => { if (event.player === player) attacks++; });
  gone(prime, player);
  assert.ok(attacks > 0, "attacked again before his death ended");
  assert.equal(done(player, "From One King to Another"), false, "attacked again");
});

// ------------------------------------------------------------------ Obor and Bryophyta

const GiantLair = require("../plugins/bosses/giantlairs/Lair.GiantLairs");
const GiantCommon = require("../plugins/bosses/giantlairs/Common.GiantLairs");
const Bryophyta = require("../plugins/bosses/giantlairs/Bryophyta.GiantLairs");
const Obor = require("../plugins/bosses/giantlairs/Obor.GiantLairs");

/** The player on a free tile straight beside the monster. */
function stepBeside(player, npc) {
  const size = npc.getSize();
  const [x, y] = [npc.getLocation().getX(), npc.getLocation().getY()];
  const free = [];
  for (let i = 0; i < size; i++) free.push([x + size, y + i], [x - 1, y + i], [x + i, y + size], [x + i, y - 1]);
  const tile = free.map(([tx, ty]) => new core.Location(tx, ty, npc.getLocation().getZ()))
    .find((place) => !core.RegionManager.blocked(place, npc.getPrivateArea()));
  player.moveTo(tile);
}

/** Monsters a tile wide, each on its own side of the player. */
function gather(player, npcs) {
  const { x, y } = { x: player.getLocation().getX(), y: player.getLocation().getY() };
  const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => new core.Location(x + dx, y + dy, 0))
    .filter((tile) => !core.RegionManager.blocked(tile, player.getPrivateArea()));
  npcs.forEach((npc, index) => npc.moveTo(free[index]));
  tick(2, player);
}

/** A player through the lair's gate, with its boss. */
function giantLair(t, slug) {
  const lair = GiantCommon.lairs.find((entry) => entry.slug === slug);
  const player = login(t, [lair.outside.x, lair.outside.y, 0]);
  GiantLair.enter(player, lair, true);
  until(() => GiantLair.sessionOf(player)?.boss?.isRegistered(), "the lair", 10, player);
  tick(2, player);
  const { boss } = GiantLair.sessionOf(player);
  stepBeside(player, boss);
  return { player, boss };
}

/** A boss that is kept from attacking, so the test chooses what hits the player. */
const pause = (npc) => npc.getCombat().setAttackDelay(1000);

test("Sleeping Giant: Obor killed while a spell holds him, and not while a Zamorak godsword does", (t) => {
  const bySpell = giantLair(t, "obor");
  freeze(bySpell.player, bySpell.boss);
  kill(bySpell.player, bySpell.boss, { attack: () => cast(bySpell.player, bySpell.boss, "FIRE_BLAST") });
  assert.equal(done(bySpell.player, "Sleeping Giant"), true);

  const { player, boss } = giantLair(t, "obor");
  iceCleave(player, boss);
  strikeDown(player, boss, { attack: () => cast(player, boss, "FIRE_BLAST") });
  assert.ok(held(boss), "still held as he died");
  gone(boss, player);
  assert.equal(done(player, "Sleeping Giant"), false);
});

/** Obor beside the player where his knockback sends them `tiles` squares. */
function cornered(t, tiles) {
  const { player, boss } = giantLair(t, "obor");
  const { minX, maxX, minY, maxY } = GiantLair.sessionOf(player).lair.area;
  const area = player.getPrivateArea();
  const free = (x, y) => !core.RegionManager.blocked(new core.Location(x, y, 0), area);
  for (let x = minX + 1; x < maxX - 3; x++) {
    for (let y = minY + 1; y < maxY - 1; y++) {
      if (!free(x, y) || !free(x + 1, y) || !free(x, y + 1) || !free(x + 1, y + 1) || !free(x + 2, y)) continue;
      boss.moveTo(new core.Location(x, y, 0));
      player.moveTo(new core.Location(x + 2, y, 0));
      if (Obor.knockbackPath(boss, player).moved === tiles && Obor.inReach(boss, player)) return { player, boss };
    }
  }
  throw new Error(`nowhere in the lair to be pushed ${tiles}`);
}

/** Lets him swing until his knockback has thrown the player. */
function knockedBack(player, boss) {
  const from = at(player);
  until(() => {
    boss.setHitpoints(boss.getMaxHitpoints());
    if (boss.getCombat().getTarget() !== player) boss.getCombat().attack(player);
    return at(player) !== from;
  }, "his knockback", 400, player);
  pause(boss);
  tick(3, player);
}

test("Back to the Wall: pushed one square by Obor, but not five", (t) => {
  const byOne = cornered(t, 1);
  knockedBack(byOne.player, byOne.boss);
  wield(byOne.player, Items.ABYSSAL_WHIP);
  kill(byOne.player, byOne.boss);
  assert.equal(done(byOne.player, "Back to the Wall"), true, "one square");

  const byFive = cornered(t, 5);
  knockedBack(byFive.player, byFive.boss);
  wield(byFive.player, Items.ABYSSAL_WHIP);
  kill(byFive.player, byFive.boss);
  assert.equal(done(byFive.player, "Back to the Wall"), false, "five squares");
});

test("Quick Cutter: three growthlings within three seconds, on a later try in the same fight", (t) => {
  const { player, boss } = giantLair(t, "bryophyta");
  pause(boss);
  player.moveTo(new core.Location(boss.getLocation().getX() - 2, boss.getLocation().getY() + 5, 0));
  wield(player, Items.RUNE_AXE);
  boss.setHitpoints(Math.floor(boss.getMaxHitpoints() / 2));
  const growthlings = () => {
    let live = [];
    until(() => {
      Bryophyta.maybeSummon(boss, player);
      live = [...Bryophyta.liveGrowthlings(GiantLair.sessionOf(player))];
      return live.length === 3 && live.every((npc) => npc.isRegistered());
    }, "her growthlings", 300, player);
    gather(player, live);
    return live;
  };
  const prune = (npc) => {
    until(() => {
      if (npc.getHitpoints() <= 0) return true;
      if (player.getCombat().getTarget() !== npc) player.getCombat().attack(npc);
      return false;
    }, "a prune", 20, player);
    return World.getProcessCycle();
  };

  const slow = growthlings();
  const first = prune(slow[0]);
  prune(slow[1]);
  until(() => World.getProcessCycle() - first >= 6, "too long", 10, player);
  prune(slow[2]);
  assert.equal(done(player, "Quick Cutter"), false, "over three seconds");

  const quick = growthlings();
  const begun = prune(quick[0]);
  prune(quick[1]);
  assert.equal(done(player, "Quick Cutter"), false, "two of them");
  const ended = prune(quick[2]);
  assert.ok(ended - begun <= 5, `three in ${ended - begun} ticks`);
  assert.equal(done(player, "Quick Cutter"), true, "as the third falls, while she lives");
  assert.ok(boss.getHitpoints() > 0);
});

// ------------------------------------------------------------------ The King Black Dragon's private lair

const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

/** Pays at the lever and pulls it. */
function rentLair(player) {
  player.moveTo(new core.Location(3067, 10253, 0));
  player.getInventory().adds(Items.COINS, 50_000);
  tick(2, player);
  new ObjectActionPacketListener().executeAction(player, 1816, 3067, 10253, 5);
  until(() => core.MultiChatboxPrompt.getPending(player), "the prompt", 10, player);
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1, action: 1 });
  until(() => player.getPrivateArea()?.isKbdInstance === true, "the private lair", 12, player);
}

/** Kills him that many times, as he comes back. */
function killDragon(player, times) {
  const lair = player.getPrivateArea();
  for (let i = 0; i < times; i++) {
    if (!lair.boss) lair.spawnBoss();
    until(() => lair.boss?.isRegistered(), "his return", 5, player);
    pause(lair.boss);
    player.moveTo(new core.Location(2268, 4697, 0));
    kill(player, lair.boss);
  }
}

test("Who Is the King Now?: ten kills in one rented lair, counted again after leaving it", (t) => {
  const player = login(t, [3067, 10253, 0]);
  wield(player, Items.ABYSSAL_WHIP);
  rentLair(player);
  killDragon(player, 1);
  player.moveTo(new core.Location(3222, 3218, 0));
  tick(2, player);
  rentLair(player);
  killDragon(player, 9);
  assert.equal(done(player, "Who Is the King Now?"), false, "ten kills over two lairs, nine of them in this one");
  killDragon(player, 1);
  assert.equal(done(player, "Who Is the King Now?"), true, "ten in this one");
});

/** The dragon of a rented lair, hurt by the player and standing still; nothing but the test harms it from here. */
function hurtDragon(t) {
  const player = login(t, [3067, 10253, 0]);
  wield(player, Items.ABYSSAL_WHIP);
  rentLair(player);
  const lair = player.getPrivateArea();
  if (!lair.boss) lair.spawnBoss();
  until(() => lair.boss?.isRegistered(), "his return", 5, player);
  const dragon = lair.boss;
  pause(dragon);
  player.moveTo(new core.Location(2268, 4697, 0));
  const full = dragon.getMaxHitpoints();
  until(() => {
    if (dragon.getHitpoints() < full) return true;
    dragon.setDefenceLevel(0);
    if (player.getCombat().getTarget() !== dragon) player.getCombat().attack(dragon);
    return false;
  }, "a hit on him", 150, player);
  player.getCombat().reset();
  tick(6, player);
  return { player, dragon };
}
const poison = (npc, damage) => npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.GREEN)]);
const pray = (player, on) => core.PrayerHandler[on ? "activatePrayerPrayerId" : "deactivatePrayer"](player, core.PrayerHandler.PROTECT_FROM_MELEE);

test("Claw Clipper: poison takes his last hitpoints, with Protect from Melee on or off at that moment", (t) => {
  for (const praying of [true, false]) {
    const { player, dragon } = hurtDragon(t);
    if (praying) pray(player, true);
    dragon.setHitpoints(3);
    poison(dragon, 3);
    gone(dragon, player);
    assert.equal(done(player, "Claw Clipper"), praying);
  }
});

test("Claw Clipper: a lethal hit he outlived does not decide it, the hit that kills him does", (t) => {
  const { player, dragon } = hurtDragon(t);
  // The player's hit resolves as lethal with the prayer on, and he is healed before it lands.
  let healed = false;
  PM.createApi("kings-test").onCombatHitResolved(({ attacker, target, hit }) => {
    if (healed || attacker !== player || target !== dragon || hit.getTotalDamage() < 1) return;
    healed = true;
    dragon.setHitpoints(dragon.getMaxHitpoints());
  });
  pray(player, true);
  until(() => {
    if (healed) return true;
    dragon.setHitpoints(1);
    dragon.setDefenceLevel(0);
    if (player.getCombat().getTarget() !== dragon) player.getCombat().attack(dragon);
    return false;
  }, "a hit", 150, player);
  player.getCombat().reset();
  tick(3, player);
  assert.ok(dragon.getHitpoints() > 1, "he outlived it");
  pray(player, false);
  dragon.setHitpoints(3);
  poison(dragon, 3);
  gone(dragon, player);
  assert.equal(done(player, "Claw Clipper"), false);
});

test("the killing blow is the hit that took the last hitpoint: the player's own, or not theirs", (t) => {
  const Fights = require("../plugins/achievements/combatachievements/Fights.CombatAchievements");
  const blows = [];
  Fights.onKill("King Black Dragon", { "Hide Penetration": (fight) => { blows.push([fight.player, fight.killingBlow]); return false; } });
  const own = hurtDragon(t);
  kill(own.player, own.dragon);
  const other = hurtDragon(t);
  other.dragon.setHitpoints(3);
  poison(other.dragon, 3);
  gone(other.dragon, other.player);
  const noted = (player) => blows.filter(([who]) => who === player).map(([, blow]) => [blow.type, blow.weapon]);
  assert.deepEqual(noted(own.player), [["MELEE", Items.ABYSSAL_WHIP]]);
  assert.deepEqual(noted(other.player), [["", -1]]);
});

// ------------------------------------------------------------------ Lizardman shamans

const TEMPLE_SHAMAN = 8565;
const Spoiled = require("../plugins/achievements/combatachievements/Spoiled.CombatAchievements");
const SHAMAN_ATTACK = { RANGED: 0, ACID: 4, SUMMON: 6 };

/**
 * The player's levels against being hit: 1 while a test waits for a monster's attack to land, 99 after it.
 * Magic counts too, as most of the defence against Magic: at 99 the smoke devil lands about one shot in 25.
 */
function guard(player, level) {
  for (const skill of ["DEFENCE", "MAGIC"]) player.getSkillManager().setCurrentLevel(core.Skill[skill], level, false);
}

/** Has the monster attack the player until something hurts them, then stand still; gives what did. */
function hurt(npc, player) {
  player.hurtBy.length = 0;
  guard(player, 1);
  npc.getCombat().setAttackDelay(0);
  until(() => {
    if (npc.getCombat().getTarget() !== player) npc.getCombat().attack(player);
    return player.hurtBy.length > 0;
  }, "a hit on the player", 150, player);
  guard(player, 99);
  pause(npc);
  return player.hurtBy[0];
}

test("Shayzien Protector: a temple shaman whose spawns hurt the player, but not one that did itself", (t) => {
  const roll = core.Misc.randomInclusive;
  let attack = SHAMAN_ATTACK.SUMMON;
  t.mock.method(core.Misc, "randomInclusive", (low, high) => (low === 0 && (high === 6 || high === 7) ? attack : roll.call(core.Misc, low, high)));
  const shaman = () => {
    let npc;
    until(() => { npc = npcAt(TEMPLE_SHAMAN, 1292, 10096); return npc; }, "a shaman", 120);
    // The room is single-way: the others there leave the player to this one.
    for (const other of World.getNpcs()) if (other?.getId?.() === TEMPLE_SHAMAN) pause(other);
    return npc;
  };

  const bySpawns = login(t, [1290, 10094, 0]);
  const summoner = shaman();
  stepBeside(bySpawns, summoner);
  summoner.getCombat().attack(bySpawns);
  summoner.getCombat().setAttackDelay(0);
  until(() => summoner.__shamanSummonAt > World.getProcessCycle(), "a summons", 20, bySpawns);
  pause(summoner);
  until(() => bySpawns.hurtBy.length > 0, "an explosion", 20, bySpawns);
  assert.ok(!bySpawns.hurtBy.includes(summoner), "only the spawns' explosions");
  wield(bySpawns, Items.ABYSSAL_WHIP);
  kill(bySpawns, summoner);
  assert.equal(done(bySpawns, "Shayzien Protector"), true);

  for (const [name, style] of [["acid", SHAMAN_ATTACK.ACID], ["shot", SHAMAN_ATTACK.RANGED]]) {
    attack = style;
    const player = login(t, [1290, 10094, 0]);
    const npc = shaman();
    stepBeside(player, npc);
    assert.equal(hurt(npc, player), npc, name);
    wield(player, Items.ABYSSAL_WHIP);
    kill(player, npc);
    assert.equal(done(player, "Shayzien Protector"), false, name);
    World.getPlayers().remove(player);
  }
});

test("Shayzien Protector: acid still in the air as the shaman's killing hit lands doesn't count", (t) => {
  const roll = core.Misc.randomInclusive;
  t.mock.method(core.Misc, "randomInclusive", (low, high) => (low === 0 && (high === 6 || high === 7) ? SHAMAN_ATTACK.ACID : roll.call(core.Misc, low, high)));
  // Whoever these shamans hurt in the test before is forgotten first, and none attacks until told to.
  tick(Spoiled.FORGET_TICKS + 1);
  let npc;
  until(() => { npc = npcAt(TEMPLE_SHAMAN, 1292, 10096); return npc; }, "a shaman", 120);
  for (const other of World.getNpcs()) if (other?.getId?.() === TEMPLE_SHAMAN) pause(other);
  const player = login(t, [1290, 10094, 0]);
  stepBeside(player, npc);
  wield(player, Items.ABYSSAL_WHIP);
  tick(1, player);
  until(() => {
    npc.setDefenceLevel(0);
    npc.setHitpoints(npc.getMaxHitpoints());
    if (player.getCombat().getTarget() !== npc) player.getCombat().attack(npc);
    npc.getCombat().attack(player);
    npc.getCombat().setAttackDelay(0);
    until(() => npc.getCombat().getAttackDelay() > 0, "acid", 20, player);
    pause(npc);
    // It is in the air for three ticks: the whip's next blow, or else it is kept off the player for another try.
    npc.setHitpoints(1);
    player.getCombat().setAttackDelay(0);
    tick(1, player);
    if (npc.getHitpoints() <= 0) return true;
    player.getCombat().reset();
    npc.setHitpoints(npc.getMaxHitpoints());
    const beside = player.getLocation().clone();
    player.moveTo(new core.Location(1290, 10106, 0));
    tick(6, player);
    assert.equal(player.hurtBy.length, 0, "the acid missed");
    player.moveTo(beside);
    return false;
  }, "a killing hit before the acid lands", 20, player);
  assert.equal(player.hurtBy.length, 0);
  gone(npc, player);
  assert.ok(player.hurtBy.includes(npc), "burnt while it was dying");
  assert.equal(done(player, "Shayzien Protector"), true);
});

test("Shayzien Protector: not from a shaman outside the temple", (t) => {
  const player = login(t, [1424, 3714, 0]);
  const npc = npcAt(6766, 1424, 3718);
  pause(npc);
  stepBeside(player, npc);
  wield(player, Items.ABYSSAL_WHIP);
  kill(player, npc);
  assert.equal(player.hurtBy.length, 0);
  assert.equal(done(player, "Shayzien Protector"), false);
});

// ------------------------------------------------------------------ The Deranged archaeologist

const DERANGED = 7806;

/** Him, and a player four tiles away: too far for his staff. `special` says whether he throws his books. */
function archaeologist(t) {
  const player = login(t, [3683, 3702, 0]);
  let npc;
  until(() => { npc = npcAt(DERANGED, 3683, 3706); return npc; }, "his return", 120, player);
  pause(npc);
  const books = { special: false };
  const roll = core.Misc.getRandom;
  t.mock.method(core.Misc, "getRandom", (max) => (max === 2 ? (books.special ? 0 : 1) : roll.call(core.Misc, max)));
  return { player, npc, books };
}

/** Has him throw "Learn to Read!" at the player's tile. */
function learnToRead(npc, player, books) {
  books.special = true;
  npc.setAttribute("deranged-archaeologist:special-ready-cycle", 0);
  npc.getCombat().attack(player);
  npc.getCombat().setAttackDelay(0);
  until(() => Number(npc.getAttribute("deranged-archaeologist:special-ready-cycle")) > World.getProcessCycle(), "the books", 20, player);
  books.special = false;
  pause(npc);
}

test("I'd Rather Be Illiterate: hit by his ordinary book, with Learn to Read avoided", (t) => {
  const { player, npc, books } = archaeologist(t);
  learnToRead(npc, player, books);
  player.moveTo(new core.Location(3683, 3712, 0));
  tick(10, player);
  assert.equal(player.hurtBy.length, 0, "every book avoided");
  player.moveTo(new core.Location(3683, 3702, 0));
  assert.equal(hurt(npc, player), npc);
  wield(player, Items.ABYSSAL_WHIP);
  kill(player, npc);
  assert.equal(done(player, "I'd Rather Be Illiterate"), true);
});

test("I'd Rather Be Illiterate: not once a book of Learn to Read has hit someone else", (t) => {
  const { player, npc, books } = archaeologist(t);
  const other = login(t, [3683, 3702, 0]);
  player.moveTo(new core.Location(3683, 3712, 0));
  until(() => {
    if (other.hurtBy.length > 0) return true;
    learnToRead(npc, other, books);
    tick(10, player, other);
    return other.hurtBy.length > 0;
  }, "a book on the other player", 10, player, other);
  assert.equal(player.hurtBy.length, 0);
  wield(player, Items.ABYSSAL_WHIP);
  kill(player, npc);
  assert.equal(done(player, "I'd Rather Be Illiterate"), false);
});

// ------------------------------------------------------------------ The Corporeal Beast

const DarkCore = require("../plugins/bosses/corporealbeast/DarkCore.CorporealBeast");

/** The Beast, kept from attacking, and a player beside it. It takes half damage from most weapons: at its last hitpoint, none. */
function beast(t) {
  const player = login(t, [2990, 4381, 2]);
  let npc;
  until(() => { npc = npcAt(319, 2994, 4381); return npc; }, "the Beast's return", 120, player);
  pause(npc);
  stepBeside(player, npc);
  tick(1, player);
  return { player, npc };
}

test("Finding the Weak Spot: the Beast finished off by a halberd's special attack, not by its ordinary one after a special", (t) => {
  for (const finishedBySpecial of [true, false]) {
    const { player, npc } = beast(t);
    wield(player, Items.DRAGON_HALBERD);
    npc.setDefenceLevel(0);
    if (!finishedBySpecial) {
      const unhurt = npc.getHitpoints();
      until(() => {
        if (npc.getHitpoints() < unhurt) return true;
        special(player);
        if (player.getCombat().getTarget() !== npc) player.getCombat().attack(npc);
        return false;
      }, "a special attack's hit", 60, player);
      player.setSpecialActivated(false);
    }
    kill(player, npc, { each: () => finishedBySpecial && special(player) });
    assert.equal(done(player, "Finding the Weak Spot"), finishedBySpecial);
    assert.equal(done(player, "Hot on Your Feet"), true, "no core was ever out");
    World.getPlayers().remove(player);
  }
});

test("Hot on Your Feet: not once the dark core has fed on somebody", (t) => {
  const { player, npc } = beast(t);
  DarkCore.sendOut(npc);
  until(() => player.said.some((line) => line.startsWith("The dark core creature steals some life")), "a leech", 20, player);
  // Taken away again, or it would heal him between a swing and its hit.
  DarkCore.beastDied(npc);
  wield(player, Items.DRAGON_HALBERD);
  kill(player, npc);
  assert.equal(done(player, "Hot on Your Feet"), false);
});

test("Hot on Your Feet: not once the dark core has been killed, though it fed on nobody", (t) => {
  const { player, npc } = beast(t);
  const { npc: energyCore } = DarkCore.sendOut(npc);
  pause(npc);
  // Three places and a random next one: its flights between two take the same time each way, and it can be gone from every landing before a cast.
  const places = [new core.Location(2988, 4377, 2), new core.Location(2988, 4381, 2), new core.Location(2988, 4386, 2)];
  until(() => {
    if (energyCore.getHitpoints() <= 0) return true;
    energyCore.setHitpoints(1);
    const state = DarkCore.coreOf(npc);
    // Away from where it lands, and a spell at it while it stands there.
    const lands = new core.Location(state.target.x, state.target.y, 2);
    if (player.getLocation().getDistance(lands) <= 3) player.moveTo(core.Misc.randomElement(places.filter((place) => place.getDistance(lands) > 3)).clone());
    else if (state.landed && player.getCombat().getTarget() !== energyCore) cast(player, energyCore, "FIRE_BLAST");
    return false;
  }, "the core's death", 200, player);
  tick(2, player);
  assert.equal(DarkCore.coreOf(npc), null);
  assert.ok(!player.said.some((line) => line.startsWith("The dark core creature")), "never leeched");
  stepBeside(player, npc);
  wield(player, Items.DRAGON_HALBERD);
  kill(player, npc);
  assert.equal(done(player, "Hot on Your Feet"), false);
});

// ------------------------------------------------------------------ Demonic gorillas

const Gorillas = require("../plugins/npcs/demonicgorillas/State.DemonicGorillas");

test("Hitting Them Where It Hurts: a gorilla finished off by a demonbane weapon or spell", (t) => {
  for (const [name, finish, spell, earned] of [
    ["arclight", (player) => wield(player, Items.ARCLIGHT), null, true],
    ["whip, after an arclight's hit", (player) => wield(player, Items.ABYSSAL_WHIP), null, false],
    ["demonbane spell", null, "INFERIOR_DEMONBANE", true],
    ["another spell, an arclight in hand", null, "FIRE_BLAST", false],
  ]) {
    const player = login(t, [2090, 5660, 0]);
    // Its prayer would stop the style it protects against.
    const style = finish ? "melee" : "magic";
    const npc = [...World.getNpcs()].filter((entry) => entry?.isRegistered?.() && entry.getHitpoints() > 0
      && Gorillas.kindOf(entry.getId()) === "demonic" && Gorillas.protecting(entry) !== style)[0];
    pause(npc);
    stepBeside(player, npc);
    if (finish) {
      wield(player, Items.ARCLIGHT);
      const unhurt = npc.getHitpoints();
      until(() => {
        if (npc.getHitpoints() < unhurt) return true;
        if (player.getCombat().getTarget() !== npc) player.getCombat().attack(npc);
        return false;
      }, "an arclight's hit", 80, player);
      player.getCombat().reset();
      finish(player);
    } else if (!earned) wield(player, Items.ARCLIGHT);
    kill(player, npc, finish ? {} : { attack: () => cast(player, npc, spell) });
    assert.equal(done(player, "Hitting Them Where It Hurts"), earned, name);
    World.getPlayers().remove(player);
  }
});

// ------------------------------------------------------------------ Greater demons

const Cannon = require("../plugins/items/dwarfcannon/Common.DwarfCannon");
const Setup = require("../plugins/items/dwarfcannon/Setup.DwarfCannon");
const Ammo = require("../plugins/items/dwarfcannon/Ammo.DwarfCannon");
const Decay = require("../plugins/items/dwarfcannon/Decay.DwarfCannon");

/** One of the greater demons of the Isle of Souls dungeon, kept from attacking, and a player beside it with an arclight. */
function greaterDemon(t) {
  const player = login(t, [2163, 9331, 0]);
  const npc = [2025, 2026, 2027, 2028, 2029].map((id) => npcAt(id, 2163, 9331)).find(Boolean);
  assert.equal(npc?.getCurrentDefinition().getName(), "Greater demon");
  pause(npc);
  stepBeside(player, npc);
  wield(player, Items.ARCLIGHT);
  return { player, npc };
}

test("Not So Great After All: the killing hit is the weapon's or a demonbane spell, not another spell cast with that weapon in hand", (t) => {
  for (const [name, spell, earned] of [["a swing", null, true], ["a demonbane spell", "INFERIOR_DEMONBANE", true], ["another spell", "FIRE_BLAST", false]]) {
    const { player, npc } = greaterDemon(t);
    kill(player, npc, spell ? { attack: () => cast(player, npc, spell) } : {});
    assert.equal(done(player, "Not So Great After All"), earned, name);
    World.getPlayers().remove(player);
  }
});

test("Not So Great After All: a cannonball's kill is not the kill of the weapon in hand", (t) => {
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const { player, npc } = greaterDemon(t);
  carry(player, [Items.CANNON_BASE, 1], [Items.CANNON_STAND, 1], [Items.CANNON_BARRELS, 1], [Items.CANNON_FURNACE, 1], [Items.STEEL_CANNONBALL, 30]);
  // The open floor of the cave, with room for the cannon on every side and for the demon four tiles east of it.
  const { RegionManager, Location } = core;
  const open = (x, y) => [...Array(8 * 5).keys()].every((i) => !RegionManager.blocked(new Location(x - 2 + (i % 8), y - 2 + Math.floor(i / 8), 0), null));
  const spot = [...Array(31 * 31).keys()].map((i) => [2148 + (i % 31), 9316 + Math.floor(i / 31)]).find(([x, y]) => open(x, y));
  assert.ok(spot, "open floor");
  player.moveTo(new Location(...spot, 0));
  tick(2, player);
  let standing = false;
  PM.createApi("kings-test").onCustomEvent("dwarf-cannon:set-up", (event) => { standing ||= event.player === player; });
  Setup.setUp({ player, itemId: Items.CANNON_BASE });
  until(() => standing, "the cannon", 20, player);
  tick(2, player);
  const cannon = Cannon.cannonOf(player);
  Ammo.fire({ player, object: cannon.object });
  // A cannon doesn't fire at what stands right against it.
  npc.moveTo(new core.Location(cannon.centre.getX() + 4, cannon.centre.getY(), 0));
  npc.getMovementQueue().setBlockMovement(true);
  until(() => {
    cannon.steel = 30;
    if (npc.getHitpoints() > 1) npc.setHitpoints(1);
    return npc.getHitpoints() <= 0;
  }, "a cannonball's kill", 300, player);
  gone(npc, player);
  assert.equal(done(player, "Not So Great After All"), false);
  Decay.lose(cannon);
});

// ------------------------------------------------------------------ The Thermonuclear smoke devil

const Thermonuclear = require("../plugins/bosses/thermonuclear/Common.ThermonuclearSmokeDevil");

/** The boss, kept from attacking, and a player on a smoke devil task beside it. */
function smokeDevil(t) {
  const [x, y] = Thermonuclear.DATA.spawnTile;
  const player = login(t, [x, y - 4, 0]);
  player.setRights(core.PlayerRights.DEVELOPER);
  PM.emitCommand({ player, base: "slayertask", command: "slayertask 50 smoke devils", parts: ["slayertask", "50", "smoke", "devils"], handled: false });
  player.setRights(core.PlayerRights.NONE);
  // Against the room's smoke devils, whose smoke drains whoever breathes it.
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(Items.FACEMASK, 1));
  let npc;
  until(() => { npc = npcAt(Thermonuclear.BOSS_ID, x, y); return npc; }, "its return", 120, player);
  pause(npc);
  stepBeside(player, npc);
  tick(1, player);
  assert.ok(Thermonuclear.onTask(player, npc), "on task");
  return { player, npc };
}

const outsideTile = () => new core.Location(...Thermonuclear.OUTSIDE_TILE);

test("Hazard Prevention: nobody hit, and the player in the room for the last hit", (t) => {
  const unhurt = smokeDevil(t);
  wield(unhurt.player, Items.ABYSSAL_WHIP);
  kill(unhurt.player, unhurt.npc);
  assert.equal(done(unhurt.player, "Hazard Prevention"), true);

  const struck = smokeDevil(t);
  const other = login(t, [...Thermonuclear.DATA.insideTile]);
  assert.equal(hurt(struck.npc, other), struck.npc, "somebody else in the room is hit");
  wield(struck.player, Items.ABYSSAL_WHIP);
  kill(struck.player, struck.npc);
  assert.equal(done(struck.player, "Hazard Prevention"), false);
});

test("Hazard Prevention: a hit that lands on a player who has left doesn't count, nor does a kill from outside", (t) => {
  const { player, npc } = smokeDevil(t);
  // Six tiles from it: near enough for either to attack, far enough to be gone before the hit lands.
  const inside = (boss) => new core.Location(boss.getLocation().getX() + boss.getSize() + 5, boss.getLocation().getY(), 0);
  guard(player, 1);
  // Gone as each shot leaves it, until one lands on the player outside.
  until(() => {
    if (player.hurtBy.length > 0) return true;
    player.moveTo(inside(npc));
    tick(1, player);
    npc.getCombat().attack(player);
    npc.getCombat().setAttackDelay(0);
    until(() => npc.getCombat().getAttackDelay() > 0, "a shot", 5, player);
    player.moveTo(outsideTile());
    pause(npc);
    tick(5, player);
    return player.hurtBy.length > 0;
  }, "a shot on the player outside", 60, player);
  guard(player, 99);
  assert.ok(player.hurtBy.every((source) => source === npc), "by its shot");
  player.moveTo(inside(npc));
  kill(player, npc, { attack: () => cast(player, npc, "FIRE_BLAST") });
  assert.equal(done(player, "Hazard Prevention"), true, "in the room for the last hit");

  const left = smokeDevil(t);
  until(() => {
    if (left.npc.getHitpoints() <= 0) return true;
    left.npc.setHitpoints(1);
    left.player.moveTo(inside(left.npc));
    tick(1, left.player);
    left.player.struckAt.length = 0;
    cast(left.player, left.npc, "FIRE_BLAST");
    until(() => left.player.struckAt.length > 0, "a cast", 12, left.player);
    left.player.moveTo(outsideTile());
    tick(4, left.player);
    return left.npc.getHitpoints() <= 0;
  }, "a last hit from outside", 60, left.player);
  gone(left.npc, left.player);
  assert.equal(done(left.player, "Hazard Prevention"), false);
});

// ------------------------------------------------------------------ The undead thralls

const { ArceuusSpells } = require("../dist/game/content/combat/magic/ArceuusSpells");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const { THRALL_DAMAGE_ATTRIBUTE } = require("../plugins/achievements/combatachievements/tasks/Thralls.CombatAchievements");

/** Raises a thrall and has it hit the monster until the player's total is at least `total`. */
function thrallDamage(player, npc, total) {
  const saved = () => Number(player.getAttribute(THRALL_DAMAGE_ATTRIBUTE)) || 0;
  player.setSpellbook(core.MagicSpellbook.ARCEUUS);
  let raised = -100;
  until(() => {
    if (saved() >= total) return true;
    npc.setHitpoints(npc.getMaxHitpoints());
    player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false);
    if (World.getProcessCycle() - raised >= 100) {
      raised = World.getProcessCycle();
      ArceuusSpells.handleSpell(player, "Resurrect greater ghost");
    }
    if (player.getCombat().getTarget() !== npc) player.getCombat().attack(npc);
    return false;
  }, `${total} thrall damage`, 250, player);
}

test("Sit Back and Relax: a hundred damage by thralls, over logins, and none of it the player's own", (t) => {
  const { player: first, boss } = giantLair(t, "obor");
  pause(boss);
  const name = first.getUsername();
  const supplies = [[Items.BOOK_OF_THE_DEAD, 1], [Items.BLOOD_RUNE, 500], [Items.FIRE_RUNE, 1000], [Items.COSMIC_RUNE, 100], [Items.NATURE_RUNE, 100], [Items.MIND_RUNE, 100], [Items.SOUL_RUNE, 100], [Items.DEATH_RUNE, 100]];
  carry(first, ...supplies);
  assert.ok(QuestRuntime.getRegisteredQuests().find((quest) => quest.name === "A Kingdom Divided").complete(first));
  first.getPacketSender().sendInterfaceRemoval();
  wield(first, Items.ABYSSAL_WHIP);
  let dealt = 0;
  PM.createApi("kings-test").onCustomEvent("combat:damage-applied", ({ target, hit }) => {
    if (target === boss && hit.getOrigin() === "thrall") dealt += hit.getHealthLost();
  });
  thrallDamage(first, boss, 5);
  const saved = first.getAttribute(THRALL_DAMAGE_ATTRIBUTE);
  assert.equal(saved, dealt, "the thrall's damage and not the whip's");
  World.getPlayers().remove(first);
  tick(2);

  const player = login(t, null, name);
  assert.equal(player.getAttribute(THRALL_DAMAGE_ATTRIBUTE), saved, "kept over a logout");
  const lair = GiantCommon.lairs.find((entry) => entry.slug === "obor");
  GiantLair.enter(player, lair, true);
  until(() => GiantLair.sessionOf(player)?.boss?.isRegistered(), "the lair", 10, player);
  const again = GiantLair.sessionOf(player).boss;
  pause(again);
  stepBeside(player, again);
  // The saved total of a player nearly there.
  player.setAttribute(THRALL_DAMAGE_ATTRIBUTE, 95);
  until(() => {
    assert.equal(done(player, "Sit Back and Relax"), player.getAttribute(THRALL_DAMAGE_ATTRIBUTE) >= 100);
    if (player.getAttribute(THRALL_DAMAGE_ATTRIBUTE) >= 100) return true;
    thrallDamage(player, again, player.getAttribute(THRALL_DAMAGE_ATTRIBUTE) + 1);
    return false;
  }, "the hundredth", 100, player);

  player.setRights(core.PlayerRights.ADMINISTRATOR);
  PM.emitCommand({ player, base: "ca", command: "ca reset", parts: ["ca", "reset"], handled: false });
  assert.equal(done(player, "Sit Back and Relax"), false);
  assert.equal(player.getAttribute(THRALL_DAMAGE_ATTRIBUTE), 0, "::ca reset starts it over");
});
