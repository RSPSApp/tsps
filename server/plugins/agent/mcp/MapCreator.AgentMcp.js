const path = require("node:path");
const fs = require("node:fs");
const { readLayers } = require("../../world/MapEditFiles");

module.exports = function registerMapCreatorTools({ tool, z }) {
  tool("map_guide", "Read the map creation workflow and editor save guidance.", {}, () => ({
    workflow: [
      { task: "Choose an empty site", tools: ["find_landscape_site", "inspect_map_squares"] },
      { task: "Review terrain", tools: ["list_landscapes", "generate_landscape"], detail: "Use dryRun:true and previewFormat:image." },
      { task: "Review the saved map", tools: ["map_list_layers", "list_region_packs"] },
    ],
    editor: "Open Map Files in the native editor to connect your data folder, inspect saved layers, or confirm a rollback. Restart to load restored data.",
    documentation: "server/docs/agents/map-editing.md",
  }));
  tool("map_list_layers", "Read the retained map save history and affected files, newest first.", {
    limit: z.number().int().min(1).max(100).default(20),
    before: z.string().optional().describe("Return layers older than this layer ID"),
  }, ({ limit = 20, before }) => {
    const { latest, layers } = readLayers();
    const retained = layers.slice().reverse().filter(({ directory }) => !before || path.basename(directory) < before);
    const page = retained.slice(0, limit).map(({ directory, entries }) => ({
      id: path.basename(directory), entries, automatic: fs.existsSync(path.join(directory, ".automatic")),
    }));
    return { latest, layers: page, ...(retained.length > limit ? { nextBefore: page.at(-1).id } : {}) };
  });
};
