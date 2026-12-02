const HISTORY_KEY = 'qwen-chat-history';
const THEME_KEY = 'qwen-chat-theme';
const MODEL_KEY = 'qwen-selected-model';
const MAX_IMAGES = 4;
const chat = document.getElementById('chat');
const messageList = document.getElementById('messageList');
const welcome = document.getElementById('welcome');
const input = document.getElementById('userInput');
const sendButton = document.getElementById('sendButton');
const clearButton = document.getElementById('clearButton');
const errorBanner = document.getElementById('errorBanner');
const themeButton = document.getElementById('themeButton');
const modelSelect = document.getElementById('modelSelect');
const modelNotice = document.getElementById('modelNotice');
const modelDialog = document.getElementById('modelDialog');
const installedModels = document.getElementById('installedModels');
const modelNameInput = document.getElementById('modelNameInput');
const modelDownloadForm = document.getElementById('modelDownloadForm');
const downloadModelButton = document.getElementById('downloadModelButton');
const modelDownloadStatus = document.getElementById('modelDownloadStatus');
const selectedImagesElement = document.getElementById('selectedImages');
const imageDialog = document.getElementById('imageDialog');
const checkpointSelect = document.getElementById('checkpointSelect');
const generatorStatus = document.getElementById('generatorStatus');
const generateButton = document.getElementById('generateButton');
const generatedPreview = document.getElementById('generatedPreview');
const generatedImage = document.getElementById('generatedImage');

let history = readHistory();
let selectedImages = [];
let models = [];
let selectedModel = readSetting(MODEL_KEY);
let sending = false;
let loadingModels = false;
let modelsUpdatePromise;
let generatedAsset;
const imageDataCache = new Map();

function readSetting(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function readHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((message) =>
      message &&
      (message.role === 'user' || message.role === 'assistant') &&
      typeof message.content === 'string' &&
      typeof message.createdAt === 'string',
    ).map((message) => ({
      ...message,
      images: Array.isArray(message.images)
        ? message.images.filter((image) =>
          image &&
          typeof image.id === 'string' &&
          typeof image.name === 'string' &&
          ['image/png', 'image/jpeg', 'image/webp'].includes(image.mimeType),
        )
        : [],
    }));
  } catch (error) {
    showError(`Could not load saved chat history: ${error.message}`);
    return [];
  }
}

function saveHistory() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch (error) {
    showError(`Could not save chat history: ${error.message}`);
  }
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.hidden = false;
}

function hideError() {
  errorBanner.textContent = '';
  errorBanner.hidden = true;
}

function formatTime(dateString) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
}

function getImageData(asset) {
  if (!imageDataCache.has(asset.id)) {
    const data = window.qwen.getImageData(asset.id).then((base64) => ({
      base64,
      url: `data:${asset.mimeType};base64,${base64}`,
    }));
    imageDataCache.set(asset.id, data);
  }
  return imageDataCache.get(asset.id);
}

function appendImagePreviews(container, images, removable = false) {
  for (const asset of images) {
    const card = document.createElement('div');
    card.className = removable ? 'attachment-card' : 'message-image-card';
    const preview = document.createElement('img');
    preview.alt = asset.name;
    preview.title = asset.name;
    getImageData(asset).then(({ url }) => {
      if (preview.isConnected) preview.src = url;
    }).catch(() => {
      preview.alt = `Image unavailable: ${asset.name}`;
    });
    card.append(preview);

    if (removable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove-attachment';
      remove.setAttribute('aria-label', `Remove ${asset.name}`);
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        selectedImages = selectedImages.filter((image) => image.id !== asset.id);
        renderSelectedImages();
        updateSendButton();
      });
      card.append(remove);
    } else {
      const label = document.createElement('span');
      label.textContent = asset.name;
      card.append(label);
    }

    container.append(card);
  }
}

function renderHistory() {
  messageList.replaceChildren();
  welcome.hidden = history.length > 0;

  for (const message of history) {
    const row = document.createElement('article');
    row.className = `message ${message.role}`;

    const meta = document.createElement('div');
    meta.className = 'message-meta';
    if (message.role === 'assistant') {
      const avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.textContent = 'q';
      meta.append(avatar);
    }
    const name = document.createElement('span');
    name.textContent = message.role === 'user' ? 'You' : message.model || selectedModel || 'Assistant';
    const time = document.createElement('time');
    time.className = 'message-time';
    time.dateTime = message.createdAt;
    time.textContent = formatTime(message.createdAt);
    meta.append(name, time);

    const content = document.createElement('div');
    content.className = 'message-content';
    if (message.content) content.textContent = message.content;
    row.append(meta, content);
    if (message.images?.length) {
      const previews = document.createElement('div');
      previews.className = 'message-images';
      appendImagePreviews(previews, message.images);
      row.append(previews);
    }
    messageList.append(row);
  }

  chat.scrollTop = history.length > 0 ? chat.scrollHeight : 0;
}

