import { ItemDefinition } from "../../definition/ItemDefinition";
import { Skill } from "../Skill";
import { Misc } from "../../../util/Misc";
import { PluginManager } from "../../../plugins/PluginManager";

/** Whatever a wearer's levels can be read from: a Player, or a preset's declared stats. */
export interface RequirementLevels {
    getSkillManager(): {
        getMaxLevel(skill: Skill): number;
        getCombatLevel(): number;
    };
}

export interface UnmetRequirement {
    /** Skill display name ("Ranged"), or "combat" for a combat-level gate. */
    label: string;
    level: number;
}

/** More than this many levels don't fit the refusal's one line. */
const MAX_NAMED_REQUIREMENTS = 4;

/**
 * The levels an item demands to be worn. Skills come from the item's requirement array;
 * a combat level has no Skill of its own, so it rides alongside as its own value.
 */
export class EquipmentRequirements {
    /** The first requirement not met, or null when the wearer can put the item on. */
    public static getUnmet(
        wearer: RequirementLevels,
        definition: ItemDefinition
    ): UnmetRequirement | null {
        const skillManager = wearer.getSkillManager();
        const requirements = definition.getRequirements();
        if (requirements != null) {
            for (const skill of Skill.values()) {
                const requiredLevel = requirements[skill.getIndex()] ?? 0;
                if (requiredLevel > skillManager.getMaxLevel(skill)) {
                    if (this.isWaived(wearer, definition, skill)) continue;
                    return { label: Misc.formatText(skill.getName()), level: requiredLevel };
                }
            }
        }
        const requiredCombatLevel = definition.getCombatRequirement();
        if (requiredCombatLevel > skillManager.getCombatLevel()) {
            return { label: "combat", level: requiredCombatLevel };
        }
        return null;
    }

    /** A game mode may drop one of an item's requirements (permanent Deadman). */
    private static isWaived(wearer: RequirementLevels, definition: ItemDefinition, skill: Skill): boolean {
        const query = { wearer, definition, skill, waived: false };
        PluginManager.emitCustomEvent("equipment:skill-requirement", query);
        return query.waived;
    }

    public static meets(
        wearer: RequirementLevels,
        definition: ItemDefinition
    ): boolean {
        return this.getUnmet(wearer, definition) == null;
    }

    /**
     * What a player hears when an item won't go on: live's single two-line game message, which names the
     * item's skill levels, Magic before Attack (rsprox 7cdbbe6c t352 fire battlestaff, t429 wizard boots).
     * Ours: that the levels already met are named too, the order of the other skills, and naming only the
     * missing level for an item with more than four (max capes). A combat level keeps message()'s line.
     */
    public static refusal(wearer: RequirementLevels, definition: ItemDefinition, unmet: UnmetRequirement): string {
        if (unmet.label === "combat") return this.message(unmet);
        // An item with a line of its own (the serpentine helm) sets it here.
        const own: { itemId: number; line: string | null } = { itemId: definition.getId(), line: null };
        PluginManager.emitCustomEvent("equipment:requirement-refusal", own);
        if (own.line) return own.line;
        const requirements = definition.getRequirements() ?? [];
        const named = Skill.values()
            .filter((skill) => (requirements[skill.getIndex()] ?? 0) > 1 && !this.isWaived(wearer, definition, skill))
            .map((skill) => ({ label: Misc.formatText(skill.getName()), level: requirements[skill.getIndex()] }))
            .reverse();
        const levels = (named.length > MAX_NAMED_REQUIREMENTS ? [unmet] : named)
            .map(({ label, level }) => `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label} level of ${level}`);
        const last = levels.pop();
        const list = levels.length > 0 ? `${levels.join(", ")} and ${last}` : last;
        return `You are not a high enough level to use this item.<br>You need to have ${list}.`;
    }

    /**
     * @param unmet The requirement the wearer is short of.
     * @param subject What they are reaching for; a preset names the item instead.
     */
    public static message(unmet: UnmetRequirement, subject: string = "this"): string {
        const vowel = /^[aeiou]/i.test(unmet.label) ? "an" : "a";
        return `You need ${vowel} ${unmet.label} level of at least ${unmet.level} to wear ${subject}.`;
    }
}
