import { strict as assert } from "node:assert";
import { ConfigManager } from "@runelite/client/config/ConfigManager";
import {
    createEmptyTemplateChunks,
    packTemplateChunk,
    rotateChunkX,
    rotateChunkY,
} from "../common/instance/InstanceTypes";
import { ClientState } from "../game/ClientState";
import {
    isInInstance,
    toInstanceWorldPoints,
    toRealPackedPoint,
    toRealWorldPoint,
    type InstanceClientLike,
} from "../game/plugins/shortestpath/InstanceWorldPoint";
import {
    EQUIPMENT_GROUP,
    findCurrentEdgeTransport,
    INVENTORY_GROUP,
    INVENTORY_ITEMS_CHILD,
    scanFairyRings,
    SPELL_WIDGET_IDS,
    SPELLBOOK_GROUP,
    TeleportHighlightOverlay,
    type HighlightOptions,
    type HighlightWidgetManager,
    type HighlightWidgetNode,
} from "../game/plugins/shortestpath/overlay/TeleportHighlightOverlay";
import type { PathStep } from "../game/plugins/shortestpath/pathfinder/NodeGraph";
import { ShortestPathPlugin } from "../game/plugins/shortestpath/ShortestPathPlugin";
import type { Transport } from "../game/plugins/shortestpath/transport/Transport";
import { TransportItems } from "../game/plugins/shortestpath/transport/TransportItems";
import { TransportType, type TransportTypeDef } from "../game/plugins/shortestpath/transport/TransportType";
import { packWorldPoint as p, UNDEFINED } from "../game/plugins/shortestpath/WorldPointUtil";

function makeTransport(
    type: TransportTypeDef,
    opts: {
        origin?: number;
        destination?: number;
        itemIds?: number[];
        staffIds?: number[];
        displayInfo?: string | null;
    } = {},
): Transport {
    const itemRequirements =
        opts.itemIds || opts.staffIds
            ? new TransportItems([
                  {
                      branches: [
                          {
                              itemIds: opts.itemIds ?? null,
                              staffIds: opts.staffIds ?? null,
                              offhandIds: null,
                              quantity: 1,
                              unlock: null,
                          },
                      ],
                  },
              ])
            : null;
    return {
        origin: opts.origin ?? UNDEFINED,
        destination: opts.destination ?? p(3213, 3428, 0),
        type,
        skillLevels: [],
        quests: [],
        varRequirements: [],
        itemRequirements,
        duration: 1,
        displayInfo: opts.displayInfo ?? null,
        isConsumable: false,
        maxWildernessLevel: 20,
        objectInfo: null,
    };
}

type DrawCall =
    | { kind: "rect"; x: number; y: number; w: number; h: number; color: [number, number, number, number] }
    | { kind: "polyline"; points: ReadonlyArray<readonly [number, number]>; width: number; color: [number, number, number, number]; closed?: boolean };

function makeMockDrawContext() {
    const calls: DrawCall[] = [];
    const context: any = {
        renderer: {
            drawRect(x: number, y: number, w: number, h: number, color: [number, number, number, number]) {
                calls.push({ kind: "rect", x, y, w, h, color });
            },
            drawPolyline(
                points: ReadonlyArray<readonly [number, number]>,
                width: number,
                color: [number, number, number, number],
                closed?: boolean,
            ) {
                calls.push({ kind: "polyline", points, width, color, closed });
            },
        },
        fontLoader: {},
        sprite: () => undefined,
        place: () => undefined,
    };
    return { calls, context };
}

function makeWidgetManager(widgets: {
    byUid?: Record<number, HighlightWidgetNode>;
    byGroup?: Record<number, HighlightWidgetNode[]>;
    hiddenUids?: Set<number>;
}): HighlightWidgetManager {
    const byUid = new Map<number, HighlightWidgetNode>(
        Object.entries(widgets.byUid ?? {}).map(([k, v]) => [Number(k), v]),
    );
    const byGroup = new Map<number, HighlightWidgetNode[]>(
        Object.entries(widgets.byGroup ?? {}).map(([k, v]) => [Number(k), v]),
    );
    return {
        getWidgetByUid(uid: number) {
            return byUid.get(uid);
        },
        findWidget(groupId: number, fileId: number) {
            return byUid.get((groupId << 16) | fileId);
        },
        getWidgetsForGroup(groupId: number) {
            return byGroup.get(groupId) ?? [];
        },
        isEffectivelyHidden(uid: number) {
            return widgets.hiddenUids?.has(uid) ?? false;
        },
    };
}

