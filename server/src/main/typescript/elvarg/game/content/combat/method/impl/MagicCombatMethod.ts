import * as fs from "fs";
import * as path from "path";
import { CombatPosition } from "../../CombatPosition";
import { CombatMethod } from "../CombatMethod";
import { Animation } from "../../../../model/Animation";
import { Graphic } from "../../../../model/Graphic";
import { Projectile } from "../../../../model/Projectile";
import { Sounds } from "../../../../Sounds";
import { Sound } from "../../../../Sound";
import { World } from "../../../../World";
import { CombatFactory } from "../../CombatFactory";
import { CombatType } from "../../CombatType";
import { PendingHit } from "../../hit/PendingHit";
import { Mobile } from "../../../../entity/impl/Mobile";
import { Player } from "../../../../entity/impl/player/Player";
import { GraphicHeight } from "../../../../model/GraphicHeight";
import { MagicSpellbook } from "../../../../model/MagicSpellbook";
import { Skill } from "../../../../model/Skill";
import type { CombatSpell } from "../../magic/CombatSpell";
import { Spell } from "../../magic/Spell";
import { Autocasting } from "../../magic/Autocasting";
import { CrossFloor } from "../../../../CrossFloor";
import { ChatType } from "../../../../../net/protocol/ClientProtocol";
import { lazyRequire } from "../../../../../util/LazyRequire";


const getCombatSpells = lazyRequire(() => require("../../magic/CombatSpells").CombatSpells);

/** NPC id -> the height a standard-book spell's impact and splash show at on it; 124 for every other target. */
let impactHeightByNpc: Map<number, number> | undefined;
/** Impact graphic -> the height it and its spell's splash show at on any other monster (Confuse and Weaken). */
let impactHeightByGraphic: Map<number, number>;
function impactHeightOf(npcId: number, graphicId: number): number | undefined {
    if (!impactHeightByNpc) {
        const file = path.resolve("data", "definitions", "spell-impact-heights.json");
        const { monsters, impacts } = JSON.parse(fs.readFileSync(file, "utf8")) as {
            monsters: { height: number; ids: number[] }[]; impacts: { height: number; graphic: number }[];
        };
        impactHeightByGraphic = new Map(impacts.map(({ height, graphic }): [number, number] => [graphic, height]));
        impactHeightByNpc = new Map(monsters.flatMap(({ height, ids }) => ids.map((id): [number, number] => [id, height])));
    }
    return impactHeightByNpc.get(npcId) ?? impactHeightByGraphic.get(graphicId);
}

let standardBookSpellIds: Set<number> | undefined;
/** Whether `spell` is in the standard book. A powered staff's own spell also answers NORMAL, but goes by the staff's item id. */
function isStandardBookSpell(spell: CombatSpell): boolean {
    if (spell.getSpellbook?.() !== MagicSpellbook.NORMAL) return false;
    standardBookSpellIds ??= new Set((Object.values(getCombatSpells()) as any[])
        .filter((entry) => entry?.getSpellbook?.() === MagicSpellbook.NORMAL).map((entry) => entry.spellId()));
    return standardBookSpellIds.has(spell.spellId());
}

export class MagicCombatMethod extends CombatMethod {

