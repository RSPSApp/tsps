const { z } = require("zod");
// What a player's client was told (messages, client updates) and the scene it shows are the
// player SDK's (plugins/player-sdk); the tools here read them the same way scripts do.
const { track, takeMessages: takeTrackedMessages, takeClient: takeTrackedClient } = require("../../player-sdk/client/mirror/ClientView.PlayerSdk");
const { assertTabShown } = require("../../player-sdk/runtime/SideTabs.PlayerSdk");
const { scene, tile, npcOptions } = require("./WorldLists.AgentMcp");

// Shared helpers for the AgentMcp tool files: finding and driving players, waiting for them to
// finish, and resolving things by name.

const MAX_WAIT_TICKS = 50;
// Idle this many ticks in a row (no activity, same tile) before a wait counts as finished.
const STILL_TICKS = 2;
// Shop clicks move fixed amounts (1/5/10/50), so larger amounts are sent as several clicks.
const MAX_CLICKS = 50;
// Skilling plugins replay their animation every 4-5 ticks, so one this recent means still at it.
const ANIMATION_TICKS = 5;

// Some NPC and object names carry colour tags ("<col=00ffff>Boulder</col>"), drawn as a colour: a target matches without them.
const plainName = (name) => String(name ?? "").replace(/<[^>]*>/g, "").trim().toLowerCase();
const sameName = (shown, typed) => shown != null && plainName(shown) === plainName(typed);