// ------------------------------------------------------------------ 1. InstanceWorldPoint tests

function testInstanceWorldPoint(): void {
    // Non-instanced client: pass-through for both WorldPoint and packed int
    const normalClient: InstanceClientLike = {
        inInstance: false,
        instanceTemplateChunks: null,
        baseX: 3200,
        baseY: 3200,
    };
    assert.equal(isInInstance(normalClient), false);
    assert.deepEqual(toRealWorldPoint(normalClient, { x: 3222, y: 3218, plane: 0 }), {
        x: 3222,
        y: 3218,
        plane: 0,
    });
    assert.deepEqual(toRealWorldPoint(normalClient, p(3222, 3218, 1)), {
        x: 3222,
        y: 3218,
        plane: 1,
    });
    assert.equal(toRealPackedPoint(normalClient, UNDEFINED), UNDEFINED);

    // Instanced client: test all 4 chunk rotations (0, 1, 2, 3) + plane remapping
    const baseX = 1024;
    const baseY = 2048;
    const templateChunkX = 400; // world X 3200..3207
    const templateChunkY = 402; // world Y 3216..3223
    const templatePlane = 2;
    // Asymmetric offset inside the 8x8 chunk so every rotation produces a distinct tile
    const realOffsetX = 2;
    const realOffsetY = 5;
    const expectedReal = {
        x: templateChunkX * 8 + realOffsetX,
        y: templateChunkY * 8 + realOffsetY,
        plane: templatePlane,
    };

    for (const rotation of [0, 1, 2, 3] as const) {
        const chunks = createEmptyTemplateChunks();
        const sceneChunkX = 6;
        const sceneChunkY = 5;
        chunks[0][sceneChunkX][sceneChunkY] = packTemplateChunk(
            templatePlane,
            templateChunkX,
            templateChunkY,
            rotation,
        );

        const instancedClient: InstanceClientLike = {
            inInstance: true,
            instanceTemplateChunks: chunks,
            baseX,
            baseY,
        };
        assert.equal(isInInstance(instancedClient), true);

        // Place the real tile into the rotated instance chunk
        const instOffsetX = rotateChunkX(realOffsetX, realOffsetY, rotation);
        const instOffsetY = rotateChunkY(realOffsetX, realOffsetY, rotation);
        const instTile = {
            x: baseX + sceneChunkX * 8 + instOffsetX,
            y: baseY + sceneChunkY * 8 + instOffsetY,
            plane: 0,
        };

        // Object input
        assert.deepEqual(
            toRealWorldPoint(instancedClient, instTile),
            expectedReal,
            `rotation ${rotation} object input`,
        );
        // Packed int input
        assert.deepEqual(
            toRealWorldPoint(instancedClient, p(instTile.x, instTile.y, instTile.plane)),
            expectedReal,
            `rotation ${rotation} packed input`,
        );
        assert.equal(
            toRealPackedPoint(instancedClient, instTile),
            p(expectedReal.x, expectedReal.y, expectedReal.plane),
            `rotation ${rotation} packed output`,
        );
        // Round-trip back to local instance
        const mappedBack = toInstanceWorldPoints(instancedClient, expectedReal);
        assert.deepEqual(mappedBack, [instTile], `rotation ${rotation} round-trip`);
    }

    // Empty chunk (-1) and out-of-scene tile return unchanged
    const emptyChunks = createEmptyTemplateChunks();
    const emptyInstClient: InstanceClientLike = {
        inInstance: true,
        instanceTemplateChunks: emptyChunks,
        baseX,
        baseY,
    };
    const emptyTile = { x: baseX + 16, y: baseY + 16, plane: 0 };
    assert.deepEqual(toRealWorldPoint(emptyInstClient, emptyTile), emptyTile);
    const outOfSceneTile = { x: baseX + 200, y: baseY + 200, plane: 0 };
    assert.deepEqual(toRealWorldPoint(emptyInstClient, outOfSceneTile), outOfSceneTile);
}

