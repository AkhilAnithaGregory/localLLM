# EverMind

A local AI chat interface with runtime model selection, vision-model image input, and optional local image generation through ComfyUI.

## Requirements

- Node.js 20 or newer
- [Ollama](https://ollama.com/download) installed and available on `PATH`
- At least one model pulled into Ollama

## Run

```sh
npm install
npm start
```

The app starts `ollama run qwen3` at launch. It discovers installed models from Ollama every 10 seconds. The selected model is remembered locally. If Qwen 3 is not installed, the app selects another installed model.

The model selector is in the header. If no model is installed, the app explains how to pull one; after using `ollama pull <model>` in a terminal, the selector updates automatically within about 10 seconds.

### Analyze images

Use **Add image** to attach up to four local PNG, JPEG, or WebP images (10 MB each). Choose an Ollama model that supports vision; image support is model-dependent. Attachments are copied into the app's local data folder so they can be shown in saved chat history. They are sent only to the local Ollama endpoint.

### Generate images

Image generation uses a separately installed local [ComfyUI](https://github.com/comfyanonymous/ComfyUI) instance. Start ComfyUI with its local API available at `http://127.0.0.1:8188`, and install a checkpoint in `ComfyUI/models/checkpoints`. In the app, select **Generate image**, choose a checkpoint, and enter a prompt. Generated images are retrieved from ComfyUI on the local machine and can be saved using the app's **Save image** button.

Set `COMFYUI_URL` to another local HTTP address or `OLLAMA_HOST` to a different local Ollama address before launching if your services use non-default ports. For example:

```sh
COMFYUI_URL=http://127.0.0.1:8188 npm start
```

Chat history, image attachments, and theme/model preferences stay on the computer. The app terminates the Ollama CLI process it starts when the app quits; it does not stop a separately managed Ollama service or ComfyUI.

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

Build the macOS app on a Mac and the Windows installer on Windows for the most reliable results. These builds are unsigned; macOS notarization and Windows code signing require the appropriate developer certificates. Ollama and ComfyUI are not bundled and must be installed separately on the target computer.
