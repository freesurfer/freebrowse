import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { useFreeBrowseStore } from "@/store";
import type { ZarrLoadNotice } from "@/store/zarr-slice";
import {
  configureFreeBrowse,
  resetFreeBrowseConfig,
} from "@/lib/deployment-config";
import { zarrViewAddress } from "@/lib/zarr";
import ZarrLoadedDialog from "./zarr-loaded-dialog";

const LINK = "Click here to open the volume in the streaming viewer";

const notice = (over: Partial<ZarrLoadNotice> = {}): ZarrLoadNotice => ({
  url: "https://host/a.zarr",
  name: "a.zarr",
  level: 3,
  levelCount: 7,
  dims: [256, 256, 2043],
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
      zarrViewUrl: (url) =>
        zarrViewAddress(url, { serverless: true, basename: "/" }),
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
      zarrViewUrl: (url) =>
        zarrViewAddress(url, { serverless: false, basename: "/fb/" }),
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
  });

  test("no link where there is no streaming view to open (a library host)", () => {
    configureFreeBrowse({ zarrViewUrl: null });
    useFreeBrowseStore.getState().addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    expect(screen.getByText(/Level 3 was loaded/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  test("several stores share one dialog; a reloaded store is listed once", () => {
    const { addZarrLoadNotice } = useFreeBrowseStore.getState();
    addZarrLoadNotice(notice());
    addZarrLoadNotice(notice({ url: "https://host/b.zarr", name: "b.zarr", level: 0 }));
    addZarrLoadNotice(notice());
    render(<ZarrLoadedDialog />);
    expect(screen.getByText("Zarr stores loaded")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: LINK })).toHaveLength(2);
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
