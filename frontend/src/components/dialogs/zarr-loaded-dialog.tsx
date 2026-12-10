import { useFreeBrowseStore } from "@/store";
import type { ZarrLoadNotice } from "@/store/zarr-slice";
import { MAX_ZARR_OVERLAYS } from "@/hooks/use-zarr-stream";
import { getFreeBrowseConfig } from "@/lib/deployment-config";
import { describeZarrRegion } from "@/lib/zarr-region";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

const triple = (values: number[]) =>
  values.map((v) => Number(v.toPrecision(3))).join(" x ");

/** What was read from one store, and how it compares with the rest of it. */
function levelSummary(notice: ZarrLoadNotice): string {
  const { level, levelCount, region } = notice;
  const size = `${notice.dims.join(" x ")} voxels at ${triple(notice.spacingUm)} µm`;
  // A region load reads part of the level, so that is what was too large.
  const what = region
    ? `Level ${level} was loaded for the region ${describeZarrRegion(region)} (${size}).`
    : `Level ${level} was loaded (${size}).`;
  if (level === 0) {
    return `${what} This is the finest level: the store's full resolution.`;
  }
  const finer = level === 1 ? "1 finer level" : `${level} finer levels`;
  return (
    `${what} Levels run from 0, the finest, to ` +
    `${levelCount - 1}: this is a reduced-resolution copy, and the store has ` +
    `${finer} that ${level === 1 ? "is" : "are"} too large to load ` +
    `${region ? "for this region" : "whole"}.`
  );
}

/**
 * Why the listed stores cannot be streamed in one view, or null when they can:
 * the streaming view takes a base and {@link MAX_ZARR_OVERLAYS} store on top,
 * all on the base's level 0 grid.
 */
function apartReason(notices: ZarrLoadNotice[]): string | null {
  if (notices.length > 1 + MAX_ZARR_OVERLAYS) {
    return `The streaming viewer shows at most ${1 + MAX_ZARR_OVERLAYS} stores together, so each of these opens on its own.`;
  }
  const [base, ...rest] = notices;
  const sameGrid = rest.every((n) =>
    n.finestDims.every((d, i) => d === base.finestDims[i]),
  );
  return sameGrid
    ? null
    : "These stores are on different voxel grids, which the streaming viewer cannot show together, so each opens on its own.";
}

/**
 * Shown by the default view after it reads a zarr store into memory: which
 * pyramid level the user is looking at, and a link to the streaming view,
 * which reads the store at full resolution on demand.
 */
export default function ZarrLoadedDialog() {
  const notices = useFreeBrowseStore((s) => s.zarrLoadNotices);
  const clearNotices = useFreeBrowseStore((s) => s.clearZarrLoadNotices);
  const skip = useFreeBrowseStore((s) => s.skipZarrLoadNotice);
  const setSkip = useFreeBrowseStore((s) => s.setSkipZarrLoadNotice);
  // Changing views in place empties the scene, so a drawing is kept by
  // opening the streaming view in a new tab instead.
  const hasDrawing = useFreeBrowseStore((s) => s.drawingOptions.enabled);
  // Null in a library host, which has no route to link to.
  const { zarrViewUrl } = getFreeBrowseConfig();
  // Several stores also get a link that streams them together, when that
  // works; when it does not, a line says why.
  const apart = notices.length > 1 ? apartReason(notices) : null;
  const together = notices.length > 1 && apart === null;

  // Each link carries the colormap its store was loaded with.
  const streamingLink = (stores: ZarrLoadNotice[], text: string) =>
    zarrViewUrl && (
      <p>
        <a
          href={zarrViewUrl(
            stores.map(({ url, colormap }) => ({ url, colormap })),
          )}
          className="text-primary underline underline-offset-2"
          onClick={clearNotices}
          {...(hasDrawing
            ? { target: "_blank", rel: "noopener noreferrer" }
            : {})}
        >
          {text}
        </a>
      </p>
    );

  return (
    <Dialog
      open={notices.length > 0}
      onOpenChange={(open) => {
        if (!open) clearNotices();
      }}
    >
      <DialogContent onClose={clearNotices}>
        <DialogHeader>
          <DialogTitle>
            {notices.length > 1 ? "Zarr stores loaded" : "Zarr store loaded"}
          </DialogTitle>
          <DialogDescription>
            {notices.some((n) => n.region)
              ? "A zarr store, or a region of one, is read into memory at the finest resolution level that fits."
              : "A zarr store is read into memory one whole resolution level at a time, at the finest level that fits."}
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-4 max-h-[50vh] overflow-y-auto">
          {notices.map((notice) => (
            <li key={notice.url} className="text-sm space-y-1">
              <p className="font-medium break-all" title={notice.url}>
                {notice.name}
              </p>
              <p>{levelSummary(notice)}</p>
              {streamingLink(
                [notice],
                "Click here to open the volume in the streaming viewer",
              )}
            </li>
          ))}
        </ul>

        {zarrViewUrl && (together || apart || hasDrawing) && (
          <div className="text-sm mt-4 space-y-1">
            {together &&
              streamingLink(
                notices,
                "Click here to open the volumes together in the streaming viewer",
              )}
            {apart && <p className="text-muted-foreground">{apart}</p>}
            {hasDrawing && (
              <p className="text-muted-foreground">
                The streaming viewer opens in a new tab, so your drawing stays
                open.
              </p>
            )}
          </div>
        )}

        <div className="flex items-center space-x-2 mt-4">
          <Checkbox
            id="skip-zarr-load-notice"
            checked={skip}
            onCheckedChange={(checked) => setSkip(checked === true)}
          />
          <Label htmlFor="skip-zarr-load-notice" className="text-sm">
            Don't show this again
          </Label>
        </div>

        <DialogFooter>
          <Button onClick={clearNotices}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