function renderSelectedImages() {
  selectedImagesElement.replaceChildren();
  selectedImagesElement.hidden = selectedImages.length === 0;
  appendImagePreviews(selectedImagesElement, selectedImages, true);
}

function updateSendButton() {
  sendButton.disabled = sending ||
    loadingModels ||
    !selectedModel ||
    (input.value.trim().length === 0 && selectedImages.length === 0);
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.setAttribute(
    'aria-label',
    theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
  );
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch (error) {
    showError(`Could not save theme preference: ${error.message}`);
  }
}

function saveSelectedModel() {
  try {
    localStorage.setItem(MODEL_KEY, selectedModel);
  } catch (error) {
    showError(`Could not save model preference: ${error.message}`);
  }
}

function formatModelSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Size unavailable';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function renderInstalledModels() {
  installedModels.replaceChildren();
  if (models.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'model-manager-copy';
    empty.textContent = 'No models installed yet.';
    installedModels.append(empty);
    return;
  }

  for (const model of models) {
    const row = document.createElement('div');
    row.className = 'installed-model';
    const details = document.createElement('span');
    details.textContent = `${model.name} · ${formatModelSize(model.size)}`;
    const useButton = document.createElement('button');
    useButton.className = 'model-use-button';
    useButton.type = 'button';
    useButton.textContent = model.name === selectedModel ? 'Selected' : 'Use';
    useButton.disabled = model.name === selectedModel;
    useButton.addEventListener('click', () => {
      selectedModel = model.name;
      modelSelect.value = selectedModel;
      saveSelectedModel();
      renderInstalledModels();
      updateSendButton();
    });
    row.append(details, useButton);
    installedModels.append(row);
  }
}

function updateModels() {
  if (modelsUpdatePromise) return modelsUpdatePromise;
  loadingModels = true;
  modelSelect.disabled = true;
  updateSendButton();

  const refresh = (async () => {
    try {
      const result = await window.qwen.getModels();
      models = result.models || [];
      if (!result.connected) {
        modelNotice.textContent = 'Ollama is unavailable. Start Ollama to load your installed models.';
        modelNotice.hidden = false;
      } else if (models.length === 0) {
        modelNotice.textContent = 'No models are installed. Open Models to download one directly in the app.';
        modelNotice.hidden = false;
      } else {
        modelNotice.hidden = true;
      }

      const availableNames = models.map((model) => model.name);
      if (!availableNames.includes(selectedModel)) {
        selectedModel = availableNames.includes('qwen3')
          ? 'qwen3'
          : (availableNames[0] || '');
        saveSelectedModel();
      }

      modelSelect.replaceChildren();
      if (models.length === 0) {
        const option = document.createElement('option');
        option.textContent = result.connected ? 'No models installed' : 'Ollama offline';
        modelSelect.append(option);
      } else {
        for (const model of models) {
          const option = document.createElement('option');
          option.value = model.name;
          option.textContent = model.name;
          modelSelect.append(option);
        }
        modelSelect.value = selectedModel;
      }
      renderInstalledModels();
    } catch (error) {
      modelNotice.textContent = `Could not check installed models: ${error.message}`;
      modelNotice.hidden = false;
      renderInstalledModels();
    } finally {
      loadingModels = false;
      modelSelect.disabled = models.length === 0;
      updateSendButton();
    }
  })();
  modelsUpdatePromise = refresh.finally(() => {
    modelsUpdatePromise = undefined;
  });
  return modelsUpdatePromise;
}