    public static SPLASH_GRAPHIC = new Graphic(85, GraphicHeight.SPELL_IMPACT);
    /**
     * Wiki (Ice Barrage and the other area spells): a cast targets "up to nine targets in a 3x3 grid
     * around its primary target", so with the target counted a burst or barrage catches at most eight
     * other victims however many share the nine tiles.
     */
    private static readonly AREA_SPELL_TARGET_LIMIT = 9;
    /** Casters whose current cast has not paid its base XP yet: set by start(), paid by hits(). */
    private static readonly baseExperienceOwed = new WeakSet<Mobile>();
    /** Wind strike; used when an npc has no projectile configured. */
    private static readonly DEFAULT_NPC_PROJECTILE = 91;
    private static readonly MAGIC_CAST_DEBUG =
        process.env.MAGIC_CAST_DEBUG === "1" ||
        process.env.MAGIC_CAST_DEBUG === "true";
    private static readonly CAST_SOUNDS: Readonly<Record<number, number>> = {
        1: 2540,
        1152: 220, 1153: 119, 1154: 211, 1156: 132, 1157: 3011, 1158: 160,
        1160: 218, 1161: 127, 1163: 209, 1166: 130, 1169: 157, 1171: 122,
        1172: 216, 1175: 207, 1177: 128, 1181: 155, 1183: 222, 1185: 213,
        1188: 134, 1189: 162, 1542: 3009, 1543: 148, 1562: 3004, 1572: 101,
        1582: 3003, 1592: 151, 12037: 1718,
        // Ancients share one cast sound per element (ice_cast, blood_cast, smoke_cast, shadow_cast;
        // RSProx 1703, 1833 and 553 send them as the caster's synths on the cast tick). #3241
        12861: 171, 12871: 171, 12881: 171, 12891: 171,
        12901: 106, 12911: 106, 12919: 106, 12929: 106,
        12939: 183, 12951: 183, 12963: 183, 12975: 183,
        12987: 178, 12999: 178, 13011: 178, 13023: 178,
        // Capture: Undead Grasp.
        21832: 5030,
        // OSRS Wiki List of sound IDs, Surge casts.
        21876: 4028, 21877: 4030, 21878: 4025, 21879: 4032,
        // Captures (rsprox 435, 1545): Tele Block cast.
        12445: 202,
    };
    /** Live plays a spell's cast sound for everyone but the caster as an area sound this far round the caster. */
    public static readonly CAST_SOUND_RADIUS = 10;
    /** Live plays a spell's impact and its splash as an area sound this far round the target's tile. */
    public static readonly IMPACT_SOUND_RADIUS = 10;
    private static readonly IMPACT_SOUNDS: Readonly<Record<number, number>> = {
        1: 1460,
        1152: 221, 1153: 121, 1154: 212, 1156: 133, 1157: 3010, 1158: 161,
        1160: 219, 1161: 126, 1163: 210, 1166: 131, 1169: 158, 1171: 124,
        1172: 217, 1175: 208, 1177: 129, 1181: 156, 1183: 223, 1185: 214,
        1188: 135, 1189: 163, 1542: 3008, 1543: 150, 1562: 3005, 1572: 99,
        1582: 3002, 1592: 153, 12037: 174,
        12861: 173, 12871: 169, 12881: 170, 12891: 168,
        12901: 110, 12911: 104, 12919: 105, 12929: 102, 12939: 185,
        12951: 181, 12963: 182, 12975: 180, 12987: 179, 12999: 176,
        13011: 177, 13023: 175,
        // Capture: Undead Grasp (an area sound at the target).
        21832: 5055,
        // OSRS Wiki List of sound IDs, Surge impacts.
        21876: 4027, 21877: 4029, 21878: 4026, 21879: 4031,
        // Captures (rsprox 435, 1545): Tele Block landing. No recording shows its splash; it keeps the usual one.
        12445: 203,
    };

    public type(): CombatType {
        return CombatType.MAGIC;
    }

    /**
     * Wiki (Hit delay): a player's magic lands 1 + (1 + distance) / 3 ticks after the cast, the
     * distance measured edge to edge (to the target's nearest tile); barrage spells measure to
     * its south-west tile, and bursts too (recorded: isAreaSpell). A spell with a fixed delay of its own keeps it.
     *
     * An NPC's cast lands when its projectile does (the legacy magic shape, 46 + 10 cycles a
     * tile). A fixed 3 ticks hit a player a tick before a spell from 10 tiles arrived, and a
     * tick after one from the next tile had landed (#1862).
     */
    public static hitDelay(attacker: Mobile, target: Mobile, spell?: any): number {
        const own = spell?.hitDelay?.();
        if (typeof own === "number") return own;
        if (!attacker.isPlayer()) return Projectile.arrivalTicks(attacker, target, Projectile.LEGACY_MAGIC_END_BASE);
        const { distance, crossFloor } = MagicCombatMethod.landingDistance(attacker, target, spell);
        if (crossFloor) {
            return Projectile.ticksToLand(Projectile.LEGACY_MAGIC_END_BASE + distance * 10);
        }
        return 1 + Math.floor((1 + distance) / 3);
    }

