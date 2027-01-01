/*
 * Copyright (c) 2022, Jordan Atwood <nightfirecat@nightfirec.at>
 * All rights reserved.
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this
 *   list of conditions and the following disclaimer.
 *
 * 2. Redistributions in binary form must reproduce the above copyright notice,
 *   this list of conditions and the following disclaimer in the documentation
 *   and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
 * AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
 * IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
 * FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
 * DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
 * CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
 * OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import type { NPC } from "@runelite/api/Client";
import { AnimationChanged, NpcChanged } from "@runelite/api/events";
import * as AnimationID from "@runelite/api/gameval/AnimationID";
import * as NpcID from "@runelite/api/gameval/NpcID";
import * as ParamID from "@runelite/api/ParamID";
import type { EventBus } from "@runelite/client/eventbus/EventBus";

/** At no hitpoints, these don't die yet, or turn into another form that can be fought or talked to. */
const NOT_DYING: ReadonlySet<number> = new Set([
    // Need an item to be finished off, or don't die.
    NpcID.SLAYER_GARGOYLE_1, NpcID.SLAYER_CAVE_GARGOYLE, NpcID.SUPERIOR_GARGOYLE, NpcID.GARGBOSS_DAWN_PHASE3, NpcID.GARGBOSS_DUSK_PHASE4,
    NpcID.SLAYER_MUTATED_ZYGOMITE_ADOLESCENT, NpcID.SLAYER_MUTATED_ZYGOMITE_ADULT, NpcID.FOSSIL_ZYGOMITE, NpcID.SLAYER_ROCKSLUG,
    NpcID.SLAYER_ROCKSLUG_BABY, NpcID.SUPERIOR_ROCKSLUG, NpcID.SLAYER_LIZARD_LARGE1_GREEN, NpcID.SLAYER_LIZARD_LARGE2_SANDY,
    NpcID.SLAYER_LIZARD_LARGE3_SANDY, NpcID.SLAYER_LIZARD_MASSIVE, NpcID.SLAYER_LIZARD_SMALL1_GREEN, NpcID.SLAYER_LIZARD_SMALL2_SANDY,
    NpcID.GB_GROWTHLING, NpcID.COLOSSEUM_MODIFIER_BEES,
    // Have a next form, are back at once, or get their hitpoints back.
    NpcID.KALPHITE_QUEEN, NpcID.VETION, NpcID.VETION_SINGLE, NpcID.SHAPESHIFTERGLOB, NpcID.NZONE_SHAPESHIFTERGLOB_NORMAL,
    NpcID.NZONE_SHAPESHIFTERGLOB_HARD, NpcID.SHAPESHIFTERSPIDER, NpcID.NZONE_SHAPESHIFTERSPIDER_NORMAL, NpcID.NZONE_SHAPESHIFTERSPIDER_HARD,
    NpcID.SHAPESHIFTERBEAR, NpcID.NZONE_SHAPESHIFTERBEAR_NORMAL, NpcID.NZONE_SHAPESHIFTERBEAR_HARD, NpcID.ZQ_MAINZOMBIE1, NpcID.ZQ_MAINZOMBIE2,
    NpcID.NZONE_ZQ_MAINZOMBIE1_NORMAL, NpcID.NZONE_ZQ_MAINZOMBIE2_NORMAL, NpcID.NZONE_ZQ_MAINZOMBIE1_HARD, NpcID.NZONE_ZQ_MAINZOMBIE2_HARD,
    NpcID.KOLHUMAN, NpcID.KOLOGRE, NpcID.KOLSPIDER, NpcID.KOLETHEREAL, NpcID.LOTR_TRAN_RAZORLOR_MUTANT, NpcID.AKD_XAMPHUR_COMBAT,
    NpcID.AKD_XAMPHUR_COMBAT_NOHANDS, NpcID.VIKING_ENEMY1, NpcID.VIKING_ENEMY2, NpcID.VIKING_ENEMY3, NpcID.FD_DAMIS_NORMAL,
    NpcID.NZONE_FD_DAMIS_NORMAL_NORMAL, NpcID.NZONE_FD_DAMIS_NORMAL_HARD, NpcID.CHOMPYBIRD, NpcID._100_JUBBLY_BIRD, NpcID.WILDERNESS_ENT,
    NpcID.WCGUILD_ENT, NpcID.SOULBANE_HOPE_MONST3, NpcID.SOULBANE_HOPE_MONST2, NpcID.BURGH_GADDERANKS_ATTACKABLE, NpcID.SWAMP_WALLBEAST_COMBAT,
    NpcID.WILDERNESS_RUNE_GOLEM, NpcID.WILDERNESS_GOLEM_RUNE_ROCK, NpcID.MUSPAH_FINAL_QUEST, NpcID.SHADOW_MAJ_BOUNCER, NpcID.NEWBIEGIANTRAT,
    NpcID.AGRITH_NAAR,
]);

