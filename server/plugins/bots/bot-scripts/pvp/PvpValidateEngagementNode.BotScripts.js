"use strict";

const PvpEffects = require("./PvpEffects.BotScripts");

const { server, data } = require("./Game.BotScripts");
const { BOW_INTERFACES, CROSSBOW_INTERFACES, getAmmoId, getPvpCombatSnapshot } = require("./PvpCombatRuntimeCache.BotScripts");

function attackableMonster(player, npc) {
  const S = server();
  return npc && !S.client.read.isPlayer(npc) && S.client.read.healthRatio(npc) > 0 && PvpEffects.npcOffersAttack(player, npc);
}

function fightMonster(player, npc, state, nowMs) {
  const S = server();
  if (!attackableMonster(player, npc)) return;
  const foe = state.pvp.targetPlayer;
  if (foe && S.client.read.target(player) === foe && S.client.read.online(foe) && S.client.read.healthRatio(foe) > 0) return;

  // An empty bow can still face its target. Reload or switch before clicking Attack again.
  const weapon = S.client.read.weaponInterface(player);
  if (getAmmoId(player) <= 0 && (BOW_INTERFACES.has(weapon) || CROSSBOW_INTERFACES.has(weapon))) {
    const choices = getPvpCombatSnapshot(player, state, nowMs).styleCandidatesByType;
    const ammo = choices.get("ranged")?.ammo;
    const melee = choices.get("melee");
    if (ammo) PvpEffects.equip(player, ammo.ammoId, ammo.slot);
    else if (melee && state.pvp.triedBackup !== melee.weaponId) {
      state.pvp.triedBackup = melee.weaponId;
      PvpEffects.equip(player, melee.weaponId, melee.slot);
    } else {
      // A quest-locked switch can fail. Fight unarmed instead of retrying the same click.
      S.client.read.client(player).client.write.useEquipmentItem(data().slots.weapon);
    }
  } else {
    state.pvp.triedBackup = null;
    if (S.client.read.target(player) === npc) return;
  }
  PvpEffects.attack(player, npc);
}

class PvpValidateEngagementNode {
  constructor(options = {}) {
    this.behaviorMode = options.behaviorMode;
    this.setPhase = options.setPhase;
    this.stopPvp = options.stopPvp;
    this.resolveTargetPlayer = options.resolveTargetPlayer;
    this.isValidTarget = options.isValidTarget;
    this.isActivelyEngagedWithTarget = options.isActivelyEngagedWithTarget;
    this.randomInRange = options.randomInRange;
    this.pvpPhase = options.pvpPhase;
    this.isPvpOnly = options.isPvpOnly;
    this.resetSeekingState = options.resetSeekingState;
  }

  retaliate(context) {
    const { player, state, nowMs } = context ?? {};
    const pvp = state?.pvp;
    if (!player || !pvp || pvp.retreat) return;
    // Bot attacks bypass the player-click reaction hook; defend against the actual attacker.
    const S = server();
    const attacker = S.client.read.attacker(player);
    if (attacker && S.client.read.isPlayer(attacker) &&
        (attacker !== pvp.targetPlayer || S.client.read.target(player) !== attacker) &&
        this.isValidTarget?.(player, attacker) &&
        S.client.queries.canAttack(player, attacker)) {
      pvp.targetPlayer = attacker;
      pvp.targetUsername = S.client.read.name(attacker);
      pvp.endsAt = Math.max(pvp.endsAt ?? 0, nowMs + 30_000);
      if (S.client.read.target(player) !== attacker) PvpEffects.attack(player, attacker);
      return;
    }
    fightMonster(player, attacker, state, nowMs);
  }

  tick(context) {
    const { player, state, nowMs } = context ?? {};
    const pvp = state?.pvp;
    const pvpOnly = this.isPvpOnly?.(state) === true;
    if (!player || !state || !pvp) {
      return { handled: true, status: "failure", target: null };
    }
    this.retaliate(context);
    // Fighting the monster that attacks it: not a missing target, so no reset (it would click Stand on the fight).
    if (!pvp.targetUsername) {
      const S0 = server();
      // Its target is a monster, or a monster's attack is pending its click (the scene shows the target a turn late).
      const fighting = S0.read.target(player) ?? S0.read.attacker(player);
      if (fighting && attackableMonster(player, fighting)) {
        this.setPhase?.(state, this.pvpPhase?.COMBAT ?? "combat");
        return { handled: true, status: "running", target: null };
      }
    }
    if (!pvp.targetUsername) {
      this.setPhase?.(state, this.pvpPhase?.SEEKING ?? "seeking");
      if (pvpOnly) {
        this.resetSeekingState?.(player, state, nowMs, "missing_target");
      } else {
        this.stopPvp?.(player, state, nowMs, "missing_target");
      }
      return { handled: true, status: "success", target: null };
    }

    const S = server();
    if (S.client.read.healthRatio(player) <= 0) {
      this.setPhase?.(state, this.pvpPhase?.DEAD ?? "dead");
      this.stopPvp?.(player, state, nowMs, "dead");
      return { handled: true, status: "success", target: null };
    }

    const target = this.resolveTargetPlayer?.(state) ?? null;
    if (!this.isValidTarget?.(player, target)) {
      this.setPhase?.(state, this.pvpPhase?.SEEKING ?? "seeking");
      if (pvpOnly) {
        this.resetSeekingState?.(player, state, nowMs, "invalid_target");
      } else {
        this.stopPvp?.(player, state, nowMs, "invalid_target");
      }
      return { handled: true, status: "success", target: null };
    }

    if (nowMs >= (pvp.endsAt ?? 0)) {
      if (this.isActivelyEngagedWithTarget?.(player, target)) {
        pvp.endsAt = nowMs + this.randomInRange?.(8000, 15000);
      } else {
        this.setPhase?.(state, this.pvpPhase?.IDLE ?? "idle");
        if (pvpOnly) {
          this.resetSeekingState?.(player, state, nowMs, "expired");
        } else {
          this.stopPvp?.(player, state, nowMs, "expired");
        }
        return { handled: true, status: "success", target: null };
      }
    }

    const isMultiEngagement = S.client.queries.inMulti(player) && S.client.queries.inMulti(target);
    // Someone else alive and in the world holds the target (attacking, attacked by or following it).
    const occupies = (other) => !!other && other !== player && S.client.read.online(other) && S.client.read.healthRatio(other) > 0;
    const hasOtherOccupant =
      occupies(S.client.read.target(target)) || occupies(S.client.read.attacker(target));
    if (!isMultiEngagement && hasOtherOccupant && !S.client.queries.canAttack(player, target)) {
      this.setPhase?.(state, this.pvpPhase?.SEEKING ?? "seeking");
      if (pvpOnly) {
        this.resetSeekingState?.(player, state, nowMs, "target_in_other_combat");
      } else {
        this.stopPvp?.(player, state, nowMs, "target_in_other_combat");
      }
      return { handled: true, status: "success", target: null };
    }

    return { handled: false, status: "running", target };
  }
}

module.exports = {
  PvpValidateEngagementNode, fightMonster,
};
