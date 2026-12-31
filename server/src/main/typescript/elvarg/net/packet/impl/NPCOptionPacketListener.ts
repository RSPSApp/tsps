import { CrossFloor } from "../../../game/CrossFloor";
import { World } from "../../../game/World";
import { CombatSpell } from "../../../game/content/combat/magic/CombatSpell";
import { CombatSpells } from "../../../game/content/combat/magic/CombatSpells";
import { EffectSpells } from "../../../game/content/combat/magic/EffectSpells";
import { Spell } from "../../../game/content/combat/magic/Spell";
import { NpcInteractionManager } from "../../../game/entity/impl/npc/NpcInteractionManager";
import { NPC } from "../../../game/entity/impl/npc/NPC";
import { PluginManager } from "../../../plugins/PluginManager";
import { Combat } from "../../../game/content/combat/Combat";
import { CanAttackResponse, CombatFactory } from "../../../game/content/combat/CombatFactory";
import { NpcDefinition } from "../../../game/definition/NpcDefinition";
import { BoatManager } from "../../../game/content/sailing/BoatManager";
import { RegionManager } from "../../../game/collision/RegionManager";
import { Skill } from "../../../game/model/Skill";
import { Sounds } from "../../../game/Sounds";
import { attackOwned } from "../../../game/content/combat/OwnedNpc";

/** How far an NPC ship's crew can be spoken to from another boat or the shore. */
const OTHER_SHIP_REACH_TILES = 16;

export class NPCOptionPacketListener {
  public executeOption(player: any, index: number, clickType: number): void {
    const trace = (why: string, npc?: any) =>
      Combat.debugLog(
        `[npcclick] ${player?.getUsername?.()} idx=${index} click=${clickType} ${why}` +
        ` npcId=${npc?.getId?.() ?? "-"} npcHp=${npc?.getHitpoints?.() ?? "-"}` +
        ` busy=${player?.busy?.()} hp=${player?.getHitpoints?.()}`
      );
    if (!player || clickType < 1 || clickType > 5) { trace("DROPPED: clickType"); return; }
    if (index < 0 || index > World.getNpcs().capacityReturn()) { trace("DROPPED: index range"); return; }
    const npc = World.getNpcs().get(index);
    const dropped = NPCOptionPacketListener.clickDropReason(player, npc, clickType);
    if (dropped) { trace(`DROPPED: ${dropped}`, npc); return; }
    const npcBoat = BoatManager.getBoatAboard(npc);
    if (npcBoat && npcBoat !== BoatManager.getBoatAboard(player)) {
      NPCOptionPacketListener.operateAcross(player, npc, index, clickType);
      return;
    }
    const playerRoot = BoatManager.rootLocation(player);
    const npcRoot = BoatManager.rootLocation(npc);

    const definition = npc.getCurrentDefinition(player);
    const option = definition?.getActions()?.[clickType - 1]?.toLowerCase();
    if (NpcDefinition.isCombatOption(option, definition?.getId?.())) {
      if (!definition?.isAttackable() || npc.getHitpoints?.() <= 0) {
        trace("DROPPED: not attackable / hp<=0", npc);
        return;
      }
      trace("ACCEPTED attack", npc);
      if (PluginManager.emitNpcAttackOption({ player, npc, npcId: npc.getContentId(player), clickType, handled: false })) return;
      player.getCombat().setCastSpell?.(null); // a cast still waiting for the cooldown: this click replaces it
      player.getCombat().attack(npc);
      return;
    }

    if (playerRoot.getZ() !== npcRoot.getZ()) return;
    player.setPositionToFace(npc.getLocation());
    const routeEvent = {
      player, npc, definition, npcId: npc.getContentId(player), npcIndex: index, clickType,
      location: { x: npc.getLocation().getX(), y: npc.getLocation().getY(), z: npc.getLocation().getZ() },
      handled: false, range: 1, ignoreProjectileClip: false, reachDiagonal: false,
    };
    PluginManager.emitNpcRoute(routeEvent);
    player.getMovementQueue().walkToEntity(npc, () => {
      // The click only starts the walk. A trade that opened, a teleport or a death on the way ends
      // the option, as clickDropReason refuses the click itself. So does the option being switched off meanwhile.
      if (player.busy() || npc.isOptionEnabled?.(clickType) === false) return;
      player.setPositionToFace(npc.getLocation());

      const definition = npc.getCurrentDefinition(player);
      const option = definition?.getActions()?.[clickType - 1]?.toLowerCase();
      if (NpcDefinition.isCombatOption(option, definition?.getId?.())) return;

      NPCOptionPacketListener.operate(player, npc, index, clickType, definition, option);

      // OSRS NPCs only turn to a player they are talking to (chatnpc sets playerface) or
      // fighting (retaliation, see combat:no-retaliate). An op on its own - Trade, Pickpocket,
      // burning a barricade - leaves them facing the way they were.
      if (player.getDialogueManager().isActive() && !npc.hasFlag?.(NPC.IGNORES_CONVERSATION_FLAG)) {
        npc.setMobileInteraction?.(player);
        npc.setPositionToFace?.(player.getLocation());
      }
    }, routeEvent.range, routeEvent.ignoreProjectileClip === true, false, undefined,
    routeEvent.reachDiagonal === true);
  }

