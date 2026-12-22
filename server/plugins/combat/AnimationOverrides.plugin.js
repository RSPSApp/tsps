"use strict";

/**
 * Animation overrides for dying, Vengeance and alchemy
 * (https://oldschool.runescape.wiki/w/Animation_overrides): the Trailblazer Reloaded reward
 * scrolls unlock them, and the cache's animation picker (interface 525) toggles them. Alchemy and
 * Vengeance are picked from the spell's "Animation" option, the death animation by asking Death
 * (`death-animations:choose`). With several enabled, one is chosen at random. The home teleport's
 * overrides are HomeTeleports.plugin.js'.
 *
 * Ids are the cache's (gamevals): trailblazer_death_player_01 / trailblazer_spawn_player_01,
 * trailblazer_vengeance_spotanim_01, human_cast(low|high)lvlalchemy_fire and their spotanims.
 * Not from a capture.
 */

const { CacheDefinitions } = require("../../src/main/typescript/elvarg/game/cache/CacheDefinitions");

const PICKER = 525;
const PICKER_INIT = 7707;
const TOGGLE_CHILD = 8;
const TRANSMIT_OP1 = 1 << 1;
const CATEGORY_VARP = 4559;
const PICKER_ATTRIBUTE = "animation-picker:category";
const SCROLL_READ = 10625;
/** Entry 0 is the default, entry 1 Trailblazer Reloaded (the DB rows' lists). */
const RELOADED = 1;

/** Each list: the picker's DB row, its toggle varp, the unlock varbit, the scroll and the Wiki's words. */
const KINDS = {
  death: { row: 4092, varp: 4561, varbit: 17328, scroll: "TRAILBLAZER_RELOADED_DEATH_SCROLL",
    name: "Death", hint: "This can be changed by speaking to Death inside his office." },
  vengeance: { row: 4094, varp: 4562, varbit: 17327, scroll: "TRAILBLAZER_RELOADED_VENGEANCE_SCROLL",
    name: "Vengeance", hint: "This can be changed from the Vengeance spell's Animation option." },
  alchemy: { row: 4095, varp: 4563, varbit: 17326, scroll: "TRAILBLAZER_RELOADED_ALCHEMY_SCROLL",
    name: "Alchemy", hint: "This can be changed from the Alchemy spells' Animation option." },
};
const SPELLS = { "vengeance": "vengeance", "low level alchemy": "alchemy", "high level alchemy": "alchemy" };

const DEATH = { animation: 10629, graphic: 2610 };
const RESPAWN = { animation: 10631, graphic: 2611 };
const VENGEANCE_GRAPHIC = 2605;
const ALCHEMY = {
  low: { animation: 10623, graphic: 2608 },
  high: { animation: 10624, graphic: 2609 },
};

let core;

const unlockedKey = (kind) => `animation-override:${kind}-unlocked`;
const togglesKey = (kind) => `animation-override:${kind}-toggles`;
const unlocked = (player, kind) => player.getAttribute(unlockedKey(kind)) === true;
const toggles = (player, kind) => Number(player.getAttribute(togglesKey(kind)) ?? 1);

/** Whether this use takes the Reloaded look: it's enabled, and wins the draw if the default is too. */
function reloaded(player, kind) {
  if (!unlocked(player, kind)) return false;
  const mask = toggles(player, kind);
  return (mask & (1 << RELOADED)) !== 0 && ((mask & 1) === 0 || Math.random() < 0.5);
}

