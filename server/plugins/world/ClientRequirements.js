const fs = require("node:fs");
const path = require("node:path");

function validateClientPlugins(ids) {
  if (!Array.isArray(ids) || !ids.every(id => typeof id === "string" && /^[a-z0-9-]{1,96}$/.test(id))) {
    throw new Error("requiredClientPlugins must list Plugin Hub IDs");
  }
}

// Only the matching entry point of a successfully registered package can require client plugins.
function clientRequirements(files) {
  const required = new Set();
  for (const file of files) {
    const manifest = path.join(path.dirname(file), "plugin.json");
    try {
      if (!fs.lstatSync(manifest, { throwIfNoEntry: false })?.isFile()) continue;
      const { name, requiredClientPlugins } = JSON.parse(fs.readFileSync(manifest, "utf8"));
      if (requiredClientPlugins === undefined || path.basename(file) !== name + ".plugin.js") continue;
      validateClientPlugins(requiredClientPlugins);
      for (const id of requiredClientPlugins) required.add(id);
    } catch (error) {
      console.warn(`[plugins] Ignoring client requirements in ${manifest}: ${error.message}`);
    }
  }
  return [...required];
}

module.exports = { clientRequirements, validateClientPlugins };
