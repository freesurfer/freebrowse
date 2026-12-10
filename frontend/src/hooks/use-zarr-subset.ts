import { useCallback, useEffect, useRef, useState } from "react";
import type { NiiVue, VolumeChunkDesc } from "@niivue/niivue";
import { useFreeBrowseStore } from "@/store";
import { sliceTypeMap } from "@/lib/niivue-helpers";
import {
  explodeSpread,
  selectZarrBlock,
  subsetAddress,
  subsetStores,
  type Vec3,
  type ZarrBlockSelection,
  type ZarrSubsetStore,
} from "@/lib/zarr-region";
import type { ViewMode } from "@/store/types";

/** Outline of the selected block: niivue's block-pick demo yellow. */
const OUTLINE = { color: [1, 0.83, 0.28, 1], thickness: 2 };
/** A press that moves further than this before release is a rotate, not a pick. */
const CLICK_SLOP_PX = 4;

/** The sidebar tab the selection belongs to. */
export const SUBSET_TAB = "zarrSubset";

/** View modes that show the 3D render, where the blocks are drawn apart. */
const hasRender = (mode: ViewMode) => mode === "render" || mode === "ACSR";

/** The brick of the base volume's grid at a grid position, if it is tiled. */
function brickAt(nv: NiiVue, block: Vec3): VolumeChunkDesc | undefined {
  return nv.volumes[0]?.chunkPlan?.chunks.find((chunk) =>
    chunk.gridIndex.every((v, a) => v === block[a]),
  );
}

/** Draw the outline around a brick where the render shows it, or clear it. */
function outline(nv: NiiVue, brick: VolumeChunkDesc | undefined): void {
  const matRAS = nv.volumes[0]?.matRAS;
  if (!brick || !matRAS) {
    nv.focusBox = null;
    return;
  }
  // The brick's centre in world space finds it; niivue returns its corners
  // as drawn, moved by the explode.
  const centre = brick.voxelOrigin.map(
    (origin, a) => origin + brick.voxelDims[a] / 2 - 0.5,
  );
  const mm = [0, 1, 2].map(
    (row) =>
      matRAS[row * 4] * centre[0] +
      matRAS[row * 4 + 1] * centre[1] +
      matRAS[row * 4 + 2] * centre[2] +
      matRAS[row * 4 + 3],
  );
  const corners = nv.chunkBrickCornersAt(mm);
  nv.focusBox = corners
    ? { min: corners[0], max: corners[7], ...OUTLINE }
    : null;
}

/**
 * Block selection on the base volume, for the default view's subset tab: the
 * volume is tiled into a grid and drawn exploded in the 3D render (niivue's
 * `vox-block-pick`), and one block is chosen by clicking it or by position.
 *
 * niivue explodes the picture only for a grid on the base volume, so the base
 * must be the one read from a zarr store. Everything is undone on `stop`, and
 * when the base volume changes or the view unmounts.
 *
 * Mounted by the view, not by the tab, so that leaving the tab can end the
 * selection without putting the previous view back: the user stays in the
 * render (to change the contrast so the blocks can be told apart, say).
 */
export type ZarrSubsetControls = ReturnType<typeof useZarrSubset>;

