// The agent's hands on recordings (docs/replays.md): start, stop, mark moments. The recorder itself, its files and the page's endpoint are
// plugins/tools/replays, which works without the agent MCP as well.
const {
  MAX_AREA_TILES, MAX_EVENT_TEXT, MAX_HIGHLIGHTS,
  start, stop, list, running, named, infoOf, fileOf, inside, normalized, eventsOf, addEvent, changeEvent,
} = require("../../tools/replays/Recordings.Replays");
const { clientUrl } = require("./Vision.AgentMcp");

const linkOf = (name) => `${clientUrl()}/?replay=${name}`;

function registerReplayTools(ctx) {
  const { core, tool, z } = ctx;
  const online = (username) => {
    const found = core.World.getPlayerByName(username);
    if (!found) throw new Error(`${username} is not online`);
    return found;
  };
  const everyone = () => {
    const players = [];
    core.World.getPlayers().forEach((player) => { if (player) players.push(player); });
    return players;
  };

  tool(
    "replay_start",
    "Start recording online players or bots, a place, or everyone in the world as one replay: a small file the person opens in the game client, where they switch between "
      + "the recorded players (and the overview of a place), pause, change speed, jump in time, fly a free camera and follow anyone. Prefer it to vision_clip to show "
      + "a fight or a bot script. Recording changes nothing for the players or their scripts. Ends with replay_stop, when the "
      + "last of the named players logs out, or after maxMinutes. Several can run at once: start one for each player for separate files. "
      + "Give the person the returned link right away: it shows the recording live, and the saved replay later.",
    {
      area: z.object({
        fromX: z.number().int(), fromY: z.number().int(), toX: z.number().int(), toY: z.number().int(),
        level: z.number().int().min(0).max(3).optional(),
      }).optional().describe(`Instead of players: a place of at most ${MAX_AREA_TILES} by ${MAX_AREA_TILES} tiles. Everything there is recorded from start to stop, also with no player near, and everyone who comes there `
        + "from their own view too, interface included, from then until they log out (see followOutside). Its NPCs are awake as with a player near. level: the floor (default: seen from 0, players of every floor)."),
      followOutside: z.boolean().default(true).describe("With area: players stay recorded after they leave it (a death ends in Lumbridge). "
        + "false records them only while they are in it: a smaller file, without what they do elsewhere."),
      players: z.union([z.literal("all"), z.array(z.string().min(1).max(12)).min(1).max(200)]).optional()
        .describe("Usernames of online players or bots, or \"all\": everyone in the world, also who logs in later (each costs the server as much as a connected client)."),
      range: z.union([z.literal("client"), z.number().int().min(1).max(64)]).default(32)
        .describe("What is recorded around each player: \"client\" what their own client sees (15 tiles), or a number of tiles, also what the player does not see."),
      sound: z.boolean().default(true).describe("Sound effects, jingles and music, as each recorded player hears them (a player who muted the game gives a silent replay). "
        + "Adds very little to the file. false: a silent replay."),
      name: z.string().min(1).max(50).optional().describe("Name in the list and the link, e.g. inferno-zuk (default: player and time)."),
      maxMinutes: z.number().int().min(1).max(240).default(120).describe("The recording saves itself after this long."),
    },
    async ({ players, area, ...options }) => {
      if (!players === !area) throw new Error("Give either players or area");
      const world = players === "all";
      const chosen = area || world ? everyone().filter((player) => !area || inside(normalized(area), player.getLocation()))
        : [...new Set(players.map(online))];
      const recording = start(core, { ...options, world, area, players: chosen });
      return { recording: recording.name, area: recording.area, players: [...recording.streams.values()].map((stream) => stream.player), range: recording.range, sound: recording.sound, link: linkOf(recording.name) };
    }
  );

  tool(
    "replay_stop",
    "Stop a recording and save the replay. Give the person the returned link: it opens the replay in the game client, no login needed.",
    { name: z.string().optional().describe("The recording's name from replay_start; not needed when only one runs.") },
    async ({ name }) => {
      const saved = stop(name);
      if (!saved) throw new Error("Nothing was recorded: stopped before the next tick");
      return { ...saved, seconds: Math.round((saved.ticks * saved.tickMs) / 1000), file: fileOf(saved.name), link: linkOf(saved.name),
        allReplays: `${clientUrl()}/?replay` };
    }
  );

  const described = (name, { worldTick, tickMs }, { id, at, by, ...event }) => ({
    event: id, by, worldTick: worldTick + at, seconds: Math.round((at * tickMs) / 1000), ...event, link: `${linkOf(name)}&event=${id}`,
  });
  const replayName = z.string().optional().describe("The replay's name; not needed when only one is being recorded.");

  tool(
    "replay_event",
    "Mark a moment of a replay as an event on its timeline, during the recording or later, so the person can jump to it and you can both refer to it by its number. "
      + "Mark what matters (a phase, a death, something that looks wrong), not everything: a full timeline helps nobody. "
      + "With highlight, NPCs, players, objects and tiles get an outline in the world, and parts of the recorded player's interface (with player) on their screen, when the person opens the event: point at what your text is about. "
      + "An event can be a bug report: after you fix it, make a new recording and mark the same moment, as an old replay keeps showing the old behaviour. "
      + "With event: change the text or the highlights of that one, or remove it. Give the person the returned link: it opens the replay at the event.",
    {
      name: replayName,
      text: z.string().min(1).max(MAX_EVENT_TEXT).optional().describe("What happens, short: \"Healer stops eating\"."),
      worldTick: z.number().int().optional().describe("The world tick it happened on (default, while recording: now)."),
      player: z.string().optional().describe("The recorded player it is about: the link opens on them."),
      highlight: z.array(z.object({
        kind: z.enum(["npc", "player", "object", "tile", "interface"]),
        name: z.string().optional().describe("Of the npc or player. Of an interface part: what to call it."),
        component: z.string().optional().describe("Interface: its component, e.g. orbs:healthbutton."),
        child: z.number().int().optional().describe("Interface: the slot in the component."),
        item: z.number().int().optional().describe("Interface: every slot with this item id; without a component, in the inventory."),
        id: z.number().int().optional().describe("The object's id, or the npc's index in the world. An npc without one is the nearest of that name to x, y, or to the player of the event."),
        x: z.number().int().optional(),
        y: z.number().int().optional(),
        level: z.number().int().optional(),
      })).max(MAX_HIGHLIGHTS).optional().describe("What to outline: an npc or player by name, an object by id, x and y, a tile by x and y, a part of the interface by component or item (needs player on the event). With event it replaces what was there; [] clears it."),
      event: z.number().int().optional().describe("The number of an existing event to change."),
      remove: z.boolean().default(false).describe("With event: remove it."),
    },
    async ({ name, text, worldTick, player, highlight, event, remove: gone }) => {
      const replay = named(name);
      const recording = running.get(replay);
      const info = infoOf(replay);
      if (event !== undefined) {
        if (!gone && text === undefined && highlight === undefined) throw new Error("Give the new text or highlight, or remove: true");
        const changed = changeEvent(replay, event, gone ? undefined : { text, highlights: highlight }, core);
        return gone ? { removed: event } : described(replay, info, changed);
      }
      if (info.ticks === 0) throw new Error("Nothing is recorded yet: try again after the next tick");
      if (worldTick === undefined && !recording) throw new Error("Give the worldTick: this replay is not being recorded any more");
      // The tick that runs now is recorded at its end.
      const at = worldTick === undefined ? info.ticks - 1 : worldTick - info.worldTick;
      if (at < 0 || at > info.ticks) throw new Error(`${replay} has world ticks ${info.worldTick} to ${info.worldTick + info.ticks - 1}`);
      const who = player === undefined ? undefined : info.players.find((other) => other.toLowerCase() === player.toLowerCase());
      if (player !== undefined && !who) throw new Error(`${player} is not recorded in ${replay}`);
      const tile = who && worldTick === undefined ? core.World.getPlayerByName(who)?.getLocation() : undefined;
      return described(replay, info, addEvent(replay, {
        at, text, highlights: highlight, by: "agent", player: who, x: tile?.getX(), y: tile?.getY(), level: tile?.getZ(),
      }, core));
    }
  );

  tool(
    "replay_events",
    "The events on a replay's timeline, yours (by \"agent\") and the person's (by \"person\"), by time. Read it when the person points to an event (\"look at event 3\") or says "
      + "they placed some: the text is their note, which can be a bug they want fixed (you do not get the picture; after a fix make a new recording with an event at that moment),  player and x, y, level are who they followed and where that player stood, highlights the npcs (id is the index in the world), players, objects, tiles and parts of the interface (id is the component, group << 16 | child) they pointed at. The world tick is the one other tools and logs report.",
    { name: replayName, by: z.enum(["agent", "person"]).optional().describe("Only these.") },
    async ({ name, by }) => {
      const replay = named(name);
      const info = infoOf(replay);
      return { replay, events: eventsOf(replay).filter((event) => !by || event.by === by).map((event) => described(replay, info, event)) };
    }
  );

  tool("replay_list", "The saved replays, and what is being recorded now, with their links: a recording can be watched live.", {}, async () => ({
    replays: list().map((replay) => ({ ...replay, link: linkOf(replay.name) })),
    recording: [...running.values()].map(({ name, world, area, streams, ticks, firstTick }) =>
      ({ name, world, area, players: [...streams.values()].map((stream) => stream.player), ticks, worldTick: firstTick, link: linkOf(name) })),
    allReplays: `${clientUrl()}/?replay`,
  }));
}

module.exports = registerReplayTools;
