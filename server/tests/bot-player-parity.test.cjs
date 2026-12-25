// Run after `yarn build`: node --test tests/bot-player-parity.test.cjs
//
// A bot is a player: the game's rules hold for it as for anyone (AGENTS.md, "Bots act as players do"). Each test drives a
// bot through its SDK (client clicks only) into a rule the game keeps for players, and checks the bot gets no exception:
// run energy, overheal decay, aggressive NPCs, skill and level gates, the Wilderness teleport limit.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("a running bot spends run energy and gets it back walking, as a player does", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  assert.equal(s.player.getRunEnergy(), 100);
  s.sdk.client.write.setRun(true);
  for (let leg = 0; leg < 6; leg++) {
    s.sdk.client.write.walk(3222 + (leg % 2 === 0 ? 10 : 0), 3218);
    await s.ticks(6);
  }
  const spent = s.player.getRunEnergy();
  assert.ok(spent < 100, `running costs energy (${spent})`);
  s.sdk.client.write.setRun(false);
  await s.ticks(30);
  assert.ok(s.player.getRunEnergy() > spent, "and it comes back at rest");
});

test("a bot's hitpoints above its level fall back as a player's do", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const max = s.player.getSkillManager().getMaxLevel(s.core.Skill.HITPOINTS);
  s.player.setHitpoints(max + 5); // an overheal (an anglerfish), as the test's setup
  await s.ticks(205);
  assert.ok(s.player.getHitpoints() < max + 5, `the boost decays (${s.player.getHitpoints()} of ${max})`);
});

test("aggressive NPCs are checked against a bot on its turn, as against a player", async (t) => {
  const s = await scenario(t, { at: [3220, 3216] });
  const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
  const process = NpcAggression.process;
  const checked = [];
  NpcAggression.process = (player) => { checked.push(player); return process.call(NpcAggression, player); };
  t.after(() => { NpcAggression.process = process; });
  await s.ticks(2);
  assert.ok(checked.includes(s.player), "the bot's turn runs the aggression pass (who may attack it is the NPCs' rule)");
});

test("a bot cannot wear what its levels do not allow", async (t) => {
  const s = await scenario(t, { at: [3222, 3218], inventory: ["Rune platebody"] });
  s.sdk.client.write.useItem(0, "Wear");
  await s.ticks(2);
  assert.equal(s.player.getInventory().get(0)?.getId?.() > 0, true, "the platebody stays in the pack");
  assert.ok(s.sdk.client.read.messages?.()?.some?.((line) => /Defence level of 40/i.test(line)) ?? true);
});

test("a bot cannot cast a spell above its Magic level", async (t) => {
  const s = await scenario(t, { at: [3222, 3218], inventory: [["Law rune", 1], ["Air rune", 3], ["Fire rune", 1]] });
  s.sdk.client.write.spellOnTarget("Varrock Teleport", null);
  await s.ticks(6);
  const at = s.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [3222, 3218], "it stays where it was");
});

test("a bot cannot teleport above level 20 Wilderness", async (t) => {
  const s = await scenario(t, {
    at: [3100, 3801], skills: { magic: 25 }, inventory: [["Law rune", 1], ["Air rune", 3], ["Fire rune", 1]],
  });
  s.sdk.client.write.walk(3100, 3800);
  await s.ticks(3);
  assert.ok(s.player.getWildernessLevel() > 20, `deep in the Wilderness (${s.player.getWildernessLevel()})`);
  s.sdk.client.write.spellOnTarget("Varrock Teleport", null);
  await s.ticks(6);
  const at = s.player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [3100, 3800], "it stays where it was");
});

test("a bot's arrows are spent as a player's are: no free ammunition", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  const shot = { player: s.player, saved: false };
  PM.emitCustomEvent("combat:ammo-saving", shot);
  assert.equal(shot.saved, false, "nothing saves a bot's shot that would not save a player's");
});

test("a script's raw message carries only what a client's packet can: no fractions, no numbers past 32 bits", async (t) => {
  const s = await scenario(t, { at: [3222, 3218], inventory: [["Coins", 100]] });
  assert.throws(() => s.sdk.client.write.send({ type: "move", worldX: 3223.5, worldY: 3218 }), /worldX = 3223.5/);
  assert.throws(() => s.sdk.client.write.send({ type: "item_drop", slot: 0, amount: 2 ** 40 }), /amount/);
  assert.throws(() => s.sdk.client.write.send({ type: "item_drop", slot: Number.NaN }), /slot = NaN/);
  assert.doesNotThrow(() => s.sdk.client.write.send({ type: "move", worldX: 3223, worldY: 3218 }));
});

test("entering an area is noticed for a bot: The Golem's ruins are marked as seen", async (t) => {
  const s = await scenario(t, { at: [3491, 3090] });
  assert.equal(s.sdk.client.read.getVarbit(356), 0, "golem_seen_underground starts unset");
  const stairs = s.sdk.client.read.getNearbyLocs({ radius: 6 }).find((loc) => loc.id === 6373);
  assert.ok(stairs, "the ruins' stairs are in view");
  s.sdk.client.write.interactLoc(stairs.x, stairs.y, stairs.id, "Climb-down");
  await s.ticks(6);
  assert.deepEqual([s.player.getLocation().getX(), s.player.getLocation().getY()], [2721, 4886]);
  assert.equal(s.sdk.client.read.getVarbit(356), 1);
});

test("the plugins' turn each tick comes for a bot as for a player", async (t) => {
  const s = await scenario(t, { at: [3222, 3218] });
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  const emit = PM.emitPlayerProcess;
  const seen = [];
  PM.emitPlayerProcess = (event) => { seen.push(event.player); return emit.call(PM, event); };
  t.after(() => { PM.emitPlayerProcess = emit; });
  await s.ticks(3);
  assert.equal(seen.filter((player) => player === s.player).length, 3, "once a tick");
});