    /** Flight distance in tile units from the attacker to the nearest tile of the target. */
    private static edgeDistance(attacker: Mobile, target: Mobile): number {
        return CombatPosition.edgeDistance(attacker, target);
    }

    /**
     * A blood spell that hits sends one spam line per cast: "opponent's" for one target and
     * "opponents'" for two or more (rsprox_transcripts/226/01702.txt and 234/00821.txt: every
     * singular line follows exactly one blood impact; 238/01224.txt tick 3066 for Blood Blitz). An accurate impact
     * counts even for 0 damage: 234/00821.txt tick 4446, a Barrage on a just-killed nechryael spawn (base Magic XP
     * only, no Hitpoints XP), still sent the singular line. A target immune to the leech gives none (Wiki, Blood spells:
     * the message is for "activation of the life leech effect").
     */
    private static sendBloodDrainLine(character: Mobile, spell: CombatSpell, hits: PendingHit[]): void {
        if (!character.isPlayer()) return;
        const CombatSpells = getCombatSpells();
        if (![CombatSpells.BLOOD_RUSH, CombatSpells.BLOOD_BURST, CombatSpells.BLOOD_BLITZ, CombatSpells.BLOOD_BARRAGE].includes(spell)) return;
        const drained = hits.filter((hit) => hit.isAccurate() && hit.spellEffectApplied()).length;
        if (drained === 0) return;
        character.getAsPlayer().getPacketSender().sendTypedMessage(ChatType.SPAM,
            drained === 1 ? "You drain some of your opponent's health." : "You drain some of your opponents' health.");
    }

    /**
     * The bursts and barrages, both timed to a large target's south-west tile. The Wiki's Hit delay page names only
     * barrages, but every recorded Ice Burst on a large monster does the same: rsprox.net 3273 (17 casts), rsprox.com
     * 4356f05d60654a6da6a829269c3b77e4 (ticks 2317-2327) and 6b833ac5b1b2445d84ece8d8e5d3e9f5 (6511-6531).
     */
    private static isAreaSpell(spell: any): boolean {
        return typeof spell?.spellRadius === "function" && spell.spellRadius() > 0;
    }

