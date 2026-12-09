import { describe, expect, test } from "vitest";

import type { ZarrDescription } from "./zarr";
import {
  boxRegion,
  describeZarrRegion,
  explodeSpread,
  formatZarrRegion,
  parseZarrRegion,
  pickRegionLevel,
  regionAtLevel,
  selectZarrBlock,
  type ZarrRegion,
} from "./zarr-region";

const MiB = 1024 * 1024;

/** The first four levels of a DANDI lightsheet store: uint16, y and z turned. */
const description: ZarrDescription = {
  url: "https://host/a.zarr",
  name: "a",
  levels: (
    [
      [16340, 2048, 2048],
      [8170, 1024, 1024],
      [4085, 512, 512],
      [2043, 256, 256],
    ] as [number, number, number][]
  ).map((dims, level) => ({
    level,
    dims,
    spacingUm: [2.564 * 2 ** level, 3.625 * 2 ** level, 2.564 * 2 ** level],
    dtype: "uint16",
    channelBytes: dims[0] * dims[1] * dims[2] * 2,
  })),
  channels: ["c"],
  timepoints: 1,
  defaultLevel: 3,
  displayAxes: [
    { axis: 0, flip: false },
    { axis: 1, flip: true },
    { axis: 2, flip: true },
  ],
};

const WHOLE: ZarrRegion = [
  [0, 16340],
  [0, 2048],
  [0, 2048],
];
/** The store indices behind the low display corner of a 2x2x2 grid. */
const CORNER: ZarrRegion = [
  [0, 8174],
  [1024, 2048],
  [1024, 2048],
];

describe("parseZarrRegion / formatZarrRegion", () => {
  test("reads x, y and z ranges and writes them back", () => {
    const region = parseZarrRegion("8170:16340,0:1024,1024:2048");
    expect(region).toEqual([
      [8170, 16340],
      [0, 1024],
      [1024, 2048],
    ]);
    expect(formatZarrRegion(region as ZarrRegion)).toBe(
      "8170:16340,0:1024,1024:2048",
    );
  });

  test("spaces are allowed", () => {
    expect(parseZarrRegion(" 0:4, 0:4 ,0:4 ")).toEqual([
      [0, 4],
      [0, 4],
      [0, 4],
    ]);
  });

  test.each(["", "0:4,0:4", "0:4,0:4,0:4,0:4", "a:4,0:4,0:4", "4:4,0:4,0:4", "8:4,0:4,0:4", "-1:4,0:4,0:4", "0.5:4,0:4,0:4"])(
    "%j is not a region",
    (text) => {
      expect(parseZarrRegion(text)).toBeNull();
    },
  );

  test("describeZarrRegion names the axes", () => {
    expect(describeZarrRegion(CORNER)).toBe("x 0:8174, y 1024:2048, z 1024:2048");
  });
});

describe("regionAtLevel", () => {
  test("the whole store is the whole level", () => {
    expect(regionAtLevel(description, WHOLE, 3)).toEqual({
      origin: [0, 0, 0],
      dims: [2043, 256, 256],
    });
  });

  test("a turned axis counts from the far end", () => {
    // Store y and z 1024:2048 are the LOW half of display y and z.
    expect(regionAtLevel(description, CORNER, 2)).toEqual({
      origin: [0, 0, 0],
      dims: [2044, 256, 256],
    });
    expect(
      regionAtLevel(description, [[8173, 16340], [0, 1024], [0, 1024]], 2),
    ).toEqual({ origin: [2043, 256, 256], dims: [2042, 256, 256] });
  });

  test("is widened to whole voxels of the level", () => {
    // Level 3 voxels are ~8 level 0 voxels wide.
    expect(regionAtLevel(description, [[9, 15], [0, 8], [0, 8]], 3)).toEqual({
      origin: [1, 255, 255],
      dims: [1, 1, 1],
    });
  });

  test("is cut to the store", () => {
    expect(
      regionAtLevel(description, [[16000, 99999], [0, 2048], [0, 2048]], 0),
    ).toEqual({ origin: [16000, 0, 0], dims: [340, 2048, 2048] });
  });

  test("a region outside the store is refused", () => {
    expect(() =>
      regionAtLevel(description, [[20000, 30000], [0, 8], [0, 8]], 0),
    ).toThrow(/outside the store/);
  });

  test("follows a store whose display axes are its own in another order", () => {
    const turned: ZarrDescription = {
      ...description,
      levels: [{ ...description.levels[0], dims: [100, 200, 300] }],
      displayAxes: [
        { axis: 2, flip: false },
        { axis: 0, flip: false },
        { axis: 1, flip: true },
      ],
    };
    // Region x 0:10 -> display y; y 0:20 -> display z (turned); z 0:30 -> display x.
    const region: ZarrRegion = [
      [0, 10],
      [0, 20],
      [0, 30],
    ];
    const box = { origin: [0, 0, 280], dims: [30, 10, 20] };
    expect(regionAtLevel(turned, region, 0)).toEqual(box);
    expect(boxRegion(turned, 0, box as never)).toEqual(region);
  });

  test("a store niivue cannot read by region is refused", () => {
    expect(() =>
      regionAtLevel({ ...description, displayAxes: undefined }, WHOLE, 0),
    ).toThrow(/cannot be read by region/);
  });
});

