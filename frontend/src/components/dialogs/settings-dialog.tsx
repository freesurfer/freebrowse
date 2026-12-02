import { useId } from "react";
import { useFreeBrowseStore } from "@/store";
import { useViewerOptions } from "@/hooks/use-viewer-options";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { LabeledSliderWithInput } from "@/components/ui/labeled-slider-with-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { WEBGPU_HELP_URL, webGpuSupported } from "@/lib/rendering";
import type { NiiVue } from "@niivue/niivue";

interface SettingsDialogProps {
  nvRef: React.RefObject<NiiVue | null>;
  /** Switch the renderer; restarts the view. */
  onUseWebGpuChange: (useWebGpu: boolean) => void;
  /** The viewer belongs to an embedding page, which chooses its renderer. */
  hostInstance?: boolean;
}

export default function SettingsDialog({
  nvRef,
  onUseWebGpuChange,
  hostInstance = false,
}: SettingsDialogProps) {
  const uid = useId();
  const useWebGpu = useFreeBrowseStore((s) => s.useWebGpu);
  const activeBackend = useFreeBrowseStore((s) => s.activeBackend);
  const skipDiskCacheConfirmation = useFreeBrowseStore(
    (s) => s.skipDiskCacheConfirmation,
  );
  const setSkipDiskCacheConfirmation = useFreeBrowseStore(
    (s) => s.setSkipDiskCacheConfirmation,
  );
  const hasWebGpu = webGpuSupported();
  // Asked for WebGPU, the browser offers it, and the view still came up on
  // WebGL2: it could not get a graphics adapter.
  const webGpuFailed = useWebGpu && hasWebGpu && activeBackend === "webgl2";
  const skipZarrLoadNotice = useFreeBrowseStore((s) => s.skipZarrLoadNotice);
  const setSkipZarrLoadNotice = useFreeBrowseStore(
    (s) => s.setSkipZarrLoadNotice,
  );
  const settingsDialogOpen = useFreeBrowseStore((s) => s.settingsDialogOpen);
  const setSettingsDialogOpen = useFreeBrowseStore(
    (s) => s.setSettingsDialogOpen,
  );
  const skipRemoveConfirmation = useFreeBrowseStore(
    (s) => s.skipRemoveConfirmation,
  );
  const setSkipRemoveConfirmation = useFreeBrowseStore(
    (s) => s.setSkipRemoveConfirmation,
  );
  const skipImagingUploadConfirmation = useFreeBrowseStore(
    (s) => s.skipImagingUploadConfirmation,
  );
  const setSkipImagingUploadConfirmation = useFreeBrowseStore(
    (s) => s.setSkipImagingUploadConfirmation,
  );
  const skipSessionDeleteConfirmation = useFreeBrowseStore(
    (s) => s.skipSessionDeleteConfirmation,
  );
  const setSkipSessionDeleteConfirmation = useFreeBrowseStore(
    (s) => s.setSkipSessionDeleteConfirmation,
  );

  const {
    viewerOptions,
    handleCrosshairWidthChange,
    handleCrosshairGapChange,
    handleInterpolateVoxelsChange,
    handleCrosshairVisibleChange,
    handleCrosshairColorChange,
    handleOverlayOutlineWidthChange,
    handleColorbarChange,
    handleRadiologicalChange,
  } = useViewerOptions(nvRef);

  return (
    <Dialog open={settingsDialogOpen} onOpenChange={setSettingsDialogOpen}>
      <DialogContent
        onClose={() => setSettingsDialogOpen(false)}
        className="max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>FreeBrowse Settings</DialogTitle>
          <DialogDescription>
            Configure the FreeBrowse viewer settings
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6 py-4">
          {/* Left column: appearance controls */}
          <div className="space-y-6">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Appearance
            </h3>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">Crosshair Width</Label>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  onClick={() =>
                    handleCrosshairVisibleChange(
                      !viewerOptions.crosshairVisible,
                    )
                  }
                >
                  {viewerOptions.crosshairVisible ? (
                    <Eye className="h-4 w-4" />
                  ) : (
                    <EyeOff className="h-4 w-4 opacity-50" />
                  )}
                </Button>
              </div>
              <LabeledSliderWithInput
                label=""
                value={viewerOptions.crosshairWidth}
                onValueChange={handleCrosshairWidthChange}
                min={0.0}
                max={5}
                step={0.1}
                decimalPlaces={1}
                disabled={!viewerOptions.crosshairVisible}
              />
            </div>

            <div className="space-y-2">
              <LabeledSliderWithInput
                label="Crosshair Gap"
                value={viewerOptions.crosshairGap}
                onValueChange={handleCrosshairGapChange}
                min={0.0}
                max={10.0}
                step={0.5}
                decimalPlaces={1}
                disabled={!viewerOptions.crosshairVisible}
              />
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-medium">Crosshair Color</Label>
              <Input
                type="color"
                value={`#${Math.round(viewerOptions.crosshairColor[0] * 255)
                  .toString(16)
                  .padStart(2, "0")}${Math.round(
                  viewerOptions.crosshairColor[1] * 255,
                )
                  .toString(16)
                  .padStart(2, "0")}${Math.round(
                  viewerOptions.crosshairColor[2] * 255,
                )
                  .toString(16)
                  .padStart(2, "0")}`}
                onChange={(e) => handleCrosshairColorChange(e.target.value)}
                className="w-full h-10"
              />
            </div>
            {/*
            // PW 20251210: Ruler UI elements commented out for now.  Only shows
            //              in first panel and unclear what the scale is
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">Ruler Width</Label>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  onClick={() =>
                    handleRulerVisibleChange(!viewerOptions.rulerVisible)
                  }
                >
                  {viewerOptions.rulerVisible ? (
                    <Eye className="h-4 w-4" />
                  ) : (
                    <EyeOff className="h-4 w-4 opacity-50" />
                  )}
                </Button>
              </div>
              <LabeledSliderWithInput
                label=""
                value={viewerOptions.rulerWidth}
                onValueChange={handleRulerWidthChange}
                min={0.0}
                max={10.0}
                step={0.1}
                decimalPlaces={1}
                disabled={!viewerOptions.rulerVisible}
              />
            </div>
            */}

            <div className="space-y-2">
              <LabeledSliderWithInput
                label="Overlay Outline Width"
                value={viewerOptions.overlayOutlineWidth}
                onValueChange={handleOverlayOutlineWidthChange}
                min={0.0}
                max={2.0}
                step={0.1}
                decimalPlaces={1}
              />
            </div>
          </div>

          {/* Right column: view options and confirmation toggles */}
          <div className="space-y-6">
            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                View Options
              </h3>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-show-colorbar`}
                  checked={viewerOptions.isColorbar}
                  onCheckedChange={(checked) =>
                    handleColorbarChange(checked as boolean)
                  }
                />
                <Label htmlFor={`${uid}-show-colorbar`} className="text-sm font-medium">
                  Show Colorbar
                </Label>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-radiological-view`}
                  checked={viewerOptions.isRadiologicalConvention}
                  onCheckedChange={(checked) =>
                    handleRadiologicalChange(checked as boolean)
                  }
                />
                <Label
                  htmlFor={`${uid}-radiological-view`}
                  className="text-sm font-medium"
                >
                  Radiological View
                </Label>
              </div>

              {/* "Sagittal Nose on Left" is hidden: niivue-mono has no such
                  option (migration plan Step 8, item 8j). The store field and
                  `handleSagittalNoseLeftChange` are kept so the toggle can be
                  restored once upstream supports it. */}

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-interpolate-voxels`}
                  checked={viewerOptions.interpolateVoxels}
                  onCheckedChange={(checked) =>
                    handleInterpolateVoxelsChange(checked as boolean)
                  }
                />
                <Label
                  htmlFor={`${uid}-interpolate-voxels`}
                  className="text-sm font-medium"
                >
                  Interpolate Voxels
                </Label>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Rendering
              </h3>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-use-webgpu`}
                  checked={useWebGpu && hasWebGpu}
                  disabled={!hasWebGpu || hostInstance}
                  onCheckedChange={(checked) =>
                    onUseWebGpuChange(checked === true)
                  }
                />
                <Label htmlFor={`${uid}-use-webgpu`} className="text-sm font-medium">
                  Use WebGPU when available
                </Label>
              </div>
              <p className="text-xs text-muted-foreground">
                {hostInstance
                  ? "The page embedding FreeBrowse chooses the renderer."
                  : !hasWebGpu
                    ? "This browser does not offer WebGPU, so FreeBrowse is using WebGL2."
                    : webGpuFailed
                      ? "WebGPU could not start in this browser, so FreeBrowse is using WebGL2."
                      : activeBackend
                        ? `Now using ${activeBackend === "webgpu" ? "WebGPU" : "WebGL2"}. WebGPU lets streamed zarr stores use more GPU memory.`
                        : "WebGPU lets streamed zarr stores use more GPU memory."}{" "}
                {(!hasWebGpu || webGpuFailed) && !hostInstance && (
                  <a
                    href={WEBGPU_HELP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    How to enable WebGPU in your browser
                  </a>
                )}
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Confirmations
              </h3>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-skip-remove-confirmation`}
                  checked={skipRemoveConfirmation}
                  onCheckedChange={(checked) =>
                    setSkipRemoveConfirmation(checked as boolean)
                  }
                />
                <Label
                  htmlFor={`${uid}-skip-remove-confirmation`}
                  className="text-sm font-medium"
                >
                  Don't ask me to confirm removals
                </Label>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-skip-imaging-upload-confirmation-settings`}
                  checked={skipImagingUploadConfirmation}
                  onCheckedChange={(checked) =>
                    setSkipImagingUploadConfirmation(checked as boolean)
                  }
                />
                <Label
                  htmlFor={`${uid}-skip-imaging-upload-confirmation-settings`}
                  className="text-sm font-medium"
                >
                  Don't ask me to confirm imaging data uploads
                </Label>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-skip-session-delete-confirmation-settings`}
                  checked={skipSessionDeleteConfirmation}
                  onCheckedChange={(checked) =>
                    setSkipSessionDeleteConfirmation(checked as boolean)
                  }
                />
                <Label
                  htmlFor={`${uid}-skip-session-delete-confirmation-settings`}
                  className="text-sm font-medium"
                >
                  Don't ask me to confirm session deletions
                </Label>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-skip-disk-cache-confirmation-settings`}
                  checked={skipDiskCacheConfirmation}
                  onCheckedChange={(checked) =>
                    setSkipDiskCacheConfirmation(checked as boolean)
                  }
                />
                <Label
                  htmlFor={`${uid}-skip-disk-cache-confirmation-settings`}
                  className="text-sm font-medium"
                >
                  Don't ask me to confirm turning on the zarr disk cache
                </Label>
              </div>

              <div className="flex items-center space-x-2">
                <Checkbox
                  id={`${uid}-skip-zarr-load-notice-settings`}
                  checked={skipZarrLoadNotice}
                  onCheckedChange={(checked) =>
                    setSkipZarrLoadNotice(checked as boolean)
                  }
                />
                <Label
                  htmlFor={`${uid}-skip-zarr-load-notice-settings`}
                  className="text-sm font-medium"
                >
                  Don't tell me which level was loaded from a zarr store
                </Label>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={() => setSettingsDialogOpen(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
