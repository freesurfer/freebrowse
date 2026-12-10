import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@niivue/niivue", () => import("@/__mocks__/niivue"));

import { useFreeBrowseStore } from "@/store";
import type { ZarrLoadNotice } from "@/store/zarr-slice";
import {
  configureFreeBrowse,
  resetFreeBrowseConfig,
} from "@/lib/deployment-config";
import { zarrViewAddress } from "@/lib/zarr";
import ZarrLoadedDialog from "./zarr-loaded-dialog";

const LINK = "Click here to open the volume in the streaming viewer";
const LINK_ALL = "Click here to open the volumes together in the streaming viewer";

const notice = (over: Partial<ZarrLoadNotice> = {}): ZarrLoadNotice => ({
  url: "https://host/a.zarr",
  name: "a.zarr",
  level: 3,
  levelCount: 7,
  dims: [256, 256, 2043],
  finestDims: [2048, 2048, 16340],
  spacingUm: [20.512, 29, 20.512],
  ...over,
});

describe("ZarrLoadedDialog", () => {
  const initial = useFreeBrowseStore.getInitialState();

  beforeEach(() => {
    useFreeBrowseStore.setState({
      zarrLoadNotices: [],
      skipZarrLoadNotice: false,
      drawingOptions: { ...initial.drawingOptions, enabled: false },
    });
    configureFreeBrowse({
      zarrViewUrl: (urls) =>
        zarrViewAddress(urls, { serverless: true, basename: "/" }),
    });
  });
  afterEach(() => {
    resetFreeBrowseConfig();
    useFreeBrowseStore.setState({ zarrLoadNotices: [], skipZarrLoadNotice: false });
  });

  test("renders nothing until a store is loaded", () => {
    render(<ZarrLoadedDialog />);
    expect(screen.queryByText("Zarr store loaded")).toBeNull();
  });

  test("a coarse level: which one, its size, and that finer ones exist", () => {
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    expect(screen.getByText("a.zarr")).toBeInTheDocument();
    const text = screen.getByText(/Level 3 was loaded/).textContent;
    expect(text).toContain("256 x 256 x 2043 voxels at 20.5 x 29 x 20.5 µm");
    expect(text).toContain("Levels run from 0, the finest, to 6");
    expect(text).toContain("3 finer levels that are too large to load whole");
    expect(text).not.toContain("full resolution");
    expect(screen.getByRole("link", { name: LINK })).toHaveAttribute(
      "href",
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr",
    );
  });

  test("a region: which part, and that finer levels are too large for it", () => {
    useFreeBrowseStore.getState().addZarrLoadNotice(
      notice({
        level: 2,
        dims: [256, 256, 2044],
        region: [
          [0, 8174],
          [1024, 2048],
          [1024, 2048],
        ],
      }),
    );
    render(<ZarrLoadedDialog />);
    const text = screen.getByText(/Level 2 was loaded/).textContent;
    expect(text).toContain(
      "Level 2 was loaded for the region x 0:8174, y 1024:2048, z 1024:2048 (256 x 256 x 2044 voxels",
    );
    expect(text).toContain("2 finer levels that are too large to load for this region");
    expect(screen.getByText(/or a region of one/)).toBeInTheDocument();
    // The streaming viewer still opens the whole store.
    expect(screen.getByRole("link", { name: LINK })).toHaveAttribute(
      "href",
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr",
    );
  });

  test("the finest level says so, and still links to the streaming viewer", () => {
    useFreeBrowseStore
      .getState()
      .addZarrLoadNotice(notice({ level: 0, levelCount: 4 }));
    render(<ZarrLoadedDialog />);
    const text = screen.getByText(/Level 0 was loaded/).textContent;
    expect(text).toContain("This is the finest level: the store's full resolution.");
    expect(text).not.toContain("finer level");
    expect(screen.getByRole("link", { name: LINK })).toBeInTheDocument();
  });

  test("with a backend the link is the /zarr path route", () => {
    configureFreeBrowse({
      zarrViewUrl: (urls) =>
        zarrViewAddress(urls, { serverless: false, basename: "/fb/" }),
    });
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    expect(screen.getByRole("link", { name: LINK })).toHaveAttribute(
      "href",
      "/fb/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr",
    );
  });

  test("the link stays in this tab, unless a drawing would be lost", () => {
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    const view = render(<ZarrLoadedDialog />);
    expect(screen.getByRole("link", { name: LINK })).not.toHaveAttribute("target");
    view.unmount();

    useFreeBrowseStore.setState({
      drawingOptions: { ...initial.drawingOptions, enabled: true },
    });
    render(<ZarrLoadedDialog />);
    expect(screen.getByRole("link", { name: LINK })).toHaveAttribute(
      "target",
      "_blank",
    );
    expect(screen.getByText(/opens in a new tab/)).toBeInTheDocument();
  });

  test("no link where there is no streaming view to open (a library host)", () => {
    configureFreeBrowse({ zarrViewUrl: null });
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    expect(screen.getByText(/Level 3 was loaded/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  const b = { url: "https://host/b.zarr", name: "b.zarr" };
  const hrefs = (name: string) =>
    screen.getAllByRole("link", { name }).map((a) => a.getAttribute("href"));
  const c = { url: "https://host/c.zarr", name: "c.zarr" };

  test("two stores on one grid share a dialog and one link, base first", () => {
    const { addZarrLoadNotice } = useFreeBrowseStore.getState();
    addZarrLoadNotice(notice());
    addZarrLoadNotice(notice(b));
    render(<ZarrLoadedDialog />);
    expect(screen.getByText("Zarr stores loaded")).toBeInTheDocument();
    expect(screen.getAllByText(/Level 3 was loaded/)).toHaveLength(2);
    expect(hrefs(LINK)).toEqual([
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr",
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fb.zarr",
    ]);
    expect(hrefs(LINK_ALL)).toEqual([
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr&zarr=https%3A%2F%2Fhost%2Fb.zarr",
    ]);
  });

  test("every link carries the colormaps the stores were loaded with", () => {
    const { addZarrLoadNotice } = useFreeBrowseStore.getState();
    addZarrLoadNotice(notice({ colormap: "Gold" }));
    addZarrLoadNotice(notice({ ...b, colormap: "Hot" }));
    render(<ZarrLoadedDialog />);
    expect(hrefs(LINK)).toEqual([
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr&cmap=Gold",
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fb.zarr&cmap=Hot",
    ]);
    expect(hrefs(LINK_ALL)).toEqual([
      "#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr&cmap=Gold&zarr=https%3A%2F%2Fhost%2Fb.zarr&cmap=Hot",
    ]);
  });

  test("a reloaded store is listed once", () => {
    const { addZarrLoadNotice } = useFreeBrowseStore.getState();
    addZarrLoadNotice(notice());
    addZarrLoadNotice(notice(b));
    addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    expect(screen.getAllByText(/Level 3 was loaded/)).toHaveLength(2);
  });

  test("stores on different grids keep a link each, and say why", () => {
    const { addZarrLoadNotice } = useFreeBrowseStore.getState();
    addZarrLoadNotice(notice());
    addZarrLoadNotice(notice({ ...b, finestDims: [178, 401, 296] }));
    render(<ZarrLoadedDialog />);
    expect(screen.getAllByRole("link", { name: LINK })).toHaveLength(2);
    expect(screen.queryByRole("link", { name: LINK_ALL })).toBeNull();
    expect(screen.getByText(/different voxel grids/)).toBeInTheDocument();
  });

  test("more stores than the streaming viewer takes keep a link each", () => {
    const { addZarrLoadNotice } = useFreeBrowseStore.getState();
    addZarrLoadNotice(notice());
    addZarrLoadNotice(notice(b));
    addZarrLoadNotice(notice(c));
    render(<ZarrLoadedDialog />);
    expect(screen.getAllByRole("link", { name: LINK })).toHaveLength(3);
    expect(screen.queryByRole("link", { name: LINK_ALL })).toBeNull();
    expect(screen.getByText(/at most 2 stores together/)).toBeInTheDocument();
  });

  test("Close dismisses it", () => {
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(useFreeBrowseStore.getState().zarrLoadNotices).toEqual([]);
    expect(screen.queryByText("Zarr store loaded")).toBeNull();
  });

  test("\"Don't show this again\" is off by default and stops later notices", () => {
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    const checkbox = screen.getByLabelText("Don't show this again");
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(useFreeBrowseStore.getState().skipZarrLoadNotice).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    expect(useFreeBrowseStore.getState().zarrLoadNotices).toEqual([]);
  });
});
