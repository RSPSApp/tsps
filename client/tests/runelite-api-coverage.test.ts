import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analysePlugin, declaringType, parseJavaTypes } from "../../scripts/lib/javaUsage";
import { coverage, currentReport, readOurApi, type OurApi, type UsageData } from "../../scripts/runelite-api-coverage";

// The report that ranks what our RuneLite-shaped API is missing. The Java below is made up; the
// parser only needs its shape.

const api = parseJavaTypes(`
    public interface Actor { String getName(); /* int hidden(); */ @Nullable Actor getInteracting(); }
    public interface NPC extends Actor { int getId(); }
    public interface Client { java.util.List<NPC> getNpcs(); NPC[] cached(); Actor getTarget(); int getVarbitValue(@Varbit int id); }
    @Data public class HitsplatApplied { private Actor actor; private static final int NONE = 1; }
    public class MenuOptionClicked {
        @Getter private final String entry = "}";
        @ToString.Include public String getMenuTarget() { return entry; }
        private boolean consumed;
    }
    public abstract class Overlay { public void setPosition(int position) { } }
    public class Entry { public int getKey() { return 1; } }
`);
assert.deepEqual(Object.keys(api.get("Actor")!.methods), ["getName", "getInteracting"], "commented-out methods don't count");
assert.deepEqual(api.get("Client")!.methods.getNpcs, "java.util.List<NPC>");
assert.deepEqual(Object.keys(api.get("HitsplatApplied")!.methods), ["getActor", "setActor"], "Lombok's @Data makes a getter and a setter per instance field");
assert.deepEqual(Object.keys(api.get("MenuOptionClicked")!.methods).sort(), ["getEntry", "getMenuTarget"], "a brace in a string is not a brace");
assert.equal(declaringType(api, "NPC", "getName"), "Actor");
assert.deepEqual(parseJavaTypes(`
    @Value class LocalPoint { private final int x, y; }
    @Getter class Overlay { @Setter private Layer layer; private final boolean isOn = true; @Setter private static int count; }
    @Data class Item { private final int id; private boolean isNoted; }
`), new Map(Object.entries({
    LocalPoint: { extends: [], methods: { getX: "int", getY: "int" } },
    Overlay: { extends: [], methods: { getLayer: "Layer", setLayer: "void", isOn: "boolean" } },
    Item: { extends: [], methods: { getId: "int", isNoted: "boolean", setNoted: "void" } },
})), "every name of a declaration, and setters but not for final fields");

const plugin = analysePlugin([`
    import net.runelite.api.*;
    import net.runelite.api.events.HitsplatApplied;
    import java.awt.Point;
    class Highlighter extends Overlay {
        @Inject private Client client;
        @Inject Highlighter(Client client) { setPosition(1); }
        @Subscribe(priority = 1) public void onHitsplatApplied(HitsplatApplied event) {
            // client.getVarbitValue(1)
            String text = "client.getVarbitValue(1)";
            event.getActor().getInteracting().getName();
            for (NPC npc : client.getNpcs()) npc.getId();
            var first = client.getNpcs().get(0);
            first.getName();
            ((NPC) client.getTarget()).getId();
            client.cached()[0].getInteracting();
            new Point(1, 2).getX();
            for (Map.Entry<String, Integer> entry : counts.entrySet()) entry.getKey();
        }
        public void onMenuOptionClicked(MenuOptionClicked event) { }
    }
`], api, new Set(["HitsplatApplied", "MenuOptionClicked"]));
assert.deepEqual(plugin.events, ["HitsplatApplied"], "only @Subscribe handlers listen to an event");
assert.deepEqual(plugin.services, ["Client"]);
assert.deepEqual(plugin.methods, [
    "Actor.getInteracting", "Actor.getName", "Client.cached", "Client.getNpcs", "Client.getTarget",
    "HitsplatApplied.getActor", "NPC.getId", "NPC.getInteracting", "NPC.getName", "Overlay.setPosition",
], "calls are followed through return types, var, casts and arrays, and not found in comments or strings");
assert.deepEqual(analysePlugin([
    "import net.runelite.api.*; class Lines extends Overlay { Lines() { setPosition(1); } }",
    "class Line { @Setter private int position; }",
], api, new Set()).methods, ["Overlay.setPosition"], "an inherited method, though another class of the plugin has one by that name");
assert.deepEqual(analysePlugin([
    "import net.runelite.api.*; class State { NPC target; Client client; List<NPC> getNpcs() { return null; } }",
    "import net.runelite.api.*; class Lines { void show(State state) { state.target.getName(); unknown.getNpcs(); } }",
], api, new Set()).methods, ["NPC.getName"], "a field of another class is followed, and what nobody knows the type of is not the client");
const withVar = (body: string, imports = ""): string[] => analysePlugin([
    `import net.runelite.api.Client; ${imports} class Demo { Client client; void run() { ${body} } }`,
], api, new Set()).methods;
assert.deepEqual(withVar("var npc = client.getNpcs().get(0); npc.getId(); var target = npc.getInteracting(); target.getName();"),
    ["Actor.getName", "Client.getNpcs", "NPC.getId", "NPC.getInteracting"], "a `var` from RuneLite's API needs no import of its type");