    public hits(character: Mobile, target: Mobile): PendingHit[] {
        let spell = character.getCombat().getSelectedSpell();
        const context = Spell.getCastContext(character, spell);
        // A spell cast is never a special attack: a special armed meanwhile (Soul Rend, Condemn)
        // keeps its energy and must not lend the spell its accuracy or damage (ordinary).
        const delay = MagicCombatMethod.hitDelay(character, target, spell);
        let hits: PendingHit[] = [new PendingHit(character, target, this,
            { delay, handleAfterHitEffects: true, ordinary: true }, undefined, context).setSpell(spell)];


        if (!spell) {
            return hits;
        }

        let multiCombatHits: PendingHit[] = [];

        for (let hit of hits) {
            // Before the hit's effects: a staff's last charge still colours its own cast.
            spell.launchProjectile?.(hit);
            spell.onHitCalc(hit);
            MagicCombatMethod.queueProjectileGraphic(hit);

            const spellRadius =
                spell.getSpellbook() === MagicSpellbook.ANCIENT && typeof (spell as any).spellRadius === "function"
                    ? (spell as any).spellRadius()
                    : 0;
            const isAncientSpell = spell.getSpellbook() === MagicSpellbook.ANCIENT;
            if (!isAncientSpell || spellRadius <= 0) {
                continue;
            }
            // Wiki (Ice/Blood Barrage): the spell's accuracy "rolls for each opponent individually
            // ... unlike chinchompas", whose primary roll decides the whole blast. A splash on the
            // target therefore still rolls every other victim in the area.
            // Wiki (Ancient Magicks; Multicombat area): the area spells hit more than one target only in multicombat, and
            // the target's zone decides (CombatFactory.areaAttackSpreads).
            if (!CombatFactory.areaAttackSpreads(character, target)) {
                continue;
            }

            // The splash picks victims of the primary target's kind; an NPC caster has no local lists,
            // so it draws from the world (canAttackSecondaryTarget applies the radius and multi rules).
            let it: Iterable<Mobile>;
            if (character.isPlayer()) {
                it = target.isPlayer() ? (character as Player).getLocalPlayers().values() : (character as Player).getLocalNpcs().values();
            } else {
                it = target.isPlayer()
                    ? World.getPlayers()
                    : World.getNpcsNear(target.getLocation(), spellRadius, target.getPrivateArea());
            }

            for (let next of it) {
                if (hits.length + multiCombatHits.length >= MagicCombatMethod.AREA_SPELL_TARGET_LIMIT) {
                    break;
                }
                if (!CombatFactory.canAttackSecondaryTarget(character, target, next, spellRadius)) {
                    continue;
                }
                // Each caught victim is hit by the spell in its own right, so it gets the spell's
                // impact (or splash) graphic and sound as the primary target does, not only its
                // own damage: an Ice Barrage encases every target it catches. It lands with the
                // primary target, whatever its own distance (RSProx: 45 of 45 victims whose own
                // distance would give another tick).
                let pendingHit: PendingHit = new PendingHit(character, next, this,
                    { delay, handleAfterHitEffects: true, ordinary: true }, undefined, context)
                    .setSpell(spell).setPrimaryTarget(false);
                multiCombatHits.push(pendingHit);
                spell.onHitCalc(pendingHit);
            }
        }
        const landingCycle = MagicCombatMethod.ancientLandingCycle(character, target, spell);
        if (landingCycle != null) {
            for (const hit of hits.concat(multiCombatHits)) MagicCombatMethod.queueAncientImpact(hit, landingCycle);
        }
        MagicCombatMethod.payBaseExperience(character, target, spell, hits[0].isAccurate());
        MagicCombatMethod.sendBloodDrainLine(character, spell, hits.concat(multiCombatHits));
        if (multiCombatHits.length > 0) {
            return hits.concat(multiCombatHits);
        }
        return hits;
    }

    /**
     * The graphic a cast shows on `target`: its impact (or `swapped`, one content gave this cast), or its splash.
     * A standard-book spell splashes at the height live gives this monster (spell-impact-heights.json), and lands
     * at it if its impact is at 124 elsewhere: Entangle, the god spells and Tele Block land at their own. No recording has another book's spell or a swapped impact (the Slayer's
     * staff (e)'s dart) on those monsters, so these keep their own height, as does everything on a player.
     */
    public static landingGraphic(target: Mobile, spell: CombatSpell, accurate: boolean, swapped?: Graphic | null): Graphic | null | undefined {
        const impact = spell.endGraphic();
        const graphic = accurate ? swapped ?? impact : spell.splashGraphic?.() ?? MagicCombatMethod.SPLASH_GRAPHIC;
        if (accurate && (swapped || impact?.height !== GraphicHeight.SPELL_IMPACT)) return graphic;
        if (!target?.isNpc?.() || !isStandardBookSpell(spell)) return graphic;
        const height = impactHeightOf(target.getAsNpc().getId(), impact?.id ?? -1);
        return height === undefined || !graphic ? graphic : Graphic.atHeight(graphic.id, height, graphic.delay);
    }

