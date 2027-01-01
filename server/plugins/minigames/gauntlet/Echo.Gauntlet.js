"use strict";
/**
 * The Echo of the Corrupted Gauntlet (Wiki: Corrupted Hunllef (Echo)), started from the entrance
 * with the Tirannwn echo orb (EchoBosses asks "Fight the Echo of the Hunllef?"). There is no
 * preparation: the player arrives in the start room, on the tile at the boss room's door, with
 * the Echo kit worn and carried, and the Corrupted Hunllef (Echo) (EchoHunllef.Gauntlet) already
 * in its room. The fight starts through the barrier as in a normal run.
 *
 * The kit: the perfected corrupted armour and halberd worn; the perfected bow and staff, 14
 * paddlefish, two egniol potions (4) and the perfected crystal dagger carried, in live's order.
 * Original items are escrowed in the profile before the temporary kit replaces either container.
 *
 * Its death: the first part of the death animation on the killing hit, the death form 3 ticks
 * later, and a tick after that the run's times, the Echo kill count and the chest's reward, with
 * the screen fading out; the Hunllef goes 2 ticks later and the player is back in the lobby a
 * tick after, told their reward awaits. A death in the run ends it the normal way (the death
 * itself says "Oh dear, you are dead!").
 */
const Shared = require("./Shared.Gauntlet");
const Run = require("./RunState.Gauntlet");
const Rewards = require("./Rewards.Gauntlet");
const Items = require("./Items.Gauntlet");
const Map = require("./Map.Gauntlet");
const { EchoHunllefFight } = require("./EchoHunllef.Gauntlet");
const Equipment = require("./Equipment.Gauntlet");
const { snapshot, decode, recover, ESCROW_ATTRIBUTE } = Equipment;
const BOSS = "corrupted-hunllef";
/** The death form shows this long before the Hunllef goes; the player leaves the tick after. */
const DEATH_FORM_TICKS = 3;
const MESSAGES_AFTER_DEATH_FORM = 1;
const LEAVE_AFTER_MESSAGES = 3;

function giveKit(player) {
  const { Equipment, Item, ItemIdentifiers: I } = Shared.core();
  const kit = Items.MODES.corrupted;
  const food = Items.SHARED.paddlefish;
  Shared.clearItems(player);
  const equipment = player.getEquipment(), inventory = player.getInventory();
  equipment.setItem(Equipment.HEAD_SLOT, new Item(kit.helm[2]));
  equipment.setItem(Equipment.WEAPON_SLOT, new Item(kit.halberd[2]));
  equipment.setItem(Equipment.BODY_SLOT, new Item(kit.body[2]));
  equipment.setItem(Equipment.LEG_SLOT, new Item(kit.legs[2]));
  const carried = [kit.bow[2], food, food, I.EGNIOL_POTION_4_, kit.staff[2], food, food, I.EGNIOL_POTION_4_,
    I.CRYSTAL_DAGGER_PERFECTED_, ...Array(10).fill(food)];
  for (const id of carried) inventory.adds(id, 1);
  inventory.refreshItems(); equipment.refreshItems();
}

/** The start room's tile at the boss room's door. */
function arrivalTile(map) {
  const start = map.room(map.start.x, map.start.y);
  const last = Map.ROOM_TILES - 1, middle = 7;
  const dx = Map.CENTRE - map.start.x, dy = Map.CENTRE - map.start.y;
  const x = dx > 0 ? last - 1 : dx < 0 ? 1 : middle;
  const y = dy > 0 ? last - 1 : dy < 0 ? 1 : middle;
  return map.roomTile(start, x, y);
}

function ready(player) {
  if (Run.runOf(player) || Rewards.waitingReward(player) || Equipment.has(player)) return false;
  const quest = { player, key: "song_of_the_elves", complete: false };
  Shared.api().emitCustomEvent("quest:is-complete", quest);
  if (!quest.complete) { player.sendMessage("You need to complete Song of the Elves to enter the Gauntlet."); return false; }
  if (!player.getAttribute(require("./Lobby.Gauntlet").ATTR_SPOKEN_TO_BRYN)) { player.sendMessage("Speak to Bryn before entering the Gauntlet."); return false; }
  if (player.getAttribute("pets:current")) { player.sendMessage("You cannot take a pet into the Gauntlet."); return false; }
  return true;
}
function start(event) {
  if (event.boss !== BOSS || event.handled) return;
  event.handled = true;
  if (!ready(event.player)) return;
  begin(event.player);
}
/** Claims the Echo session and starts the run; false when EchoBosses refuses it (no orb, not Leagues VI). */
function begin(player) {
  const claim = { player, boss: BOSS, token: null };
  Shared.api().emitCustomEvent("echo-boss:claim", claim);
  if (!claim.token) return false;
  try { Run.startRun(player, { corrupted: true, echo: { token: claim.token } }); }
  catch (error) {
    const run = Run.runOf(player);
    run?.map?.destroy(); if (run) Run.forgetRun(run);
    recover(player);
    Shared.api().emitCustomEvent("echo-boss:release", { player, token: claim.token });
    throw error;
  }
  return true;
}
function startRun(run) {
  const { player } = run;
  player.setAttribute(Run.ATTR_RUN, "echo");
  Equipment.begin(run, () => Shared.fadeMove(player, () => {
    if (run.stage === "ended" || player.isRegistered?.() === false) return;
    if (!run.coming()) return run.callOff();
    try {
    Equipment.replace(run);
    giveKit(player);
    player.resetAttributes();
    run.map.enter(player);
    run.stage = "prep";
    player.moveTo(arrivalTile(run.map));
    player.sendMessage("You enter the Gauntlet.");
    run.startCycle = Shared.core().World.getProcessCycle();
    run.hunllef = new EchoHunllefFight(run);
    run.sendMazeVarbits();
    Equipment.entered(run);
    } catch (error) {
      endRun(run, "entry-failed");
      console.warn("[gauntlet] Echo entry failed", player.getUsername(), error);
    }
  }));
}

