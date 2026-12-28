/**
 * Sand piles (loc name "Sand": sand1, sand2, sand3) on the Hobgoblin Peninsula and in Shilo Village.
 * Look tells the player the size of the pile (Wiki, Sand (pile): "Using the sand's 'Look' option will
 * give the player a message telling them the size of the pile", with the three lines in its
 * Transcript section).
 *
 * rsprox captures: sand1 (large) at 2848,2989 in Shilo Village, recording 3030 tick 650, and sand2
 * (medium) at 2906,3291 on the Hobgoblin Peninsula, recording 469 tick 90: the line as a normal game
 * message on the handler tick, one tick after the player's last step, with nothing else sent. The
 * small pile's line (sand3) is the Wiki's; no recording has it.
 *
 * An empty bucket or sack used on a pile is filled (Wiki, Sand (pile)). The pile then shrinks for everyone, large to
 * medium to small to gone, and is whole again 30 seconds after the last fill; Corsair Cove's lumpy piles never shrink.
 * Ours, as no recording shows a fill: one container a use, one fill a size, and the sand pit's line, animation and sound.
 */

/** Look line per pile, by cache gameval (Wiki, Sand (pile), Transcript). */
const LOOK_LINES = {
  sand1: "This looks like a large pile of sand.",
  sand2: "This looks like a medium pile of sand.",
  sand3: "This looks like a small pile of sand.",
};

/** What a pile is after a fill; the small one is gone. The lumpy piles have no smaller form. */
const SMALLER = { sand1: "sand2", sand2: "sand3", sand3: null };
const RESPAWN_TICKS = 50; // 30 seconds
const FILL_SOUND = 2584; // sand_bucket

let core = null;
let cache = null;
/** Each pile that is not whole, by tile: { original, current: null once gone, task }. */
const shrunk = new Map();

function lookLine(objectId) {
  for (const [gameval, line] of Object.entries(LOOK_LINES)) {
    if (cache.getLocId(gameval) === objectId) return line;
  }
  return null;
}

function look(event) {
  const line = lookLine(event.objectId);
  if (!line) return false;
  event.player.sendMessage(line);
  return true;
}

/** The pile as it was, put back once nobody has filled anything from it for 30 seconds. */
function restore(key) {
  const { original, current } = shrunk.get(key);
  shrunk.delete(key);
  if (current) core.ObjectManager.replaceInPlace(current, original);
  else core.ObjectManager.register(original, true);
}

function shrink(pile) {
  const size = Object.keys(SMALLER).find((gameval) => cache.getLocId(gameval) === pile.getId());
  if (!size) return;
  const { CountdownTask, GameObject, ObjectManager, TaskManager } = core;
  const at = pile.getLocation();
  const key = `${at.getX()},${at.getY()},${at.getZ()}`;
  const state = shrunk.get(key) ?? { original: pile };
  state.task?.stop();
  state.current = SMALLER[size] && new GameObject(cache.getLocId(SMALLER[size]), at.clone(), pile.getType(), pile.getFace(), null);
  if (state.current) ObjectManager.replaceInPlace(pile, state.current);
  else ObjectManager.deregister(pile, true);
  state.task = new CountdownTask(state, RESPAWN_TICKS, () => restore(key));
  shrunk.set(key, state);
  TaskManager.submit(state.task);
}

/** An item-on-pile handler: `empty` in the used slot becomes `full`. */
function fill(empty, full, animation, say) {
  return ({ player, object, definition, itemSlot }) => {
    const { Animation, Item, ObjectIdentifiers: O } = core;
    const pile = definition.id; // Corsair Cove's two are variants of a multiloc
    if (!lookLine(pile) && pile !== O.SAND_7 && pile !== O.SAND_8) return false;
    const inventory = player.getInventory();
    if (inventory.getItems()[itemSlot]?.getId?.() !== empty) return false;
    // Wiki, Sand (pile): nothing is filled from one on a free world, where a bucket of sand is a members' item.
    if (!core.WorldDefinition.isMembersWorld()) {
      player.sendMessage("You need to be on a members' world to do that.");
      return true;
    }
    inventory.setItem(itemSlot, new Item(full, 1)).refreshItems();
    say(player);
    player.performAnimation(new Animation(animation));
    player.getPacketSender().sendSoundEffect(FILL_SOUND, 1, 0);
    shrink(object);
    return true;
  };
}

module.exports = {
  name: "SandPiles",
  description: "Look on a sand pile says whether it is large, medium or small; an empty bucket or sack is filled from it, which shrinks it for 30 seconds.",
  register(api) {
    core = api.core;
    cache = core.CacheDefinitions;
    const { ChatType, ItemIdentifiers: I } = core;
    api.onObjectInteraction("Sand", { Look: look });
    api.onItemOnObject("Bucket", "Sand", fill(I.BUCKET, I.BUCKET_OF_SAND, 895, // human_fillbucket_sandpit
      (player) => player.sendMessage("You fill the bucket with sand.")), { noted: false });
    api.onItemOnObject("Empty sack", "Sand", fill(I.EMPTY_SACK, I.SANDBAG, 5155, // zep_fill_sandbag
      (player) => player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You fill the bag with sand.")), { noted: false });
  },
};