describe("boxRegion", () => {
  test("a block of a coarse level, as level 0 store indices", () => {
    // The low display corner of a 2x2x2 grid on level 3.
    expect(
      boxRegion(description, 3, { origin: [0, 0, 0], dims: [1022, 128, 128] }),
    ).toEqual(CORNER);
    expect(
      boxRegion(description, 3, {
        origin: [1022, 128, 128],
        dims: [1021, 128, 128],
      }),
    ).toEqual([
      [8173, 16340],
      [0, 1024],
      [0, 1024],
    ]);
  });

  test("covers the box a region was read as", () => {
    const box = regionAtLevel(description, [[9, 15], [0, 8], [0, 8]], 3);
    expect(boxRegion(description, 3, box)).toEqual([
      [7, 16],
      [0, 8],
      [0, 8],
    ]);
  });
});

describe("pickRegionLevel", () => {
  test("the whole store picks the level a whole-level load does", () => {
    expect(pickRegionLevel(description, WHOLE).level).toBe(3);
  });

  test("an eighth of the store fits one level finer", () => {
    const picked = pickRegionLevel(description, CORNER);
    expect(picked.level).toBe(2);
    expect(picked.box.dims).toEqual([2044, 256, 256]);
    expect(picked.bytes).toBe(2044 * 256 * 256 * 2);
    expect(picked.bytes).toBeLessThanOrEqual(256 * MiB);
  });

  test("a small region loads at full resolution", () => {
    expect(
      pickRegionLevel(description, [[0, 512], [0, 512], [0, 512]]),
    ).toMatchObject({ level: 0, bytes: 512 ** 3 * 2 });
  });

  test("nothing fits: the coarsest level", () => {
    expect(pickRegionLevel(description, WHOLE, MiB).level).toBe(3);
  });
});

describe("explodeSpread", () => {
  test("blocks that touch do not spread", () => {
    expect(explodeSpread([4, 4, 4], 1)).toBe(1);
  });

  test("one block on an axis stays where it is", () => {
    expect(explodeSpread([1, 1, 1], 2.8)).toBe(1);
  });

  test("the axis with the most blocks reaches furthest", () => {
    // Two blocks at 1.5: 1.25. Four: (1.5 * 3 + 1) / 4.
    expect(explodeSpread([2, 2, 2], 1.5)).toBeCloseTo(1.25);
    expect(explodeSpread([4, 2, 1], 1.5)).toBeCloseTo(1.375);
  });
});

describe("selectZarrBlock", () => {
  test("a block of a whole level loads finer", () => {
    // The high display corner of a 2x2x2 grid on level 3.
    expect(
      selectZarrBlock(
        description,
        { level: 3 },
        { origin: [1022, 128, 128], dims: [1021, 128, 128] },
      ),
    ).toEqual({
      region: [
        [8173, 16340],
        [0, 1024],
        [0, 1024],
      ],
      level: 2,
      box: { origin: [2043, 256, 256], dims: [2042, 256, 256] },
      spacingUm: description.levels[2].spacingUm,
      bytes: 2042 * 256 * 256 * 2,
    });
  });

  test("a block of a region volume is found from where the region sits", () => {
    // That region, loaded at level 2; then its low display corner block.
    const loaded = {
      level: 2,
      box: { origin: [2043, 256, 256] as [number, number, number], dims: [2042, 256, 256] as [number, number, number] },
    };
    const picked = selectZarrBlock(description, loaded, {
      origin: [0, 0, 0],
      dims: [1021, 128, 128],
    });
    expect(picked.region).toEqual([
      [8172, 12256],
      [512, 1024],
      [512, 1024],
    ]);
    expect(picked.level).toBe(1);
  });

  test("a block too large to gain a level stays on the one loaded", () => {
    expect(
      selectZarrBlock(
        description,
        { level: 3 },
        { origin: [0, 0, 0], dims: [2043, 256, 256] },
      ).level,
    ).toBe(3);
  });
});
