/**
 * Viero's redberry antelope (Wiki: Viero, Marla, Redberry antelope; Transcript:Viero, Transcript:Marla), at the
 * Hueycoatl's Darkfrost camp. Viero asks for raw sunlight antelope cooked with redberries, Marla makes the dish from
 * both, and Viero takes it for no reward but the Raging Echoes task "Give a Dwarf Redberry Antelope". The dialogue
 * is the Wiki's, played by NpcDialogues; this picks the variants by progress (0 none, 1 asked, 2 made, 3 given) and
 * does the exchanges at the lines the transcripts hand over at. No rsprox recording: the lines' timing is ours.
 */
const ATTRIBUTE = "viero:redberry-antelope";
const TASK = "give-a-dwarf-redberry-antelope";
const VIERO = 14002, MARLA = 13999;
const ASKED_LINE = "Wonderful, thank you! I can't wait to try this!";
const MADE_LINE = "That should do it... I think.";
const GIVEN_LINE = "interesting and complex. Definitely an experience.";
const BOTH = "If the player has both requested ingredients:";
const AGAIN = "I need another redberry antelope.";
const NEITHER = "If the player doesn't have raw sunlight antelope and Redberries in their inventory:";
let core, emit;


const progress = (player) => Number(player.getAttribute(ATTRIBUTE)) || 0;
const names = (player, name) => player.getInventory().getValidItems().filter((item) => item.getDefinition().getName() === name && !item.getDefinition().isNoted?.());
const has = (player, name) => names(player, name).length > 0;

function variant({ player, npcId }) {
  const state = progress(player);
  if (npcId === VIERO) {
    // Given once, a spare dish stays: he has had enough (Transcript:Viero; which talk plays then is inferred).
    if (state >= 3) return "standard-dialogue-after-giving-him-redberry-antelope";
    if (has(player, "Redberry antelope")) return "standard-dialogue-with-redberry-antelope-in-the-inventory";
    if (state >= 1) return "standard-dialogue-subsequent-dialogue-after-choosing-yes";
    return has(player, "Raw sunlight antelope") ? "standard-dialogue-with-raw-sunlight-antelope-in-inventory" : null;
  }
  if (npcId === MARLA) {
    if (state >= 3) return "after-accepting-viero-s-request-after-giving-viero-the-redberry-antelope";
    if (state >= 2) return "after-accepting-viero-s-request-after-obtaining-the-redberry-antelope";
    return state >= 1 ? "after-accepting-viero-s-request" : null;
  }
  return null;
}

function condition({ player, npcId, text }) {
  if (npcId !== MARLA || (text !== BOTH && text !== NEITHER)) return null;
  const both = has(player, "Raw sunlight antelope") && has(player, "Redberries");
  return text === BOTH ? both : !both;
}

/** Marla's "{{tact|above}}": the replacement runs the first request's chain again, so a lost dish can be remade. */
function again(choice) {
  if (choice.npcId !== MARLA || choice.option !== AGAIN) return;
  const request = {
    player: choice.player, npc: choice.npc, npcId: MARLA,
    variant: { page: "Marla", variant: "after-accepting-viero-s-request" },
    select: (steps) => {
      const chain = steps.find((step) => step.type === "choice")?.options.find((option) => option.text === "I have a request from the guard over there.");
      return chain ? [{ player: AGAIN }, ...chain.steps.slice(1)] : [];
    },
  };
  emit("npc-dialogue:start", request);
  choice.end = !!request.handled;
}

function line(event) {
  const { player, npcId, text } = event;
  if (npcId === VIERO && text === ASKED_LINE && progress(player) < 1) player.setAttribute(ATTRIBUTE, 1);
  else if (npcId === VIERO && String(text).includes(GIVEN_LINE)) {
    event.after = () => { // once the player continues past the line, as other dialogue tasks
      const dish = names(player, "Redberry antelope")[0];
      if (!dish) return;
      player.getInventory().deleteNumber(dish.getId(), 1);
      player.setAttribute(ATTRIBUTE, 3);
      emit("league:complete-task", { player, id: TASK });
    };
  } else if (npcId === MARLA && String(text).startsWith(MADE_LINE)) {
    const raw = names(player, "Raw sunlight antelope")[0], berries = names(player, "Redberries")[0];
    if (!raw || !berries) return;
    player.getInventory().deleteNumber(raw.getId(), 1);
    player.getInventory().deleteNumber(berries.getId(), 1);
    player.getInventory().adds(core.ItemIdentifiers.REDBERRY_ANTELOPE, 1);
    player.setAttribute(ATTRIBUTE, Math.max(2, progress(player)));
  }
}

module.exports = {
  name: "RedberryAntelope",
  description: "Viero's redberry antelope request: Marla cooks it from raw sunlight antelope and redberries.",
  members: true,
  register(api) {
    core = api.core;
    emit = api.emitCustomEvent.bind(api);
    api.persistAttribute(ATTRIBUTE, 0);
    api.onNpcDialogueVariant(variant);
    api.onNpcDialogueCondition(condition);
    api.onCustomEvent("npc-dialogue:line", line);
    api.onCustomEvent("npc-dialogue:choice", again);
  },
};
