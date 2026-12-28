// Run after `npx tsc --build`: node --test tests/minigame-save-own-things.test.cjs
//
// A save taken during Last Man Standing, one of Pete Kayer's Challenges or the Gauntlet holds the player's own items, levels and
// spellbook, standing in the lobby, so it is whole whether or not the minigame's plugin is on when it
// is next loaded. Real plugins, cache, Player, PlayerSave and its file format.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LMS_LOBBY = [3141, 3637, 1];
const GAUNTLET_LOBBY = [3032, 6127, 1];
const FEROX = [3139, 3631, 0];

before(() => h.setup([[3141, 3635], [3036, 6123]]));
after(() => h.teardown());

const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);
const gauntlet = (unit) => require(`../plugins/minigames/gauntlet/${unit}.Gauntlet`);
const pete = (unit) => require(`../plugins/minigames/petekayer/${unit}.PeteKayer`);
const amount = (player, id) => player.getInventory().getAmount(id);
const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const attack = (player) => player.getSkillManager().getCurrentLevel(h.core.Skill.ATTACK);
const maxAttack = (player) => player.getSkillManager().getMaxLevel(h.core.Skill.ATTACK);

/** The save as its file holds it. */
function saved(player) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  const text = JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec));
  return codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec)));
}

/** A character of their own: a lobster, a worn whip with its meta, 60 Attack drained to 50 and the Lunar book. */
function actor(t, where) {
  const { core } = h;
  const f = h.actor(t, { at: where, done: [], items: [core.ItemIdentifiers.LOBSTER] });
  const { player } = f;
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.ABYSSAL_WHIP, 1, { mark: "mine" }));
  player.getSkillManager().setMaxLevels(core.Skill.ATTACK, 60, false).setCurrentLevel(core.Skill.ATTACK, 50, false);
  player.setSpellbook(core.MagicSpellbook.LUNAR);
  h.tick(f);
  player.needsPlacement = false;
  return f;
}

function load(t, save) {
  const f = h.actor(t, { at: [3200, 3200, 0], done: [] });
  save.applyToPlayer(f.player);
  return f;
}

function ownThings(player) {
  const { core } = h;
  assert.deepEqual(player.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()]), [[core.ItemIdentifiers.LOBSTER, 1]]);
  const worn = player.getEquipment().getValidItems();
  assert.deepEqual(worn.map((item) => [item.getId(), item.getMeta()?.mark]), [[core.ItemIdentifiers.ABYSSAL_WHIP, "mine"]]);
  assert.equal(maxAttack(player), 60);
  assert.equal(player.getSpellbook() === core.MagicSpellbook.LUNAR, true, "the Lunar book");
}

const inLmsLobby = (player) => lms("Common").inBox(player.getLocation(), lms("Common").data.lobby.bounds);
const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });

async function enterLms(fs) {
  for (const f of fs) {
    f.player.setAttribute(lms("Common").ATTRIBUTES.tutorial, true);
    await f.connection.dispatch([{ type: "object_option", id: lms("Common").locId("br_casual_entrance"), x: 3141, y: 3638, clickType: 1 }]);
    h.ticks(f, 6);
    assert.ok(lms("Stash").stashed(f.player), "waiting empty-handed");
  }
}

/** Three players in the waiting area; `ready` is done with each before they go in. */
async function lmsGame(t, ready = () => {}) {
  const fs = [actor(t, LMS_LOBBY), actor(t, LMS_LOBBY), actor(t, LMS_LOBBY)];
  fs.forEach((f) => ready(f.player));
  await enterLms(fs);
  return fs;
}

