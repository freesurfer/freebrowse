import { useId } from "react";
import { useFreeBrowseStore } from "@/store";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import type { NvdFormat } from "@/store/types";
import type { NiiVue } from "@niivue/niivue";

interface SaveDialogProps {
  nvRef: React.RefObject<NiiVue | null>;
  onConfirm: () => void;
  onCancel: () => void;
  onVolumeUrlChange: (index: number, url: string) => void;
  onVolumeCheckboxChange: (index: number, enabled: boolean) => void;
  onDocumentLocationChange: (location: string) => void;
  onDocumentCheckboxChange: (enabled: boolean) => void;
  onDocumentFormatChange: (format: NvdFormat) => void;
}

export default function SaveDialog({
  nvRef,
  onConfirm,
  onCancel,
  onVolumeUrlChange,
  onVolumeCheckboxChange,
  onDocumentLocationChange,
  onDocumentCheckboxChange,
  onDocumentFormatChange,
}: SaveDialogProps) {
  const uid = useId();
  const saveDialogOpen = useFreeBrowseStore((s) => s.saveDialogOpen);
  const setSaveDialogOpen = useFreeBrowseStore((s) => s.setSaveDialogOpen);
  const saveState = useFreeBrowseStore((s) => s.saveState);

  return (
    <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
      <DialogContent onClose={onCancel}>
        <DialogHeader>
          <DialogTitle>
            {saveState.isDownloadMode ? "Download Scene" : "Save Scene"}
          </DialogTitle>
          <DialogDescription>
            {saveState.isDownloadMode
              ? "Select the files you want to download."
              : "Enter the location where you want to save the scene."}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4">
          <div className="flex items-center gap-3 p-3 border rounded-md">
            <Checkbox
              id={`${uid}-document-checkbox`}
              checked={saveState.document.enabled}
              onCheckedChange={onDocumentCheckboxChange}
              disabled={!saveState.document.location.trim()}
            />
            <div className="flex-1 min-w-0">
              <Label
                htmlFor={`${uid}-document-checkbox`}
                className="text-sm font-medium"
              >
                {saveState.isDownloadMode
                  ? "NiiVue Document Name"
                  : "NiiVue Document Save Location"}
              </Label>
              <Input
                id={`${uid}-save-location`}
                type="text"
                placeholder={
                  saveState.isDownloadMode
                    ? "Enter filename..."
                    : "Enter file path..."
                }
                value={saveState.document.location}
                onChange={(e) => onDocumentLocationChange(e.target.value)}
                className="mt-1"
              />

              <div className="mt-3">
                <Label className="text-xs font-medium text-muted-foreground">
                  Format
                </Label>
                <RadioGroup
                  value={saveState.document.format}
                  onValueChange={(v) => onDocumentFormatChange(v as NvdFormat)}
                  className="mt-1 flex gap-4"
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="json" id={`${uid}-format-json`} />
                    <Label htmlFor={`${uid}-format-json`} className="text-sm font-normal">
                      JSON
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem
                      value="cbor"
                      id={`${uid}-format-cbor`}
                      disabled={!saveState.isDownloadMode}
                    />
                    <Label
                      htmlFor={`${uid}-format-cbor`}
                      className="text-sm font-normal data-[disabled]:text-muted-foreground"
                      data-disabled={!saveState.isDownloadMode || undefined}
                    >
                      CBOR
                    </Label>
                  </div>
                </RadioGroup>
                {!saveState.isDownloadMode && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    CBOR is download-only: saving to the server rewrites each
                    volume&rsquo;s URL to its upload destination, which needs the
                    text format.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {saveState.volumes.length > 0 && (
          <div className="mt-4">
            <Label className="text-sm font-medium">
              Volumes to {saveState.isDownloadMode ? "Download" : "Save"}
            </Label>
            <div className="mt-2 space-y-4 max-h-48 overflow-y-auto">
              {saveState.volumes.map((volumeState, index) => {
                const volume = nvRef.current?.volumes[index];
                if (!volumeState || !volume) return null;

                return (
                  <div
                    key={index}
                    className="flex items-center gap-3 p-3 border rounded-md"
                  >
                    <Checkbox
                      id={`${uid}-volume-${index}`}
                      checked={volumeState.enabled}
                      onCheckedChange={(checked) =>
                        onVolumeCheckboxChange(index, checked === true)
                      }
                    />
                    <div className="flex-1 min-w-0">
                      <Label
                        htmlFor={`${uid}-volume-${index}`}
                        className="text-sm font-medium"
                      >
                        {volume.name || `Volume ${index + 1}`}
                      </Label>
                      <Input
                        type="text"
                        placeholder={
                          saveState.isDownloadMode
                            ? "Enter filename..."
                            : "Enter path..."
                        }
                        value={volumeState.url || ""}
                        onChange={(e) =>
                          onVolumeUrlChange(index, e.target.value)
                        }
                        className="mt-1 text-xs"
                      />
                      {volumeState.zarrLevel !== undefined && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Read from a zarr store (level {volumeState.zarrLevel}
                          ). The document embeds this level&rsquo;s voxels, not
                          a link to the store; check to also save it as NIfTI.
                        </p>
                      )}
                      {!saveState.isDownloadMode &&
                        volumeState.zarrLevel === undefined &&
                        volumeState.isExternal &&
                        !volumeState.enabled && (
                          <p className="text-xs text-muted-foreground mt-1">
                            External URL - check to save with custom path
                          </p>
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            onClick={onConfirm}
            disabled={
              !saveState.document.enabled &&
              !saveState.volumes.some((v) => v.enabled)
            }
          >
            OK
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
