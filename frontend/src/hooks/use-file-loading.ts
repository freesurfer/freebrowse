import { useCallback, useEffect, useRef } from "react";
import { useFreeBrowseStore } from "@/store";
import type { NiiVue } from "@niivue/niivue";
import type { FileItem } from "@/components/file-list";
import { useCapabilities } from "@/lib/capabilities";
import { deploymentConfig, getFreeBrowseConfig } from "@/lib/deployment-config";
import { describeLoadError } from "@/lib/load-errors";
import {
  isZarrUrl,
  loadZarrLevel,
  probeZarr,
  ZARR_SUPPORTED,
} from "@/lib/zarr";
import { parseZarrRegion, type ZarrRegion } from "@/lib/zarr-region";

const LEGACY_NVD_MESSAGE =
  "This .nvd predates the niivue document schema (it has `imageOptionsArray` " +
  "and no `version`). Regenerate it with scripts/migrate-nvd.py.";

/**
 * Fail legibly on a pre-niivue-mono `.nvd` instead of letting niivue report the
 * opaque "Invalid NVD file: missing version".
 *
 * Legacy documents are old niivue's `DocumentData`/`ExportDocumentData` shape
 * (`imageOptionsArray`, `encodedImageBlobs`, `meshesString`, …) plus
 * FreeBrowse's own top-level `meshes` array. niivue's `deserialize` rejects them
 * outright because they carry no `version`.
 *
 * Best-effort by design: for raw bytes this scans a bounded prefix rather than
 * parsing a document that may be hundreds of MB. A miss just means the user gets
 * niivue's original error, so this never needs to be exhaustive.
 */
function assertNotLegacyDocument(
  data: Uint8Array | Record<string, unknown>,
): void {
  if (data instanceof Uint8Array) {
    // Only JSON can be legacy; CBOR documents are always versioned.
    const first = data.find(
      (b) => b !== 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d,
    );
    if (first !== 0x7b) return; // not '{'
    const prefix = new TextDecoder("utf-8", { fatal: false }).decode(
      data.subarray(0, 64 * 1024),
    );
    // `encodedImageBlobs` is checked too: FreeBrowse 2.4.x writes it FIRST, so
    // in a 45 MB embedded document `imageOptionsArray` sits far past the prefix.
    // v9 documents never carry that key.
    const legacyKey =
      prefix.includes('"imageOptionsArray"') ||
      prefix.includes('"encodedImageBlobs"');
    if (legacyKey && !prefix.includes('"version"'))
      throw new Error(LEGACY_NVD_MESSAGE);
    return;
  }
  if (
    ("imageOptionsArray" in data || "encodedImageBlobs" in data) &&
    typeof data.version !== "number"
  ) {
    throw new Error(LEGACY_NVD_MESSAGE);
  }
}

