// Tools for checking behaviour in-game: set a scene up with admin commands, act on other
// players, cast spells, ask the real attack/teleport rules for a verdict, and skip time.
// Every result carries what the client was told (varbits, varps, interfaces) via status().

const PLAYER_OPTIONS = { attack: 1, trade: 2, follow: 3 };

// The cache's spell lists: enum 1981 gives each spellbook (varbit 4070's value) the enum of its spell objs, whose params
// hold the button (596) and the name (601).
const SPELLBOOK_VARBIT = 4070;
const SPELLBOOKS = ["standard", "ancient", "lunar", "arceuus"];
const SPELLBOOK_ENUM = 1981;
const SPELL_WIDGET_PARAM = 596;
const SPELL_NAME_PARAM = 601;

/** The spell called `name` on spellbook `book`, as { widgetId, itemId }. */
function spellOn(CacheDefinitions, book, name) {
  const spells = CacheDefinitions.getEnumValues(CacheDefinitions.getEnumValues(SPELLBOOK_ENUM).get(book) ?? -1);
  const wanted = name.trim().toLowerCase();
  for (const itemId of spells?.values() ?? []) {
    const params = CacheDefinitions.getItem(itemId)?.params;
    if (String(params?.get(SPELL_NAME_PARAM) ?? "").toLowerCase() === wanted) return { widgetId: params.get(SPELL_WIDGET_PARAM), itemId };
  }
  return null;
}