    private static queueProjectileGraphic(hit: PendingHit): void {
        const spell = hit.getSpell();
        const target = hit.getTarget();
        const visual = spell?.getProjectileVisual?.(hit.getSpellContext(), target);
        if (!visual || visual.queued) return;
        // Live sends the impact (or splash) area sound at the cast, delayed to the projectile's end cycle
        // (RSProx 227/00102 tick 232: sound_area 161 delay=106 for a projectile ending at 106), beside the graphic.
        if (!visual.soundQueued) {
            const sound = hit.isAccurate() ? MagicCombatMethod.impactSoundFor(spell) : Sound.SPELL_FAIL_SPLASH;
            const at = target.getLocation?.();
            if (sound && at) {
                Sounds.playAreaSound({
                    soundId: sound.getId(), source: target, x: at.getX(), y: at.getY(), level: at.getZ(),
                    loops: sound.getLoopType(), delay: visual.endCycleOffset + sound.getDelay(),
                    radius: MagicCombatMethod.IMPACT_SOUND_RADIUS,
                });
                visual.soundQueued = true;
            }
        }
        const graphic = MagicCombatMethod.landingGraphic(target, spell, hit.isAccurate(), visual.impact);
        if (!graphic || typeof graphic.withDelay !== "function") return;
        const delayed = graphic.withDelay(visual.endCycleOffset + graphic.getDelay());
        target.performGraphic(delayed);
        visual.queued = target.getGraphic() === delayed;
    }

    /**
     * The client cycle a player's Ancient combat spell lands on, counted from the cast: the legacy magic
     * shape's 46 + 10 a tile over the distance hitDelay uses (to a burst or barrage target's south-west tile,
     * to the nearest tile for the others). RSProx: 1,295 of 1,297 live barrage casts delay every
     * victim's graphic by exactly that, from 56 at 1 tile to 146 at 10, and every rush, burst and blitz
     * cast on an ankou a tile away by 56. Null for anything else: NPC casters, other spellbooks and
     * spells with a fixed delay keep presenting at the impact.
     */
    public static ancientLandingCycle(attacker: Mobile, target: Mobile, spell: any): number | null {
        if (!attacker.isPlayer() || !MagicCombatMethod.isAncientCombatSpell(spell) || typeof spell?.hitDelay?.() === "number") return null;
        return Projectile.LEGACY_MAGIC_END_BASE + MagicCombatMethod.landingDistance(attacker, target, spell).distance * 10;
    }

    /** The rush, burst, blitz and barrage spells (they carry a radius: 0 for the single-target ones). */
    private static isAncientCombatSpell(spell: any): boolean {
        return spell?.getSpellbook?.() === MagicSpellbook.ANCIENT && typeof spell?.spellRadius === "function";
    }

    /** The distance a player's spell is timed over (see hitDelay), and whether it crosses floors. */
    private static landingDistance(attacker: Mobile, target: Mobile, spell: any): { distance: number; crossFloor: boolean } {
        const from = CombatPosition.location(attacker, target);
        const to = CombatPosition.location(target, attacker);
        const crossFloor = CrossFloor.canCross(from, to) && from.getZ() !== to.getZ();
        const distance = MagicCombatMethod.isAreaSpell(spell)
            ? crossFloor ? CombatPosition.projectileDistance(attacker, target) : CombatPosition.distance(attacker, target)
            : MagicCombatMethod.edgeDistance(attacker, target);
        return { distance, crossFloor };
    }