export function useFileLoading(
  nvRef: React.RefObject<NiiVue | null>,
  applyViewerOptions: () => void,
  syncViewerOptionsFromNiiVue: () => void,
  updateSurfaceDetails: () => void,
) {
  const showUploader = useFreeBrowseStore((s) => s.showUploader);
  const setShowUploader = useFreeBrowseStore((s) => s.setShowUploader);
  const currentImageIndex = useFreeBrowseStore((s) => s.currentImageIndex);
  const setCurrentImageIndex = useFreeBrowseStore(
    (s) => s.setCurrentImageIndex,
  );
  const volumeVersion = useFreeBrowseStore((s) => s.volumeVersion);
  const incrementVolumeVersion = useFreeBrowseStore(
    (s) => s.incrementVolumeVersion,
  );
  const currentSurfaceIndex = useFreeBrowseStore((s) => s.currentSurfaceIndex);
  const setCurrentSurfaceIndex = useFreeBrowseStore(
    (s) => s.setCurrentSurfaceIndex,
  );
  const setActiveTab = useFreeBrowseStore((s) => s.setActiveTab);
  const addZarrVolumes = useFreeBrowseStore((s) => s.addZarrVolumes);
  const addZarrLoadNotice = useFreeBrowseStore((s) => s.addZarrLoadNotice);
  const setUrlLoadStatus = useFreeBrowseStore((s) => s.setUrlLoadStatus);

  const serverlessMode = deploymentConfig.serverless;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const surfaceFileInputRef = useRef<HTMLInputElement>(null);

  // Load a niivue Document (.nvd) into the scene.
  //
  // Accepts either raw bytes (from a file upload / server fetch) or an
  // already-parsed JSON object (the embedded single-file path). niivue sniffs
  // JSON vs CBOR itself (NVDocument.deserialize -> looksLikeJSON), so both
  // encodings pass through unchanged and FreeBrowse no longer transcodes. The
  // store follows via documentLoaded/volumeLoaded/meshLoaded (niivue-store-sync).
  const loadNvdData = useCallback(
    async (data: ArrayBuffer | Uint8Array | Record<string, unknown>) => {
      const nv = nvRef.current;
      if (!nv) return;
      void syncViewerOptionsFromNiiVue;
      void updateSurfaceDetails;

      let file: File;
      if (data instanceof ArrayBuffer || data instanceof Uint8Array) {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        assertNotLegacyDocument(bytes);
        file = new File([bytes], "scene.nvd", {
          type: "application/octet-stream",
        });
      } else {
        // Already-parsed JSON object (embedded __EMBEDDED_NVD_DATA__ path).
        // Re-stringify: lossless, since it came from JSON text and so holds no
        // typed arrays and no non-finite numbers.
        assertNotLegacyDocument(data);
        file = new File([JSON.stringify(data)], "scene.nvd", {
          type: "application/json",
        });
      }

      // `fill: "current"`: a setting the document OMITS keeps the instance's
      // value. v9 documents are sparse (a setting equal to its default is not
      // written), and niivue's default policy would reset every omitted setting
      // to its built-in default, silently changing e.g. crosshair colour or view
      // mode on every load. A document should only change what it sets.
      await nv.loadDocument(file, { fill: "current" });

      // Select a first volume / surface so the details tabs have a target. The
      // lists themselves follow via events.
      if (currentImageIndex === null && nv.volumes.length > 0) {
        setCurrentImageIndex(0);
      }
      if (currentSurfaceIndex === null && nv.meshes.length > 0) {
        setCurrentSurfaceIndex(0);
      }
    },
    [
      nvRef,
      syncViewerOptionsFromNiiVue,
      updateSurfaceDetails,
      currentImageIndex,
      currentSurfaceIndex,
      setCurrentImageIndex,
      setCurrentSurfaceIndex,
    ],
  );

  // Add uploaded files to NiiVue
  const handleFileUpload = useCallback(
    async (files: File[]) => {
      if (!nvRef.current) return;
      const nv = nvRef.current;

      if (showUploader) {
        setShowUploader(false);
      }

      let retries = 0;
      while (!nv.canvas && retries < 20) {
        console.log(
          `Waiting for canvas to be ready for file upload... attempt ${retries + 1}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 100));
        retries++;
      }

      if (!nv.canvas) {
        throw new Error("Canvas failed to initialize after 2 seconds");
      }

      const nvdFiles = files.filter(
        (file) =>
          file.name.toLowerCase().endsWith(".nvd") ||
          file.name.toLowerCase().endsWith(".json"),
      );

      if (nvdFiles.length > 0) {
        const nvdFile = nvdFiles[0];
        try {
          // Pass raw bytes: loadNvdData sniffs JSON vs CBOR.
          const bytes = await nvdFile.arrayBuffer();
          console.log("NVD file loaded:", nvdFile.name, bytes.byteLength, "bytes");
          await loadNvdData(bytes);
        } catch (error) {
          console.error("Error loading uploaded NVD file:", error);
        }
      } else {
        const promises = files.map(async (file) => {
          // niivue-mono: addVolume accepts a File directly (url: string | File);
          // the separate NVImage.loadFromFile step is gone.
          await nv.addVolume({ url: file, name: file.name });
        });

        await Promise.all(promises);

        applyViewerOptions();
        incrementVolumeVersion();

        if (currentImageIndex === null && files.length > 0) {
          setCurrentImageIndex(0);
        }
      }
    },
    [
      nvRef,
      showUploader,
      currentImageIndex,
      loadNvdData,
      applyViewerOptions,
      incrementVolumeVersion,
      setShowUploader,
      setCurrentImageIndex,
    ],
  );

  // Resolves to null on success, else the error shown to the user.
  const handleImagingFileSelect = useCallback(
    async (file: FileItem): Promise<string | null> => {
      if (!nvRef.current) return null;
      const nv = nvRef.current;

      setUrlLoadStatus({ state: "loading", url: file.url });
      try {
        if (showUploader) {
          setShowUploader(false);
        }

        let retries = 0;
        while (!nv.canvas && retries < 20) {
          console.log(
            `Waiting for canvas to be ready for imaging file... attempt ${retries + 1}`,
          );
          await new Promise((resolve) => setTimeout(resolve, 100));
          retries++;
        }

        if (!nv.canvas) {
          throw new Error("Canvas failed to initialize after 2 seconds");
        }

        // A requested colormap, as niivue names it ("freesurfer" ->
        // "Freesurfer"). An unknown name loads with the default and is
        // reported, rather than failing the load.
        const colormap = file.colormap
          ? nv.colormaps.find(
              (c) => c.toLowerCase() === file.colormap?.toLowerCase(),
            )
          : undefined;

        const basename = file.filename.split("/").pop() || file.filename;
        const isZarr = file.zarr || isZarrUrl(file.url);
        let region: ZarrRegion | undefined;
        if (file.region !== undefined) {
          if (!isZarr)
            throw new Error("region= applies to a zarr store, not a volume file.");
          region = parseZarrRegion(file.region) ?? undefined;
          if (!region)
            throw new Error(
              `Cannot read the region "${file.region}": write it as x0:x1,y0:y1,z0:z1 in level 0 voxels.`,
            );
        }
        if (isZarr) {
          // One pyramid level (or a region of one), read into memory: from
          // here on it is an ordinary volume. niivue picks readers by file
          // extension and would hand a store's directory URL to the NIfTI
          // reader.
          console.log("Adding zarr store to scene:", file.url);
          const loaded = await loadZarrLevel(nv, file.url, {
            zarrVersion: file.zarrVersion,
            colormap,
            region,
          });
          const { description, level } = loaded;
          const origin = {
            url: description.url,
            level,
            levelCount: description.levels.length,
            spacingUm: description.levels[level].spacingUm,
            ...(loaded.region
              ? { region: loaded.region, box: loaded.box }
              : {}),
          };
          addZarrVolumes(loaded.volumeIds, origin, description);
          // Tell the user which level they are looking at, and where the
          // streaming view is (pointless from inside it).
          if (useFreeBrowseStore.getState().appMode === "default") {
            addZarrLoadNotice({
              ...origin,
              name: description.name || basename,
              dims: loaded.box.dims,
              finestDims: description.levels[0].dims,
              ...(colormap ? { colormap } : {}),
            });
          }
        } else {
          // niivue picks the reader from the extension of `url`, not from
          // `name`, and a blob: URL has none, so anything but NIfTI (the
          // fallback reader) fails to parse. Hand it a named File instead.
          let url: string | File = file.url;
          if (file.url.startsWith("blob:")) {
            const response = await fetch(file.url);
            url = new File([await response.blob()], basename);
          }
          const volume = {
            url,
            name: basename,
            ...(colormap ? { colormap } : {}),
          };

          console.log("Adding imaging file to scene:", volume);
          await nv.addVolume(volume);
        }

        applyViewerOptions();
        incrementVolumeVersion();

        if (nv.volumes.length > 0) {
          setCurrentImageIndex(nv.volumes.length - 1);
        }

        console.log("Imaging file loaded successfully");
        if (file.colormap && !colormap) {
          const message = `Unknown colormap "${file.colormap}"; loaded with the default.`;
          setUrlLoadStatus({ state: "error", url: file.url, message });
          return message;
        }
        setUrlLoadStatus({ state: "idle" });
        return null;
      } catch (error) {
        console.error("Error loading imaging file:", error);
        const message = describeLoadError(error);
        setUrlLoadStatus({ state: "error", url: file.url, message });
        // Nothing to look at: bring the drop zone back.
        if (nv.volumes.length === 0) setShowUploader(true);
        return message;
      }
    },
    [
      nvRef,
      showUploader,
      applyViewerOptions,
      incrementVolumeVersion,
      setShowUploader,
      setCurrentImageIndex,
      addZarrVolumes,
      addZarrLoadNotice,
      setUrlLoadStatus,
    ],
  );

  // Load a volume from a URL the user typed. A zarr store is recognised by
  // its path, else by asking the server (stores served by id, like DANDI's,
  // have no `.zarr` in their URL); anything else goes to niivue's readers.
  const handleUrlLoad = useCallback(
    async (rawUrl: string) => {
      const url = rawUrl.trim();
      if (!url) return;
      const filename =
        url.split(/[?#]/)[0].replace(/\/+$/, "").split("/").pop() || url;
      if (isZarrUrl(url)) {
        await handleImagingFileSelect({ filename, url, zarr: true });
        return;
      }
      setUrlLoadStatus({ state: "loading", url });
      // A build without zarr support has no use for the answer.
      const zarrVersion = ZARR_SUPPORTED ? await probeZarr(url) : null;
      await handleImagingFileSelect(
        zarrVersion
          ? { filename, url, zarr: true, zarrVersion }
          : { filename, url },
      );
    },
    [handleImagingFileSelect, setUrlLoadStatus],
  );

  const handleNvdFileSelect = useCallback(
    async (file: FileItem) => {
      if (!nvRef.current) return;
      const nv = nvRef.current;

      try {
        const response = await fetch(file.url);
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        // Fetch raw bytes: loadNvdData sniffs JSON vs CBOR.
        const bytes = await response.arrayBuffer();
        console.log(`NVD fetched from ${file.url}: ${bytes.byteLength} bytes`);

        setShowUploader(false);

        let retries = 0;
        while (!nv.canvas && retries < 20) {
          console.log(
            `Waiting for canvas to be ready... attempt ${retries + 1}`,
          );
          await new Promise((resolve) => setTimeout(resolve, 100));
          retries++;
        }

        if (!nv.canvas) {
          throw new Error("Canvas failed to initialize after 2 seconds");
        }

        await loadNvdData(bytes);
      } catch (error) {
        console.error("Error loading NVD:", error);
      }
    },
    [nvRef, loadNvdData, setShowUploader],
  );

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        const files = Array.from(e.target.files);
        handleFileUpload(files);
      }
      e.target.value = "";
    },
    [handleFileUpload],
  );

  const handleAddMoreFiles = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleAddSurfaceFiles = useCallback(() => {
    surfaceFileInputRef.current?.click();
  }, []);

  const handleSurfaceFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0 && nvRef.current) {
        const nv = nvRef.current;
        const files = Array.from(e.target.files);

        if (showUploader) {
          setShowUploader(false);
        }

        let retries = 0;
        while (!nv.canvas && retries < 20) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          retries++;
        }

        if (!nv.canvas) {
          console.error("Canvas failed to initialize for surface upload");
          return;
        }

        // addMesh (not loadMeshes) — loadMeshes replaces all meshes; addMesh
        // appends. niivue-mono accepts a File directly (no blob URL), a 0-1
        // `color`, and a shader `shaderType` name. The surfaces list follows via
        // meshLoaded -> event adapter.
        try {
          for (const file of files) {
            await nv.addMesh({
              url: file,
              name: file.name,
              color: [1, 1, 0, 1] as [number, number, number, number],
              shaderType: "phong",
            });
          }
        } catch (error) {
          console.error("Error loading surface files:", error);
        }

        if (currentSurfaceIndex === null && nv.meshes.length > 0) {
          setCurrentSurfaceIndex(nv.meshes.length - files.length);
        }
      }
      e.target.value = "";
    },
    [
      nvRef,
      showUploader,
      currentSurfaceIndex,
      setShowUploader,
      setCurrentSurfaceIndex,
    ],
  );

  // Re-read the volume list after a drag ends (niivue-mono uses the EventTarget
  // API rather than assignable onXxx callback props). The crosshair readout is
  // NOT handled here: `locationChange` reaches the store through the event
  // adapter (niivue-store-sync `onLocationChange`), the single path for it.
  useEffect(() => {
    const nv = nvRef.current;
    if (!nv) return;

    const onDragRelease = () => {
      requestAnimationFrame(() => incrementVolumeVersion());
    };

    nv.addEventListener("dragRelease", onDragRelease);
    return () => {
      nv.removeEventListener("dragRelease", onDragRelease);
    };
  }, [nvRef, incrementVolumeVersion]);

  // niivue's own canvas drag-and-drop: only while the drop zone is up and
  // nothing is loaded, and never when the host switched drag-and-drop off.
  const dragDropEnabled = useFreeBrowseStore((s) => s.dragDropEnabled);
  const fileUpload = useCapabilities().fileUpload;
  useEffect(() => {
    void volumeVersion;
    if (nvRef.current) {
      nvRef.current.isDragDropEnabled =
        fileUpload &&
        dragDropEnabled &&
        showUploader &&
        (nvRef.current.volumes?.length ?? 0) === 0;
    }
  }, [nvRef, volumeVersion, showUploader, dragDropEnabled, fileUpload]);

  // If in serverless mode, switch to sceneDetails tab by default
  useEffect(() => {
    if (serverlessMode) {
      setActiveTab("sceneDetails");
    }
  }, [serverlessMode, setActiveTab]);

  // Load NVD from URL parameter on initial load (app only: an embedding host
  // keeps its own query string, see config.readUrlParams).
  useEffect(() => {
    if (!getFreeBrowseConfig().readUrlParams) return;
    // The zarr view reads its own parameter (use-zarr-stream).
    if (useFreeBrowseStore.getState().appMode !== "default") return;
    const urlParams = new URLSearchParams(window.location.search);
    const nvdParam = urlParams.get("nvd");

    if (nvdParam) {
      console.log("Loading NVD from URL parameter:", nvdParam);
      const nvdFromUrl: FileItem = {
        filename: urlParams.get("filename") || nvdParam.split("/").pop() || nvdParam,
        url: nvdParam,
      };
      handleNvdFileSelect(nvdFromUrl);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Load volumes from URL parameters on initial load (app only, as above).
  // `?vol=` takes a volume file, or a zarr store whose URL has a `.zarr`
  // segment; `?zarr=` takes a store whose URL has none (DANDI's). Either may
  // be repeated and mixed: they load one after another in the order written,
  // so the first is the base layer. `cmap=` (a colormap), `filename=` and
  // `region=` (part of a zarr store) apply to the volume written just before
  // them.
  useEffect(() => {
    if (!getFreeBrowseConfig().readUrlParams) return;
    // The zarr view reads its own parameter (use-zarr-stream).
    if (useFreeBrowseStore.getState().appMode !== "default") return;
    const urlParams = new URLSearchParams(window.location.search);
    const items: FileItem[] = [];
    // One written before any volume goes to the first.
    const leading: Partial<FileItem> = {};
    for (const [key, value] of urlParams) {
      if (!value) continue;
      if (key === "vol" || key === "zarr") {
        const filename =
          key === "zarr" ? value : value.split("/").pop() || value;
        items.push(
          key === "zarr"
            ? { filename, url: value, zarr: true }
            : { filename, url: value },
        );
      } else if (key === "filename" || key === "cmap" || key === "region") {
        const target = items.at(-1) ?? leading;
        if (key === "filename") target.filename = value;
        else if (key === "cmap") target.colormap = value;
        else target.region = value;
      }
    }
    if (items.length > 0) Object.assign(items[0], leading);
    if (items.length === 0) return;

    void (async () => {
      const failed: { url: string; message: string }[] = [];
      for (const item of items) {
        console.log("Loading volume from URL parameter:", item.url);
        const error = await handleImagingFileSelect(item);
        if (error) failed.push({ url: item.url, message: error });
      }
      // A later success cleared the status; report every failure together.
      if (failed.length > 0 && items.length > 1) {
        setUrlLoadStatus({
          state: "error",
          url: failed.map((f) => f.url).join(", "),
          message:
            failed.length === 1
              ? failed[0].message
              : `${failed.length} of ${items.length} could not be loaded. First error: ${failed[0].message}`,
        });
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Load embedded NVD data (for self-contained HTML files)
  useEffect(() => {
    const handleEmbeddedNvd = async (event: CustomEvent) => {
      if (!event.detail || !nvRef.current) return;

      if (window.__EMBEDDED_NVD_LOADED__) return;
      window.__EMBEDDED_NVD_LOADED__ = true;

      console.log("Loading embedded NVD data");
      setShowUploader(false);

      let retries = 0;
      while (!nvRef.current.canvas && retries < 20) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        retries++;
      }

      if (nvRef.current.canvas) {
        await loadNvdData(event.detail);
      }
    };

    window.addEventListener(
      "loadEmbeddedNvd",
      handleEmbeddedNvd as unknown as EventListener,
    );

    if (window.__EMBEDDED_NVD_DATA__ && !window.__EMBEDDED_NVD_LOADED__) {
      window.dispatchEvent(
        new CustomEvent("loadEmbeddedNvd", {
          detail: window.__EMBEDDED_NVD_DATA__,
        }),
      );
    }

    return () =>
      window.removeEventListener(
        "loadEmbeddedNvd",
        handleEmbeddedNvd as unknown as EventListener,
      );
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    serverlessMode,
    fileInputRef,
    surfaceFileInputRef,
    loadNvdData,
    handleFileUpload,
    handleImagingFileSelect,
    handleUrlLoad,
    handleNvdFileSelect,
    handleFileChange,
    handleAddMoreFiles,
    handleAddSurfaceFiles,
    handleSurfaceFileChange,
  };
}
