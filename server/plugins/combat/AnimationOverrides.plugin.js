"use strict";

/**
 * Animation overrides for dying, Vengeance, alchemy and Astral Contact
 * (https://oldschool.runescape.wiki/w/Animation_overrides): the Trailblazer Reloaded and Raging
 * Echoes reward scrolls unlock them, and the cache's animation picker (interface 525) toggles them.
 * Alchemy, Vengeance and Astral Contact are picked from the spell's "Animation" option, the death
 * animation by asking Death (`death-animations:choose`). With several enabled, one is chosen at
 * random. The home teleport's overrides are HomeTeleports.plugin.js'.
 *
 * Ids are the cache's (gamevals): trailblazer_death_player_01 / trailblazer_spawn_player_01,
 * trailblazer_vengeance_spotanim_01, human_cast(low|high)lvlalchemy_fire, league_5_death_player_01
 * (leagues_5_death_trail), league_5_npc_contact (leagues_5_npc_contact) and their scroll reads.
 * Not from a capture.
 */

const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");

const PICKER = 525;
const PICKER_INIT = 7707;
const TOGGLE_CHILD = 8;
const TRANSMIT_OP1 = 1 << 1;
const CATEGORY_VARP = 4559;
const PICKER_ATTRIBUTE = "animation-picker:category";
/** The picker's entries after 0, the default (the DB rows' lists): a league's look. */
const RELOADED = 1;
const ECHOES = 2;
const reloadedScroll = (scroll, varbit) => ({ scroll, varbit, read: 10625, league: "Leagues IV: Trailblazer Reloaded" });

/**
 * Each list: the picker's DB row, its toggle varp, and per entry the scroll that unlocks it and what
 * tells the client so (a varbit, or for Astral Contact its bit of the unlock varp 4565).
 */
const KINDS = {
  death: { row: 4092, varp: 4561, name: "Death", hint: "This can be changed by speaking to Death inside his office.",
    entries: {
      [RELOADED]: reloadedScroll("TRAILBLAZER_RELOADED_DEATH_SCROLL", 17328),
      [ECHOES]: { scroll: "RAGING_ECHOES_DEATH_SCROLL", varbit: 17583, read: 11941, league: "Leagues V: Raging Echoes" },
    } },
  vengeance: { row: 4094, varp: 4562, name: "Vengeance", hint: "This can be changed from the Vengeance spell's Animation option.",
    entries: { [RELOADED]: reloadedScroll("TRAILBLAZER_RELOADED_VENGEANCE_SCROLL", 17327) } },
  alchemy: { row: 4095, varp: 4563, name: "Alchemy", hint: "This can be changed from the Alchemy spells' Animation option.",
    entries: { [RELOADED]: reloadedScroll("TRAILBLAZER_RELOADED_ALCHEMY_SCROLL", 17326) } },
  contact: { row: 4096, varp: 4564, name: "Astral Contact", hint: "This can be changed from the Astral Contact spell's Animation option.",
    entries: { 1: { scroll: "RAGING_ECHOES_ASTRAL_CONTACT_SCROLL", varp: 4565, read: 11887, league: "Leagues V: Raging Echoes" } } },
};
const SPELLS = { "vengeance": "vengeance", "low level alchemy": "alchemy", "high level alchemy": "alchemy",
  "astral contact": "contact", "npc contact": "contact" };

const DEATHS = {
  [RELOADED]: { animation: 10629, graphic: 2610, respawn: { animation: 10631, graphic: 2611 } },
  [ECHOES]: { animation: 11902, graphic: 3053 },
};
const VENGEANCE_GRAPHIC = 2605;
const ALCHEMY = {
  low: { animation: 10623, graphic: 2608 },
  high: { animation: 10624, graphic: 2609 },
};
const CONTACT = { animation: 11904, graphic: 3055 };

let core;

