import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

import { encodePlayerAppearance } from "../../server/src/main/typescript/elvarg/net/protocol/ClientProtocol";
import { ClientState } from "../game/ClientState";
import { decodeAppearanceBinary } from "../game/sync/AppearanceDecoder";
import { PlayerSyncManager } from "../game/sync/PlayerSyncManager";
import { buildPlayerActionEntries } from "../render/render/interact/playerMenu";
import { CacheSystem } from "../rs/cache/CacheSystem";
import { getCacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import { PlayerAppearance } from "../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../rs/config/player/PlayerModelLoader";
import { loadCache, loadCacheInfos, loadCacheList } from "../scripts/cache/load-util";

// Clan Wars dresses each side in a cape worn in the beard's place: it is that beard, so nobody looks different, and its
// team takes Attack off a teammate's left click (update of 24 July 2014).
const { beardOf } = require("../../server/plugins/minigames/clanwars/Capes.ClanWars");
const cacheInfo = loadCacheList(loadCacheInfos()).latest;
const factory = getCacheLoaderFactory(cacheInfo, CacheSystem.fromFiles(cacheInfo, loadCache(cacheInfo).files));
const idks = factory.getIdkTypeLoader(), objs = factory.getObjTypeLoader(), models = factory.getModelLoader();
const loader = new PlayerModelLoader(idks, objs, models, factory.getTextureLoader());

const PLAIN_CAPE = 12659, CAPES_PER_SIDE = 16, RUNE_FULL_HELM = 1163, TEAM_CAPE = 4315;
const BEARDS = ["", "goaty", "long", "medium", "moustache", "none", "short", "short2", "split",
    "handlebar", "mutton", "muttonfull", "moustache4", "waxed", "dali", "vizier"];
const capeOf = (side: number, beard: string) => PLAIN_CAPE + side * CAPES_PER_SIDE + BEARDS.indexOf(beard);

// Every beard of both body types has a cape that is the same model.
const beards: Array<{ kit: number; female: boolean }> = [];
for (let kit = 0; kit < idks.getCount(); kit++) {
    const part = idks.load(kit)?.bodyPartyId;
    if (part === 1 || part === 8) beards.push({ kit, female: part === 8 });
}
assert.equal(beards.length, 31);
for (const { kit, female } of beards) {
    for (const side of [0, 1]) {
        const cape: any = objs.load(capeOf(side, beardOf(kit)));
        assert.equal(cape.name, "Clan wars cape");
        assert.equal(cape.team, 100 + side);
        assert.deepEqual([female ? cape.femaleModel : cape.maleModel], idks.load(kit).modelIds, `kit ${kit}'s own model`);
    }
}
assert.equal(models.getModel((objs.load(PLAIN_CAPE) as any).maleModel)?.faceCount, 0, "the plain cape draws nothing");

// From the server's bytes to the client's own record of the player.
const source = ts.createSourceFile("OsrsClient.ts", fs.readFileSync(path.resolve(__dirname, "../game/OsrsClient.ts"), "utf8"), ts.ScriptTarget.Latest, true);
const clientClass = source.statements.find((node) => ts.isClassDeclaration(node) && node.name?.text === "OsrsClient") as ts.ClassDeclaration;
const methods = clientClass.members.filter((node) => ts.isMethodDeclaration(node)
    && ["buildPlayerAppearanceFromPayload", "applyBitstreamAppearance"].includes(node.name.getText(source)))
    .map((node) => node.getText(source).replace(/^private /, ""));
assert.equal(methods.length, 2);
const Receiver = new Function("PlayerAppearance", ts.transpileModule(`class Receiver {${methods.join("\n")}} return Receiver;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText)(PlayerAppearance);

const KITS = [0, 11, 18, 26, 33, 36, 42];
function received(jawItem: number, equip: Record<number, number> = {}) {
    const worn = Object.assign(new Array(14).fill(-1), equip);
    const bytes = encodePlayerAppearance({ gender: 0, colors: [0, 0, 0, 0, 0], kits: KITS, equip: worn, jawItem },
        "Fighter", 126, 0, new Array(7).fill(-1));
    assert.equal(decodeAppearanceBinary(bytes)!.jawItemId, jawItem);
    let team = -1, appearance!: PlayerAppearance;
    const receiver = new Receiver();
    Object.assign(receiver, { controlledPlayerServerId: 1, syncEquipmentInventory() {}, objTypeLoader: objs,
        widgetManager: {}, varManager: {}, playerEcs: { getIndexForServerId: () => 0, setName() {}, setCombatLevel() {}, setIsHidden() {}, setHeadIconPrayer() {},
            setHeadIconPk() {}, setAnimSet() {}, ensureBaseForIndex() {}, getAppearance: () => appearance,
            setAppearance: (_: number, next: PlayerAppearance) => { appearance = next; }, setTeam: (_: number, next: number) => { team = next; } } });
    // The production step between the bytes and the client: PlayerSyncManager hands over what it decoded.
    (PlayerSyncManager.prototype as any).applyAppearanceUpdate.call(
        { onAppearanceUpdate: (serverId: number, data: any) => receiver.applyBitstreamAppearance(serverId, data) }, 2, { payload: new Uint8Array(bytes) });
    const model = loader.buildStaticModelFromEquipment(appearance, appearance.equip);
    return { team, faces: model!.faceCount };
}

const plain = received(-1), first = received(capeOf(0, "long")), second = received(capeOf(1, "long"));
assert.equal(plain.team, 0);
assert.equal(first.team, 100);
assert.equal(second.team, 101);
assert.equal(first.faces, plain.faces, "a fighter looks as they did");
assert.equal(received(capeOf(0, "long"), { 1: TEAM_CAPE }).team, 100, "the side counts, not a team cape worn on the back");
const helm = received(-1, { 0: RUNE_FULL_HELM }), covered = received(PLAIN_CAPE, { 0: RUNE_FULL_HELM });
assert.equal(covered.faces, helm.faces, "no beard through a full helm");
assert.equal(covered.team, 100);

// The menu: Attack stays below Walk here on a teammate and is the left click on an opponent.
const previous = ClientState.playerAttackOption;
const option = ClientState.playerOptions.get(1);
ClientState.playerOptions.set(1, { option: "Attack", priority: true, opcode: 44 } as any);
ClientState.playerAttackOption = 2;
const attack = (localTeam: number, targetTeam: number) => buildPlayerActionEntries({ sid: 2, playerLabel: "Fighter",
    targetCombatLevel: 126, localCombatLevel: 126, targetTeam, localTeam, targetIsClanMember: false, canAttackPlayers: true,
    localX: 0, localY: 0, actions: { option() {}, follow() {}, trade() {}, attack() {} } }).find((entry) => entry.option === "Attack")!;
try {
    assert.equal(attack(first.team, first.team).deprioritized, true, "a teammate");
    assert.equal(attack(first.team, second.team).deprioritized, false, "an opponent");
} finally {
    ClientState.playerAttackOption = previous;
    if (option) ClientState.playerOptions.set(1, option); else ClientState.playerOptions.delete(1);
}

console.log("Clan Wars team cape ok");
