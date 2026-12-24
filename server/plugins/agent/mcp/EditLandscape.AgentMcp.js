const Landscape = require("../../world/LandscapePlans");
const { encodeRgbaPng } = require("./LandscapePreviewPng");

function landscapeContent(result, { previewFormat }) {
  if (previewFormat !== "image") return;
  const { preview, ...summary } = result;
  const { columns, rows, colours, pixels } = preview;
  const palette = colours.map((colour) => parseInt(colour.slice(1), 16));
  const shaded = Buffer.from(pixels, "base64");
  const rgba = Buffer.alloc(columns * rows * 4);
  for (let i = 0; i < columns * rows; i++) {
    const index = shaded[i * 3];
    if (index === 255) continue;
    const colour = palette[index];
    const light = shaded[i * 3 + 1] / 153 + shaded[i * 3 + 2] / 600 + 0.18;
    const offset = i * 4;
    rgba[offset] = Math.min(255, Math.round((colour >> 16) * light));
    rgba[offset + 1] = Math.min(255, Math.round(((colour >> 8) & 255) * light));
    rgba[offset + 2] = Math.min(255, Math.round((colour & 255) * light));
    rgba[offset + 3] = 255;
  }
  return { content: [
    { type: "text", text: JSON.stringify({ ...summary, preview: { columns, rows, northUp: true } }) },
    { type: "image", mimeType: "image/png", data: encodeRgbaPng(columns, rows, rgba).toString("base64") },
  ] };
}

module.exports = function registerEditLandscapeTools({ core, tool, z }) {
  const square = z.number().int().min(0).max(65535);
  const siteShape = {
    landform: z.enum(["hills", "basin", "island", "river", "wetlands", "cavern"]).optional(),
    size: z.enum(["tiny", "small", "region", "large", "massive"]).optional(),
    width: z.number().int().min(6).max(512).optional().describe("Override size preset width in tiles"),
    height: z.number().int().min(6).max(512).optional().describe("Override size preset depth in tiles"),
  };
  const siteSchema = {
    ...siteShape,
    skip: z.array(square).max(1024).optional().describe("Additional square IDs to avoid, such as squares in an unsaved draft"),
  };
  const siteInput = z.object(siteSchema);
  tool("find_landscape_site", "Find contiguous empty map squares for a landscape without generating it. Caverns use the underground map rows. Supply the returned x and y to generate_landscape to preview that site.", siteSchema,
    (input) => {
      const { skip, ...options } = siteInput.parse(input);
      const origin = Landscape.findEmptySite(core, options, new Set(skip));
      const { x, y, width, height, landform } = Landscape.normalize({ ...options, ...origin });
      const regions = [];
      for (let rx = x >> 6; rx <= (x + width - 1) >> 6; rx++) {
        for (let ry = y >> 6; ry <= (y + height - 1) >> 6; ry++) regions.push((rx << 8) | ry);
      }
      return { x, y, width, height, landform, regions };
    });
  const squaresSchema = { squares: z.array(square).min(1).max(64).describe("Square IDs, computed as ((x >> 6) << 8) | (y >> 6) from world tiles") };
  const squaresInput = z.object(squaresSchema);
  tool("inspect_map_squares", "Check whether selected squares already have cache, saved or live map data. Each result includes its south-west world tile and whether it is occupied.", squaresSchema,
    (input) => {
      const { squares } = squaresInput.parse(input);
      const regions = [...new Set(squares)];
      const occupied = new Set(Landscape.occupiedRegions(core, { regions }));
      return { squares: regions.map((id) => ({ id, x: (id >> 8) * 64, y: (id & 255) * 64, occupied: occupied.has(id) })) };
    });
  tool("list_landscapes", "List landforms, OSRS reference biomes, and size presets for generate_landscape.", {}, Landscape.catalog);
  tool("generate_landscape",
    "Preview or create a landscape in unused map squares. Set extend to blend into adjacent terrain and use nearby scenery. Combine a landform, OSRS reference biome, seed, relief and dimensions. The result includes a north-up shaded map (base64 triplets of palette index, shade, height), elevation range, scenery count and affected region IDs. Defaults to preview. To apply the same preview, repeat its options with its explicit x and y (or squares) and dryRun:false.",
    {
      x: z.number().int().optional().describe("South-west world tile x, omit both coordinates to find empty space"),
      y: z.number().int().optional().describe("South-west world tile y, omit both coordinates to find empty space"),
      ...siteShape,
      biome: z.enum(["forest", "desert", "swamp", "tropical", "alpine", "auto"]).optional(),
      seed: z.number().int().min(0).max(0xffffffff).optional(),
      relief: z.number().int().min(0).max(200).optional().describe("Percent of the preset's normal height variation"),
      foliage: z.number().int().min(0).max(200).optional().describe("Percent of normal native scenery density"),
      lakes: z.number().int().min(0).max(12).optional().describe("Additional inland lakes, as many as fit"),
      squares: z.array(square).min(1).max(64).optional()
        .describe("Exact edge-connected map square IDs. The bounds are inferred when omitted."),
      extend: z.boolean().optional().describe("Blend into existing terrain on the selected squares' shared edges"),
      edgeBlend: z.number().int().min(4).max(48).optional().describe("Depth of edge blending in tiles"),
      scenery: z.boolean().optional().describe("Scatter suitable native scenery, enabled by default"),
      previewFormat: z.enum(["image", "pixels"]).optional().describe("Image returns an inline north-up PNG. Pixels keeps the palette and base64 pixel triplets in JSON."),
      dryRun: z.boolean().default(true),
    },
    ({ dryRun = true, previewFormat, ...options }) => {
      if (options.extend && !options.squares && (options.x === undefined || options.y === undefined)) {
        throw new Error("Supply map square IDs or the south-west x and y for a map extension");
      }
      const origin = !options.squares && options.x === undefined && options.y === undefined ? Landscape.findEmptySite(core, options) : {};
      const plan = Landscape.planLandscape(core, { ...options, ...origin });
      return dryRun ? { ...Landscape.overview(plan), occupied: Landscape.occupiedRegions(core, plan) } : Landscape.createLandscape(core, plan);
    }, landscapeContent);
};
