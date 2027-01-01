import type { SkillId } from "../../../rs/skill/skills";

/** The server shows an XP drop without the XP, as it does for a skill that is at the maximum. */
export class FakeXpDrop {
    constructor(
        private readonly skill: SkillId,
        private readonly xp: number,
    ) {}

    getSkill(): SkillId {
        return this.skill;
    }

    getXp(): number {
        return this.xp;
    }
}
