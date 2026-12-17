import assert from "node:assert/strict";

import { GearVisualRegistry } from "../custom/items/GearVisualRegistry";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";

/**
 * getCacheKey runs for every player on every frame, from several renderer paths, so it keeps its
 * last key with everything the key was built from. An appearance is changed in place (equipment,
 * kits, colours, overrides, transformations), so a kept key must never outlive a change: after any
 * change it must equal the key a fresh appearance in the same state builds, and it must come back
 * when the change is undone.
 */
const make = () => {
    const app = new PlayerAppearance(0, [1, 2, 3, 4, 5], [10, 11, 12, 13, 14, 15, 16]);
    app.equip[3] = 1277;
    return app;
};

/** A fresh appearance with the same state, so its key is built, never kept. */
const rebuilt = (app: PlayerAppearance): string => {
    const copy = new PlayerAppearance(app.gender, [...app.colors], [...app.kits], [...app.equip],
        app.headIcons, app.npcTransformationId, app.firstPersonArmsOnly, app.visualClockKey);
    app.colorTextureOverrides.forEach((override, slot) => { copy.colorTextureOverrides[slot] = override; });
    for (const [slot, item] of app.compositionItems) copy.compositionItems.set(slot, item);
    return copy.getCacheKey();
};

const changes: [string, (app: PlayerAppearance) => () => void][] = [
    ["gender", (app) => { app.gender = 1; return () => { app.gender = 0; }; }],
    ["a kit", (app) => { app.kits[2] = 99; return () => { app.kits[2] = 12; }; }],
    ["a colour", (app) => { app.colors[4] = 6; return () => { app.colors[4] = 5; }; }],
    ["held equipment", (app) => { app.equip[3] = 1278; return () => { app.equip[3] = 1277; }; }],
    // Slots 12 and 13 are outside the hash; only the equipment part of the key sees them.
    ["equipment slot 12", (app) => { app.equip[12] = 4151; return () => { app.equip[12] = -1; }; }],
    ["equipment slot 13", (app) => { app.equip[13] = 11840; return () => { app.equip[13] = -1; }; }],
    ["a shorter equipment list", (app) => {
        const equip = app.equip;
        app.equip = equip.slice(0, 12);
        return () => { app.equip = equip; };
    }],
    ["an NPC transformation", (app) => { app.npcTransformationId = 5; return () => { app.npcTransformationId = -1; }; }],
    ["first-person arms", (app) => { app.firstPersonArmsOnly = true; return () => { app.firstPersonArmsOnly = false; }; }],
    ["a recolour override", (app) => {
        app.colorTextureOverrides[4] = { colors: [1, 2], textures: null };
        return () => { app.colorTextureOverrides.length = 0; };
    }],
    ["a recolour inside an override", (app) => {
        const override = { colors: [1, 2], textures: null };
        app.colorTextureOverrides[4] = override;
        app.getCacheKey();
        override.colors[1] = 3;
        return () => { app.colorTextureOverrides.length = 0; };
    }],
    ["a composition item", (app) => { app.compositionItems.set(1, 4151); return () => { app.compositionItems.clear(); }; }],
];

const app = make();
const original = app.getCacheKey();
assert.equal(original, rebuilt(app));
for (const [what, change] of changes) {
    assert.equal(app.getCacheKey(), original, `before ${what}`);
    const undo = change(app);
    const changed = app.getCacheKey();
    assert.notEqual(changed, original, `${what} changes the kept key`);
    assert.equal(changed, rebuilt(app), `${what}: the kept key is the one a fresh build gives`);
    assert.equal(app.getCacheKey(), changed, `${what}: and it is kept`);
    undo();
    assert.equal(app.getCacheKey(), original, `undoing ${what} brings the key back`);
}

// The gear visuals part of the key changes on its own (a new registration, an animated frame):
// the kept key follows it while everything else stays the same.
{
    const gear = make();
    const plain = gear.getCacheKey();
    const realKey = GearVisualRegistry.appearanceKey;
    let gearKey = "~gear1.10";
    GearVisualRegistry.appearanceKey = () => gearKey;
    try {
        assert.equal(gear.getCacheKey(), plain + "~gear1.10");
        gearKey = "~gear1.11";
        assert.equal(gear.getCacheKey(), plain + "~gear1.11", "the next animated frame changes the key");
        gear.npcTransformationId = 7;
        assert.ok(!gear.getCacheKey().includes("~gear"), "a transformed player has no gear visuals");
    } finally {
        GearVisualRegistry.appearanceKey = realKey;
    }
}

// With nothing registered the gear key is empty, for any equipment.
assert.equal(GearVisualRegistry.appearanceKey([1277, -1, 4151], {}), "");

// A kept key is returned without building the string again.
{
    const kept = make();
    const proto = PlayerAppearance.prototype as any;
    const build = proto.buildCacheKey;
    let builds = 0;
    proto.buildCacheKey = function (...args: unknown[]) { builds++; return build.apply(this, args); };
    try {
        for (let frame = 0; frame < 100; frame++) kept.getCacheKey();
        assert.equal(builds, 1, "one build for an unchanged appearance");
        kept.equip[5] = 1540;
        kept.getCacheKey();
        assert.equal(builds, 2, "and one more after a change");
    } finally {
        proto.buildCacheKey = build;
    }
}

console.log("Appearance keys are kept until anything they are built from changes");
