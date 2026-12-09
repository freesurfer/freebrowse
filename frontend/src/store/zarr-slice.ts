import type { StateCreator } from "zustand";
import type { FreeBrowseMode } from "@/lib/capabilities";
import type { ZarrDescription } from "@/lib/zarr";
import type { ZarrBox, ZarrRegion } from "@/lib/zarr-region";

/** Where an in-memory volume that was read from a zarr store came from. */
export interface ZarrVolumeOrigin {
  /** Absolute store URL. */
  url: string;
  /** The pyramid level that was read (0 = finest). */
  level: number;
  /** How many levels the store has. */
  levelCount: number;
  /** Voxel spacing of that level in display order, micrometres. */
  spacingUm: [number, number, number];
  /** The part of the store that was read; absent for a whole level. */
  region?: ZarrRegion;
  /** Where those voxels sit in the level's display grid; absent likewise. */
  box?: ZarrBox;
}

/**
 * What the default view tells the user after reading a store into memory:
 * which level it got, and where to see the rest.
 */
export interface ZarrLoadNotice extends ZarrVolumeOrigin {
  /** The store's name, or the name it was asked for by. */
  name: string;
  /** Voxel grid of the level that was read, display order. */
  dims: [number, number, number];
  /** Voxel grid of level 0: what the streaming view matches stores on. */
  finestDims: [number, number, number];
  /** The colormap it was loaded with by request (`cmap=`), if any. */
  colormap?: string;
}

/** The subset tab's block selection on the base volume (session state). */
export interface ZarrSubsetState {
  /** The base volume is tiled and exploded, and blocks can be picked. */
  active: boolean;
  /** Blocks along display x, y and z. */
  grid: [number, number, number];
  /** How far apart the blocks are drawn: 1 is touching. */
  explode: number;
  /** The selected block's position in the grid, from 0, or null. */
  block: [number, number, number] | null;
}

/** Progress of a load started from a URL (a zarr store or a remote file). */
export type UrlLoadStatus =
  | { state: "idle" }
  | { state: "loading"; url: string }
  | { state: "error"; url: string; message: string };

/** One store streamed in the zarr view. */
export interface ZarrStream {
  /** The URL the store was asked for by. */
  url: string;
  description: ZarrDescription;
  /** Id of the streamed volume in `nv.volumes`. */
  volumeId: string;
  channel: number;
  timepoint: number;
}

/** Bricks still to arrive for the part of the stream being viewed. */
export interface ZarrProgress {
  remaining: number;
  total: number;
}

export interface ZarrSlice {
  /** Which UI is mounted (see `lib/capabilities.ts`). */
  appMode: FreeBrowseMode;
  /** The zarr view's streams: the base store first, then any overlay. */
  zarrStreams: ZarrStream[];
  /** Set while bricks are arriving; null once the view has settled. */
  zarrProgress: ZarrProgress | null;
  /**
   * Zarr origin by niivue volume id. Entries for volumes that have since been
   * removed are harmless and are not pruned.
   */
  zarrVolumes: Record<string, ZarrVolumeOrigin>;
  /** What is known of each store read into memory, by store URL. */
  zarrDescriptions: Record<string, ZarrDescription>;
  zarrSubset: ZarrSubsetState;
  urlLoadStatus: UrlLoadStatus;
  /** Stores read into memory that the user has not been told about yet. */
  zarrLoadNotices: ZarrLoadNotice[];
  /** Preference: do not show the notice. Persisted. */
  skipZarrLoadNotice: boolean;
  addZarrVolumes: (
    ids: string[],
    origin: ZarrVolumeOrigin,
    description?: ZarrDescription,
  ) => void;
  setZarrSubset: (patch: Partial<ZarrSubsetState>) => void;
  setUrlLoadStatus: (status: UrlLoadStatus) => void;
  setAppMode: (mode: FreeBrowseMode) => void;
  setZarrStreams: (streams: ZarrStream[]) => void;
  setZarrProgress: (progress: ZarrProgress | null) => void;
  /** Queue a notice (one per store; nothing when the user turned them off). */
  addZarrLoadNotice: (notice: ZarrLoadNotice) => void;
  clearZarrLoadNotices: () => void;
  setSkipZarrLoadNotice: (skip: boolean) => void;
}

export const DEFAULT_ZARR_SUBSET: ZarrSubsetState = {
  active: false,
  grid: [2, 2, 2],
  explode: 1.5,
  block: null,
};

export const createZarrSlice: StateCreator<ZarrSlice> = (set) => ({
  appMode: "default",
  zarrStreams: [],
  zarrProgress: null,
  zarrVolumes: {},
  zarrDescriptions: {},
  zarrSubset: DEFAULT_ZARR_SUBSET,
  urlLoadStatus: { state: "idle" },
  zarrLoadNotices: [],
  skipZarrLoadNotice: false,
  addZarrVolumes: (ids, origin, description) =>
    set((state) => ({
      zarrVolumes: {
        ...state.zarrVolumes,
        ...Object.fromEntries(ids.map((id) => [id, origin])),
      },
      ...(description
        ? {
            zarrDescriptions: {
              ...state.zarrDescriptions,
              [origin.url]: description,
            },
          }
        : {}),
    })),
  setZarrSubset: (patch) =>
    set((state) => ({ zarrSubset: { ...state.zarrSubset, ...patch } })),
  setUrlLoadStatus: (urlLoadStatus) => set({ urlLoadStatus }),
  setAppMode: (appMode) => set({ appMode }),
  setZarrStreams: (zarrStreams) => set({ zarrStreams }),
  setZarrProgress: (zarrProgress) => set({ zarrProgress }),
  addZarrLoadNotice: (notice) =>
    set((state) =>
      state.skipZarrLoadNotice
        ? state
        : {
            zarrLoadNotices: [
              ...state.zarrLoadNotices.filter((n) => n.url !== notice.url),
              notice,
            ],
          },
    ),
  clearZarrLoadNotices: () => set({ zarrLoadNotices: [] }),
  setSkipZarrLoadNotice: (skipZarrLoadNotice) => set({ skipZarrLoadNotice }),
});
