import assert from "assert";
import { EquipmentSlot, withActionSeqHandItems, withPosedSeqHandItems, withSeqHandItems } from "../rs/config/player/Equipment";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { CustomItemRegistry } from "../custom/items/CustomItemRegistry";

const app = new PlayerAppearance(0, [0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6]);

// No held items: the same appearance, so its cache key and base model are reused.
assert.strictEqual(withSeqHandItems(app, { leftHandItem: -1, rightHandItem: -1 }), app);
assert.strictEqual(withSeqHandItems(app, undefined), app);

// Net fishing holds the small net (303) in the weapon hand; the cache stores ids offset by 512.
const netting = withSeqHandItems(app, { leftHandItem: -1, rightHandItem: 303 + 512 });
assert.strictEqual(netting.equip[EquipmentSlot.WEAPON], 303);
assert.strictEqual(netting.equip[EquipmentSlot.SHIELD], -1);
assert.notStrictEqual(netting.getCacheKey(), app.getCacheKey());
assert.strictEqual(app.equip[EquipmentSlot.WEAPON], -1, "the player's own appearance is untouched");

// Ids past 1024 (a dragon harpoon) only lose the one offset.
assert.strictEqual(withSeqHandItems(app, { leftHandItem: 21028 + 512, rightHandItem: -1 }).equip[EquipmentSlot.SHIELD], 21028);

// 0 empties a hand: carpet_sit_down puts the weapon and shield away.
const armed = new PlayerAppearance(0, [0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6], (() => { const e = new Array(14).fill(-1); e[EquipmentSlot.WEAPON] = 4151; e[EquipmentSlot.SHIELD] = 1201; return e; })());
const seated = withSeqHandItems(armed, { leftHandItem: 0, rightHandItem: 0 });
assert.strictEqual(seated.equip[EquipmentSlot.WEAPON], -1);
assert.strictEqual(seated.equip[EquipmentSlot.SHIELD], -1);

// Native Actor.dp() supplies a sequence to PlayerComposition only once its start delay is zero.
const handOverrides = { leftHandItem: 0, rightHandItem: 0 };
assert.strictEqual(withActionSeqHandItems(armed, handOverrides, 749, 30), armed);
assert.strictEqual(withActionSeqHandItems(armed, handOverrides, 749, 1), armed);
const squeezing = withActionSeqHandItems(armed, handOverrides, 749, 0);
assert.strictEqual(squeezing.equip[EquipmentSlot.WEAPON], -1);
assert.strictEqual(squeezing.equip[EquipmentSlot.SHIELD], -1);
assert.strictEqual(withActionSeqHandItems(armed, handOverrides, -1), armed);
assert.strictEqual(withActionSeqHandItems(armed, handOverrides, 749, 0, true), armed);

// An NPC-transformed player draws the NPC, not held items.
const transformed = new PlayerAppearance(0, [0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6], undefined, undefined, 172);
assert.strictEqual(withSeqHandItems(transformed, { leftHandItem: -1, rightHandItem: 815 }), transformed);

// Clan motif retextures stay on items the sequence does not replace.
const motifEquip = new Array(14).fill(-1);
motifEquip[EquipmentSlot.CAPE] = 25712;
motifEquip[EquipmentSlot.WEAPON] = 25721;
const motif = new PlayerAppearance(0, [0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6], motifEquip);
motif.colorTextureOverrides[EquipmentSlot.CAPE] = { colors: null, textures: [66, 88] };
motif.colorTextureOverrides[EquipmentSlot.WEAPON] = { colors: null, textures: [66, 65] };
const fishing = withSeqHandItems(motif, { leftHandItem: -1, rightHandItem: 303 + 512 });
assert.deepEqual(fishing.colorTextureOverrides[EquipmentSlot.CAPE]?.textures, [66, 88], "the cloak keeps its motif");
assert.equal(fishing.colorTextureOverrides[EquipmentSlot.WEAPON], undefined, "a held tool does not take the vexillum textures");
assert.deepEqual(motif.colorTextureOverrides[EquipmentSlot.WEAPON]?.textures, [66, 65], "the player's own appearance is untouched");
const emptied = withSeqHandItems(motif, { leftHandItem: 0, rightHandItem: 0 });
assert.equal(emptied.colorTextureOverrides[EquipmentSlot.WEAPON], undefined, "an emptied weapon slot drops the vexillum textures");
assert.deepEqual(emptied.colorTextureOverrides[EquipmentSlot.CAPE]?.textures, [66, 88]);