// ------------------------------------------------------------------ 2. Current-edge & fairy-ring scan tests

function testCurrentEdgeAndFairyRingScan(): void {
    const boat = makeTransport(TransportType.BOAT, {
        displayInfo: "Pay-fare Captain",
    });
    const ringOfDueling = makeTransport(TransportType.TELEPORTATION_ITEM, {
        itemIds: [2552, 2554, 2556],
        displayInfo: "Ring of dueling (Ferox Enclave)",
    });
    const fairyRing = makeTransport(TransportType.FAIRY_RING, {
        itemIds: [772, 9084], // Dramen staff, Lunar staff
        displayInfo: "DKR",
    });
    const transports = [boat, ringOfDueling, fairyRing];

    // Walk-only path -> null
    const walkPath: PathStep[] = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3201, 3200, 0), transport: -1 },
    ];
    assert.equal(findCurrentEdgeTransport(walkPath, transports, p(3200, 3200, 0)), null);
    assert.equal(findCurrentEdgeTransport([], transports, p(3200, 3200, 0)), null);

    // [walk, boat transport, teleport item, walk, fairy ring]
    const mixedPath: PathStep[] = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3032, 3217, 0), transport: 0 }, // boat
        { packed: p(3151, 3635, 0), transport: 1 }, // ring of dueling
        { packed: p(3152, 3635, 0), transport: -1 },
        { packed: p(3129, 3496, 0), transport: 2 }, // fairy ring
    ];

    // At step 0: current edge is boat (does NOT skip ahead to ring of dueling!)
    assert.equal(findCurrentEdgeTransport(mixedPath, transports, p(3200, 3200, 0)), boat);

    // Slightly off-path (3 tiles from step 0): still matches step 0 -> boat
    assert.equal(findCurrentEdgeTransport(mixedPath, transports, p(3200, 3203, 0)), boat);

    // Right before ring of dueling (step 1): current edge is ring of dueling
    assert.equal(findCurrentEdgeTransport(mixedPath, transports, p(3032, 3217, 0)), ringOfDueling);

    // At step 2 (walk next): current edge has no transport -> null
    assert.equal(findCurrentEdgeTransport(mixedPath, transports, p(3151, 3635, 0)), null);

    // Final step: no next edge -> null
    assert.equal(findCurrentEdgeTransport(mixedPath, transports, p(3129, 3496, 0)), null);

    // Far off-path: null
    assert.equal(findCurrentEdgeTransport(mixedPath, transports, p(3500, 3500, 0)), null);

    // Fairy ring scan finds staff IDs while fairy ring is ahead, empty once passed
    assert.deepEqual([...scanFairyRings(mixedPath, transports, 0)], [772, 9084]);
    assert.deepEqual([...scanFairyRings(mixedPath, transports, 3)], [772, 9084]);
    assert.deepEqual([...scanFairyRings(mixedPath, transports, 4)], []);
}

// ------------------------------------------------------------------ 3. TeleportHighlightOverlay tests

