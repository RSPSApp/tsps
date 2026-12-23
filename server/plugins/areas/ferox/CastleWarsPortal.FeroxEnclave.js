/**
 * The Castle Wars portal just outside The Old Nite pub (docs/ferox-enclave.md). "Enter" warns that
 * nothing at Castle Wars brings you back, then asks; "Yes" lands you in the lobby with the answer
 * and the teleport sound (rsprox.com 728aadba6aac4523a418204b50b283c2 ticks 5374-5380).
 * Free-to-play worlds can come back through the lobby's double doors; the return destination,
 * prompt text and timing are our choices.
 */
const { died } = require("../../world/Landing");
const { Location } = require("../../../src/main/typescript/elvarg/game/model/Location");
const Ferox = require("./Common.FeroxEnclave");

const LOBBY = new Location(2440, 3089, 0);
// Inferred from 22 recorded arrivals covering 18 of the square's 49 tiles.
const LOBBY_SPREAD = 3;
const QUESTION = "Teleport to Castle Wars?";
const WARNING = `${QUESTION}<br>There is no portal at Castle Wars to return you to the Enclave.`;
const TELEPORT_SOUND = 200;

// The return location and the question's wording/timing are TSPS choices, not captures.
const RETURN = require('./FreeForAll.FeroxEnclave').RETURN;

function returnToFerox(player, origin) {
  if (!player.getLocation().equals(origin) || Ferox.core.WorldDefinition.isMembersWorld()) return;
  Ferox.later(player, 1, () => {
    if (!died(player) && player.getLocation().equals(origin) && !Ferox.core.WorldDefinition.isMembersWorld()) player.moveTo(RETURN.clone());
  });
}

function useLobbyDoor(request) {
  if (request.handled || Ferox.core.WorldDefinition.isMembersWorld()) return;
  const { LARGE_DOOR_98, LARGE_DOOR_99 } = Ferox.core.ObjectIdentifiers;
  if (request.objectId !== LARGE_DOOR_98 && request.objectId !== LARGE_DOOR_99) return;
  const location = request.object.getLocation();
  if (location.getZ() !== 0 || location.getX() < 2430 || location.getX() > 2450
      || location.getY() < 3080 || location.getY() > 3100) return;
  request.handled = true;
  const origin = request.player.getLocation().clone();
  Ferox.api.sendMultiChatboxPrompt(request.player, 'Return to the Ferox Enclave?',
    'Yes.', player => returnToFerox(player, origin), 'No.', () => {});
}

function teleport(player) {
  Ferox.clearBusy(player);
  player.smartMove(LOBBY, LOBBY_SPREAD);
  player.getPacketSender().sendSound(TELEPORT_SOUND, 1, 0);
}

function enter({ player }) {
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = Ferox.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, WARNING),
    new ActionDialogue(1, {
      execute: () => {
        Ferox.holdBusy(player);
        Ferox.api.sendMultiChatboxPrompt(player, QUESTION,
          "Yes", teleport,
          "No", () => Ferox.clearBusy(player));
      },
    }),
  ));
}

module.exports = function attachCastleWarsPortal(api) {
  api.onObjectInteraction("Castle Wars portal", { Enter: enter });
  api.onCustomEvent("door:toggle", useLobbyDoor);
};

Object.assign(module.exports, { enter, teleport, LOBBY, LOBBY_SPREAD, WARNING });
