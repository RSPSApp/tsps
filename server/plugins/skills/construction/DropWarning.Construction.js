"use strict";

// An item a guest drops in someone else's house asks first, as live does, because an expelled guest can't come back for
// it (rsprox.net 2529 ticks 2696-2700 and 2530 ticks 1828-1834, rev 229): a message box naming the owner, then "Select an
// option". Once a guest has put something down there, that owner's house doesn't ask them again until their next login:
// 2529 drops at ticks 2718, 2838 and 2874 without the question, the last two after leaving and coming back, and 2530, a
// later login of the same player, asks again. Walking away from the box keeps the item and the next drop asks again
// (2530 ticks 936 and 1828).
// Ours, not recorded: "Don't put it down." only closes the box, and a yes is remembered for that owner's house alone.
const { api, DialogueChainBuilder, OptionDialogue, StatementDialogue } = require("./Core.Construction");
const House = require("./House.Construction");

/** This warning's name in "item:drop-warning"'s `answered`. */
const WARNING = "house-guest";
const TITLE = "Select an option";
const OPTIONS = ["Put it down.", "Don't put it down."];
/**
 * Live breaks the box's text into lines itself. This one ("... house? If you<br>are expelled") and the boats' ("... leave
 * the boat, you<br>may not", rsprox.net 901) both fit lines of 470 to 474 pixels, wider than ChatTextLayout's chat lines.
 */
const BOX_WIDTH = 470;

/** Per player, the owners whose houses they have put something down in since they logged in. */
const putDownAt = new WeakMap();

function question(owner) {
  const { ChatTextLayout } = api.core;
  const text = `Are you sure you want to put that down in ${owner.getDisplayName()}'s house? If you are expelled you will not be able to recover it.`;
  return ChatTextLayout.colouredLines(text, BOX_WIDTH, ChatTextLayout.FONT_ID).join("<br>");
}

/** "item:drop-warning": asks unless another warning is already asking or this one was answered. */
function dropWarning(request) {
  const { player } = request ?? {};
  if (!player || request.warned || request.answered?.includes(WARNING)) return;
  const house = House.houseFor(player);
  const owner = house?.owner;
  if (!owner || owner === player || putDownAt.get(player)?.has(owner.getUsername())) return;
  request.warned = true;
  const dialogue = {};
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, question(owner)),
    new OptionDialogue(1, {
      executeOption: (option) => {
        player.getPacketSender().closeChatboxFor(dialogue);
        if (Number(option) !== 1 || House.houseFor(player) !== house) return;
        if (!putDownAt.has(player)) putDownAt.set(player, new Set());
        putDownAt.get(player).add(owner.getUsername());
        request.proceed(WARNING);
      },
    }, ...OPTIONS).setTitle(TITLE),
  ), dialogue);
}

function forget({ player }) {
  putDownAt.delete(player);
}

function attachDropWarning(api) {
  api.onCustomEvent("item:drop-warning", dropWarning);
  api.onPlayerLogin(forget);
}

Object.assign(module.exports, { attachDropWarning });
