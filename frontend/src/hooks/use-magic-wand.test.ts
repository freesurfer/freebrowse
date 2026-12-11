import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

// magicWandRegion spawns a Web Worker (?worker&inline) — unavailable under
// happy-dom, so mock the module and drive the orchestration with a deterministic
// result.
vi.mock("@niivue/nv-ext-drawing", () => ({ magicWandRegion: vi.fn() }));

import { magicWandRegion } from "@niivue/nv-ext-drawing";
import { NiiVue } from "@/__mocks__/niivue";
import { useFreeBrowseStore } from "@/store";
import type { DrawingOptions } from "@/store/types";
import { runMagicWand, useMagicWand } from "./use-magic-wand";

const mockedMagicWand = vi.mocked(magicWandRegion);

// The first row of the mock's 2x2x2 drawing: two voxels.
const BOX = { min: [0, 0, 0], max: [1, 0, 0] } as {
  min: [number, number, number];
  max: [number, number, number];
};

/** What magicWandRegion resolves with: BOX before and after the fill. */
const wandResult = (voxels: number[], before: number[] = [0, 0]) => ({
  box: BOX,
  voxels: new Uint8Array(voxels),
  before: new Uint8Array(before),
  result: {
    filledCount: 0,
    seedIntensity: 0,
    intensityMin: 0,
    intensityMax: 0,
  },
});

const DEFAULT: DrawingOptions = {
  enabled: true,
  mode: "wand",
  penValue: 7,
  penFill: true,
  penErases: false,
  opacity: 1.0,
  colormap: "draw",
  magicWand2dOnly: true,
  magicWandMaxDistanceVox: 15,
  magicWandThresholdPercent: 0.05,
  filename: "drawing.nii.gz",
};

/** Fake extension context shaped like the fields runMagicWand reads. */
function fakeCtx(opts: { drawing?: boolean; volume?: boolean } = {}) {
  const calls: string[] = [];
  const updateRegion = vi.fn(() => {
    calls.push("updateRegion");
  });
  const pushUndo = vi.fn(() => {
    calls.push("pushUndo");
  });
  const drawing =
    (opts.drawing ?? true)
      ? {
          bitmap: new Uint8Array(8),
          dims: { dimX: 2, dimY: 2, dimZ: 2 },
          voxelSizeMM: [0.5, 0.5, 2] as [number, number, number],
          updateRegion,
          pushUndo,
        }
      : null;
  const imgRASRegion = vi.fn(() => new Float32Array(2));
  const backgroundVolume =
    (opts.volume ?? true)
      ? {
          // Reading imgRAS would copy the whole volume: the wand must not.
          get imgRAS(): never {
            throw new Error("imgRAS read");
          },
          imgRASRegion,
          calMin: 10,
          calMax: 200,
          dims: { dimX: 2, dimY: 2, dimZ: 2 },
          voxelSizeMM: [0.5, 0.5, 2] as [number, number, number],
        }
      : null;
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ctx: { drawing, backgroundVolume } as any,
    updateRegion,
    imgRASRegion,
    pushUndo,
    calls,
  };
}

describe("runMagicWand — orchestration", () => {
  beforeEach(() => {
    mockedMagicWand.mockReset();
  });

  test("builds MagicWandOptions from drawingOptions + volume, applies result", async () => {
    const returned = wandResult([9, 9]);
    mockedMagicWand.mockResolvedValue(returned);
    const { ctx, updateRegion, imgRASRegion } = fakeCtx();

    await runMagicWand(ctx, DEFAULT, [1, 2, 3], 2);

    expect(mockedMagicWand).toHaveBeenCalledTimes(1);
    const [seed, bitmap, dims, image, options, voxelSizeMM] =
      mockedMagicWand.mock.calls[0];
    expect(seed).toEqual([1, 2, 3]);
    expect(bitmap).toBe(ctx.drawing.bitmap);
    expect(dims).toEqual({ dimX: 2, dimY: 2, dimZ: 2 });
    // The image is handed over as a reader of one box, not as a whole volume.
    (image as (box: typeof BOX) => Float32Array | null)(BOX);
    expect(imgRASRegion).toHaveBeenCalledWith(BOX);
    expect(voxelSizeMM).toEqual([1, 1, 1]); // max distance is in voxels, not mm
    expect(options).toMatchObject({
      thresholdMode: "auto",
      percent: 0.05,
      calMin: 10,
      calMax: 200,
      maxDistanceMM: 15,
      is2D: true,
      sliceAxis: 2, // == sliceType passed in
      penValue: 7,
    });
    expect(updateRegion).toHaveBeenCalledWith(BOX, returned.voxels);
  });

  test("sliceAxis follows the clicked sliceType", async () => {
    mockedMagicWand.mockResolvedValue(wandResult([1, 1]));
    const { ctx } = fakeCtx();
    await runMagicWand(ctx, DEFAULT, [0, 0, 0], 1);
    expect(mockedMagicWand.mock.calls[0][4]).toMatchObject({ sliceAxis: 1 });
  });

  test("pushes one undo snapshot, before the fill is applied", async () => {
    mockedMagicWand.mockResolvedValue(wandResult([1, 1]));
    const { ctx, pushUndo, calls } = fakeCtx();
    await runMagicWand(ctx, DEFAULT, [0, 0, 0], 0);
    expect(pushUndo).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["pushUndo", "updateRegion"]); // snapshot the pre-fill bitmap
  });

  test("a seed outside the volume (null region) changes nothing", async () => {
    mockedMagicWand.mockResolvedValue(null);
    const { ctx, updateRegion, pushUndo } = fakeCtx();
    await runMagicWand(ctx, DEFAULT, [9, 9, 9], 0);
    expect(updateRegion).not.toHaveBeenCalled();
    expect(pushUndo).not.toHaveBeenCalled();
  });

  test("no-op without a drawing layer", async () => {
    const { ctx, pushUndo } = fakeCtx({ drawing: false });
    await runMagicWand(ctx, DEFAULT, [0, 0, 0], 0);
    expect(mockedMagicWand).not.toHaveBeenCalled();
    expect(pushUndo).not.toHaveBeenCalled();
  });

  test("no-op without a background volume", async () => {
    const { ctx, updateRegion } = fakeCtx({ volume: false });
    await runMagicWand(ctx, DEFAULT, [0, 0, 0], 0);
    expect(mockedMagicWand).not.toHaveBeenCalled();
    expect(updateRegion).not.toHaveBeenCalled();
  });
});

