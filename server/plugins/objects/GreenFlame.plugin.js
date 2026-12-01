/**
 * The green flame near the Salvager Overlook (Varlamore): Inspect shows its message box.
 * rsprox 1106 t3315: the box on arrival, with no animation or sound.
 */
const GREEN_FLAME = 55099; // a "Campfire"; told from the others by its id
const LINE = "The flames of the campfire burn through strange magic. You find them quite alluring.";

let api = null;

function inspect({ player, objectId }) {
  if (objectId !== GREEN_FLAME) return false;
  api.core.StatementDialogue.send(player, LINE);
  // "green-flame:inspected" { player }.
  api.emitCustomEvent("green-flame:inspected", { player });
  return true;
}

module.exports = {
  name: "GreenFlame",
  description: "The green campfire near the Salvager Overlook can be inspected.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onObjectInteraction("Campfire", { Inspect: inspect });
  },
};
