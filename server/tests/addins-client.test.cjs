// Run: node --test tests/addins-client.test.cjs (needs the client's packages; skipped without them)
//
// The addins in the client build (addins/engine/client.cjs): a small webpack build of a small client.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { test, after } = require("node:test");

const CLIENT = path.resolve(__dirname, "../../client");
const { setup } = require("../../addins/engine/client.cjs");
const find = (request) => require.resolve(request, { paths: [CLIENT, path.join(CLIENT, "node_modules/babel-preset-react-app")] });
let webpack = null;
try { webpack = require(find("webpack")); find("@babel/preset-typescript"); } catch { webpack = null; }

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tsps-addins-client-")));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const write = (relative, content) => {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
const MAIN = {
  "client/index.ts": `import { ORDER, total, Box, name } from "./rs/skills"; import icon from "./rs/icons"; import Panel from "./ui/Panel"; import { plugins } from "./plugins"; import rows from "./rows.json"; import { shared } from "../server/Shared"; import "./effect";
(globalThis as any).result = { order: ORDER, total: total(), box: new Box().open(), name, icon: icon(1), panel: Panel(), plugins, rows, shared: shared() };`,
  "client/rs/skills.ts": `export const ORDER: number[] = [1, 2];
export function total(): number { return ORDER.length + extra(); }
function extra(): number { return 0; }
export class Box { open(): string { return "box"; } }
export const name = "main" as string;
`,
  "client/rs/icons.ts": "export default (id: number): string => \"main icon \" + id;\n",
  "client/ui/Panel.ts": "export default function Panel(): string { return \"panel\"; }\n",
  "client/plugins/index.ts": "export const plugins: string[] = [\"a\"];\n",
  "client/rows.json": "[{ \"id\": 1, \"a\": 1 }]",
  "client/effect.ts": "(globalThis as any).effect = true;\n",
  "server/Shared.js": "\"use strict\";\nfunction shared() { return 1; }\nmodule.exports = { shared };\n",
};
const ADDIN = {
  "addin.json": JSON.stringify({ name: "more", version: "1.0.0", client: "required", ids: { "more:skill": "skill" }, turnOff: ["client/effect.ts"] }),
  "client/rs/skills.extend.ts": `import { id } from "tsps-addins";
import { NEW } from "./more/names";
export default (main: any) => ({
  get ORDER(): number[] { return [...main.super.ORDER, id("more:skill")]; },
  extra(): number { return 10; },
  "Box.open"(): string { return main.super["Box.open"].call(this) + "+"; },
  get name(): string { return NEW + main.super.name; },
});
`,
  "client/rs/more/names.ts": "export const NEW: string = \"new \";\n",
  "client/rs/icons.replace.ts": "import main from \"./icons.original\";\nexport default (id: number): string => \"new \" + main(id);\n",
  "client/ui/Panel.extend.ts": "export default (main: any) => ({ Panel: (): string => main.super.Panel() + \" 2\" });\n",
  "client/plugins/index.extend.ts": "import { mine } from \"./Mine\";\nexport default (main: any) => ({ get plugins() { return [...main.super.plugins, mine]; } });\n",
  "client/plugins/Mine.ts": "export const mine = \"mine\";\n",
  "client/rows.extend.json": "{ \"change\": { \"1\": { \"a\": 2 } } }",
  "client/public/more/logo.txt": "logo",
  "server/Shared.extend.js": "module.exports = (main) => ({ shared() { return main.super.shared() + 1; } });\n",
};

function build(addins, output) {
  const config = {
    mode: "production", target: "node", context: path.join(root, "client"), entry: path.join(root, "client/index.ts"), devtool: false,
    optimization: { minimize: false }, output: { path: path.join(root, output), filename: "main.js" }, performance: false,
    resolve: { extensions: [".ts", ".tsx", ".js"] }, resolveLoader: { modules: [path.join(CLIENT, "node_modules")] },
    module: { strictExportPresence: true, rules: [{ test: /\.tsx?$/, include: path.join(root, "client"), loader: find("babel-loader"),
      options: { configFile: false, babelrc: false, presets: [[find("@babel/preset-typescript"), {}]] } }] },
    plugins: [],
  };
  return new Promise((done, fail) => webpack(addins ? addins.configure(config) : config).run((error, stats) => {
    if (error || stats.hasErrors()) return fail(error ?? new Error(stats.toString({ all: false, errors: true })));
    const context = { console, module: {}, require };
    vm.runInNewContext(fs.readFileSync(path.join(root, output, "main.js"), "utf8"), context);
    done(JSON.parse(JSON.stringify({ ...context.result, effect: context.effect ?? false })));
  }));
}

test("the client build has the addins, main's files stay as they are", { skip: webpack ? false : "client packages aren't installed" }, async () => {
  for (const [relative, content] of Object.entries(MAIN)) write(relative, content);
  const quiet = { info() {}, warn: assert.fail, error: assert.fail };
  assert.equal(setup({ root, log: quiet }), null, "no addins, no change");
  const plain = { order: [1, 2], total: 2, box: "box", name: "main", icon: "main icon 1", panel: "panel", plugins: ["a"], rows: [{ id: 1, a: 1 }], shared: 1, effect: true };
  assert.deepEqual(await build(null, "out/plain"), plain);

  for (const [relative, content] of Object.entries(ADDIN)) write(`addins/installed/more/${relative}`, content);
  const addins = setup({ root, log: quiet });
  const skill = JSON.parse(fs.readFileSync(path.join(root, "addins/installed/ids.json"), "utf8"))["more:skill"].id;
  assert.deepEqual(await build(addins, "out/addins"), {
    order: [1, 2, skill], total: 13, box: "box+", name: "new main", icon: "new main icon 1", panel: "panel 2", plugins: ["a", "mine"], rows: [{ id: 1, a: 2 }], shared: 2, effect: false,
  });
  assert.equal(fs.readFileSync(path.join(root, "out/addins/more/logo.txt"), "utf8"), "logo");
  for (const [relative, content] of Object.entries(MAIN)) assert.equal(fs.readFileSync(path.join(root, relative), "utf8"), content);
  assert.match(addins.hash, /^[0-9a-f]{16}$/);
  write("addins/installed/more/client/rs/more/names.ts", "export const NEW: string = \"newer \";\n");
  assert.notEqual(setup({ root, log: quiet }).hash, addins.hash, "another version of the addin is another client");
});