/** The dead forms of others. They have no Attack option. */
const DEAD_FORMS: ReadonlySet<number> = new Set([
    NpcID.DRAKE_DEATH, NpcID.SUPERIOR_DRAKE_DEATH, NpcID.HYDRABOSS_FINALDEATH, NpcID.XARPUS_DEATH, NpcID.XARPUS_DEATH_STORY, NpcID.XARPUS_DEATH_HARD,
    NpcID.NIGHTMARE_DYING, NpcID.NIGHTMARE_CHALLENGE_DYING, NpcID.SLAYER_GARGOYLE_DEAD, NpcID.SUPERIOR_GARGOYLE_DEAD, NpcID.GARGBOSS_DAWN_DEATH,
    NpcID.GARGBOSS_DUSK_DEATH,
]);

/** The next form of one that reached no hitpoints, or one that is back. */
const ALIVE_AGAIN: ReadonlySet<number> = new Set([
    NpcID.KALPHITE_FLYINGQUEEN, NpcID.VETION_TRANS, NpcID.VETION_TRANS_SINGLE, NpcID.SHAPESHIFTERWOLF, NpcID.NZONE_SHAPESHIFTERWOLF_NORMAL,
    NpcID.NZONE_SHAPESHIFTERWOLF_HARD, NpcID.ZQ_MAINZOMBIE3, NpcID.NZONE_ZQ_MAINZOMBIE3_NORMAL, NpcID.NZONE_ZQ_MAINZOMBIE3_HARD, NpcID.KOLDEMON,
    NpcID.LOTR_TRAN_RAZORLOR_GHOST, NpcID.VIKING_ENEMY4, NpcID.FD_DAMIS_TOUGHER, NpcID.NZONE_FD_DAMIS_TOUGHER_NORMAL,
    NpcID.NZONE_FD_DAMIS_TOUGHER_HARD, NpcID.SOULBANE_HOPE_MONST1, NpcID.BURGH_GADDERANKS_WOUNDED, NpcID.NIGHTMARE_DEAD,
    NpcID.NIGHTMARE_CHALLENGE_DEAD, NpcID.CATA_BOSS_ALTAR_OPEN_N, NpcID.CATA_BOSS_ALTAR_OPEN_E, NpcID.CATA_BOSS_ALTAR_OPEN_S,
    NpcID.CATA_BOSS_ALTAR_OPEN_W, NpcID.SHADOW_MAJ_BOUNCER_CUTSCENE,
]);

/** Deaths that don't show in the health bar. */
const DEATHS: ReadonlySet<number> = new Set([
    AnimationID.GRYPHON_BOSS_DEATH01, AnimationID.TOP_SPIDER_MAGIC_DEATH_DETONATE, AnimationID.TOP_SPIDER_RANGED_DEATH_DETONATE,
    AnimationID.TOP_SPIDER_MELEE_DEATH_DETONATE, AnimationID.TOB_SPIDER_TANK_DEATH, AnimationID.ELEMENTAL_DEATH,
]);

/** RuneLite's NpcUtil (`inject(NpcUtil)`). It listens from the first time a plugin asks for it. */
export class NpcUtil {
    constructor(eventBus: EventBus) {
        eventBus.subscribe(NpcChanged, (event) => {
            if (ALIVE_AGAIN.has(event.getNpc().getId())) event.getNpc().setDead(false);
        });
        eventBus.subscribe(AnimationChanged, (event) => {
            const actor = event.getActor(), animation = actor.getAnimation();
            // In a mass it dies with hitpoints left.
            const corp = animation === AnimationID.CORPBEAST_DEATH && "getTransformedComposition" in actor && (actor as NPC).getId() === NpcID.CORP_BEAST;
            if (corp || DEATHS.has(animation)) actor.setDead(true);
        });
    }

    /**
     * Whether an NPC is dying and nothing can be done with it any more. A gargoyle at no hitpoints
     * that still has to be smashed is not.
     */
    isDying(npc: NPC): boolean {
        const id = npc.getId();
        if (NOT_DYING.has(id)) return false;
        if (DEAD_FORMS.has(id)) return true;
        if (id === NpcID.ZALCANO_WEAK) return npc.isDead();
        // Its bar is of another kind, which isDead() doesn't know.
        if (id === NpcID.AMOXLIATL) return npc.getHealthRatio() === 0;
        const composition = npc.getTransformedComposition();
        return npc.isDead() && composition !== null && composition.getActions().includes("Attack")
            && composition.getIntValue(ParamID.NPC_DEATH_HIDER_EXCLUDE) === 0;
    }
}
