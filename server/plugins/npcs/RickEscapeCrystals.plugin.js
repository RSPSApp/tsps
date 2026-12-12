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
 * The generated transcript still quotes the pre-3-November-2026 price. Keep Rick's sale
 * at that price until osrsreboxed-db imports the updated transcript, then change both together.
 */
const RICK_IDS = new Set([11409, 11410]);
const SHOP_OPENED_ATTRIBUTE = "rick-escape-crystals:shop-opened";
const SHOP_OPENED_VARBIT = "rick_has_opened_shop";
const PRICE = 75_000;
const BUY_ACTION = "Player is prompted to select how many to purchase.";
const BUY_CHOICE = "Sure - I'd like to buy a crystal.";
const PLACES_CHOICE = "Which places can the Escape crystal teleport me out of?";
const FREE_PLACES_CHOICE = "Which places can the Members object teleport me out of?";
const MEMBERS_REFUSAL = "The crystals I'm selling are quite delicate. I'd feel more comfortable selling them on a members' world.";
const MEMBERS_NOTICE = "membership_benefits_prompt_hop";

const AT_LEAST_COINS = /^If the player has at least [\d,]+ coins:$/;
const BELOW_COINS = /^If the player does not have at least [\d,]+ coins:$/;
const MEMBERS_WORLD = /^(?:If )?[Tt]he player is on a members'? world:$/;
const FREE_WORLD = /^If the player is on a free-to-play world:$/;
const NOT_MEMBERS_WORLD = /^If the player is not on a members'? world:$/;

let core;

function isRick(event) {
  return RICK_IDS.has(event.npcId);
}

function coinsOf(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.COINS);
}

function crystalId() {
  return core.CacheDefinitions.getObjId("tob_teleport") ?? core.ItemIdentifiers.ESCAPE_CRYSTAL_2;
}

function membersWorld() {
  return core.WorldDefinition.isMembersWorld() !== false;
}

/** Answer the transcript's coin and world conditions against the current player. */
function condition(event) {
  if (!isRick(event)) return null;
  const text = String(event.text ?? "").trim();
  if (AT_LEAST_COINS.test(text)) return coinsOf(event.player) >= PRICE;
  if (BELOW_COINS.test(text)) return coinsOf(event.player) < PRICE;
  if (MEMBERS_WORLD.test(text)) return membersWorld();
  if (NOT_MEMBERS_WORLD.test(text)) return !membersWorld();
  if (FREE_WORLD.test(text)) return !membersWorld();
  return null;
}

function syncUnlock({ player }) {
  const varbit = core.CacheDefinitions.getVarbitId(SHOP_OPENED_VARBIT);
  if (varbit == null) return;
  const unlocked = membersWorld() && player.getAttribute(SHOP_OPENED_ATTRIBUTE) === true;
  player.getPacketSender().sendVarbit(varbit, unlocked ? 1 : 0);
}

function unlockShortcut(player) {
  if (player.getAttribute(SHOP_OPENED_ATTRIBUTE) === true) return;
  player.setAttribute(SHOP_OPENED_ATTRIBUTE, true);
  syncUnlock({ player });
}

/** Reuse the transcript's F2P branches when its nested pitch links to the members branches. */
function freeWorldPitch(menu) {
  if (!isRick(menu) || membersWorld()) return;
  if (!menu.options.some((option) => option.text === PLACES_CHOICE && !option.condition)) return;
  const freePlaces = menu.history
    .flatMap(({ step }) => step.options)
    .find((option) => option.text === FREE_PLACES_CHOICE && option.condition);
  const freeBuy = freePlaces?.steps.find((step) => step.type === "choice")
    ?.options.find((option) => option.text === BUY_CHOICE);
  if (!freePlaces || !freeBuy) return;
  menu.options = menu.options.map((option) => {
    if (option.text === PLACES_CHOICE) return { text: freePlaces.text, steps: freePlaces.steps };
    if (option.text === BUY_CHOICE) return freeBuy;
    return option;
  });
}

