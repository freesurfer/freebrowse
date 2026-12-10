import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@niivue/niivue", () => import("@/__mocks__/niivue"));

import { NiiVue, SHOW_RENDER } from "@/__mocks__/niivue";
import { useFreeBrowseStore } from "@/store";
import { DEFAULT_ZARR_SUBSET } from "@/store/zarr-slice";
import type { ZarrDescription } from "@/lib/zarr";
import type { ViewMode } from "@/store/types";
import { SUBSET_TAB, useZarrSubset } from "./use-zarr-subset";

type Ref = Parameters<typeof useZarrSubset>[0];
/** Mount the hook on a viewer. One ref for the mount, as a component holds. */
function mount(nv: NiiVue) {
  const ref = { current: nv } as unknown as Ref;
  return renderHook(() => useZarrSubset(ref));
}

/** A two-level store, y and z turned, as the loader describes it. */
const description: ZarrDescription = {
  url: "https://host/a.zarr",
  name: "a",
  levels: [
    { level: 0, dims: [80, 40, 40], spacingUm: [1, 1, 1], dtype: "uint8", channelBytes: 128000 },
    { level: 1, dims: [40, 20, 20], spacingUm: [2, 2, 2], dtype: "uint8", channelBytes: 16000 },
  ],
  channels: ["c"],
  timepoints: 1,
  defaultLevel: 1,
  displayAxes: [
    { axis: 0, flip: false },
    { axis: 1, flip: true },
    { axis: 2, flip: true },
  ],
};

const setViewMode = (viewMode: ViewMode) =>
  act(() =>
    useFreeBrowseStore
      .getState()
      .setViewerOptions((options) => ({ ...options, viewMode })),
  );

/** A viewer whose base volume is level 1 of that store, shown in ACS. */
function viewer() {
  const nv = new NiiVue();
  const canvas = document.createElement("canvas");
  document.body.appendChild(canvas);
  nv.canvas = canvas;
  nv.volumes.push({
    id: "base",
    dimsRAS: [3, 40, 20, 20],
    // 2 units a voxel, origin at 100, 200, 300.
    matRAS: [2, 0, 0, 100, 0, 2, 0, 200, 0, 0, 2, 300, 0, 0, 0, 1],
  });
  nv.scaleMultiplier = 1;
  useFreeBrowseStore.setState({
    zarrVolumes: {
      base: { url: description.url, level: 1, levelCount: 2, spacingUm: [2, 2, 2] },
    },
    zarrDescriptions: { [description.url]: description },
  });
  return { nv, canvas };
}

/** Press and release on the canvas, `moved` pixels apart. */
function click(canvas: HTMLCanvasElement, moved = 0) {
  canvas.dispatchEvent(
    new MouseEvent("pointerdown", { clientX: 10, clientY: 10, button: 0, bubbles: true }),
  );
  canvas.dispatchEvent(
    new MouseEvent("click", { clientX: 10 + moved, clientY: 10, button: 0, bubbles: true }),
  );
}

const chunkOf = (nv: NiiVue) => nv.volumes[0] as { chunkPlan?: { gridDims: number[] }; chunkExplode?: { scale: number[] } };

beforeEach(() => {
  const initial = useFreeBrowseStore.getInitialState();
  useFreeBrowseStore.setState({
    zarrSubset: DEFAULT_ZARR_SUBSET,
    zarrVolumes: {},
    zarrDescriptions: {},
    viewerOptions: { ...initial.viewerOptions, viewMode: "ACS" },
    activeTab: SUBSET_TAB,
  });
});
afterEach(() => {
  document.body.innerHTML = "";
});

