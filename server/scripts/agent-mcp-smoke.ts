import * as assert from "node:assert/strict";

const { buildMcpServer } = require("../plugins/agent/AgentMcp.plugin.js");
const travelPlugin = require("../plugins/world/Travel.plugin.js");
const travelTrips = require("../plugins/world/travel/Trip.Travel.js");
const travelRoutes = require("../plugins/world/travel/Routes.Travel.js");
const transportData = require("../plugins/world/data/transports.json");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");

const location = (x: number, y: number, z = 0) => ({ getX: () => x, getY: () => y, getZ: () => z });
const item = (id: number, amount = 1) => ({
    getId: () => id,
    getAmount: () => amount,
    getDefinition: () => ({ getName: () => `item ${id}` }),
});
const skill = { getName: () => "Woodcutting" };

const clientMessages: string[] = [];
const varbits = new Map<number, number>();
const packetSender = {
    sendGraphic: (_graphic: any, _location: any) => packetSender,
    getChatboxGroupId: () => 231,
    sendMessage: (message: string) => clientMessages.push(message),
    sendTypedMessage: (_type: number, message: string) => clientMessages.push(message),
    sendVarbit: (id: number, value: number) => { varbits.set(id, value); return packetSender; },
    getVarbit: (id: number) => varbits.get(id) ?? 0,
    getVarp: () => 0,
    sendInterfaceDisplayState: (_uid: number, _hidden: boolean) => packetSender,
};
class NpcDialogue {
    constructor(private npcId: number, private text: string) {}
    getNpcId() { return this.npcId; }
    getText() { return this.text; }
}
class ActionDialogue {}
class OptionDialogue {
    constructor(private options: string[]) {}
    getTitle() { return ""; }
    getOptions() { return this.options; }
}
const dialogueManager = {
    index: -1,
    dialogues: new Map<number, unknown>([
        [0, new NpcDialogue(3106, "Hello there.")],
        [1, new OptionDialogue(["Yes please.", "No thanks."])],
    ]),
    isActive() { return this.dialogues.has(this.index); },
    getCurrent() { return this.dialogues.get(this.index); },
};
let bankOpen = false;
let prompt: { title: string; options: string[] } | null = null;
let movingTicks = 0;
let rights = "NONE";
let observedPrivateArea: any = null;
const player = {
    getUsername: () => "Agent1",
    getIndex: () => 1,
    getRights: () => rights,
    setRights: (next: string) => { rights = next; },
    getArea: () => ({ getName: () => "Wilderness", pluginName: "Wilderness" }),
    getPrivateArea: () => observedPrivateArea,
    getMovementQueue: () => ({ hasPendingWork: () => movingTicks-- > 0 }),
    getDialogueManager: () => dialogueManager,
    getInterfaceId: () => -1,
    performAnimation: (_animation: unknown) => {},
    getLocation: () => location(3222, 3218),
    getHitpoints: () => 10,
    getRunEnergy: () => 100,
    getRunEnergyUnits: () => 10000,
    getPacketSender: () => packetSender,
    getSkillManager: () => ({ getCurrentLevel: () => 1, getMaxLevel: () => 1, getExperience: () => 0 }),
    getInventory: () => ({ getItems: () => [item(1351), null, item(-1), item(590)] }),
    getEquipment: () => ({ getItems: () => [] }),
};
const npc = {
    getIndex: () => 7,
    getId: () => 3106,
    getHitpoints: () => 7,
    getMaxHitpoints: () => 10,
    getAnimation: (): any => ({ getId: () => 8082 }),
    performAnimation: (_animation: any) => {},
    forceChat: (_text: string) => {},
    getLocation: () => location(3225, 3220),
    getCurrentDefinition: () => ({ getName: () => "Man", getActions: () => ["Talk-to", null, "Attack", "Pickpocket"] }),
};
const rival = {
    getUsername: () => "Agent2", getIndex: () => 2, getLocation: () => location(3223, 3218),
    getArea: () => ({ getName: () => "Wilderness", pluginName: "Wilderness" }),
    getPrivateArea: () => null, getHitpoints: () => 10, getRunEnergy: () => 100, getRunEnergyUnits: () => 10000,
    getPacketSender: () => ({ sendMessage: () => {}, sendTypedMessage: () => {}, getVarbit: () => 0, getVarp: () => 0 }),
    getSkillManager: () => ({ getCurrentLevel: () => 1, getMaxLevel: () => 1, getExperience: () => 0 }),
    getInventory: () => ({ getItems: () => [] }), getEquipment: () => ({ getItems: () => [] }),
};
const foreignNpc = { ...npc, getIndex: () => 8, getLocation: () => location(3222, 3218), isOwnerOnly: () => true, getOwner: () => rival };
const tree = { getType: () => 10, getId: () => 1276, getLocation: () => location(3220, 3216) };
const gangplank = { getType: () => 10, getId: () => 59836, getLocation: () => location(3300, 3300) };
const deckNpc = {
    getIndex: () => 9, getId: () => 14959, getLocation: () => location(3224, 3218),
    getHitpoints: () => 7, getMaxHitpoints: () => 10, getAnimation: () => null,
    getCurrentDefinition: () => ({ getId: () => 14959, getName: () => "Will", getActions: () => ["Talk-to"] }),
    isOwnerOnly: () => false, getOwner: () => null,
};
const foreignDeckNpc = {
    ...deckNpc, getIndex: () => 10, isOwnerOnly: () => true, getOwner: () => rival,
};
const boats = [
    { entityIndex: 3000, configId: 9, tileX: 3222, tileY: 3218, level: 0, sizeX: 16, sizeZ: 32,
        fineX: 412416, fineY: 411904, angle: 1024, heading: 512, moveMode: 1,
        ownerPlayerId: 1, ownerOnly: false, static: true },
    { entityIndex: 3001, configId: 1, tileX: 3230, tileY: 3225, level: 0, sizeX: 8, sizeZ: 8,
        fineX: 413440, fineY: 412800, angle: 0, heading: 0, moveMode: 0,
        ownerPlayerId: 2, ownerOnly: false, static: false },
    { entityIndex: 3002, configId: 13, tileX: 3223, tileY: 3218, level: 0, sizeX: 8, sizeZ: 16,
        fineX: 412544, fineY: 411904, angle: 512, heading: 0, moveMode: 2,
        ownerPlayerId: 2, ownerOnly: true, static: true },
    { entityIndex: 3003, configId: 1, tileX: 3300, tileY: 3300, level: 0, sizeX: 8, sizeZ: 8,
        fineX: 422400, fineY: 422400, angle: 0, heading: 0, moveMode: 0,
        ownerPlayerId: 2, ownerOnly: false, static: false },
    { entityIndex: 3004, configId: 1, tileX: 3222, tileY: 3218, level: 1, sizeX: 8, sizeZ: 8,
        fineX: 412416, fineY: 411904, angle: 0, heading: 0, moveMode: 0,
        ownerPlayerId: 2, ownerOnly: false, static: false },
];
let aboardBoat: any = null;
const dispatched: any[] = [];

