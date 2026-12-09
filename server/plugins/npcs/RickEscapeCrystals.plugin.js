/**
 * Rick in the Wizards' Tower sells escape crystals through the Wiki transcript
 * (Transcript:Rick (Wizards' Tower)). The generated data has the Wiki's condition/action steps
 * but no owner for them, so choosing "Yes" did nothing: no coins were taken and no crystal was
 * given.
 *
 * A separate plugin rather than DialogueHandouts: that module owns fixed "receive"/"heal" steps
 * and pub sales; this one sale needs the amount prompt, its held-dialogue handling and the
 * members-world gate. CandleSeller.plugin.js is the same shape (one NPC, one coin-gated sale with
 * its own conditions and action), as are Wyson.plugin.js and Karim.plugin.js.
 *
 * Rick is a free-to-play NPC, and the same transcript carries the free-to-play "Members object"
 * branch, so this plugin must load on both kinds of world: the world gate is answered here
 * rather than by the plugin filter. On a free-to-play world the escape-crystal options are
 * hidden and the "Members object" route refuses without a sale.
 *
 * Price: the generated transcript still has the pre-3-November-2026 wording (75,000), while the
 * Wiki and the cache's item value are 10,000 now. The purchase uses the item's current value and
 * deliberately leaves the generated text alone; osrsreboxed-db needs regenerating from the
 * current Wiki to correct the wording, which is disclosed as the remaining dumper-side change.
 * This plugin never rewrites generated dialogue at runtime.
 */
const RICK_IDS = new Set([11409, 11410]);
const CRYSTAL_OBJ = "tob_teleport";
const COINS = "COINS";
const BUY_ACTION = "Player is prompted to select how many to purchase.";
/** The generated ids of that action in both purchase routes (Talk-to's menu and "places"). */
const BUY_ACTION_IDS = new Set(["2-6fPe", "hBGD3t"]);

const AT_LEAST_COINS = /^If the player has at least [\d,]+ coins:$/;
const BELOW_COINS = /^If the player does not have at least [\d,]+ coins:$/;
const MEMBERS_WORLD = /^(?:If )?[Tt]he player is on a members'? world:$/;
const FREE_WORLD = /^If the player is on a free-to-play world:$/;
const NOT_MEMBERS_WORLD = /^If the player is not on a members'? world:$/;

let core;

function isRick(event) {
  return RICK_IDS.has(event.npcId);
}

function crystalId() {
  return core.CacheDefinitions.getObjId(CRYSTAL_OBJ) ?? core.ItemIdentifiers.ESCAPE_CRYSTAL_2;
}

function crystalPrice() {
  const value = Number(core.ItemDefinition.forId(crystalId())?.getValue?.());
  return Number.isSafeInteger(value) && value > 0 ? value : 10_000;
}

function membersWorld() {
  return core.WorldDefinition.isMembersWorld() !== false;
}

/** The Wiki's condition prose, answered from the live world and the crystal's current value. */
function condition(event) {
  if (!isRick(event)) return null;
  const text = String(event.text ?? "").trim();
  if (/coins:$/.test(text)) {
    const coins = event.player.getInventory().getAmount(core.ItemIdentifiers[COINS]);
    if (AT_LEAST_COINS.test(text)) return coins >= crystalPrice();
    if (BELOW_COINS.test(text)) return coins < crystalPrice();
    return null;
  }
  if (text === "The player is on a members' world:") return membersWorld();
  if (MEMBERS_WORLD.test(text)) return membersWorld();
  if (NOT_MEMBERS_WORLD.test(text)) return !membersWorld();
  if (FREE_WORLD.test(text)) return !membersWorld();
  return null;
}

/**
 * Take the coins and hand over that many crystals. The prompt accepts any number, so a player
 * who can only afford some, or whose inventory lost space meanwhile, buys what still fits, as
 * the shop amount buttons do.
 */
function buy(player, amount) {
  const inventory = player.getInventory();
  const price = crystalPrice();
  const coins = inventory.getAmount(core.ItemIdentifiers[COINS]);
  const wanted = Math.max(0, Math.floor(Number(amount) || 0));
  const count = Math.min(wanted, Math.floor(coins / price));
  if (count <= 0) {
    player.sendMessage("You don't have enough coins.");
    return 0;
  }
  const crystal = crystalId();
  const total = count * price;
  // Spending the whole coin stack frees its slot, as the shops' payment does.
  if (inventory.getAmount(crystal) <= 0 && inventory.getFreeSlots() + (total === coins ? 1 : 0) <= 0) {
    inventory.full();
    return 0;
  }
  inventory.deleteNumber(core.ItemIdentifiers[COINS], total);
  inventory.adds(crystal, count);
  return count;
}

function promptPurchase(event) {
  const { player } = event;
  if (!membersWorld() || player.getInventory().getAmount(core.ItemIdentifiers[COINS]) < crystalPrice()) return;
  const manager = player.getDialogueManager();
  const open = (resume) => {
    // Captured once the runtime has installed the held entry for this amount prompt.
    const held = manager.getCurrent?.();
    player.setEnteredAmountAction({
      acceptsZero: true,
      execute(amount) {
        // The conversation may have been replaced, closed or walked away from meanwhile.
        if (held && manager.getCurrent?.() !== held) return;
        if (Number(amount) > 0) buy(player, amount);
        resume();
      },
      cancel() {
        if (!held || manager.getCurrent?.() === held) resume();
      },
    });
    player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
  };
  event.wait = (resume) => open(resume);
}

function action(event) {
  if (!isRick(event)) return;
  if (!BUY_ACTION_IDS.has(event.stepId) && String(event.text ?? "").trim() !== BUY_ACTION) return;
  promptPurchase(event);
}

module.exports = {
  name: "RickEscapeCrystals",
  description: "Rick in the Wizards' Tower sells escape crystals for 10,000 coins through his Talk-to dialogue, with the members/free-to-play condition gating. The generated transcript still says 75,000 until osrsreboxed-db regenerates it from the current Wiki; the server charges the cache value and does not patch the text.",
  // Rick and his F2P refusal lines are free-to-play content; the sale itself is gated above.
  register(pluginApi) {
    core = pluginApi.core;
    pluginApi.onNpcDialogueCondition(condition);
    pluginApi.onCustomEvent("npc-dialogue:action", action);
  },
};
