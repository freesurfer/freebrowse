# FreeBrowse v2

🚧 Work in progress 🚧

FreeBrowse is a full-stack, web-based neuroimaging viewer and editor.  It
aspires to be a web-based version of the
[FreeSurfer](https://surfer.nmr.mgh.harvard.edu) tool
[FreeView](https://surfer.nmr.mgh.harvard.edu/fswiki/FreeviewGuide).

This is a re-write of the initial FreeBrowse implementation, based off of the
[niivue fullstack demo](https://github.com/niivue/fullstack-niivue-demo/).

Are you looking for the original FreeBrowse codebase?  That now lives on the
branch [`v1`](https://github.com/freesurfer/freebrowse/tree/v1).

## Examples:

Try out the 'serverless' version: [https://freesurfer.github.io/freebrowse/](https://freesurfer.github.io/freebrowse/)

- [A FreeSurfer segmentation overlayed on a t1-weighted anatomical MRI; with cortex and pial surfaces](https://freesurfer.github.io/freebrowse/?nvd=https://raw.githubusercontent.com/freesurfer/freebrowse/refs/heads/main/data/remote/vol-surf-intersection.nvd)
- [A FreeSurfer surface with a curvature overlay](https://freesurfer.github.io/freebrowse/?nvd=https://raw.githubusercontent.com/freesurfer/freebrowse/refs/heads/main/data/remote/surf-overlay.nvd)
- [FreeSurfer surfaces with annotation overlays](https://freesurfer.github.io/freebrowse/?nvd=https://raw.githubusercontent.com/freesurfer/freebrowse/refs/heads/main/data/remote/surf-annotation.nvd)
- [PET total volume of distribution (VT) overlaid on an MNI template](https://freesurfer.github.io/freebrowse/?nvd=https://raw.githubusercontent.com/pwighton/freebrowse-test-data/main/pet/petsurfer-bids/petsurfer-km.v9.nvd)
- [4D PET data overlayed on MNI305](https://freesurfer.github.io/freebrowse/?nvd=https://raw.githubusercontent.com/freesurfer/freebrowse/refs/heads/main/data/remote/4d-pet-over-mni305.nvd)
  - This one may take some time to load.  NiiVue has optimizations for 4d data which have yet to be implemented
- [A zarr file from dandi in the default viewer](https://freesurfer.github.io/freebrowse/?zarr=https://dandiarchive.s3.amazonaws.com/zarr/c915b703-ac97-4665-b411-bb3c7459c86a/)
  - The default viewer will load the largest layer that is smaller than 256Mb (no streaming)
- [A subregion of the same zarr file](https://freesurfer.github.io/freebrowse/?zarr=https%3A%2F%2Fdandiarchive.s3.amazonaws.com%2Fzarr%2Fc915b703-ac97-4665-b411-bb3c7459c86a&region=31596:37917,0:2048,800:1216&cmap=gray)
  - The subregion will load at a higher resolution level than the entire volume
- [The same zarr file in the streaming viewer](https://freesurfer.github.io/freebrowse/#/zarr?zarr=https%3A%2F%2Fdandiarchive.s3.amazonaws.com%2Fzarr%2Fc915b703-ac97-4665-b411-bb3c7459c86a)

## Architecture

**Frontend:**
- [React](https://react.dev) + [TypeScript](https://www.typescriptlang.org)
- [Vite](https://vite.dev) (build tool)
- [Tailwind CSS](https://tailwindcss.com) 4 + [Radix UI](https://www.radix-ui.com) components
- [NiiVue](https://github.com/niivue/niivue) (neuroimaging viewer)

**Backend:**
- [FastAPI](https://fastapi.tiangolo.com) (Python web framework)
- [Pixi](https://pixi.sh) (package manager)

## NiiVue documents (`.nvd`)

A FreeBrowse scene is a plain [NiiVue document](https://github.com/niivue/mono/blob/main/packages/niivue/src/NVDocument.ts)
(`NVDocumentData`, schema version 9).

The **Download** dialog writes it as JSON (text) or CBOR (binary);
loading detects the encoding, so either can be passed to `?nvd=`, dropped onto
the viewer, or embedded in a single-file build.

- **Downloaded documents are self-contained**: every volume's voxels are embedded
  (`volumes[i].data`), so the file stands alone. Meshes are embedded as geometry
  too, but mesh *overlays* (curvature, thickness) are not yet persisted — see
  [#43](https://github.com/freesurfer/freebrowse/issues/43).
- **Saved-to-backend documents are linked**: volumes are uploaded as `.nii.gz`
  and the document references them by URL. The one FreeBrowse-specific save
  behaviour is `retargetVolumeUrls` (`frontend/src/lib/nvd-volume-urls.ts`),
  which points each volume entry at the path it is being uploaded to; a volume
  given no destination keeps its bytes.
- **Loading changes only what the document sets.** FreeBrowse loads with
  niivue's `fill: "current"` policy, so a document that says nothing about,
  say, the crosshair colour or the view layout leaves the current viewer
  settings alone.

**Documents from FreeBrowse ≤ 2.4 (classic niivue) do not load** — the viewer
reports *"This .nvd predates the niivue document schema"*. Convert them once
with the stdlib-only migration script, which writes `<name>.v9.nvd` next to
each input (originals are never touched) and handles documents with embedded
volumes:

```bash
python3 scripts/migrate-nvd.py path/to/docs/        # directory, file or glob
python3 scripts/migrate-nvd.py scene.nvd --cbor     # binary output (needs cbor2)
```

`scripts/nvd-embed.py` embeds a document into a single-file build (see
[Build](#build)), and `python3 -m pytest` runs the script's tests.

## OME-Zarr

FreeBrowse opens [OME-Zarr](https://ngff.openmicroscopy.org/) stores (zarr v2
and v3) over HTTP, in two ways:

| | Default view | Streaming view |
| --- | --- | --- |
| Address | `/` | `/zarr` with a backend, `#/zarr` in a serverless build |
| What is read | One whole pyramid level, into memory | Bricks from several levels, as the view needs them |
| Resolution | The finest level that fits in 256 MiB per channel, for the whole store or for [a part of it](#loading-part-of-a-store) | Up to full resolution around the crosshair |
| Store size | Any, but a large store is shown at a coarse level | Any |
| Channels | One layer per channel | One channel at a time, chosen in the sidebar |
| Editing | An ordinary volume: drawing, voxel values, overlays, save | View only |

Use the default view to work with a store the way you would with a NIfTI, and
the streaming view to look at a store that is too large to load whole.

### Opening a store

**Default view**

- Paste the store's URL into the **Volume or OME-Zarr URL** field in the
  sidebar. The URL does not need to end in `.zarr`.
- Or put it in the address: `?zarr=<store URL>` (see
  [URL parameters](#url-parameters)).
- With a backend, stores in the data directory are listed in the **Data** tab
  with a `zarr` badge (see [Serving stores](#serving-stores)).

After a store loads, a dialog says which level was read and whether it is the
finest, and links to the same store in the streaming view. When two stores on
the same voxel grid are loaded there is also a link that opens both together.
The links keep each store's `cmap=` colormap. "Don't show this again" turns the
dialog off; **Settings → Confirmations** turns it back on.

**Streaming view**

- Open `#/zarr` (or `/zarr`) and paste the store's URL, or put it in the
  address: `#/zarr?zarr=<store URL>`.
- **Add** in the sidebar streams a second store on top of the first, for
  example two stains of one sample.
- A static host also answers `<base>/zarr/?zarr=<store URL>`, which forwards
  to the `#/zarr` address.

### Loading part of a store

A large store loads whole only at a coarse level. A smaller part of it fits in
the same 256 MiB at a finer level, so the default view can reload just one
block of a volume, and do so again on the result until it reaches the store's
full resolution. On the lightsheet stores used for testing, halving the volume
along every axis gains one level: three reloads go from level 3 to level 0.

When the first layer was read from a zarr store, the sidebar has a **Zarr
Subset** tab:

1. Tick **Select a block**. The view switches to Render and draws the volume
   as separate blocks.
2. Under **Block Subdivision**, set how many blocks there are along each axis
   with **Blocks X / Y / Z** (1 to 8), and how far apart they are drawn with
   **Explode**.
3. Choose a block by clicking it, or under **Block Picker** with
   **Position X / Y / Z**. It is
   outlined, and the tab says which part of the store it is, which level it
   would load at, and how much finer that is than the level shown now.
4. Press **Load this block**. The block opens in a new window, as an ordinary
   volume; the first window is left as it is.

The new window's address describes the block completely (see `region=` under
[URL parameters](#url-parameters)), so it can be bookmarked, shared, or
written by hand.

- Other zarr stores in the scene that are on the same full-resolution voxel
  grid, such as a second stain, are reloaded with the same block and the
  colormap they are shown in. Other layers are left out, and the tab names
  them.
- Unticking **Select a block** brings the previous view back. Opening another
  sidebar tab also turns it off, but keeps the Render view, so the contrast
  can be changed there to tell the blocks apart before coming back. Choosing
  a view without the 3D render turns it off as well.
- A block can only be clicked where it has visible voxels. A dark or hidden
  block is reached with the Block Picker.
- The blocks are cut from the first layer. If that is not a volume from a
  zarr store, the tab says so; move a zarr volume to the bottom of the layer
  list, or load the store on its own.

### URL parameters

| Parameter | View | Meaning |
| --- | --- | --- |
| `vol=<url>` | Default | A volume file (NIfTI, MGZ, ...). A URL whose path has a `.zarr` segment is opened as a zarr store. |
| `zarr=<url>` | Both | A zarr store, whatever its URL looks like. |
| `cmap=<name>` | Both | The colormap of the `vol=` or `zarr=` written just before it, by niivue's name in any case (`gold`, `hot`, `freesurfer`). For a store with several channels it applies to every channel. An unknown name loads with the default colormap and shows a message. |
| `region=<x0:x1,y0:y1,z0:z1>` | Default | Load only this part of the `zarr=` written just before it, at the finest level at which the part fits in 256 MiB per channel. The ranges are voxel indices at level 0 (full resolution) along the store's own x, y and z axes, end not included: what `level0[..., z0:z1, y0:y1, x0:x1]` reads in Python. They are not the voxel coordinates in the FreeBrowse footer, which shows a store turned to its anatomical orientation. A range that runs past the store is cut to it. |
| `filename=<name>` | Default | The name of the volume written just before it. niivue picks a file's reader from the extension, so use it when the URL does not end in one. |
| `nvd=<url>` | Default | A [NiiVue document](#niivue-documents-nvd). |

`vol=` and `zarr=` may be repeated and mixed. They load in the order written,
so the first is the base layer. Percent-encode a URL that has a `?` or `&` of
its own.

```
# One store, whole level, in Gold
https://freesurfer.github.io/freebrowse/?zarr=https://dandiarchive.s3.amazonaws.com/zarr/427771c5-9047-4d99-bc48-a26ea3e1e56d/&cmap=gold

# An eighth of that store, which loads one level finer
https://freesurfer.github.io/freebrowse/?zarr=https://dandiarchive.s3.amazonaws.com/zarr/427771c5-9047-4d99-bc48-a26ea3e1e56d/&region=0:8174,0:1024,1024:2048&cmap=gold

# The same store streamed, with a second stain on top in Hot
https://freesurfer.github.io/freebrowse/#/zarr?zarr=https://dandiarchive.s3.amazonaws.com/zarr/427771c5-9047-4d99-bc48-a26ea3e1e56d/&cmap=gold&zarr=https://dandiarchive.s3.amazonaws.com/zarr/15662576-2df1-4035-a37e-b9f74fd5cb5b/&cmap=hot

# With a backend (dev server)
http://localhost:5173/zarr?zarr=/data/micr/sample.ome.zarr
```

In the streaming view the first store is the base and at most one more can be
streamed on top of it. A store on top with no `cmap=` is shown in red.

### Serving stores

- **Remote stores** are fetched by the browser, file by file, so the server
  must allow cross-origin requests (`Access-Control-Allow-Origin`). Without it
  the load fails with "Could not reach the URL (network error, or the server
  does not allow cross-origin requests)." Public S3 buckets such as DANDI's
  allow them.
- **Backend data directory**: a directory named `*.zarr` under the data
  directory is listed as one entry and served through `/data`. This needs
  `"*.zarr"` in `IMAGING_EXTENSIONS`, which is in the default; a deployment
  that sets its own `IMAGING_EXTENSIONS` must add it.

### The streaming view

- **Volume tab**: the store URL field with **Open** and **Add**, the layers
  with their colormap, opacity and contrast, and **Channel** and **Timepoint**
  pickers for stores that have several.
- **Right drag** offers windowing (drag left/right for width, up/down for
  level) and pan/zoom. The default view's contrast box needs the voxels in
  memory, so it is not offered here.
- **Footer**: coordinates are in µm. The value under the crosshair reads "—",
  because a streamed volume's voxels are on the GPU only.
- **Deep zoom**: in pan/zoom mode, over a 2D slice, the mouse wheel keeps
  zooming past niivue's 10x limit, until about 64 full-resolution voxels of
  the volume's longest axis span the view.
- A note over the canvas counts the bricks still to arrive.

The **Zarr Settings** tab controls how a stream is fetched and drawn:

| Setting | Meaning |
| --- | --- |
| Finest level | The sharpest pyramid level a stream may use. Not remembered between sessions. |
| GPU memory | How much the streamed bricks may take. The choices depend on the renderer (WebGL2: 512 MB to 1.25 GB; WebGPU: 1.5 to 8 GB). Changing it restarts the view. |
| Detail preset | **Focus** (finest detail around the crosshair, the default), **Interactive** (fewer bricks, for smoother rotation and zoom) or **Uniform**. |
| Maximum bricks (advanced) | The ceiling on bricks drawn; each preset has its own (Focus: 240). |
| Detail falloff (advanced) | How far fine detail reaches from the focus. |
| Swap policy (advanced) | In the 3D view, whether old bricks are dropped at once or kept until the new ones arrive. |
| Disk cache (advanced) | Keeps downloaded data in the browser so a store opens faster next time. Off by default; turning it off deletes what was kept. |

The tab also shows the renderer in use and how many bricks are loaded and
waiting.

How sharp the picture gets is limited mostly by **Maximum bricks**, not by GPU
memory: niivue covers the visible region at one finest level, and the coarser
bricks around it count against the same ceiling. On the 16340-voxel-long
lightsheet stores used for testing, the default 240 bricks reached level 1 at
deep zoom; raising it to 400 reached level 0 (full resolution) from about 80x.

### WebGPU

FreeBrowse renders with WebGPU when the browser offers it and falls back to
WebGL2 when it does not. This applies to every view, not only streaming;
WebGPU lets streamed stores use more GPU memory. **Settings → Rendering → Use
WebGPU when available** turns it off, shows the renderer in use, and links to
[how to enable WebGPU in your browser](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)
when there is none.

### Limits

- **Not in the single-file build**, which is built without OME-Zarr support
  (see `VITE_NO_ZARR` under [Deployment configurations](#deployment-configurations)).
- **HTTP only.** A local folder cannot be opened or dropped onto the viewer,
  and a store cannot be opened from the JupyterLab file browser.
- **The streaming view is view only**: no drawing, voxel values, saving, AI,
  surfaces or file loading.
- **Two streamed stores at most**, a base and one on top, and the one on top
  must have the base's full-resolution voxel grid. Anything else is refused
  with a message.
- **Units and position.** A zarr volume keeps the store's own units (µm for
  most microscopy) and is placed by its OME `scale` and `translation`. niivue
  does not convert between units, so a store in µm does not line up with a
  NIfTI in mm space.
- **The default view picks the level for you**: the finest at which the
  store, or the part asked for, fits in 256 MiB per channel. There is no
  control to choose another.
- **A part of a store is loaded in whole voxels** of the level it is read at,
  so it can be up to one voxel of that level larger on each side than the
  region asked for. The layer list shows the region that was loaded.
- **"Load this block" carries the stores and their colormaps**, not contrast
  settings, drawings, or layers that are not zarr stores on the same grid.
- **The Zarr Subset tab needs the app to read its address**, since a block is
  reloaded through it. An embedding host only gets the tab with
  `readUrlParams` on.
- **Saving a scene** leaves volumes read from a zarr store unchecked. Checking
  one embeds the voxels that were loaded, not the store.
- **Channel colours** come from the store's `omero` metadata. A store without
  it gets niivue's default channel colours (green first), not gray.

## Embedding FreeBrowse in your own app (npm package)

FreeBrowse is published to npm as `freebrowse`:

```bash
npm install freebrowse @niivue/niivue@1.0.0-rc.277
```

`@niivue/niivue` is a peer dependency: **you** create the NiiVue instance, FreeBrowse renders
its UI for it, and anything you do to the instance through niivue's API shows up in that UI
(see [Driving FreeBrowse from your own code](#driving-freebrowse-from-your-own-code)). A
classic-niivue (0.x) instance cannot be used — the package targets niivue 1.0.

**Vanilla JavaScript** (React is bundled; nothing else to install):

```js
import { NiiVue } from "@niivue/niivue";
import { mountFreeBrowse } from "freebrowse";
import "freebrowse/style.css";

const nv = new NiiVue({ backgroundColor: [0, 0, 0, 1] });
const fb = mountFreeBrowse(document.getElementById("viewer"), { nv });
await nv.addVolume({ url: "https://niivue.com/demos/images/mni152.nii.gz" });
// ... later
fb.destroy();
```

**React 19 hosts** (`react` / `react-dom` are peers on this entry, not bundled):

```jsx
import { FreeBrowse, configureFreeBrowse } from "freebrowse/react";
import "freebrowse/style.css";

configureFreeBrowse({ backend: null });   // once, before the first render
<FreeBrowse nv={nv} hostInstance />
```

`mountFreeBrowse(container, options)` options, all optional:

| option | default | meaning |
| --- | --- | --- |
| `nv` | created for you | Your NiiVue instance. When given, FreeBrowse seeds its UI from the instance's settings and never pushes its own defaults onto it. |
| `backend` | `null` | `{ dataUrl, aiUrl }` of a FreeBrowse backend. `null` hides Save-to-server, the Data/NVD tabs and AI. |
| `persist` | `"freebrowse-user-settings"` | localStorage key for user preferences, or `false` to keep them in memory. |
| `readUrlParams` | `false` | Honour `?nvd=` / `?vol=` / `?zarr=` (with `cmap=`, `region=`, `filename=`) on the host page URL. Also needed for the Zarr Subset tab. |
| `exposeGlobal` | `false` | Also publish the instance as `window.freebrowse.nv`. |
| `downloadDisabled` | `false` | Disable the Download button and niivue's save-to-disk methods. |
| `dragDrop` | `true` | `false` turns off drag-and-drop loading (niivue's canvas drop and the drop zone) and shows the canvas from the start — for hosts that load data themselves. |
| `sidebar` | `true` | Show the sidebar initially; the header button still toggles it. |
| `footer` | `true` | Show the footer (coordinate readout) initially. |
| `mode` | `"default"` | `"zarr"` mounts the OME-Zarr streaming view instead of the default view. |

The handle returned has `nv` and `destroy()`. **One mount at a time**: FreeBrowse's UI state is a
single store, so a second concurrent mount throws; destroy the first one. Styles are scoped to
the mounted element (`.freebrowse-root`) and never touch your page's `html`/`body`; import
`freebrowse/style.css` once. Working examples for both entries live in
[`frontend/examples/`](frontend/examples/); they install `freebrowse` from npm.

Releasing (maintainers): bump `version` in `frontend/package.json` (the app and the package
share it), then from `frontend/`:

```bash
npm run build:package && npm run pack:check   # publint + arethetypeswrong on the tarball
npm publish                                    # a `-next.N` pre-release: npm publish --tag next
```

## Driving FreeBrowse from your own code

FreeBrowse's UI is a *derived view* of its NiiVue instance: the React store is
updated only by the events niivue emits, and FreeBrowse's own controls go
through the same path as any external caller. The live instance is exposed as
`window.freebrowse.nv`, so from the browser console (or an embedding page) you
can drive the viewer with niivue's API and watch the sidebar, toolbar and footer
follow:

```js
const nv = window.freebrowse.nv;
await nv.addVolume({ url: "https://niivue.com/demos/images/mni152.nii.gz" });
await nv.setVolume(0, { colormap: "Hot", opacity: 0.8 });   // sidebar updates
nv.sliceType = 4;                                            // toolbar switches to Render
await nv.loadDocument(fileOrUrl);                            // document path, same events
```

**Supported mutations**: anything that emits an event: `setVolume(i, {...})`,
`setMesh(i, {...})`, `setMeshLayerProperty`, `add`/`remove`/`move` methods, the
flat setters (`sliceType`, `showRender`, `isRadiological`, `crosshairColor`,
`drawOpacity`, …), the drawing API and `loadDocument`.

**Not supported**: raw field writes such as `nv.volumes[0].colormap = "Hot"`.
Niivue-mono volumes and meshes are plain objects, so nothing observes the write
and the UI will not update.

## Install

### Pre-requisites

Requirements:
- [Node.js](https://nodejs.org) (for frontend environment)
- [npm](https://www.npmjs.com) (for frontend environment)
- [pixi](https://pixi.sh) (for backend environment)
- [git](https://git-scm.com/)

This should install all dependencies on an Ubuntu 24.04 system:

```
sudo apt update && sudo apt upgrade -y
sudo apt install nodejs npm git -y
curl -fsSL https://pixi.sh/install.sh | sh
```

Then clone the repo:

```
git clone git@github.com:freesurfer/freebrowse.git
```

If you want to use the example data, run `get-example-volumes.sh` in the `data/` folder:

```bash
cd freebrowse/data
./get-example-volumes.sh
```

If you want to perform AI assisted annotations, run `get-model-weights.sh` in the `models/` folder:

```bash
cd freebrowse/models
./get-model-weights.sh
```

### Frontend Setup

```bash
cd frontend
npm install
```

### Backend Setup

```bash
cd backend
pixi install
```

## Build

The frontend has several build targets:

### Serverless (static deployment)

Builds a fully serverless frontend (no backend required) that can be deployed to
any static file host:

```bash
cd frontend
npm run build:serverless
```

This creates a static build in `frontend/dist/`. You can set `VITE_BASE_PATH` to
control the base URL path (defaults to `/`).

### GitHub Pages

Builds the serverless version configured for GitHub Pages deployment:

```bash
cd frontend
npm run build:github
```

Output is in `frontend/dist-github/`.

### JupyterLab

Builds the serverless version configured for embedding inside JupyterLab:

```bash
cd frontend
npm run build:jupyter
```

Output is in `frontend/dist-jupyter/`. It also gets copied to `jupyter/jupyterlab_freebrowse/static/freebrowse/`. See the [Jupyter Integration](#jupyter-integration) for more information.

### Single HTML file

Builds a single standalone HTML file that can be distributed alongside output of
processing pipelines:

```bash
cd frontend
npm run build:singlefile
```

This creates a single standalone HTML file in `frontend/dist-singlefile/` that
is compatible with the `file://` protocol. Users can use this to view local
imaging data or self-contained NiiVue documents. The latest version of the
standalone HTML file is available at

`https://freesurfer.github.io/freebrowse/downloads/freebrowse-<version>.html`

Where `<version>` is the [current version of freebrowse](https://github.com/freesurfer/freebrowse/blob/main/frontend/package.json#L4)

The single-file build does not include OME-Zarr support, which would more than
double its size (see `VITE_NO_ZARR` under
[Deployment configurations](#deployment-configurations)). To view zarr stores,
use one of the other builds.

The singlefile build is particularily useful with the python scripts in the
[`scripts`](https://github.com/freesurfer/freebrowse/tree/main/scripts) directory
to embed a niivue document and related imaging data directly into a the single
HTML file.  The resulting HTML file can be used to visualize the output of
processing pipelines, shared with collaborators and is offline compatible.  For
a real-world example, see the [petsurfer-bids](https://github.com/freesurfer/petsurfer-bids)
repository.

#### Older versions

The GitHub Pages site only ever hosts the **latest** single-file build (each
deploy replaces the whole site).

Every released version as of 2.4.7 is instead archived as a
[GitHub Release](https://github.com/freesurfer/freebrowse/releases) with its
standalone HTML attached as a release asset. This is the place to grab an older
build to test for regressions. To download a specific version:

```bash
# Direct download URL (replace the version):
# https://github.com/freesurfer/freebrowse/releases/download/v<version>/freebrowse-<version>.html

# Or with the GitHub CLI:
gh release download v2.4.7 --repo freesurfer/freebrowse --pattern 'freebrowse-*.html'
```

Then open the file directly (`file://`) or serve the containing folder locally:

```bash
python3 -m http.server
# then browse to http://localhost:8000/freebrowse-2.4.7.html
```

Releases are created automatically by the deploy workflow whenever the
`frontend/package.json` version is bumped on `main`.

### Full stack (with backend)

Builds the frontend for use with the FastAPI backend:

```bash
cd frontend
npm run build
```

### Deployment configurations

Some deployment settings are controlled at build time via Vite environment
variables. These are read-only at runtime.

| Variable | Values | Effect |
| --- | --- | --- |
| `VITE_DISABLE_DOWNLOAD` | `true` / unset | Disables the **Download** button and no-ops niivue's save-to-disk methods (`saveMesh`, `saveBitmap`, `saveDocument`, and `saveVolume` / `saveDrawing` whenever they are given a filename). In-memory exports (`saveVolume({filename: ""})`, `serializeDocument()`) keep working, so backend **Save**, AI sessions, save-drawing and edit-volume are unaffected. For deploying into secure environments where local data export should be turned off. |
| `VITE_SERVERLESS` | `true` / unset | Builds for the `file://` protocol with no backend (set automatically by `build:serverless`). Also disables the backend **Save** button. |
| `VITE_BASE_PATH` | e.g. `/freebrowse/` | Base URL path for routing/assets. |
| `VITE_NO_ZARR` | `true` / unset | Builds without OME-Zarr support: no zarr streaming view (`/zarr`) and no loading of zarr stores in the default view. The zarr library and its codecs (about 3 MB) are left out of the build. Asking such a build for a store shows "OME-Zarr support is not included in this build." Always on for `build:singlefile`, where it is set in `vite.config.singlefile.ts` and cannot be turned off from the environment; unset for every other target. |

How a file opens from the Jupyter file browser (document tab or browser tab, who
downloads it) is not a build variable: it is runtime Jupyter server
configuration, see [Jupyter Integration → Configuration](#configuration).

`VITE_DISABLE_DOWNLOAD` composes with every build target. Just prepend it to
whichever build you run:

```bash
# Static / serverless
VITE_DISABLE_DOWNLOAD=true npm run build:serverless

# JupyterLab embed
VITE_DISABLE_DOWNLOAD=true npm run build:jupyter

# GitHub Pages
VITE_DISABLE_DOWNLOAD=true npm run build:github

# Single standalone HTML file
VITE_DISABLE_DOWNLOAD=true npm run build:singlefile

# Full stack (with backend)
VITE_DISABLE_DOWNLOAD=true npm run build
```

**Note:** While `VITE_DISABLE_DOWNLOAD` may stop well-intentioned users from
exporting data from a secure environment, it is *not* a guarantee against a
malicious user, who can still read pixels from the GPU or intercept data via t
he browser console.

## Dev

### Run the backend in development mode

This hot reloads the backend when changes are made to the code.

```bash
cd backend
pixi run dev
```

### Run the frontend in development mode

```bash
cd frontend
npm run dev
```

Then navigate to [http://localhost:5173/](http://localhost:5173/)

### Github Pages

To enable GitHub Pages:

1. Go to your repo on GitHub: Settings --> Pages
2. Under "Build and deployment", set Source to "GitHub Actions"
3. Push changes to main

You should then be able to view the 'serverless' version of your changes at https://{github-username.github.io/freebrowse/

## Production

## Build the frontend for production

```bash
cd frontend
npm run build
```

## Jupyter Integration

FreeBrowse can be used as a NIfTI and FreeSurfer MGH file viewer inside
JupyterLab or Jupyter Notebook 7. Clicking a `.nii`, `.nii.gz`, `.mgh`, `.mgz`
or `.nvd` (niivue document) file in the file browser opens it in FreeBrowse,
either in a document tab inside JupyterLab (the default) or in a new browser tab
(see [Configuration](#configuration)).

### Setup

Create and activate a conda environment with either JupyterLab or Notebook
7 and run `pip install -e .` from the `jupyter/` directory.

The file `jupyter/environment.yml` contains a sample maximal environment that
contains both JupyterLab, Jupyter Notebook and nodejs (for development) as well
as [ipyniivue](https://github.com/niivue/ipyniivue) to run niivue directly
inside of Jupyter notebooks.

```bash
cd ./jupyter
conda env create -f environment.yml
```

### Usage

Start JupyterLab or Notebook:

```bash
jupyter lab       # if using JupyterLab
jupyter notebook  # if using Notebook 7
```

Navigate to a directory containing `.nii`, `.nii.gz`, `.mgh`, `.mgz` or `.nvd`
files, then either:
- **Double-click** a file to open it in FreeBrowse
- **Right-click** a file and select **Open in FreeBrowse**

Both open the file the same way: in a FreeBrowse document tab inside JupyterLab
by default, or in a new browser tab if the deployment is configured that way
(see [Configuration](#configuration)).

[ipyniivue](https://github.com/niivue/ipyniivue) is also installed in the example
`freebrowse-jupyter` environment.  See the [example notebooks repository](https://github.com/niivue/jupyter-notebooks)
for examples on how to use niivue directly inside jupyter

By default the file is downloaded by the JupyterLab page through Jupyter's
contents service and authenticated server connection, so JupyterHub base paths
and filenames containing spaces or Unicode are supported. The viewer receives a
temporary blob URL and the original filename. Downloads are cancelled and blob
URLs released when a file is renamed or its tab closes (or, for a viewer in its
own browser tab, when that tab closes). Viewer pages and assets require the same
authentication as the Jupyter server. On JupyterHub, browsers load the viewer's
module scripts and stylesheets with the session cookie but no XSRF token, so the
viewer's static directory accepts same-origin `GET`/`HEAD` requests without one;
login is still required, and cross-site requests and other methods keep the
usual XSRF check.

### Configuration

Two deployment settings control how files open. They are **server-side,
sysadmin-level** settings: the Jupyter server reads them once at startup and
pushes them to every JupyterLab page, so a change needs a server restart and
there is nothing for users to set in JupyterLab's settings editor.

| Setting | Values | Default | Meaning |
| --- | --- | --- | --- |
| `open_in` | `document`, `browser` | `document` | `document`: a FreeBrowse tab inside JupyterLab. `browser`: a new browser tab (the JupyterLab tab that briefly appears closes itself once the viewer tab has the file). |
| `file_access` | `blob`, `url` | `blob` | `blob`: the JupyterLab page downloads the file through its authenticated connection and hands the viewer an in-memory copy. `url`: the viewer fetches the file from Jupyter's `/files/` endpoint itself, using the browser's Jupyter cookie plus the session's `_xsrf` query parameter that Jupyter requires on `/files/` requests. |

When to pick what:

- `blob` works with any Jupyter authentication scheme (JupyterHub included) but
  keeps a copy of each open file in the JupyterLab page, and a viewer in its own
  browser tab cannot be reloaded once the JupyterLab page that opened it is gone.
- `url` holds no copy and viewer tabs reload fine, but it needs the browser to
  send the Jupyter cookie along with the viewer's request, which some JupyterHub
  setups do not allow. If files fail to load with `url` (a `403` on `/files/` in
  the server log), switch back to `blob`.
- `browser` needs the browser to allow pop-ups from the JupyterLab site. If they
  are blocked, the JupyterLab tab stays open and says so.
- Notebook 7 opens every file in its own browser tab anyway, so it ignores
  `open_in` and honours `file_access`.

There are two ways to set them. An environment variable always wins over a
config file; a config file at a higher-priority directory wins over one at a
lower-priority directory.

**Environment variables** `FREEBROWSE_OPEN_IN` and `FREEBROWSE_FILE_ACCESS`,
set wherever the Jupyter server is launched. Users cannot override them, which
makes them the right choice for JupyterHub and containers:

```bash
# try it once
FREEBROWSE_OPEN_IN=browser jupyter lab
```

```dockerfile
# Docker image
ENV FREEBROWSE_OPEN_IN=browser FREEBROWSE_FILE_ACCESS=url
```

```python
# jupyterhub_config.py: every single-user server gets them
c.Spawner.environment = {
    "FREEBROWSE_OPEN_IN": "browser",
    "FREEBROWSE_FILE_ACCESS": "url",
}
```

```yaml
# zero-to-jupyterhub values.yaml
singleuser:
  extraEnv:
    FREEBROWSE_OPEN_IN: browser
    FREEBROWSE_FILE_ACCESS: url
```

**Config file** named `jupyter_server_config.json` (or `.py`) in one of the
directories `jupyter --paths` lists under `config:`. The directory sets the
scope, the file name is the same at every level:

```
$ jupyter --paths
config:
    ~/.jupyter                     <- one user; overrides the ones below
    ~/.local/etc/jupyter
    $CONDA_PREFIX/etc/jupyter      <- one conda env or image
    /usr/local/etc/jupyter
    /etc/jupyter                   <- whole machine
```

```bash
mkdir -p "$CONDA_PREFIX/etc/jupyter"
cat > "$CONDA_PREFIX/etc/jupyter/jupyter_server_config.json" <<'EOF'
{
  "FreeBrowse": {
    "open_in": "browser",
    "file_access": "url"
  }
}
EOF
```

or, in `jupyter_server_config.py`:

```python
c.FreeBrowse.open_in = "browser"
c.FreeBrowse.file_access = "url"
```

Leave out any setting you want at its default. If the file already exists, add
the `FreeBrowse` block next to its other keys. Do not put the file in
`jupyter_server_config.d/`: Jupyter only reads that directory for the list of
extensions to enable, and a `FreeBrowse` block there is ignored. Because the
per-user directory has the highest priority, a user can override a config file
from `~/.jupyter`; use the environment variables, or start the server with
`JUPYTER_PREFER_ENV_PATH=1`, if that matters.

Restart the server, then confirm with the startup log line
`jupyterlab_freebrowse server extension loaded (open_in=..., file_access=...)`
or with `jupyter server --show-config`, which lists the loaded files and the
`FreeBrowse` values. A value outside the table above (for example `tab`) stops
the server extension from loading, with a `TraitError` in the log naming the
allowed values. `jupyter lab --FreeBrowse.open_in=...` on the command line is not
supported; use the environment variable instead.

### Development

Run the Jupyter integration regression tests after installing the JavaScript and
Python test dependencies:

```bash
cd jupyter
jlpm install
python -m pip install -r requirements-test.txt
jlpm test
```

These tests exercise document opening, authenticated file downloads, filename
handling, rename/disposal races, and real Jupyter HTTP authentication for viewer
assets at root and JupyterHub base paths, including JupyterHub's own cookie and
XSRF checks.

The FreeBrowse bundle served inside JupyterLab
(`jupyter/jupyterlab_freebrowse/static/freebrowse/`) is a build output and is
**not committed**: a fresh checkout has to generate it before installing the
extension, and any frontend change needs it regenerated before it becomes
visible in notebooks. (The server extension logs a warning at startup if the
bundle is missing.)

```bash
cd frontend
npm run build:jupyter
```

To embed FreeBrowse in a secure environment where data export is disabled, set
`VITE_DISABLE_DOWNLOAD=true` for the build (see
[Deployment configuration](#deployment-configurations)):

```bash
cd frontend
VITE_DISABLE_DOWNLOAD=true npm run build:jupyter
```

To re-install the JupyterLab extensions:

```bash
cd jupyter
jlpm install
jlpm build
pip install -e .
```

## Acknowledgements

FreeBrowse was generously funded by
[Gates Ventures](https://en.wikipedia.org/wiki/Gates_Ventures).  The [original
implementation](https://github.com/freesurfer/freebrowse/tree/v1) was performed
by [zuehlke](https://www.zuehlke.com).

Version 2 is based off of the
[niivue fullstack demo](https://github.com/niivue/fullstack-niivue-demo/) which
was developed during a
[Google Summer of Code Project](https://summerofcode.withgoogle.com/programs/2025/projects/h9cDmi0E)
in close collaboration with the [niivue](https://niivue.com) team.
