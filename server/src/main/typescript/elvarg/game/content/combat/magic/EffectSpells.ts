import { Sound } from "../../../Sound";
import { Sounds } from "../../../Sounds";
import { Mobile } from "../../../entity/impl/Mobile";
import { Player } from "../../../entity/impl/player/Player";
import { Animation } from "../../../model/Animation";
import { EffectTimer } from "../../../model/EffectTimer";
import { Graphic } from "../../../model/Graphic";
import { GraphicHeight } from "../../../model/GraphicHeight";
import { Item } from "../../../model/Item";
import { MagicSpellbook } from "../../../model/MagicSpellbook";
import { Skill } from "../../../model/Skill";
import { Spell } from "./Spell";
import { PluginManager } from "../../../../plugins/PluginManager";

export class EffectSpells extends Spell {
    /**
     * The bones Bones to Bananas and Bones to Peaches turn into fruit (Wiki): bones 526, burnt 528, bat 530, big 532,
     * wolf 2859, jogre 3125, monkey 3183, bleached 25422 and Alan's 30973. Unnoted only: a note is another id.
     */
    public static readonly FRUIT_BONES: ReadonlySet<number> = new Set([526, 528, 530, 532, 2859, 3125, 3183, 25422, 30973]);




    public static handleSpell(player: Player, button: number) {

        const spell = EffectSpells.forSpellId(button);
        if (!(spell instanceof EffectSpells)) {
            return false;
        }
        if (!spell.canCast(player, false)) {
            return true;
        }

        switch (spell) {
            case EffectSpells.BONES_TO_PEACHES:
            case EffectSpells.BONES_TO_BANANAS:

                if (!player.getClickDelay().elapsedTime(500)) {
                    return true;
                }
                // Wiki (Bones to Bananas/Peaches): normal, burnt, bat, bleached, jogre, wolf, monkey, Alan's and big bones
                // (the animals' bones are the Mage Training Arena's own, converted in its graveyard). The refusal is
                // rsprox_transcripts/229/02804.txt's.
                if (!player.getInventory().getValidItems().some(item => EffectSpells.FRUIT_BONES.has(item.getId()))) {
                    player.sendMessage("You aren't holding any bones!");
                    return true;
                }
                // Pays the runes as they were counted: the inventory and any rune source (rune pouch), as Vengeance.
                if (!spell.canCast(player, true)) {
                    return true;
                }
                let i = 0;
                player.getInventory().getValidItems().forEach(invItem => {
                    if (EffectSpells.FRUIT_BONES.has(invItem.getId())) {
                        const boneId = invItem.getId();
                        if (spell === EffectSpells.BONES_TO_PEACHES) {
                            player.getInventory().deleteNumber(boneId, 1).adds(6883, 1);
                        } else {
                            player.getInventory().deleteNumber(boneId, 1).adds(1963, 1);
                        }

                        i++;
                    }
                });
                player.performGraphic(new Graphic(141, GraphicHeight.MIDDLE));
                player.performAnimation(new Animation(722));
                // Wiki, List of sound IDs: 114, bones_to_bananas_all, used for both spells.
                player.getPacketSender().sendSoundEffect(114, 1, 0, 255);
                player.getSkillManager().addExperiences(Skill.MAGIC, spell.baseExperience());
                player.getClickDelay().reset();
                if (i > 0 && spell === EffectSpells.BONES_TO_PEACHES) {
                    PluginManager.emitCustomEvent("magic:spell-effect-succeeded", {
                        player,
                        spellName: "Bones to peaches",
                        amount: i,
                    });
                }
                break;
            case EffectSpells.VENGEANCE:
                if (player.getDueling().inDuel()) {
                    player.sendMessage("You cannot cast Vengeance during a duel!");
                    return true;
                }
                if (player.getSkillManager().getMaxLevel(Skill.DEFENCE) < 40) {
                    player.sendMessage("You need at least level 40 Defence to cast this spell.");
                    return true;
                }
                if (player.hasVengeanceReturn()) {
                    player.sendMessage("You already have Vengeance's effect.");
                    return true;
                }
                if (EffectSpells.vengeanceOnCooldown(player)) {
                    return true;
                }
                // Pays the runes from the inventory and any rune source (rune pouch).
                if (!spell.canCast(player, true)) {
                    return true;
                }

                // No chat message on a successful cast (rsprox captures).
                player.setHasVengeance(true);
                EffectSpells.startVengeanceCooldown(player);
                player.performAnimation(new Animation(8316));
                Sounds.playAreaSoundAt(player, Sound.VENGEANCE, 10);
                // rsprox 236/911325 tick 8167 (normal world): seq 8316 with 726 at height 92.
                // `magic:vengeance-graphic` { player, graphic }: a cosmetic override may swap it.
                const look = { player, graphic: 726 };
                PluginManager.emitCustomEvent("magic:vengeance-graphic", look);
                player.performGraphic(new Graphic(look.graphic, GraphicHeight.SPELL_CAST));
                player.getSkillManager().addExperiences(Skill.MAGIC, spell.baseExperience());
                break;
        }
        return true;
    }

    /** Vengeance and Vengeance Other share one 50-tick cooldown, on the caster (Wiki: Vengeance_Other). */
    public static readonly VENGEANCE_COOLDOWN_SECONDS = 30;

    /** `magic:vengeance-cooldown` { player, seconds }: a minigame may have its own (Pete Kayer's Taste Vengeance: 5). */
    private static vengeanceCooldown(caster: Player): number {
        const cooldown = { player: caster, seconds: EffectSpells.VENGEANCE_COOLDOWN_SECONDS };
        PluginManager.emitCustomEvent("magic:vengeance-cooldown", cooldown);
        return cooldown.seconds;
    }

