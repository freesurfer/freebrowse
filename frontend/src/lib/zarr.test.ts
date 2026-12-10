import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { NiiVue } from "@/__mocks__/niivue";
import {
  describeZarr,
  isZarrUrl,
  loadZarrLevel,
  probeZarr,
  streamZarr,
  resolveZarrUrl,
  zarrViewAddress,
} from "./zarr";

const MiB = 1024 * 1024;

const niivue = vi.hoisted(() => ({ channelVolumeFile: vi.fn() }));
vi.mock("@niivue/niivue", () => niivue);

/** A three-level, two-channel store as `fetchOmeZarr` describes it. */
const source = {
  info: { name: "sample" },
  levels: [
    { dims: [400, 400, 100], spacingUm: [1, 1, 2], dtype: "uint16", channelBytes: 32 * MiB },
    { dims: [200, 200, 50], spacingUm: [2, 2, 4], dtype: "uint16", channelBytes: 4 * MiB },
    { dims: [100, 100, 25], spacingUm: [4, 4, 8], dtype: "uint16", channelBytes: 0.5 * MiB },
  ],
  channelCount: 2,
  timepointCount: 1,
  order: { x: 2, y: 1, z: 0 },
};

/** niivue's region reader for that store: display y and z turned. */
const chunked = {
  order: { x: 2, y: 1, z: 0 },
  flip: [false, true, true],
  levels: source.levels.map((l, level) => ({ level, shape: l.dims, spacing: l.spacingUm })),
  affine: [1, 0, 0, 0, 0, 1, 0, -10, 0, 0, 2, -20, 0, 0, 0, 1],
  datatypeCode: 512,
  xyztUnits: 11,
  fetchChunk: vi.fn(),
};

const zarrModule = vi.hoisted(() => ({
  fetchOmeZarr: vi.fn(),
  omeZarrChannelName: vi.fn(),
  defaultOmeZarrLevel: vi.fn(),
  omeZarrVolumesFrom: vi.fn(),
  omeZarrChunkedSource: vi.fn(),
  omeZarrChannelOptions: vi.fn(),
  streamOmeZarr: vi.fn(),
}));
vi.mock("@niivue/nv-ext-tile/zarr", () => zarrModule);

const asNv = (nv: NiiVue) => nv as unknown as Parameters<typeof loadZarrLevel>[0];

beforeEach(() => {
  zarrModule.fetchOmeZarr.mockReset().mockResolvedValue(source);
  zarrModule.omeZarrChannelName
    .mockReset()
    .mockImplementation((_s: unknown, c: number) => ["DAPI", "GFP"][c]);
  zarrModule.defaultOmeZarrLevel.mockReset().mockReturnValue(1);
  zarrModule.omeZarrChunkedSource.mockReset().mockReturnValue(chunked);
  zarrModule.omeZarrChannelOptions
    .mockReset()
    .mockImplementation((_s: unknown, c: number) => ({
      name: ["DAPI", "GFP"][c],
      colormap: ["blue", "green"][c],
      calMin: 0,
      calMax: 100,
      visible: true,
    }));
  chunked.fetchChunk
    .mockReset()
    .mockImplementation(
      async (req: { texDims: number[]; bytesPerVoxel: number }) =>
        new Uint8Array(req.texDims[0] * req.texDims[1] * req.texDims[2] * req.bytesPerVoxel),
    );
  niivue.channelVolumeFile
    .mockReset()
    .mockImplementation((...args: unknown[]) => new File([], `${args[4]}.nii`));
  zarrModule.omeZarrVolumesFrom
    .mockReset()
    .mockImplementation(
      async (_s: unknown, opts: { channels?: number[] } = {}) =>
        (opts.channels ?? [0, 1]).map((c) => ({
          url: `file-${c}`,
          name: ["DAPI", "GFP"][c],
        })),
    );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isZarrUrl", () => {
  test.each([
    "https://host/data/brain.zarr",
    "https://host/data/brain.ome.zarr/",
    "https://host/data/brain.OME.ZARR",
    "https://host/data/plate.zarr/0",
    "data/local/brain.nii.zarr",
    "https://host/brain.zarr?token=abc",
  ])("%s is a zarr url", (url) => {
    expect(isZarrUrl(url)).toBe(true);
  });

  test.each([
    "https://dandiarchive.s3.amazonaws.com/zarr/427771c5-9047-4d99-bc48-a26ea3e1e56d/",
    "https://host/data/brain.nii.gz",
    "https://host/data/zarr.nii",
    "https://host/data?file=brain.zarr",
    "",
  ])("%s is not", (url) => {
    expect(isZarrUrl(url)).toBe(false);
  });
});