  /**
   * Why a click on this NPC is dropped before anything is done with it, or null when it gets to the
   * NPC: an option on it, or an item or a spell used on it. Only a click that gets to the NPC makes
   * it the one the player last interacted with (Player.getLastInteractedNpc), reached or not.
   * `clickType` is the menu option clicked: one this NPC has switched off (NPC.setEnabledOps) isn't in the
   * client's menu. Items and spells don't depend on the options.
   */
  public static clickDropReason(player: any, npc: any, clickType?: number): string | null {
    if (!player || player.getHitpoints?.() <= 0 || player.busy?.()) return "busy/hp";
    if (!npc) return "npc slot empty";
    if (clickType !== undefined && npc.isOptionEnabled?.(clickType) === false) return "option switched off";
    const npcOwner = npc.getOwner?.();
    // Content that opens the NPC to others (or has a reason to give) answers with the attack itself.
    if (npcOwner && npcOwner !== player && !attackOwned(player, npc)) return "foreign owner";
    if (npc.canBeObservedBy?.(player) === false) return "hidden from player";
    const npcBoat = BoatManager.getBoatAboard(npc);
    if (npcBoat && npcBoat !== BoatManager.getBoatAboard(player)) {
      // An NPC ship's crew (a Barracuda Trial's master) is spoken to from your own boat or the
      // shore, without boarding: "I can't reach that!" further away (rsprox). A ship the player
      // can't see (another player's quest ship) can't be reached at all.
      return npcBoat.static && BoatManager.canSeeBoat(player, npcBoat) ? null : "other boat";
    }
    const npcArea = npc.getPrivateArea?.() ?? null;
    if (npcArea && npcArea !== player.getPrivateArea?.()) return "private area";
    // Aboard, the client sees main-world NPCs at their root position while the player stands
    // in a deck scene; range must be measured root-to-root.
    if (!CrossFloor.visible(BoatManager.rootLocation(player), BoatManager.rootLocation(npc), 24)) return ">24 tiles";
    return null;
  }

  private static operateAcross(player: any, npc: any, index: number, clickType: number): void {
    const definition = npc.getCurrentDefinition(player);
    const option = definition?.getActions()?.[clickType - 1]?.toLowerCase();
    if (!option) return;
    const inReach = BoatManager.rootLocation(player).isWithinDistance(BoatManager.rootLocation(npc), OTHER_SHIP_REACH_TILES);
    if (NpcDefinition.isCombatOption(option, definition?.getId?.())) {
      // Content answers the click first (sailing: "That enemy cannot be fired on by boats.", rsprox The Red Reef
      // tick 640, 15 tiles off). A fight across ships starts only where it allows one (canAttackByPolicy).
      if (!definition?.isAttackable() || npc.getHitpoints?.() <= 0) return;
      if (inReach && PluginManager.emitNpcAttackOption({ player, npc, npcId: npc.getContentId(player), clickType, handled: false })) return;
      if (CombatFactory.canAttackByPolicy(player, npc) !== CanAttackResponse.CAN_ATTACK) return;
      player.getCombat().setCastSpell?.(null);
      player.getCombat().attack(npc);
      return;
    }
    if (!inReach) {
      player.sendMessage("I can't reach that!");
      return;
    }
    player.getMovementQueue().reset();
    NPCOptionPacketListener.operate(player, npc, index, clickType, definition, option);
    if (player.getDialogueManager().isActive()) npc.setMobileInteraction?.(player);
  }

