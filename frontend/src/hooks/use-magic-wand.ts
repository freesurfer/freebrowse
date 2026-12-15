import { useEffect, useRef } from "react";
import {
  magicWandRegion,
  type MagicWandOptions,
  type MagicWandRegion,
} from "@niivue/nv-ext-drawing";
import type {
  BackgroundVolumeAccess,
  DrawingChangedDetail,
  NiiVue,
  NVExtensionContext,
  SlicePointerEvent,
  VoxelBox,
} from "@niivue/niivue";
import { useFreeBrowseStore } from "@/store";
import type { DrawingOptions } from "@/store/types";

/**
 * Magic-wand (click-to-segment) rebuilt on `@niivue/nv-ext-drawing` (Phase 4c):
 * an intensity flood-fill seeded from the pointer, painted into the active
 * drawing layer, honoring the store's threshold / 2D-only / max-distance params.
 * niivue-mono has grown its own click-to-segment wand since (`draw.isClickToSegment`),
 * but the extension is what gives us the hover preview and the max-distance
 * limit, so FreeBrowse stays on it.
 *
 * **Only the wand's reach is touched.** The max distance (and 2D-only) keep the
 * fill inside a box around the seed. `magicWandRegion` copies just that box of
 * the drawing and of the image to its worker, and `ctx.drawing.updateRegion`
 * writes back and redraws just that box, so a fill costs the same on a volume of
 * any size (a whole-volume round trip took about half a second per preview on a
 * 1057x1024x116 zarr subregion). The image is read with
 * `ctx.backgroundVolume.imgRASRegion`, never `imgRAS`, which would make a
 * Float32 copy of the whole volume. The worker is copy-based (postMessage): no
 * COOP/COEP headers, works in every build target incl. `file://`.
 *
 * **Hover preview (4c.2):** the fill previews live as the pointer moves and only
 * commits on click. niivue-mono has no separate preview overlay — the preview
 * *is* the drawing bitmap, temporarily. We keep the preview's box with the
 * drawing in it before and after the fill. Each new preview floods from the
 * drawing *without* the current preview (so previews don't accumulate), then
 * replaces it in one frame; leaving writes the "before" voxels back, clicking
 * makes the preview permanent. Writes go through `ctx.drawing.updateRegion`,
 * which emits `drawingChanged {action:'update'}` — the store adapter repaints,
 * so no adapter change is needed here.
 *
 * **Undo:** every committed fill pushes one undo snapshot first
 * (`ctx.drawing.pushUndo()`), so the drawing tab's Undo reverts a wand fill like
 * a pen stroke. Previews never push. On the preview-then-click path the preview
 * is already in the drawing, so the commit puts the pre-preview voxels back,
 * pushes, then re-applies it.
 */

// The extension measures max distance in mm scaled by the voxel size it is
// handed. FreeBrowse's limit is in voxels (mm is meaningless across zarr pyramid
// levels and for anisotropic data), so the wand always gets a unit voxel size.
const UNIT_VOXEL_SIZE: [number, number, number] = [1, 1, 1];

function buildWandOptions(
  opts: DrawingOptions,
  bg: BackgroundVolumeAccess,
  sliceType: number,
): MagicWandOptions {
  return {
    thresholdMode: "auto", // bright/dark auto-picked around the seed via calMin/calMax
    percent: opts.magicWandThresholdPercent, // == old clickToSegmentPercent
    calMin: bg.calMin,
    calMax: bg.calMax,
    maxDistanceMM: opts.magicWandMaxDistanceVox, // voxels, see UNIT_VOXEL_SIZE
    is2D: opts.magicWand2dOnly,
    sliceAxis: sliceType, // 0/1/2 axial/coronal/sagittal, matches sliceType
    penValue: opts.penValue, // wand writes the current pen value
  };
}

/**
 * Flood from the drawing layer's *current* bitmap, within the wand's reach.
 * Resolves with the box and its voxels before/after the fill; nothing is written
 * to the drawing. Null without a drawing layer or volume, or for a seed outside
 * the volume. The drawing and image are read before the promise is returned.
 */
function fillRegion(
  ctx: NVExtensionContext,
  opts: DrawingOptions,
  seed: [number, number, number],
  sliceType: number,
): Promise<MagicWandRegion | null> {
  const bg = ctx.backgroundVolume;
  const drawing = ctx.drawing;
  if (!bg || !drawing) return Promise.resolve(null);
  return magicWandRegion(
    seed,
    drawing.bitmap,
    drawing.dims,
    (box) => bg.imgRASRegion(box),
    buildWandOptions(opts, bg, sliceType),
    UNIT_VOXEL_SIZE,
  );
}

/** Copy a box-shaped block (x fastest) into a whole-volume bitmap, in place. */
function writeBox(
  bitmap: Uint8Array,
  dims: { dimX: number; dimY: number },
  box: VoxelBox,
  voxels: Uint8Array,
): void {
  const sx = box.max[0] - box.min[0] + 1;
  let src = 0;
  for (let z = box.min[2]; z <= box.max[2]; z++) {
    for (let y = box.min[1]; y <= box.max[1]; y++) {
      const dst = box.min[0] + dims.dimX * (y + dims.dimY * z);
      bitmap.set(voxels.subarray(src, src + sx), dst);
      src += sx;
    }
  }
}

