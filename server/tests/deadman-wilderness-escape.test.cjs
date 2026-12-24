// Run after `yarn build`: node --test tests/deadman-wilderness-escape.test.cjs
// Permanent Deadman: a player whom another player hit in the Wilderness, who left it and then died to a monster. Players
// can fight everywhere here, but the 30 seconds after leaving hold as on an ordinary world (docs/items-kept-on-death.md,
// "Leaving the Wilderness"). Real logins, hits, ticks and deaths.
const { start, enter, ticks } = require("./helpers/pvp-death-instance.cjs");
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { World } = require("../dist/game/World");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const core = PM.getCoreApi();
const I = core.ItemIdentifiers;

const EDGE = [3100, 3530, 0], EDGEVILLE = [3090, 3470, 0], ARENA = [3446, 4005, 0];

before(async () => {
  await start({ "DeadmanMode:enabled": true });
  for (const [x, y] of [EDGEVILLE, ARENA]) core.RegionManager.loadMapFiles(x, y, true);
});

/** A hit of `attacker`'s that lands on the next tick. */
function hit(attacker, victim, damage) {
  const hitpoints = victim.getHitpoints();
  victim.getCombat().getHitQueue().addPendingHit(new PendingHit(attacker, victim, CombatFactory.MELEE_COMBAT,
    { delay: 0, damage, rollAccuracy: false }), World.getProcessCycle() + 1);
  ticks(1);
  assert.equal(victim.getHitpoints(), Math.max(0, hitpoints - damage), "landed");
}

/** Hit by a player at `from`, then at `to`; `wait` ticks later a goblin kills. What the victim keeps, the killer gets, and lies in the grave. */
function escape(t, { from = EDGE, to = EDGEVILLE, wait = 0, meanwhile = () => {} } = {}) {
  const [killer, victim] = [enter(t, from, "deadman"), enter(t, from, "deadman")];
  for (const { player } of [killer, victim]) player.setAttribute("deadman:protection-end-online", 0);
  const { player } = victim;
  player.setSkullTimer(0);
  for (const id of [I.ABYSSAL_WHIP, I.DRAGON_SCIMITAR, I.RUNE_SCIMITAR, I.DHAROKS_HELM, I.FIRE_CAPE]) player.getInventory().addItem(new core.Item(id, 1));
  hit(killer.player, player, 40);
  player.moveTo(new core.Location(...to));
  ticks(wait);
  meanwhile(player);
  const goblin = core.NPC.create(3029, new core.Location(...to));
  goblin.__skipDefaultRespawn = true;
  World.getAddNPCQueue().push(goblin);
  ticks(1);
  hit(goblin, player, player.getHitpoints());
  ticks(9);
  assert.equal(player.isFinishingDeath(), false, "the death is over");
  const ids = (list) => list.filter((id) => id !== I.BONES && id !== I.BLOOD_MONEY).sort((a, b) => a - b);
  const lies = (name) => ids(World.getItems().filter((entry) => entry.getOwner() === name && !entry.isPendingRemoval()).map((entry) => entry.getItem().getId()));
  return {
    kept: ids(player.getInventory().getValidItems().map((item) => item.getId())),
    killer: lies(killer.name),
    victim: lies(victim.name),
    grave: ids((player.getAttribute("gravestones:grave")?.items ?? []).map((item) => item.id)),
  };
}

/** Three items stay, the fourth tradeable one lies there for the victim, and the cape is whole in the grave. */
const MONSTER = { kept: [I.ABYSSAL_WHIP, I.DRAGON_SCIMITAR, I.DHAROKS_HELM], killer: [], victim: [I.RUNE_SCIMITAR], grave: [I.FIRE_CAPE] };
/** Nothing stays, the killer gets the tradeable items, and what breaks is broken. */
const PLAYER = { kept: [], killer: [I.COINS, I.ABYSSAL_WHIP, I.DRAGON_SCIMITAR, I.RUNE_SCIMITAR, I.DHAROKS_HELM_0].sort((a, b) => a - b), victim: [], grave: [I.FIRE_CAPE_BROKEN_] };

test("within 30 seconds of leaving, a monster's kill is the player's", (t) => assert.deepEqual(escape(t, { wait: 20 }), PLAYER));
test("36 seconds after leaving it is a monster's", (t) => assert.deepEqual(escape(t, { wait: 60 }), MONSTER));
test("and so it is once the player has healed", (t) => assert.deepEqual(escape(t, { wait: 5, meanwhile: (player) => player.heal(5) }), MONSTER));
test("a fight outside the Wilderness goes by who did the most damage in the last 60 seconds, and breaks the same", (t) => {
  assert.deepEqual(escape(t, { from: EDGEVILLE, wait: 60 }), PLAYER);
});
test("Bounty Hunter's arena keeps its own rule: a player's kill for as long as one is credited", (t) => {
  assert.deepEqual(escape(t, { to: ARENA, wait: 60 }), PLAYER);
});
