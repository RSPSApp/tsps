"use strict";

// The addins in the client build. As on the server, an addin's file gets the path it would have in main, so relative imports, workers,
// images and styles work as if it were there. Webpack reads through the file system below; nothing of main changes on disk.
//
// client/craco.config.js calls `setup`. Without an addin that has client files the build is main's.

const fs = require("node:fs");
const path = require("node:path");
const Code = require("./code.cjs");
const { ROOT, clientHash } = require("./start.cjs");

const TOOLS = "client/.tsps-addins/";

/** The files of the build: Map of absolute path -> { from: the files it is made of, read(): Buffer }. */
function filesOf(plan) {
  const at = (target) => path.join(plan.root, ...target.split("/"));
  const files = new Map(), hidden = new Set(), emitted = new Map();
  const own = (target, file) => files.set(at(target), { from: [file], read: () => fs.readFileSync(file) });
  const text = (target, from, make) => files.set(at(target), { from, read: () => Buffer.from(make()) });
  const beside = (target, name) => target.replace(/(\.[^./]+)$/, `.${name}$1`);

  for (const [target, file] of plan.reads) {
    if (target.startsWith("client/public/")) emitted.set(target.slice("client/public/".length), file);
    if (!fs.existsSync(file)) hidden.add(at(target));
    else own(target, file);
    if (Code.isCode(target) && plan.owners.get(target)?.level === "replace") own(beside(target, "original"), at(target));
  }
  for (const [target, layers] of plan.extended) {
    if (!/^client\/|\.js$/.test(target)) continue;
    const base = plan.reads.get(target) ?? at(target);
    layers.forEach((layer) => own(beside(target, `${layer.addin}.extend`), layer.file));
    text(target, [base, ...layers.map((layer) => layer.file)], () => {
      const source = fs.readFileSync(base, "utf8");
      const isModule = Code.isModule(source, target);
      const names = layers.map((_, index) => `__addin${index}`);
      const folder = path.posix.relative(path.posix.dirname(target), TOOLS.slice(0, -1));
      const load = (name, request) => isModule ? `import * as ${name} from ${JSON.stringify(request)};` : `const ${name}=require(${JSON.stringify(request)});`;
      return Code.rewrite(source, target, layers.flatMap((layer) => layer.keys), {
        ref: "__addins",
        open: (live) => load("__addinTools", `./${folder}/tools`)
          + layers.map((layer, index) => load(names[index], `./${path.posix.basename(beside(target, `${layer.addin}.extend`)).replace(/\.[^.]+$/, "")}`)).join("")
          + `const __addins=__addinTools.extend(${JSON.stringify(target)},[${layers.map((layer, index) =>
            `{addin:${JSON.stringify(layer.addin)},make:${names[index]},keys:${JSON.stringify(layer.keys)}}`).join(",")}],${live});`,
      });
    });
  }
  for (const [target, styles] of plan.styles) {
    const base = plan.reads.get(target) ?? at(target);
    text(target, [base, ...styles], () => [base, ...styles].map((file) => fs.readFileSync(file, "utf8")).join("\n"));
  }

  const names = Object.fromEntries([...plan.names.keys()].map((name) => [name, plan.ids.get(name)]));
  const active = Object.fromEntries(plan.addins.filter((addin) => addin.active).map((addin) => [addin.name, addin.version]));
  const runtime = path.join(__dirname, "runtime.js"), api = path.join(__dirname, "clientApi.js");
  own(`${TOOLS}runtime.js`, runtime);
  own(`${TOOLS}tools.js`, api);
  text(`${TOOLS}data.json`, [api], () => JSON.stringify({ ids: names, addins: active }));
  return { files, hidden, emitted };
}

/** node:fs for webpack: the files above on top of what is on disk. `tables` gives the current files. */
function overlay(tables) {
  const missing = (file) => Object.assign(new Error(`ENOENT: no such file or directory, '${file}'`), { code: "ENOENT", errno: -2, path: file });
  const folders = () => {
    if (tables.folders) return tables.folders;
    const found = tables.folders = new Map();
    for (const file of tables.files.keys()) {
      for (let child = file, folder = path.dirname(file); folder !== child; child = folder, folder = path.dirname(folder)) {
        if (!found.has(folder)) found.set(folder, new Set());
        if (found.get(folder).has(path.basename(child))) break;
        found.get(folder).add(path.basename(child));
      }
    }
    return found;
  };
  /** A combined file counts as changed when one of its parts is. */
  const statOf = (entry) => {
    const stats = entry.from.map((file) => fs.statSync(file));
    return stats.reduce((newest, stat) => stat.mtimeMs > newest.mtimeMs ? stat : newest);
  };
  const stat = (name) => (file, ...rest) => {
    const entry = tables.files.get(file);
    if (entry) return statOf(entry);
    if (tables.hidden.has(file)) throw missing(file);
    if (folders().has(file) && !fs.existsSync(file)) return fs.statSync(path.join(ROOT, "addins", "engine"));
    return fs[name](file, ...rest);
  };
  const sync = {
    stat: stat("statSync"),
    lstat: stat("lstatSync"),
    readFile(file, options) {
      const entry = tables.files.get(file);
      if (!entry) {
        if (tables.hidden.has(file)) throw missing(file);
        return fs.readFileSync(file, options);
      }
      const encoding = typeof options === "string" ? options : options?.encoding;
      const content = entry.read();
      return encoding ? content.toString(encoding) : content;
    },
    readdir(folder, options) {
      const extra = folders().get(folder);
      const hides = [...tables.hidden].some((file) => path.dirname(file) === folder);
      if (!extra && !hides) return fs.readdirSync(folder, options);
      const listed = fs.existsSync(folder) ? fs.readdirSync(folder) : [];
      const names = [...new Set([...listed, ...extra ?? []])].filter((name) => !tables.hidden.has(path.join(folder, name))).sort();
      if (!options?.withFileTypes) return names;
      return names.map((name) => {
        const isFolder = sync.stat(path.join(folder, name)).isDirectory();
        return { name, isDirectory: () => isFolder, isFile: () => !isFolder, isSymbolicLink: () => false };
      });
    },
    readlink(file, options) {
      // "Not a link", as for every file that isn't one.
      if (tables.files.has(file) || !fs.existsSync(file) && folders().has(file)) throw Object.assign(new Error(`EINVAL: invalid argument, readlink '${file}'`), { code: "EINVAL", errno: -22 });
      return fs.readlinkSync(file, options);
    },
    realpath: (file, options) => tables.files.has(file) || folders().has(file) && !fs.existsSync(file) ? file : fs.realpathSync(file, options),
  };
  const found = { ...fs };
  for (const [name, run] of Object.entries(sync)) {
    found[`${name}Sync`] = run;
    const main = fs[name];
    found[name] = (file, ...rest) => {
      const done = rest.pop();
      // Only what an addin touches takes the slower way.
      if (!tables.files.has(file) && !tables.hidden.has(file) && !folders().has(file)) return main(file, ...rest, done);
      let result;
      try { result = run(file, ...rest); }
      catch (error) { return void process.nextTick(done, error); }
      process.nextTick(done, null, result);
    };
  }
  return found;
}

