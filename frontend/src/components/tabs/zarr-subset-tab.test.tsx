import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@niivue/niivue", () => import("@/__mocks__/niivue"));

import { NiiVue } from "@/__mocks__/niivue";
import { useFreeBrowseStore } from "@/store";
import { DEFAULT_ZARR_SUBSET } from "@/store/zarr-slice";
import type { ZarrDescription } from "@/lib/zarr";
import { useZarrSubset } from "@/hooks/use-zarr-subset";
import ZarrSubsetTab from "./zarr-subset-tab";

type Ref = Parameters<typeof useZarrSubset>[0];

/** The tab as the view mounts it: the selection is the view's, not the tab's. */
function Tab({ nv, shown = true }: { nv: NiiVue; shown?: boolean }) {
  const [ref] = useState(() => ({ current: nv }) as unknown as Ref);
  const subset = useZarrSubset(ref);
  return shown ? <ZarrSubsetTab subset={subset} /> : null;
}

/** Levels 2 and 3 of a lightsheet store shrunk a thousandfold, with level 0. */
const description: ZarrDescription = {
  url: "https://host/a.zarr",
  name: "a",
  levels: [
    { level: 0, dims: [160, 80, 80], spacingUm: [2.5, 3.5, 2.5], dtype: "uint16", channelBytes: 2048000 },
    { level: 1, dims: [80, 40, 40], spacingUm: [5, 7, 5], dtype: "uint16", channelBytes: 256000 },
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

function setup(level = 1) {
  const nv = new NiiVue();
  nv.canvas = document.createElement("canvas");
  const dims = description.levels[level].dims;
  nv.volumes.push({
    id: "base",
    dimsRAS: [3, ...dims],
    matRAS: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  });
  nv.scaleMultiplier = 1;
  useFreeBrowseStore.setState({
    zarrVolumes: {
      base: { url: description.url, level, levelCount: 2, spacingUm: description.levels[level].spacingUm },
    },
    zarrDescriptions: { [description.url]: description },
  });
  const view = render(<Tab nv={nv} />);
  return { nv, view };
}

const selection = () =>
  screen.getByLabelText("Block selection").textContent?.replace(/\s+/g, " ") ?? "";
const switchOn = () => fireEvent.click(screen.getByLabelText("Select a block"));

beforeEach(() => {
  const initial = useFreeBrowseStore.getInitialState();
  useFreeBrowseStore.setState({
    zarrSubset: DEFAULT_ZARR_SUBSET,
    zarrVolumes: {},
    zarrDescriptions: {},
    viewerOptions: { ...initial.viewerOptions, viewMode: "ACS" },
  });
});

describe("ZarrSubsetTab", () => {
  test("says why when the first layer is not from a zarr store", () => {
    const nv = new NiiVue();
    nv.volumes.push({ id: "nifti", dimsRAS: [3, 8, 8, 8] });
    render(<Tab nv={nv} />);
    expect(screen.getByRole("note")).toHaveTextContent(
      "Blocks are chosen on the first layer, which must be a volume read from a zarr store.",
    );
    expect(screen.getByLabelText("Select a block")).toBeDisabled();
  });

  test("idle, then on with nothing selected", () => {
    setup();
    expect(screen.queryByRole("note")).toBeNull();
    expect(selection()).toContain("Turn on “Select a block” to choose one.");
    switchOn();
    expect(screen.getByLabelText("Select a block")).toBeChecked();
    expect(selection()).toContain("No block selected.");
    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled();
  });

  test("a selected block: its region, the level it would load, and the gain", () => {
    setup();
    switchOn();
    act(() => useFreeBrowseStore.getState().setZarrSubset({ block: [1, 0, 0] }));
    const text = selection();
    expect(text).toContain("Block 2, 1, 1 of 2 x 2 x 2: x 80:160, y 40:80, z 40:80");
    expect(text).toContain(
      "Would load level 0 (80 x 40 x 40 voxels at 2.5 x 3.5 x 2.5 µm, 0 MB per channel).",
    );
    expect(text).toContain("That is 1 level finer than the level 1 shown now.");
    expect(text).toContain("region=80:160,40:80,40:80");

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(selection()).toContain("No block selected.");
  });

  test("Load this block opens the block in a new window", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    setup();
    const button = screen.getByRole("button", { name: "Load this block" });
    expect(button).toBeDisabled();
    switchOn();
    expect(button).toBeDisabled();
    act(() => useFreeBrowseStore.getState().setZarrSubset({ block: [1, 0, 0] }));
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
    const [address, target, features] = open.mock.calls[0];
    expect(String(address)).toContain(
      "?zarr=https%3A%2F%2Fhost%2Fa.zarr&region=80:160,40:80,40:80",
    );
    expect(target).toBe("_blank");
    expect(features).toBe("noopener");
    // This window is left as it is.
    expect(useFreeBrowseStore.getState().zarrSubset.active).toBe(true);
    open.mockRestore();
  });

  test("another tab leaves the selection, and the render, as they are", () => {
    const { nv, view } = setup();
    switchOn();
    act(() => useFreeBrowseStore.getState().setZarrSubset({ block: [1, 0, 0] }));
    view.rerender(<Tab nv={nv} shown={false} />);
    expect(useFreeBrowseStore.getState().zarrSubset).toMatchObject({
      active: true,
      block: [1, 0, 0],
    });
    expect(nv.sliceType).toBe(4);
    expect(nv.volumes[0].chunkPlan).toBeDefined();
    expect(nv.focusBox).not.toBeNull();
    view.rerender(<Tab nv={nv} />);
    expect(screen.getByLabelText("Select a block")).toBeChecked();
    expect(selection()).toContain("Block 2, 1, 1 of 2 x 2 x 2");
  });

  test("a volume already at full resolution says so", () => {
    setup(0);
    switchOn();
    act(() => useFreeBrowseStore.getState().setZarrSubset({ block: [0, 0, 0] }));
    expect(selection()).toContain(
      "The volume is already at level 0, the store's full resolution.",
    );
  });

  test("a block that gains nothing says to use more blocks", () => {
    setup();
    switchOn();
    // A budget the level 0 half does not fit is not reachable from the tab;
    // one block for the whole volume is: nothing finer than the store's own pick.
    act(() =>
      useFreeBrowseStore.setState({
        zarrDescriptions: {
          [description.url]: {
            ...description,
            levels: [
              { ...description.levels[0], channelBytes: 4096 * 1024 * 1024 },
              description.levels[1],
            ],
          },
        },
      }),
    );
    act(() => useFreeBrowseStore.getState().setZarrSubset({ block: [0, 0, 0] }));
    const text = selection();
    expect(text).toContain("Would load level 1");
    expect(text).toContain("this block is too large to load any finer. Use more blocks.");
  });
});