test("Last Man Standing: a save in the waiting area or in a game holds the player's own character", async (t) => {
  const { core } = h;
  const key = lms("Common").ATTRIBUTES.stash;
  const fs = await lmsGame(t);
  const [f] = fs;
  const waiting = saved(f.player);
  assert.equal(key in waiting.attributes, false);
  ownThings(load(t, waiting).player);

  const game = new (lms("Match").Game)(fs.map((entry) => entry.player), lms("Common").data.modes.find((mode) => mode.key === "casual"));
  game.start();
  h.ticks(f, 3);
  f.player.getSkillManager().setMaxLevels(core.Skill.ATTACK, 99, false).setCurrentLevel(core.Skill.ATTACK, 118, false);
  f.player.setSpellbook(core.MagicSpellbook.ANCIENT);
  const lent = f.player.getInventory().getValidItems().map((item) => item.getId());

  const save = saved(f.player);
  assert.equal(key in save.attributes, false, "nothing is left put aside");
  const back = load(t, save);
  ownThings(back.player);
  assert.equal(attack(back.player), 50, "drained as it was");
  assert.ok(inLmsLobby(back.player), String(at(back.player)));
  login(back);
  ownThings(back.player);

  // Saving changes nothing for the player, who gets their things back once, as they leave.
  assert.equal(lms("Match").gameOf(f.player) === game, true);
  assert.deepEqual(f.player.getInventory().getValidItems().map((item) => item.getId()), lent);
  assert.equal(maxAttack(f.player), 99);
  game.forfeit(f.player);
  h.ticks(f, 8);
  ownThings(f.player);
  ownThings(load(t, saved(f.player)).player);
});

test("Last Man Standing: the spell a player autocasts is held with their things, in a save too", async (t) => {
  const { MagicSpellbook, CombatSpells } = h.core;
  const spell = CombatSpells.getCombatSpellByName("Fire Blast");
  const fs = [actor(t, LMS_LOBBY), actor(t, LMS_LOBBY), actor(t, LMS_LOBBY)];
  const [f] = fs;
  f.player.setSpellbook(MagicSpellbook.NORMAL);
  f.player.getCombat().setAutocastSpell(spell);
  f.player.getCombat().setAutocastDefensive(true);
  const theirs = (player) => {
    assert.equal(player.getCombat().getAutocastSpell() === spell, true);
    assert.equal(player.getCombat().isAutocastDefensive(), true);
  };
  await enterLms(fs);
  theirs(load(t, saved(f.player)).player);
  const game = new (lms("Match").Game)(fs.map((entry) => entry.player), lms("Common").data.modes.find((mode) => mode.key === "casual"));
  game.start();
  h.ticks(f, 3);
  assert.equal(f.player.getCombat().getAutocastSpell(), null, "not in the game");
  theirs(load(t, saved(f.player)).player);
  game.forfeit(f.player);
  h.ticks(f, 8);
  theirs(f.player);
});

/** Power of Freezes, which lends a staff that can't autocast from the Ancient book it lends. */
const freezes = (player) => assert.ok(pete("Session").start(player, pete("Common").row(pete("Freeze").NAME), pete("Freeze").begin));
const autocast = (player) => {
  const spell = player.getCombat().getAutocastSpell();
  return [spell ? spell.spellId() : null, player.getCombat().isAutocastDefensive()];
};
function setAutocast(player, spell, defensive) {
  player.getCombat().setAutocastSpell(spell);
  player.getCombat().setAutocastDefensive(defensive);
}

for (const [name, book, staff] of [["Fire Blast", "NORMAL", "STAFF_OF_FIRE"], ["Ice Barrage", "ANCIENT", "ANCIENT_STAFF"]]) {
  test(`Pete Kayer's Challenges: ${name}, autocast outside, is set again as the player leaves and in a save made inside`, async (t) => {
    const { Autocasting, CombatSpells, Equipment, Item, ItemIdentifiers, MagicSpellbook, WeaponInterfaceManager } = h.core;
    const f = actor(t, FEROX);
    const { player } = f;
    player.setSpellbook(MagicSpellbook[book]);
    player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers[staff], 1));
    WeaponInterfaceManager.assign(player);
    const spell = CombatSpells.getCombatSpellByName(name);
    setAutocast(player, spell, true);
    assert.equal(Autocasting.isActive(player), true);
    freezes(player);
    h.ticks(f, 2);
    assert.equal(player.getCombat().getAutocastSpell(), null, "none in the challenge");
    // Set directly: no click reaches it, as the lent staff refuses Ancient spells. Whatever is set inside must stay there.
    setAutocast(player, CombatSpells.getCombatSpellByName("Blood Barrage"), false);
    const back = load(t, saved(player)).player;
    pete("Session").end(player);
    for (const p of [back, player]) {
      assert.deepEqual(autocast(p), [spell.spellId(), true]);
      assert.equal(p.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), ItemIdentifiers[staff]);
    }
    assert.equal(Autocasting.isActive(player), true);
  });
}