assert.deepEqual(withVar("var npc = new NPC(); npc.getId();", "import other.lib.NPC;"), [], "another library's type in a `var` doesn't count");
assert.deepEqual(withVar("var npc = client.cached()[0]; npc.getId(); var npc = new NPC(); npc.getName();", "import other.lib.NPC;"),
    ["Client.cached", "NPC.getId"], "each `var` of one name keeps its own origin");
assert.deepEqual(withVar("var npc = client.cached()[0]; npc.getId(); var npc = elsewhere(); npc.getInteracting();"),
    ["Client.cached", "NPC.getId"], "a later `var` of unknown type doesn't keep the earlier one's");
assert.deepEqual(withVar("for (var npc : client.getNpcs()) npc.getId(); for (var npc : client.cached()) npc.getName();"),
    ["Client.cached", "Client.getNpcs", "NPC.getId", "NPC.getName"], "a loop's `var` has the type of the elements");
assert.deepEqual(withVar("var timer = new Timer(); timer.getTarget(); } } class Timer { void getTarget() { "), [], "a new object of the plugin's own class");
assert.deepEqual(withVar("NPC npc = null; var npc = elsewhere(); npc.getName();", "import net.runelite.api.NPC;"), ["NPC.getName"],
    "without a known value, a declared variable of that name decides");
const inherited = (base: string): string[] => analysePlugin([
    `import net.runelite.api.Client; import net.runelite.api.NPC; import java.util.List; ${base}`,
    "class Sub extends Base { void run() { client.getTarget(); this.client.cached(); for (var i = 0; ; ) npcs.get(i).getId(); } }",
], api, new Set()).methods;
assert.deepEqual(inherited("class Base { protected Client client; protected List<NPC> npcs; }"), ["Client.cached", "Client.getTarget", "NPC.getId"],
    "a field of the plugin's own base class, whose type only that file imports");
assert.deepEqual(analysePlugin([
    "import other.Client; class Base { protected Client client; }", "class Sub extends Base { void run() { client.getTarget(); } }",
], api, new Set()).methods, [], "not when it is another library's type");
assert.ok(!plugin.classes.includes("Point"), "java.awt.Point is not RuneLite's Point");
assert.ok(!plugin.classes.includes("Entry"), "nor is a class inside another one of its own");

assert.deepEqual(analysePlugin([`
    import net.runelite.api.gameval.InterfaceID;
    import net.runelite.api.gameval.DBTableID.Quest;
    import static net.runelite.api.gameval.InterfaceID.Collection.ITEMS;
    import com.example.OtherID;
    class Ids { int[] ids = { InterfaceID.BANKMAIN, InterfaceID.Bankmain.ITEMS, InterfaceID._1v1ArenaHud.A, OtherID.Nested.ONE, Quest.Row.COOK, net.runelite.api.gameval.ItemID.Cert.LOGS }; }
`, `import net.runelite.api.gameval.*; class More { int id = SpriteID.Staticons.ATTACK; int bit = VarbitID.BIT; }`], api, new Set()).classes,
["DBTableID.Quest", "InterfaceID", "InterfaceID.Bankmain", "InterfaceID.Collection", "InterfaceID._1v1ArenaHud", "ItemID.Cert", "SpriteID", "SpriteID.Staticons", "VarbitID"],
"a class of game ids inside another, imported or named through the outer one");