module.exports = function registerTestingTools(ctx) {
  const { core, tool, z, player, find, send, status, sleepTicks, takeMessages, MAX_WAIT_TICKS } = ctx;
  const { World, PlayerRights, CombatFactory, CanAttackResponse, TeleportHandler, Location, CacheDefinitions, PluginManager } = core;

  const target = z.union([
    z.object({ player: z.string().describe("Username of an online player") }),
    z.object({ npc: z.number().int().describe("NPC index, as observe lists it") }),
  ]);
  const resolve = (spec) => {
    if ("player" in spec) return find(spec.player);
    const npc = World.getNpcs().get(spec.npc);
    if (!npc) throw new Error(`No NPC at index ${spec.npc}`);
    return npc;
  };
  const ticks = z.number().int().min(0).max(MAX_WAIT_TICKS).default(3).describe("Ticks to wait before reporting");

  tool(
    "command",
    "Run a ::command (without the ::) as a developer for this one call, e.g. \"tele 3093 3493\", \"item 995 1000\", \"master\", \"cwar\". The player's own rank is restored afterwards. Returns status, including what the command said.",
    { player, text: z.string().min(1).max(200), ticks },
    async ({ player: username, text, ticks: wait }) => {
      const p = find(username);
      const rights = p.getRights();
      const rankId = p.getRankId?.();
      p.setRights(PlayerRights.DEVELOPER);
      try {
        send(p, { type: "chat", text: `::${text.replace(/^::/, "")}`, messageType: "public" });
        await sleepTicks(Math.max(1, wait));
      } finally {
        if (rankId !== undefined) p.setRankId(rankId);
        else p.setRights(rights);
      }
      return status(find(username));
    }
  );

  tool(
    "can_attack",
    "Ask the real combat permission check whether `attacker` may attack `target` right now, without starting a fight. Returns the CanAttackResponse name and any message the check sent (some are throttled to one per 1.2 s).",
    { attacker: player, target },
    ({ attacker, target: spec }) => {
      const a = find(attacker);
      const response = CombatFactory.canAttackPermission(a, resolve(spec), false);
      return { response: CanAttackResponse[response], allowed: response === CanAttackResponse.CAN_ATTACK, messages: takeMessages(a) };
    }
  );

  tool(
    "set_npc_hitpoints",
    "Testing helper: lower a living registered NPC's hitpoints after its real encounter has started. Requires the same private area/plane, observable distance, owner and real attack permission; only reduces HP (1..max), never starts combat or changes quest state.",
    {
      player,
      npcIndex: z.number().int().min(0).describe("NPC index, as observe lists it"),
      hitpoints: z.number().int().positive().describe("New HP from 1..max, lower than current"),
    },
    ({ player: username, npcIndex, hitpoints }) => {
      const p = find(username);
      const npc = World.getNpcs().get(npcIndex);
      if (!npc) throw new Error(`No NPC at index ${npcIndex}`);
      if (!npc.isRegistered?.() || npc.getHitpoints() <= 0) {
        throw new Error(`NPC ${npcIndex} is not a living registered actor`);
      }
      const npcArea = npc.getPrivateArea?.() ?? null;
      const playerArea = p.getPrivateArea?.() ?? null;
      if (npcArea !== playerArea || npc.getLocation().getZ() !== p.getLocation().getZ()) {
        throw new Error(`NPC ${npcIndex} is not in the player's private area and plane`);
      }
      if (p.getLocation().getDistance(npc.getLocation()) > 32) {
        throw new Error(`NPC ${npcIndex} is outside observable distance (max 32 tiles)`);
      }
      const permission = CombatFactory.canAttackPermission(p, npc, false);
      if (permission !== CanAttackResponse.CAN_ATTACK) {
        throw new Error(`Cannot target NPC ${npcIndex}: ${CanAttackResponse[permission]}`);
      }
      const max = npc.getMaxHitpoints?.() ?? npc.getHitpoints();
      if (!Number.isInteger(hitpoints) || hitpoints < 1 || hitpoints > max) {
        throw new Error(`hitpoints must be an integer from 1 to ${max}`);
      }
      const before = npc.getHitpoints();
      if (hitpoints >= before) {
        throw new Error(`hitpoints must reduce the NPC's current ${before} HP`);
      }
      npc.setHitpoints(hitpoints);
      return { npcIndex, before, hitpoints, maxHitpoints: max, ...status(p) };
    }
  );

  tool(
    "can_teleport",
    "Ask the real teleport check whether the player may teleport right now (to x/y/z if given), without teleporting. Returns the verdict and any message it sent.",
    {
      player,
      x: z.number().int().optional(), y: z.number().int().optional(), z: z.number().int().min(0).max(3).default(0),
      wildernessLevelLimit: z.number().int().min(0).default(20),
    },
    ({ player: username, x, y, z: plane, wildernessLevelLimit }) => {
      const p = find(username);
      const destination = x != null && y != null ? new Location(x, y, plane) : p.getLocation().clone();
      const allowed = TeleportHandler.checkReqs(p, destination, wildernessLevelLimit);
      return { allowed, messages: takeMessages(p) };
    }
  );

  tool(
    "player_option",
    "Click Attack, Trade or Follow (or another player menu slot by number) on another online player, then wait and report.",
    {
      player,
      target: z.string().describe("Username of the other player"),
      option: z.union([z.enum(["Attack", "Trade", "Follow"]), z.number().int().min(1).max(8)]),
      ticks,
    },
    async ({ player: username, target: other, option, ticks: wait }) => {
      const p = find(username);
      const index = find(other).getIndex();
      send(p, { type: "player_option", index, option: typeof option === "number" ? option : PLAYER_OPTIONS[option.toLowerCase()] });
      await sleepTicks(wait);
      return status(find(username));
    }
  );

  tool(
    "cast_spell",
    "Cast a spell by its spellbook name (e.g. \"Varrock Teleport\", \"Humidify\", \"Ice Barrage\"), on a player or NPC if given, otherwise as a self-cast. The spellbook must be the right one for the spell.",
    { player, spell: z.string().min(1), target: target.optional(), ticks },
    async ({ player: username, spell, target: spec, ticks: wait }) => {
      const p = find(username);
      // The player's own book first: a name can be on two (Ape Atoll Teleport). A client has no button for another book's.
      const book = p.getPacketSender().getVarbit(SPELLBOOK_VARBIT);
      const own = spellOn(CacheDefinitions, book, spell);
      if (!own && SPELLBOOKS.some((_, other) => spellOn(CacheDefinitions, other, spell))) {
        throw new Error(`${spell.trim()} is not in your spellbook (${SPELLBOOKS[book] ?? book}).`);
      }
      // Spells on no book's list keep the cache's name lookup.
      const found = own ?? CacheDefinitions.getSpellByName(spell);
      if (!found) throw new Error(`No spell named "${spell}" in the cache`);
      const { widgetId, itemId } = found;
      if (!spec) {
        send(p, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, option: "Cast", itemId });
      } else {
        const victim = resolve(spec);
        send(p, {
          type: "player" in spec ? "spell_on_player" : "spell_on_npc",
          targetIndex: victim.getIndex(), spellWidget: widgetId, spellChild: -1, spellItemId: itemId,
        });
      }
      await sleepTicks(wait);
      return status(find(username));
    }
  );

  tool(
    "advance_time",
    "Skip a player's timed content forward by `minutes` (farming growth, seedlings, bird houses) instead of waiting. Plugins with timed state opt in through the agent:advance-time event; the result lists which ones moved.",
    { player, minutes: z.number().int().min(1).max(7 * 24 * 60), ticks: ticks.default(2) },
    async ({ player: username, minutes, ticks: wait }) => {
      const p = find(username);
      const event = { player: p, ms: minutes * 60_000, handledBy: [] };
      PluginManager.emitCustomEvent("agent:advance-time", event);
      await sleepTicks(wait);
      return { advancedMinutes: minutes, handledBy: event.handledBy, ...status(find(username)) };
    }
  );
};
