import assert from "node:assert/strict";
import { seats } from "../content/Air";
import { setCombatLevel, varbitForScript } from "../content/CombatLevel";
import { loadPluginContent } from "../content/PluginContent";
import { addQuestRows } from "../content/Quests";
import { seatedAction } from "../content/Seats";
import { skillsTab } from "../content/SkillsTab";
import { VARBIT_COMBATLEVEL_TRANSMIT, VARC_COMBAT_LEVEL } from "../common/vars";
import { VarManager } from "../rs/config/vartype/VarManager";

// What the client makes of plugins' rows (client/content/).

const client: any = ((globalThis as any).__osrsClient = {});

// A quest has the number that the server gave it.
{
    loadPluginContent([{ kind: "reset" }, { kind: "quest", rowId: 70000, id: 226, name: "Testing", endState: 2, varp: 4000, points: 1, members: true, difficulty: 0, length: 0 }]);
    const table: any[] = [{ id: 1 }];
    addQuestRows(new Map([[0, table]]));
    assert.deepEqual([table[1].id, table[1].getColumn(0).values], [70000, [226]]);
}

// The copies for somebody who sits go when the client reads its sequences again.
{
    const POSE = 900, SHOT = 426, ACTION = 711;
    let known = new Map<number, any>(), length = 2;
    const load = (id: number) => {
        if (!known.has(id)) known.set(id, { frameIds: [1], frameLengths: [length], masks: id === SHOT ? [1] : undefined });
        return known.get(id);
    };
    client.seqTypeLoader = { load };
    seats.push({ is: (pose: number) => pose === POSE } as any);
    const seated = seatedAction(ACTION, POSE, -1);
    assert.notEqual(seated, ACTION);
    assert.deepEqual([client.seqTypeLoader.load(seated).frameLengths, client.seqTypeLoader.load(seated).masks], [[2], [1]]);
    assert.equal(client.seqTypeLoader.load(seated), client.seqTypeLoader.load(seated));
    known = new Map();
    length = 5;
    assert.deepEqual(client.seqTypeLoader.load(seated).frameLengths, [5]);
}

// The total level is right after each level, also when the game's own new total is what the text already said.
{
    const TOTAL_TEXT = (320 << 16) | 32, widgets = new Map<number, any>();
    const widget = (uid: number) => widgets.get(uid) ?? widgets.set(uid, { uid, children: [], text: "" }).get(uid);
    client.widgetManager = { getWidgetByUid: widget, isEffectivelyHidden: (uid: number) => uid >> 16 !== 320, allocateDynamicUid: () => 1 };
    client.widgetManager = new Proxy(client.widgetManager, { get: (own, name) => own[name] ?? (() => undefined) });
    client.skillsMap = new Map(Array.from({ length: 24 }, (_, id) => [id, { currentLevel: 2, baseLevel: 2, xp: 0 }]));
    client.skillsMap.set(60, { currentLevel: 1, baseLevel: 1, xp: 0 });
    loadPluginContent([{ kind: "reset" }, { kind: "skill", clientId: 60, name: "Testing", icon: 1 }]);
    const shows = (written: string) => {
        widget(TOTAL_TEXT).text = written;
        skillsTab.widgetOverlay!.signature!({} as any);
        return widget(TOTAL_TEXT).text;
    };
    assert.equal(shows("Total level: 48"), "Total level: 49");
    client.skillsMap.set(0, { currentLevel: 3, baseLevel: 3, xp: 0 });
    assert.equal(shows("Total level: 49"), "Total level: 50");
    assert.equal(shows("Total level: 50"), "Total level: 50");
}

// The game's scripts get the whole combat level, also when the varbit is too small for it, and hear of each new one.
{
    const PACKED = 2, OTHER = 2000, vars = new VarManager({ load: (id: number) => (id === VARBIT_COMBATLEVEL_TRANSMIT ? { baseVar: 1, startBit: PACKED, endBit: PACKED + 6 } : undefined) } as any);
    let heard = 0;
    vars.setVarp(1, OTHER << 16 | 1);
    vars.onVarpChange = (id) => { heard += Number(id === 1); };
    loadPluginContent([{ kind: "reset" }, { kind: "combatSkill", clientId: 60 }]);
    for (const [level, packed] of [[126, 126], [127, 127], [128, 127], [137, 127], [138, 127], [126, 126]]) {
        const before = heard;
        setCombatLevel(vars, level);
        assert.equal(varbitForScript(vars, VARBIT_COMBATLEVEL_TRANSMIT), level);
        assert.equal(vars.getVarcInt(VARC_COMBAT_LEVEL), level);
        assert.equal(vars.getVarbit(VARBIT_COMBATLEVEL_TRANSMIT), packed);
        assert.equal(vars.getVarp(1) & ~(127 << PACKED), OTHER << 16 | 1, "its neighbours are left alone");
        assert.equal(heard, before + 1, `level ${level} is heard once`);
        setCombatLevel(vars, level);
        assert.equal(heard, before + 1, "the same level again is no news");
    }
    // Without such a skill the varbit is all there is.
    loadPluginContent([{ kind: "reset" }]);
    vars.setVarcInt(VARC_COMBAT_LEVEL, 50);
    assert.equal(varbitForScript(vars, VARBIT_COMBATLEVEL_TRANSMIT), 126);
}

console.log("plugin content: ok");