test("Last Man Standing: a spell chosen in a game with the combat tab's buttons doesn't follow a player who autocasts nothing", async (t) => {
  const { core } = h;
  const fs = await lmsGame(t);
  const [f] = fs, { player } = f;
  assert.deepEqual(autocast(player), [null, false], "control");
  const game = new (lms("Match").Game)(fs.map((entry) => entry.player), lms("Common").data.modes.find((mode) => mode.key === "casual"));
  game.start();
  h.ticks(f, 3);
  // The build is drawn: this is one a load-out can hold, the standard spellbook and a staff at 99 Magic.
  player.setSpellbook(core.MagicSpellbook.NORMAL);
  player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevel(core.Skill.MAGIC, 99, false);
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.CacheDefinitions.getObjId("br_sotd"), 1));
  core.WeaponInterfaceManager.assign(player);
  const click = async (groupId, childId, slot = -1) => {
    await f.connection.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot, buttonNum: 1 }]);
    f.connection.processTurnPackets();
  };
  await click(593, 23); // The defensive autocast button, then Fire Surge in the list it opens.
  await click(201, 1, 51);
  assert.deepEqual(autocast(player), [core.CombatSpells.getCombatSpellByName("Fire Surge").spellId(), true], "chosen in the game");
  const back = load(t, saved(player)).player;
  game.forfeit(player);
  h.ticks(f, 8);
  for (const p of [back, player]) assert.deepEqual(autocast(p), [null, false]);
});

test("Pete Kayer's Challenges: every spell there is to autocast comes back, cast either way, also from a save made inside", async (t) => {
  const spells = Object.values(h.core.CombatSpells).map((spell) => spell?.getSpell?.() ?? spell)
    .filter((spell) => typeof spell?.spellId === "function" && spell.spellId() > 0);
  assert.equal(spells.length > 20, true, `${spells.length} spells`);
  const { player } = actor(t, FEROX);
  for (const [i, spell] of spells.entries()) {
    const theirs = [spell.spellId(), i % 2 === 1];
    setAutocast(player, spell, theirs[1]);
    freezes(player);
    assert.equal(player.getCombat().getAutocastSpell(), null);
    const save = saved(player);
    assert.deepEqual([save.autocastSpellId, save.autocastDefensive], theirs);
    pete("Session").end(player);
    assert.deepEqual(autocast(player), theirs);
  }
});

test("things put aside before the autocast spell was kept are given back, and leave it as it is", async (t) => {
  const [f] = await lmsGame(t);
  const { player } = f;
  const { stash } = lms("Common").ATTRIBUTES;
  const { autocast: kept, ...older } = player.getAttribute(stash);
  assert.equal(kept, null, "control: this one keeps it, and it is none");
  player.setAttribute(stash, older);
  const spell = h.core.CombatSpells.getCombatSpellByName("Fire Blast");
  setAutocast(player, spell, true);
  lms("Stash").restore(player);
  ownThings(player);
  assert.deepEqual(autocast(player), [spell.spellId(), true]);
});

