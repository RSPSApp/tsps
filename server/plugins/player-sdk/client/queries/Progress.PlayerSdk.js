"use strict";

// The `queries` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Progress

const { ACCOUNT_MODES, GIM_CLAN_TYPE, Travel, track, travelFor } = require("../../runtime/Sdk.PlayerSdk").shared;

// Installed on PlayerSDK by Sdk.PlayerSdk.js, which holds the class, its state and its shared helpers.
class SdkQueriesProgress {
  /**
   * The Group Ironman group as its tab draws it (clan type 1): `{ name, leader, size, prestige, lives, members: [{ name, leader,
   * online, world, prestige }] }`, or null outside a group. online/world from the clan channel; a member's prestige star is extra-info
   * bit 28; size, group prestige and Hardcore lives are clan settings 37, 39 and 41 (gim_sidepanel's scripts).
   */
  getGroup() {
    const clan = this.getClan(GIM_CLAN_TYPE);
    if (!clan || !clan.members.length) return null;
    const online = new Map((clan.channel?.users ?? []).map((user) => [user.name.toLowerCase(), user.world]));
    return {
      name: clan.name, leader: clan.owner, size: clan.vars[37] ?? clan.members.length, prestige: clan.vars[39] === 1, lives: clan.vars[41] ?? 0,
      members: clan.members.map((member) => ({
        name: member.name, leader: member.name === clan.owner, online: online.has(member.name.toLowerCase()),
        world: online.get(member.name.toLowerCase()) ?? null, prestige: (member.extraInfo & (1 << 28)) !== 0,
      })),
    };
  }

  /**
   * The account type the client shows (the ironman varbit): "none", "ironman", "ultimate", "hardcore", "group",
   * "group-hardcore" or "group-unranked"; null when the cache does not name the varbit.
   */
  accountMode() {
    const varbit = this.data.cache.varbit("ironman");
    if (varbit == null) return null;
    return ACCOUNT_MODES[this.getVarbit(varbit)] ?? "none";
  }

  /**
   * The quest list and its overviews: `{ name, state, members, difficulty, requirements, startNpc, start }` per quest. `state` is
   * "not_started", "in_progress" or "complete" (the quest's var as sent, against the cache row's states); `requirements`
   * (`skills` by name, `quests` by name, `questPoints`, `combat`) is in `unmetRequirements`' shape, without Defence
   * levels on the permanent Deadman world; `start` is the overview's "Show on Map" point.
   * `query`: `name` (one quest), `state` (only quests in it).
   */
  questStates(query = {}) {
    return require("../mirror/ClientQuests.PlayerSdk").questStates(this.core, track(this.player(), this.core.World).widgets.vars, query);
  }

  /** The quest points the quest tab shows (varp 101). */
  questPoints() {
    return require("../mirror/ClientQuests.PlayerSdk").questPoints(track(this.player(), this.core.World).widgets.vars);
  }

  /**
   * The achievement diary tab, per diary tier: `{ diary, name, tier, done, total, complete, claimed, tasks }`. `done` is how many
   * of the tier's tasks are done, as sent (the client is not told which); `tasks` are the journal's texts. `query`: `diary`
   * ("varrock"), `tier` ("easy").
   */
  diaryStates(query = {}) {
    return require("../mirror/ClientQuests.PlayerSdk").diaryStates(track(this.player(), this.core.World).widgets.vars, query);
  }

  /**
   * The Group Ironman group storage while it is open (interface shared_bank): its items as the client draws them, from inventory
   * inv_group_temp, `[{ slot, id, name, count }]`; null when it is not open.
   */
  getGroupStorage() {
    const main = this.data.cache.interface("shared_bank");
    const inv = this.data.cache.inv("inv_group_temp");
    if (main == null || inv == null || !this.isInterfaceOpen(main)) return null;
    return this.getWidgetItems(inv).map(({ slot, id, name, amount }) => ({ slot, id, name, count: amount }));
  }

  /**
   * The open warning screen (the cache's cws_warning_<n>: Shantay Pass's desert, a dark cellar, a boss's ladder), or null:
   * `{ warning, interfaceId, question, yes, no }`. `question`: it holds the click until it is answered (actions.answerWarning), with
   * the widget uids of its two answers; a notice (Death Plateau) only informs. The Wilderness's own screen is not one of these.
   */
  getWarning() {
    for (const { groupId } of this.getInterfaces()) {
      const name = this.interfaceName(groupId);
      const warning = Number(/^cws_warning_(\d+)$/.exec(name ?? "")?.[1]);
      if (!warning) continue;
      const yes = this.componentId(`${name}:warn1`) ?? null;
      const no = this.componentId(`${name}:warn2`) ?? null;
      return { warning, interfaceId: groupId, question: yes !== null && no !== null, yes, no };
    }
    return null;
  }

  /**
   * The requirements this player does not meet, as readable reasons (`[]`: it meets them all), checked as planTravel checks a
   * transport's: from what the client was sent (its skill levels, what it carries and wears, the quest list's and the diary
   * tab's variables). `requirement`: `{ skills, items, quests, varbits, varps }`, each in the transports' own format (`skills:
   * "40 Agility; 30 Thieving"`, `items: "1925=1|ROPE=1"` (`"WORN_616=1"`: worn, not only carried), `quests: "Dragon Slayer I"`, `varbits: "4560>2"`), or friendlier:
   * `skills: { agility: 40 }`, `quests: ["Dragon Slayer I"]`, `items: [{ id: 954, count: 1 }]` (all of them).
   */
  unmetRequirements(requirement = {}) {
    const list = (value, map) => (Array.isArray(value) ? value.map(map) : value && typeof value === "object" ? Object.entries(value).map(map) : [String(value ?? "")]).join(";");
    const req = {
      skills: typeof requirement.skills === "string" ? requirement.skills : list(requirement.skills, ([name, level]) => `${level} ${name}`),
      quests: typeof requirement.quests === "string" ? requirement.quests : list(requirement.quests, (name) => name),
      items: typeof requirement.items === "string" ? requirement.items
        : (requirement.items ?? []).map((item) => `${item.id}=${item.count ?? 1}`).join("&"),
      varbits: [requirement.varbits ?? []].flat().join(";"),
      varps: [requirement.varps ?? []].flat().join(";"),
    };
    return travelFor(this.core).unmet(this.player(), req, Travel.itemGroupsOf());
  }
}

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesQueriesProgress {
  /** Whether the quest tab shows the quest finished (the quest list's green entry); null when the game cannot tell. */
  questComplete(handle, name) {
    const view = this._clientState(handle);
    if (!view) return null;
    return require("../mirror/ClientQuests.PlayerSdk").questComplete(this.core, view.widgets.vars, name); // the quest list's own varps
  }
}

module.exports = { Sdk: SdkQueriesProgress, Queries: QueriesQueriesProgress };
