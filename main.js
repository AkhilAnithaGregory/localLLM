const { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage } = require('electron');
const { existsSync } = require('node:fs');
const { randomInt, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const previousUserDataPath = app.getPath('userData');
app.setName('OpenMind');
if (existsSync(previousUserDataPath)) app.setPath('userData', previousUserDataPath);

const OLLAMA_URL = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const COMFYUI_URL = (process.env.COMFYUI_URL || 'http://127.0.0.1:8188').replace(/\/$/, '');
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGES_PER_MESSAGE = 4;
const IMAGE_TYPES = new Map([
  ['png', { mimeType: 'image/png', signature: (data) => data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ['jpg', { mimeType: 'image/jpeg', signature: (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff }],
  ['jpeg', { mimeType: 'image/jpeg', signature: (data) => data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff }],
  ['webp', { mimeType: 'image/webp', signature: (data) => data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' }],
]);
function localEndpoint(rawUrl, serviceName) {
  const url = new URL(rawUrl);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error(`${serviceName} must use a local HTTP endpoint.`);
  }
  return url.origin;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 360,
    minHeight: 520,
    backgroundColor: '#101114',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile('index.html');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('context-menu', (event, params) => {
    event.preventDefault();
    const template = [];
    if (params.isEditable) {
      template.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' });
    }
    template.push({ role: 'copy', enabled: Boolean(params.selectionText) });
    if (params.isEditable) {
      template.push({ role: 'paste' }, { role: 'delete' });
    }
    template.push({ type: 'separator' }, { role: 'selectAll' });
    Menu.buildFromTemplate(template).popup({ window: win });
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== `file://${path.join(__dirname, 'index.html')}`) {
      event.preventDefault();
    }
  });
}

async function getOllamaModels() {
  const response = await fetch(`${localEndpoint(OLLAMA_URL, 'Ollama')}/api/tags`, {
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}.`);
  const data = await response.json();
  return Array.isArray(data.models)
    ? data.models
      .filter((model) => typeof model.name === 'string')
      .map((model) => ({ name: model.name, size: model.size || 0 }))
    : [];
}

async function getImageFolder() {
  const folder = path.join(app.getPath('userData'), 'chat-images');
  await fs.mkdir(folder, { recursive: true });
  return folder;
}

function imageAssetPath(folder, id) {
  if (typeof id !== 'string' || !/^[\da-f-]{36}\.(png|jpe?g|webp)$/.test(id)) {
    throw new Error('Invalid image reference.');
  }
  return path.join(folder, id);
}

function detectImageType(data) {
  for (const [extension, type] of IMAGE_TYPES) {
    if (type.signature(data)) {
      return {
        extension: extension === 'jpeg' ? 'jpg' : extension,
        mimeType: type.mimeType,
      };
    }
  }
  throw new Error('Choose a valid PNG, JPEG, or WebP image.');
}

async function readJsonResponse(response, serviceName) {
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${serviceName} returned an unreadable response (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(data.error || `${serviceName} returned HTTP ${response.status}.`);
  }
  return data;
}

ipcMain.handle('ollama:models', async () => {
  try {
    return { connected: true, models: await getOllamaModels() };
  } catch (error) {
    return { connected: false, models: [], error: error.message };
  }
});

ipcMain.handle('ollama:pull', async (event, name) => {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(name)) {
    throw new Error('Enter a valid Ollama model name.');
  }

  const response = await fetch(`${localEndpoint(OLLAMA_URL, 'Ollama')}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, stream: true }),
  });
  if (!response.ok) await readJsonResponse(response, 'Ollama');
  if (!response.body) throw new Error('Ollama did not provide download progress.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let completed = false;

  async function reportLine(line) {
    if (!line.trim()) return;
    let update;
    try {
      update = JSON.parse(line);
    } catch {
      throw new Error('Ollama returned invalid model download progress.');
    }
    if (typeof update.error === 'string') throw new Error(update.error);
    if (typeof update.status === 'string' && !event.sender.isDestroyed()) {
      event.sender.send('ollama:pull-progress', {
        name,
        status: update.status,
        completed: Number.isFinite(update.completed) ? update.completed : undefined,
        total: Number.isFinite(update.total) ? update.total : undefined,
      });
    }
    if (update.status === 'success') completed = true;
  }

  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) await reportLine(line);
    if (done) break;
  }
  await reportLine(buffer);
  if (!completed) throw new Error('Ollama finished without confirming the model download.');
  return { name };
});