let pluginProfiling = false;
const normalPlayerRequests: any[] = [];
// Headless load players: online until requestLogout.
const loadOnline = new Map<string, any>();
const connectHeadlessClient = async (username: string) => {
    if (username.toLowerCase() === "agent1") return { player };
    const loadPlayer = {
        attributes: new Map<string, unknown>(),
        location: null as any,
        setAttribute(key: string, value: unknown) { this.attributes.set(key, value); },
        moveTo(tile: any) { this.location = tile; },
        requestLogout: () => loadOnline.delete(username),
    };
    loadOnline.set(username, loadPlayer);
    return { player: loadPlayer };
};

const advanced: any[] = [];
const travelEvents = new Map<string, (event: any) => void>();
const commandRights: string[] = [];
const loadedMapRegions: any[] = [];
const routeFlags = new Map<string, number>();
let observedRoot: any = null;
let ownerReplacement: any = null;
const core = {
    BOAT_VIEW_DISTANCE: 32,
    BoatManager: {
        rootLocation: (p: any) => observedRoot ?? p.getLocation(),
        getBoatAboard: () => aboardBoat,
        all: () => boats,
        canSeeBoat: (p: any, boat: any) => !boat.ownerOnly || boat.ownerPlayerId === p.getIndex(),
    },
    connectHeadlessClient,
    PlayerRights: { NONE: "NONE", DEVELOPER: "DEVELOPER" },
    CanAttackResponse: { CAN_ATTACK: 0, CANT_ATTACK_IN_AREA: 1, 0: "CAN_ATTACK", 1: "CANT_ATTACK_IN_AREA" },
    CombatFactory: {
        canAttackPermission: (attacker: any, target: any) => {
            attacker.getPacketSender().sendMessage("You can't attack your own team in Castle Wars.");
            return target === rival ? 1 : 0;
        },
    },
    TeleportHandler: { checkReqs: (_p: unknown, destination: any) => destination.getY() < 3520 },
    CacheDefinitions: {
        getSpellByName: (name: string) => (name.toLowerCase() === "varrock teleport" ? { widgetId: (218 << 16) | 23, itemId: 20 } : undefined),
    },
    PluginManager: {
        emitCustomEvent: (name: string, event: any) => {
            if (travelEvents.has(name)) { travelEvents.get(name)!(event); return; }
            if (name === "agent-mcp:normal-player") { normalPlayerRequests.push(event.player); event.player.setRights("NONE"); return; }
            advanced.push([name, event.ms]);
            if (name === "agent:advance-time") event.handledBy.push("Farming");
        },
    },
    Location: class { constructor(private x: number, private y: number, private z: number) {} getX() { return this.x; } getY() { return this.y; } getZ() { return this.z; } },
    RegionManager: {
        blocked: () => false,
        getClipping: (x: number, y: number) => routeFlags.get(`${x},${y}`) ?? 0,
        getRegion: () => ({}),
        loadMapFiles: (x: number, y: number, surroundings: boolean) => loadedMapRegions.push([Math.floor(x / 64), Math.floor(y / 64), surroundings]),
    },
    ServerPerf: {
        getSummary: (ticks: number) => ({
            ticks, avgTickMs: 12.34567, maxTickMs: 40, avgDriftMs: 0, maxDriftMs: 1, lastTickNumber: 9,
            lastPlayers: 1, lastNpcs: 2, lastTasks: 3, topPhases: [{ name: "area", totalMs: 6, avgMs: 0.1, maxMs: 0.5 }],
        }),
    },
    PluginPerf: {
        snapshot: () => [{
            pluginName: "Wilderness", calls: 4, errors: 0, totalMs: 1.23456, avgMs: 0.3, maxMs: 0.5,
            topEventName: "area:process", topEventCalls: 4, topEventTotalMs: 1.2, topEventAvgMs: 0.3, topEventP95Ms: 0.5,
        }],
        reset: () => {},
        setEnabled: (enabled: boolean) => { pluginProfiling = enabled; },
        isEnabled: () => pluginProfiling,
    },
    World: {
        // One tick per millisecond, matching GAME_ENGINE_PROCESSING_CYCLE_RATE below.
        getProcessCycle: () => Date.now(),
        getPlayerByName: (name: string) => (name.toLowerCase() === "agent1" ? player : name.toLowerCase() === "agent2" ? rival : loadOnline.get(name)),
        getPlayers: () => ({ stream: () => [player, ...loadOnline.values()] }),
        getNpcsNear: (_location: any, _radius: number, privateArea: any) => privateArea
            ? (privateArea.boat ? [deckNpc, foreignDeckNpc] : [])
            : [npc, foreignNpc],
        getNpcs: () => ({ stream: () => [npc, foreignNpc, null], get: (index: number) => (index === 7 ? npc : undefined) }),
        getRemovedObjects: () => [],
        getItems: () => [{ getItem: () => item(526), getPosition: () => location(3223, 3218) }],
    },
    MapObjects: {
        mapObjects: new Map([["3220,3216,0", [tree]], ["3300,3300,0", [gangplank]]]),
        getHash: (x: number, y: number, z: number) => `${x},${y},${z}`,
        ownerObjectsInScene: (p: any) => p === player && ownerReplacement ? [ownerReplacement] : [],
    },
    ObjectDefinition: { forPlayer: (id: number) => id === 9090
        ? ({ id, getName: () => "Player tree", getInteractions: () => ["Chop down"] })
        : id === 59836
        ? ({ id, getName: () => "Gangplank", getInteractions: () => ["Board"] })
        : id === 59576
        ? ({ id, getName: () => "Helm", getInteractions: () => ["Navigate"] })
        : id === 2284
        ? ({ id, getName: () => "Plinth", getInteractions: () => null })
        : id === 2283
            ? ({ id, getName: () => "Acid pool", getInteractions: () => [] })
            : id === 49488
                ? ({ id: 48295, getName: () => "Drain", getInteractions: () => ["Enter"] })
                : ({ id, getName: () => "Tree", getInteractions: () => ["Chop down", null] }) },
    ItemDefinition: { forId: (id: number) => ({ getName: () => `item ${id}` }) },
    NpcDefinition: { forId: () => ({ getName: () => "Man" }) },
    MultiChatboxPrompt: { OPTIONS_WIDGET_ID: (219 << 16) | 1, getPending: () => prompt },
    NpcDialogue,
    ActionDialogue,
    OptionDialogue,
    PlayerDialogue: class {},
    StatementDialogue: class {},
    ItemStatementDialogue: class {},
    DoubleItemStatementDialogue: class {},
    Bank: {
        MAIN_INTERFACE_ID: 12,
        SIDE_INTERFACE_ID: 15,
        ITEMS_CHILD: 12,
        SIDE_ITEMS_CHILD: 3,
        DEPOSIT_INVENTORY_CHILD: 47,
        isOpen: () => bankOpen,
        layout: () => [{ tab: 0, slot: 0, item: item(995, 23) }],
        displayItemId: (bankItem: any) => bankItem.getId(),
    },
    ShopManager: {
        MAIN_INTERFACE_ID: 300,
        SIDE_INTERFACE_ID: 301,
        getOpenShop: () => ({ name: "General Store", currency: "Coins", stock: [{ itemId: 1931, amount: 5, price: 1 }] }),
    },
    Skill: { values: () => [skill] },
    GameConstants: { GAME_ENGINE_PROCESSING_CYCLE_RATE: 1 },
    dispatchClientMessages: (target: unknown, messages: unknown[]) => {
        assert.equal(target, player);
        for (const message of messages as any[]) if (message.type === "chat" && message.text.startsWith("::")) commandRights.push(rights);
        dispatched.push(...messages);
        // Stand in for the server: continue advances the dialogue, an option click ends it.
        for (const message of messages as any[]) {
            if (message.type === "dialogue_continue") dialogueManager.index++;
            if (message.type === "widget_action" && message.groupId === 231) dialogueManager.index = -1;
        }
        return true;
    },
};