test("Last Man Standing: a Spellbook Swap cast in a game ends with it, and never turns the player's own book Lunar", async (t) => {
  const { core } = h;
  const { MagicSpellbook, ItemIdentifiers: I } = core;
  const fs = [actor(t, LMS_LOBBY), actor(t, LMS_LOBBY), actor(t, LMS_LOBBY)];
  const [{ player }] = fs;
  player.setSpellbook(MagicSpellbook.ANCIENT);
  await enterLms(fs);
  const quests = require("../plugins/quests/QuestRuntime").getRegisteredQuests();
  for (const key of ["lunar_diplomacy", "dream_mentor"]) {
    const quest = quests.find((entry) => entry.key === key);
    quest.setStage(player, quest.completionValue);
  }
  const game = new (lms("Match").Game)(fs.map((entry) => entry.player), lms("Common").data.modes.find((mode) => mode.key === "casual"));
  game.start();
  h.ticks(fs[0], 3);
  // The game's build is drawn, and one has too little Defence for a Lunar spell.
  for (const skill of [core.Skill.MAGIC, core.Skill.DEFENCE]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.setSpellbook(MagicSpellbook.LUNAR);
  player.getInventory().resetItems();
  for (const rune of [I.ASTRAL_RUNE, I.COSMIC_RUNE, I.LAW_RUNE]) player.getInventory().add(new core.Item(rune, 10), false);
  core.LunarSpells.handleSelf(player, "spellbook swap", 2);
  assert.equal(player.getSpellbook() === MagicSpellbook.NORMAL, true, "control: swapped in the game");
  game.forfeit(player);
  h.ticks(fs[0], 8);
  core.Spell.endSpellbookSwap(player); // As the next cast, or two minutes, would.
  assert.equal(player.getSpellbook() === MagicSpellbook.ANCIENT, true, "their own book");
});

test("Last Man Standing: a save in a game holds no poison or venom from it, and one in the waiting area holds the player's own", async (t) => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const fs = await lmsGame(t);
  const [{ player }] = fs;
  player.setPoisonDamage(3);
  assert.equal(load(t, saved(player)).player.getPoisonDamage(), 3);

  new (lms("Match").Game)(fs.map((entry) => entry.player), lms("Common").data.modes.find((mode) => mode.key === "casual")).start();
  h.ticks(fs[0], 3);
  for (const [damage, venom] of [[20, false], [6, true]]) {
    CombatFactory.poisonEntity(player, damage, venom ? 2 : 1);
    assert.ok(player.getPoisonDamage() > 0 && player.isVenomed() === venom);
    const back = load(t, saved(player)).player;
    assert.deepEqual([back.getPoisonDamage(), back.isVenomed()], [0, false]);
  }
  assert.equal(player.isVenomed(), true, "the live player still has it");
});

test("Last Man Standing: a combat style picked in a game stays in it, in a save made there and after it", async (t) => {
  const { Item, ItemIdentifiers, Equipment, WeaponInterfaceManager } = h.core;
  const STYLES = "combat:style-by-category";
  const fs = await lmsGame(t, (player) => {
    WeaponInterfaceManager.assign(player);
    WeaponInterfaceManager.changeCombatStyle(player, 1);
  });
  const [f] = fs;
  const { player } = f;
  const game = new (lms("Match").Game)(fs.map((entry) => entry.player), lms("Common").data.modes.find((mode) => mode.key === "casual"));
  game.start();
  h.ticks(f, 3);
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers.ABYSSAL_WHIP, 1));
  WeaponInterfaceManager.assign(player);
  const whip = player.getWeapon().getCategory();
  assert.ok(WeaponInterfaceManager.changeCombatStyle(player, 3));
  assert.equal(player.getAttribute(STYLES)[whip], 3);

  const back = load(t, saved(player)).player;
  assert.equal(back.getAttribute(STYLES)[whip], 1, "a save made there");
  assert.equal(player.getAttribute(STYLES)[whip], 3, "the live player still has it");
  game.forfeit(player);
  h.ticks(f, 8);
  assert.equal(player.getAttribute(STYLES)[whip], 1);
  assert.equal(player.getFightType().getChildId(), 1, "their own whip is on their own style");
});

test("Last Man Standing: an older save that still holds them put aside gives them back at login", async (t) => {
  const [f] = await lmsGame(t);
  const save = saved(f.player);
  save.attributes[lms("Common").ATTRIBUTES.stash] = f.player.getAttribute(lms("Common").ATTRIBUTES.stash);
  save.setInventory(f.player.getInventory().getCopiedItems());
  save.setEquipment(f.player.getEquipment().getCopiedItems());
  const back = load(t, save);
  login(back);
  ownThings(back.player);
  assert.equal(lms("Stash").stashed(back.player), null);
  assert.ok(inLmsLobby(back.player));
});

