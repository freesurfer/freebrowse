/**
 * Regions of an OME-Zarr store: the part of a store a load is cut to, how it
 * is written in a URL, and which voxels of a pyramid level it covers. Pure
 * arithmetic on a store's description; the reading is in `zarr.ts`.
 */
import type { ZarrDescription } from "@/lib/zarr";

/** Per-channel budget of the automatic level pick (nv-ext-tile's default too). */
export const ZARR_LEVEL_BUDGET_BYTES = 256 * 1024 * 1024;

export type Vec3 = [number, number, number];

/**
 * Part of a store: a half-open range of level 0 voxel indices along each of
 * the store's own x, y and z axes, in that order (what
 * `array[z0:z1, y0:y1, x0:x1]` reads from level 0 of a `zyx` store).
 */
export type ZarrRegion = [[number, number], [number, number], [number, number]];

/** A box of voxels in one level's display grid. */
export interface ZarrBox {
  origin: Vec3;
  dims: Vec3;
}

/**
 * How one display axis sits on the store: which of the store's x, y, z axes
 * (0, 1, 2) it follows, and whether it runs against it. niivue shows a store
 * turned to its anatomical frame, so display y and z usually run backwards.
 */
export interface ZarrDisplayAxis {
  axis: number;
  flip: boolean;
}

/** Read `x0:x1,y0:y1,z0:z1` (the `region=` parameter), or null if it is not one. */
export function parseZarrRegion(text: string): ZarrRegion | null {
  const match = /^(\d+):(\d+),(\d+):(\d+),(\d+):(\d+)$/.exec(
    text.replace(/\s+/g, ""),
  );
  if (!match) return null;
  const n = match.slice(1).map(Number);
  const region: ZarrRegion = [
    [n[0], n[1]],
    [n[2], n[3]],
    [n[4], n[5]],
  ];
  return region.every(([start, end]) => start < end) ? region : null;
}

/** A region as the `region=` parameter writes it. */
export function formatZarrRegion(region: ZarrRegion): string {
  return region.map(([start, end]) => `${start}:${end}`).join(",");
}

/** A region for people: "x 0:8170, y 1024:2048, z 0:1024". */
export function describeZarrRegion(region: ZarrRegion): string {
  return region
    .map(([start, end], a) => `${"xyz"[a]} ${start}:${end}`)
    .join(", ");
}

function displayAxesFor(description: ZarrDescription): ZarrDisplayAxis[] {
  if (!description.displayAxes)
    throw new Error("This store cannot be read by region.");
  return description.displayAxes;
}

/**
 * The voxels of `level` that cover a region: its box in that level's display
 * grid, widened to whole voxels and cut to the store. Throws when the region
 * lies outside the store.
 */
export function regionAtLevel(
  description: ZarrDescription,
  region: ZarrRegion,
  level: number,
): ZarrBox {
  const axes = displayAxesFor(description);
  const finest = description.levels[0].dims;
  const dims = description.levels[level].dims;
  const origin: Vec3 = [0, 0, 0];
  const size: Vec3 = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    const [start, end] = region[axes[a].axis].map((v) =>
      Math.min(Math.max(v, 0), finest[a]),
    );
    const low = axes[a].flip ? finest[a] - end : start;
    const high = axes[a].flip ? finest[a] - start : end;
    origin[a] = Math.floor((low * dims[a]) / finest[a]);
    size[a] =
      Math.min(dims[a], Math.ceil((high * dims[a]) / finest[a])) - origin[a];
    if (size[a] <= 0) throw new Error("The region lies outside the store.");
  }
  return { origin, dims: size };
}

/** The region of the store that a box of `level`'s display grid covers. */
export function boxRegion(
  description: ZarrDescription,
  level: number,
  box: ZarrBox,
): ZarrRegion {
  const axes = displayAxesFor(description);
  const finest = description.levels[0].dims;
  const dims = description.levels[level].dims;
  const region: ZarrRegion = [
    [0, 0],
    [0, 0],
    [0, 0],
  ];
  for (let a = 0; a < 3; a++) {
    const low = Math.floor((box.origin[a] * finest[a]) / dims[a]);
    const high = Math.min(
      finest[a],
      Math.ceil(((box.origin[a] + box.dims[a]) * finest[a]) / dims[a]),
    );
    region[axes[a].axis] = axes[a].flip
      ? [finest[a] - high, finest[a] - low]
      : [low, high];
  }
  return region;
}

/**
 * The level a region loads at: the finest whose box for the region fits the
 * per-channel budget, else the coarsest. `bytes` is one channel of that box.
 */
export function pickRegionLevel(
  description: ZarrDescription,
  region: ZarrRegion,
  budgetBytes = ZARR_LEVEL_BUDGET_BYTES,
): { level: number; box: ZarrBox; bytes: number } {
  let picked: { level: number; box: ZarrBox; bytes: number } | undefined;
  for (const { level, dims, channelBytes } of description.levels) {
    const box = regionAtLevel(description, region, level);
    const voxels = box.dims[0] * box.dims[1] * box.dims[2];
    const bytes = (voxels * channelBytes) / (dims[0] * dims[1] * dims[2]);
    picked = { level, box, bytes };
    if (bytes <= budgetBytes) break;
  }
  if (!picked) throw new Error("The store has no resolution levels.");
  return picked;
}