const call = async (client: any, name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    return { error: !!result.isError, text, value: result.isError ? null : JSON.parse(text) };
};

// Even an existing staff test account plays as a normal player until logout.
const agentPlugin = require("../plugins/agent/AgentMcp.plugin.js");
// travel_to asks the Travel plugin for the trip: register it over the same mocked core.
travelPlugin.register({ core, onCustomEvent: (name: string, handler: (event: any) => void) => travelEvents.set(name, handler),
    getPluginConfig: (_key: string, fallback: unknown) => fallback });
const sessionHooks: Record<string, any> = {};
const previousMcpFlag = process.env.AGENT_MCP;
process.env.AGENT_MCP = "0";
agentPlugin.register({ core, onServerShutdown() {}, onPlayerLogin() {}, onPlayerLogout() {},
    onCustomEvent: (name: string, handler: any) => { sessionHooks[name] = handler; }, emitCustomEvent() {},
    getAreaManager: () => ({ get: () => null }) });
process.env.AGENT_MCP = "1";
rights = "MODERATOR";
agentPlugin._test.grantDeveloperRights({ player });
assert.equal(rights, "DEVELOPER");
sessionHooks["agent-mcp:normal-player"]({ player });
assert.equal(rights, "NONE", "staff ranks must not make headless combat immune");
agentPlugin._test.restoreRights({ player });
assert.equal(rights, "MODERATOR", "the real account rank survives logout");
rights = "NONE";
if (previousMcpFlag === undefined) delete process.env.AGENT_MCP;
else process.env.AGENT_MCP = previousMcpFlag;