class AddinsPlugin {
  constructor(tables, plan) { this.tables = tables; this.plan = plan; }

  apply(compiler) {
    const webpackOf = (request) => require(require.resolve(request, { paths: [path.join(ROOT, "client")] }));
    const { CachedInputFileSystem } = webpackOf("enhanced-resolve");
    const NodeWatchFileSystem = webpackOf("webpack/lib/node/NodeWatchFileSystem");
    const { tables } = this;
    const input = compiler.inputFileSystem = new CachedInputFileSystem(overlay(tables), 60_000);
    compiler.watchFileSystem = new NodeWatchFileSystem(input);
    compiler.hooks.beforeRun.tap("Addins", () => input.purge());
    // In `yarn dev` a changed addin file builds again, like main's. A new file or addin needs a restart of the build.
    let first = true;
    compiler.hooks.watchRun.tap("Addins", () => {
      if (first) { first = false; return; }
      Object.assign(tables, filesOf(this.plan()), { folders: null });
      input.purge();
    });
    compiler.hooks.afterCompile.tap("Addins", (compilation) => {
      const sources = [];
      for (const [file, entry] of tables.files) if (compilation.fileDependencies.delete(file)) sources.push(...entry.from);
      compilation.fileDependencies.addAll(sources);
      // Folders that only exist in the build can't be watched.
      for (const list of [compilation.contextDependencies, compilation.missingDependencies]) for (const file of tables.files.keys()) list.delete(file);
    });
    compiler.hooks.thisCompilation.tap("Addins", (compilation) => {
      const { Compilation, sources } = compiler.webpack;
      compilation.hooks.processAssets.tap({ name: "Addins", stage: Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL }, () => {
        for (const [name, file] of tables.emitted) if (name !== "index.html" && fs.existsSync(file)) compilation.emitAsset(name, new sources.RawSource(fs.readFileSync(file)));
      });
    });
  }
}

/** The client's plan, or null when no addin has client files. */
function planOf(options = {}) {
  const root = options.root ?? ROOT, installed = options.installed ?? path.join(root, "addins", "installed");
  if (process.env.TSPS_ADDINS === "off" || !fs.existsSync(installed)) return null;
  const { makePlan } = require("./plan.cjs");
  const plan = makePlan(root, { installed, only: options.only });
  return clientHash(plan) ? plan : null;
}

/**
 * Called when client/craco.config.js loads. Returns null without client addins, else { hash, configure(webpackConfig) }.
 * `hash` tells this build from others: the server sends its own at /api/addins.
 */
function setup(options = {}) {
  const log = options.log ?? console;
  const plan = planOf(options);
  if (!plan) return null;
  for (const { level, addin, message } of plan.problems) log[level === "warning" ? "warn" : "error"](`[addins] ${level === "error" ? "OFF " : level === "clash" ? "CLASH " : ""}${addin}: ${message}`);
  const inClient = plan.addins.filter((addin) => addin.active && addin.client !== "none");
  log.info(`[addins] in this client: ${inClient.map((addin) => `${addin.name} ${addin.version}`).join(", ")}`);
  const hash = clientHash(plan);
  return {
    hash,
    configure(config) {
      const tables = { ...filesOf(plan), folders: null };
      config.plugins.unshift(new AddinsPlugin(tables, () => planOf(options) ?? plan));
      config.resolve.alias = { ...config.resolve.alias ?? {}, "tsps-addins$": path.join(plan.root, ...TOOLS.split("/"), "tools.js") };
      if (config.cache) config.cache.name = `${config.cache.name ?? config.mode}-addins-${hash}`;
      // The linter reads files itself and doesn't find the ones that only exist in the build.
      config.plugins = config.plugins.filter((plugin) => plugin.constructor.name !== "ESLintWebpackPlugin");
      return config;
    },
  };
}

module.exports = { setup, planOf, filesOf };