/**
 * How far an exploded grid spreads beyond the volume, as a factor on its
 * longest reach: with `explode` 1.5, two blocks on an axis end up 1.25 times
 * as wide as they were together. The render is shrunk by this to stay in
 * frame.
 */
export function explodeSpread(grid: Vec3, explode: number): number {
  return Math.max(...grid.map((n) => (explode * (n - 1) + 1) / n));
}

/** What picking one block of a loaded zarr volume would load. */
export interface ZarrBlockSelection {
  /** The block as a region of the store. */
  region: ZarrRegion;
  /** The level that region would load at, and the box it reads. */
  level: number;
  box: ZarrBox;
  spacingUm: Vec3;
  /** Bytes for one channel. */
  bytes: number;
}

/**
 * A block of a loaded zarr volume as a region of its store, and the level
 * that region would load at. `loaded` is the level the volume was read at and
 * where its first voxel sits in that level (absent: the level's own first
 * voxel); `block` is the block inside the volume, in voxels.
 */
export function selectZarrBlock(
  description: ZarrDescription,
  loaded: { level: number; box?: ZarrBox },
  block: ZarrBox,
  budgetBytes = ZARR_LEVEL_BUDGET_BYTES,
): ZarrBlockSelection {
  const offset = loaded.box?.origin ?? [0, 0, 0];
  const region = boxRegion(description, loaded.level, {
    origin: block.origin.map((v, a) => v + offset[a]) as Vec3,
    dims: block.dims,
  });
  const picked = pickRegionLevel(description, region, budgetBytes);
  return {
    region,
    ...picked,
    spacingUm: description.levels[picked.level].spacingUm,
  };
}

/** One store of a block reload: what the new window is asked to load. */
export interface ZarrSubsetStore {
  url: string;
  /** The block as a region of THIS store. */
  region: ZarrRegion;
  /** Carried for a store shown as one volume; its channels keep their own. */
  colormap?: string;
}

/**
 * The stores a block reload takes along, in layer order, and the layers it
 * leaves behind. A block is a part of the base store's grid, so a store comes
 * along when its full-resolution grid is the base store's; volumes that are
 * not from a zarr store, or are on another grid, have no such part.
 *
 * `volumes` are the scene's layers, base first; `origins` gives the store
 * each was read from and `descriptions` what is known of each store.
 */
export function subsetStores(
  volumes: { id?: string; name?: string; colormap?: string }[],
  origins: Record<string, { url: string } | undefined>,
  descriptions: Record<string, ZarrDescription | undefined>,
  region: ZarrRegion,
): { stores: ZarrSubsetStore[]; leftOut: string[] } {
  const baseUrl = volumes[0]?.id ? origins[volumes[0].id]?.url : undefined;
  const base = baseUrl ? descriptions[baseUrl] : undefined;
  if (!base) return { stores: [], leftOut: [] };
  // The same voxels in every store, whichever way each one's axes run.
  const box = regionAtLevel(base, region, 0);
  const grid = base.levels[0].dims.join(",");

  const layers = new Map<string, typeof volumes>();
  const leftOut: string[] = [];
  for (const volume of volumes) {
    const url = volume.id ? origins[volume.id]?.url : undefined;
    const description = url ? descriptions[url] : undefined;
    if (
      !url ||
      !description?.displayAxes ||
      description.levels[0].dims.join(",") !== grid
    ) {
      leftOut.push(volume.name || "unnamed layer");
      continue;
    }
    layers.set(url, [...(layers.get(url) ?? []), volume]);
  }
  const stores = [...layers].map(([url, shown]) => ({
    url,
    region: boxRegion(descriptions[url] as ZarrDescription, 0, box),
    ...(shown.length === 1 && shown[0].colormap
      ? { colormap: shown[0].colormap }
      : {}),
  }));
  return { stores, leftOut };
}

/** The default view's own parameters, which a block reload writes afresh. */
const LOAD_PARAMETERS = ["vol", "zarr", "cmap", "filename", "region", "nvd"];

/**
 * The default view's address for loading `stores`, each cut to its region:
 * the page at `href` with `zarr=`, `region=` and `cmap=` written per store,
 * base first. Parameters that are not the view's own are kept.
 */
export function subsetAddress(stores: ZarrSubsetStore[], href: string): string {
  const address = new URL(href);
  const kept = [...address.searchParams].filter(
    ([key]) => !LOAD_PARAMETERS.includes(key),
  );
  const query = [
    ...kept.map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    ),
    ...stores.flatMap(({ url, region, colormap }) => [
      `zarr=${encodeURIComponent(url)}`,
      // Left readable: digits, colons and commas are safe in a query.
      `region=${formatZarrRegion(region)}`,
      ...(colormap ? [`cmap=${encodeURIComponent(colormap)}`] : []),
    ]),
  ];
  address.search = query.join("&");
  // The default view is the router's root in both routing modes.
  address.hash = "";
  return address.href;
}