export function useZarrSubset(nvRef: React.RefObject<NiiVue | null>) {
  const subset = useFreeBrowseStore((s) => s.zarrSubset);
  const setSubset = useFreeBrowseStore((s) => s.setZarrSubset);
  const viewMode = useFreeBrowseStore((s) => s.viewerOptions.viewMode);
  const onTab = useFreeBrowseStore((s) => s.activeTab === SUBSET_TAB);
  // Re-read the scene when volumes come and go.
  useFreeBrowseStore((s) => s.volumeVersion);
  const zarrVolumes = useFreeBrowseStore((s) => s.zarrVolumes);
  const zarrDescriptions = useFreeBrowseStore((s) => s.zarrDescriptions);

  const baseId = nvRef.current?.volumes[0]?.id ?? null;
  const origin = baseId ? zarrVolumes[baseId] : undefined;
  const description = origin ? zarrDescriptions[origin.url] : undefined;
  /** The base volume is from a zarr store that can be read by region. */
  const available = !!origin && !!description?.displayAxes;

  const { active, grid, explode, block } = subset;
  // What to put back on stop. `viewMode` is null once the user has chosen
  // another view themselves.
  const restore = useRef<{ viewMode: ViewMode | null; scale: number } | null>(
    null,
  );
  // Bumped when niivue has re-tiled the volume: the bricks are new.
  const [tiling, setTiling] = useState(0);

  const applyViewMode = useCallback(
    (mode: ViewMode) => {
      const nv = nvRef.current;
      const cfg = sliceTypeMap[mode];
      if (!nv || !cfg) return;
      nv.showRender = cfg.showRender;
      nv.sliceType = cfg.sliceType;
    },
    [nvRef],
  );

  const stop = useCallback(() => {
    const nv = nvRef.current;
    const saved = restore.current;
    restore.current = null;
    setSubset({ active: false, block: null });
    if (!nv || !saved) return;
    nv.focusBox = null;
    if (nv.volumes.length > 0) {
      nv.setVolumeChunkExplode(0, null);
      void nv.setVolumeChunkGrid(0, null).catch((error) => {
        console.error("Error removing the block grid:", error);
      });
    }
    nv.scaleMultiplier = saved.scale;
    if (saved.viewMode) applyViewMode(saved.viewMode);
  }, [nvRef, setSubset, applyViewMode]);

  const start = useCallback(() => {
    const nv = nvRef.current;
    if (!nv || !available || restore.current) return;
    restore.current = {
      viewMode: useFreeBrowseStore.getState().viewerOptions.viewMode,
      scale: nv.scaleMultiplier,
    };
    applyViewMode("render");
    setSubset({ active: true, block: null });
  }, [nvRef, available, setSubset, applyViewMode]);

  // Tile the base volume. niivue may raise a count (a brick has a size
  // limit), so the grid is read back. The plan is in place as soon as the
  // call is made; its promise waits for every brick to be drawn, which is
  // longer than the controls should wait.
  const gridKey = grid.join(",");
  useEffect(() => {
    const nv = nvRef.current;
    if (!active || !nv || nv.volumes.length === 0) return;
    nv.setVolumeChunkGrid(0, grid).catch((error) => {
      console.error("Error tiling the volume into blocks:", error);
    });
    const actual = nv.volumes[0]?.chunkPlan?.gridDims;
    if (actual && actual.join(",") !== gridKey) {
      setSubset({ grid: [...actual] });
      return; // runs again with the grid niivue made
    }
    setTiling((n) => n + 1);
    // `grid` is followed through `gridKey`.
  }, [nvRef, active, gridKey, baseId, setSubset]); // eslint-disable-line react-hooks/exhaustive-deps

  // Draw the blocks apart, shrink the render to keep them in frame, and
  // outline the selected one where it now sits.
  const blockKey = block ? block.join(",") : "";
  useEffect(() => {
    const nv = nvRef.current;
    if (!active || !nv || !restore.current || tiling === 0) return;
    nv.setVolumeChunkExplode(0, {
      enabled: true,
      scale: [explode, explode, explode],
    });
    nv.scaleMultiplier = restore.current.scale / explodeSpread(grid, explode);
    outline(nv, block ? brickAt(nv, block) : undefined);
    // `grid` and `block` are followed through `tiling` and `blockKey`.
  }, [nvRef, active, explode, tiling, blockKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A click on a block selects it. Listening on the window keeps working
  // when niivue replaces its canvas (a backend switch).
  useEffect(() => {
    if (!active) return;
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => {
      down =
        event.target === nvRef.current?.canvas && event.button === 0
          ? { x: event.clientX, y: event.clientY }
          : null;
    };
    const onClick = (event: MouseEvent) => {
      const nv = nvRef.current;
      const from = down;
      down = null;
      if (!nv || !from || event.target !== nv.canvas) return;
      if (
        Math.hypot(event.clientX - from.x, event.clientY - from.y) >
        CLICK_SLOP_PX
      )
        return;
      const pick = nv.pickExplodedBlock(event.clientX, event.clientY);
      if (!pick || pick.volumeIndex !== 0) return;
      const brick = nv.volumes[0]?.chunkPlan?.chunks[pick.chunkIndex];
      if (brick) setSubset({ block: [...brick.gridIndex] });
    };
    window.addEventListener("pointerdown", onDown, { capture: true });
    window.addEventListener("click", onClick, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", onDown, { capture: true });
      window.removeEventListener("click", onClick, { capture: true });
    };
  }, [nvRef, active, setSubset]);

  // The blocks are only drawn apart in the 3D render: a view without it,
  // chosen by the user, ends the selection and is left as chosen.
  const sawRender = useRef(false);
  useEffect(() => {
    if (!active) {
      sawRender.current = false;
    } else if (hasRender(viewMode)) {
      sawRender.current = true;
    } else if (sawRender.current && restore.current) {
      restore.current.viewMode = null;
      stop();
    }
  }, [active, viewMode, stop]);

  // Another sidebar tab ends the selection too, and leaves the view where it
  // is: the blocks close up, the render stays.
  useEffect(() => {
    if (!active || onTab || !restore.current) return;
    restore.current.viewMode = null;
    stop();
  }, [active, onTab, stop]);

  // The grid lives on the base volume: when that is another volume (removed,
  // reordered) or no longer a readable store, there is nothing to select on.
  const startedOn = useRef<string | null>(null);
  useEffect(() => {
    if (!active) {
      startedOn.current = null;
    } else if (startedOn.current === null) {
      startedOn.current = baseId;
    } else if (startedOn.current !== baseId || !available) {
      stop();
    }
  }, [active, baseId, available, stop]);

  // The view going away (a change of mode) ends it.
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => () => stopRef.current(), []);

  // What the selected block would load.
  let selection: ZarrBlockSelection | null = null;
  const nv = nvRef.current;
  const brick = active && block && nv && tiling > 0 ? brickAt(nv, block) : undefined;
  if (brick && origin && description) {
    try {
      selection = selectZarrBlock(description, origin, {
        origin: [...brick.voxelOrigin],
        dims: [...brick.voxelDims],
      });
    } catch (error) {
      console.error("Error working out the block's region:", error);
    }
  }

  // What "Load this block" opens: every store on the base's grid, cut to
  // the block.
  let load: {
    address: string;
    stores: ZarrSubsetStore[];
    leftOut: string[];
  } | null = null;
  if (selection && nv) {
    try {
      const { stores, leftOut } = subsetStores(
        nv.volumes,
        zarrVolumes,
        zarrDescriptions,
        selection.region,
      );
      if (stores.length > 0)
        load = {
          address: subsetAddress(stores, window.location.href),
          stores,
          leftOut,
        };
    } catch (error) {
      console.error("Error working out what the block would load:", error);
    }
  }

  const setGrid = useCallback(
    (axis: number, count: number) => {
      const next = [...useFreeBrowseStore.getState().zarrSubset.grid] as Vec3;
      next[axis] = count;
      // The bricks change, so a selection would point at another piece.
      setSubset({ grid: next, block: null });
    },
    [setSubset],
  );
  const setBlock = useCallback(
    (axis: number, position: number) => {
      const current = useFreeBrowseStore.getState().zarrSubset.block;
      const next = [...(current ?? [0, 0, 0])] as Vec3;
      next[axis] = position;
      setSubset({ block: next });
    },
    [setSubset],
  );
  const setExplode = useCallback(
    (value: number) => setSubset({ explode: value }),
    [setSubset],
  );
  const clearBlock = useCallback(() => setSubset({ block: null }), [setSubset]);

  return {
    /** The base volume is from a zarr store that can be read by region. */
    available,
    /** The level the base volume is loaded at, when it is from a store. */
    origin,
    active,
    grid,
    explode,
    block,
    selection,
    /** The new window's address for the selected block, and what it takes. */
    load,
    start,
    stop,
    setGrid,
    setExplode,
    setBlock,
    clearBlock,
  };
}