/** Entry 1's key predates the other entries, so it keeps its name. */
const unlockedKey = (kind, entry = 1) => `animation-override:${kind}-unlocked${entry === 1 ? "" : `-${entry}`}`;
const togglesKey = (kind) => `animation-override:${kind}-toggles`;
const unlocked = (player, kind, entry = 1) => player.getAttribute(unlockedKey(kind, entry)) === true;
const toggles = (player, kind) => Number(player.getAttribute(togglesKey(kind)) ?? 1);

/** The entry this use takes: one of those enabled and unlocked, at random; 0 is the default look. */
function pick(player, kind) {
  const mask = toggles(player, kind);
  const enabled = [0, ...Object.keys(KINDS[kind].entries).map(Number).filter((entry) => unlocked(player, kind, entry))]
    .filter((entry) => mask & (1 << entry));
  return enabled[Math.floor(Math.random() * enabled.length)] ?? 0;
}

function sendUnlock(player, kind, entry) {
  const { varbit, varp } = KINDS[kind].entries[entry];
  if (varbit) player.getPacketSender().sendVarbit(varbit, 1);
  // Bit 0 of the unlock mask is the Default entry, which live has set on every account.
  else player.getPacketSender().sendConfig(varp, 1 | (1 << entry));
}

function openPicker(player, kind) {
  const { row, varp, entries } = KINDS[kind];
  player.setAttribute(PICKER_ATTRIBUTE, row);
  player.getPacketSender()
    .sendConfig(CATEGORY_VARP, row)
    .sendConfig(varp, toggles(player, kind))
    .sendInterface(PICKER)
    .sendInterfaceFlagsRange((PICKER << 16) | TOGGLE_CHILD, 0, Math.max(...Object.keys(entries).map(Number)), TRANSMIT_OP1)
    .sendClientScript(PICKER_INIT);
}

/**
 * The spell icon's "Animation" option (op 10, as on the home teleport). Self-cast spells (Vengeance) are
 * taken by their cast handlers before the interface-click hook, so this listens to both.
 */
function spellAnimationOption(event) {
  if ((event.opId ?? event.action) !== 10) return;
  const packed = (event.groupId << 16) | (event.childId & 0xffff);
  const name = (event.spellName ?? CacheDefinitions.getSpellName(event.buttonId, event.itemId ?? -1)
    ?? CacheDefinitions.getSpellName(packed, event.itemId ?? -1) ?? "").toLowerCase();
  const kind = SPELLS[name];
  if (!kind) return;
  event.handled = true;
  openPicker(event.player, kind);
}

/** The picker's "Toggle": a locked animation, or the last one enabled, stays as it is. */
function toggle(event) {
  if (event.groupId !== PICKER || event.childId !== TOGGLE_CHILD || (event.opId ?? event.action ?? 1) !== 1) return;
  const { player, slot } = event;
  const row = player.getAttribute(PICKER_ATTRIBUTE);
  const kind = Object.keys(KINDS).find((key) => KINDS[key].row === row);
  if (!kind || (slot !== 0 && !KINDS[kind].entries[slot])) return;
  event.handled = true;
  const next = toggles(player, kind) ^ (1 << slot);
  if (next <= 0 || (slot > 0 && !unlocked(player, kind, slot))) return;
  player.setAttribute(togglesKey(kind), next);
  player.getPacketSender().sendConfig(KINDS[kind].varp, next);
}

/** The scroll's kind and entry. */
function scrollOf(itemId) {
  for (const [kind, { entries }] of Object.entries(KINDS)) {
    const entry = Object.keys(entries).map(Number).find((key) => core.ItemIdentifiers[entries[key].scroll] === itemId);
    if (entry !== undefined) return { kind, entry };
  }
  return null;
}

