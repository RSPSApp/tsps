const { buildPresetsInterfaceDefinition } = require("../plugins/modes/pvp/PresetsWidget.PvpMode");

const plugins = [
  "Commands",
  "DestroyItem",
  "SideJournalDefaults",
];

const definitions: Array<{ groupId: number; widgets: unknown[] }> = [buildPresetsInterfaceDefinition()];
definitions.push(require("../plugins/tools/adminpanel/Layout.AdminPanel").buildInterface());
definitions.push(require("../plugins/interface/monsterexamine/Layout.MonsterExamine").DEFINITION);
definitions.push(require("../plugins/interface/bestiary/Layout.Bestiary").DEFINITION);
definitions.push(require("../plugins/interface/bestiary/MapNavigation.Bestiary").DEFINITION);
const api = new Proxy(
  {
    core: { PlayerRights: { NONE: 0 } },
    registerCustomInterface: (definition: { groupId: number; widgets: unknown[] }) => definitions.push(definition),
  },
  { get: (target, key) => target[key as keyof typeof target] ?? (() => {}) },
);

for (const name of plugins) require(`../plugins/interface/${name}.plugin`).register(api);

// Include optional Hub widget definitions for browser hosts without activating their commands.
require("../plugins/interface/TeleportInterface.entry").register(api);
require("../plugins/interface/MaxHitsInterface.entry").register(api);

if (new Set(definitions.map((definition) => definition.groupId)).size !== definitions.length) {
  throw new Error("Duplicate browser-host interface group");
}
process.stdout.write(JSON.stringify(definitions));
