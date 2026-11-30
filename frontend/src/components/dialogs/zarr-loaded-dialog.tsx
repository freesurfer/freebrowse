import { useFreeBrowseStore } from "@/store";
import type { ZarrLoadNotice } from "@/store/zarr-slice";
import { getFreeBrowseConfig } from "@/lib/deployment-config";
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
  const { level, levelCount } = notice;
  const size = `${notice.dims.join(" x ")} voxels at ${triple(notice.spacingUm)} µm`;
  if (level === 0) {
    return `Level 0 was loaded (${size}). This is the finest level: the store's full resolution.`;
  }
  const finer = level === 1 ? "1 finer level" : `${level} finer levels`;
  return (
    `Level ${level} was loaded (${size}). Levels run from 0, the finest, to ` +
    `${levelCount - 1}: this is a reduced-resolution copy, and the store has ` +
    `${finer} that ${level === 1 ? "is" : "are"} too large to load whole.`
  );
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
            A zarr store is read into memory one whole resolution level at a
            time, at the finest level that fits.
          </DialogDescription>
        </DialogHeader>

        <ul className="space-y-4 max-h-[50vh] overflow-y-auto">
          {notices.map((notice) => (
            <li key={notice.url} className="text-sm space-y-1">
              <p className="font-medium break-all" title={notice.url}>
                {notice.name}
              </p>
              <p>{levelSummary(notice)}</p>
              {zarrViewUrl && (
                <p>
                  <a
                    href={zarrViewUrl(notice.url)}
                    className="text-primary underline underline-offset-2"
                    onClick={clearNotices}
                    {...(hasDrawing
                      ? { target: "_blank", rel: "noopener noreferrer" }
                      : {})}
                  >
                    Click here to open the volume in the streaming viewer
                  </a>
                  {hasDrawing && " (in a new tab, so your drawing stays open)"}
                </p>
              )}
            </li>
          ))}
        </ul>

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
