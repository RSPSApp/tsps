// Run the same discovery, dependency ordering and startup hooks as a world with these packages installed.
const path = require("node:path");
const { PluginManager } = require("../../dist/plugins/PluginManager");
const root = path.resolve(__dirname, "../../plugins");

module.exports = function withHubPlugins(...entries) {
  const discover = PluginManager.discoverPluginFiles;
  PluginManager.discoverPluginFiles = function (directory, depth) {
    const files = discover.call(this, directory, depth);
    if (path.resolve(directory) === root) {
      for (const entry of entries) {
        if (!files.some(file => path.basename(file) === path.basename(entry) + ".plugin.js")) {
          files.push(path.join(root, entry + ".entry.js"));
        }
      }
    }
    return files;
  };
};
