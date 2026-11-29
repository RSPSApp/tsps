/**
 * The Combatant, Craftsman and Gatherer scrolls (Wiki, each scroll's page): reading one picks three
 * of its skills for good and uses the scroll up; from then on experience in one of the three also
 * gives 50% of it in each of the other two. The picking menus and their text are this server's.
 */
const Common = require("./Common.GridMaster");

const { scrolls } = Common.DATA;
/** Saved: scroll item name -> its three skills. */
const BONDS_ATTRIBUTE = "gridmaster:skill-bonds";
/** Skills per menu page; the fifth option turns the page. */
const PAGE = 4;

/** Players whose shared experience is being added, so a share is never shared again. */
const granting = new WeakSet();

function bondsOf(player) {
  return player.getAttribute(BONDS_ATTRIBUTE) ?? {};
}

function label(skill) {
  return skill.charAt(0) + skill.slice(1).toLowerCase();
}

function gained({ player, skill, experience }) {
  if (!(experience > 0) || granting.has(player) || !Common.isPlaying(player)) return;
  const { Skill } = Common.core;
  for (const bond of Object.values(bondsOf(player))) {
    if (!bond.some((name) => Skill[name] === skill)) continue;
    granting.add(player);
    try {
      for (const name of bond) {
        // The gain already carries the rates.
        if (Skill[name] !== skill) player.getSkillManager().addExperience(Skill[name], experience * scrolls.share, false);
      }
    } finally {
      granting.delete(player);
    }
  }
}

function menu(player, title, options, choose) {
  const { OptionDialogue, DialogueChainBuilder } = Common.core;
  const dialogue = new OptionDialogue(0, { executeOption: (option) => choose(Number(option)) }, ...options);
  dialogue.setTitle(title);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(dialogue));
}

/** Sets the bond if the scroll is still held and unused; uses it up. */
function bind(player, scroll, picked) {
  const id = Common.core.CacheDefinitions.getObjId(scrolls.items[scroll].gameval);
  const inventory = player.getInventory();
  if (bondsOf(player)[scroll] || !inventory.contains(id)) return false;
  player.setAttribute(BONDS_ATTRIBUTE, { ...bondsOf(player), [scroll]: [...picked] });
  inventory.deleteNumber(id, 1);
  inventory.refreshItems();
  player.sendMessage(Common.message("bonded", { skills: picked.map(label).join(", ") }));
  return true;
}

function close(player) {
  player.getPacketSender().sendInterfaceRemoval();
}

function pick(player, scroll, picked = [], page = 0) {
  if (picked.length === 3) {
    menu(player, `Bond ${picked.map(label).join(", ")} for good?`, ["Yes.", "No."], (option) => {
      close(player);
      if (option === 1) bind(player, scroll, picked);
    });
    return;
  }
  const open = scrolls.items[scroll].skills.filter((skill) => !picked.includes(skill));
  const pages = Math.ceil(open.length / PAGE);
  const shown = open.slice((page % pages) * PAGE, (page % pages) * PAGE + PAGE);
  menu(player, `Choose a skill (${picked.length + 1} of 3)`, [...shown.map(label), "More..."], (option) => {
    if (option === shown.length + 1) pick(player, scroll, picked, page + 1);
    else if (shown[option - 1]) pick(player, scroll, [...picked, shown[option - 1]]);
  });
}

function read({ player }, scroll) {
  if (!Common.isPlaying(player)) return false;
  if (bondsOf(player)[scroll]) player.sendMessage(Common.message("alreadyBonded"));
  else pick(player, scroll);
  return true;
}

module.exports = function attach(api) {
  api.persistAttribute(BONDS_ATTRIBUTE, {});
  api.onCustomEvent("skills:experience-gained", gained);
  for (const scroll of Object.keys(scrolls.items)) api.onItemAction(scroll, { Read: (event) => read(event, scroll) });
};

Object.assign(module.exports, { gained, pick, bind, read, BONDS_ATTRIBUTE });