(async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await buildMcpServer(core).connect(serverTransport);
    const client = new Client({ name: "smoke", version: "1.0.0" });
    await client.connect(clientTransport);

    const { tools } = await client.listTools();
    assert.ok(tools.some((tool: any) => tool.name === "observe"));

    rights = "DEVELOPER";
    await call(client, "login", { username: "Agent1", password: "test" });
    assert.equal(rights, "NONE", "headless playthroughs take normal damage instead of developer immunity");
    assert.deepEqual(normalPlayerRequests, [player]);

    // Game messages are recorded once an agent has touched the player, and still reach the client.
    let { value: snapshot } = await call(client, "observe", { player: "agent1" });
    player.getPacketSender().sendMessage("You swing your axe at the tree.");
    assert.deepEqual(clientMessages, ["You swing your axe at the tree."]);

    const observed = await call(client, "observe", { player: "agent1" });
    if (observed.error) throw new Error(observed.text);
    snapshot = observed.value;
    assert.equal(typeof snapshot.worldTick, "number", "observe exposes a read-only process-cycle counter for timing live mechanics");
    assert.equal(snapshot.x, 3222);
    assert.deepEqual(snapshot.worldEntities.map((boat: any) => boat.entityIndex), [3000, 3001],
        "visible same-plane boats only; foreign private/far/other-plane ships stay hidden");
    assert.deepEqual(snapshot.worldEntities[0], {
        entityIndex: 3000, configId: 9, x: 3222, y: 3218, z: 0, sizeX: 16, sizeZ: 32,
        fineX: 412416, fineY: 411904, angle: 1024, heading: 512, moveMode: 1,
        aboard: false, owner: true,
    });
    assert.deepEqual(
        ["fineX", "fineY", "angle", "heading", "moveMode"]
            .map((key) => typeof snapshot.worldEntities[0][key]),
        ["number", "number", "number", "number", "number"],
        "observe exposes the boat's raw model pose/state for native sailing feedback",
    );
    assert.deepEqual(snapshot.skills.Woodcutting, { level: 1, max: 1, xp: 0 });
    assert.deepEqual(snapshot.inventory[0], { slot: 0, id: 1351, name: "item 1351", amount: 1 });
    assert.equal(snapshot.npcs.length, 1, "another player’s owned NPC is not a menu target");
    assert.equal(snapshot.npcs[0].hitpoints, 7);
    assert.equal(snapshot.npcs[0].maxHitpoints, 10);
    assert.equal(snapshot.npcs[0].animation, 8082, "boss animations are observable warning cues");
    assert.deepEqual(snapshot.npcs[0].options, ["Talk-to", "Attack", "Pickpocket"]);
    assert.deepEqual(snapshot.objects, [{ id: 1276, displayId: 1276, name: "Tree", options: ["Chop down"], type: 10, x: 3220, y: 3216, z: 0 }]);
    assert.equal(snapshot.groundItems[0].id, 526);
    assert.deepEqual(snapshot.messages, ["You swing your axe at the tree."]);
    loadedMapRegions.length = 0;
    await call(client, "observe", { player: "agent1", radius: 32 });
    assert.deepEqual(loadedMapRegions.sort((a, b) => a[0] - b[0] || a[1] - b[1]), [
        [49, 49, false], [49, 50, false], [50, 49, false], [50, 50, false],
    ], "scene observations load each intersecting map region once");
    assert.deepEqual((await call(client, "observe", { player: "agent1" })).value.messages, []);

    npc.performAnimation({ getId: () => 8080 });
    npc.getAnimation = () => null;
    assert.equal((await call(client, "observe", { player: "agent1" })).value.npcs[0].animation, 8080, "warnings survive the engine clearing its update flags");
    npc.forceChat("Now!");
    assert.equal((await call(client, "observe", { player: "agent1" })).value.npcs[0].chat, "Now!", "boss chat cues survive cleared update flags");
    const originalDefinition = npc.getCurrentDefinition;
    npc.getCurrentDefinition = () => ({ ...originalDefinition(), getId: () => 10789 });
    assert.equal((await call(client, "observe", { player: "agent1" })).value.npcs[0].id, 10789, "boss style transforms expose their visible ID");
    npc.getCurrentDefinition = originalDefinition;

    // Owner/private overlays replace the base cache loc for the owner, while another player
    // still sees the base object. Uses the scene tile+type identity, not the loc id.
    ownerReplacement = { getType: () => 10, getId: () => 9090, getLocation: () => tree.getLocation() };
    const ownerView = (await call(client, "observe", { player: "agent1" })).value;
    assert.deepEqual(ownerView.objects.filter((o: any) => o.x === 3220 && o.y === 3216),
        [{ id: 9090, displayId: 9090, name: "Player tree", options: ["Chop down"], type: 10, x: 3220, y: 3216, z: 0 }],
        "the owner's private replacement hides the base cache loc");
    const otherView = (await call(client, "observe", { player: "agent2" })).value;
    assert.deepEqual(otherView.objects.filter((o: any) => o.x === 3220 && o.y === 3216),
        [{ id: 1276, displayId: 1276, name: "Tree", options: ["Chop down"], type: 10, x: 3220, y: 3216, z: 0 }],
        "another player sees the base cache loc");
    ownerReplacement = null;

    // A boat deck counts as the main world but its locs still live in the private area.
    observedPrivateArea = {
        boat: {},
        countsAsMainWorld: () => true,
        getObjects: () => [{ getType: () => 10, getId: () => 59576, getLocation: () => location(3224, 3219) }],
    };
    observedRoot = location(3300, 3300);
    const deck = (await call(client, "observe", { player: "agent1" })).value;
    assert.ok(deck.objects.some((o: any) => o.name === "Helm"),
        "boat deck locs are visible to MCP on a deck that counts as the main world");
    assert.ok(deck.objects.some((o: any) => o.name === "Gangplank" && o.x === 3300 && o.y === 3300),
        "main-world shore locs are queried around the boat root tile");
    assert.deepEqual(deck.npcs.map((n: any) => n.name), ["Man", "Will"],
        "same-deck and main-world NPCs are visible; foreign owner-only deck NPCs stay hidden");
    observedPrivateArea = null;
    observedRoot = null;

    packetSender.sendGraphic({ getId: () => 1560 }, location(3222, 3218));
    assert.deepEqual((await call(client, "observe", { player: "agent1" })).value.client.graphics, [{ id: 1560, x: 3222, y: 3218, z: 0 }]);
    assert.equal((await call(client, "observe", { player: "agent1" })).value.client.graphics, undefined, "graphics are reported once");

    observedPrivateArea = {
        countsAsMainWorld: () => false,
        getTemplateObjects: (at: any) => at.getX() === 3224 && at.getY() === 3219
            ? [{ getType: () => 10, getId: () => 2282, getLocation: () => location(3224, 3219) }]
            : at.getX() === 3224 && at.getY() === 3220
                ? [{ getType: () => 10, getId: () => 2284, getLocation: () => location(3224, 3220) }]
                : at.getX() === 3224 && at.getY() === 3221
                    ? [{ getType: () => 10, getId: () => 49488, getLocation: () => location(3224, 3221) }] : [],
        getObjects: () => [{ getType: () => 10, getId: () => 2280, getLocation: tree.getLocation },
            { getType: () => 22, getId: () => 2283, getLocation: () => location(3223, 3219) }],
    };
    const instanced = (await call(client, "observe", { player: "agent1" })).value;
    assert.deepEqual(instanced.objects, [
        { id: 2280, displayId: 2280, name: "Tree", options: ["Chop down"], type: 10, x: 3220, y: 3216, z: 0 },
        { id: 2282, displayId: 2282, name: "Tree", options: ["Chop down"], type: 10, x: 3224, y: 3219, z: 0 },
        { id: 2284, displayId: 2284, name: "Plinth", options: [], type: 10, x: 3224, y: 3220, z: 0 },
        { id: 49488, displayId: 48295, name: "Drain", options: ["Enter"], type: 10, x: 3224, y: 3221, z: 0 },
        { id: 2283, displayId: 2283, name: "Acid pool", options: [], type: 22, x: 3223, y: 3219, z: 0 },
    ], "private replacements and template scenery are actual menu targets");
    assert.deepEqual(instanced.npcs, [], "world NPCs are hidden in the instance");
    dispatched.length = 0;
    await call(client, "interact", { player: "agent1", target: "Drain", option: "Enter" });
    assert.deepEqual(dispatched, [{ type: "object_option", id: 49488, x: 3224, y: 3221, action: "Enter" }],
        "interactions send the scene object ID while its player transform supplies menu options");
    dispatched.length = 0;
    observedPrivateArea = null;

    // Long-route planning is read-only and flags doors instead of clicking them.
    const beforePlan = dispatched.length;
    const planned = (await call(client, "plan_route", { player: "agent1", x: 3422, y: 3218 })).value;
    assert.equal(planned.result, "planned");
    assert.ok(planned.waypoints.length > 10, "long walks are broken into minimap-sized steps");
    assert.equal(dispatched.length, beforePlan);
    assert.ok((await call(client, "plan_route", { player: "agent1", x: 4000, y: 3218 })).error);
    observedPrivateArea = {};
    assert.ok((await call(client, "plan_route", { player: "agent1", x: 3230, y: 3218 })).error);
    observedPrivateArea = null;
    // Confine a corridor so the planner must identify the closed gate crossing.
    for (let x = 3150; x <= 3300; x++) {
        for (let y = 3150; y <= 3290; y++) if (y !== 3218) routeFlags.set(`${x},${y}`, 0x200000);
    }
    routeFlags.set("3225,3218", 0x80);
    const gate = { getId: () => 1535, getType: () => 0, getLocation: () => location(3225, 3218) };
    core.MapObjects.mapObjects.set("3225,3218,0", [gate] as any);
    const originalForPlayer = core.ObjectDefinition.forPlayer;
    core.ObjectDefinition.forPlayer = (id: number) => id === 1535
        ? { id, getName: () => "Door", getInteractions: () => ["Open"] }
        : originalForPlayer(id);
    const doorPlan = (await call(client, "plan_route", { player: "agent1", x: 3230, y: 3218 })).value;
    assert.ok(doorPlan.waypoints.some((point: any) => point.door && point.doors.some((door: any) => door.id === 1535)));
    const exactPlan = (await call(client, "plan_route", { player: "agent1", x: 3230, y: 3218, exact: true })).value;
    assert.deepEqual(exactPlan.waypoints.at(-1), { x: 3230, y: 3218, z: 0 }, "a requested stand tile is reached exactly");
    // travel_to walks the same route with plain clicks; the mock player never moves, so it stops at the first walk.
    const beforeTravel = dispatched.length;
    const travelled = (await call(client, "travel_to", { player: "agent1", x: 3230, y: 3218, budgetTicks: 300 })).value;
    assert.equal(travelled.result, "blocked");
    assert.match(travelled.reason, /stopped at 3222,3218,0/);
    const travelPackets = dispatched.slice(beforeTravel);
    assert.ok(travelPackets.length > 0 && travelPackets.every((packet: any) => packet.type === "move"),
        "travel_to only clicks the map: no command, chat or teleport");
    assert.deepEqual(travelPackets[0], { type: "move", worldX: 3224, worldY: 3218, modifierFlags: 0 }, "it walks up to the gate first");
    dispatched.length = beforeTravel;
    // A ride longer than the call's budget returns progress at the deadline, not a failed transport.
    travelTrips.setTransports({
        columns: transportData.columns, itemGroups: {},
        transports: { test: [[[3222, 3218, 0], [3300, 3218, 0], "Climb Rope", 99901, null, null, null, null, null, 30]] },
    });
    core.MapObjects.mapObjects.set("3223,3218,0", [{ getId: () => 99901, getType: () => 10, getLocation: () => location(3223, 3218) }] as any);
    const doorForPlayer = core.ObjectDefinition.forPlayer;
    core.ObjectDefinition.forPlayer = (id: number) => id === 99901
        ? { id, getName: () => "Rope", getInteractions: () => ["Climb"] }
        : doorForPlayer(id);
    const started = Date.now();
    const ridingCall = await call(client, "travel_to", { player: "agent1", x: 3300, y: 3218, budgetTicks: 10 });
    assert.equal(ridingCall.error, false, ridingCall.text);
    const riding = ridingCall.value;
    assert.equal(riding.result, "in-progress");
    assert.equal(riding.legs[0].result, "budget");
    assert.equal(riding.routedAround, undefined, "an unfinished ride is not marked as failed");
    assert.ok(Date.now() - started < 30, "the ride's wait stops at the budget (one mock tick per millisecond)");
    assert.deepEqual(dispatched.slice(beforeTravel), [{ type: "object_option", id: 99901, x: 3223, y: 3218, action: "Climb" }]);
    travelTrips.setTransports(null);
    core.ObjectDefinition.forPlayer = doorForPlayer;
    core.MapObjects.mapObjects.delete("3223,3218,0");
    dispatched.length = beforeTravel;
    // Item quantities: a positive amount must be carried, 0 means none carried (the Haunted Mine's
    // glowing fungus stairs).
    const mineStairs = travelRoutes.indexTransports(transportData).get(travelRoutes.key(2691, 4437, 0))
        .find((transport: any) => transport.items === "GLOWING_FUNGUS=0");
    const carrying = (held: Record<number, number>, unlocks: string[] = []) => ({
        level: () => 99, questComplete: () => false, varbit: () => 0, varp: () => 0,
        count: (ids: number[]) => ids.reduce((sum, id) => sum + (held[id] ?? 0), 0),
        unlocked: (name: string) => unlocks.includes(name),
    });
    const groups = transportData.itemGroups;
    assert.deepEqual(travelRoutes.unmetRequirements(mineStairs, groups, carrying({})), []);
    assert.deepEqual(travelRoutes.unmetRequirements(mineStairs, groups, carrying({ 4075: 1 })), ["items GLOWING_FUNGUS=0"]);
    assert.deepEqual(travelRoutes.unmetRequirements({ items: "COINS=30" }, groups, carrying({ 995: 30 })), []);
    assert.deepEqual(travelRoutes.unmetRequirements({ items: "COINS=30" }, groups, carrying({ 995: 29 })), ["items COINS=30"]);
    // An account unlock counts only when the player has it: the canoe's stored axe stands in for a carried one.
    const canoe = travelRoutes.indexTransports(transportData).get(travelRoutes.key(3132, 3510, 0))
        .find((transport: any) => transport.items === "AXE=1|UNLOCK_CANOE_AXE=1");
    assert.deepEqual(travelRoutes.unmetRequirements(canoe, groups, carrying({})), ["items AXE=1|UNLOCK_CANOE_AXE=1"]);
    assert.deepEqual(travelRoutes.unmetRequirements(canoe, groups, carrying({}, ["CANOE_AXE"])), []);
    assert.deepEqual(travelRoutes.unmetRequirements(canoe, groups, carrying({ 1351: 1 })), []);
    // A doubled separator is not an empty alternative: the Hardwood Grove doors need the elite diary or 100 trading sticks.
    const grove = travelRoutes.indexTransports(transportData).get(travelRoutes.key(2816, 3083, 0))
        .find((transport: any) => transport.items === "UNLOCK_KARAMJA_ELITE=1||6306=100");
    assert.deepEqual(travelRoutes.unmetRequirements(grove, groups, carrying({})), ["items UNLOCK_KARAMJA_ELITE=1||6306=100"]);
    assert.deepEqual(travelRoutes.unmetRequirements(grove, groups, carrying({ 6306: 100 })), []);
    assert.deepEqual(travelRoutes.unmetRequirements(grove, groups, carrying({}, ["KARAMJA_ELITE"])), []);
    routeFlags.set("3230,3218", 0x200000);
    const blockedStand = (await call(client, "plan_route", { player: "agent1", x: 3230, y: 3218, exact: true })).value;
    assert.equal(blockedStand.result, "no-route", "an unreachable stand tile cannot succeed on the wrong side of a wall");
    assert.equal(dispatched.length, beforePlan, "planning never moves or opens a quest gate");
    core.ObjectDefinition.forPlayer = originalForPlayer;
    core.MapObjects.mapObjects.delete("3225,3218,0");
    routeFlags.clear();

    // The mock player never moves, so a walk elsewhere reports stuck and a walk to its own tile arrives.
    assert.equal((await call(client, "walk_to", { player: "agent1", x: 3230, y: 3230, run: true })).value.result, "stuck");
    assert.equal((await call(client, "walk_to", { player: "agent1", x: 3222, y: 3218 })).value.result, "arrived");
    await call(client, "npc_option", { player: "agent1", index: 7, option: "pickpocket" });
    await call(client, "object_option", { player: "agent1", id: 1276, x: 3220, y: 3216, option: "Chop down" });
    await call(client, "inventory_option", { player: "agent1", slot: 0, option: "Wield" });
    await call(client, "inventory_option", { player: "agent1", item: "ITEM 1351", option: "Drop" });
    await call(client, "chat", { player: "agent1", text: "::tele 3222 3218" });
    const interacted = (await call(client, "interact", { player: "agent1", target: "man", option: "Attack" })).value;
    assert.deepEqual(interacted.clicked, { kind: "npc", name: "Man", x: 3225, y: 3220 });
    assert.equal(interacted.result, "idle");
    await call(client, "interact", { player: "agent1", target: "Tree", option: "chop down" });
    await call(client, "interact", { player: "agent1", target: "item 526", option: "Take" });
    assert.deepEqual(dispatched, [
        { type: "move", worldX: 3230, worldY: 3230, modifierFlags: 0, run: true },
        { type: "move", worldX: 3222, worldY: 3218, modifierFlags: 0 },
        { type: "npc_option", index: 7, clickType: 4 },
        { type: "object_option", id: 1276, x: 3220, y: 3216, action: "Chop down" },
        { type: "inventory_action", slot: 0, itemId: 1351, widgetId: 3214, option: "Wield" },
        { type: "inventory_action", slot: 0, itemId: 1351, widgetId: 3214, option: "Drop" },
        { type: "chat", text: "::tele 3222 3218", messageType: "public" },
        { type: "npc_option", index: 7, clickType: 3 },
        { type: "object_option", id: 1276, x: 3220, y: 3216, action: "Chop down" },
        { type: "ground_item_action", itemId: 526, x: 3223, y: 3218, option: "Take" },
    ]);

    const wrongOption = await call(client, "interact", { player: "agent1", target: "Man", option: "Trade" });
    assert.ok(wrongOption.error && wrongOption.text.includes("Talk-to, Attack, Pickpocket"));
    const unknown = await call(client, "interact", { player: "agent1", target: "Goblin", option: "Attack" });
    assert.ok(unknown.error && unknown.text.includes("Man, Tree"));
    assert.ok((await call(client, "inventory_option", { player: "agent1", item: "Shrimps", option: "Eat" })).error);

    const missingOption = await call(client, "npc_option", { player: "agent1", index: 7, option: "Trade" });
    assert.ok(missingOption.error && missingOption.text.includes("Talk-to, Attack, Pickpocket"));
    assert.ok((await call(client, "observe", { player: "nobody" })).error);
    assert.ok((await call(client, "inventory_option", { player: "agent1", slot: 1, option: "Eat" })).error);

    const waited = (await call(client, "wait_ticks", { player: "agent1", ticks: 2 })).value;
    assert.equal(waited.x, 3222);
    assert.deepEqual(waited.busy, []);

    // Busy keeps an interact waiting: 3 ticks of movement, then an animation, then idle.
    movingTicks = 3;
    (player as any).performAnimation({});
    const busyWait = (await call(client, "interact", { player: "agent1", target: "Tree", option: "Chop down" })).value;
    assert.equal(busyWait.result, "idle");
    assert.ok(busyWait.ticks > 3, `waited ${busyWait.ticks} ticks`);
    (player as any).performAnimation({});
    assert.deepEqual((await call(client, "wait_ticks", { player: "agent1", ticks: 1 })).value.busy, ["animating"]);

    // An open dialogue ends the wait so the agent can answer it.
    dialogueManager.index = 0;
    const talked = (await call(client, "interact", { player: "agent1", target: "Man", option: "Talk-to" })).value;
    assert.equal(talked.result, "dialogue");
    assert.deepEqual((await call(client, "dialogue", { player: "agent1" })).value,
        { kind: "npc", speaker: "Man", text: "Hello there." });
    assert.ok((await call(client, "dialogue_choose", { player: "agent1", option: "Yes" })).error);
    const next = (await call(client, "dialogue_continue", { player: "agent1" })).value;
    assert.deepEqual(next.dialogue.options, ["Yes please.", "No thanks."]);
    assert.ok((await call(client, "dialogue_continue", { player: "agent1" })).error);
    const chose = (await call(client, "dialogue_choose", { player: "agent1", option: "no" })).value;
    assert.equal(chose.chose, "No thanks.");
    assert.equal(chose.dialogue, null);

    // Internal actions own their continuation; a forged click must not cancel their callback.
    dialogueManager.dialogues.set(2, new ActionDialogue());
    dialogueManager.index = 2;
    const beforeAutomaticClick = dispatched.length;
    const automatic = await call(client, "dialogue_continue", { player: "agent1" });
    assert.ok(automatic.error && automatic.text.includes("wait_ticks"));
    assert.equal(dialogueManager.index, 2);
    assert.equal(dispatched.length, beforeAutomaticClick);
    dialogueManager.dialogues.delete(2);
    dialogueManager.index = -1;

    // Plugin menus (sendMultiChatboxPrompt) are answered with a resume on the options widget.
    prompt = { title: "Select an Option", options: ["Who are you?", "Nothing."] };
    assert.deepEqual((await call(client, "dialogue", { player: "agent1" })).value,
        { kind: "options", title: "Select an Option", options: ["Who are you?", "Nothing."] });
    dispatched.length = 0;
    await call(client, "dialogue_choose", { player: "agent1", option: 2 });
    assert.deepEqual(dispatched, [{ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 2 }]);
    prompt = null;

    // Use items, bank and shop by name.
    dispatched.length = 0;
    await call(client, "use_item", { player: "agent1", item: "item 590", targetItem: "item 1351" });
    await call(client, "use_item", { player: "agent1", item: "item 590", target: "Tree" });
    assert.ok((await call(client, "bank", { player: "agent1" })).error);
    bankOpen = true;
    assert.deepEqual((await call(client, "bank", { player: "agent1" })).value, [{ name: "item 995", amount: 23 }]);
    await call(client, "bank_withdraw", { player: "agent1", item: "item 995", amount: 13 });
    await call(client, "bank_deposit", { player: "agent1", item: "item 590", amount: "all" });
    assert.equal((await call(client, "shop", { player: "agent1" })).value.items[0].name, "item 1931");
    await call(client, "shop_buy", { player: "agent1", item: "item 1931", amount: 6 });
    await call(client, "shop_sell", { player: "agent1", item: "item 1351", amount: "all" });
    const bank = { type: "widget_action", widgetId: (12 << 16) | 12, groupId: 12, childId: 12, slot: 0, itemId: 995, buttonNum: 1 };
    const buy = { type: "widget_action", widgetId: (300 << 16) | 16, groupId: 300, childId: 16, slot: 1, itemId: 1931, buttonNum: 1 };
    assert.deepEqual(dispatched, [
        { type: "inventory_use_on", slot: 3, itemId: 590, target: { kind: "inventory", slot: 0, itemId: 1351 } },
        { type: "inventory_use_on", slot: 3, itemId: 590, target: { kind: "loc", id: 1276, x: 3220, y: 3216, level: 0 } },
        { type: "dialogue_amount", amount: 13 },
        { ...bank, option: "Withdraw-X" },
        { type: "widget_action", widgetId: (15 << 16) | 3, groupId: 15, childId: 3, slot: 3, itemId: 590, buttonNum: 1, option: "Deposit-All" },
        { ...buy, option: "Buy 5" },
        { ...buy, option: "Buy 1" },
        { type: "widget_action", widgetId: 301 << 16, groupId: 301, childId: 0, slot: 0, itemId: 1351, buttonNum: 1, option: "Sell 1" },
    ]);
    assert.ok((await call(client, "bank_withdraw", { player: "agent1", item: "Shrimps" })).error);

    // Admin commands run as a developer for that call only.
    dispatched.length = 0;
    await call(client, "command", { player: "agent1", text: "tele 3093 3493", ticks: 1 });
    assert.deepEqual(dispatched, [{ type: "chat", text: "::tele 3093 3493", messageType: "public" }]);
    assert.equal(commandRights.at(-1), "DEVELOPER", "the command runs as a developer");
    assert.equal(rights, "NONE", "the player's own rank is restored");

    // Rule probes report the real verdict and what it told the player.
    let verdict = (await call(client, "can_attack", { attacker: "agent1", target: { player: "agent2" } })).value;
    assert.deepEqual(verdict, { response: "CANT_ATTACK_IN_AREA", allowed: false, messages: ["You can't attack your own team in Castle Wars."] });
    verdict = (await call(client, "can_attack", { attacker: "agent1", target: { npc: 7 } })).value;
    assert.equal(verdict.allowed, true);
    assert.ok((await call(client, "can_attack", { attacker: "agent1", target: { npc: 99 } })).error);
    assert.equal((await call(client, "can_teleport", { player: "agent1", x: 3093, y: 3493 })).value.allowed, true);
    assert.equal((await call(client, "can_teleport", { player: "agent1", x: 3093, y: 3700 })).value.allowed, false);

    // Player options and spells go out as the packets a client sends.
    dispatched.length = 0;
    await call(client, "player_option", { player: "agent1", target: "agent2", option: "Attack", ticks: 0 });
    await call(client, "cast_spell", { player: "agent1", spell: "Varrock Teleport", ticks: 0 });
    await call(client, "cast_spell", { player: "agent1", spell: "varrock teleport", target: { npc: 7 }, ticks: 0 });
    assert.deepEqual(dispatched, [
        { type: "player_option", index: 2, option: 1 },
        { type: "widget_action", widgetId: (218 << 16) | 23, groupId: 218, childId: 23, buttonNum: 1, option: "Cast", itemId: 20 },
        { type: "spell_on_npc", targetIndex: 7, spellWidget: (218 << 16) | 23, spellChild: -1, spellItemId: 20 },
    ]);
    assert.ok((await call(client, "cast_spell", { player: "agent1", spell: "Not A Spell" })).error);

    // Time skips go to the plugins that keep timed state.
    const skipped = (await call(client, "advance_time", { player: "agent1", minutes: 80, ticks: 0 })).value;
    assert.deepEqual([skipped.handledBy, advanced.at(-1)], [["Farming"], ["agent:advance-time", 80 * 60_000]]);

    // What the client was told comes back once, alongside the player's area.
    player.getPacketSender().sendVarbit(5963, 1);
    player.getPacketSender().sendInterfaceDisplayState((90 << 16) | 43, true);
    const seen = (await call(client, "observe", { player: "agent1", varbits: [5963] })).value;
    assert.deepEqual(seen.area, { name: "Wilderness", plugin: "Wilderness", private: false });
    assert.deepEqual(seen.client, { varbits: { 5963: 1 }, interfaces: ["hide 90:43"] });
    assert.deepEqual(seen.varbitValues, { 5963: 1 });
    assert.equal((await call(client, "observe", { player: "agent1" })).value.client.varbits, undefined, "reported once");

    // Perf numbers come back as data, rounded to the microsecond.
    const serverPerf = (await call(client, "server_perf", { ticks: 30 })).value;
    assert.equal(serverPerf.ticks, 30);
    assert.equal(serverPerf.avgTickMs, 12.346);
    assert.equal(serverPerf.topPhases[0].name, "area");
    const pluginPerf = (await call(client, "plugin_perf", { profiling: "on" })).value;
    assert.equal(pluginPerf.profiling, true);
    assert.deepEqual([pluginPerf.plugins[0].pluginName, pluginPerf.plugins[0].totalMs], ["Wilderness", 1.235]);
    assert.equal((await call(client, "plugin_perf", { profiling: "off" })).value.profiling, false);

    // Load players log in scattered around the spot, are never saved, and number on from the
    // last one with that prefix.
    let spawned = (await call(client, "load_spawn", { count: 3, x: 3200, y: 3200, radius: 2, wanderChance: 0 })).value;
    assert.deepEqual([spawned.spawned, spawned.loadPlayers, spawned.playersOnline], [3, 3, 4]);
    spawned = (await call(client, "load_spawn", { count: 2, x: 3100, y: 3500, radius: 0, wanderChance: 0 })).value;
    assert.ok(loadOnline.has("load5"));
    assert.equal(loadOnline.get("load1").attributes.get("bot-skip-persistence"), true);
    assert.equal(loadOnline.get("load5").location.getY(), 3500);
    assert.ok(Math.abs(loadOnline.get("load1").location.getX() - 3200) <= 2);
    const statusValue = (await call(client, "load_status", {})).value;
    assert.equal(statusValue.loadPlayers, 5);
    assert.equal(Object.keys(statusValue.spots).length, 2);
    const sampled = await call(client, "perf_sample", { seconds: 5 });
    if (sampled.error) throw new Error(sampled.text);
    const sample = sampled.value;
    assert.deepEqual([sample.loadPlayers, sample.playersOnline, sample.server.ticks], [5, 6, 5000]);
    assert.equal(pluginProfiling, false, "perf_sample restores the profiling state it found");
    assert.deepEqual((await call(client, "load_despawn", {})).value, { removed: 5, loadPlayers: 0 });
    assert.equal(loadOnline.size, 0);

    await client.close();
    console.log("agent-mcp smoke passed");
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
