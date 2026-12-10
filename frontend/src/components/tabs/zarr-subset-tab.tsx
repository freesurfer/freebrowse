import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { LabeledSliderWithInput } from "@/components/ui/labeled-slider-with-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ZarrSubsetControls } from "@/hooks/use-zarr-subset";
import { formatBytes } from "@/lib/rendering";
import { ExternalLink } from "lucide-react";
import { describeZarrRegion, formatZarrRegion } from "@/lib/zarr-region";

interface ZarrSubsetTabProps {
  /** The view's block selection (`useZarrSubset`), which outlives the tab. */
  subset: ZarrSubsetControls;
}

/** Most blocks along one axis. */
const MAX_BLOCKS = 8;
const AXES = ["X", "Y", "Z"] as const;

const triple = (values: readonly number[]) =>
  values.map((v) => Number(v.toPrecision(3))).join(" x ");

/**
 * The default view's subset tab: split the base zarr volume into blocks,
 * choose one, and see what loading only that block would give. A smaller
 * part of the store fits in memory at a finer pyramid level.
 */
export default function ZarrSubsetTab({ subset }: ZarrSubsetTabProps) {
  const { available, origin, active, grid, block, selection, load } = subset;

  return (
    <div className="flex flex-col h-full">
      <div className="border-b px-4 py-3">
        <h2 className="text-lg font-semibold">Zarr Subset</h2>
        <p className="text-sm text-muted-foreground">
          Choose a block of a zarr volume to load at a finer level
        </p>
      </div>
      <ScrollArea className="flex-1 min-h-0">
        <div className="grid gap-4 p-4">
          {!available && (
            <p className="text-sm text-muted-foreground" role="note">
              Blocks are chosen on the first layer, which must be a volume
              read from a zarr store. Move a zarr volume to the bottom of the
              layer list, or load the store on its own.
            </p>
          )}

          <div className="space-y-2">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="zarr-subset-active"
                checked={active}
                disabled={!available}
                onCheckedChange={(checked) =>
                  checked === true ? subset.start() : subset.stop()
                }
              />
              <Label htmlFor="zarr-subset-active" className="text-sm font-medium">
                Select a block
              </Label>
            </div>
            <p className="text-xs text-muted-foreground">
              Switches to the Render view and draws the volume as separate
              blocks. Click a block, or choose one with the Block Picker below. Turning
              this off brings the previous view back; leaving this tab turns
              it off and keeps the view.
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium">Selected block</h3>
              <Button
                variant="outline"
                size="sm"
                disabled={!block}
                onClick={subset.clearBlock}
              >
                Clear
              </Button>
            </div>
            <div className="text-sm space-y-1" aria-label="Block selection">
              {!active && (
                <p className="text-muted-foreground">
                  Turn on &ldquo;Select a block&rdquo; to choose one.
                </p>
              )}
              {active && !selection && (
                <p className="text-muted-foreground">
                  No block selected. Click one in the render, or use the Block
                  Picker.
                </p>
              )}
              {selection && origin && (
                <>
                  <p>
                    Block {block?.map((v) => v + 1).join(", ")} of{" "}
                    {grid.join(" x ")}: {describeZarrRegion(selection.region)}
                  </p>
                  <p>
                    Would load level {selection.level} (
                    {selection.box.dims.join(" x ")} voxels at{" "}
                    {triple(selection.spacingUm)} µm,{" "}
                    {formatBytes(selection.bytes)} per channel).
                  </p>
                  <p className="text-muted-foreground">
                    {selection.level < origin.level
                      ? `That is ${origin.level - selection.level} level${origin.level - selection.level === 1 ? "" : "s"} finer than the level ${origin.level} shown now.`
                      : origin.level === 0
                        ? "The volume is already at level 0, the store's full resolution."
                        : `That is the level shown now: this block is too large to load any finer. Use more blocks.`}
                  </p>
                  <p className="text-xs text-muted-foreground break-all">
                    region={formatZarrRegion(selection.region)}
                  </p>
                </>
              )}
            </div>
            <Button
              className="w-full"
              disabled={!load}
              onClick={() =>
                load && window.open(load.address, "_blank", "noopener")
              }
            >
              <ExternalLink className="h-4 w-4 mr-2" />
              Load this block
            </Button>
            <p className="text-xs text-muted-foreground">
              Opens a new window with only this block
              {load && load.stores.length > 1
                ? `, from the ${load.stores.length} zarr stores on this grid`
                : ""}
              . This window stays as it is.
              {load && load.leftOut.length > 0
                ? ` Left out, as not from a zarr store on this grid: ${load.leftOut.join(", ")}.`
                : ""}
            </p>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-medium">Block Subdivision</h3>
            {AXES.map((axis, a) => (
              <LabeledSliderWithInput
                key={axis}
                label={`Blocks ${axis}`}
                value={grid[a]}
                onValueChange={(value) => subset.setGrid(a, Math.round(value))}
                min={1}
                max={MAX_BLOCKS}
                step={1}
                decimalPlaces={0}
                disabled={!available}
              />
            ))}
            <LabeledSliderWithInput
              label="Explode"
              value={subset.explode}
              onValueChange={subset.setExplode}
              min={1}
              max={2.8}
              step={0.1}
              decimalPlaces={1}
              disabled={!available}
            />
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-medium">Block Picker</h3>
            {AXES.map((axis, a) => (
              <LabeledSliderWithInput
                key={axis}
                label={`Position ${axis}`}
                value={(block?.[a] ?? 0) + 1}
                onValueChange={(value) =>
                  subset.setBlock(a, Math.round(value) - 1)
                }
                min={1}
                // A slider needs a range, so a single block still shows 1..2.
                max={Math.max(grid[a], 2)}
                step={1}
                decimalPlaces={0}
                disabled={!active || grid[a] < 2}
              />
            ))}
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}