ipcMain.handle('ollama:chat', async (_event, { model, messages } = {}) => {
  if (typeof model !== 'string' || !model.trim() || model.length > 200) {
    throw new Error('Select an installed Ollama model.');
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 100) {
    throw new Error('The conversation is empty or too long.');
  }

  const validMessages = messages.every((message) =>
    message &&
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string' &&
    message.content.length <= 20_000 &&
    (!message.images || (
      message.role === 'user' &&
      Array.isArray(message.images) &&
      message.images.length <= MAX_IMAGES_PER_MESSAGE &&
      message.images.every((image) =>
        typeof image === 'string' &&
        image.length <= Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4 &&
        /^[\da-zA-Z+/]+=*$/.test(image),
      )
    )),
  );
  if (!validMessages) {
    throw new Error('The conversation contains an invalid message or image.');
  }

  const availableModels = await getOllamaModels();
  if (!availableModels.some((entry) => entry.name === model)) {
    throw new Error(`The Ollama model "${model}" is not installed. Refresh the model list and select an installed model.`);
  }

  let response;
  try {
    response = await fetch(`${localEndpoint(OLLAMA_URL, 'Ollama')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false }),
    });
  } catch (error) {
    throw new Error(`Could not connect to Ollama: ${error.message}`);
  }

  const data = await readJsonResponse(response, 'Ollama');
  if (typeof data.message?.content !== 'string') {
    throw new Error('Ollama returned an empty response.');
  }
  return data.message.content;
});

ipcMain.handle('images:choose', async (_event, remaining = MAX_IMAGES_PER_MESSAGE) => {
  if (!Number.isInteger(remaining) || remaining < 1 || remaining > MAX_IMAGES_PER_MESSAGE) {
    throw new Error('Invalid image selection limit.');
  }
  const result = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow(), {
    title: 'Choose images to share with your local vision model',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
  });
  if (result.canceled) return [];
  if (result.filePaths.length > remaining) {
    throw new Error(`Choose no more than ${remaining} additional image${remaining === 1 ? '' : 's'}.`);
  }

  const folder = await getImageFolder();
  const assets = [];
  for (const filePath of result.filePaths) {
    const data = await fs.readFile(filePath);
    if (data.length > MAX_IMAGE_BYTES) {
      throw new Error(`${path.basename(filePath)} is larger than 10 MB.`);
    }
    const type = detectImageType(data);
    const id = `${randomUUID()}.${type.extension}`;
    await fs.writeFile(path.join(folder, id), data, { flag: 'wx' });
    assets.push({ id, name: path.basename(filePath), mimeType: type.mimeType });
  }
  return assets;
});

ipcMain.handle('images:get-data', async (_event, id) => {
  const folder = await getImageFolder();
  const filePath = imageAssetPath(folder, id);
  const data = await fs.readFile(filePath);
  if (data.length > MAX_IMAGE_BYTES) throw new Error('The saved image exceeds the size limit.');
  return data.toString('base64');
});

ipcMain.handle('images:delete', async (_event, ids) => {
  if (!Array.isArray(ids)) throw new Error('Invalid image cleanup request.');
  const folder = await getImageFolder();
  await Promise.all(ids.map(async (id) => {
    const filePath = imageAssetPath(folder, id);
    await fs.rm(filePath, { force: true });
  }));
});

async function getComfyCheckpoints() {
  const baseUrl = localEndpoint(COMFYUI_URL, 'ComfyUI');
  const response = await fetch(`${baseUrl}/object_info/CheckpointLoaderSimple`, {
    signal: AbortSignal.timeout(3000),
  });
  const data = await readJsonResponse(response, 'ComfyUI');
  const checkpoints = data.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
  if (!Array.isArray(checkpoints)) {
    throw new Error('ComfyUI did not report any installed checkpoint models.');
  }
  return checkpoints.filter((name) => typeof name === 'string');
}

ipcMain.handle('imagegen:status', async () => {
  try {
    return { connected: true, checkpoints: await getComfyCheckpoints() };
  } catch (error) {
    return { connected: false, checkpoints: [], error: error.message };
  }
});

ipcMain.handle('imagegen:generate', async (_event, { prompt, checkpoint } = {}) => {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) {
    throw new Error('Enter an image prompt (up to 4,000 characters).');
  }
  const checkpoints = await getComfyCheckpoints();
  if (typeof checkpoint !== 'string' || !checkpoints.includes(checkpoint)) {
    throw new Error('Choose an installed ComfyUI checkpoint.');
  }

  const baseUrl = localEndpoint(COMFYUI_URL, 'ComfyUI');
  const workflow = {
    '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: checkpoint } },
    '2': { class_type: 'CLIPTextEncode', inputs: { text: prompt.trim(), clip: ['1', 1] } },
    '3': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    '4': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '5': {
      class_type: 'KSampler',
      inputs: {
        seed: randomInt(0, 2 ** 32),
        steps: 20,
        cfg: 7,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1,
        model: ['1', 0],
        positive: ['2', 0],
        negative: ['3', 0],
        latent_image: ['4', 0],
      },
    },
    '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    '7': { class_type: 'SaveImage', inputs: { filename_prefix: 'qwen-electron', images: ['6', 0] } },
  };

  const queued = await fetch(`${baseUrl}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
    signal: AbortSignal.timeout(15_000),
  });
  const queuedData = await readJsonResponse(queued, 'ComfyUI');
  if (typeof queuedData.prompt_id !== 'string') {
    throw new Error('ComfyUI did not return a generation job ID.');
  }

  const deadline = Date.now() + 5 * 60 * 1000;
  let generated;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const historyResponse = await fetch(`${baseUrl}/history/${encodeURIComponent(queuedData.prompt_id)}`, {
      signal: AbortSignal.timeout(15_000),
    });
    const historyData = await readJsonResponse(historyResponse, 'ComfyUI');
    const job = historyData[queuedData.prompt_id];
    if (job?.status?.status_str === 'error') {
      throw new Error('ComfyUI could not complete the image generation job.');
    }
    const images = Object.values(job?.outputs || {}).flatMap((output) => output.images || []);
    if (images.length > 0) {
      generated = images[0];
      break;
    }
  }

  if (!generated) throw new Error('Image generation timed out after five minutes.');
  const imageUrl = new URL(`${baseUrl}/view`);
  imageUrl.searchParams.set('filename', generated.filename);
  imageUrl.searchParams.set('subfolder', generated.subfolder || '');
  imageUrl.searchParams.set('type', generated.type || 'output');
  const imageResponse = await fetch(imageUrl, { signal: AbortSignal.timeout(30_000) });
  if (!imageResponse.ok) throw new Error(`ComfyUI could not return the generated image (HTTP ${imageResponse.status}).`);

  const mimeType = imageResponse.headers.get('content-type')?.split(';')[0] || 'image/png';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) {
    throw new Error(`ComfyUI returned an unsupported image type: ${mimeType}.`);
  }
  const imageData = Buffer.from(await imageResponse.arrayBuffer());
  if (imageData.length > 30 * 1024 * 1024) throw new Error('Generated image exceeds the 30 MB limit.');
  return {
    base64: imageData.toString('base64'),
    mimeType,
    fileName: path.basename(generated.filename),
  };
});

ipcMain.handle('imagegen:save', async (_event, { base64, mimeType, fileName } = {}) => {
  if (
    typeof base64 !== 'string' ||
    base64.length > 40 * 1024 * 1024 ||
    !/^[\da-zA-Z+/]+=*$/.test(base64) ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)
  ) {
    throw new Error('The generated image cannot be saved because its data is invalid.');
  }
  const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.slice('image/'.length);
  const safeName = typeof fileName === 'string' ? path.basename(fileName, path.extname(fileName)) : 'qwen-generated';
  const result = await dialog.showSaveDialog(BrowserWindow.getFocusedWindow(), {
    title: 'Save generated image',
    defaultPath: `${safeName || 'qwen-generated'}.${extension}`,
    filters: [{ name: 'Image', extensions: [extension] }],
  });
  if (result.canceled || !result.filePath) return false;
  await fs.writeFile(result.filePath, Buffer.from(base64, 'base64'), { flag: 'w' });
  return true;
});

app.whenReady().then(() => {
  if (app.dock) {
    app.dock.setIcon(nativeImage.createFromPath(path.join(__dirname, 'assets/app-icon.png')));
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