    /**
     * Live sends an Ancient spell's landing on the cast tick, delayed to `landingCycle`: the impact
     * graphic (or the splash, at height 124), the victim's block animation and the impact (or
     * spellfail) area sound at its tile, the same for the primary target and every caught victim.
     * RSProx: each of the sixteen spells cast on ankous, hit and splash; an Ice Barrage on five ankous
     * that landed on all five, then one that missed all five.
     * The block is queued on a victim the hit then kills too: 434 victims that died within eight
     * ticks of the cast still had it.
     * The landing (handleAfterHitEffects, CombatFactory.executeHit) skips what was sent here.
     */
    private static queueAncientImpact(hit: PendingHit, landingCycle: number): void {
        const spell = hit.getSpell();
        const target = hit.getTarget();
        const queued = hit.getQueuedImpact();
        const graphic = MagicCombatMethod.landingGraphic(target, spell, hit.isAccurate());
        if (graphic && typeof graphic.withDelay === "function") {
            const delayed = graphic.withDelay(landingCycle + graphic.getDelay());
            target.performGraphic(delayed);
            // Another graphic already holding the slot this tick: it shows at the landing instead.
            queued.graphic = target.getGraphic() === delayed;
        }
        const blockAnim = target.getBlockAnim();
        if (blockAnim >= 0) {
            target.performAnimation(new Animation(blockAnim, landingCycle));
            queued.block = true;
        }
        const sound = hit.isAccurate() ? MagicCombatMethod.impactSoundFor(spell) : Sound.SPELL_FAIL_SPLASH;
        const at = target.getLocation?.();
        if (sound && at) {
            Sounds.playAreaSound({
                soundId: sound.getId(), source: target, x: at.getX(), y: at.getY(), level: at.getZ(),
                loops: sound.getLoopType(), delay: landingCycle + sound.getDelay(),
                radius: MagicCombatMethod.IMPACT_SOUND_RADIUS,
            });
            queued.sound = true;
        }
    }

    /**
     * OSRS pays a spell's base XP once per cast, however many targets it hits: the hit value, or
     * the splash value when the main target splashes (lower for the binding spells and Tele Block).
     * rewardExp adds the per-damage XP. Powered staves' built-in spells have none.
     */
    private static payBaseExperience(character: Mobile, target: Mobile, spell: CombatSpell, accurate: boolean): void {
        if (!MagicCombatMethod.baseExperienceOwed.delete(character)) return;
        const experience = accurate ? spell.baseExperience() : spell.splashExperience();
        if (experience > 0) {
            CombatFactory.awardCombatExperience(character.getAsPlayer(), target, Skill.MAGIC, experience);
        }
    }

    public canAttack(character: Mobile, target: Mobile): boolean {
        if (character.isNpc()) {
            return true;
        }

        // Set the current spell to the autocast spell if it's null.
        if (character.getCombat().getCastSpell() == null && Autocasting.isActive(character.getAsPlayer())) {
            character.getCombat().setCastSpell(character.getCombat().getAutocastSpell());
        }

        // Character didn't have autocast spell either.
        if (character.getCombat().getCastSpell() == null) {
            return false;
        }

        // An autocast keeps the spell's own target rule (Wiki: Crumble Undead, the demonbanes); the
        // spell-on-target packets check it before combat, so only the autocast is new here.
        if (!character.getCombat().getCastSpell().canCastOnTarget(character, target)) {
            character.getCombat().setCastSpell(null);
            character.getCombat().reset();
            return false;
        }

        return character.getCombat().getCastSpell().canCast(character.getAsPlayer(), true, target);
    }

    public canPursue(character: Mobile, target: Mobile): boolean {
        if (character.isNpc()) return true;
        // Read-only: canAttack() owns promoting the autocast spell into the cast slot.
        const combat = character.getCombat();
        const spell = combat.getCastSpell() ?? combat.getAutocastSpell();
        return spell != null && spell.canCast(character.getAsPlayer(), false);
    }

