import { useState } from "react";
import { useFreeBrowseStore } from "@/store";
import {
  ImageIcon,
  Link,
  Plus,
  Upload,
  Trash2,
  Eye,
  EyeOff,
  Save,
  Edit,
  Pencil,
  Download,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabeledSliderWithInput } from "@/components/ui/labeled-slider-with-input";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useCapabilities } from "@/lib/capabilities";
import { ZARR_SUPPORTED } from "@/lib/zarr";
import { describeZarrRegion } from "@/lib/zarr-region";
import { MAX_ZARR_OVERLAYS } from "@/hooks/use-zarr-stream";
import { deploymentConfig } from "@/lib/deployment-config";
import type { ZarrStream, ZarrVolumeOrigin } from "@/store/zarr-slice";
import type { NiiVue, NVImage } from "@niivue/niivue";

interface SceneDetailsTabProps {
  nvRef: React.RefObject<NiiVue | null>;
  serverlessMode: boolean;
  getVolumes: () => NVImage[];
  onToggleVisibility: (id: string) => void;
  onEditVolume: (index: number) => void;
  canEditVolume: (index: number) => boolean;
  onRemoveVolume: (index: number) => void;
  onAddMoreFiles: () => void;
  onLoadUrl: (url: string) => void;
  /** Zarr view: stream a store on top of the base. */
  onAddZarrStore: (url: string) => void;
  /** Zarr view: show another channel or timepoint of a streamed store. */
  onSelectZarrFrame: (
    volumeId: string,
    selection: { channel?: number; timepoint?: number },
  ) => void;
  onCreateDrawingLayer: () => void;
  onSaveScene: (isDownload: boolean) => void;
  onOpacityChange: (value: number) => void;
  onFrameChange: (value: number) => void;
  onContrastMinChange: (value: number) => void;
  onContrastMaxChange: (value: number) => void;
  onColormapChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  onMoveVolumeUp: () => void;
  onMoveVolumeDown: () => void;
}

/**
 * "zarr level 3/6 (0 = finest), 20.5 x 29 x 20.5 µm": the resolution in
 * memory, and the part of the store it covers when that is not all of it.
 */
function zarrSummary(origin: ZarrVolumeOrigin): string {
  const spacing = origin.spacingUm
    .map((s) => Number(s.toPrecision(3)))
    .join(" x ");
  const region = origin.region
    ? `, region ${describeZarrRegion(origin.region)}`
    : "";
  return `zarr level ${origin.level}/${origin.levelCount - 1} (0 = finest), ${spacing} µm${region}`;
}

