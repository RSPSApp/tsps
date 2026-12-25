// Telekinetic Grab on a tile with several stacks of one item: which one comes. Every plugin, the spell clicked as a client
// message, World ticks. From server/, after `yarn build`: node --test tests/telegrab-own-stack.test.cjs
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const Boss = require("./helpers/boss-world.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ItemOnGround, State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");

const HERE = [3220, 3430, 0], THERE = [3223, 3430, 0];
let core, I, spell;

before(async () => {
  ({ core } = await Boss.start([HERE]));
  I = core.ItemIdentifiers;
  spell = core.CacheDefinitions.getSpellByName("Telekinetic Grab");
});
after(() => Boss.stop());

/** A level 99 with runes for ten casts. */
function caster(t, mode = null) {
  const p = Boss.player(t, HERE);
  p.getInventory().adds(I.LAW_RUNE, 10);
  p.getInventory().adds(I.AIR_RUNE, 10);
  if (mode) PluginManager.emitCustomEvent("ironman:set-mode", { player: p, mode });
  return p;
}
const lies = (stack) => core.World.getItems().includes(stack) && !stack.isPendingRemoval();
function leaveAfter(t, stack) {
  t.after(() => { if (lies(stack)) core.ItemOnGroundManager.deregister(stack); });
  return stack;
}
/** `p`'s logs on the tile, which everybody sees when `shown`. */
const drop = (t, p, shown = false) => leaveAfter(t, core.ItemOnGroundManager.registerLocation(
  p, new core.Item(I.WILLOW_LOGS, 1), new core.Location(...THERE), null, { public: shown }));
const spawn = (t) => leaveAfter(t, core.ItemOnGroundManager.register(
  new ItemOnGround(State.SEEN_BY_EVERYONE, null, new core.Location(...THERE), new core.Item(I.WILLOW_LOGS, 1), false, -1, null)));

/** Casts on the logs of the tile and waits for them; the logs held and the casts paid for. */
async function grab(p) {
  p.messages.length = 0;
  p.getClickDelay().elapsedTime = () => true;
  const laws = p.getInventory().getAmount(I.LAW_RUNE), logs = p.getInventory().getAmount(I.WILLOW_LOGS);
  await Boss.send(p, { type: "spell_on_ground", spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId,
    groundItemId: I.WILLOW_LOGS, x: THERE[0], y: THERE[1] });
  Boss.tick(6);
  return { logs: p.getInventory().getAmount(I.WILLOW_LOGS) - logs, casts: laws - p.getInventory().getAmount(I.LAW_RUNE) };
}

for (const mode of ["ironman", "group", null]) {
  test(`${mode ?? "an ordinary player"}: their own logs come, not another player's that lay there first`, async (t) => {
    const theirs = drop(t, caster(t), true);
    const p = caster(t, mode);
    const own = drop(t, p);
    assert.deepEqual(await grab(p), { logs: 1, casts: 1 });
    assert.deepEqual([lies(own), lies(theirs)], [false, true]);
  });

  test(`${mode ?? "an ordinary player"}: logs that belong to nobody come before another player's`, async (t) => {
    const theirs = drop(t, caster(t), true);
    const free = spawn(t);
    assert.deepEqual(await grab(caster(t, mode)), { logs: 1, casts: 1 });
    assert.deepEqual([lies(free), lies(theirs)], [false, true]);
  });
}

test("with only another player's logs there, an ordinary player's cast brings them and an Ironman's costs nothing", async (t) => {
  const theirs = drop(t, caster(t), true);
  const iron = caster(t, "ironman");
  assert.deepEqual(await grab(iron), { logs: 0, casts: 0 });
  assert.deepEqual([iron.messages, lies(theirs)], [["You're an Ironman, so you can't take items that other players have dropped."], true]);
  assert.deepEqual(await grab(caster(t)), { logs: 1, casts: 1 });
  assert.equal(lies(theirs), false);
});