// Authored combat movements borrow a pose, while keeping each custom item's worn model.
// The sequence still hides the other hand and can supply tools for unrelated actions.
for (const [id, animation] of [[60050, 9171], [60051, 7644]]) {
    CustomItemRegistry.register({ id, objType: { name: "Authored weapon" }, retainWornModelForAnimations: [animation] });
    const equip = armed.equip.slice();
    equip[EquipmentSlot.WEAPON] = id;
    const custom = new PlayerAppearance(0, app.colors, app.kits, equip);
    const replacement = { leftHandItem: 0, rightHandItem: 26233 + 512 };
    const attacking = withActionSeqHandItems(custom, replacement, animation);
    assert.equal(attacking.equip[EquipmentSlot.WEAPON], id, "a borrowed combat pose must keep the custom weapon");
    assert.equal(attacking.equip[EquipmentSlot.SHIELD], -1, "native hand hiding still applies");
    assert.equal(custom.equip[EquipmentSlot.SHIELD], 1201, "the base appearance remains unchanged");
    assert.equal(withActionSeqHandItems(custom, replacement, animation, 1), custom);
    assert.equal(withActionSeqHandItems(custom, replacement, animation, 0, true), custom);
    assert.equal(withActionSeqHandItems(custom, { leftHandItem: -1, rightHandItem: 815 }, 621).equip[EquipmentSlot.WEAPON], 303,
        "unrelated fishing animations still supply the tool");
    assert.equal(withActionSeqHandItems(custom, handOverrides, animation).equip[EquipmentSlot.WEAPON], -1,
        "an explicit empty hand still hides the custom weapon");
    assert.equal(withActionSeqHandItems(armed, replacement, animation).equip[EquipmentSlot.WEAPON], 26233,
        "native weapons keep native substitutions");
    CustomItemRegistry.clear();
    assert.equal(withActionSeqHandItems(custom, replacement, animation).equip[EquipmentSlot.WEAPON], 26233,
        "changing worlds clears the preservation policy");
}
CustomItemRegistry.register({ id: 60052, objType: { name: "Authored shield" }, retainWornModelForAnimations: [7644] });
const shieldEquip = armed.equip.slice();
shieldEquip[EquipmentSlot.SHIELD] = 60052;
const shieldAppearance = new PlayerAppearance(0, app.colors, app.kits, shieldEquip);
const shieldAttack = withActionSeqHandItems(shieldAppearance, { leftHandItem: 1201 + 512, rightHandItem: 26233 + 512 }, 7644);
assert.equal(shieldAttack.equip[EquipmentSlot.SHIELD], 60052);
assert.equal(shieldAttack.equip[EquipmentSlot.WEAPON], 26233, "the shield's policy cannot change the weapon's policy");
CustomItemRegistry.clear();

// chair_sit_ready_rocking_chair3 (4079) and ordinary chair_sit_ready_chair3 (4077) hold item 8800
// and empty the shield hand. The cache stores that item id offset by 512.
const rockingReady = { leftHandItem: 0, rightHandItem: 8800 + 512 };
const parlourReady = { leftHandItem: 0, rightHandItem: 8800 + 512 };
const rockingHeld = withSeqHandItems(armed, rockingReady, 4079);
assert.equal(rockingHeld.equip[EquipmentSlot.WEAPON], 8800);
assert.equal(rockingHeld.equip[EquipmentSlot.SHIELD], -1);

const standReady = { leftHandItem: -1, rightHandItem: -1 };
const idleRock = withPosedSeqHandItems(armed, undefined, -1, 0, false, rockingReady, 4079);
assert.equal(idleRock.equip[EquipmentSlot.WEAPON], 8800, "an inactive action still uses the idle ready pose's chair");
assert.equal(idleRock.equip[EquipmentSlot.SHIELD], -1);
const idleParlour = withPosedSeqHandItems(armed, undefined, -1, 0, false, parlourReady, 4077);
assert.equal(idleParlour.equip[EquipmentSlot.WEAPON], 8800, "an ordinary parlour ready pose holds the same chair item");
assert.equal(idleParlour.equip[EquipmentSlot.SHIELD], -1);
assert.equal(armed.equip[EquipmentSlot.WEAPON], 4151, "the worn appearance stays unchanged");

const activeReady = withPosedSeqHandItems(armed, rockingReady, 4079, 0, false, standReady, 808);
assert.equal(activeReady.equip[EquipmentSlot.WEAPON], 8800, "an active ready action still supplies its own held chair");
assert.equal(activeReady.equip[EquipmentSlot.SHIELD], -1);

const delayedReady = withPosedSeqHandItems(armed, rockingReady, 4079, 17, false, standReady, 808);
assert.strictEqual(delayedReady, armed, "a ready action still waiting on its start delay does not replace the hands");
assert.strictEqual(withPosedSeqHandItems(armed, rockingReady, 4079, 0, true, rockingReady, 4079), armed,
    "a forced idle override does not apply action or idle hand items");
assert.strictEqual(withPosedSeqHandItems(armed, undefined, -1, 0, false, standReady, 808), armed,
    "human_ready leaves a hand alone when the sequence stores -1");

// Walking the Barbarian Outpost log uses movement sequence 762, whose hand fields are both 0.
// A whip and dragon defender must stay equipped when no action is active.
const armedWalk = new PlayerAppearance(0, [0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6], (() => {
    const e = new Array(14).fill(-1);
    e[EquipmentSlot.WEAPON] = 4151;
    e[EquipmentSlot.SHIELD] = 12954;
    return e;
})());
const walkHands = { leftHandItem: 0, rightHandItem: 0 };
const walking = withPosedSeqHandItems(armedWalk, undefined, -1, 0, false, walkHands, 762);
assert.strictEqual(walking, armedWalk, "movement sequence 762 leaves worn hands alone");
assert.equal(walking.equip[EquipmentSlot.WEAPON], 4151, "walking keeps the worn whip");
assert.equal(walking.equip[EquipmentSlot.SHIELD], 12954, "walking keeps the worn dragon defender");

// anma_human_ready_sack holds the undead chicken, but it is not a seated ready pose.
assert.strictEqual(
    withPosedSeqHandItems(armed, undefined, -1, 0, false, { leftHandItem: -1, rightHandItem: 10487 + 512 }, 5363),
    armed,
    "a standing idle pose does not replace the worn hands",
);

console.log("seq-hand-items ok");