// --- What we have --------------------------------------------------------------------------------
const usage: UsageData = {
    runeliteTag: "", pluginHubCommit: "", events: ["GameTick", "HitsplatApplied"], swing: ["PluginPanel"], plugins: {}, builtIn: {},
    types: { Actor: { extends: [], methods: ["getName"] }, NPC: { extends: ["Actor"], methods: ["getId"] } },
};
const ours: OurApi = {
    events: new Set(["GameTick"]), services: new Set(["Client"]),
    types: new Map([
        ["Client", { extends: [], members: new Set<string>() }], ["Notifier", { extends: [], members: new Set<string>() }],
        ["Actor", { extends: [], members: new Set<string>() }], ["NPC", { extends: ["Actor"], members: new Set(["getName", "getId"]) }],
    ]),
};
const status = (use: { events?: string[]; classes?: string[]; methods?: string[]; services?: string[] }) =>
    Object.fromEntries([...coverage(usage, ours).needs({ events: [], classes: [], methods: [], services: [], ...use })]
        .map(([key, need]) => [key, need.have]));
assert.deepEqual(status({ events: ["GameTick", "HitsplatApplied"] }), { "event:GameTick": true, "event:HitsplatApplied": false });
assert.deepEqual(status({ methods: ["NPC.getName"] }), { "method:Actor.getName": true });
assert.deepEqual(status({ methods: ["NPC.getName", "Actor.getName"] }), { "method:Actor.getName": false }, "needed on both types");
assert.deepEqual(status({ methods: ["Tile.getPlane", "Tile.getX"] }), { "class:Tile": false }, "a missing class is one gap");
assert.deepEqual(status({ methods: ["HitsplatApplied.getActor"] }), {}, "a missing event's getters are not extra gaps");
assert.deepEqual(status({ classes: ["Client", "Notifier", "PluginPanel", "ConfigItem"], services: ["Client", "Notifier"] }),
    { "class:Client": true, "class:Notifier": false }, "a class that can't be injected is still a gap; Swing and annotations never are");

ours.types.set("InterfaceID.Bankmain", { extends: [], members: new Set() });
assert.deepEqual(status({ classes: ["InterfaceID.Bankmain"] }), { "class:InterfaceID.*": true });
assert.deepEqual(status({ classes: ["InterfaceID.Bankmain", "InterfaceID.Chatbox"] }), { "class:InterfaceID.*": false }, "one need, met when all are there");
assert.deepEqual(status({ classes: ["InterfaceID.Chatbox", "InterfaceID.Bankmain"] }), { "class:InterfaceID.*": false });

const real = readOurApi();
for (const name of ["InterfaceID.Bankmain", "ItemID.Cert", "DBTableID.Quest"]) assert.ok(real.types.has(name), name);
assert.ok(!real.types.has("InterfaceID.BANKMAIN") && !real.types.has("Bankmain"));
assert.ok(real.events.has("GameTick") && real.events.has("VarbitChanged") && real.services.has("ConfigManager"));
assert.ok(real.types.get("Client")!.members.has("getVarbitValue"));
assert.ok(real.types.get("WidgetItemOverlay")!.members.has("showOnInventory"), "what only a plugin's subclass can call");
assert.ok(!real.types.get("WidgetItemOverlay")!.members.has("widgetItems"));
assert.ok(real.types.get("Perspective")!.members.size > 0, "a static helper object's functions are its members");

const made = mkdtempSync(join(tmpdir(), "runelite-api-"));
try {
    for (const dir of ["api/events", "client", "awt"]) mkdirSync(join(made, "runelite", dir), { recursive: true });
    writeFileSync(join(made, "runelite/api/events/index.ts"), "const EVENT_CLASSES = { ItemSpawned };");
    writeFileSync(join(made, "runelite/api/events/ItemEvents.ts"), `
        abstract class ItemEvent<T> { getItem(): T { return this.item; } }
        export class ItemSpawned extends ItemEvent<TileItem> {}`);
    const { types } = readOurApi(made);
    assert.ok(!types.has("ItemEvent"), "a base class that isn't exported is no type of ours");
    const [parent] = types.get("ItemSpawned")!.extends;
    assert.ok(types.get(parent)!.members.has("getItem"), "but its methods are inherited");
} finally {
    rmSync(made, { recursive: true });
}

// --- The committed report ------------------------------------------------------------------------
const committed = readFileSync(join(__dirname, "..", "..", "docs", "runelite-api-coverage.md"), "utf8");
assert.ok(committed.replace(/\r\n/g, "\n") === currentReport(),
    "docs/runelite-api-coverage.md is out of date. Run client/node_modules/.bin/tsx scripts/runelite-api-coverage.ts");
console.log("runelite-api-coverage ok");