function createContext(core, server) {
  const {
    World, ItemDefinition, GameConstants, TaskManager, MultiChatboxPrompt,
  } = core;

  const find = (username) => {
    const player = World.getPlayerByName(username);
    if (!player) throw new Error(`${username} is not online`);
    track(player, World);
    return player;
  };
  const sendAll = (player, messages) => {
    for (const message of messages) assertTabShown(player, message);
    if (!core.dispatchClientMessages(player, messages)) {
      throw new Error(`${player.getUsername()} has no client connection (bots cannot be driven)`);
    }
  };
  const send = (player, message) => {
    sendAll(player, [message]);
    return { sent: message };
  };
  const items = (container) => container.getItems()
    .map((item, slot) => item && item.getId() >= 0 && item.getAmount() > 0
      ? { slot, id: item.getId(), name: ItemDefinition.forId(item.getId()).getName(), amount: item.getAmount() }
      : null)
    .filter(Boolean);

  // Waits for `ticks` game ticks, counted by the world, not the clock: the server acts on input
  // at the start of the player's next turn, so what was sent before has then happened.
  const sleepTicks = (ticks) => new Promise((resolve) => {
    const target = World.getProcessCycle() + ticks;
    const pollMs = Math.max(1, Math.floor(GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE / 12));
    const poll = () => (World.getProcessCycle() >= target ? resolve() : setTimeout(poll, pollMs));
    setTimeout(poll, pollMs);
  });
  const movementBlocked = (p) => p.getMovementQueue?.()?.isMovementBlocked?.() === true;
  // What the player is in the middle of; empty means idle. "combat" is their own fight: being attacked is not
  // something they do, and the game remembers an attacker for a while after each hit.
  const activity = (p) => {
    const busy = [];
    if (p.getMovementQueue?.()?.hasPendingWork()) busy.push("moving");
    if (TaskManager?.hasActiveTask(p.getIndex(), "MovementTask")) busy.push("walking to interact");
    if (p.getForceMovement?.() != null || TaskManager?.hasActiveTask(p, "ForceMovementTask")) busy.push("force moving");
    if (p.getCombat?.()?.getTarget?.()) busy.push("combat");
    const now = World.getProcessCycle?.();
    if (now !== undefined && now - track(p, World).animatedAt <= ANIMATION_TICKS) busy.push("animating");
    // Held in place by a scene, a climb or a teleport under way: not over because nothing moves. A spell's freeze is separate.
    if (movementBlocked(p)) busy.push("held");
    return busy;
  };
  const interfaceName = (group) => core.CacheDefinitions?.getInterfaceName?.(group) ?? `interface ${group}`;
  // A conversation held on an interface it opened (a letter, a designer, a shop): a plugin's
  // NpcDialogues action.wait closes the chatbox and leaves an idle ActionDialogue holding the
  // chain while the main interface is open. Most such waits carry on when it closes; a shop or
  // exchange can end the conversation there. An input box over the hold is answered first.
  const heldOnInterface = (p) => {
    const manager = p.getDialogueManager?.();
    const id = p.getInterfaceId?.() ?? -1;
    if (!(id > 0) || !manager?.isActive() || MultiChatboxPrompt?.getPending(p) || inputPrompt(p)) return null;
    return core.ActionDialogue && manager.getCurrent?.() instanceof core.ActionDialogue ? interfaceName(id) : null;
  };
  // An open input box, dialogue or interface needs the agent's input before anything else happens.
  const waitingOn = (p) => inputPrompt(p) ? "input"
    : heldOnInterface(p) ? "interface"
    : p.getDialogueManager?.()?.isActive() || MultiChatboxPrompt?.getPending(p) ? "dialogue"
    : p.getInterfaceId?.() > 0 ? "interface" : null;
  // The open input box: a number ("amount"), typed text ("text") or an item or NPC search answered with an id ("search"),
  // and the question it asks when the client was sent one. An action can also be armed without a box (a popup's buttons,
  // a list's row): it counts when a box was opened for it, when it says it is a search (some the client opens itself),
  // or when it says its client opens a text box ("prompt: text", as the clan Bans panel and house board do).
  function inputPrompt(p) {
    const box = track(p, World).inputBox;
    const armed = [["amount", p.getEnteredAmountAction?.()], ["text", p.getEnteredSyntaxAction?.()]];
    for (const [kind, action] of armed) {
      if (!action) continue;
      // A search stays armed across picks, arming a new action each time; its actions share a token the box knows.
      const opened = box?.action === action
        || (box?.kind === "search" && !!action.searchToken && box.action?.searchToken === action.searchToken);
      const question = opened && box.question ? box.question : undefined;
      if (action.search) return { kind: "search", search: action.search, question };
      if (opened) return { kind, question };
      if (kind === "text" && action.prompt === "text") return { kind: "text" };
    }
    return null;
  }
  // Game messages since the last call; each message is returned once.
  const takeMessages = (p) => takeTrackedMessages(p, World);
  // What the client was told since the last call, leaving out empty parts.
  const takeClient = (p) => takeTrackedClient(p, World);
  const area = (p) => {
    const current = p.getArea?.();
    return current ? { name: current.getName(), plugin: current.pluginName ?? null, private: !!p.getPrivateArea?.() } : null;
  };
  const status = (p) => {
    const held = heldOnInterface(p);
    return {
      ...tile(p.getLocation()), hitpoints: p.getHitpoints(), movementBlocked: movementBlocked(p),
      busy: activity(p), open: waitingOn(p), ...(held ? { heldOn: held } : {}),
      area: area(p), messages: takeMessages(p), client: takeClient(p),
    };
  };
  // Polls each tick until the player reaches `target`, opens a dialogue, input box or interface, or has been
  // idle (no activity, same tile) for STILL_TICKS; gives up after maxTicks.
  const settle = async (username, maxTicks, target) => {
    let last = tile(find(username).getLocation());
    let idle = 0;
    for (let ticks = 1; ticks <= maxTicks; ticks++) {
      await sleepTicks(1);
      const p = find(username);
      const here = tile(p.getLocation());
      if (target && here.x === target.x && here.y === target.y) return { result: "arrived", ticks, ...status(p) };
      const open = waitingOn(p);
      if (open) return { result: open, ticks, ...status(p) };
      const moved = here.x !== last.x || here.y !== last.y || here.z !== last.z;
      idle = moved || activity(p).length ? 0 : idle + 1;
      last = here;
      if (idle >= STILL_TICKS) return { result: target ? "stuck" : "idle", ticks, ...status(p) };
    }
    return { result: "timeout", ticks: maxTicks, ...status(find(username)) };
  };
  const npcClick = (p, npc, option) => {
    const actions = npcOptions(p, npc);
    const clickType = actions.findIndex((action) => action?.toLowerCase() === option.toLowerCase()) + 1;
    if (!clickType) throw new Error(`NPC has no "${option}" option; options: ${actions.filter(Boolean).join(", ")}`);
    return { type: "npc_option", index: npc.getIndex(), clickType };
  };
  // Everything with a menu within `radius` tiles of the player.
  const nearby = (p, radius) => {
    const { npcs, objects, groundItems } = scene(core, p, radius);
    return { npcs, objects, groundItems };
  };
  // Nearest NPC/object/ground item called `target` (that has `option`, when given). Errors name
  // what is nearby so the agent can correct itself.
  const nearest = (p, target, option, radius) => {
    const here = p.getLocation();
    const { npcs, objects, groundItems } = nearby(p, radius);
    const named = (thing) => sameName(thing.name, target);
    const hasOption = (thing) => !option || thing.options.some((o) => o.toLowerCase() === option.toLowerCase());
    // Ground items carry no option list, so any option is allowed on them.
    const candidates = [
      ...npcs.filter(named).filter(hasOption).map((thing) => ({ kind: "npc", thing })),
      ...objects.filter(named).filter(hasOption).map((thing) => ({ kind: "object", thing })),
      ...groundItems.filter(named).map((thing) => ({ kind: "ground item", thing })),
    ];
    const distance = ({ thing }) => Math.max(Math.abs(thing.x - here.getX()), Math.abs(thing.y - here.getY()));
    const pick = candidates.sort((a, b) => distance(a) - distance(b))[0];
    if (pick) return pick;
    const matches = [...npcs, ...objects].filter(named);
    if (matches.length) {
      const options = [...new Set(matches.flatMap((thing) => thing.options))];
      throw new Error(`No nearby "${target}" has a "${option}" option; options: ${options.join(", ")}`);
    }
    const names = [...new Set([...npcs, ...objects, ...groundItems].map((thing) => thing.name).filter(Boolean))];
    throw new Error(`Nothing named "${target}" within ${radius} tiles; nearby: ${names.join(", ")}`);
  };
  const inventorySlot = (p, name, exceptSlot) => {
    const inventory = items(p.getInventory());
    const entry = inventory.find((e) => e.slot !== exceptSlot && e.name?.toLowerCase() === name.toLowerCase());
    if (!entry) throw new Error(`No "${name}" in inventory; have: ${inventory.map((e) => e.name).join(", ") || "nothing"}`);
    return entry.slot;
  };
  const carried = (p, itemId) =>
    items(p.getInventory()).filter((e) => e.id === itemId).reduce((sum, e) => sum + e.amount, 0);
  const byName = (list, name, where) => {
    const entry = list.find((e) => e.name?.toLowerCase() === name.toLowerCase());
    if (!entry) throw new Error(`No "${name}" in ${where}; it has: ${list.map((e) => e.name).join(", ") || "nothing"}`);
    return entry;
  };
  // Splits `amount` into the fixed click sizes an interface offers, largest first.
  const clicks = (amount, sizes) => {
    const out = [];
    for (const size of sizes) while (amount >= size) { out.push(size); amount -= size; }
    if (out.length > MAX_CLICKS) throw new Error(`That needs ${out.length} clicks; use a smaller amount or "all"`);
    return out;
  };
  // Sends one packet per step. `oneByOne` spaces them a tick apart and re-resolves each, for
  // non-stackable items where a click empties the slot the next one would use.
  const clickEach = async (username, steps, message, oneByOne) => {
    if (!oneByOne) {
      const p = find(username);
      sendAll(p, steps.map((step) => message(p, step)).filter(Boolean));
      await sleepTicks(1);
      return status(find(username));
    }
    for (const step of steps) {
      const p = find(username);
      const packet = message(p, step);
      if (!packet) break;
      send(p, packet);
      await sleepTicks(1);
    }
    return status(find(username));
  };

  const tool = (name, description, inputSchema, handler, formatResult) =>
    server.registerTool(name, { description, inputSchema }, async (args) => {
      try {
        const result = await handler(args);
        return formatResult?.(result, args) ?? { content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        return { content: [{ type: "text", text: String(error?.message ?? error) }], isError: true };
      }
    });

  return {
    core, z, tool, MAX_WAIT_TICKS,
    player: z.string().describe("Username of an online player"),
    amountSchema: z.union([z.number().int().min(1), z.literal("all")]).default(1),
    find, send, items, tile, sleepTicks, takeMessages, takeClient, area, status, movementBlocked, settle, npcClick, nearby, nearest,
    activity, waitingOn, inputPrompt, heldOnInterface,
    inventorySlot, carried, byName, clicks, clickEach,
  };
}

module.exports = { createContext };
