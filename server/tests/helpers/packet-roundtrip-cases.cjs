"use strict";
// The packet round-trip's sample table (tests/player-sdk-packet-roundtrip.test.cjs), in one place so the audit
// (scripts/player-sdk-audit.cjs) can count it without running the tests:
//   CASES             state methods run with sample arguments on the real PacketSender (sampled)
//   FIELD_ASSERTED    sampled methods whose frames are decoded back and a field compared with the recorded value
//   NOT_RUN           state methods with no sample, each with the reason (excluded)
//   NO_FRAME          sampled methods allowed to write no frame of their own, with the reason
//   NO_MIRROR_CHANGE  sampled methods allowed to leave the mirror as it was for the sample, with the reason

const UID = (161 << 16) | 16;

// Sample arguments per `state` method (what a plugin would pass).
const CASES = {
  sendVarbit: [10, 3], sendConfig: [11, 5], sendVarpLong: [12, 7n],
  sendInterface: [123], sendSubInterface: [UID, 12], mountSubInterface: [UID, 12, 1], closeSubInterface: [UID], closeSubInterfaceMount: [UID, 12],
  sendInterfaceRemoval: [], closeInterface: [], closeInterruptibleInterfaces: [], closeChatboxFor: [UID],
  sendChatboxInterface: [162], sendRootInterface: [161, 1], sendSidebarInterface: [1, 149], sendTabInterface: [3, 149], sendWalkableInterface: [100],
  sendMagicTabInterface: [218], sendInterfaceSet: [123, [149]], sendString: ["hello", 100, 5], clearInterfaceText: [100, 5],
  sendInterfaceDisplayState: [UID, true], sendInterfaceItems: [100, [{ id: 995, amount: 5 }]], sendItemOnInterface: [100, 5, 995, 3],
  sendItemOnInterfaces: [[[100, 5, 995, 3]]], clearItemOnInterface: [100, 5],
  sendInventory: [], sendInventorySlot: [0, 995, 5], sendMessage: ["hello"], sendTypedMessage: [3, "a typed line", "someone"],
  sendPublicChat: ["hi all", "Someone", 4], sendRequestMessage: [4, "wants to trade", "Someone", 2],
  sendEnterAmountPrompt: ["How many?"], sendEnterInputPrompt: ["Name?"], abortInputPrompt: [],
  sendCreationMenu: [{ title: "Make", items: [{ index: 0, id: 995, name: "Coins" }] }], closeCreationMenu: [],
  sendWorldEntityHint: [3], clearHintArrow: [], sendEntityHintRemoval: [], sendProjectile: [],
  sendInteractionMode: ["use", 1], sendResetInteractionMode: [], sendPlayerOption: ["Attack", 1, false],
  sendHideNpcOps: [[1]], sendHideObjOps: [[1]], sendMultiIcon: [1], sendRunEnergy: [], sendRunStatus: [], sendSpecialAttackState: [true],
  sendQuickPrayersState: [true], sendTab: [3], sendDestination: [3200, 3200], sendChatOptions: [0, 0, 0],
};

// state methods with no sample case here, and why. Each is covered another way, or cannot be run on a stub player.
const NOT_RUN = {
  replayVarps: "replays the sender's own saved varps on login; the mirror seeds them from sentVarps() in track(), tested in agent-travel-multiloc",
  sendConfiguredInterface: "needs a configured interface layout from the game's interface plugins (a full world); the widget packets it sends are decoded below",
  sendItemContainer: "writes the item container packet from a live Container; the mirror reads it through the wire tap (ClientWidgets) and sendInventory above",
  sendInventoryStopTransmit: "takes a live inventory id the sender tracks; its record is the inverse of sendInventory above",
  sendBankSnapshot: "reads the live bank of a real player; the bank packets are decoded in player-sdk-shop-trade-decode.test.cjs",
  sendSpecialMessage: "takes the client's special chat-type objects (clan, trade); the other chat methods above cover the chat record",
  sendPrivateMessage: "takes a packed text buffer and the core's Misc.textUnpack; the chat record is the same as sendPublicChat above",
  sendGraphic: "needs a live Entity with a position to build the packet; presentation of a graphic is recorded as an event",
  sendGlobalGraphic: "needs a live Position; recorded as an event",
  sendPositionalHint: "needs a live Position",
  sendEntityHint: "needs a live Entity", sendPlayerHint: "needs a live Player",
  sendInteractionOption: "needs the live NPC/loc definition it labels; sendPlayerOption above covers the option record",
  updateSpecialAttackOrb: "needs the player's live special attack bar; sendSpecialAttackState above covers the record",
};

// Methods whose real encoder writes no packet of their own (they only update the sender's bookkeeping or send via another method).
const NO_FRAME = {
  closeInterface: "closes tracked interfaces by calling the removal methods; it writes no packet itself",
  closeInterruptibleInterfaces: "closes tracked interfaces by calling the removal methods; it writes no packet itself",
  abortInputPrompt: "clears the prompt on the client side by a widget close; the record is the prompt state",
  closeSubInterfaceMount: "closes only what the sender tracked as mounted; the stub player has nothing mounted, so no close packet",
  sendInterfaceRemoval: "closes only tracked interfaces; with none open the sender writes no packet (its record is tested through sendInterface in the mirror log)",
  closeChatboxFor: "closes only a chatbox the sender tracked as open for that target",
  sendCreationMenu: "the production menu is a custom interface the sender opens through the game's interface plugins; the mirror record is the menu itself",
  sendPlayerOption: "the option packet is sent only for a live attack/follow option set; the record is the options map",
  sendProjectile: "sample call has no live entity to fire from; the record is covered by the event log",
};
// Methods whose mirror record does not change anything the mirror holds for the sample call.
const NO_MIRROR_CHANGE = {
  closeSubInterfaceMount: "records the close through closeSubInterface; with nothing mounted the call changes nothing",
  sendInventorySlot: "a slot update of an inventory that is not mounted for this stub player",
  sendRunEnergy: "the run orb is read from the live player at call time; the stub player holds no energy",
  sendRunStatus: "the run flag is read from the live player at call time; the stub player holds no run state",
  sendHideNpcOps: "recorded as an event only", sendHideObjOps: "recorded as an event only",
  closeInterface: "closes tracked interfaces through the removal methods; nothing is open on the stub player",
  closeChatboxFor: "nothing is open for the target on the stub player",
  clearInterfaceText: "text records only exist for text that was set on the client",
};

// Sampled methods whose frames the round-trip decodes back, comparing a field with the sample's value. Only the widget packets the
// decoder reads (ClientWidgets) are here; varps, varbits and the other state methods are recorded from the sender's calls, so a
// round-trip shows a frame was written and the mirror changed, not that a field decoded from the bytes is right.
const FIELD_ASSERTED = ["sendInterfaceDisplayState", "sendItemOnInterface"];

module.exports = { UID, CASES, NOT_RUN, NO_FRAME, NO_MIRROR_CHANGE, FIELD_ASSERTED };