describe("resolveZarrUrl", () => {
  test("makes a relative url absolute and drops trailing slashes", () => {
    expect(resolveZarrUrl("data/brain.zarr/")).toBe(
      new URL("data/brain.zarr", document.baseURI).href,
    );
  });

  test("keeps the query, drops the fragment", () => {
    expect(resolveZarrUrl("https://host/a.zarr/?t=1#frag")).toBe(
      "https://host/a.zarr?t=1",
    );
  });
});

describe("zarrViewAddress", () => {
  const store = "https://host/zarr/1234?a=1&b=2";
  const query = "?zarr=https%3A%2F%2Fhost%2Fzarr%2F1234%3Fa%3D1%26b%3D2";

  test("a serverless build routes by hash, relative to the page", () => {
    expect(zarrViewAddress([{ url: store }], { serverless: true, basename: "/freebrowse/" })).toBe(
      `#/zarr${query}`,
    );
  });

  test("with a backend the route is a path under the base", () => {
    expect(zarrViewAddress([{ url: store }], { serverless: false, basename: "/" })).toBe(
      `/zarr${query}`,
    );
    expect(zarrViewAddress([{ url: store }], { serverless: false, basename: "/fb/" })).toBe(
      `/fb/zarr${query}`,
    );
  });

  test("several stores repeat the parameter, base first", () => {
    expect(
      zarrViewAddress([{ url: "https://host/a.zarr" }, { url: "https://host/b.zarr" }], {
        serverless: true,
        basename: "/",
      }),
    ).toBe("#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr&zarr=https%3A%2F%2Fhost%2Fb.zarr");
  });

  test("a colormap follows the store it belongs to", () => {
    const routing = { serverless: true, basename: "/" };
    expect(
      zarrViewAddress(
        [{ url: "https://host/a.zarr" }, { url: "https://host/b.zarr", colormap: "Hot" }],
        routing,
      ),
    ).toBe("#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr&zarr=https%3A%2F%2Fhost%2Fb.zarr&cmap=Hot");
    expect(
      zarrViewAddress(
        [{ url: "https://host/a.zarr", colormap: "Gold" }, { url: "https://host/b.zarr" }],
        routing,
      ),
    ).toBe("#/zarr?zarr=https%3A%2F%2Fhost%2Fa.zarr&cmap=Gold&zarr=https%3A%2F%2Fhost%2Fb.zarr");
  });
});

describe("probeZarr", () => {
  /** Stub fetch with a map of url suffix -> body; anything else is a 404. */
  function stubFetch(files: Record<string, string>) {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        calls.push(input);
        const key = Object.keys(files).find((k) => input.endsWith(k));
        return key
          ? new Response(files[key], { status: 200 })
          : new Response("not found", { status: 404 });
      }),
    );
    return calls;
  }

  test("v3: zarr.json with zarr_format 3", async () => {
    stubFetch({ "/zarr.json": '{"zarr_format":3,"node_type":"group"}' });
    expect(await probeZarr("https://host/store/")).toBe(3);
  });

  test("v2: falls back to .zgroup, then .zattrs", async () => {
    const calls = stubFetch({ "/.zattrs": '{"multiscales":[]}' });
    expect(await probeZarr("https://host/store")).toBe(2);
    expect(calls).toEqual([
      "https://host/store/zarr.json",
      "https://host/store/.zgroup",
      "https://host/store/.zattrs",
    ]);
  });

  test("an HTML fallback page (200 for any path) is not a store", async () => {
    stubFetch({
      "/zarr.json": "<!doctype html><html></html>",
      "/.zgroup": "<!doctype html><html></html>",
      "/.zattrs": "<!doctype html><html></html>",
    });
    expect(await probeZarr("https://host/brain.nii.gz")).toBeNull();
  });

  test("a network failure is not a store", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(await probeZarr("https://host/store")).toBeNull();
  });
});

