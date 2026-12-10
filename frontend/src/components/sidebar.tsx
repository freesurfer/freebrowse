import { useEffect } from "react";
import { useFreeBrowseStore } from "@/store";
import {
  FileText,
  Box,
  Boxes,
  Brain,
  Database,
  Pencil,
  SlidersHorizontal,
} from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useCapabilities } from "@/lib/capabilities";
import { getFreeBrowseConfig } from "@/lib/deployment-config";
import { ZARR_SUPPORTED } from "@/lib/zarr";
import type { NiiVue, NVImage, NVMeshLayer } from "@niivue/niivue";
import type { FileItem } from "@/components/file-list";
import NvdTab from "@/components/tabs/nvd-tab";
import DataTab from "@/components/tabs/data-tab";
import SceneDetailsTab from "@/components/tabs/scene-details-tab";
import SurfaceDetailsTab from "@/components/tabs/surface-details-tab";
import DrawingTab from "@/components/tabs/drawing-tab";
import AiAnnotationTab from "@/components/tabs/ai-annotation-tab";
import ZarrSettingsTab from "@/components/tabs/zarr-settings-tab";
import ZarrSubsetTab from "@/components/tabs/zarr-subset-tab";
import {
  SUBSET_TAB,
  type ZarrSubsetControls,
} from "@/hooks/use-zarr-subset";
import { Sparkles } from "lucide-react";