async function sendMessage(text) {
  const content = text.trim();
  if ((!content && selectedImages.length === 0) || sending || !selectedModel) return;
  hideError();

  const modelForRequest = selectedModel;
  const attachedImages = selectedImages;
  history.push({
    role: 'user',
    content: content || 'Please describe the attached image.',
    images: attachedImages,
    createdAt: new Date().toISOString(),
  });
  selectedImages = [];
  saveHistory();
  renderSelectedImages();
  renderHistory();
  input.value = '';
  input.style.height = 'auto';
  sending = true;
  updateSendButton();

  const typing = document.createElement('article');
  typing.className = 'message assistant';
  typing.setAttribute('aria-label', `${modelForRequest} is thinking`);
  const bubble = document.createElement('div');
  bubble.className = 'message-content typing-indicator';
  bubble.innerHTML = '<span></span><span></span><span></span>';
  typing.append(bubble);
  messageList.append(typing);
  chat.scrollTop = chat.scrollHeight;

  try {
    const context = history.slice(-100);
    const imageMessages = new Set(
      context.filter((message) => message.role === 'user' && message.images?.length).slice(-2),
    );
    const messages = await Promise.all(context.map(async (message) => ({
      role: message.role,
      content: message.content,
      ...(imageMessages.has(message) && {
        images: await Promise.all(message.images.map(async (asset) => (await getImageData(asset)).base64)),
      }),
    })));
    const response = await window.qwen.chat(modelForRequest, messages);
    history.push({
      role: 'assistant',
      model: modelForRequest,
      content: response,
      images: [],
      createdAt: new Date().toISOString(),
    });
    saveHistory();
  } catch (error) {
    showError(error.message || 'The request to Ollama failed.');
  } finally {
    sending = false;
    updateSendButton();
    renderHistory();
    input.focus();
  }
}

async function chooseImages() {
  hideError();
  try {
    const remaining = MAX_IMAGES - selectedImages.length;
    if (remaining === 0) {
      showError(`You can attach up to ${MAX_IMAGES} images to one message.`);
      return;
    }
    const chosen = await window.qwen.chooseImages(remaining);
    selectedImages = [...selectedImages, ...chosen];
    renderSelectedImages();
    updateSendButton();
  } catch (error) {
    showError(error.message || 'Could not open the image picker.');
  }
}

async function updateGeneratorStatus() {
  generatorStatus.textContent = 'Checking local ComfyUI…';
  checkpointSelect.disabled = true;
  generateButton.disabled = true;
  try {
    const result = await window.qwen.getImageGeneratorStatus();
    checkpointSelect.replaceChildren();
    if (!result.connected) {
      const option = document.createElement('option');
      option.textContent = 'ComfyUI is not available';
      checkpointSelect.append(option);
      generatorStatus.textContent = `${result.error} Start ComfyUI to generate images locally.`;
      return;
    }
    if (result.checkpoints.length === 0) {
      const option = document.createElement('option');
      option.textContent = 'No checkpoints installed';
      checkpointSelect.append(option);
      generatorStatus.textContent = 'ComfyUI is running, but it has no image checkpoints installed.';
      return;
    }

    for (const checkpoint of result.checkpoints) {
      const option = document.createElement('option');
      option.value = checkpoint;
      option.textContent = checkpoint;
      checkpointSelect.append(option);
    }
    checkpointSelect.disabled = false;
    updateGenerateButton();
    generatorStatus.textContent = 'Images are generated on this computer using your selected checkpoint.';
  } catch (error) {
    generatorStatus.textContent = `Could not connect to ComfyUI: ${error.message}`;
  }
}

function updateGenerateButton() {
  generateButton.disabled =
    checkpointSelect.disabled ||
    !checkpointSelect.value ||
    !document.getElementById('imagePrompt').value.trim() ||
    imageDialog.dataset.generating === 'true';
}

async function generateLocalImage(prompt, checkpoint) {
  imageDialog.dataset.generating = 'true';
  generatedAsset = undefined;
  generatedPreview.hidden = true;
  generateButton.disabled = true;
  generateButton.querySelector('span').textContent = 'Generating…';
  generatorStatus.textContent = 'Generating on this computer. This may take a few minutes…';
  try {
    generatedAsset = await window.qwen.generateImage(prompt, checkpoint);
    generatedImage.src = `data:${generatedAsset.mimeType};base64,${generatedAsset.base64}`;
    generatedPreview.hidden = false;
    generatorStatus.textContent = 'Image generated locally. Save it to choose a location on your computer.';
  } catch (error) {
    generatorStatus.textContent = error.message || 'Image generation failed.';
  } finally {
    imageDialog.dataset.generating = 'false';
    generateButton.querySelector('span').textContent = 'Generate locally';
    updateGenerateButton();
  }
}

document.getElementById('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage(input.value);
});

document.getElementById('modelManagerButton').addEventListener('click', () => {
  modelDownloadStatus.textContent = '';
  modelDialog.showModal();
  updateModels();
});

