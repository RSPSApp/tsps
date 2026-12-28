/**
 * Desert Treasure II's opening, as rsprox 1703 (lines 13300-26000) shows it. The quest file keeps its
 * stages and rooms; this unit owns what the player sees and hears between them:
 * - the vault's first opening: after the door's message box a fade, the cutscene of the player
 *   walking into the vault and Asgarnia Smith following ("I don't understand... How?"), then the
 *   static vault with the player at 3937,9631 and Smith at 3932,9631 (dt2 2, then 4);
 * - leaving the vault behind a fade, to 3510,2971 facing east;
 * - the winch (anim 827, dt2 14, 3405,9803 a tick later), the crate's objectbox, Dr Banikan's lines
 *   (16, 18), the rocks' transcript (22) and the crevice (anim 827, then the war room and the
 *   "Unturned Stones" unlock);
 * - the Ancient Guardian: its shield (12337, 100) and body (12336, 200) on the boss HUD, the shield
 *   coming back six ticks after the last hit, the falling rocks with no message, and the death:
 *   24 with the call to Dr Banikan, a fade, 26 as he arrives and 28 once he has looked around.
 *
 * - Dr Banikan following the player about the war room from 28 (follower 12296 in varp 447,
 *   [1225]) until "Dr Banikan departs.": a fade, he is gone with varp 447 at -1 three ticks on, and
 *   the fade lifts on the transcript's own "Dr Banikan departs." box ([1447]-[1451]).
 *
 * The walk-in plays in full (rsprox 1703 [726]-[746]): one camera shot, the walk east to 3937,9631
 * and Smith following to 3932,9631 for his line; there is no later camera packet in the capture.
 */
const CameraShake = require("../../interface/CameraShake.plugin");
const { setCutsceneInterface } = require("../QuestScenes");
const { onTheWay, staying, taken, talkOn, watchScene } = require("../../world/Landing");

const OPENING_STEP = "desert-treasure-ii:opening-step";
const VAULT_SCENE = "desert-treasure-ii:vault-scene";
const SMITH_CUTSCENE = 12292;
const SMITH_CHATHEAD_ANIM = 571;
const SMITH_LINE = "I don't understand... How?";
/** Vault tiles (the quest's AncientVaultArea, plane 1): rsprox 1703 [726-752]. */
const VAULT_DOOR_TILE = [25, 31, 1];
const VAULT_LANDING = [33, 31, 1];
const SMITH_TILE = [28, 31, 1];
const VAULT_CAMERA = { move: [40, 28, 560], look: [13, 37, 360], rates: { rate: 232, rate2: 100 } };
/** Vault walk-in ticks from the cutscene copy's entry (rsprox 1703 [726]-[746]): camera +1, fade in
 * +2, the player's walk checkpoint +6, Smith in +17, his walk +19 and his line +21. */
const VAULT_WALK = { cameraTicks: 1, fadeInTicks: 2, walkTicks: 6, smithTicks: 17, smithWalkTicks: 2, smithLineTicks: 4 };
const VAULT_EXIT = [3510, 2971, 0];
const WINCH_ANIM = 827;
const WINCH_LANDING = [3405, 9803, 0];
const CRATE_SOUND = 2582;
const CRATE_EMPTY = "You search the crate, but find nothing of interest."; // rsprox 3229 [1750]
/** The lines the opening's stages move on (rsprox 1703 [838], [891], [981], [1000]). */
const SMITH_AGREED_LINE = "So we're agreed? Excellent! You'll find Terry at the Digsite Exam Centre. Good luck!";
const TERRY_LAST_LINE = "Great! I'll head over there and see if I can find him.";
const BANIKAN_WHERE_LINE = "Excellent! Where's that?";
const BANIKAN_PICKAXE_LINE = "Grab yourself a pickaxe and carefully clear away these rocks. There should be a pickaxe in the crate in the corner.";
const CREVICE_ANIM = 827;
const WAR_ROOM_MUSIC = 757; // Unturned Stones
const BANIKAN_WAR_ROOM_VARBIT = 15110;
/** follower_npc (varp 447) = id << 16 | index; live's follower is 12296, the multi of the 12293 we spawn. */
const FOLLOWER_VARP = 447;
const BANIKAN_FOLLOWER = 12296;
const BANIKAN_DEPARTS_STEP = "T24jg_";
const BANIKAN_DEPARTS_TICKS = 3;
/** The Ancient Guardian (rsprox 1703 [1033-1204]). */
const GUARDIAN = {
  shield: 12337, body: 12336, shieldMax: 100, bodyMax: 200,
  regenAfterTicks: 6, regenPerTick: 5, returnHp: 5,
  attackTicks: 5, meleeMax: 12, rockEvery: 5,
  meleeAnim: 10402, rockAnim: 10403, deathSound: 4985,
  rockSpot: 2529, rockSpotDelay: 20, rockSound: 4459, rockSoundDelay: 155, rockShake: 1678,
  rockLandTicks: 2, rockHitTicks: 3,
};

