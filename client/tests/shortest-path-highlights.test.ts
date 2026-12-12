import { strict as assert } from "node:assert";
import {
    createEmptyTemplateChunks,
    packTemplateChunk,
    rotateChunkX,
    rotateChunkY,
} from "../common/instance/InstanceTypes";
import {
    isInInstance,
    toInstanceWorldPoints,
    toRealPackedPoint,
    toRealWorldPoint,
    type InstanceClientLike,
} from "../game/plugins/shortestpath/InstanceWorldPoint";
import {
    BANK_GROUP,
    BANK_ITEMS_CHILD,
    computePulseAlpha,
    EQUIPMENT_GROUP,
    findNextTeleportTransport,
    INVENTORY_GROUP,
    INVENTORY_ITEMS_CHILD,
    SPELL_WIDGET_IDS,
    SPELLBOOK_GROUP,
    TeleportHighlightOverlay,
    type HighlightOptions,
    type HighlightWidgetManager,
    type HighlightWidgetNode,
} from "../game/plugins/shortestpath/overlay/TeleportHighlightOverlay";
import type { PathStep } from "../game/plugins/shortestpath/pathfinder/NodeGraph";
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

// ------------------------------------------------------------------ 2. findNextTeleportTransport tests

function testFindNextTeleportTransport(): void {
    const agilityShortcut = makeTransport(TransportType.AGILITY_SHORTCUT, {
        displayInfo: "Climb-over Crumbling wall",
    });
    const ringOfDueling = makeTransport(TransportType.TELEPORTATION_ITEM, {
        itemIds: [2552, 2554, 2556],
        displayInfo: "Ring of dueling (Ferox Enclave)",
    });
    const varrockSpell = makeTransport(TransportType.TELEPORTATION_SPELL, {
        itemIds: [563],
        displayInfo: "Varrock Teleport",
    });
    const transports = [agilityShortcut, ringOfDueling, varrockSpell];

    // Walk-only path -> null
    const walkPath: PathStep[] = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3201, 3200, 0), transport: -1 },
        { packed: p(3202, 3200, 0), transport: -1 },
    ];
    assert.equal(findNextTeleportTransport(walkPath, transports, p(3200, 3200, 0)), null);
    assert.equal(findNextTeleportTransport([], transports, p(3200, 3200, 0)), null);

    // Mixed path: walk -> agility shortcut -> walk -> ring of dueling -> walk -> varrock spell
    const mixedPath: PathStep[] = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3202, 3200, 0), transport: 0 }, // agility shortcut (not a teleport)
        { packed: p(3203, 3200, 0), transport: -1 },
        { packed: p(3151, 3635, 0), transport: 1 }, // ring of dueling
        { packed: p(3152, 3635, 0), transport: -1 },
        { packed: p(3213, 3428, 0), transport: 2 }, // varrock spell
    ];

    // At start: skips agility shortcut, returns ring of dueling
    assert.equal(findNextTeleportTransport(mixedPath, transports, p(3200, 3200, 0)), ringOfDueling);

    // Slightly off-path (3 tiles away from start): still finds ring of dueling
    assert.equal(findNextTeleportTransport(mixedPath, transports, p(3200, 3203, 0)), ringOfDueling);

    // Just before ring of dueling: returns ring of dueling
    assert.equal(findNextTeleportTransport(mixedPath, transports, p(3203, 3200, 0)), ringOfDueling);

    // Already landed at ring of dueling destination (index 3): ignores passed teleport, returns varrock spell
    assert.equal(findNextTeleportTransport(mixedPath, transports, p(3151, 3635, 0)), varrockSpell);

    // Already landed at varrock spell destination (final step): returns null
    assert.equal(findNextTeleportTransport(mixedPath, transports, p(3213, 3428, 0)), null);

    // Far off-path (100 tiles away): returns null
    assert.equal(findNextTeleportTransport(mixedPath, transports, p(3500, 3500, 0)), null);
}

// ------------------------------------------------------------------ 3. TeleportHighlightOverlay tests