function testTeleportHighlightOverlay(): void {
    const boat = makeTransport(TransportType.BOAT, {
        displayInfo: "Boat to Entrana",
    });
    const gamesNecklace = makeTransport(TransportType.TELEPORTATION_ITEM, {
        itemIds: [3853, 3855, 3857],
        displayInfo: "Games necklace (Burthorpe)",
    });
    const teleportBoxType: TransportTypeDef = {
        ...TransportType.TELEPORTATION_ITEM,
        name: "TELEPORTATION_BOX",
    };
    const royalSeedPodBox = makeTransport(teleportBoxType, {
        itemIds: [19564],
        displayInfo: "Royal seed pod",
    });
    const fairyRingWithStaff = makeTransport(TransportType.FAIRY_RING, {
        itemIds: [772, 9084], // Dramen / Lunar staff
        displayInfo: "BJR",
    });
    const fairyRingNoStaff = makeTransport(TransportType.FAIRY_RING, {
        displayInfo: "DKR",
    });
    const varrockSpell = makeTransport(TransportType.TELEPORTATION_SPELL, {
        itemIds: [563],
        displayInfo: "Varrock Teleport",
    });
    const spellbookSwap = makeTransport(TransportType.TELEPORTATION_SPELL, {
        displayInfo: "Spellbook Swap (Arceuus)",
    });
    const customNamedSpell = makeTransport(TransportType.TELEPORTATION_SPELL, {
        displayInfo: "Custom Test Teleport",
    });
    const transports = [
        boat,               // 0
        gamesNecklace,      // 1
        royalSeedPodBox,    // 2
        fairyRingWithStaff, // 3
        fairyRingNoStaff,   // 4
        varrockSpell,       // 5
        spellbookSwap,      // 6
        customNamedSpell,   // 7
    ];

    let options: HighlightOptions = {
        enabled: true,
        color: 0xff00ffff,
    };
    let path: PathStep[] = [];
    let playerPacked = p(3200, 3200, 0);
    let equippedItemIds: Set<number> | undefined = undefined;

    const invContainerUid = (INVENTORY_GROUP << 16) | INVENTORY_ITEMS_CHILD;
    const varrockUid = SPELL_WIDGET_IDS.get("Varrock Teleport")!;
    const swapUid = SPELL_WIDGET_IDS.get("Spellbook Swap")!;

    let equipWidgets: HighlightWidgetNode[] = [
        {
            uid: (EQUIPMENT_GROUP << 16) | 17,
            children: [
                { itemId: 3853, _absX: 620, _absY: 250, _absWidth: 36, _absHeight: 32 }, // worn games necklace
            ],
        },
    ];

    const makeMgr = () =>
        makeWidgetManager({
            byUid: {
                [invContainerUid]: {
                    uid: invContainerUid,
                    children: [
                        { itemId: 995, _absX: 560, _absY: 210, _absWidth: 36, _absHeight: 32 }, // coins
                        { itemId: 3855, _absX: 600, _absY: 210, _absWidth: 36, _absHeight: 32 }, // games necklace(7)
                        { itemId: 3853, hidden: true, _absX: 640, _absY: 210, _absWidth: 36, _absHeight: 32 }, // hidden
                        { itemId: 19564, _absX: 680, _absY: 210, _absWidth: 36, _absHeight: 32 }, // royal seed pod
                        { itemId: 772, _absX: 560, _absY: 246, _absWidth: 36, _absHeight: 32 }, // dramen staff
                    ],
                },
                [varrockUid]: {
                    uid: varrockUid,
                    _absX: 580,
                    _absY: 260,
                    _absWidth: 24,
                    _absHeight: 24,
                },
                [swapUid]: {
                    uid: swapUid,
                    _absX: 610,
                    _absY: 310,
                    _absWidth: 24,
                    _absHeight: 24,
                },
            },
            byGroup: {
                [EQUIPMENT_GROUP]: equipWidgets,
                [SPELLBOOK_GROUP]: [
                    {
                        uid: (SPELLBOOK_GROUP << 16) | 99,
                        opBase: "<col=00ff00>Custom Test Teleport</col>",
                        _absX: 650,
                        _absY: 340,
                        _absWidth: 24,
                        _absHeight: 24,
                    },
                ],
            },
        });

    let widgetManager = makeMgr();

    const overlay = new TeleportHighlightOverlay({
        getClient: () => ({ widgetManager }),
        getPath: () => path,
        getTransports: () => transports,
        getPlayerPacked: () => playerPacked,
        getOptions: () => options,
        getEquippedItemIds: () => equippedItemIds ?? new Set<number>(),
    });

    // A. [walk, boat transport, teleport item] with player at step 0 -> NO teleport highlight
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3032, 3217, 0), transport: 0 }, // boat
        { packed: p(2898, 3553, 0), transport: 1 }, // games necklace
    ];
    playerPacked = p(3200, 3200, 0);
    assert.deepEqual(overlay.resolveTargets(), [], "must not highlight teleport behind a boat");
    assert.equal(overlay.signature(), "");
    const boatDraw = makeMockDrawContext();
    assert.deepEqual(overlay.draw(boatDraw.context), []);
    assert.equal(boatDraw.calls.length, 0);

    // B. Player right before the teleport item step (step 1) -> highlights inventory + equipment in static cyan
    playerPacked = p(3032, 3217, 0);
    const sig1 = overlay.signature();
    assert.notEqual(sig1, "");
    assert.equal(overlay.signature(), sig1, "signature is static (no pulse)");
    const itemDraw = makeMockDrawContext();
    const itemRects = overlay.draw(itemDraw.context);
    assert.deepEqual(itemRects, [
        { x: 600, y: 210, w: 36, h: 32 }, // inventory games necklace
        { x: 620, y: 250, w: 36, h: 32 }, // equipment games necklace
    ]);
    const itemFill = itemDraw.calls.find((c) => c.kind === "rect");
    const itemStroke = itemDraw.calls.find((c) => c.kind === "polyline");
    assert.ok(itemFill && itemFill.kind === "rect");
    assert.ok(itemStroke && itemStroke.kind === "polyline");
    assert.deepEqual(itemStroke.color, [0, 1, 1, 1], "static cyan stroke");
    assert.deepEqual(itemFill.color, [0, 1, 1, 0.25], "static cyan subtle fill");

    // C. TELEPORTATION_BOX transport on current edge -> highlights its item
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(2465, 3495, 0), transport: 2 }, // TELEPORTATION_BOX
    ];
    playerPacked = p(3200, 3200, 0);
    assert.deepEqual(overlay.resolveTargets(), [
        { x: 680, y: 210, w: 36, h: 32 }, // royal seed pod in inventory
    ]);

    // D. Fairy ring ahead on path: Dramen staff in inventory (not worn) -> highlighted in inventory
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3201, 3200, 0), transport: -1 },
        { packed: p(2650, 4730, 0), transport: 3 }, // fairy ring with Dramen/Lunar staff req
    ];
    playerPacked = p(3200, 3200, 0);
    assert.deepEqual(overlay.resolveTargets(), [
        { x: 560, y: 246, w: 36, h: 32 }, // Dramen staff in inventory
    ]);

    // D2. When Dramen staff IS worn in equipment group 387 -> NOT highlighted in inventory or equipment
    equipWidgets = [
        {
            uid: (EQUIPMENT_GROUP << 16) | 18,
            children: [
                { itemId: 772, _absX: 600, _absY: 280, _absWidth: 36, _absHeight: 32 }, // worn Dramen staff
            ],
        },
    ];
    widgetManager = makeMgr();
    assert.deepEqual(overlay.resolveTargets(), [], "worn Dramen staff suppresses inventory highlight");

    // D3. When equipment tab has no staff widget, but getEquippedItemIds reports 772 -> NOT highlighted
    equipWidgets = [];
    widgetManager = makeMgr();
    equippedItemIds = new Set([772]);
    assert.deepEqual(overlay.resolveTargets(), [], "getEquippedItemIds suppresses fairy ring staff highlight");
    equippedItemIds = undefined;

    // D4. Staff-free fairy ring (e.g. Lumbridge Elite / POH) -> no highlight
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3129, 3496, 0), transport: 4 },
    ];
    assert.deepEqual(overlay.resolveTargets(), []);

    // E. Spellbook highlight on current edge: Varrock Teleport
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3213, 3428, 0), transport: 5 }, // Varrock Teleport
    ];
    playerPacked = p(3200, 3200, 0);
    const spellDraw = makeMockDrawContext();
    assert.deepEqual(overlay.draw(spellDraw.context), [
        { x: 580, y: 260, w: 24, h: 24 },
    ]);

    // E2. Spellbook Swap ("Spellbook Swap (Arceuus)" -> maps to Spellbook Swap widget)
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3213, 3428, 0), transport: 6 },
    ];
    assert.deepEqual(overlay.resolveTargets(), [{ x: 610, y: 310, w: 24, h: 24 }]);

    // E3. Spellbook fallback matching by opBase tag-stripped name
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3213, 3428, 0), transport: 7 },
    ];
    assert.deepEqual(overlay.resolveTargets(), [{ x: 650, y: 340, w: 24, h: 24 }]);

    // F. Disabled -> draws nothing and signature is empty
    options = { enabled: false, color: 0xff00ffff };
    assert.equal(overlay.signature(), "");
    const disabledDraw = makeMockDrawContext();
    assert.deepEqual(overlay.draw(disabledDraw.context), []);
    assert.equal(disabledDraw.calls.length, 0);

    // G. Walk-only path -> draws nothing and signature is empty
    options = { enabled: true, color: 0xff00ffff };
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3201, 3200, 0), transport: -1 },
    ];
    assert.equal(overlay.signature(), "");
    const walkDraw = makeMockDrawContext();
    assert.deepEqual(overlay.draw(walkDraw.context), []);
    assert.equal(walkDraw.calls.length, 0);
}