    /** Refuses a vengeance spell while the caster's cooldown runs, with the live message. */
    public static vengeanceOnCooldown(caster: Player): boolean {
        if (caster.getVengeanceTimer().finished()) {
            return false;
        }
        caster.sendMessage(`You can only cast vengeance spells every ${EffectSpells.vengeanceCooldown(caster)} seconds.`);
        return true;
    }

    public static startVengeanceCooldown(caster: Player): void {
        const seconds = EffectSpells.vengeanceCooldown(caster);
        caster.getVengeanceTimer().start(seconds);
        caster.getPacketSender().sendEffectTimer(seconds, EffectTimer.VENGEANCE);
    }

    public static forSpellName(name: string | undefined): EffectSpells | null {
        switch (name?.trim().toLowerCase()) {
            case "bones to bananas": return EffectSpells.BONES_TO_BANANAS;
            case "bones to peaches": return EffectSpells.BONES_TO_PEACHES;
            default: return null;
        }
    }





    public static readonly BONES_TO_BANANAS = new EffectSpells(
        () => { return 1159; },
        () => { return 15; },
        () => { return 25; },
        () => { return [new Item(561), new Item(555, 2), new Item(557, 2)]; },
        () => { return null; },
        () => { }
    )

    public static LOW_ALCHEMY = new EffectSpells(
        () => { return 1162; },
        () => { return 21; },
        () => { return 4000; },
        () => { return [new Item(554, 3), new Item(561)]; },
        () => { return null; },
        () => { }
    )

    public static TELEKINETIC_GRAB = new EffectSpells(
        () => { return 1168; },
        () => { return 33; },
        () => { return 43; },
        () => { return [new Item(563), new Item(556)]; },
        () => { return null; },
        () => { }
    )
    public static SUPERHEAT_ITEM = new EffectSpells(
        () => { return 1173; },
        () => { return 43; },
        () => { return 6544; },
        () => { return [new Item(554, 4), new Item(561)]; },
        () => { return null; },
        () => { }
    )
    public static HIGH_ALCHEMY = new EffectSpells(
        () => { return 1178; },
        () => { return 55; },
        () => { return 20000; },
        () => { return [new Item(554, 5), new Item(561)]; },
        () => { return null; },
        () => { }
    )
    public static BONES_TO_PEACHES = new EffectSpells(
        () => { return 15877; },
        () => { return 60; },
        () => { return 35.5; },
        () => { return [new Item(561, 2), new Item(555, 4), new Item(557, 4)]; },
        () => { return null; },
        () => { }
    )
    public static BAKE_PIE = new EffectSpells(
        () => { return 9107; },
        () => { return 65; },
        () => { return 5121; },
        () => { return [new Item(9075, 1), new Item(554, 5), new Item(555, 4)]; },
        () => { return null; },
        () => { },
        () => { return MagicSpellbook.LUNAR; }
    )

    public static VENGEANCE_OTHER = new EffectSpells(
        () => { return 9135; },
        () => { return 93; },
        () => { return 10000; },
        () => { return [new Item(9075, 3), new Item(557, 10), new Item(560, 2)]; },
        () => { return null; },
        () => { },
        () => { return MagicSpellbook.LUNAR; }
    )

    public static VENGEANCE = new EffectSpells(
        () => { return 9136; },
        () => { return 94; },
        () => { return 112; },
        () => { return [new Item(9075, 4), new Item(557, 10), new Item(560, 2)]; },
        () => { return null; },
        () => { },
        () => { return MagicSpellbook.LUNAR; }
    )

    public static readonly map: Map<number, EffectSpells> = new Map<number, EffectSpells>();
    constructor(private readonly spellIdFunction?: Function, private readonly levelRequiredFunction?: Function, private readonly baseExperienceFunction?: Function, private readonly itemsRequiredFunction?: Function, private readonly equipmentRequiredFunction?: Function, private readonly startCastFunction?: Function, private readonly getSpellbookFunction?: Function) {
        super();
    }

    public static forSpellId(spellId: number): EffectSpells {
        const spell = EffectSpells.map.get(spellId);
        if (spell != null) {
            return spell;
        }
        return null;
    }

    baseExperience(): number {
        return this.baseExperienceFunction();
    }

    spellId(): number {
        return this.spellIdFunction();
    }
    levelRequired(): number {
        return this.levelRequiredFunction();
    }
    itemsRequired(player: Player): Item[] {
        return this.itemsRequiredFunction();
    }
    equipmentRequired(player: Player): Item[] {
        return this.equipmentRequiredFunction();
    }
    startCast(cast: Mobile, castOn: Mobile): void {
        return this.startCastFunction();
    }
    public getSpellbook(): MagicSpellbook {
        return this.getSpellbookFunction?.() ?? MagicSpellbook.NORMAL;
    }

}

for (const maybeSpell of Object.values(EffectSpells)) {
    if (maybeSpell instanceof EffectSpells) {
        EffectSpells.map.set(maybeSpell.spellId(), maybeSpell);
    }
}
EffectSpells.map.set(3280, EffectSpells.BONES_TO_BANANAS);
// Bones to Peaches is the standard book's members-only bones spell.
EffectSpells.BONES_TO_PEACHES.members = true;
EffectSpells.map.set(6884, EffectSpells.BONES_TO_PEACHES);