  /**
   * An NPC's menu option done (not Attack): its handler, else a plugin, else the bank. One that
   * something answered is `npc:operated` { player, npc, npcId, option } (the option lower-cased: a
   * Talk-to that started a dialogue, a Pet), for whatever counts the deed itself.
   */
  private static operate(player: any, npc: any, index: number, clickType: number, definition: any, option: string | undefined): void {
    if (NPCOptionPacketListener.dispatch(player, npc, index, clickType, definition, option)) {
      PluginManager.emitCustomEvent(NPCOptionPacketListener.OPERATED_EVENT, { player, npc, npcId: npc.getContentId(player), option });
    }
  }

  public static readonly OPERATED_EVENT = "npc:operated";

  private static dispatch(player: any, npc: any, index: number, clickType: number, definition: any, option: string | undefined): boolean {
    if (
      NpcInteractionManager.handle(
        player,
        npc,
        index,
        clickType
      )
    ) {
      return true;
    }

    const handled = PluginManager.emitNpcInteraction({
      player,
      npc,
      definition,
      npcId: npc.getContentId(player),
      npcIndex: index,
      clickType,
      location: {
        x: npc.getLocation().getX(),
        y: npc.getLocation().getY(),
        z: npc.getLocation().getZ(),
      },
      handled: false,
    });

    if (handled) {
      return true;
    }

    // Plugins answer a "Bank" option first (a banker who needs something first), as objects do.
    if (option === "bank") {
      player.getBank(player.getCurrentBankTab()).open();
      return true;
    }

    player.sendMessage("Nothing interesting happens.");
    return false;
  }

  public static castSpell(player: any, index: number, spellId: number, selection?: { name: string; widgetId: number }): boolean {
    if (!player || player.getHitpoints?.() <= 0 || player.busy?.()) return false;
    if (index < 0 || index >= World.getNpcs().capacityReturn()) return false;
    const npc = World.getNpcs().get(index);
    // Utility spells (Telekinetic Grab in the Mage Training Arena) are scripted on NPCs just as
    // combat spells are: the fall-back keeps the same rune and XP handling.
    const combatSpell = CombatSpells.getCombatSpell(spellId);
    const resolution = {
      player, spellId, spellName: selection?.name, spellWidget: selection?.widgetId,
      spell: (combatSpell ?? EffectSpells.forSpellId(spellId)) as Spell | null,
    };
    // Plugins can supply scripted utility spells missing from the legacy spell tables.
    if (!resolution.spell && selection) PluginManager.emitCustomEvent("magic:resolve-spell", resolution);
    const spell = resolution.spell;
    if (!npc || !spell || !CrossFloor.visible(
      BoatManager.rootLocation(player), BoatManager.rootLocation(npc), 24,
    ) || npc.getHitpoints?.() <= 0) {
      player.getMovementQueue().reset();
      return false;
    }
    const areaPermission = (npc.getPrivateArea?.() ?? npc.getArea?.())?.canCastOnNpc?.(player, npc, spell);
    // Only a CombatSpell may enter Combat.castSpellOn: an effect spell has no hits/maximumHit, so
    // the combat method would throw on it. Utility spells stay on the scripted route, which also
    // rejects them when no plugin takes the cast.
    // A plugin whose scene answers a combat spell on an attackable NPC sets `scripted`, and its spell-on-NPC hook gets the cast.
    const route = { player, npc, spell, spellId, scripted: false };
    if (combatSpell && areaPermission !== false) PluginManager.emitCustomEvent("magic:npc-spell-route", route);
    const allowed = !!combatSpell && !route.scripted && (areaPermission ?? !!npc.getCurrentDefinition?.(player)?.isAttackable?.());
    if (!allowed) {
      if (BoatManager.rootLocation(player).getZ() !== BoatManager.rootLocation(npc).getZ()) return false;
      player.getMovementQueue().reset();
      if (areaPermission === false) return false;
      return NPCOptionPacketListener.castSpellOnScriptedNpc(player, index, npc, spell);
    }
    if (!spell.canCastOnTarget(player, npc)) {
      player.getMovementQueue().reset();
      return false;
    }
    player.getCombat().castSpellOn(npc, spell);
    return true;
  }

