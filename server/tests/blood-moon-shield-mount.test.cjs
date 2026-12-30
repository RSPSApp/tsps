// Run after `yarn build`: node --test tests/blood-moon-shield-mount.test.cjs
//
// The Blood Moon Rises: the bare ancient shield on the empty castle mount, through the real
// item-on-object dispatch (PluginManager.emitItemOnObject, the packet listener's own event),
// rsprox 4288 rev 239 ticks 13914 and 13921.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const ANCIENT_SHIELD = 33738;
const EMPTY_MOUNT = 61699; // castle_drakan_shield_mount_empty, placed form of multiloc 61698

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2520, 7385], [2543, 7361]], { definitions: true });
});
after(() => h.teardown());

const castleActor = (t, at, items = []) => h.actor(t, { at, stage: 40, items,
  attributes: { [`${Q}castle-native-stage`]: 74 } });
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);

/** The packet listener's event (UseItemPacketListener), minus its walk-to: the use itself. */
function useItemOn(f, itemId, objectId, x, y) {
  const loc = new h.core.Location(x, y, 0);
  const object = h.core.MapObjects.getPrivateArea(f.player, objectId, loc)
    ?? new h.core.GameObject(objectId, loc, 10, 0, null);
  const slot = slotOf(f, itemId);
  return h.PM.emitItemOnObject({
    player: f.player,
    object,
    definition: h.core.ObjectDefinition.forPlayer(objectId, f.player) ?? undefined,
    objectId,
    item: f.player.getInventory().getItems()[slot],
    itemId,
    itemSlot: slot,
    interfaceType: 0,
    location: { x, y, z: 0 },
    handled: false,
  });
}

async function shownText(f) {
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  const text = h.shown(f)?.text;
  if (text) await h.continueLine(f);
  return text;
}

test("real dispatch: the bare ancient shield on the real mount gives the near-fit mesbox and stays in the bag", async (t) => {
  const f = castleActor(t, [2543, 7360, 0], [ANCIENT_SHIELD]);
  const handled = useItemOn(f, ANCIENT_SHIELD, EMPTY_MOUNT, 2543, 7361);
  assert.equal(handled, true, "the use is claimed in real registration order (mount-shield and symbol handlers return first)");
  assert.equal(await shownText(f),
    "You try to place the shield on the mount. It almost fits, bit it doesn't quite sit in place properly.");
  assert.equal(f.player.getInventory().getAmount(ANCIENT_SHIELD), 1, "the shield stays in the bag");
});

test("real dispatch: the bare shield on another object at the mount tile is not claimed by the shield handler", async (t) => {
  const f = castleActor(t, [2543, 7360, 0], [ANCIENT_SHIELD]);
  const handled = useItemOn(f, ANCIENT_SHIELD, 61709, 2543, 7361);
  assert.equal(handled, false, "no handler claims the bare shield on a non-mount object");
  assert.equal(f.player.getInventory().getAmount(ANCIENT_SHIELD), 1);
});

test("real dispatch: on an occupied mount the bare shield gets no near-fit mesbox", async (t) => {
  const f = castleActor(t, [2543, 7360, 0], [ANCIENT_SHIELD]);
  f.player.setAttribute(`${Q}castle-solid-key-puzzle`, { shield: true, assembled: true, mounted: true, key: true });
  assert.equal(useItemOn(f, ANCIENT_SHIELD, EMPTY_MOUNT, 2543, 7361), false,
    "an occupied mount does not claim the bare shield in real order");
  assert.equal(await shownText(f), undefined, "no empty-mount mesbox");
  assert.equal(f.player.getInventory().getAmount(ANCIENT_SHIELD), 1);
});

test("real dispatch: the bare symbol on the mount still gets its own line", async (t) => {
  const symbol = h.core.ItemIdentifiers.ANCIENT_SYMBOL;
  const f = castleActor(t, [2543, 7360, 0], [symbol]);
  assert.equal(useItemOn(f, symbol, EMPTY_MOUNT, 2543, 7361), true);
  assert.match(await shownText(f) ?? "", /^You try to place the symbol on the mount/);
});
