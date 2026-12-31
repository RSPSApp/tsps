// Reading and answering chatbox dialogues.

// Options come either from a DialogueManager OptionDialogue or a plugin's sendMultiChatboxPrompt.
// The open dialogue as the player SDK reads it (sdk.getDialog).
const { readDialogue } = require("../../player-sdk/runtime/Sdk.PlayerSdk");

// An options box's question ("Start the Cook's Assistant quest?") is its `text`, as every other
// box's words are, so code reading `text` for each box sees it; the client shows "Select an
// Option" when the box has no question. `title` stays for readers that used it.
const NO_QUESTION = "Select an Option";
const optionsDialogue = (dialogue) => dialogue?.kind === "options"
  ? { ...dialogue, text: dialogue.title ?? NO_QUESTION }
  : dialogue;
// "Start the Cook's Assistant quest?" Yes. | No.: an options box in one line, for errors.
const describeOptions = (dialogue) =>
  `${dialogue.text && dialogue.text !== NO_QUESTION ? `"${dialogue.text}" ` : ""}${dialogue.options.join(" | ")}`;

module.exports = function registerDialogueTools(ctx) {
  const { core, tool, z, player, find, send, status, sleepTicks, inputPrompt, heldOnInterface } = ctx;
  const { MultiChatboxPrompt, OptionDialogue, ActionDialogue } = core;
  const SEARCHED = { item: "item", npc: "NPC" };
  const instruction = ({ kind, search }) => ({
    amount: "An enter-amount box is open: answer it with dialogue_amount.",
    text: "A box asking you to type is open: answer it with dialogue_text.",
    search: `A search is open: answer it with dialogue_text and the ${SEARCHED[search]}'s id, not its name. close_interface closes it.`,
  })[kind];
  // The conversation is held on an interface it opened (a letter, a designer, a shop). Use the interface, then close
  // it with close_interface when done; content decides whether the conversation then carries on or ends there.
  const heldNote = (name) => `The conversation is held on the ${name} interface it opened. Use it, then close it with close_interface when you are done.`;
  // An input box is what the player sees over whatever chat was there.
  const read = (p) => {
    const box = inputPrompt(p);
    if (box) return { ...box, text: instruction(box) };
    const held = heldOnInterface?.(p);
    return held ? { kind: "interface", interface: held, text: heldNote(held) } : optionsDialogue(readDialogue(core, p));
  };

  tool(
    "dialogue",
    "Read the open dialogue: kind (npc/player/statement/item/options), speaker, text (for options, the question the box asks), and options to pick from. Returns null when no dialogue is open. kind=amount, text or search: an input box is open, with its question when known; answer it with dialogue_amount or dialogue_text (a search takes an id). kind=interface: the conversation is held on an interface it opened (a letter, a designer); use it, then close it with close_interface when you are done. Internal timed actions return kind=other; wait_ticks instead of continuing them.",
    { player },
    ({ player: username }) => read(find(username))
  );

  tool(
    "dialogue_continue",
    "Click to continue the open dialogue (\"Click here to continue\"), then return the next dialogue (null if it ended) and player status.",
    { player },
    async ({ player: username }) => {
      const p = find(username);
      const box = inputPrompt(p);
      if (box) throw new Error(instruction(box));
      const held = heldOnInterface?.(p);
      if (held) throw new Error(heldNote(held));
      const dialogue = optionsDialogue(readDialogue(core, p));
      if (!dialogue) throw new Error("No dialogue is open");
      if (dialogue.kind === "options") throw new Error(`This box asks you to choose; pick an option with dialogue_choose: ${describeOptions(dialogue)}`);
      if (p.getDialogueManager().getCurrent() instanceof ActionDialogue) {
        throw new Error("An automatic dialogue action is running; wait with wait_ticks.");
      }
      const group = p.getPacketSender().getChatboxGroupId();
      const child = group === 217 || group === 231 ? 5 : group === 229 ? 4 : 0;
      send(p, { type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 });
      await sleepTicks(1);
      return { dialogue: read(find(username)), ...status(find(username)) };
    }
  );

  tool(
    "dialogue_choose",
    "Pick an option in the open options dialogue by its text (exact or partial, e.g. \"Yes\") or its 1-based number, then return the next dialogue and player status.",
    { player, option: z.union([z.string().min(1), z.number().int().min(1).max(5)]) },
    async ({ player: username, option }) => {
      const p = find(username);
      const box = inputPrompt(p);
      if (box) throw new Error(instruction(box));
      const held = heldOnInterface?.(p);
      if (held) throw new Error(heldNote(held));
      const dialogue = optionsDialogue(readDialogue(core, p));
      if (dialogue?.kind !== "options") throw new Error(dialogue ? "This dialogue has no options; use dialogue_continue" : "No dialogue is open");
      const lower = String(option).toLowerCase();
      let index = typeof option === "number" ? option - 1 : dialogue.options.findIndex((o) => o.toLowerCase() === lower);
      if (index < 0) index = dialogue.options.findIndex((o) => o.toLowerCase().includes(lower));
      if (!dialogue.options[index]) throw new Error(`No option "${option}"; options: ${describeOptions(dialogue)}`);
      const prompt = MultiChatboxPrompt.getPending(p);
      const groupId = p.getPacketSender().getChatboxGroupId();
      send(p, (prompt || groupId === (OptionDialogue.OPTIONS_WIDGET_ID >>> 16))
        ? { type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }
        : { type: "widget_action", widgetId: groupId << 16, groupId, childId: 0, buttonNum: index + 1 });
      await sleepTicks(1);
      return { chose: dialogue.options[index], dialogue: read(find(username)), ...status(find(username)) };
    }
  );

  tool(
    "dialogue_amount",
    "Answer the open enter-amount prompt with a number (the native resume_countdialog).",
    { player, amount: z.number().int().min(0) },
    async ({ player: username, amount }) => {
      const p = find(username);
      if (!p.getEnteredAmountAction?.()) throw new Error("No enter-amount prompt is open");
      send(p, { type: "dialogue_amount", amount });
      await sleepTicks(1);
      return { amount, dialogue: read(find(username)), ...status(find(username)) };
    }
  );

  tool(
    "dialogue_text",
    "Answer the open text box (a name, a search word) and press Enter. An item or NPC search takes the id, e.g. \"4151\", not a name.",
    { player, text: z.string().min(1).max(80) },
    async ({ player: username, text }) => {
      const p = find(username);
      const box = inputPrompt(p);
      if (box?.kind !== "text" && box?.kind !== "search") throw new Error("No text box is open");
      // A search drops an answer that is not an id and closes unanswered, so it is refused here. "<id> <option>" picks a row's option.
      if (box.kind === "search" && !/^\d+( \d+)?$/.test(text)) throw new Error(instruction(box));
      send(p, { type: "dialogue_input", value: text });
      await sleepTicks(1);
      return { text, dialogue: read(find(username)), ...status(find(username)) };
    }
  );
};