  /**
   * A sight line to the NPC's south-west tile, or for a large one to its tile nearest the player: the ice over Enakhra's
   * fountain is two tiles wide and is hit from the east (rsprox.com 7471478c65284343bc2a59e9b52ddf2f tick 5035). The size
   * is that of the form this player sees: a multi NPC's own can be smaller.
   */
  private static seesNpc(player: any, npc: any): boolean {
    if (RegionManager.canProjectileAttackTarget(player, npc)) return true;
    const size = npc.getCurrentDefinition?.(player)?.getSize?.() ?? 1;
    return size > 1 && RegionManager.withProjectileActors([player, npc], () => RegionManager.canProjectileAttackBounds(
      player.getLocation(), npc.getLocation(), 1, 1, size, size, player.getPrivateArea()));
  }

  private static castSpellOnScriptedNpc(player: any, index: number, npc: any, spell: any, approached = false): boolean {
    const targetLocation = npc.getLocation();
    const playerLocation = player.getLocation();
    const privateArea = npc.getPrivateArea();
    const playerBoat = BoatManager.getBoatAboard(player);
    const npcBoat = BoatManager.getBoatAboard(npc);
    // Telekinetic Grab reaches across the Theatre's maze walls; utility spells are not checked
    // for a combat line of sight.
    const needsLineOfSight = !(spell instanceof EffectSpells);
    if (playerLocation.getZ() !== targetLocation.getZ() ||
        (privateArea && privateArea !== player.getPrivateArea()) ||
        (npc.getOwner() && npc.getOwner() !== player) ||
        (npcBoat && npcBoat !== playerBoat) ||
        !spell.canCastOnTarget(player, npc) || !spell.canCast(player, false)) return false;
    const inApproachDistance = playerLocation.isWithinDistance(targetLocation, 10) &&
        (!needsLineOfSight || NPCOptionPacketListener.seesNpc(player, npc));
    if (!inApproachDistance) {
      // A spell on an NPC is an approach-distance op (LostCity apnpct, live: Wind Strike on
      // the Draynor tree): out of 10 tiles or out of sight, the player walks in and the cast
      // resolves there - "You can't attack this npc." included - instead of being dropped.
      if (approached) return false;
      player.getMovementQueue().walkToEntity(
        npc,
        () => {
          // As for an option: a trade, a teleport or a death on the way ends the cast.
          if (player.busy()) return;
          NPCOptionPacketListener.castSpellOnScriptedNpc(player, index, npc, spell, true);
        },
        10,
        !needsLineOfSight,
        false,
        1,
        false,
        () => NPCOptionPacketListener.seesNpc(player, npc),
      );
      return false;
    }

    let consumed = false;
    let consumptionAttempted = false;
    const event = {
      player,
      npc,
      npcId: npc.getContentId(player),
      npcIndex: index,
      spell,
      spellId: spell.spellId(),
      location: { x: targetLocation.getX(), y: targetLocation.getY(), z: targetLocation.getZ() },
      consumeRunes: () => {
        consumptionAttempted = true;
        if (consumed || !spell.canCast(player, true)) return false;
        consumed = true;
        player.setPositionToFace(targetLocation);
        const sound = spell.castSound();
        if (sound) Sounds.sendSound(player, sound);
        spell.startCast(player, npc);
        if (spell instanceof CombatSpell) spell.launchUnrolledProjectile(player);
        const experience = Number(spell.baseExperience()) || 0;
        if (experience > 0) player.getSkillManager().addExperiences(Skill.MAGIC, experience);
        return true;
      },
      handled: false,
    };
    const handled = PluginManager.emitSpellOnNpc(event);
    // A scripted cast may already have refused with its own resource/cooldown feedback.
    if (!handled && !consumptionAttempted && !npc.getCurrentDefinition?.(player)?.isAttackable?.()) {
      player.sendMessage("You can't attack this npc.");
    }
    return handled && consumed;
  }
}