function testTeleportHighlightOverlay(): void {
    const gamesNecklace = makeTransport(TransportType.TELEPORTATION_ITEM, {
        itemIds: [3853, 3855, 3857],
        displayInfo: "Games necklace (Burthorpe)",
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
    const transports = [gamesNecklace, varrockSpell, spellbookSwap, customNamedSpell];

    let nowMs = 0;
    let options: HighlightOptions = {
        enabled: true,
        color: 0xff00ffff,
        pulse: true,
        pulsePeriodMs: 1200,
    };
    let path: PathStep[] = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(2898, 3553, 0), transport: 0 }, // games necklace
    ];
    let playerPacked = p(3200, 3200, 0);

    const invContainerUid = (INVENTORY_GROUP << 16) | INVENTORY_ITEMS_CHILD;
    const bankContainerUid = (BANK_GROUP << 16) | BANK_ITEMS_CHILD;
    const varrockUid = SPELL_WIDGET_IDS.get("Varrock Teleport")!;
    const swapUid = SPELL_WIDGET_IDS.get("Spellbook Swap")!;

    let widgetManager = makeWidgetManager({
        byUid: {
            [invContainerUid]: {
                uid: invContainerUid,
                children: [
                    { itemId: 995, _absX: 560, _absY: 210, _absWidth: 36, _absHeight: 32 }, // coins (non-match)
                    { itemId: 3855, _absX: 600, _absY: 210, _absWidth: 36, _absHeight: 32 }, // games necklace(7) MATCH
                    { itemId: 3853, hidden: true, _absX: 640, _absY: 210, _absWidth: 36, _absHeight: 32 }, // hidden (skip)
                ],
            },
            [bankContainerUid]: {
                uid: bankContainerUid,
                _absX: 50,
                _absY: 80,
                _absWidth: 400,
                _absHeight: 200,
                children: [
                    { itemId: 3857, _absX: 70, _absY: 100, _absWidth: 36, _absHeight: 32 }, // visible bank MATCH
                    { itemId: 3857, _absX: 70, _absY: 400, _absWidth: 36, _absHeight: 32 }, // scrolled out of clip (skip)
                    { itemId: 563, _absX: 110, _absY: 100, _absWidth: 36, _absHeight: 32 }, // law rune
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
            [EQUIPMENT_GROUP]: [
                {
                    uid: (EQUIPMENT_GROUP << 16) | 17,
                    children: [
                        { itemId: 3853, _absX: 620, _absY: 250, _absWidth: 36, _absHeight: 32 }, // worn games necklace MATCH
                    ],
                },
            ],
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

    const overlay = new TeleportHighlightOverlay({
        getClient: () => ({ widgetManager }),
        getPath: () => path,
        getTransports: () => transports,
        getPlayerPacked: () => playerPacked,
        getOptions: () => options,
        now: () => nowMs,
    });

    // A. Inventory + Equipment + Bank highlight for item teleport, with pulse animation
    nowMs = 300; // sin(pi/2) = 1 -> peak alpha = 1.0
    const peakSig = overlay.signature();
    assert.notEqual(peakSig, "");
    const peakDraw = makeMockDrawContext();
    const peakRects = overlay.draw(peakDraw.context);
    assert.deepEqual(peakRects, [
        { x: 600, y: 210, w: 36, h: 32 }, // inventory slot
        { x: 620, y: 250, w: 36, h: 32 }, // equipment slot
        { x: 70, y: 100, w: 36, h: 32 }, // visible bank slot (scrolled-out slot skipped)
    ]);
    const peakStroke = peakDraw.calls.find((c) => c.kind === "polyline");
    assert.ok(peakStroke && peakStroke.kind === "polyline");
    assert.ok(Math.abs(peakStroke.color[3] - 1.0) < 1e-6, `expected peak alpha 1.0, got ${peakStroke.color[3]}`);

    // Advance half a period to trough: sin(3*pi/2) = -1 -> alpha = 0.35
    nowMs = 900;
    const troughSig = overlay.signature();
    assert.notEqual(troughSig, peakSig, "pulse should update signature over time");
    const troughDraw = makeMockDrawContext();
    overlay.draw(troughDraw.context);
    const troughStroke = troughDraw.calls.find((c) => c.kind === "polyline");
    assert.ok(troughStroke && troughStroke.kind === "polyline");
    assert.ok(
        Math.abs(troughStroke.color[3] - 0.35) < 1e-6,
        `expected trough alpha 0.35, got ${troughStroke.color[3]}`,
    );
    assert.ok(troughStroke.color[3] < peakStroke.color[3], "alpha must oscillate");

    // Pulse disabled -> constant alpha across time
    options = { ...options, pulse: false };
    assert.equal(computePulseAlpha(900, 1, false), 1);
    const staticDraw = makeMockDrawContext();
    overlay.draw(staticDraw.context);
    const staticStroke = staticDraw.calls.find((c) => c.kind === "polyline");
    assert.ok(staticStroke && staticStroke.kind === "polyline");
    assert.equal(staticStroke.color[3], 1);

    // B. Spellbook highlight by exact SPELL_WIDGET_IDS (Varrock Teleport) + rune in bank
    options = { enabled: true, color: 0xff00ff00, pulse: true, pulsePeriodMs: 1200 };
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3213, 3428, 0), transport: 1 }, // Varrock Teleport
    ];
    nowMs = 300;
    options = { enabled: true, color: 0xffff0000, bankColor: 0xff00ffff, pulse: false };
    const spellDraw = makeMockDrawContext();
    const spellRects = overlay.draw(spellDraw.context);
    assert.deepEqual(spellRects, [
        { x: 580, y: 260, w: 24, h: 24 }, // Varrock Teleport widget
        { x: 110, y: 100, w: 36, h: 32 }, // Law rune in open bank
    ]);
    // Spell uses `color` (red), bank rune uses `bankColor` (cyan)
    const rectCalls = spellDraw.calls.filter((c) => c.kind === "rect");
    assert.equal(rectCalls[0].color[0], 1, "spell highlight uses primary red channel");
    assert.equal(rectCalls[0].color[2], 0, "spell highlight has 0 blue channel");
    assert.equal(rectCalls[1].color[0], 0, "bank highlight uses bankColor 0 red channel");
    assert.equal(rectCalls[1].color[1], 1, "bank highlight uses bankColor green channel");
    assert.equal(rectCalls[1].color[2], 1, "bank highlight uses bankColor blue channel");

    // C. Spellbook Swap ("Spellbook Swap (Arceuus)" -> maps to Spellbook Swap widget)
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3213, 3428, 0), transport: 2 },
    ];
    assert.deepEqual(overlay.resolveTargets(), [{ x: 610, y: 310, w: 24, h: 24 }]);

    // D. Spellbook fallback matching by opBase tag-stripped name
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3213, 3428, 0), transport: 3 },
    ];
    assert.deepEqual(overlay.resolveTargets(), [{ x: 650, y: 340, w: 24, h: 24 }]);

    // E. Disabled -> draws nothing and signature is empty
    options = { enabled: false, color: 0xff00ff00, pulse: true };
    assert.equal(overlay.signature(), "");
    const disabledDraw = makeMockDrawContext();
    assert.deepEqual(overlay.draw(disabledDraw.context), []);
    assert.equal(disabledDraw.calls.length, 0);

    // F. Walk-only path (no upcoming teleport) -> draws nothing and signature is empty
    options = { enabled: true, color: 0xff00ff00, pulse: true };
    path = [
        { packed: p(3200, 3200, 0), transport: -1 },
        { packed: p(3201, 3200, 0), transport: -1 },
    ];
    assert.equal(overlay.signature(), "");
    const walkDraw = makeMockDrawContext();
    assert.deepEqual(overlay.draw(walkDraw.context), []);
    assert.equal(walkDraw.calls.length, 0);
}

testInstanceWorldPoint();
testFindNextTeleportTransport();
testTeleportHighlightOverlay();
console.log("PASS: shortest-path-highlights.test.ts");
