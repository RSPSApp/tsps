// Run after `npx tsc --build`: node --test tests/minigame-save-own-things.test.cjs
//
// A save taken during Last Man Standing or the Gauntlet holds the player's own items, levels and
// spellbook, standing in the lobby, so it is whole whether or not the minigame's plugin is on when it
// is next loaded. Real plugins, cache, Player, PlayerSave and its file format.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const LMS_LOBBY = [3141, 3637, 1];
const GAUNTLET_LOBBY = [3032, 6127, 1];

before(() => h.setup([[3141, 3635], [3036, 6123]]));
after(() => h.teardown());

const lms = (unit) => require(`../plugins/minigames/lms/${unit}.LastManStanding`);
const gauntlet = (unit) => require(`../plugins/minigames/gauntlet/${unit}.Gauntlet`);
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

async function lmsGame(t) {
  const fs = [actor(t, LMS_LOBBY), actor(t, LMS_LOBBY), actor(t, LMS_LOBBY)];
  for (const f of fs) {
    f.player.setAttribute(lms("Common").ATTRIBUTES.tutorial, true);
    await f.connection.dispatch([{ type: "object_option", id: lms("Common").locId("br_casual_entrance"), x: 3141, y: 3638, clickType: 1 }]);
    h.ticks(f, 6);
    assert.ok(lms("Stash").stashed(f.player), "waiting empty-handed");
  }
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