describe("useZarrSubset", () => {
  test("is available only when the base volume is from a readable store", () => {
    const { nv } = viewer();
    expect(mount(nv).result.current.available).toBe(true);

    nv.volumes.unshift({ id: "nifti", dimsRAS: [3, 8, 8, 8] });
    expect(mount(nv).result.current.available).toBe(false);
    nv.volumes.shift();

    useFreeBrowseStore.setState({
      zarrDescriptions: { [description.url]: { ...description, displayAxes: undefined } },
    });
    const { result } = mount(nv);
    expect(result.current.available).toBe(false);
    act(() => result.current.start());
    expect(result.current.active).toBe(false);
  });

  test("start shows the render with the base volume as exploded blocks", () => {
    const { nv } = viewer();
    const { result } = mount(nv);
    act(() => result.current.start());
    expect(result.current.active).toBe(true);
    expect(nv.sliceType).toBe(4);
    expect(nv.showRender).toBe(SHOW_RENDER.ALWAYS);
    expect(chunkOf(nv).chunkPlan?.gridDims).toEqual([2, 2, 2]);
    expect(chunkOf(nv).chunkExplode).toEqual({ enabled: true, scale: [1.5, 1.5, 1.5] });
    // Two blocks at 1.5 reach 1.25 times as far: shrunk to stay in frame.
    expect(nv.scaleMultiplier).toBeCloseTo(0.8);
    expect(result.current.selection).toBeNull();
  });

  test("a click on a block selects it; a drag does not", () => {
    const { nv, canvas } = viewer();
    const { result } = mount(nv);
    act(() => result.current.start());
    const pick = vi.spyOn(nv, "pickExplodedBlock");
    nv.nextBlockPick = { volumeIndex: 0, chunkIndex: 3 }; // grid position 1, 1, 0

    act(() => click(canvas, 40));
    expect(pick).not.toHaveBeenCalled();
    expect(result.current.block).toBeNull();

    act(() => click(canvas));
    expect(pick).toHaveBeenCalledWith(10, 10);
    expect(result.current.block).toEqual([1, 1, 0]);

    // Nothing under the pointer keeps the selection.
    nv.nextBlockPick = null;
    act(() => click(canvas));
    expect(result.current.block).toEqual([1, 1, 0]);
  });

  test("the selection is the block as a region of the store, and its level", () => {
    const { nv } = viewer();
    const { result } = mount(nv);
    act(() => result.current.start());
    act(() => result.current.setBlock(0, 1));
    // Display block 1, 0, 0 of level 1: x 20..40, y and z 0..10, turned in the store.
    expect(result.current.block).toEqual([1, 0, 0]);
    expect(result.current.selection).toMatchObject({
      region: [
        [40, 80],
        [20, 40],
        [20, 40],
      ],
      level: 0,
      box: { origin: [40, 0, 0], dims: [40, 20, 20] },
      bytes: 16000,
    });
  });

  test("a block of a region volume counts from where the region sits", () => {
    const { nv } = viewer();
    useFreeBrowseStore.setState({
      zarrVolumes: {
        base: {
          url: description.url,
          level: 1,
          levelCount: 2,
          spacingUm: [2, 2, 2],
          region: [[0, 80], [0, 40], [0, 40]],
          // The upper display z half of level 1.
          box: { origin: [0, 0, 10], dims: [40, 20, 10] },
        },
      },
    });
    (nv.volumes[0] as { dimsRAS: number[] }).dimsRAS = [3, 40, 20, 10];
    const { result } = mount(nv);
    act(() => result.current.start());
    act(() => result.current.setBlock(2, 1));
    // Display z block 1 of the volume is level 1 z 15..20: store z 0..10.
    expect(result.current.selection?.region).toEqual([
      [0, 40],
      [20, 40],
      [0, 10],
    ]);
  });

  test("load is the new window's address for the block, with every store on the grid", () => {
    const { nv } = viewer();
    Object.assign(nv.volumes[0], { name: "A", colormap: "Gold" });
    nv.volumes.push({ id: "top", name: "B", colormap: "Red" }, { id: "nifti", name: "brain.nii.gz" });
    const other = { ...description, url: "https://host/b.zarr" };
    useFreeBrowseStore.setState((state) => ({
      zarrVolumes: {
        ...state.zarrVolumes,
        top: { url: other.url, level: 1, levelCount: 2, spacingUm: [2, 2, 2] },
      },
      zarrDescriptions: { ...state.zarrDescriptions, [other.url]: other },
    }));
    const { result } = mount(nv);
    act(() => result.current.start());
    expect(result.current.load).toBeNull();
    act(() => result.current.setBlock(0, 1));
    expect(result.current.load?.stores.map((s) => s.url)).toEqual([
      "https://host/a.zarr",
      "https://host/b.zarr",
    ]);
    expect(result.current.load?.leftOut).toEqual(["brain.nii.gz"]);
    const address = new URL(result.current.load?.address ?? "");
    expect(address.origin + address.pathname).toBe(
      window.location.origin + window.location.pathname,
    );
    expect(address.searchParams.getAll("zarr")).toEqual([
      "https://host/a.zarr",
      "https://host/b.zarr",
    ]);
    expect(address.searchParams.getAll("region")).toEqual([
      "40:80,20:40,20:40",
      "40:80,20:40,20:40",
    ]);
    expect(address.searchParams.getAll("cmap")).toEqual(["Gold", "Red"]);
  });

  test("the selected block is outlined where it is drawn", () => {
    const { nv } = viewer();
    const corners = vi.spyOn(nv, "chunkBrickCornersAt");
    const { result } = mount(nv);
    act(() => result.current.start());
    expect(nv.focusBox).toBeNull();
    act(() => result.current.setBlock(0, 1));
    // Block 1, 0, 0 spans voxels 20..39, 0..9, 0..9: centre 29.5, 4.5, 4.5.
    expect(corners).toHaveBeenLastCalledWith([159, 209, 309]);
    expect(nv.focusBox).toMatchObject({ min: [158, 208, 308], max: [160, 210, 310] });
    act(() => result.current.clearBlock());
    expect(nv.focusBox).toBeNull();
  });

  test("changing the grid re-tiles and drops the selection", () => {
    const { nv } = viewer();
    const { result } = mount(nv);
    act(() => result.current.start());
    act(() => result.current.setBlock(0, 1));
    act(() => result.current.setGrid(0, 4));
    expect(chunkOf(nv).chunkPlan?.gridDims).toEqual([4, 2, 2]);
    expect(result.current.block).toBeNull();
    expect(nv.focusBox).toBeNull();
    // Four blocks at 1.5 reach (1.5 * 3 + 1) / 4 times as far.
    expect(nv.scaleMultiplier).toBeCloseTo(1 / 1.375);
  });

  test("the explode slider moves the blocks and keeps the selection", () => {
    const { nv } = viewer();
    const { result } = mount(nv);
    act(() => result.current.start());
    act(() => result.current.setBlock(1, 1));
    act(() => result.current.setExplode(2));
    expect(chunkOf(nv).chunkExplode?.scale).toEqual([2, 2, 2]);
    expect(nv.scaleMultiplier).toBeCloseTo(1 / 1.5);
    expect(result.current.block).toEqual([0, 1, 0]);
  });

  test("a grid niivue adjusts is read back", () => {
    const { nv } = viewer();
    const tile = nv.setVolumeChunkGrid.bind(nv);
    // As when a brick would be too large for the device: an extra block on x.
    vi.spyOn(nv, "setVolumeChunkGrid").mockImplementation((index, grid) =>
      tile(index, grid && [Math.max(grid[0], 3), grid[1], grid[2]]),
    );
    const { result } = mount(nv);
    act(() => result.current.start());
    expect(result.current.grid).toEqual([3, 2, 2]);
  });

  test("stop puts the volume, the scale and the view back", () => {
    const { nv } = viewer();
    nv.scaleMultiplier = 0.9;
    const { result } = mount(nv);
    act(() => result.current.start());
    act(() => result.current.setBlock(0, 1));
    act(() => result.current.stop());
    expect(result.current.active).toBe(false);
    expect(result.current.block).toBeNull();
    expect(chunkOf(nv).chunkPlan).toBeUndefined();
    expect(chunkOf(nv).chunkExplode).toBeUndefined();
    expect(nv.focusBox).toBeNull();
    expect(nv.scaleMultiplier).toBe(0.9);
    expect(nv.sliceType).toBe(3); // ACS
    expect(nv.showRender).toBe(SHOW_RENDER.NEVER);
  });

  test("the view going away (unmount) stops it", () => {
    const { nv } = viewer();
    const { result, unmount } = mount(nv);
    act(() => result.current.start());
    unmount();
    expect(useFreeBrowseStore.getState().zarrSubset.active).toBe(false);
    expect(chunkOf(nv).chunkPlan).toBeUndefined();
    expect(nv.sliceType).toBe(3);
  });

  test("choosing a view without the render stops it and keeps that view", () => {
    const { nv } = viewer();
    const { result } = mount(nv);
    act(() => result.current.start());
    setViewMode("render"); // the store follows niivue
    setViewMode("ACSR"); // still shows the render
    expect(result.current.active).toBe(true);
    nv.sliceType = 0;
    setViewMode("axial");
    expect(result.current.active).toBe(false);
    expect(chunkOf(nv).chunkPlan).toBeUndefined();
    expect(nv.sliceType).toBe(0);
  });

  test("another sidebar tab stops it and keeps the render view", () => {
    const { nv } = viewer();
    nv.scaleMultiplier = 0.9;
    const { result } = mount(nv);
    act(() => result.current.start());
    act(() => result.current.setBlock(0, 1));
    act(() => useFreeBrowseStore.getState().setActiveTab("sceneDetails"));
    expect(result.current.active).toBe(false);
    expect(result.current.block).toBeNull();
    expect(chunkOf(nv).chunkPlan).toBeUndefined();
    expect(chunkOf(nv).chunkExplode).toBeUndefined();
    expect(nv.focusBox).toBeNull();
    expect(nv.scaleMultiplier).toBe(0.9);
    expect(nv.sliceType).toBe(4); // still the render

    // Coming back and starting again remembers the view as it is now.
    act(() => useFreeBrowseStore.getState().setActiveTab(SUBSET_TAB));
    expect(result.current.active).toBe(false);
  });

  test("another base volume stops it", () => {
    const { nv } = viewer();
    const { result } = mount(nv);
    act(() => result.current.start());
    act(() => {
      nv.volumes.unshift({ id: "nifti", dimsRAS: [3, 8, 8, 8] });
      useFreeBrowseStore.getState().incrementVolumeVersion();
    });
    expect(result.current.active).toBe(false);
    expect(nv.focusBox).toBeNull();
  });
});