function openPicker(player, kind) {
  const { row, varp } = KINDS[kind];
  player.setAttribute(PICKER_ATTRIBUTE, row);
  player.getPacketSender()
    .sendConfig(CATEGORY_VARP, row)
    .sendConfig(varp, toggles(player, kind))
    .sendInterface(PICKER)
    .sendInterfaceFlagsRange((PICKER << 16) | TOGGLE_CHILD, 0, RELOADED, TRANSMIT_OP1)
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
  if (event.groupId !== PICKER || event.childId !== TOGGLE_CHILD || (event.opId ?? event.action ?? 1) !== 1
      || (event.slot !== 0 && event.slot !== RELOADED)) return;
  const { player, slot } = event;
  const row = player.getAttribute(PICKER_ATTRIBUTE);
  const kind = Object.keys(KINDS).find((key) => KINDS[key].row === row);
  if (!kind) return;
  event.handled = true;
  const next = toggles(player, kind) ^ (1 << slot);
  if (next <= 0 || (slot > 0 && !unlocked(player, kind))) return;
  player.setAttribute(togglesKey(kind), next);
  player.getPacketSender().sendConfig(KINDS[kind].varp, next);
}

function readScroll({ player, itemId }) {
  const kind = Object.keys(KINDS).find((key) => core.ItemIdentifiers[KINDS[key].scroll] === itemId);
  const { name, hint, varbit } = KINDS[kind];
  const animationName = `<col=6f0000>Leagues IV: Trailblazer Reloaded ${name} animation</col>`;
  const { DialogueChainBuilder, ItemStatementDialogue, OptionDialogue } = core;
  if (unlocked(player, kind)) {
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
        player.performAnimation(new core.Animation(SCROLL_READ));
        player.setAttribute(unlockedKey(kind), true);
        player.getPacketSender().sendVarbit(varbit, 1);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new ItemStatementDialogue(0, itemId,
          `You feel empowered by the scroll and unlock the ${animationName}. ${hint}`)));
      },
    }, "Yes.", "No.").setTitle("Would you like to read the scroll?"),
  ));
}

function sendState({ player }) {
  for (const [kind, { varp, varbit }] of Object.entries(KINDS)) {
    player.getPacketSender().sendConfig(varp, toggles(player, kind));
    if (unlocked(player, kind)) player.getPacketSender().sendVarbit(varbit, 1);
  }
}

function play(player, look) {
  player.performAnimation(new core.Animation(look.animation, core.Priority.HIGH));
  player.performGraphic(new core.Graphic(look.graphic));
}

function dying({ player }) {
  // Set on every death: another plugin can take a death over, and then no respawn event clears it.
  const look = reloaded(player, "death");
  player.setAttribute("animation-override:respawn", look);
  if (look) play(player, DEATH);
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
      if (player.isRegistered()) play(player, RESPAWN);
    }
  })());
}

function vengeance(look) {
  if (reloaded(look.player, "vengeance")) look.graphic = VENGEANCE_GRAPHIC;
}

function alchemy(policy) {
  if (reloaded(policy.player, "alchemy")) Object.assign(policy, policy.high ? ALCHEMY.high : ALCHEMY.low);
}

function chooseDeath({ player }) {
  if (unlocked(player, "death")) openPicker(player, "death");
}

module.exports = {
  name: "AnimationOverrides",
  description: "The Trailblazer Reloaded scrolls' death, Vengeance and alchemy animation overrides, and their animation picker.",
  register(api) {
    core = api.core;
    for (const kind of Object.keys(KINDS)) {
      api.persistAttribute(unlockedKey(kind), false);
      api.persistAttribute(togglesKey(kind), 1);
    }
    api.onItemAction("Trailblazer reloaded death scroll", { Read: readScroll });
    api.onItemAction("Trailblazer reloaded vengeance scroll", { Read: readScroll });
    api.onItemAction("Trailblazer reloaded alchemy scroll", { Read: readScroll });
    api.onInterfaceActionClick(spellAnimationOption);
    api.onSpellCast(spellAnimationOption);
    api.onInterfaceActionClick(toggle);
    api.onPlayerLogin(sendState);
    api.onCustomEvent("death-animations:choose", chooseDeath);
    api.onCustomEvent("player:dying", dying);
    api.onCustomEvent("player:respawn", respawn);
    api.onCustomEvent("magic:vengeance-graphic", vengeance);
    api.onCustomEvent("magic:alchemy-policy", alchemy);
  },
};

module.exports._test = { KINDS, readScroll, openPicker, spellAnimationOption, toggle, dying, respawn, vengeance, alchemy, chooseDeath };
