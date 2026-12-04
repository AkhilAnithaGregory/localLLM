# OpenMind

A local AI chat interface with runtime model selection, vision-model image input, and optional local image generation through ComfyUI.

## Requirements

- Node.js 20 or newer
- [Ollama](https://ollama.com/download) installed and available on `PATH`
- Ollama running locally (models can be downloaded from within OpenMind)

## Run

```sh
npm install
npm start
```

The app does not download or start a model automatically. It discovers models already installed in Ollama every 10 seconds, and remembers your selected model locally.

Use **Models** in the composer to view installed models and download one directly through Ollama. The manager includes a few suggested models and accepts any model name from the Ollama library. Ollama must be installed and running locally.

Use the conversations drawer on the left to create, switch between, and delete locally saved chats. Existing single-chat history is migrated when the app first starts with this version.

Assistant replies support Markdown formatting, including headings, emphasis, lists, links, tables, and code blocks.

### Analyze images

Use **Add image** to attach up to four local PNG, JPEG, or WebP images (10 MB each). Choose an Ollama model that supports vision; image support is model-dependent. Attachments are copied into the app's local data folder so they can be shown in saved chat history. They are sent only to the local Ollama endpoint. If a text-only model rejects images from earlier turns, OpenMind retries without those image payloads; a newly attached image still requires a vision model.

### Generate images

Image generation uses a separately installed local [ComfyUI](https://github.com/comfyanonymous/ComfyUI) instance. Start ComfyUI with its local API available at `http://127.0.0.1:8188`, and install a checkpoint in `ComfyUI/models/checkpoints`. In the app, select **Generate image**, choose a checkpoint, and enter a prompt. Generated images are retrieved from ComfyUI on the local machine and can be saved using the app's **Save image** button.

Set `COMFYUI_URL` to another local HTTP address or `OLLAMA_HOST` to a different local Ollama address before launching if your services use non-default ports. For example:

```sh
COMFYUI_URL=http://127.0.0.1:8188 npm start
```

Chat history, image attachments, and theme/model preferences stay on the computer. The app does not start or stop Ollama or ComfyUI.

## Build installers

Install dependencies once with `npm install`, then build each platform separately:

```sh
# On macOS: creates a DMG in dist/
npm run build:mac

# Optional macOS architecture overrides
npm run build:mac -- --arm64
npm run build:mac -- --x64

# On Windows: creates an NSIS installer in dist/
npm run build:win
```

The macOS app and Dock use the OpenMind brain logo.

Build the macOS app on a Mac and the Windows installer on Windows for the most reliable results. These builds are unsigned; macOS notarization and Windows code signing require the appropriate developer certificates. Ollama and ComfyUI are not bundled and must be installed separately on the target computer.

The macOS build keeps only Electron's English locale and uses a compressed DMG to reduce the download size. The generated app targets the architecture of the build machine by default.