    public start(character: Mobile, target: Mobile): void {
        const spell = character.getCombat().getSelectedSpell();

        if (spell == null && character.isNpc()) {
            // NPCs cast without a Spell object. Use the projectile configured in
            // npc-combat-defs.json, falling back to a generic one so the cast is at
            // least visible.
            const animation = character.getAttackAnim();
            if (animation !== -1) {
                character.performAnimation(new Animation(animation));
            }
            const configured = character.getAsNpc().getCurrentDefinition().getProjectileId();
            const projectileId = configured >= 0 ? configured : MagicCombatMethod.DEFAULT_NPC_PROJECTILE;
            Projectile.createProjectile(character, target, projectileId, 0, 20, 43, 31).sendProjectile();
            return;
        }

        if (spell != null) {
            const castSound = MagicCombatMethod.castSoundFor(spell);
            if (castSound != null) {
                this.sendCastSound(character, target, castSound);
            }
            if (MagicCombatMethod.MAGIC_CAST_DEBUG) {
                const casterName = character.isPlayer()
                    ? character.getAsPlayer()?.getUsername?.() ?? "unknown-player"
                    : `npc-${character.getAsNpc?.()?.getId?.() ?? "unknown"}`;
                const targetName = target?.isPlayer?.()
                    ? target.getAsPlayer()?.getUsername?.() ?? "unknown-player"
                    : `npc-${target?.getAsNpc?.()?.getId?.() ?? "unknown"}`;
                const spellId = spell?.spellId?.() ?? -1;
                console.info(
                    `[magic.cast] caster=${casterName} target=${targetName} spellId=${spellId}`
                );
            }
            spell.startCast(character, target);
            // The cast's base XP waits for hits(), where the main target's hit or splash is rolled.
            if ((spell.baseExperience() > 0 || spell.splashExperience() > 0) && !character.isNpc()) {
                MagicCombatMethod.baseExperienceOwed.add(character);
            }
        }
    }

    /**
     * A player's spell is heard as `Sounds.playAttackSound` says: the caster's own synth on an npc, and
     * one area sound for everyone on a player (rsprox 227/01833: synth 171 for the recording's own casts;
     * 234/03277 tick 5209: an Ice Barrage on a player, sound_area 171 range=10). An npc's cast is a
     * range-10 area sound at its tile (234/03275 tick 681: Weaken, sound_area 3011 range=10).
     */
    protected sendCastSound(character: Mobile, target: Mobile, sound: Sound): void {
        if (!character.isPlayer()) {
            Sounds.playAreaSoundAt(character, sound, MagicCombatMethod.CAST_SOUND_RADIUS);
        } else if (character.isSpecialActivated()) {
            MagicCombatMethod.sendPrivateAndAreaCastSound(character, sound);
        } else {
            Sounds.playAttackSound(character, target, sound);
        }
    }

    /** The caster's own synth, and an area sound at their tile for everyone else nearby. */
    public static sendPrivateAndAreaCastSound(character: Mobile, sound: Sound): void {
        const caster = character.getAsPlayer();
        Sounds.sendSound(caster, sound);
        const at = character.getLocation?.();
        if (!at) return;
        Sounds.playAreaSound({
            soundId: sound.getId(), source: character, x: at.getX(), y: at.getY(), level: at.getZ(),
            loops: sound.getLoopType(), delay: sound.getDelay(), radius: MagicCombatMethod.CAST_SOUND_RADIUS,
            exclude: caster,
        });
    }

    private static resolveCastSound(spellId: number): Sound | null {
        const soundId = MagicCombatMethod.CAST_SOUNDS[spellId];
        return soundId === undefined ? null : new Sound(soundId, 1, 0, 0);
    }

    /**
     * A player's spell uses its own speed (5 ticks for the combat spells of the standard, Ancient and
     * Arceuus books), never the equipped weapon's melee speed. The first cast of a session has no
     * previous cast, and a staff's own speed is its melee one (a Kodai wand's is 4), so an Ancient
     * spell was going out once at 4 ticks before every later cast settled on the spell's 5.
     *
     * An NPC caster keeps its definition's speed unless its content named the spell as the previous
     * cast, as it did before: a boss's magic attack speed is its own, not its spell's.
     */
    public attackSpeed(character: Mobile): number {
        const combat = character.getCombat();
        if (character.isNpc()) {
            return combat.getPreviousCast() != null
                ? combat.getPreviousCast().getAttackSpeed()
                : super.attackSpeed(character);
        }
        const spell = combat.getSelectedSpell() ?? combat.getPreviousCast();
        return spell != null ? spell.getAttackSpeed() : super.attackSpeed(character);
    }