function readScroll({ player, itemId }) {
  const { kind, entry } = scrollOf(itemId);
  const { name, hint, entries } = KINDS[kind];
  const animationName = `<col=6f0000>${entries[entry].league} ${name} animation</col>`;
  const { DialogueChainBuilder, ItemStatementDialogue, OptionDialogue } = core;
  if (unlocked(player, kind, entry)) {
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId,
      `You have already unlocked the ${animationName}.`)));
    return;
  }
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, itemId, `This scroll contains the ability to override your ${name} animation.`),
    new OptionDialogue(1, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        const inventory = player.getInventory();
        if (Number(option) !== 1 || !inventory.contains(itemId)) return;
        inventory.deleteNumber(itemId, 1);
        player.performAnimation(new core.Animation(entries[entry].read));
        player.setAttribute(unlockedKey(kind, entry), true);
        sendUnlock(player, kind, entry);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId,
          `You feel empowered by the scroll and unlock the ${animationName}. ${hint}`)));
      },
    }, "Yes.", "No.").setTitle("Would you like to read the scroll?"),
  ));
}

function sendState({ player }) {
  for (const [kind, { varp, entries }] of Object.entries(KINDS)) {
    player.getPacketSender().sendConfig(varp, toggles(player, kind));
    for (const entry of Object.keys(entries).map(Number)) {
      if (unlocked(player, kind, entry)) sendUnlock(player, kind, entry);
      else if (entries[entry].varp) player.getPacketSender().sendConfig(entries[entry].varp, 1);
    }
  }
}

function play(player, look) {
  player.performAnimation(new core.Animation(look.animation, core.Priority.HIGH));
  player.performGraphic(new core.Graphic(look.graphic));
}

function dying({ player }) {
  // Set on every death: another plugin can take a death over, and then no respawn event clears it.
  const look = DEATHS[pick(player, "death")];
  player.setAttribute("animation-override:respawn", look?.respawn !== undefined);
  if (look) play(player, look);
}

/** The respawn animation plays where the player arrives, a tick after the move. */
function respawn({ player }) {
  if (player.getAttribute("animation-override:respawn") !== true) return;
  player.setAttribute("animation-override:respawn", false);
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1);
    }
    execute() {
      this.stop();
      if (player.isRegistered()) play(player, DEATHS[RELOADED].respawn);
    }
  })());
}

function vengeance(look) {
  if (pick(look.player, "vengeance") === RELOADED) look.graphic = VENGEANCE_GRAPHIC;
}

function alchemy(policy) {
  if (pick(policy.player, "alchemy") === RELOADED) Object.assign(policy, policy.high ? ALCHEMY.high : ALCHEMY.low);
}

/** `magic:npc-contact-cast` { player }, after the spell's own cast look: the override replaces it. */
function contact({ player }) {
  if (pick(player, "contact") !== 0) play(player, CONTACT);
}

function chooseDeath({ player }) {
  if (Object.keys(KINDS.death.entries).some((entry) => unlocked(player, "death", Number(entry)))) openPicker(player, "death");
}

module.exports = {
  name: "AnimationOverrides",
  description: "The league reward scrolls' death, Vengeance, alchemy and Astral Contact animation overrides, and their animation picker.",
  register(api) {
    core = api.core;
    for (const [kind, { entries }] of Object.entries(KINDS)) {
      for (const entry of Object.keys(entries)) api.persistAttribute(unlockedKey(kind, Number(entry)), false);
      api.persistAttribute(togglesKey(kind), 1);
    }
    for (const name of ["Trailblazer reloaded death", "Trailblazer reloaded vengeance", "Trailblazer reloaded alchemy",
      "Raging echoes death", "Raging echoes astral contact"]) api.onItemAction(`${name} scroll`, { Read: readScroll });
    api.onInterfaceActionClick(spellAnimationOption);
    api.onSpellCast(spellAnimationOption);
    api.onInterfaceActionClick(toggle);
    api.onPlayerLogin(sendState);
    api.onCustomEvent("death-animations:choose", chooseDeath);
    api.onCustomEvent("player:dying", dying);
    api.onCustomEvent("player:respawn", respawn);
    api.onCustomEvent("magic:vengeance-graphic", vengeance);
    api.onCustomEvent("magic:alchemy-policy", alchemy);
    api.onCustomEvent("magic:npc-contact-cast", contact);
  },
};

module.exports._test = { sendState, KINDS, readScroll, openPicker, spellAnimationOption, toggle, sendState, dying, respawn, vengeance, alchemy, contact, chooseDeath };
