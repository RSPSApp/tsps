/**
 * The Combatant, Craftsman and Gatherer scrolls (Wiki, each scroll's page): reading one picks three
 * of its skills for good and uses the scroll up; from then on experience in one of the three also
 * gives 50% of it in each of the other two.
 *
 * As recorded (rsprox 3275, rev 234): Read shows the scroll's box, then three list menus
 * (interface 187, script 217), the picked skills marked and "Start Again" below them. Ours: the third
 * pick asks first ("Yes!" / "No.", Wiki: the 22 October 2025 change added a confirmation when selecting
 * the three skills; rsprox 3275 predates it), "No." shows the menu again with the first two picks, and
 * what a click on a picked or blank row does (the menu is shown again).
 */
const Common = require("./Common.GridMaster");

const { scrolls } = Common.DATA;
/** Saved: scroll item name -> its three skills. */
const BONDS_ATTRIBUTE = "gridmaster:skill-bonds";
const PICKS = 3;
const START_AGAIN = "Start Again";
const MENU_GROUP = 187;
const MENU_ROWS = (MENU_GROUP << 16) | 3;
const RESET_SCRIPT = 2524;
const MENU_SCRIPT = 217;

/** Players with a list menu open: player -> { scroll, picked }. */
const menus = new WeakMap();
/** Players whose shared experience is being added, so a share is never shared again. */
const granting = new WeakSet();

function bondsOf(player) {
  return player.getAttribute(BONDS_ATTRIBUTE) ?? {};
}

function label(skill) {
  // The client's name for the skill; the enum's is RUNECRAFTING.
  if (skill === "RUNECRAFTING") return "Runecraft";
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

/** Sets the bond if the scroll is still held and unused; uses it up. */
function bind(player, scroll, picked) {
  const id = Common.core.CacheDefinitions.getObjId(scrolls.items[scroll].gameval);
  const inventory = player.getInventory();
  if (bondsOf(player)[scroll] || !inventory.contains(id)) return false;
  player.setAttribute(BONDS_ATTRIBUTE, { ...bondsOf(player), [scroll]: [...picked] });
  inventory.deleteNumber(id, 1);
  inventory.refreshItems();
  const names = picked.map(label);
  const text = Common.message("bonded", { first: names[0], second: names[1], third: names[2] });
  Common.unlock(player, "experience", () => {
    player.sendMessage(text);
    const { DialogueChainBuilder, StatementDialogue } = Common.core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text)));
  });
  return true;
}

/** The list menu's rows: the scroll's skills, those picked marked, then a blank and Start Again. */
function rows(scroll, picked) {
  const skills = scrolls.items[scroll].skills.map((skill) => {
    const at = picked.indexOf(skill);
    return at < 0 ? label(skill) : `Choice ${at + 1} : ${label(skill)}`;
  });
  return picked.length ? [...skills, " ", START_AGAIN] : skills;
}

function openMenu(player, scroll, picked) {
  const sender = player.getPacketSender();
  const options = rows(scroll, picked);
  sender.sendClientScript(RESET_SCRIPT, -1, -1).sendInterface(MENU_GROUP);
  sender.sendClientScript(MENU_SCRIPT, Common.message(`link${picked.length + 1}`), options.join("|"), 0);
  sender.sendInterfaceFlagsRange(MENU_ROWS, 0, options.length - 1, 1);
  menus.set(player, { scroll, picked });
}

/** A row of the open list menu. Picked rows and the blank one ask again. */
function select(event) {
  if (event.buttonId !== MENU_ROWS) return;
  const { player } = event;
  const open = menus.get(player);
  if (!open || !Common.isPlaying(player)) return;
  event.handled = true;
  const { scroll, picked } = open;
  const index = event.slot ?? event.action;
  const skill = scrolls.items[scroll].skills[index];
  let next = picked;
  if (picked.length && index === scrolls.items[scroll].skills.length + 1) next = [];
  else if (skill && !picked.includes(skill)) next = [...picked, skill];
  menus.delete(player);
  if (next.length < PICKS) {
    openMenu(player, scroll, next);
    return;
  }
  player.getPacketSender().sendInterfaceRemoval();
  confirmBind(player, scroll, picked, next);
}

/** The third pick, asked for first: "Yes!" binds the three skills, "No." shows the menu again with the first two. */
function confirmBind(player, scroll, picked, skills) {
  const { DialogueChainBuilder, OptionDialogue } = Common.core;
  const confirm = new OptionDialogue(1, {
    executeOption: (option) => {
      player.getPacketSender().sendInterfaceRemoval();
      if (Number(option) === 1) bind(player, scroll, skills);
      else openMenu(player, scroll, picked);
    },
  }, "Yes!", "No.").setTitle(Common.message("confirmBind", { skills: skills.map(label).join(", ") }));
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(confirm));
}

/**
 * `interface:closed`: the menu is the client's shared list menu (187: the relic teleports, rings and
 * obelisks use it too), so a closed one must not keep claiming clicks.
 */
function closed({ player, interfaceId }) {
  if (interfaceId === MENU_GROUP) menus.delete(player);
}

/** Read: the scroll's box, then the first of three list menus. */
function read({ player }, scroll) {
  if (!Common.isPlaying(player)) return false;
  if (bondsOf(player)[scroll]) {
    player.sendMessage(Common.message("alreadyBonded"));
    return true;
  }
  const { CacheDefinitions, DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = Common.core;
  const { gameval, kind } = scrolls.items[scroll];
  const text = Common.message("scroll", { kind });
  player.sendMessage(text);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, CacheDefinitions.getObjId(gameval), text),
    new ActionDialogue(1, { execute: () => {
      player.getPacketSender().sendInterfaceRemoval();
      openMenu(player, scroll, []);
    } }),
  ));
  return true;
}

module.exports = function attach(api) {
  api.persistAttribute(BONDS_ATTRIBUTE, {});
  api.onCustomEvent("skills:experience-gained", gained);
  api.onInterfaceActionClick(select);
  api.onCustomEvent("interface:closed", closed);
  for (const scroll of Object.keys(scrolls.items)) api.onItemAction(scroll, { Read: (event) => read(event, scroll) });
};

Object.assign(module.exports, { gained, select, closed, bind, read, rows, BONDS_ATTRIBUTE, MENU_ROWS });