// ------------------------------------------------------------------ 4. Plugin-level colour test

async function testPluginWidgetHighlightColor(): Promise<void> {
    ClientState.baseX = 3168;
    ClientState.baseY = 3168;
    ClientState.inInstance = false;
    ClientState.instanceTemplateChunks = null;

    const invContainerUid = (INVENTORY_GROUP << 16) | INVENTORY_ITEMS_CHILD;
    const widgetManager = makeWidgetManager({
        byUid: {
            [invContainerUid]: {
                uid: invContainerUid,
                children: [
                    { itemId: 3855, _absX: 600, _absY: 210, _absWidth: 36, _absHeight: 32 },
                ],
            },
        },
    });
    const client: any = {
        gameState: 30,
        controlledPlayerServerId: 1,
        playerEcs: {
            getIndexForServerId: () => 0,
            getX: () => 3200 * 128 + 64,
            getY: () => 3200 * 128 + 64,
            getLevel: () => 0,
        },
        widgetManager: {
            ...widgetManager,
            interfaceClosedListeners: new Set(),
        },
        varManager: {
            varpChangeListeners: new Set(),
            getVarbit: () => 0,
        },
        bankInventory: {
            subscribe: () => () => {},
        },
    };

    const configManager = new ConfigManager();
    const plugin = new ShortestPathPlugin(client, {
        configManager,
        readText: async () => "",
        backend: {
            ready: Promise.resolve(),
            search: () => () => {},
            dispose: () => {},
        },
    });
    await plugin.start();

    const gamesNecklace = makeTransport(TransportType.TELEPORTATION_ITEM, {
        itemIds: [3855],
        displayInfo: "Games necklace (Burthorpe)",
    });
    plugin.transports = [gamesNecklace];
    plugin.activeSearch = {
        start: p(3200, 3200, 0),
        targets: [p(2898, 3553, 0)],
        path: [
            { packed: p(3200, 3200, 0), transport: -1 },
            { packed: p(2898, 3553, 0), transport: 0 },
        ],
        result: null,
        cancel: () => {},
    };

    const highlightOverlay = plugin
        .widgetOverlays()
        .find((o): o is TeleportHighlightOverlay => o instanceof TeleportHighlightOverlay);
    assert.ok(highlightOverlay, "ShortestPathPlugin should register TeleportHighlightOverlay");

    const drawCtx = makeMockDrawContext();
    const drawn = highlightOverlay.draw(drawCtx.context);
    assert.deepEqual(drawn, [{ x: 600, y: 210, w: 36, h: 32 }]);

    const stroke = drawCtx.calls.find((c) => c.kind === "polyline");
    assert.ok(stroke && stroke.kind === "polyline", "expected polyline outline draw call");
    assert.deepEqual(
        stroke.color,
        [0, 1, 1, 1],
        `expected colourBankPickupHighlight cyan [0,1,1,1] (not red colourPath), got [${stroke.color.join(",")}]`,
    );

    await plugin.stop();
}

async function main(): Promise<void> {
    testInstanceWorldPoint();
    testCurrentEdgeAndFairyRingScan();
    testTeleportHighlightOverlay();
    await testPluginWidgetHighlightColor();
    console.log("PASS: shortest-path-highlights.test.ts");
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