    public attackDistance(character: Mobile): number {
        if (character.isNpc()) return character.getAsNpc().getCurrentDefinition()?.getAttackRange(10) ?? 10;
        return 10;
    }

    finished(character: Mobile, target: Mobile) {
        // NPCs cast without a Spell object, so none of the player cast teardown
        // applies. Running it anyway reset their combat after every swing, which
        // made a magic NPC attack once and then stand there.
        if (character.isNpc()) {
            return;
        }
        // Reset the castSpell to autocastSpell
        // Update previousCastSpell so effects can be handled.
        const current = character.getCombat().getCastSpell();
        character.getCombat().setCastSpell(null);
        // A default spell kept without a staff isn't autocast: a hand cast still stops here,
        // rather than falling back to melee and walking around a safespot to reach the target.
        if (!Autocasting.isActive(character.getAsPlayer())) {
            // The same tick as the cast: keep its animation, which the reset would replace.
            character.getCombat().reset(false);
            // reset() clears the interaction; a resolved manual cast still faces its target.
            character.setMobileInteraction(target);
        }
        character.getCombat().setPreviousCast(current);
    }

    handleAfterHitEffects(hit: PendingHit) {
        const attacker = hit.getAttacker();
        const target = hit.getTarget();
        const accurate = hit.isAccurate();
        const damage = hit.getTotalDamage();

        if (attacker.getHitpoints() <= 0 || target.getHitpoints() <= 0) {
            return;
        }

        const previousSpell = hit.getSpell();

        if (previousSpell) {
            const visual = previousSpell.getProjectileVisual?.(hit.getSpellContext(), target);
            const queuedGraphic = visual?.queued === true || hit.getQueuedImpact?.().graphic === true;
            const queuedSound = visual?.soundQueued === true || hit.getQueuedImpact?.().sound === true;
            if (accurate) {
                const endGraphic = MagicCombatMethod.landingGraphic(target, previousSpell, true, visual?.impact);
                // A spell with no impact graphic (a grasp shows its own at the cast) sends none.
                if (endGraphic && !queuedGraphic) target.performGraphic(endGraphic);
                // Live (RSProx 102 tick 232, 3275): an area sound at the target's tile with range 10,
                // for an NPC or a player. A private synth never reached the caster, and an area sound
                // of range 0 (what Sounds.sendSound gives an NPC) is dropped by the client.
                const impactSound = MagicCombatMethod.impactSoundFor(previousSpell);
                if (impactSound && !queuedSound) Sounds.playAreaSoundAt(target, impactSound, MagicCombatMethod.IMPACT_SOUND_RADIUS);
              } else {
                // Send splash graphics for the spell because it wasn't accurate
                if (!queuedGraphic) target.performGraphic(MagicCombatMethod.landingGraphic(target, previousSpell, false));
                // Also an area sound at the target (3275: 492 `sound_area id=227 range=10`).
                if (!queuedSound) Sounds.playAreaSoundAt(target, Sound.SPELL_FAIL_SPLASH, MagicCombatMethod.IMPACT_SOUND_RADIUS);
            }
            previousSpell.finishCast(attacker, target, accurate, damage, hit.getSpellContext());
        }
    }

    /** A spell's own impact sound, else the table by its spell id (null: none captured). */
    /** The sound `spell` is cast with (its own, else the spell id's). */
    public static castSoundFor(spell: { castSound?(): Sound | null; spellId(): number }): Sound | null {
        return spell.castSound?.() ?? MagicCombatMethod.resolveCastSound(spell.spellId());
    }

    public static impactSoundFor(spell: { impactSound(): Sound | null; spellId(): number }): Sound | null {
        return spell.impactSound() ?? MagicCombatMethod.resolveImpactSound(spell.spellId());
    }

    private static resolveImpactSound(spellId: number): Sound | null {
        const soundId = MagicCombatMethod.IMPACT_SOUNDS[spellId];
        return soundId === undefined ? null : new Sound(soundId, 1, 0, 0);
    }
}
