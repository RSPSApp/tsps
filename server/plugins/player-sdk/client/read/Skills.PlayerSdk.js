"use strict";

// The `read` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Skills

const { skillOf } = require("../../runtime/Queries.PlayerSdk").shared;
const { track } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesReadSkills {
  /** A skill's current (boosted or drained) level: any player's, which a client cannot see. */
  level(handle, skill) {
    const view = this._clientState(handle);
    if (view) return view.skills.get(skillOf(this.core, skill).getIndex())?.level ?? 0;
    return Number(this._srv(handle)?.getSkillManager?.()?.getCurrentLevel?.(skillOf(this.core, skill)) ?? 0);
  }

  /** A skill's experience. */
  experience(handle, skill) {
    const view = this._clientState(handle);
    if (view) return view.skills.get(skillOf(this.core, skill).getIndex())?.xp ?? 0;
    return Number(this._srv(handle)?.getSkillManager?.()?.getExperience?.(skillOf(this.core, skill)) ?? 0);
  }

  /** A skill's base level. */
  maxLevel(handle, skill) {
    const view = this._clientState(handle);
    if (view) return view.skills.get(skillOf(this.core, skill).getIndex())?.max ?? 0;
    return Number(this._srv(handle)?.getSkillManager?.()?.getMaxLevel?.(skillOf(this.core, skill)) ?? 0);
  }
}

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkReadSkills {
  /** Every skill: level, base level and experience. */
  getSkills() {
    const view = track(this.player(), this.core.World); // what the client was last sent
    return this.core.Skill.values().map((skill) => {
      const sent = view.skills.get(skill.getIndex()) ?? { level: 0, max: 0, xp: 0 };
      return { name: skill.getName(), level: sent.level, baseLevel: sent.max, experience: sent.xp };
    });
  }

  /** One skill by name (case-insensitive), or null. */
  getSkill(name) {
    return this.getSkills().find((skill) => skill.name.toLowerCase() === String(name).toLowerCase()) ?? null;
  }

  /** One skill's experience. */
  getSkillXp(name) {
    return this.getSkill(name)?.experience ?? null;
  }
}

module.exports = { Queries: QueriesReadSkills, Sdk: SdkReadSkills };