describe("loadZarrLevel — a region", () => {
  // Store x 20:40, y 0:400, z 80:100: the low display z fifth.
  const region = [[20, 40], [0, 400], [80, 100]] as [[number, number], [number, number], [number, number]];

  test("reads only the region, at the finest level that fits", async () => {
    const nv = new NiiVue();
    const addVolume = vi.spyOn(nv, "addVolume");
    const loaded = await loadZarrLevel(asNv(nv), "https://host/a.zarr", {
      region,
      channels: [1],
    });
    expect(zarrModule.omeZarrVolumesFrom).not.toHaveBeenCalled();
    expect(loaded.level).toBe(0);
    expect(loaded.box).toEqual({ origin: [20, 0, 0], dims: [20, 400, 20] });
    expect(loaded.region).toEqual(region);
    expect(zarrModule.omeZarrChunkedSource).toHaveBeenLastCalledWith(source, {
      channel: 1,
      timepoint: undefined,
    });
    expect(chunked.fetchChunk).toHaveBeenCalledWith({
      levelIndex: 0,
      texOrigin: [20, 0, 0],
      texDims: [20, 400, 20],
      bytesPerVoxel: 2,
    });
    expect(nv.volumes).toHaveLength(1);
    // Named and coloured as the whole-level loader would.
    expect(addVolume).toHaveBeenCalledWith({
      url: expect.any(File),
      name: "sample GFP",
      colormap: "green",
      calMin: 0,
      calMax: 100,
      visible: true,
    });
    expect(loaded.volumeIds).toEqual([nv.volumes[0].id]);
  });

  test("places the voxels where they sit in the store", async () => {
    const nv = new NiiVue();
    // Level 1 voxels are two level 0 voxels wide.
    const loaded = await loadZarrLevel(asNv(nv), "https://host/a.zarr", {
      region,
      level: 1,
      channels: [0],
    });
    expect(loaded.box).toEqual({ origin: [10, 0, 0], dims: [10, 200, 10] });
    const [dims, spacing, datatype, voxels, name, affine, units] =
      niivue.channelVolumeFile.mock.calls[0];
    expect(dims).toEqual([10, 200, 10]);
    expect(spacing).toEqual([2, 2, 4]);
    expect(datatype).toBe(512);
    expect(voxels).toBeInstanceOf(Uint16Array);
    expect(voxels).toHaveLength(10 * 200 * 10);
    expect(name).toBe("sample DAPI");
    // Voxel (0,0,0) of the box is centred on level 0 voxel (20.5, 0.5, 0.5).
    expect(affine).toEqual([2, 0, 0, 20.5, 0, 2, 0, -9.5, 0, 0, 4, -19, 0, 0, 0, 1]);
    expect(units).toBe(11);
  });

  test("budgets the region, not the level", async () => {
    const nv = new NiiVue();
    const whole = [[0, 400], [0, 400], [0, 100]] as typeof region;
    // 32 MiB at level 0, 4 MiB at level 1.
    const loaded = await loadZarrLevel(asNv(nv), "https://host/a.zarr", {
      region: whole,
      levelBudgetBytes: 8 * MiB,
      channels: [0],
    });
    expect(loaded.level).toBe(1);
    expect(loaded.region).toEqual(whole);
  });

  test("a requested colormap replaces the store's", async () => {
    const nv = new NiiVue();
    await loadZarrLevel(asNv(nv), "https://host/a.zarr", { region, colormap: "Hot" });
    expect(nv.volumes.map((v) => v.colormap)).toEqual(["Hot", "Hot"]);
  });

  test("a store niivue cannot read by region says so", async () => {
    zarrModule.omeZarrChunkedSource.mockImplementation(() => {
      throw new Error("2D");
    });
    await expect(
      loadZarrLevel(asNv(new NiiVue()), "https://host/a.zarr", { region }),
    ).rejects.toThrow(/cannot be read by region/);
  });
});