module.exports = function createOpening(api, ctx) {
  const { S, N, I, stage, setStage, syncNativeProgress, ghorrock, nextTicks, talk, keys } = ctx;
  const later = nextTicks;

  // ------------------------------------------------------------------ dt2 steps between stages

  /** A live dt2 value inside one stage (14, 16, 22, 26): it holds only while the stage does. */
  function setStep(p, value) {
    p.setAttribute(OPENING_STEP, `${stage(p)}:${value}`);
    syncNativeProgress(p);
  }
  function stepValue(p, rawStage = stage(p)) {
    const [at, value] = String(p.getAttribute(OPENING_STEP) ?? "").split(":").map(Number);
    return at === rawStage ? value || 0 : 0;
  }
  const inScene = (p) => !!p.getAttribute(VAULT_SCENE);

  // ------------------------------------------------------------------ the vault's first opening

  function camera(p, area) {
    const sender = p.getPacketSender();
    const [mx, my, mh] = VAULT_CAMERA.move;
    const [lx, ly, lh] = VAULT_CAMERA.look;
    const move = area.tile(mx, my, 1), look = area.tile(lx, ly, 1);
    const x = (tile) => tile.getX?.() ?? tile.x, y = (tile) => tile.getY?.() ?? tile.y;
    sender.sendCameraMoveTo?.(x(move), y(move), mh, VAULT_CAMERA.rates);
    sender.sendCameraLookAt?.(x(look), y(look), lh, VAULT_CAMERA.rates);
  }

  /**
   * After the door's message box (rsprox 1703 [721]): fade out, the vault's cutscene copy with the
   * camera over the hall [725-727], the walk east [730-739], Smith following him in [742-746] with
   * his line, then a fade [750] to the vault with the player at 3937,9631 and dt2 4 [752-754].
   */
  /**
   * A teleport or death after the fade leaves the vault copy: stop the scene where the player is,
   * restore the interface and camera, and let the door play it again. `screen`: the scene's `ghorrock.blackout`.
   */
  function vaultSceneLeft(p, area, screen, smith, here = true) {
    if (here && p.getPrivateArea?.() === area && !area.isDestroyed?.()) return false;
    if (smith?.isRegistered?.()) api.removeNpc(smith);
    p.__dt2VaultScenePlaying = false;
    p.getPacketSender().sendHideNpcOps?.(false);
    setCutsceneInterface(p, false);
    p.getPacketSender().sendCameraReset?.();
    screen.lift(false);
    return true;
  }

  function playVaultScene(p) {
    if (p.__dt2VaultScenePlaying) return; // a second door click during the fade
    p.__dt2VaultScenePlaying = true;
    p.setAttribute(VAULT_SCENE, true);
    syncNativeProgress(p); // 2 while it plays
    p.getMovementQueue?.().reset?.();
    const stillComing = onTheWay(p), screen = ghorrock.blackout(p);
    later(p, 2, () => {
      // Dead or taken elsewhere during the fade: it ends there; the flag stays, so the door plays it again.
      if (!stillComing()) {
        p.__dt2VaultScenePlaying = false;
        screen.lift(false);
        return;
      }
      // A window that another player opened under the black doesn't come along: as it closed, it would take Smith's line with it.
      p.getPacketSender().sendInterfaceRemoval?.();
      const area = ctx.enterVault(p, { scene: true });
      setCutsceneInterface(p, true);
      p.getPacketSender().sendHideNpcOps?.(true);
      let smith = null, talking = false, over = false;
      const there = onTheWay(p); // the way in is the scene's own move
      const left = () => over || (over = vaultSceneLeft(p, area, screen, smith, there() && !taken(p)));
      const end = () => { over = true; endVaultScene(p, area, screen, smith); };
      // Asked every tick until the click on Smith's line: who has died or left the copy is let go at once, the line with them, and
      // for one who has lost the line the scene ends as with that click.
      const letGo = (here) => (here ? end() : talking && p.getPacketSender().sendInterfaceRemoval?.());
      watchScene(p, later, { over: () => over, there: () => !left(), talking: () => talking, letGo });
      later(p, VAULT_WALK.cameraTicks, () => {
        if (!left()) camera(p, area);
      });
      later(p, VAULT_WALK.fadeInTicks, () => {
        if (!left()) screen.lift();
      });
      later(p, VAULT_WALK.walkTicks, () => {
        if (!left()) p.getMovementQueue?.().addCheckpoint?.(area.tile(...VAULT_LANDING));
      });
      later(p, VAULT_WALK.smithTicks, () => {
        if (left()) return;
        smith = api.core.NPC.create(SMITH_CUTSCENE, area.tile(...VAULT_DOOR_TILE));
        smith.setOwner?.(p);
        smith.setOwnerOnly?.(true);
        smith.__skipDefaultRespawn = true;
        smith.setPositionToFace?.(area.tile(...SMITH_TILE));
        area.add(smith);
        api.core.World.getAddNPCQueue().push(smith);
        later(p, VAULT_WALK.smithWalkTicks, () => {
          if (!left()) smith.getMovementQueue?.().addCheckpoint?.(area.tile(...SMITH_TILE));
        });
        later(p, VAULT_WALK.smithLineTicks, () => {
          if (left()) return;
          const { DialogueChainBuilder, NpcDialogue, ActionDialogue } = api.core;
          p.getDialogueManager().startDialogues(new DialogueChainBuilder()
            .add(new NpcDialogue(0, SMITH_CUTSCENE, SMITH_LINE, undefined, SMITH_CHATHEAD_ANIM))
            .add(new ActionDialogue(1, { execute() { p.getDialogueManager().reset(); end(); } })));
          talking = true;
        });
      });
    });
  }

  function endVaultScene(p, area, opened, smith) {
    if (vaultSceneLeft(p, area, opened, smith)) return;
    const stillThere = onTheWay(p), screen = ghorrock.blackout(p);
    later(p, 2, () => {
      if (vaultSceneLeft(p, area, screen, smith, stillThere())) return;
      if (smith?.isRegistered?.()) api.removeNpc(smith);
      p.setAttribute(VAULT_SCENE, false);
      p.__dt2VaultScenePlaying = false;
      p.getPacketSender().sendHideNpcOps?.(false);
      setCutsceneInterface(p, false);
      p.getPacketSender().sendCameraReset?.();
      p.moveTo(area.tile(...VAULT_LANDING));
      const there = onTheWay(p);
      ctx.spawnVaultSmith(p, area);
      syncNativeProgress(p); // 4
      later(p, 2, () => screen.lift(there()));
    });
  }

  /** Steps 48795 (or the door) out of the vault: fade, then 3510,2971 facing east (rsprox 1703 [847-849]). */
  function leaveVault(p, leave) {
    p.getMovementQueue?.().reset?.();
    const stillComing = onTheWay(p), screen = ghorrock.blackout(p);
    later(p, 2, () => {
      // Teleported out or dead meanwhile: the way out does not take them, and the screen opens.
      if (!stillComing()) return screen.lift(false);
      leave();
      p.moveTo(new api.core.Location(...VAULT_EXIT));
      p.setPositionToFace?.(new api.core.Location(VAULT_EXIT[0] + 1, VAULT_EXIT[1], 0));
      screen.lift();
    });
  }

  // ------------------------------------------------------------------ the dig site

  /** rsprox 1703 [956-957]: anim 827 and dt2 14, then the excavation at 3405,9803. */
  function useWinch(p) {
    p.getMovementQueue?.().reset?.();
    p.performAnimation(new api.core.Animation(WINCH_ANIM));
    if (stage(p) === S.DIG) setStep(p, 14);
    const stillComing = onTheWay(p);
    later(p, 1, () => stillComing() && p.moveTo(new api.core.Location(...WINCH_LANDING)));
  }

  /**
   * rsprox 1703 [1009]: objectbox (193) with the pickaxe and sound 2582. The pickaxe is for the
   * rocks: once they are cleared, or with a pickaxe of the player's own, the crate is empty
   * (rsprox 3229 [1750], a finished account with a dragon pickaxe).
   */
  function searchCrate(p, needsPickaxe) {
    if (!needsPickaxe) return ctx.statement(p, CRATE_EMPTY);
    if (p.getInventory().getFreeSlots() < 1) return p.sendMessage("You don't have enough inventory space.");
    p.getInventory().adds(I.BRONZE_PICKAXE, 1);
    p.getPacketSender().sendSound(CRATE_SOUND, 0, 0);
    ghorrock.objectbox(p, I.BRONZE_PICKAXE, "You search the crate and find a bronze pickaxe.");
  }

  /** rsprox 1703 [1032-1033]: anim 827, the war room a tick later, and "Unturned Stones". */
  function enterCrevice(p, enter) {
    p.getMovementQueue?.().reset?.();
    p.performAnimation(new api.core.Animation(CREVICE_ANIM));
    const stillComing = onTheWay(p);
    later(p, 1, () => {
      if (!stillComing()) return;
      enter();
      api.emitCustomEvent("music:unlock-track", { player: p, trackId: WAR_ROOM_MUSIC });
    });
  }

  /**
   * dt2 values sent on dialogue lines (rsprox 1703 [838], [891], [981], [1000], [1029], [1225], [1240], [1329], [1439]).
   * A line event fires as the chain is built, ahead of the lines before it: `before` runs as the
   * line itself shows.
   */
  function dialogueLine(event) {
    const p = event.player;
    const text = event.text;
    if (!p) return;
    const onShow = (action) => {
      const previous = event.before;
      event.before = () => { previous?.(); action(); };
    };
    if (stage(p) === S.STARTED && text === "How about I look around while I think about it?") {
      onShow(() => { p.setAttribute(keys.ATTR_SMITH_INTRO, true); syncNativeProgress(p); }); // 4 -> 6
    } else if (stage(p) === S.STARTED && text === SMITH_AGREED_LINE) {
      onShow(() => setStage(p, S.VAULT)); // rsprox 1703 [838]: 8 -> 10
    } else if (stage(p) === S.VAULT && text === TERRY_LAST_LINE) {
      onShow(() => setStage(p, S.DIG)); // rsprox 1703 [891]: 10 -> 12
    } else if (stage(p) === S.DIG && text === BANIKAN_WHERE_LINE) {
      onShow(() => stage(p) === S.DIG && stepValue(p) < 16 && setStep(p, 16)); // rsprox 1703 [981]: 14 -> 16
    } else if (stage(p) === S.DIG && text === BANIKAN_PICKAXE_LINE) {
      onShow(() => setStage(p, S.ROCKS)); // rsprox 1703 [1000]: 16 -> 18
    } else if (ctx.golemReactionLine?.(event, onShow)) {
      // A record's last reaction line counts its name as asked (Quest.js golemReactionLine).
    } else if (stage(p) === S.GUARDIAN && text === "I'll go in first and make sure it's safe. I'll call you down when you're good to join me.") {
      event.after = () => setStep(p, 22);
    } else if (stage(p) === S.MACHINE && text === "And on that note, we should take a look around." && !p.getAttribute(keys.BANIKAN_BRIEFED)) {
      onShow(() => {
        if (p.getAttribute(keys.BANIKAN_BRIEFED)) return;
        p.setAttribute(keys.BANIKAN_BRIEFED, true); // 26 -> 28
        p.getPacketSender().sendVarbit(BANIKAN_WAR_ROOM_VARBIT, 0);
        syncNativeProgress(p);
        banikanFollow(p, ctx.warRoomBanikan?.(p)); // rsprox 1703 [1225]
      });
    } else if (stage(p) === S.MACHINE && text === "We'll need to power it up I guess. Let me see what I can do." && !p.getAttribute(keys.GOLEM_INSPECTED)) {
      // rsprox 1703 [1240]: 28 -> 30 with this line, the sixth of the golem's inspection.
      onShow(() => { p.setAttribute(keys.GOLEM_INSPECTED, true); syncNativeProgress(p); });
    } else if (stage(p) === S.MACHINE && p.getAttribute(keys.GOLEM_SOLVED)
      && (text === "I guess you should do as it asks." || text === "Please specify a search term.")) {
      onShow(() => stepValue(p) !== 36 && setStep(p, 36)); // rsprox 1703 [1329]: 34 -> 36
    } else if (stage(p) === S.MACHINE && ctx.allNamesSearched?.(p)
      && text === "I'd appreciate that. Anyway, time to see if this golem has what I'm after as well...") {
      onShow(() => setStep(p, 38)); // rsprox 1703 [1439]: 36 -> 38
    }
  }

  // ------------------------------------------------------------------ the Ancient Guardian

  function hud(p, event, values) {
    api.emitCustomEvent(`boss-hud:${event}`, { player: p, ...values });
  }

  /** Its bar goes with whoever leaves its room, the shield's or the body's: no other boss's does. */
  function hideGuardianBar(p) {
    for (const npcId of [GUARDIAN.shield, GUARDIAN.body]) hud(p, "hide", { npcId, fade: false, afterTicks: 0 });
  }

  function spawnGuardian(p, area, tile) {
    const guardian = api.core.NPC.create(GUARDIAN.shield, tile);
    guardian.setOwner?.(p);
    guardian.setOwnerOnly?.(true);
    guardian.__skipDefaultRespawn = true;
    guardian.setScriptedMovement?.(true);
    // Wiki (Ancient Guardian (Desert Treasure II)): "the guardian is immune to freezes from the spells themselves".
    guardian.setFlag?.("combat:unfreezable");
    guardian.setMaxHitpoints?.(GUARDIAN.shieldMax);
    guardian.setHitpoints?.(GUARDIAN.shieldMax);
    // rsprox 1703 (revision 226) [1035-1203]: x1.00 combat and Hitpoints XP in both forms, through
    // every swap, where the formula on the body's 200 hitpoints gives 2.5%.
    guardian.setCombatXpMultiplier?.(1);
    const cycle = api.core.World.getProcessCycle?.() ?? 0;
    guardian.__dt2Guardian = {
      shielded: true, bodyHp: GUARDIAN.bodyMax, lastDamage: cycle, nextAttack: cycle + GUARDIAN.attackTicks,
      attacks: 0, rocks: [], shownHp: GUARDIAN.shieldMax, owner: p,
    };
    area.add(guardian);
    api.core.World.getAddNPCQueue().push(guardian);
    // rsprox 1703 [1033]: the HUD with the shield, 100/100.
    hud(p, "show", { npcId: GUARDIAN.shield, current: GUARDIAN.shieldMax, maximum: GUARDIAN.shieldMax });
    return guardian;
  }

  /**
   * While shielded only melee and the Ancient spellbook hurt it (Wiki). The hit that would empty the
   * shield breaks it instead, with no overkill on the body: 12336 at its own hitpoints of 200.
   */
  function modifyHit({ npc, hit }, ancientMagic) {
    const state = npc?.__dt2Guardian;
    const player = hit.getAttacker?.();
    if (!state || player !== npc.getOwner?.()) return;
    const type = hit.getCombatMethod?.().type();
    const allowed = type === api.core.CombatType.MELEE || (type === api.core.CombatType.MAGIC && ancientMagic(player));
    if (state.shielded && !allowed) {
      for (const damage of hit.getHits()) damage.setDamage(0);
      hit.updateTotalDamage();
      return;
    }
    // rsprox 1703 [1164-1190]: melee misses (0 hitsplats at 1174, 1179 and 1184) hold the shield off, which comes
    // back six ticks after the last of them; a splashed spell ([1108], back at 1110) does not.
    if (hit.getTotalDamage() <= 0) {
      if (type === api.core.CombatType.MELEE) state.lastDamage = api.core.World.getProcessCycle();
      return;
    }
    state.lastDamage = api.core.World.getProcessCycle();
    if (!state.shielded || hit.getTotalDamage() < npc.getHitpoints()) return;
    for (const damage of hit.getHits()) damage.setDamage(0);
    hit.updateTotalDamage();
    state.shielded = false;
    npc.setNpcTransformationId(GUARDIAN.body);
    npc.setMaxHitpoints(GUARDIAN.bodyMax);
    npc.setHitpoints(state.bodyHp);
    state.shownHp = state.bodyHp;
    hud(player, "update", { npcId: GUARDIAN.body, current: state.bodyHp, maximum: GUARDIAN.bodyMax });
  }

  function processGuardian(player, boss, protectedFromMelee) {
    const state = boss?.__dt2Guardian;
    if (!state || boss.getHitpoints() <= 0 || player.getHitpoints() <= 0) return;
    if (boss.isRegistered?.() === false && !api.core.World.getAddNPCQueue().includes(boss)) return;
    const cycle = api.core.World.getProcessCycle();
    if (state.lastCycle === cycle) return;
    state.lastCycle = cycle;
    boss.getCombat().getLastAttack().reset();
    const here = player.getLocation();
    for (const rock of state.rocks.filter(rock => rock.due <= cycle)) {
      if (here.getX() === rock.x && here.getY() === rock.y) {
        player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(15 + Math.floor(Math.random() * 11), api.core.HitMask.RED).markAttack()]);
      }
    }
    state.rocks = state.rocks.filter(rock => rock.due > cycle);
    // rsprox 1703 [1110], [1152], [1190]: six ticks after the last hit the shield comes back at 5,
    // then fills 5 a tick.
    if (cycle - state.lastDamage >= GUARDIAN.regenAfterTicks) {
      if (!state.shielded) {
        state.bodyHp = boss.getHitpoints();
        state.shielded = true;
        boss.setNpcTransformationId(GUARDIAN.shield);
        boss.setMaxHitpoints(GUARDIAN.shieldMax);
        boss.setHitpoints(GUARDIAN.returnHp);
        state.shownHp = GUARDIAN.returnHp;
        hud(player, "update", { npcId: GUARDIAN.shield, current: GUARDIAN.returnHp, maximum: GUARDIAN.shieldMax });
      } else if (boss.getHitpoints() < GUARDIAN.shieldMax) {
        boss.setHitpoints(Math.min(GUARDIAN.shieldMax, boss.getHitpoints() + GUARDIAN.regenPerTick));
      }
    }
    if (boss.getHitpoints() !== state.shownHp) {
      state.shownHp = boss.getHitpoints();
      hud(player, "update", { current: state.shownHp });
    }
    if (boss.calculateDistance(player) > 1) {
      if (boss.getMovementQueue().size() === 0) api.core.PathFinder.calculateEntityRoute(boss, player);
      return;
    }
    if (cycle < state.nextAttack) return;
    state.nextAttack = cycle + GUARDIAN.attackTicks;
    state.attacks++;
    if (state.attacks % GUARDIAN.rockEvery === 0) {
      // rsprox 1703 (21186, 22067, 22975, 23671): anim 10403; two ticks later the rocks' spot
      // animation around the player, the area sound, the shake and synth 1678. No message.
      boss.performAnimation(new api.core.Animation(GUARDIAN.rockAnim));
      const centre = { x: here.getX(), y: here.getY(), z: here.getZ() };
      later(player, GUARDIAN.rockLandTicks, () => {
        const sender = player.getPacketSender();
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const tile = new api.core.Location(centre.x + dx, centre.y + dy, centre.z);
            sender.sendGraphic(new api.core.Graphic(GUARDIAN.rockSpot, GUARDIAN.rockSpotDelay), tile);
            state.rocks.push({ x: tile.getX(), y: tile.getY(), due: api.core.World.getProcessCycle() + GUARDIAN.rockHitTicks });
          }
        }
        sender.sendAreaSound?.(GUARDIAN.rockSound, centre.x, centre.y, centre.z, 1, GUARDIAN.rockSoundDelay, 3);
        for (const slot of [0, 1, 2]) CameraShake.send(sender, "combat", slot, 5, 0, 0);
        sender.sendSoundEffect(GUARDIAN.rockShake, 5, 0, 255);
      });
    } else {
      boss.performAnimation(new api.core.Animation(GUARDIAN.meleeAnim));
    }
    // rsprox 1703 [1038-1204]: every attack, the rocks' too, is a blow that rolls to hit (five of the 33 got through),
    // up to 12.
    if (protectedFromMelee(player)) return;
    const accurate = api.core.AccuracyFormulasDpsCalc.rollAccuracy(boss, player, api.core.CombatType.MELEE);
    const damage = accurate ? Math.floor(Math.random() * (GUARDIAN.meleeMax + 1)) : 0;
    player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, damage ? api.core.HitMask.RED : api.core.HitMask.BLUE).markAttack()]);
  }

  /**
   * The death (rsprox 1703 [1204-1225]): sound 4985; five ticks on, 24 and the call to Dr Banikan
   * (familiar-faces-entering-the-military-installation); its action _3MLgG clears the HUD behind a
   * fade, and he arrives with 26 and dt2_banikan_war_room set. Whoever has left meanwhile hears it from him in the war room.
   */
  function guardianKilled(p) {
    p.getPacketSender().sendSound(GUARDIAN.deathSound, 0, 0);
    const there = staying(p);
    later(p, 5, () => {
      setStage(p, S.MACHINE);
      ctx.guardianCleared(p);
      // Asked for the room as well: its last blow may land once they have left. He tells them there when they are back.
      if (there() && ctx.inWarRoom(p)) talk(p, N.DR_BANIKAN, "familiar-faces-entering-the-military-installation");
    });
  }

  function banikanArrives(event) {
    const p = event.player;
    if (event.stepId !== "_3MLgG" || stage(p) !== S.MACHINE || p.getAttribute(keys.BANIKAN_BRIEFED) || stepValue(p) >= 26) return false;
    event.wait = (resume) => {
      hud(p, "hide", { fade: false, afterTicks: 0 });
      const there = onTheWay(p), goOn = talkOn(p, resume), screen = ghorrock.blackout(p);
      later(p, 3, () => {
        setStep(p, 26);
        p.getPacketSender().sendVarbit(BANIKAN_WAR_ROOM_VARBIT, 1);
        ctx.spawnWarRoomBanikan(p);
        screen.lift(there());
        later(p, 1, goOn);
      });
    };
    return true;
  }

  // ------------------------------------------------------------------ Dr Banikan follows

  /** From 28 Dr Banikan follows the player about the war room (rsprox 1703 [1225]-[1450]). */
  function banikanFollow(p, npc) {
    if (!npc || p.getAttribute(keys.BANIKAN_LEFT)) return;
    npc.setFollowing?.(p);
    npc.setMobileInteraction?.(p);
    const index = npc.getIndex?.() ?? 0;
    p.getPacketSender().sendConfig?.(FOLLOWER_VARP, (BANIKAN_FOLLOWER << 16) | (index & 0xffff));
  }

  /** The war room left or Banikan gone: the follower slot empties, if it is his. */
  function banikanUnfollow(p, npc) {
    npc?.setFollowing?.(null);
    const sender = p.getPacketSender();
    const current = sender.getVarp?.(FOLLOWER_VARP);
    if (current === undefined || (current >>> 16) === BANIKAN_FOLLOWER) sender.sendConfig?.(FOLLOWER_VARP, -1);
  }

  /**
   * "Dr Banikan departs." (rsprox 1703 [1447]-[1451]): the screen fades, three ticks on he is gone
   * and varp 447 is -1, and the transcript carries on (its "Dr Banikan departs." box) as it lifts.
   */
  function banikanDeparts(event) {
    const p = event.player;
    if (event.stepId !== BANIKAN_DEPARTS_STEP || stage(p) !== S.MACHINE || p.getAttribute(keys.BANIKAN_LEFT)
      || !ctx.allNamesSearched?.(p)) return false;
    event.wait = (resume) => {
      const there = onTheWay(p), goOn = talkOn(p, resume), screen = ghorrock.blackout(p);
      later(p, BANIKAN_DEPARTS_TICKS, () => {
        const npc = ctx.warRoomBanikan?.(p);
        banikanUnfollow(p, npc);
        ctx.banikanLeft?.(p);
        screen.lift(there());
        goOn();
      });
    };
    return true;
  }

  return {
    banikanFollow, banikanUnfollow, banikanDeparts,
    OPENING_STEP, VAULT_SCENE, setStep, stepValue, inScene, playVaultScene, leaveVault, useWinch, searchCrate,
    enterCrevice, dialogueLine, spawnGuardian, hideGuardianBar, modifyHit, processGuardian, guardianKilled, banikanArrives, GUARDIAN,
  };
};