/** The death form for 3 ticks, then the kill is counted and the player leaves (live's timing). */
function died(event, fight) {
  const { run } = fight;
  if (run.stage !== "boss") return;
  fight.deathForm();
  event.remains = { ticks: DEATH_FORM_TICKS };
  Shared.later(run, MESSAGES_AFTER_DEATH_FORM, () => endRun(run, "completed"));
}

function endRun(run, reason, { fromArea = false, restore = true } = {}) {
  if (run.stage === "ended") {
    if (reason === "logout") run.finishLeave?.();
    return;
  }
  run.stage = "ended";
  run.timer?.stop();
  if (reason !== "completed" || fromArea) run.hunllef?.stop();
  const { player } = run;
  const messages = [];
  if (reason === "completed") {
    // Live's order: the Corrupted duration and times (sharing the Corrupted personal best, but
    // no Corrupted completion count), then the Echo kill count (EchoBosses).
    const now = Shared.core().World.getProcessCycle();
    for (const message of run.completionMessages(now, { echo: true })) player.sendMessage(message);
    let queued = false;
    Shared.api().emitCustomEvent("echo-boss:completed", { player, boss: BOSS, token: run.echo.token,
      npcs: [run.hunllef.npc], queueReward: drops => { Rewards.setReward(player, "corrupted", "completed", drops); queued = true; } });
    // Time and fight Combat Achievements and League tasks judge it (CombatAchievements.Gauntlet).
    if (queued) {
      Shared.api().emitCustomEvent("gauntlet:end", { run, player, reason, reward: "completed" });
      messages.push("Your reward awaits you in the nearby chest.");
    }
  }
  Shared.api().emitCustomEvent("echo-boss:release", { player, token: run.echo.token });
  const leave = () => {
    if (!run.finishLeave) return;
    run.finishLeave = null;
    run.hunllef?.stop();
    Run.forgetRun(run);
    if (!fromArea && player.getArea() === run.map) run.map.leave(player, reason === "logout");
    run.map.destroy();
    if (restore) recover(player);
    const sender = player.getPacketSender();
    sender.closeSubInterface(Shared.OVERLAY_HUD_UID);
    sender.sendVarbit(Shared.VARBIT.BOSS_PHASE, 0); sender.sendVarbit(Shared.VARBIT.MAZE_MAP, 0);
    Run.sendCompletionVarp(player);
    for (const message of messages) player.sendMessage(message);
  };
  run.finishLeave = leave;
  if (reason !== "completed" || fromArea) { leave(); return; }
  Shared.fade(player, true);
  Shared.later(run, LEAVE_AFTER_MESSAGES, () => { leave(); Shared.fade(player, false); });
}
function logout({ player }) {
  const run = Run.runOf(player);
  if (!run?.echo) return;
  if (run.stage === "entering") run.callOff();
  else endRun(run, "logout");
}
/** The player's attacks on the Echo Hunllef: after Crystalline Severance the next one sets its prayer. */
function attackStarted({ attacker, target, method }) {
  const fight = target?.__gauntletHunllef;
  if (!fight?.run?.echo || fight.run.stage !== "boss" || attacker !== fight.run.player) return;
  fight.playerAttacks(method?.type?.());
}
/** Crystalline Severance (CrystalDagger.SpecialAttack) on the Echo Hunllef takes its prayer down. */
function sever({ target }) {
  const fight = target?.__gauntletHunllef;
  if (fight?.run?.echo && fight.run.stage === "boss") fight.sever();
}
module.exports = function attach(api) {
  api.onCustomEvent("echo-boss:start", start);
  api.onCustomEvent("gauntlet:crystalline-severance", sever);
  api.onCustomEvent("combat:attack-started", attackStarted);
  api.onPlayerLogout(logout);
  api.onPlayerDisconnect(logout);
};
Object.assign(module.exports, { start, ready, begin, startRun, endRun, recover, giveKit, snapshot, decode, logout, sever, attackStarted, died, arrivalTile, ESCROW_ATTRIBUTE });