describe("describeZarr", () => {
  test("says which store axis is behind each display axis", async () => {
    const d = await describeZarr("https://host/a.zarr/");
    expect(d.displayAxes).toEqual([
      { axis: 0, flip: false },
      { axis: 1, flip: true },
      { axis: 2, flip: true },
    ]);
  });

  test("summarises levels, channels and the default level", async () => {
    const d = await describeZarr("https://host/a.zarr/");
    expect(zarrModule.fetchOmeZarr).toHaveBeenCalledWith(
      "https://host/a.zarr",
      undefined,
    );
    expect(d.url).toBe("https://host/a.zarr");
    expect(d.name).toBe("sample");
    expect(d.channels).toEqual(["DAPI", "GFP"]);
    expect(d.timepoints).toBe(1);
    expect(d.defaultLevel).toBe(1);
    expect(d.levels.map((l) => l.level)).toEqual([0, 1, 2]);
    expect(d.levels[1]).toEqual({
      level: 1,
      dims: [200, 200, 50],
      spacingUm: [2, 2, 4],
      dtype: "uint16",
      channelBytes: 4 * MiB,
    });
  });

  test("passes the level budget to the default-level pick", async () => {
    await describeZarr("https://host/a.zarr", 8 * MiB);
    expect(zarrModule.defaultOmeZarrLevel).toHaveBeenCalledWith(source, 8 * MiB);
  });

  test("a store that does not open rejects", async () => {
    zarrModule.fetchOmeZarr.mockRejectedValue(new Error("no multiscales"));
    await expect(describeZarr("https://host/a.zarr")).rejects.toThrow(
      "no multiscales",
    );
  });
});

describe("loadZarrLevel", () => {
  test("adds one volume per channel at the default level, keeping the scene", async () => {
    const nv = new NiiVue();
    await nv.addVolume({ url: "orig.nii.gz" });
    const loadVolumes = vi.spyOn(nv, "loadVolumes");

    const loaded = await loadZarrLevel(asNv(nv), "https://host/a.zarr");

    expect(zarrModule.omeZarrVolumesFrom).toHaveBeenCalledWith(source, {
      level: 1,
    });
    expect(loadVolumes).not.toHaveBeenCalled();
    expect(nv.volumes.map((v) => v.name)).toEqual([
      "orig.nii.gz",
      "sample DAPI",
      "sample GFP",
    ]);
    expect(loaded.level).toBe(1);
    expect(loaded.volumeIds).toEqual([nv.volumes[1].id, nv.volumes[2].id]);
  });

  test("an explicit level and channel subset are passed through", async () => {
    const nv = new NiiVue();
    const loaded = await loadZarrLevel(asNv(nv), "https://host/a.zarr", {
      level: 2,
      channels: [1],
    });
    expect(zarrModule.omeZarrVolumesFrom).toHaveBeenCalledWith(source, {
      level: 2,
      channels: [1],
    });
    expect(nv.volumes.map((v) => v.name)).toEqual(["sample GFP"]);
    expect(loaded.level).toBe(2);
    expect(loaded.volumeIds).toHaveLength(1);
  });

  test("names fall back to the .zarr segment, then to the channel alone", async () => {
    zarrModule.fetchOmeZarr.mockResolvedValue({
      ...source,
      info: { name: null },
      channelCount: 1,
    });
    zarrModule.omeZarrVolumesFrom.mockResolvedValue([{ url: "f", name: "x" }]);
    const nv = new NiiVue();
    await loadZarrLevel(asNv(nv), "https://host/data/brain.ome.zarr/0");
    await loadZarrLevel(asNv(nv), "https://host/zarr/1234/");
    expect(nv.volumes.map((v) => v.name)).toEqual(["brain.ome.zarr", "DAPI"]);
  });

  test("a known zarr version is passed to the open, not to the read", async () => {
    const nv = new NiiVue();
    await loadZarrLevel(asNv(nv), "https://host/a.zarr", { zarrVersion: 2 });
    expect(zarrModule.fetchOmeZarr).toHaveBeenCalledWith("https://host/a.zarr", {
      zarrVersion: 2,
    });
    expect(zarrModule.omeZarrVolumesFrom).toHaveBeenCalledWith(source, {
      level: 1,
    });
  });

  test("a colormap option overrides every channel's colour", async () => {
    zarrModule.omeZarrVolumesFrom.mockResolvedValue([
      { url: "f0", name: "x", colormap: "green" },
      { url: "f1", name: "y", colormap: "violet" },
    ]);
    const nv = new NiiVue();
    const addVolume = vi.spyOn(nv, "addVolume");
    await loadZarrLevel(asNv(nv), "https://host/a.zarr", { colormap: "Hot" });
    expect(addVolume.mock.calls.map((c) => c[0])).toEqual([
      { url: "f0", name: "sample DAPI", colormap: "Hot" },
      { url: "f1", name: "sample GFP", colormap: "Hot" },
    ]);
    expect(zarrModule.omeZarrVolumesFrom).toHaveBeenCalledWith(source, {
      level: 1,
    });
  });

  test("a failed read adds nothing", async () => {
    zarrModule.omeZarrVolumesFrom.mockRejectedValue(new Error("unsupported dtype"));
    const nv = new NiiVue();
    await expect(loadZarrLevel(asNv(nv), "https://host/a.zarr")).rejects.toThrow(
      "unsupported dtype",
    );
    expect(nv.volumes).toHaveLength(0);
  });
});