const settle = (f) => new Promise((resolve) => setTimeout(resolve, 200)).then(() => h.ticks(f, 8));

test("the Gauntlet: a save during a run holds the player's own things, rested, in the lobby", async (t) => {
  const { ESCROW_ATTRIBUTE } = gauntlet("Equipment");
  const { ATTR_RUN, runOf, startRun } = gauntlet("RunState");
  const f = actor(t, [3036, 6123, 1]);
  startRun(f.player);
  ownThings(load(t, saved(f.player)).player); // the entry: the kit has not replaced them yet
  await settle(f);
  assert.equal(runOf(f.player)?.stage, "prep");
  const kit = f.player.getInventory().getValidItems().map((item) => item.getId());
  assert.equal(amount(f.player, h.core.ItemIdentifiers.LOBSTER), 0);

  const save = saved(f.player);
  assert.equal(ESCROW_ATTRIBUTE in save.attributes, false, "nothing is left put aside");
  assert.equal(ATTR_RUN in save.attributes, false);
  const back = load(t, save);
  ownThings(back.player);
  assert.equal(attack(back.player), 60, "levels rest, as after a run");
  assert.deepEqual(at(back.player), GAUNTLET_LOBBY);
  login(back);
  await settle(back);
  ownThings(back.player);

  // An older save, with them put aside, is still given back at login.
  const older = saved(f.player);
  older.setInventory(f.player.getInventory().getCopiedItems());
  older.setEquipment(f.player.getEquipment().getCopiedItems());
  older.attributes[ESCROW_ATTRIBUTE] = JSON.parse(JSON.stringify(f.player.getAttribute(ESCROW_ATTRIBUTE)));
  older.attributes[ATTR_RUN] = f.player.getAttribute(ATTR_RUN);
  const recovered = load(t, older);
  login(recovered);
  await settle(recovered);
  ownThings(recovered.player);
  assert.equal(gauntlet("Equipment").has(recovered.player), false);

  assert.deepEqual(f.player.getInventory().getValidItems().map((item) => item.getId()), kit, "the run goes on");
  runOf(f.player).end("exit", { fade: false });
  await settle(f);
  ownThings(f.player);
});

const STARTED = [3222, 3218, 0];
const LEFT_OVER = 25;

/** What came along on worlds without the minigame since: coins, a rune scimitar in the hand and `cakes` cakes. */
function comeBy(save, { cakes = 0 } = {}) {
  const { Item, ItemIdentifiers, Equipment, Location } = h.core;
  const free = save.getInventory().map((item, slot) => (item.getId() <= 0 ? slot : -1)).filter((slot) => slot >= 0);
  save.getInventory()[free.shift()] = new Item(ItemIdentifiers.COINS, 5000);
  for (let i = 0; i < cakes; i++) save.getInventory()[free.shift()] = new Item(ItemIdentifiers.CAKE, 1);
  save.getEquipment()[Equipment.WEAPON_SLOT] = new Item(ItemIdentifiers.RUNE_SCIMITAR, 1);
  save.setPosition(new Location(...STARTED));
  return save;
}

const count = (player, id) => amount(player, id) + player.getEquipment().getAmount(id);
const onFloor = (player, id) => h.core.World.getItems().filter((item) => item.getOwner() === player.getUsername() && item.getItem().getId() === id)
  .reduce((sum, item) => sum + item.getItem().getAmount(), 0);

function bothOnce(player, isKit) {
  const { LOBSTER, ABYSSAL_WHIP, COINS, RUNE_SCIMITAR } = h.core.ItemIdentifiers;
  for (const [id, expected] of [[LOBSTER, 1], [ABYSSAL_WHIP, 1], [COINS, 5000], [RUNE_SCIMITAR, 1]]) assert.equal(count(player, id), expected, `item ${id}`);
  assert.equal(player.getEquipment().getItems()[h.core.Equipment.WEAPON_SLOT].getId(), ABYSSAL_WHIP, "worn as before the game");
  for (const item of [...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()]) assert.equal(isKit(item.getId()), false, `${item.getId()} is the game's`);
}