describe("useMagicWand — slicePointerUp wiring", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const refOf = (nv: NiiVue) => ({ current: nv }) as any;

  const emitClick = async (nv: NiiVue, voxel: number[], sliceType: number) =>
    act(async () => {
      nv.emit("slicePointerUp", { voxel, sliceType });
      await Promise.resolve();
    });

  beforeEach(() => {
    mockedMagicWand.mockReset();
    mockedMagicWand.mockResolvedValue(wandResult([1, 1]));
    useFreeBrowseStore.setState({ drawingOptions: { ...DEFAULT } });
  });

  test("wand mode: a slice click seeds magicWand with the clicked voxel/axis", async () => {
    const nv = new NiiVue();
    nv.volumes.push({ id: "vol-0" });
    nv.createEmptyDrawing();
    renderHook(() => useMagicWand(refOf(nv)));

    await emitClick(nv, [4, 5, 6], 1);

    expect(mockedMagicWand).toHaveBeenCalledTimes(1);
    expect(mockedMagicWand.mock.calls[0][0]).toEqual([4, 5, 6]);
    expect(mockedMagicWand.mock.calls[0][4]).toMatchObject({ sliceAxis: 1 });
  });

  test("non-wand mode: click is ignored", async () => {
    useFreeBrowseStore.setState({
      drawingOptions: { ...DEFAULT, mode: "pen" },
    });
    const nv = new NiiVue();
    nv.volumes.push({ id: "vol-0" });
    nv.createEmptyDrawing();
    renderHook(() => useMagicWand(refOf(nv)));

    await emitClick(nv, [0, 0, 0], 0);
    expect(mockedMagicWand).not.toHaveBeenCalled();
  });

  test("no drawing layer: click is ignored", async () => {
    const nv = new NiiVue();
    nv.volumes.push({ id: "vol-0" }); // volume present, but no drawing layer
    renderHook(() => useMagicWand(refOf(nv)));

    await emitClick(nv, [0, 0, 0], 0);
    expect(mockedMagicWand).not.toHaveBeenCalled();
  });

  test("teardown removes the subscription", async () => {
    const nv = new NiiVue();
    nv.volumes.push({ id: "vol-0" });
    nv.createEmptyDrawing();
    const { unmount } = renderHook(() => useMagicWand(refOf(nv)));

    unmount();
    await emitClick(nv, [0, 0, 0], 0);
    expect(mockedMagicWand).not.toHaveBeenCalled();
  });
});