function showMembersNotice(player) {
  const { CacheDefinitions } = core;
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  sender.sendInterface(CacheDefinitions.getInterfaceId(MEMBERS_NOTICE));
  sender.sendString("Members only", CacheDefinitions.getComponentId(`${MEMBERS_NOTICE}:text_primary`));
  sender.sendString(MEMBERS_REFUSAL, CacheDefinitions.getComponentId(`${MEMBERS_NOTICE}:text_secondary`));
  for (const button of ["world_button", "close_button"]) {
    sender.sendInterfaceFlagsRange(CacheDefinitions.getComponentId(`${MEMBERS_NOTICE}:${button}`), -1, -1, 1 << 1);
  }
}

function buy(player, amount) {
  const { COINS } = core.ItemIdentifiers;
  const inventory = player.getInventory();
  const affordable = Math.min(amount, Math.floor(coinsOf(player) / PRICE));
  if (affordable <= 0) {
    player.sendMessage("You don't have enough coins.");
    return;
  }
  const delivery = new core.Item(crystalId(), affordable);
  let count = inventory.getAddableAmount(delivery);
  if (count === 0 && inventory.getFreeSlots() === 0) {
    // Paying may free a slot; preview the exact removal before changing the real inventory.
    const preview = new core.Inventory(player).setItems(inventory.getCopiedItems());
    preview.deleted(COINS, affordable * PRICE, false);
    count = preview.getAddableAmount(delivery);
  }
  if (count <= 0) {
    inventory.full();
    return;
  }
  inventory.deleteNumber(COINS, count * PRICE);
  inventory.add(delivery.setAmount(count));
}

function openAmount({ player, npc }, resume) {
  const manager = player.getDialogueManager();
  const held = manager.getCurrent();
  const teleportSerial = player.getTeleportSerial();
  unlockShortcut(player);
  player.setEnteredAmountAction({
    acceptsZero: true,
    execute(amount) {
      if (manager.getCurrent() !== held) return;
      if (membersWorld() && Number.isSafeInteger(amount) && amount > 0 &&
          player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn() &&
          player.getTeleportSerial() === teleportSerial && npc.isRegistered() &&
          player.getPrivateArea() === npc.getPrivateArea() &&
          player.getLocation().isWithinDistance(npc.getLocation(), 1)) {
        buy(player, amount);
      }
      resume();
    },
    cancel() {
      if (manager.getCurrent() === held) resume();
    },
  });
  player.getPacketSender().sendEnterAmountPrompt("Enter amount:");
}

function buyShortcut(event) {
  if (!isRick(event)) return false;
  const { player, npcId } = event;
  if (!membersWorld() || player.getAttribute(SHOP_OPENED_ATTRIBUTE) !== true) return false;
  const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder();
  if (coinsOf(player) < PRICE) {
    chain.add(new NpcDialogue(0, npcId, `It looks like you can't afford any crystals. They cost ${PRICE} coins each.`));
  } else {
    chain.add(new ActionDialogue(0, { execute: () => openAmount(event, () => {
      player.getPacketSender().sendInterfaceRemoval();
    }) }, true));
  }
  player.getDialogueManager().startDialogues(chain);
  return true;
}

function action(event) {
  if (!isRick(event)) return;
  if (event.step?.type === "end" && event.step.reason === "members" && !membersWorld()) {
    showMembersNotice(event.player);
    return;
  }
  if (event.text !== BUY_ACTION) return;
  if (!membersWorld()) {
    event.steps = [{ npc: MEMBERS_REFUSAL }, { type: "end", reason: "members" }];
  } else if (coinsOf(event.player) >= PRICE) {
    event.wait = (resume) => openAmount(event, resume);
  }
}

function init(api) {
  core = api.core;
}

module.exports = {
  name: "RickEscapeCrystals",
  description: "Rick in the Wizards' Tower sells escape crystals on members worlds through Talk-to and the unlocked Buy-crystals shortcut. The price is 75,000 coins until the updated dialogue is imported.",
  register(api) {
    init(api);
    api.persistAttribute(SHOP_OPENED_ATTRIBUTE, false);
    api.onPlayerLogin(syncUnlock);
    api.onNpcInteraction("Rick", { "Buy-crystals": buyShortcut });
    api.onNpcDialogueCondition(condition);
    api.onCustomEvent("npc-dialogue:menu", freeWorldPitch);
    api.onCustomEvent("npc-dialogue:action", action);
  },
};