interface SidebarProps {
  nvRef: React.RefObject<NiiVue | null>;
  serverlessMode: boolean;
  // File loading
  onNvdFileSelect: (file: FileItem) => void;
  onImagingFileSelect: (file: FileItem) => void;
  onAddMoreFiles: () => void;
  onLoadUrl: (url: string) => void;
  onAddZarrStore: (url: string) => void;
  onSelectZarrFrame: (
    volumeId: string,
    selection: { channel?: number; timepoint?: number },
  ) => void;
  // Zarr settings
  onZarrGpuMemoryChange: (bytes: number) => void;
  onZarrDiskCacheChange: (enabled: boolean) => void;
  onZarrSettingsReset: () => void;
  /** The default view's block selection on the base zarr volume. */
  zarrSubset: ZarrSubsetControls;
  onAddSurfaceFiles: () => void;
  // Volume operations
  getVolumes: () => NVImage[];
  onToggleImageVisibility: (id: string) => void;
  onEditVolume: (index: number) => void;
  canEditVolume: (index: number) => boolean;
  onRemoveVolumeClick: (index: number) => void;
  onOpacityChange: (value: number) => void;
  onFrameChange: (value: number) => void;
  onContrastMinChange: (value: number) => void;
  onContrastMaxChange: (value: number) => void;
  onColormapChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  onMoveVolumeUp: () => void;
  onMoveVolumeDown: () => void;
  // Surface operations
  onToggleSurfaceVisibility: (index: number) => void;
  onRemoveSurfaceClick: (index: number) => void;
  onSurfaceOpacityChange: (value: number) => void;
  onSurfaceColorChange: (hexColor: string) => void;
  onMeshShaderChange: (shaderName: string) => void;
  // Layer operations
  getLayers: () => NVMeshLayer[];
  onAddLayerFiles: () => void;
  onRemoveLayer: (index: number) => void;
  onLayerOpacityChange: (value: number) => void;
  onLayerCalMinChange: (value: number) => void;
  onLayerCalMaxChange: (value: number) => void;
  onLayerColormapChange: (colormap: string) => void;
  onLayerUseNegativeCmapChange: (checked: boolean) => void;
  // Drawing operations
  onCreateDrawingLayer: () => void;
  onDrawModeChange: (mode: "none" | "pen" | "wand") => void;
  onDrawingColormapChange: (
    event: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
  onPenFillChange: (checked: boolean) => void;
  onPenErasesChange: (checked: boolean) => void;
  onPenValueChange: (value: number) => void;
  onDrawingOpacityChange: (value: number) => void;
  onMagicWand2dOnlyChange: (checked: boolean) => void;
  onMagicWandMaxDistanceChange: (value: number) => void;
  onMagicWandThresholdChange: (value: number) => void;
  onDrawUndo: () => void;
  onSaveDrawing: () => void;
  // Save operations
  onSaveScene: (isDownload: boolean) => void;
  // AI annotation operations
  onAiNewSession: (sessionName: string) => Promise<void>;
  onAiLoadSession: (sessionId: string) => Promise<void>;
  onAiRunSegmentation: (mlId: string, labelValue: number) => Promise<void>;
  onAiExitAndSaveSession: () => Promise<void>;
  onAiExitAndDeleteSession: () => Promise<void>;
  onAiRefreshSessions: () => Promise<void>;
}

export default function Sidebar(props: SidebarProps) {
  const activeTab = useFreeBrowseStore((s) => s.activeTab);
  const setActiveTab = useFreeBrowseStore((s) => s.setActiveTab);
  const drawingOptions = useFreeBrowseStore((s) => s.drawingOptions);
  const aiEnabled = useFreeBrowseStore((s) => s.aiEnabled);
  const capabilities = useCapabilities();
  const zarrMode = useFreeBrowseStore((s) => s.appMode === "zarr");
  const showAiTab =
    capabilities.ai && !props.serverlessMode && aiEnabled === true;
  const showBackendTabs = capabilities.backendBrowse && !props.serverlessMode;
  // The subset tab: the default view, with a volume read from a zarr store
  // in the scene. A block is reloaded through the address, so the app must
  // be one that reads it.
  const zarrVolumes = useFreeBrowseStore((s) => s.zarrVolumes);
  useFreeBrowseStore((s) => s.volumeVersion);
  const showSubsetTab =
    ZARR_SUPPORTED &&
    !zarrMode &&
    getFreeBrowseConfig().readUrlParams &&
    props.getVolumes().some((v) => !!v.id && !!zarrVolumes[v.id]);
  useEffect(() => {
    if (activeTab === SUBSET_TAB && !showSubsetTab)
      setActiveTab("sceneDetails");
  }, [activeTab, showSubsetTab, setActiveTab]);

  return (
    <aside
      className={cn(
        "border-l bg-background w-80 overflow-hidden flex flex-col",
      )}
    >
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="flex flex-col flex-1 min-h-0"
      >
        <TabsList className="w-full justify-start border-b rounded-none px-2 h-12 flex-shrink-0">
          <TabsTrigger
            value="sceneDetails"
            className="data-[state=active]:bg-muted"
          >
            <Box className="h-4 w-4 mr-2" />
          </TabsTrigger>
          {zarrMode && (
            <TabsTrigger
              value="zarrSettings"
              title="Zarr settings"
              className="data-[state=active]:bg-muted"
            >
              <SlidersHorizontal className="h-4 w-4 mr-2" />
            </TabsTrigger>
          )}
          {showSubsetTab && (
            <TabsTrigger
              value={SUBSET_TAB}
              title="Zarr subset"
              className="data-[state=active]:bg-muted"
            >
              <Boxes className="h-4 w-4 mr-2" />
            </TabsTrigger>
          )}
          {capabilities.surfaces && (
            <TabsTrigger
              value="surfaceDetails"
              className="data-[state=active]:bg-muted"
            >
              <Brain className="h-4 w-4 mr-2" />
            </TabsTrigger>
          )}
          {capabilities.drawing && (
            <TabsTrigger
              value="drawing"
              className={cn(
                "data-[state=active]:bg-muted",
                !drawingOptions.enabled && "text-muted-foreground",
              )}
              disabled={!drawingOptions.enabled}
            >
              <Pencil className="h-4 w-4 mr-2" />
            </TabsTrigger>
          )}
          {showAiTab && (
            <TabsTrigger
              value="aiAnnotation"
              className="data-[state=active]:bg-muted"
            >
              <Sparkles className="h-4 w-4 mr-2" />
            </TabsTrigger>
          )}
          {showBackendTabs && (
            <TabsTrigger value="nvds" className="data-[state=active]:bg-muted">
              <FileText className="h-4 w-4 mr-2" />
            </TabsTrigger>
          )}
          {showBackendTabs && (
            <TabsTrigger value="data" className="data-[state=active]:bg-muted">
              <Database className="h-4 w-4 mr-2" />
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="sceneDetails" className="flex-1 min-h-0 p-0">
          <SceneDetailsTab
            nvRef={props.nvRef}
            serverlessMode={props.serverlessMode}
            getVolumes={props.getVolumes}
            onToggleVisibility={props.onToggleImageVisibility}
            onEditVolume={props.onEditVolume}
            canEditVolume={props.canEditVolume}
            onRemoveVolume={props.onRemoveVolumeClick}
            onAddMoreFiles={props.onAddMoreFiles}
            onLoadUrl={props.onLoadUrl}
            onAddZarrStore={props.onAddZarrStore}
            onSelectZarrFrame={props.onSelectZarrFrame}
            onCreateDrawingLayer={props.onCreateDrawingLayer}
            onSaveScene={props.onSaveScene}
            onOpacityChange={props.onOpacityChange}
            onFrameChange={props.onFrameChange}
            onContrastMinChange={props.onContrastMinChange}
            onContrastMaxChange={props.onContrastMaxChange}
            onColormapChange={props.onColormapChange}
            onMoveVolumeUp={props.onMoveVolumeUp}
            onMoveVolumeDown={props.onMoveVolumeDown}
          />
        </TabsContent>

        {zarrMode && (
          <TabsContent value="zarrSettings" className="flex-1 min-h-0 p-0">
            <ZarrSettingsTab
              nvRef={props.nvRef}
              onGpuMemoryChange={props.onZarrGpuMemoryChange}
              onDiskCacheChange={props.onZarrDiskCacheChange}
              onReset={props.onZarrSettingsReset}
            />
          </TabsContent>
        )}

        {showSubsetTab && (
          <TabsContent value={SUBSET_TAB} className="flex-1 min-h-0 p-0">
            <ZarrSubsetTab subset={props.zarrSubset} />
          </TabsContent>
        )}

        <TabsContent value="surfaceDetails" className="flex-1 min-h-0 p-0">
          <SurfaceDetailsTab
            nvRef={props.nvRef}
            onToggleVisibility={props.onToggleSurfaceVisibility}
            onRemoveSurface={props.onRemoveSurfaceClick}
            onAddSurfaceFiles={props.onAddSurfaceFiles}
            onOpacityChange={props.onSurfaceOpacityChange}
            onColorChange={props.onSurfaceColorChange}
            onShaderChange={props.onMeshShaderChange}
            getLayers={props.getLayers}
            onAddLayerFiles={props.onAddLayerFiles}
            onRemoveLayer={props.onRemoveLayer}
            onLayerOpacityChange={props.onLayerOpacityChange}
            onLayerCalMinChange={props.onLayerCalMinChange}
            onLayerCalMaxChange={props.onLayerCalMaxChange}
            onLayerColormapChange={props.onLayerColormapChange}
            onLayerUseNegativeCmapChange={props.onLayerUseNegativeCmapChange}
          />
        </TabsContent>

        <TabsContent value="drawing" className="flex-1 min-h-0 p-0">
          <DrawingTab
            nvRef={props.nvRef}
            onDrawModeChange={props.onDrawModeChange}
            onDrawingColormapChange={props.onDrawingColormapChange}
            onPenFillChange={props.onPenFillChange}
            onPenErasesChange={props.onPenErasesChange}
            onPenValueChange={props.onPenValueChange}
            onDrawingOpacityChange={props.onDrawingOpacityChange}
            onMagicWand2dOnlyChange={props.onMagicWand2dOnlyChange}
            onMagicWandMaxDistanceChange={props.onMagicWandMaxDistanceChange}
            onMagicWandThresholdChange={props.onMagicWandThresholdChange}
            onDrawUndo={props.onDrawUndo}
            onSaveDrawing={props.onSaveDrawing}
          />
        </TabsContent>

        {showAiTab && (
          <TabsContent value="aiAnnotation" className="flex-1 min-h-0 p-0">
            <AiAnnotationTab
              volumesCount={props.getVolumes().length}
              onNewSession={props.onAiNewSession}
              onLoadSession={props.onAiLoadSession}
              onRunSegmentation={props.onAiRunSegmentation}
              onExitAndSaveSession={props.onAiExitAndSaveSession}
              onExitAndDeleteSession={props.onAiExitAndDeleteSession}
              onRefreshSessions={props.onAiRefreshSessions}
              onDrawModeChange={props.onDrawModeChange}
              onDrawingOpacityChange={props.onDrawingOpacityChange}
              onPenValueChange={props.onPenValueChange}
              onPenFillChange={props.onPenFillChange}
              onPenErasesChange={props.onPenErasesChange}
              onMagicWand2dOnlyChange={props.onMagicWand2dOnlyChange}
              onMagicWandMaxDistanceChange={props.onMagicWandMaxDistanceChange}
              onMagicWandThresholdChange={props.onMagicWandThresholdChange}
              onDrawUndo={props.onDrawUndo}
            />
          </TabsContent>
        )}

        <TabsContent value="nvds" className="flex-1 min-h-0 p-0">
          {showBackendTabs && (
            <NvdTab onFileSelect={props.onNvdFileSelect} />
          )}
        </TabsContent>

        <TabsContent value="data" className="flex-1 min-h-0 p-0">
          {showBackendTabs && (
            <DataTab onFileSelect={props.onImagingFileSelect} />
          )}
        </TabsContent>
      </Tabs>
    </aside>
  );
}
