// Kept apart from ClientProtocol.ts: the client's interface build loads this through the side tab plugins.

// The side tabs' stones (toplevel*:stone0 to stone13) in each gameframe root. The client draws their
// right-click options, but only sends the ones the server has enabled on the active root's stone.
export const SIDE_TAB_STONE_CHILDREN: Record<number, readonly number[]> = {
  161: [59, 60, 61, 62, 63, 64, 65, 43, 44, 45, 46, 47, 48, 49],
  548: [64, 65, 66, 67, 68, 69, 70, 48, 49, 50, 51, 52, 53, 54],
  164: [52, 53, 54, 55, 56, 57, 58, 38, 39, 40, 34, 41, 42, 43],
  601: [101, 71, 102, 97, 98, 99, 100, 74, 76, 75, 44, 77, 72, 73], // the mobile toplevel_osm
};

/** A side tab's stone in every gameframe root. */
export function sideTabStoneUids(tab: number): number[] {
  return Object.entries(SIDE_TAB_STONE_CHILDREN).map(([root, stones]) => (Number(root) << 16) | stones[tab]);
}