document.getElementById('closeModelDialog').addEventListener('click', () => modelDialog.close());

document.querySelectorAll('.model-recommendation').forEach((button) => {
  button.addEventListener('click', () => {
    modelNameInput.value = button.dataset.modelName;
    modelNameInput.focus();
  });
});

modelDownloadForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = modelNameInput.value.trim();
  if (!name || downloadModelButton.disabled) return;

  downloadModelButton.disabled = true;
  modelNameInput.disabled = true;
  modelDownloadStatus.textContent = `Preparing to download ${name}…`;
  const removeProgressListener = window.qwen.onModelPullProgress((progress) => {
    if (progress.name !== name) return;
    const hasProgress = Number.isFinite(progress.completed) && Number.isFinite(progress.total) && progress.total > 0;
    const message = hasProgress
      ? `${progress.status} · ${Math.round((progress.completed / progress.total) * 100)}% (${formatModelSize(progress.completed)} / ${formatModelSize(progress.total)})`
      : progress.status;
    modelDownloadStatus.textContent = `Downloading ${name}: ${message}`;
  });

  try {
    await window.qwen.pullModel(name);
    await updateModels();
    const installed = models.find((model) => model.name === name);
    if (!installed) throw new Error('Ollama completed the download, but the model was not found in the installed list.');
    selectedModel = installed.name;
    modelSelect.value = selectedModel;
    saveSelectedModel();
    renderInstalledModels();
    updateSendButton();
    modelDownloadStatus.textContent = `${name} is ready and selected.`;
    modelNameInput.value = '';
  } catch (error) {
    modelDownloadStatus.textContent = `Download failed: ${error.message}`;
  } finally {
    removeProgressListener();
    downloadModelButton.disabled = false;
    modelNameInput.disabled = false;
  }
});

input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  updateSendButton();
});

input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    if (!sendButton.disabled) sendMessage(input.value);
  }
});

clearButton.addEventListener('click', async () => {
  if (history.length === 0 && selectedImages.length === 0) return;
  const imageIds = [
    ...history.flatMap((message) => message.images || []).map((image) => image.id),
    ...selectedImages.map((image) => image.id),
  ];
  history = [];
  selectedImages = [];
  saveHistory();
  renderSelectedImages();
  hideError();
  renderHistory();
  try {
    await window.qwen.deleteImages(imageIds);
  } catch (error) {
    showError(`Could not remove saved image files: ${error.message}`);
  }
});

themeButton.addEventListener('click', () => {
  const current = document.documentElement.dataset.theme;
  setTheme(current === 'dark' ? 'light' : 'dark');
});

modelSelect.addEventListener('change', () => {
  selectedModel = modelSelect.value;
  saveSelectedModel();
  renderHistory();
  updateSendButton();
});

document.getElementById('attachButton').addEventListener('click', chooseImages);
document.getElementById('imageGenerateButton').addEventListener('click', () => {
  generatedAsset = undefined;
  generatedPreview.hidden = true;
  imageDialog.showModal();
  updateGeneratorStatus();
});

document.getElementById('imageForm').addEventListener('submit', (event) => {
  event.preventDefault();
  generateLocalImage(
    document.getElementById('imagePrompt').value,
    checkpointSelect.value,
  );
});

document.getElementById('closeImageDialog').addEventListener('click', () => imageDialog.close());
document.getElementById('cancelImageDialog').addEventListener('click', () => imageDialog.close());
checkpointSelect.addEventListener('change', () => {
  updateGenerateButton();
});
document.getElementById('imagePrompt').addEventListener('input', updateGenerateButton);

document.getElementById('downloadImage').addEventListener('click', async () => {
  if (!generatedAsset) return;
  try {
    const saved = await window.qwen.saveGeneratedImage(generatedAsset);
    if (saved) generatorStatus.textContent = 'Image saved to your chosen location.';
  } catch (error) {
    generatorStatus.textContent = `Could not save the image: ${error.message}`;
  }
});

document.querySelectorAll('[data-prompt]').forEach((button) => {
  button.addEventListener('click', () => sendMessage(button.dataset.prompt));
});

try {
  const savedTheme = localStorage.getItem(THEME_KEY);
  setTheme(savedTheme === 'light' ? 'light' : 'dark');
} catch (error) {
  showError(`Could not load theme preference: ${error.message}`);
  document.documentElement.dataset.theme = 'dark';
}

renderHistory();
renderSelectedImages();
updateSendButton();
updateModels();
setInterval(updateModels, 10_000);
