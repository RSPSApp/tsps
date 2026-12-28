// Run after `yarn build`: node --test tests/whack-weapons.test.cjs
// Whack on other players with a fun weapon in hand: rsprox 231/418 ticks 311 and 864-867 (severed leg).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "cooks_assistant";
const AT = [3221, 3218, 0], SLOT = 5, POUND = 401, WHACK_SOUND = 2257;

before(() => h.setup([AT.slice(0, 2)], { definitions: true }));
after(() => h.teardown());

function wielder(t, itemId) {
  const f = h.actor(t, { at: AT, items: [itemId], done: [] });
  const options = [];
  const sender = f.player.getPacketSender(), send = sender.sendPlayerOption.bind(sender);
  t.mock.method(sender, "sendPlayerOption", (slot, text, ...rest) => {
    if (slot === SLOT) options.push(text);
    return send(slot, text, ...rest);
  });
  const { EquipPacketListener, Inventory } = h.core;
  const wield = () => EquipPacketListener.equip(f.player, itemId, 0, Inventory.INTERFACE_ID);
  return { f, options, wield };
}

// The chicken's and the tench's are the cache's human_rubber_chicken_attack and golden_tench_attack.
const SWINGS = { SEVERED_LEG_2: POUND, RUBBER_CHICKEN: 1833, GOLDEN_TENCH: 8209, STALE_BAGUETTE: POUND };
for (const [name, swing] of Object.entries(SWINGS)) {
  test(`${name}: Whack walks up to the player and swings, harmlessly`, async (t) => {
    const { f, options, wield } = wielder(t, h.core.ItemIdentifiers[name]);
    const other = h.actor(t, { at: [AT[0] + 3, AT[1], 0], done: [] }).player;
    const swings = [], heard = [], animate = f.player.performAnimation;
    f.player.performAnimation = (animation) => { swings.push([f.tick, animation.getId(), animation.getDelay()]); return animate(animation); };
    for (const player of [f.player, other]) {
      const sender = player.getPacketSender(), area = sender.sendAreaSound.bind(sender);
      t.mock.method(sender, "sendAreaSound", (...args) => { heard.push([f.tick, ...args.slice(0, 7)]); return area(...args); });
    }
    const hitpoints = other.getHitpoints();
    wield();
    assert.deepEqual(options, ["Whack"]);
    await h.dispatch(f, { type: "player_option", index: other.getIndex(), option: SLOT });
    assert.deepEqual([swings, heard], [[], []], "not from three tiles away");
    h.ticks(f, 5);
    // Tick 867: the swing and its sound at the wielder's tile, which both players hear, each with a delay of 30.
    const at = swings[0]?.[0], { x, y } = { x: f.player.getLocation().getX(), y: f.player.getLocation().getY() };
    assert.deepEqual(swings, [[at, swing, 30]]);
    assert.deepEqual(heard, Array(2).fill([at, WHACK_SOUND, x, y, 0, 1, 30, 10]));
    assert.equal(f.player.getLocation().getDistance(other.getLocation()), 1);
    assert.equal(other.getHitpoints(), hitpoints);
    assert.ok(!f.player.getCombat().getTarget() && !other.getCombat().getAttacker(), "nobody is in combat");
  });
}

for (const [name, swing] of Object.entries(SWINGS)) {
  test(`${name}: an attack on a monster swings it the same way, without the whack's delay`, async (t) => {
    const { f, wield } = wielder(t, h.core.ItemIdentifiers[name]);
    wield();
    const goblin = h.spawn(f, h.core.NpcIdentifiers.GOBLIN, [AT[0] + 1, AT[1], 0]);
    const swings = [], animate = f.player.performAnimation;
    f.player.performAnimation = (animation) => { swings.push([animation.getId(), animation.getDelay()]); return animate(animation); };
    await h.dispatch(f, { type: "npc_option", index: goblin.getIndex(), clickType: 2 });
    for (let i = 0; i < 5 && !swings.length; i++) h.core.World.process();
    assert.deepEqual(swings[0], [swing, 0]);
  });
}

test("Recruit is back in the slot when the weapon goes, and a login with it in hand shows Whack last", (t) => {
  const { f, options, wield } = wielder(t, h.core.ItemIdentifiers.SEVERED_LEG_2);
  wield();
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  assert.equal(options.at(-1), "Whack");
  const equipment = f.player.getEquipment();
  equipment.setItem(h.core.Equipment.WEAPON_SLOT, new h.core.Item(-1, 0)).refreshItems();
  assert.equal(options.at(-1), "Recruit");
  const sent = options.length;
  equipment.refreshItems();
  assert.equal(options.length, sent, "once");
});