describe("useMagicWand — hover preview (4c.2)", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const refOf = (nv: NiiVue) => ({ current: nv }) as any;

  const move = (nv: NiiVue, voxel: number[], sliceType = 0) =>
    act(async () => {
      nv.emit("slicePointerMove", { voxel, sliceType });
      await Promise.resolve();
    });

  /** A ready-to-draw instance: one volume + an active drawing layer, wired. */
  function ready(): NiiVue {
    const nv = new NiiVue();
    nv.volumes.push({ id: "vol-0" });
    nv.createEmptyDrawing();
    renderHook(() => useMagicWand(refOf(nv)));
    return nv;
  }

  beforeEach(() => {
    mockedMagicWand.mockReset();
    mockedMagicWand.mockResolvedValue(wandResult([7, 7]));
    useFreeBrowseStore.setState({ drawingOptions: { ...DEFAULT } });
  });

  test("hover previews the fill at the pointer", async () => {
    const nv = ready();
    await move(nv, [1, 1, 1]);
    expect(mockedMagicWand).toHaveBeenCalledTimes(1);
    expect(mockedMagicWand.mock.calls[0][0]).toEqual([1, 1, 1]);
  });

  test("previews flood from the committed drawing, not the prior preview", async () => {
    const nv = ready();
    // What the wand reads from the drawing's box at the moment it is called.
    const read: number[][] = [];
    let bitmap: Uint8Array | null = null;
    mockedMagicWand.mockImplementation(async (_seed, drawBitmap) => {
      bitmap = drawBitmap;
      read.push([...drawBitmap.subarray(0, 2)]);
      return wandResult([7, 7]);
    });
    await act(async () => {
      nv.emit("slicePointerMove", { voxel: [1, 1, 1], sliceType: 0 });
      nv.emit("slicePointerMove", { voxel: [2, 2, 2], sliceType: 0 });
    });
    await vi.waitFor(() => expect(mockedMagicWand).toHaveBeenCalledTimes(2));
    expect(mockedMagicWand.mock.calls[1][0]).toEqual([2, 2, 2]);
    // The second fill starts from the empty drawing, though the drawing holds
    // the first preview both before and after that call.
    expect(read).toEqual([
      [0, 0],
      [0, 0],
    ]);
    expect([...bitmap!.subarray(0, 2)]).toEqual([7, 7]);
  });

  test("a new preview replaces the old one: old box restored, new box written", async () => {
    const nv = ready();
    const ctxUpdates: [unknown, number[]][] = [];
    nv.addEventListener("drawingRegion", (e) => {
      const { box, voxels } = (e as CustomEvent).detail;
      ctxUpdates.push([box, [...voxels]]);
    });
    await move(nv, [1, 1, 1]);
    await vi.waitFor(() => expect(ctxUpdates).toHaveLength(1));
    mockedMagicWand.mockResolvedValue(wandResult([0, 7]));
    await move(nv, [2, 2, 2]);
    await vi.waitFor(() => expect(ctxUpdates).toHaveLength(3));
    expect(ctxUpdates).toEqual([
      [BOX, [7, 7]], // first preview
      [BOX, [0, 0]], // ... taken out
      [BOX, [0, 7]], // second preview
    ]);
  });

  test("leave restores the committed bitmap (clears the preview)", async () => {
    const nv = ready();
    const updates: (string | undefined)[] = [];
    nv.addEventListener("drawingChanged", (e) =>
      updates.push((e as CustomEvent).detail?.action),
    );
    await move(nv, [1, 1, 1]);
    await vi.waitFor(() =>
      expect(updates.filter((a) => a === "update")).toHaveLength(1),
    );
    await act(async () => {
      nv.emit("slicePointerLeave");
      await Promise.resolve();
    });
    expect(updates.filter((a) => a === "update")).toHaveLength(2); // preview + restore
  });

  test("click after a preview commits by keeping it (no extra flood), with one undo snapshot", async () => {
    const nv = ready();
    const updates: (string | undefined)[] = [];
    nv.addEventListener("drawingChanged", (e) =>
      updates.push((e as CustomEvent).detail?.action),
    );
    await move(nv, [1, 1, 1]);
    await vi.waitFor(() => expect(mockedMagicWand).toHaveBeenCalledTimes(1));
    expect(nv.undoPushes).toBe(0); // previews never push
    await act(async () => {
      nv.emit("slicePointerUp", { voxel: [1, 1, 1], sliceType: 0 });
      await Promise.resolve();
    });
    expect(mockedMagicWand).toHaveBeenCalledTimes(1); // kept, not recomputed
    expect(nv.undoPushes).toBe(1); // ... but made undoable:
    // preview, then restore the pre-preview voxels, push, re-apply the preview.
    expect(updates.filter((a) => a === "update")).toHaveLength(3);
  });

  test("external drawing edit (undo) drops the preview so leave won't clobber", async () => {
    const nv = ready();
    const actions: (string | undefined)[] = [];
    nv.addEventListener("drawingChanged", (e) =>
      actions.push((e as CustomEvent).detail?.action),
    );
    await move(nv, [1, 1, 1]);
    await vi.waitFor(() => expect(actions).toContain("update")); // preview applied

    await act(async () => {
      nv.drawUndo(); // external edit → drawingChanged 'undo' → snapshot invalidated
    });
    const before = actions.filter((a) => a === "update").length;
    await act(async () => {
      nv.emit("slicePointerLeave");
      await Promise.resolve();
    });
    // The preview was dropped, so leave restores nothing (no extra 'update').
    expect(actions.filter((a) => a === "update")).toHaveLength(before);
  });
});