async function lentGame(t) {
  const fs = await lmsGame(t);
  const game = new (lms("Match").Game)(fs.map((entry) => entry.player), lms("Common").data.modes.find((mode) => mode.key === "casual"));
  game.start();
  h.ticks(fs[0], 3);
  t.after(() => fs.forEach(({ player }) => { if (lms("Match").gameOf(player) === game) game.forfeit(player); }));
  return fs[0];
}

/** An older save, with the player's things put aside under `key` and the game's in their hands. */
function olderSave(player, ...keys) {
  const save = saved(player);
  save.setInventory(player.getInventory().getCopiedItems());
  save.setEquipment(player.getEquipment().getCopiedItems());
  for (const key of keys) save.attributes[key] = JSON.parse(JSON.stringify(player.getAttribute(key)));
  save.setPosition(player.getLocation().clone());
  return save;
}

test("Last Man Standing: all that is lent and looted is the game's own", async (t) => {
  const { isLent } = lms("Items");
  const { data, objId } = lms("Common");
  const f = await lentGame(t);
  const lent = [...f.player.getInventory().getValidItems(), ...f.player.getEquipment().getValidItems()].map((item) => item.getId());
  assert.ok(lent.length > 20);
  const loot = Object.values(data.loot).flatMap((table) => Object.values(table).flat()).flat(Infinity).filter((name) => typeof name === "string");
  for (const id of [...lent, ...loot.map(objId), ...Object.values(data.keys).filter((key) => typeof key === "string").map(objId)]) assert.ok(isLent(id), `item ${id}`);
  for (const id of [h.core.ItemIdentifiers.COINS, h.core.ItemIdentifiers.RUNE_SCIMITAR, h.core.ItemIdentifiers.LOBSTER]) assert.equal(isLent(id), false);
});

test("Last Man Standing: a login elsewhere gives back what was put aside beside what they came by since", async (t) => {
  const f = await lentGame(t);
  const { isLent } = lms("Items");
  const older = comeBy(olderSave(f.player, lms("Common").ATTRIBUTES.stash));
  const back = load(t, older);
  login(back);
  h.ticks(back, 3);
  bothOnce(back.player, isLent);
  assert.deepEqual(at(back.player), STARTED, "not taken to the lobby");
  const again = load(t, saved(back.player));
  login(again);
  h.ticks(again, 3);
  bothOnce(again.player, isLent);

  const inside = load(t, olderSave(f.player, lms("Common").ATTRIBUTES.stash));
  login(inside);
  ownThings(inside.player);
  assert.ok(inLmsLobby(inside.player));
});

test("Last Man Standing: what has no room at that login lies at the player's feet", async (t) => {
  const f = await lentGame(t);
  const { CAKE, LOBSTER } = h.core.ItemIdentifiers;
  const older = olderSave(f.player, lms("Common").ATTRIBUTES.stash);
  const stash = older.attributes[lms("Common").ATTRIBUTES.stash];
  stash.inventory = stash.inventory.map(() => [LOBSTER, 1, null]);
  older.getInventory().fill(new h.core.Item(-1, 0));
  const back = load(t, comeBy(older, { cakes: LEFT_OVER }));
  login(back);
  h.ticks(back, 3);
  assert.equal(amount(back.player, LOBSTER), 28);
  assert.equal(amount(back.player, CAKE) + onFloor(back.player, CAKE), LEFT_OVER);
  assert.equal(onFloor(back.player, h.core.ItemIdentifiers.COINS), 5000);
});

async function gauntletRun(t) {
  const f = actor(t, [3036, 6123, 1]);
  gauntlet("RunState").startRun(f.player);
  await settle(f);
  assert.equal(gauntlet("RunState").runOf(f.player)?.stage, "prep");
  t.after(() => gauntlet("RunState").runOf(f.player)?.end("exit", { fade: false }));
  return f;
}
const isGauntletKit = (id) => gauntlet("Items").allItemIds().has(id);