describe("streamZarr", () => {
  const handle = { setFocus: vi.fn() };

  beforeEach(() => {
    zarrModule.streamOmeZarr
      .mockReset()
      .mockImplementation(
        async (nv: NiiVue, _url: string, _o: unknown, v: { name: string }) => {
          await nv.addVolume({ url: "streamed://1", name: v.name });
          return handle;
        },
      );
  });

  test("streams the first channel, replacing the scene, named after the store", async () => {
    const nv = new NiiVue();
    await nv.addVolume({ url: "orig.nii.gz" });
    const stream = await streamZarr(asNv(nv), "https://host/a.zarr/");
    expect(zarrModule.streamOmeZarr).toHaveBeenCalledWith(
      nv,
      "https://host/a.zarr",
      { channel: 0, timepoint: undefined, replace: true },
      { name: "sample DAPI" },
    );
    expect(stream.volume).toBe(handle);
    expect(stream.channel).toBe(0);
    expect(stream.volumeId).toBe(nv.volumes.at(-1)?.id);
    expect(stream.description.channels).toEqual(["DAPI", "GFP"]);
  });

  test.each([
    ["0.4", 2],
    ["0.5", 3],
    ["0.1", 2],
  ])("NGFF %s tells the stream's own open it is zarr v%i", async (ngff, version) => {
    zarrModule.fetchOmeZarr.mockResolvedValue({
      ...source,
      info: { name: "sample", version: ngff },
    });
    const nv = new NiiVue();
    await streamZarr(asNv(nv), "https://host/a.zarr");
    expect(zarrModule.streamOmeZarr.mock.calls[0][2]).toMatchObject({
      zarrVersion: version,
    });
  });

  test("channel, colormap, version and replace are passed through", async () => {
    const nv = new NiiVue();
    await streamZarr(asNv(nv), "https://host/a.zarr", {
      channel: 1,
      colormap: "Hot",
      zarrVersion: 2,
      replace: false,
    });
    expect(zarrModule.fetchOmeZarr).toHaveBeenCalledWith("https://host/a.zarr", {
      zarrVersion: 2,
    });
    expect(zarrModule.streamOmeZarr).toHaveBeenCalledWith(
      nv,
      "https://host/a.zarr",
      { channel: 1, timepoint: undefined, replace: false, zarrVersion: 2 },
      { name: "sample GFP", colormap: "Hot" },
    );
  });
});
