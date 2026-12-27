// Run after `yarn build`: node --test tests/lithkren-vault-mural.test.cjs
//
// The Lithkren Vault's Mural (docs/lithkren-vault-mural.md), from rsprox 722 ticks 2508-2519. Every
// plugin is loaded and the world ticks: the dragons die to the player's hits through the death task, the mural is
// clicked through the packet listener. Supplied, not played: the account, its quests, where the player starts and
// the lethal hits.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

/** The mural's tile, and tiles south of it: one away, and a walk away. */
const MURAL_AT = [1571, 5079], BESIDE = [1571, 5078], SOUTH = [1571, 5072];
const TEXT = (229 << 16) | 3;
const ATTRIBUTES = ["lithkren-vault:adamant-dragon-kills", "lithkren-vault:rune-dragon-kills"];
const reads = (adamant, rune) => `You inspect the mural. It reads:<br>Adamant Dragons: ${adamant} kills<br>Rune Dragons: ${rune} kills`;

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

async function visit(t, at = BESIDE) {
  const v = await bossVisit(t, { at, quests: { all: "complete" } });
  const cache = v.core.CacheDefinitions;
  v.boxes = [];
  const sender = v.player.getPacketSender(), sendString = sender.sendString.bind(sender);
  sender.sendString = (text, id) => {
    if (id === TEXT) v.boxes.push({ tick: v.core.World.getProcessCycle(), text });
    return sendString(text, id);
  };
  v.clickMural = () => v.clickObject(cache.getLocId("ds2_lithkren_vault_kcmural"), MURAL_AT, "Read");
  v.readMural = () => {
    v.boxes.length = 0;
    v.input(v.clickMural);
    v.until(() => v.boxes.length > 0, 5, "the mural's box");
    return v.boxes[0].text;
  };
  v.kill = (gameval) => {
    const at = v.player.getLocation();
    const dragon = v.PM.createApi(`Mural-${v.username}`).spawnNpc({ id: cache.getNpcId(gameval), x: at.getX() + 4, y: at.getY() - 6, z: at.getZ() });
    v.lethalHit(dragon);
    v.until(() => !dragon.isRegistered() || dragon.getHitpoints() <= 0, 10, `${gameval} falls`);
    v.ticks(10);
  };
  return v;
}

test("the mural reads the kills of each of the vault's dragons, from none", async (t) => {
  const v = await visit(t);
  assert.equal(v.readMural(), reads(0, 0));
  v.kill("adamant_dragon");
  v.kill("rune_dragon");
  v.kill("rune_dragon");
  assert.equal(v.readMural(), reads(1, 2));
});

test("Dragon Slayer II's dragons and the house's are not the vault's", async (t) => {
  const v = await visit(t);
  for (const gameval of ["ds2_adamant_dragon", "ds2_rune_dragon", "poh_rune_dragon"]) v.kill(gameval);
  assert.equal(v.readMural(), reads(0, 0));
});

test("the last two dragons of Dragon Slayer II's assault, spawned by the quest, don't count", async (t) => {
  const v = await bossVisit(t, { at: [2640, 3697], quests: { "Dragon Slayer I": "complete", "Dragon Slayer II": 12 } });
  const upNow = () => v.player.getAttribute("dragon-slayer-ii:instance-boss");
  v.player.setAttribute("dragon-slayer-ii:assault-ship-defended", true);
  v.player.setAttribute("dragon-slayer-ii:assault-index", 11);
  v.PM.emitCustomEvent("npc-dialogue:action", { player: v.player, stepId: "lXAPbM" });
  for (const name of ["Adamant dragon", "Rune dragon"]) {
    v.until(() => upNow()?.isRegistered(), 30, `the ${name}`);
    const dragon = upNow();
    assert.equal(dragon.getDefinition().getName(), name);
    if (name === "Adamant dragon") {
      const vaults = v.core.CacheDefinitions.getNpcId("adamant_dragon"), own = dragon.getDefinition();
      const recorded = require("../data/definitions/npc-combat-sounds.json").npcs[vaults];
      assert.equal(own.getDeathTicks(), v.core.NpcDefinition.forId(vaults).getDeathTicks(), "it lies as long as the vault's");
      assert.deepEqual([own.getHitSound(), own.getDeathSound()], [recorded.hit[0][0], recorded.death[0][0]], "and sounds like it");
    }
    v.lethalHit(dragon);
    v.until(() => upNow() !== dragon && !dragon.isRegistered(), 30, `the ${name}'s death`);
  }
  assert.deepEqual(ATTRIBUTES.map((key) => v.player.getAttribute(key) ?? 0), [0, 0]);
});

test("the box opens on the tick after the player reaches the mural (rsprox 722)", async (t) => {
  const v = await visit(t, SOUTH);
  v.input(v.clickMural);
  let last = v.core.World.getProcessCycle(), from = v.player.getLocation().clone();
  for (let i = 0; i < 15 && v.boxes.length === 0; i++) {
    v.tick();
    if (!v.player.getLocation().equals(from)) { last = v.core.World.getProcessCycle(); from = v.player.getLocation().clone(); }
  }
  assert.equal(v.boxes.length, 1);
  assert.equal(v.boxes[0].tick - last, 1);
  assert.notDeepEqual([from.getX(), from.getY()], SOUTH, "walked there");
});

test("the kills are saved with the player, and none by default", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const v = await visit(t);
  v.kill("rune_dragon");
  const back = await visit(t);
  PlayerSave.fromPlayer(v.player).applyToPlayer(back.player);
  assert.deepEqual(ATTRIBUTES.map((key) => back.player.getAttribute(key)), [0, 1]);
  assert.equal(back.readMural(), reads(0, 1));
});