test("the Gauntlet: a login elsewhere gives back what was put aside beside what they came by since", async (t) => {
  const { ESCROW_ATTRIBUTE, has } = gauntlet("Equipment");
  const { ATTR_RUN } = gauntlet("RunState");
  const f = await gauntletRun(t);
  const back = load(t, comeBy(olderSave(f.player, ESCROW_ATTRIBUTE, ATTR_RUN)));
  login(back);
  bothOnce(load(t, saved(back.player)).player, isGauntletKit); // while the recovery is being written
  await settle(back);
  bothOnce(back.player, isGauntletKit);
  assert.deepEqual(at(back.player), STARTED, "not taken to the lobby");
  assert.equal(has(back.player), false);
  const again = load(t, saved(back.player));
  login(again);
  await settle(again);
  bothOnce(again.player, isGauntletKit);
});

test("the Gauntlet: what has no room at that login lies at the player's feet, once", async (t) => {
  const { ESCROW_ATTRIBUTE } = gauntlet("Equipment");
  const { CAKE, LOBSTER, COINS } = h.core.ItemIdentifiers;
  const f = await gauntletRun(t);
  const older = olderSave(f.player, ESCROW_ATTRIBUTE);
  const escrow = older.attributes[ESCROW_ATTRIBUTE];
  escrow.inventory = escrow.inventory.map(() => ({ id: LOBSTER, amount: 1, meta: null }));
  older.getInventory().fill(new h.core.Item(-1, 0));
  const back = load(t, comeBy(older, { cakes: LEFT_OVER }));
  login(back);
  await settle(back);
  assert.equal(amount(back.player, LOBSTER), 28);
  assert.equal(amount(back.player, CAKE) + onFloor(back.player, CAKE), LEFT_OVER);
  assert.equal(onFloor(back.player, COINS), 5000);
  assert.ok(!back.player.getAttribute("inventory:window-items"));
});

test("the Gauntlet: a recovery that could not be saved is not given a second time", async (t) => {
  const { ESCROW_ATTRIBUTE, has } = gauntlet("Equipment");
  const f = await gauntletRun(t);
  const older = comeBy(olderSave(f.player, ESCROW_ATTRIBUTE));
  const persistence = h.core.GameConstants.PLAYER_PERSISTENCE;
  t.mock.method(console, "warn", () => {});
  const failing = t.mock.method(persistence, "flush", () => Promise.reject(new Error("disk full")));
  const back = load(t, older);
  login(back);
  await settle(back);
  failing.mock.restore();
  assert.equal(has(back.player), true);
  bothOnce(back.player, isGauntletKit);
  const again = load(t, saved(back.player));
  login(again);
  await settle(again);
  bothOnce(again.player, isGauntletKit);
  assert.equal(has(again.player), false);
});

test("the Gauntlet: a run saved without what was put aside takes back its kit and nothing else", async (t) => {
  const { ATTR_RUN } = gauntlet("RunState");
  const { COINS, RUNE_SCIMITAR } = h.core.ItemIdentifiers;
  const f = await gauntletRun(t);
  for (const [away, where] of [[true, STARTED], [false, GAUNTLET_LOBBY]]) {
    const older = olderSave(f.player, ATTR_RUN);
    const inside = older.getPosition().clone();
    comeBy(older);
    if (!away) older.setPosition(inside);
    const back = load(t, older);
    login(back);
    h.ticks(back, 3);
    assert.equal(amount(back.player, COINS), 5000);
    assert.equal(back.player.getEquipment().getAmount(RUNE_SCIMITAR), 1);
    assert.deepEqual([...back.player.getInventory().getValidItems(), ...back.player.getEquipment().getValidItems()].filter((item) => isGauntletKit(item.getId())), []);
    assert.deepEqual(at(back.player), where);
    assert.ok(!back.player.getAttribute(ATTR_RUN));
  }
});