/**
 * Flood from the drawing layer's *current* bitmap and apply the result. Used for
 * the one-shot commit path (a click with no preceding hover preview). Exported
 * for unit testing against a fake ctx. Guards on drawing/volume so a click before
 * a layer/volume exists is a no-op.
 */
export async function runMagicWand(
  ctx: NVExtensionContext,
  opts: DrawingOptions,
  seed: [number, number, number],
  sliceType: number,
): Promise<void> {
  const drawing = ctx.drawing;
  const region = await fillRegion(ctx, opts, seed, sliceType);
  if (!drawing || !region) return;
  drawing.pushUndo(); // one snapshot per committed fill
  drawing.updateRegion(region.box, region.voxels);
}

/**
 * Wires the wand engine to the niivue instance. One extension context per
 * instance; params are read imperatively at event time (so changing them never
 * re-subscribes).
 */
export function useMagicWand(nvRef: React.RefObject<NiiVue | null>): void {
  // The preview now in the drawing: its box, and the drawing in that box before
  // and after the fill (null = no active preview; the drawing is the truth).
  const previewRef = useRef<MagicWandRegion | null>(null);
  // One worker call in flight at a time; latest hovered seed waits its turn.
  const busyRef = useRef(false);
  const pendingRef = useRef<{
    seed: [number, number, number];
    sliceType: number;
  } | null>(null);
  // Bumped on leave / external edit; a preview whose gen changed mid-flight is
  // discarded instead of painting a stale region.
  const genRef = useRef(0);

  useEffect(() => {
    const nv = nvRef.current;
    if (!nv) return;
    const ctx = nv.createExtensionContext();
    const opts = () => useFreeBrowseStore.getState().drawingOptions;

    // Flood from the drawing without its current preview, then swap previews.
    const previewAt = async (
      seed: [number, number, number],
      sliceType: number,
    ): Promise<void> => {
      const drawing = ctx.drawing;
      if (!drawing) return;
      const myGen = genRef.current;
      // The wand reads its box before returning the promise: take the current
      // preview out for just that long, so the fill starts from the committed
      // drawing. The bitmap ends up unchanged, so nothing is redrawn.
      const shown = previewRef.current;
      if (shown) writeBox(drawing.bitmap, drawing.dims, shown.box, shown.before);
      const pending = fillRegion(ctx, opts(), seed, sliceType);
      if (shown) writeBox(drawing.bitmap, drawing.dims, shown.box, shown.voxels);
      const region = await pending;
      if (!region || myGen !== genRef.current) return; // left / invalidated mid-flight
      // Old preview out, new one in: both land in the same frame (no flicker).
      if (shown) drawing.updateRegion(shown.box, shown.before);
      drawing.updateRegion(region.box, region.voxels);
      previewRef.current = region;
    };

    // Process the latest pending position; re-pump when the worker frees up.
    const pump = (): void => {
      if (busyRef.current) return;
      const p = pendingRef.current;
      if (!p) return;
      pendingRef.current = null;
      busyRef.current = true;
      void previewAt(p.seed, p.sliceType).finally(() => {
        busyRef.current = false;
        pump();
      });
    };

    const onMove = (e: CustomEvent<SlicePointerEvent>): void => {
      if (opts().mode !== "wand") return;
      if (!ctx.drawing || !ctx.backgroundVolume) return;
      pendingRef.current = {
        seed: e.detail.voxel,
        sliceType: e.detail.sliceType,
      };
      pump();
    };

    const onLeave = (): void => {
      genRef.current++; // discard any in-flight preview
      pendingRef.current = null;
      const shown = previewRef.current;
      previewRef.current = null;
      if (shown) ctx.drawing?.updateRegion(shown.box, shown.before); // clear the preview
    };

    const onUp = (e: CustomEvent<SlicePointerEvent>): void => {
      if (opts().mode !== "wand") return;
      if (!ctx.drawing || !ctx.backgroundVolume) return;
      pendingRef.current = null;
      const shown = previewRef.current;
      if (shown) {
        // An active preview already shows the fill at this location — commit
        // it. The preview is already in the drawing, so to make the commit
        // undoable: put the pre-preview voxels back, push the undo snapshot,
        // re-apply the preview. An in-flight preview was computed from the
        // drawing before this commit, so it is discarded.
        const drawing = ctx.drawing;
        genRef.current++;
        previewRef.current = null;
        drawing.updateRegion(shown.box, shown.before);
        drawing.pushUndo();
        drawing.updateRegion(shown.box, shown.voxels);
      } else if (!busyRef.current) {
        // No hover preview happened (e.g. a bare click) — one-shot commit.
        busyRef.current = true;
        void runMagicWand(
          ctx,
          opts(),
          e.detail.voxel,
          e.detail.sliceType,
        ).finally(() => {
          busyRef.current = false;
        });
      }
    };

    // External drawing edits (undo/close/load) invalidate the preview: the
    // drawing no longer holds it. Our own preview/commit updates use action
    // 'update', which we ignore.
    const onDrawingChanged = (e: CustomEvent<DrawingChangedDetail>): void => {
      if (e.detail?.action === "update") return;
      genRef.current++;
      previewRef.current = null;
    };

    ctx.on("slicePointerMove", onMove);
    ctx.on("slicePointerUp", onUp);
    ctx.on("slicePointerLeave", onLeave);
    ctx.on("drawingChanged", onDrawingChanged);
    return () => ctx.dispose();
  }, [nvRef]);
}
