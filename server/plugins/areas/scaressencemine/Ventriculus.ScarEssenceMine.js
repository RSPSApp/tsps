"use strict";

/**
 * Mining the amalgamations and working Ventriculus, the abyssal extractor. Each chunk put in an opening is five tainted
 * essence, up to 500,000; two make one noted pure essence for free at the essence orifice, one and a fee out of Hagus'
 * coffer make a runic extract at the extract orifice (Wiki).
 *
 * The Wiki gives the options, rates and limits and the orifice's notes, but no text for depositing, withdrawing, the
 * amount prompts or the refusals, and no capture has them: those lines are ours.
 */
const Common = require("./Common.ScarEssenceMine");

const { data, number } = Common;
let rocks;

function buildRocks() {
  const { ItemIdentifiers, ObjectIdentifiers } = Common.core;
  return new Map(Object.entries(data.sizes).map(([loc, size]) => [ObjectIdentifiers[loc], {
    objectName: "Amalgamation", ...data.rock, oreId: ItemIdentifiers.TAINTED_ESSENCE_CHUNK, amountByLevel: data.amountByLevel,
    countEach: true, silent: true, fullName: "tainted essence", ...size,
  }]));
}

function mine(event) {
  const rock = rocks.get(event.object.getId());
  if (!rock) return false;
  if (Common.allowed(event.player)) {
    Common.api.emitCustomEvent("mining:mine-rock", { player: event.player, object: event.object, rock, handled: false });
  }
  event.handled = true;
  return true;
}

function deposit({ player }) {
  if (!Common.allowed(player)) return true;
  const chunk = Common.core.ItemIdentifiers.TAINTED_ESSENCE_CHUNK;
  const held = Common.held(player, chunk);
  if (held <= 0) {
    Common.statement(player, "You don't have any tainted essence chunks to deposit.");
    return true;
  }
  const stored = Common.essence(player);
  const count = Math.min(held, Math.floor((data.essenceCapacity - stored) / data.essencePerChunk));
  if (count <= 0) {
    Common.statement(player, "Ventriculus can't hold any more tainted essence.");
    return true;
  }
  player.getInventory().deleteNumber(chunk, count);
  Common.setEssence(player, stored + count * data.essencePerChunk);
  player.sendMessage(`You feed ${count === 1 ? "a tainted essence chunk" : `${count} tainted essence chunks`} to Ventriculus.`);
  return true;
}

function useChunkOnOpening(event) {
  const { ItemIdentifiers, ObjectIdentifiers } = Common.core;
  if (event.handled || event.objectId !== ObjectIdentifiers.VENTRICULUS_OPENING || event.itemId !== ItemIdentifiers.TAINTED_ESSENCE_CHUNK) return;
  event.handled = deposit(event);
}

/** Wiki (Ventriculus opening): inspecting it has Hagus say how much tainted essence is stored. */
function inspectOpening({ player }) {
  if (Common.allowed(player)) Common.hagusSays(player, `Ventriculus is holding ${number(Common.essence(player))} of your tainted essence.`);
  return true;
}

function withdrawEssence({ player }) {
  if (!Common.allowed(player)) return true;
  if (Common.essence(player) < data.essencePerPureEssence) Common.statement(player, "Ventriculus doesn't have enough tainted essence.");
  else Common.askAmount(player, "How much pure essence would you like to withdraw?", takePureEssence);
  return true;
}

function takePureEssence(player, wanted) {
  const noted = Common.core.ItemDefinition.forId(Common.core.ItemIdentifiers.PURE_ESSENCE).getNoteId();
  const amount = Math.min(wanted, Math.floor(Common.essence(player) / data.essencePerPureEssence));
  if (!(amount > 0)) return;
  const count = Common.roomFor(player, noted, amount);
  if (count <= 0) {
    player.sendMessage(Common.NO_ROOM);
    return;
  }
  Common.setEssence(player, Common.essence(player) - count * data.essencePerPureEssence);
  Common.give(player, noted, count);
}

function withdrawExtract({ player }) {
  if (!Common.allowed(player)) return true;
  if (Common.essence(player) <= 0) {
    Common.statement(player, "Ventriculus doesn't have any tainted essence.");
    return true;
  }
  // Extracts are paid for out of the coffer, so a locked Bank PIN asks here as it does there.
  if (!Common.cofferUnlocked(player, () => withdrawExtract({ player }))) return true;
  Common.api.sendMultiChatboxPrompt(player, "Which extract would you like?",
    ...Common.extracts.flatMap((extract) => [`${extract.name} (${number(extract.cost)} coins)`, () => askExtracts(player, extract)]),
    "Cancel.", () => player.getPacketSender().sendInterfaceRemoval());
  return true;
}

function askExtracts(player, extract) {
  if (Common.coffer(player) < extract.cost) {
    Common.statement(player, `There aren't enough coins in the coffer. A ${extract.name.toLowerCase()} costs ${number(extract.cost)} coins.`);
    return;
  }
  Common.askAmount(player, "How many extracts would you like?", (_, wanted) => takeExtracts(player, extract, wanted));
}

function takeExtracts(player, extract, wanted) {
  const amount = Math.min(wanted, Common.essence(player), Math.floor(Common.coffer(player) / extract.cost));
  if (!(amount > 0)) return;
  const count = Common.roomFor(player, extract.itemId, amount);
  if (count <= 0) {
    player.sendMessage(Common.NO_ROOM);
    return;
  }
  Common.setEssence(player, Common.essence(player) - count);
  Common.setCoffer(player, Common.coffer(player) - count * extract.cost);
  Common.give(player, extract.itemId, count);
}

/** Hagus' notes beside the extract orifice, a page an extract (Wiki: Extract orifice). */
function readNotes({ player }) {
  if (!Common.allowed(player)) return true;
  const { DialogueChainBuilder, ItemStatementDialogue, StatementDialogue } = Common.core;
  const chain = new DialogueChainBuilder()
    .add(new StatementDialogue(0, "Next to the Ventriculus, you find some scribbled notes. Presumably written by Hagus."));
  Common.extracts.forEach((extract, index) => chain.add(
    new ItemStatementDialogue(index + 1, extract.itemId, `${extract.notes} Cost: ${number(extract.cost)} coins`)));
  player.getDialogueManager().startDialogues(chain);
  return true;
}

function attach(api) {
  rocks = buildRocks();
  api.onObjectInteraction("Amalgamation", { Mine: mine });
  api.onObjectInteraction("Ventriculus opening", { Deposit: deposit, Inspect: inspectOpening });
  api.onItemOnObject(useChunkOnOpening, { noted: false });
  api.onObjectInteraction("Essence orifice", { Withdraw: withdrawEssence });
  api.onObjectInteraction("Extract orifice", { Withdraw: withdrawExtract, Inspect: readNotes });
}

module.exports = { attach };
