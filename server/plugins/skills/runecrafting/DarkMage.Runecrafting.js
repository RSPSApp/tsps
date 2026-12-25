/**
 * The Abyss's Dark Mage by NPC Contact (docs/npc-contact.md): his greeting, then the menu his page has under "I need your
 * help with something.". rsprox 1840 (ticks 9765-9778) and 1850 (417-425), rev 227: the menu comes back after an answer
 * without what was just asked and with "Thanks." last; the pouches are repaired on his "Fine. ..." line.
 *
 * The words, and the pages' conditions and hand-overs (DialogueHandouts.plugin.js, Pouches.Runecrafting.js), are those of
 * his page.
 */
const Pouches = require("./Pouches.Runecrafting");
const { CONTACT_SELECTED, CONTACTS, answerContact, live } = require("../../interface/npccontact/Contacts.NpcContact");

const HELP = "I need your help with something.";
const REPAIR = "Can you repair my pouches?";
const POUCH = "Can I have a new essence pouch?";
const NOTHING = "Actually, I don't need anything right now.";
const THANKS = "Thanks.";
const GREETING = "What do you want? Can't you see I'm busy?";
const GREETING_NEAR = "What do you want? And why are you using that spell to contact me? I'm literally right here.";

const menuOf = (steps) => steps.find((step) => step.type === "choice");
const optionOf = (menu, text) => menu.options.find((option) => option.text === text);

/** A page's branch with its "shows other options" jumps, in its conditions too, played as `next`. */
function leadingTo(steps, next) {
  return steps.map((step) => {
    if (step.type === "jump") return next;
    return step.steps ? { ...step, steps: leadingTo(step.steps, next) } : step;
  });
}

const withoutJumps = (steps) => steps.filter((step) => step.type !== "jump");

/** The repair comes before the pouch by the spell (all nine first menus of 1840 and 1850), after it on his page. */
function repairFirst(options) {
  const repair = options.find(({ text }) => text === REPAIR), others = options.filter((option) => option !== repair);
  const at = others.findIndex(({ text }) => text === POUCH);
  if (repair) others.splice(at < 0 ? others.length : at, 0, repair);
  return others;
}

/** The menu, without what this talk has `asked`, and without repairs when nothing has decayed (the Wiki's menu has none). */
function ask(player, menu, asked) {
  const again = (text) => live(() => [ask(player, menu, [...asked, text])]);
  const repair = optionOf(menu, REPAIR).steps;
  const thanks = repair.findIndex((step) => step.player === THANKS);
  const options = menu.options
    .filter(({ text }) => text !== NOTHING && !asked.includes(text) && (text !== REPAIR || Pouches.hasDecayed(player)))
    .map((option) => (option.text === REPAIR
      ? { ...option, steps: [...repair.slice(0, thanks), again(REPAIR)] }
      : { ...option, steps: leadingTo(option.steps, again(option.text)) }));
  // His answer to either ends the talk (ours for "Actually, ...", whose answer by the spell no source shows).
  const nothing = optionOf(menu, NOTHING);
  const last = asked.length ? { text: THANKS, steps: withoutJumps(repair.slice(thanks)) } : { ...nothing, steps: withoutJumps(nothing.steps) };
  return { type: "choice", options: [...repairFirst(options), { ...last, saidWhenAlone: true }] };
}

/** With nothing else to ask him for, the last option is said without a menu (ours). */
function skipLoneOption(menu) {
  if (menu.options.some((option) => option.saidWhenAlone)) menu.direct = true;
}

/** His page's talk from the menu on. */
function contacted({ player, near }) {
  return {
    variant: "standard-dialogue",
    select(steps) {
      const help = optionOf(menuOf(steps), HELP).steps;
      return [{ npc: near ? GREETING_NEAR : GREETING }, ask(player, menuOf(help), [])];
    },
  };
}

function attach(api) {
  api.onCustomEvent(CONTACT_SELECTED, answerContact.bind(null, api, CONTACTS.DARK_MAGE, contacted));
  api.onCustomEvent("npc-dialogue:menu", skipLoneOption);
}

module.exports = { attach };