/** Channel and timepoint pickers for a streamed store that has several. */
function ZarrFrameSelect({
  stream,
  disabled,
  onSelect,
}: {
  stream: ZarrStream;
  disabled: boolean;
  onSelect: (selection: { channel?: number; timepoint?: number }) => void;
}) {
  const { channels, timepoints } = stream.description;
  if (channels.length <= 1 && timepoints <= 1) return null;
  return (
    <>
      {channels.length > 1 && (
        <div className="space-y-2">
          <Label className="text-sm font-medium">Channel</Label>
          <Select
            aria-label="Channel"
            value={String(stream.channel)}
            disabled={disabled}
            onChange={(e) => onSelect({ channel: Number(e.target.value) })}
          >
            {channels.map((name, index) => (
              <option key={index} value={index}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      )}
      {timepoints > 1 && (
        <div className="space-y-2">
          <Label className="text-sm font-medium">Timepoint</Label>
          <Select
            aria-label="Timepoint"
            value={String(stream.timepoint)}
            disabled={disabled}
            onChange={(e) => onSelect({ timepoint: Number(e.target.value) })}
          >
            {Array.from({ length: timepoints }, (_, index) => (
              <option key={index} value={index}>
                {index + 1} of {timepoints}
              </option>
            ))}
          </Select>
        </div>
      )}
    </>
  );
}

export default function SceneDetailsTab({
  nvRef,
  serverlessMode,
  getVolumes,
  onToggleVisibility,
  onEditVolume,
  canEditVolume,
  onRemoveVolume,
  onAddMoreFiles,
  onLoadUrl,
  onAddZarrStore,
  onSelectZarrFrame,
  onCreateDrawingLayer,
  onSaveScene,
  onOpacityChange,
  onFrameChange,
  onContrastMinChange,
  onContrastMaxChange,
  onColormapChange,
  onMoveVolumeUp,
  onMoveVolumeDown,
}: SceneDetailsTabProps) {
  const currentImageIndex = useFreeBrowseStore((s) => s.currentImageIndex);
  const setCurrentImageIndex = useFreeBrowseStore(
    (s) => s.setCurrentImageIndex,
  );
  const drawingOptions = useFreeBrowseStore((s) => s.drawingOptions);
  const zarrVolumes = useFreeBrowseStore((s) => s.zarrVolumes);
  const urlLoading = useFreeBrowseStore(
    (s) => s.urlLoadStatus.state === "loading",
  );
  const capabilities = useCapabilities();
  const zarrMode = useFreeBrowseStore((s) => s.appMode === "zarr");
  const [urlText, setUrlText] = useState("");

  const zarrStreams = useFreeBrowseStore((s) => s.zarrStreams);
  // A second streamed store can go on top of the base, and only one.
  const canAddZarrStore =
    zarrMode &&
    zarrStreams.length >= 1 &&
    zarrStreams.length - 1 < MAX_ZARR_OVERLAYS;

  const submitUrl = (event: React.FormEvent) => {
    event.preventDefault();
    if (!urlText.trim() || urlLoading) return;
    onLoadUrl(urlText);
    setUrlText("");
  };
  const addUrl = () => {
    if (!urlText.trim() || urlLoading) return;
    onAddZarrStore(urlText);
    setUrlText("");
  };

  const colormaps: string[] = nvRef.current?.colormaps ?? [];
  const volumes = getVolumes();
  const currentVolume =
    currentImageIndex !== null ? volumes[currentImageIndex] : null;
  const currentStream = currentVolume
    ? zarrStreams.find((stream) => stream.volumeId === currentVolume.id)
    : undefined;

  return (
    <div className="flex flex-col h-full">
      <div className="border-b px-4 py-3">
        <h2 className="text-lg font-semibold">Volumetric Details</h2>
        <p className="text-sm text-muted-foreground">
          Manage volumes and adjust properties
        </p>
      </div>
      <ScrollArea className="max-h-[50%] min-h-0">
        {volumes.length > 0 ? (
          <div className="grid gap-2 p-4">
            {volumes.map((volume, index) => (
              <div
                key={volume.id}
                className={cn(
                  "flex items-center gap-2 p-2 rounded-md cursor-pointer",
                  currentImageIndex === index
                    ? "bg-muted"
                    : "hover:bg-muted/50",
                )}
                onClick={() => setCurrentImageIndex(index)}
              >
                <div className="flex-shrink-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      // niivue-mono assigns every loaded volume an id; the
                      // type keeps it optional, so guard rather than assert.
                      if (volume.id) onToggleVisibility(volume.id);
                    }}
                  >
                    {volume.visible !== false ? (
                      <Eye className="h-3 w-3" />
                    ) : (
                      <EyeOff className="h-3 w-3 opacity-50" />
                    )}
                  </Button>
                </div>
                <div className="flex-1 w-0">
                  <p className="text-sm font-medium break-words">
                    {volume.name || `Volume ${index + 1}`}
                  </p>
                  {volume.id && zarrVolumes[volume.id] && (
                    <p
                      className="text-xs text-muted-foreground"
                      title={zarrVolumes[volume.id].url}
                    >
                      {zarrSummary(zarrVolumes[volume.id])}
                    </p>
                  )}
                </div>
                <div className="flex-shrink-0 flex gap-1">
                  {capabilities.drawing && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0 hover:bg-blue-100 hover:text-blue-600 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditVolume(index);
                      }}
                      disabled={!canEditVolume(index)}
                      title={
                        canEditVolume(index)
                          ? "Edit as drawing"
                          : "Cannot edit - must match background dimensions and affine"
                      }
                    >
                      <Edit className="h-3 w-3" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0 hover:bg-destructive hover:text-destructive-foreground"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveVolume(index);
                    }}
                    title="Delete volume"
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full p-4 text-center text-muted-foreground">
            <ImageIcon className="h-8 w-8 mb-2" />
            <p>No images</p>
          </div>
        )}
        <div className="p-2 border-t space-y-2">
          {capabilities.fileUpload && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={onAddMoreFiles}
            >
              <Upload className="mr-2 h-4 w-4" />
              Load volumes
            </Button>
          )}
          <form
            className={cn("flex gap-2", zarrMode && "flex-wrap")}
            onSubmit={submitUrl}
          >
            <Input
              type="text"
              aria-label={
                zarrMode
                  ? "OME-Zarr store URL"
                  : ZARR_SUPPORTED
                    ? "Volume or zarr URL"
                    : "Volume URL"
              }
              placeholder={
                zarrMode
                  ? "OME-Zarr store URL"
                  : ZARR_SUPPORTED
                    ? "Volume or OME-Zarr URL"
                    : "Volume URL"
              }
              className={cn("h-8 text-xs", zarrMode && "basis-full")}
              value={urlText}
              onChange={(e) => setUrlText(e.target.value)}
              disabled={urlLoading}
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              className={cn(zarrMode && "flex-1")}
              disabled={!urlText.trim() || urlLoading}
              title={zarrMode ? "Stream this store" : "Load from URL"}
            >
              <Link className="mr-2 h-4 w-4" />
              {urlLoading ? "Loading" : zarrMode ? "Open" : "Load"}
            </Button>
            {zarrMode && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={addUrl}
                disabled={!urlText.trim() || urlLoading || !canAddZarrStore}
                title={
                  canAddZarrStore
                    ? "Stream this store on top of the base store"
                    : zarrStreams.length === 0
                      ? "Open a base store first"
                      : "Only one store can be streamed on top of the base"
                }
              >
                <Plus className="mr-2 h-4 w-4" />
                Add
              </Button>
            )}
          </form>
          {capabilities.drawing && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={onCreateDrawingLayer}
              disabled={drawingOptions.enabled || volumes.length === 0}
            >
              <Pencil className="mr-2 h-4 w-4" />
              Create empty drawing layer
            </Button>
          )}
          {capabilities.save && (
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => onSaveScene(false)}
                disabled={
                  volumes.length === 0 || drawingOptions.enabled || serverlessMode
                }
              >
                <Save className="mr-2 h-4 w-4" />
                Save
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={() => onSaveScene(true)}
                disabled={
                  volumes.length === 0 ||
                  drawingOptions.enabled ||
                  deploymentConfig.downloadDisabled
                }
                title={
                  deploymentConfig.downloadDisabled
                    ? "Download is disabled in this deployment"
                    : undefined
                }
              >
                <Download className="mr-2 h-4 w-4" />
                Download
              </Button>
            </div>
          )}
        </div>
      </ScrollArea>
      <ScrollArea className="flex-1 min-h-0">
        {currentVolume ? (
          <div className="grid gap-4 p-4">
            {!zarrMode && (
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={onMoveVolumeUp}
                  disabled={currentImageIndex === null || currentImageIndex === 0}
                >
                  <ChevronUp className="mr-2 h-4 w-4" />
                  Move up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={onMoveVolumeDown}
                  disabled={
                    currentImageIndex === null ||
                    currentImageIndex === volumes.length - 1
                  }
                >
                  <ChevronDown className="mr-2 h-4 w-4" />
                  Move down
                </Button>
              </div>
            )}
            {currentStream && (
              <ZarrFrameSelect
                stream={currentStream}
                disabled={urlLoading}
                onSelect={(selection) =>
                  onSelectZarrFrame(currentStream.volumeId, selection)
                }
              />
            )}
            {(currentVolume.nFrame4D || 1) > 1 && (
              <LabeledSliderWithInput
                label="Frame"
                value={currentVolume.frame4D ?? 0}
                onValueChange={onFrameChange}
                min={0}
                max={(currentVolume.nFrame4D || 1) - 1}
                step={1}
              />
            )}
            <LabeledSliderWithInput
              label="Opacity"
              value={currentVolume.opacity ?? 1}
              onValueChange={onOpacityChange}
              min={0}
              max={1}
              step={0.01}
            />
            <LabeledSliderWithInput
              label="Contrast Min"
              value={currentVolume.calMin ?? 0}
              onValueChange={onContrastMinChange}
              min={currentVolume.globalMin ?? 0}
              max={currentVolume.globalMax ?? 255}
              step={0.1}
              decimalPlaces={1}
            />
            <LabeledSliderWithInput
              label="Contrast Max"
              value={currentVolume.calMax ?? 100}
              onValueChange={onContrastMaxChange}
              min={currentVolume.globalMin ?? 0}
              max={currentVolume.globalMax ?? 255}
              step={0.1}
              decimalPlaces={1}
            />
            <div className="space-y-2">
              <Label className="text-sm font-medium">Colormap</Label>
              <Select
                value={
                  // niivue lists canonical names ("Gray") but a loader may
                  // have set another case ("gray").
                  colormaps.find(
                    (c) =>
                      c.toLowerCase() ===
                      (currentVolume.colormap || "gray").toLowerCase(),
                  ) ?? currentVolume.colormap
                }
                onChange={onColormapChange}
              >
                {colormaps.map((colormap: string) => (
                  <option key={colormap} value={colormap}>
                    {colormap}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full p-4 text-center text-muted-foreground"></div>
        )}
      </ScrollArea>
    </div>
  );
}
