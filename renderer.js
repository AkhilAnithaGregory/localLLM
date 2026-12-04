const HISTORY_KEY = 'qwen-chat-history';
const CONVERSATIONS_KEY = 'qwen-chat-conversations';
const ACTIVE_CONVERSATION_KEY = 'qwen-active-conversation';
const THEME_KEY = 'qwen-chat-theme';
const MODEL_KEY = 'qwen-selected-model';
const MAX_IMAGES = 4;
const MARKDOWN_TAGS = [
  'a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'li', 'ol', 'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead',
  'tr', 'ul',
];
const MARKDOWN_ATTRIBUTES = ['align', 'colspan', 'href', 'rowspan', 'title'];
const chat = document.getElementById('chat');
const messageList = document.getElementById('messageList');
const welcome = document.getElementById('welcome');
const input = document.getElementById('userInput');
const sendButton = document.getElementById('sendButton');
const clearButton = document.getElementById('clearButton');
const errorBanner = document.getElementById('errorBanner');
const themeButton = document.getElementById('themeButton');
const workspace = document.getElementById('workspace');
const conversationSidebar = document.getElementById('conversationSidebar');
const sidebarToggle = document.getElementById('sidebarToggle');
const sidebarBackdrop = document.getElementById('sidebarBackdrop');
const conversationList = document.getElementById('conversationList');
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

let conversations = readConversations();
let activeConversationId = readSetting(ACTIVE_CONVERSATION_KEY);
if (!conversations.some((conversation) => conversation.id === activeConversationId)) {
  activeConversationId = conversations[0]?.id || '';
}
let history = conversations.find((conversation) => conversation.id === activeConversationId)?.messages || [];
let selectedImages = conversations.find((conversation) => conversation.id === activeConversationId)?.draftImages || [];
let models = [];
let selectedModel = readSetting(MODEL_KEY);
let sending = false;
let loadingModels = false;
let modelsUpdatePromise;
let generatedAsset;
const imageDataCache = new Map();
input.value = conversations.find((conversation) => conversation.id === activeConversationId)?.draftText || '';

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
    return normalizeMessages(parsed);
  } catch (error) {
    showError(`Could not load saved chat history: ${error.message}`);
    return [];
  }
}

function normalizeImages(images) {
  return Array.isArray(images)
    ? images.filter((image) =>
      image &&
      typeof image.id === 'string' &&
      typeof image.name === 'string' &&
      ['image/png', 'image/jpeg', 'image/webp'].includes(image.mimeType),
    )
    : [];
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.filter((message) =>
    message &&
    (message.role === 'user' || message.role === 'assistant') &&
    typeof message.content === 'string' &&
    typeof message.createdAt === 'string',
  ).map((message) => ({
    ...message,
    images: normalizeImages(message.images),
  }));
}

function formatConversationTitle(content) {
  const title = content.replace(/\s+/g, ' ').trim();
  return title.length > 38 ? `${title.slice(0, 37)}…` : title || 'New chat';
}

function readConversations() {
  try {
    const stored = localStorage.getItem(CONVERSATIONS_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (!Array.isArray(parsed)) throw new Error('Saved conversations are not in a valid format.');
      return parsed.filter((conversation) =>
        conversation &&
        typeof conversation.id === 'string' &&
        conversation.id.length > 0,
      ).map((conversation) => ({
        id: conversation.id,
        title: typeof conversation.title === 'string' ? conversation.title : 'New chat',
        createdAt: typeof conversation.createdAt === 'string' ? conversation.createdAt : new Date().toISOString(),
        updatedAt: typeof conversation.updatedAt === 'string' ? conversation.updatedAt : new Date().toISOString(),
        messages: normalizeMessages(conversation.messages),
        draftText: typeof conversation.draftText === 'string' ? conversation.draftText : '',
        draftImages: normalizeImages(conversation.draftImages).slice(0, MAX_IMAGES),
      }));
    }

    const legacyHistory = readHistory();
    if (legacyHistory.length === 0) return [];
    const firstUserMessage = legacyHistory.find((message) => message.role === 'user');
    return [{
      id: crypto.randomUUID(),
      title: formatConversationTitle(firstUserMessage?.content || ''),
      createdAt: legacyHistory[0].createdAt,
      updatedAt: legacyHistory.at(-1).createdAt,
      messages: legacyHistory,
      draftText: '',
      draftImages: [],
    }];
  } catch (error) {
    showError(`Could not load saved conversations: ${error.message}`);
    return [];
  }
}

function getActiveConversation() {
  return conversations.find((conversation) => conversation.id === activeConversationId);
}

function saveConversations() {
  try {
    localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
    if (activeConversationId) {
      localStorage.setItem(ACTIVE_CONVERSATION_KEY, activeConversationId);
    } else {
      localStorage.removeItem(ACTIVE_CONVERSATION_KEY);
    }
  } catch (error) {
    showError(`Could not save conversations: ${error.message}`);
  }
}

function saveHistory() {
  const conversation = getActiveConversation();
  if (!conversation) return;
  conversation.messages = history;
  conversation.updatedAt = new Date().toISOString();
  const firstUserMessage = history.find((message) => message.role === 'user');
  if (firstUserMessage && (!conversation.title || conversation.title === 'New chat')) {
    conversation.title = formatConversationTitle(firstUserMessage.content);
  } else if (!firstUserMessage) {
    conversation.title = 'New chat';
  }
  saveConversations();
  renderConversationList();
}

function saveActiveDraft() {
  const conversation = getActiveConversation();
  if (!conversation) return;
  conversation.draftText = input.value;
  conversation.draftImages = selectedImages;
  saveConversations();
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
        saveActiveDraft();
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

  history.forEach((message, index) => {
    const row = document.createElement('article');
    row.className = `message ${message.role}`;

    const meta = document.createElement('div');
    meta.className = 'message-meta';
    if (message.role === 'assistant') {
      const avatar = document.createElement('span');
      avatar.className = 'avatar';
      avatar.textContent = 'O';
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
    if (message.role === 'assistant' && message.content) {
      const html = window.marked.parse(message.content);
      content.innerHTML = window.DOMPurify.sanitize(html, {
        ALLOWED_TAGS: MARKDOWN_TAGS,
        ALLOWED_ATTR: MARKDOWN_ATTRIBUTES,
      });
    } else if (message.content) {
      content.textContent = message.content;
    }
    row.append(meta, content);
    if (message.images?.length) {
      const previews = document.createElement('div');
      previews.className = 'message-images';
      appendImagePreviews(previews, message.images);
      row.append(previews);
    }

    const actions = document.createElement('div');
    actions.className = 'message-actions';
    const copyButton = document.createElement('button');
    copyButton.className = 'message-action';
    copyButton.type = 'button';
    copyButton.title = 'Copy message';
    copyButton.setAttribute('aria-label', 'Copy message');
    copyButton.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7" y="6" width="10" height="12" rx="2"></rect><path d="M13 6V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2"></path></svg>';
    copyButton.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(message.content);
        copyButton.title = 'Copied';
        copyButton.setAttribute('aria-label', 'Copied');
        setTimeout(() => {
          copyButton.title = 'Copy message';
          copyButton.setAttribute('aria-label', 'Copy message');
        }, 1200);
      } catch (error) {
        showError(`Could not copy message: ${error.message}`);
      }
    });
    actions.append(copyButton);

    if (message.role === 'user') {
      const editButton = document.createElement('button');
      editButton.className = 'message-action message-edit-action';
      editButton.type = 'button';
      editButton.title = 'Edit message and regenerate response';
      editButton.setAttribute('aria-label', 'Edit message and regenerate response');
      editButton.disabled = sending;
      editButton.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 4 4 4M3 17l4-.8L16.6 6.6a2.1 2.1 0 0 0-3-3L4 13.2 3 17Z"></path></svg>';
      editButton.addEventListener('click', () => startEditingMessage(index, message));
      actions.append(editButton);
    }

    row.append(actions);
    messageList.append(row);
  });

  chat.scrollTop = history.length > 0 ? chat.scrollHeight : 0;
}

function renderConversationList() {
  conversationList.replaceChildren();
  const sortedConversations = [...conversations].sort((first, second) =>
    second.updatedAt.localeCompare(first.updatedAt),
  );

  for (const conversation of sortedConversations) {
    const entry = document.createElement('div');
    entry.className = 'conversation-entry';
    const selectButton = document.createElement('button');
    selectButton.className = 'conversation-select';
    selectButton.type = 'button';
    selectButton.textContent = conversation.title || 'New chat';
    selectButton.title = conversation.title || 'New chat';
    selectButton.setAttribute('aria-current', conversation.id === activeConversationId ? 'page' : 'false');
    selectButton.addEventListener('click', () => activateConversation(conversation.id));

    const deleteButton = document.createElement('button');
    deleteButton.className = 'conversation-delete';
    deleteButton.type = 'button';
    deleteButton.textContent = '×';
    deleteButton.title = 'Delete conversation';
    deleteButton.setAttribute('aria-label', `Delete ${conversation.title || 'New chat'}`);
    deleteButton.addEventListener('click', () => deleteConversation(conversation.id));
    entry.append(selectButton, deleteButton);
    conversationList.append(entry);
  }
}

function updateSidebarState() {
  const isMobile = window.matchMedia('(max-width: 700px)').matches;
  const isOpen = isMobile
    ? workspace.classList.contains('sidebar-open')
    : !workspace.classList.contains('sidebar-collapsed');
  conversationSidebar.inert = !isOpen;
  conversationSidebar.setAttribute('aria-hidden', String(!isOpen));
  sidebarToggle.setAttribute('aria-expanded', String(isOpen));
  sidebarBackdrop.hidden = !isMobile || !isOpen;
}

function canScrollVertically(element, deltaY) {
  return deltaY < 0
    ? element.scrollTop > 0
    : element.scrollTop + element.clientHeight < element.scrollHeight - 1;
}

function closeMobileSidebar() {
  if (!window.matchMedia('(max-width: 700px)').matches) return;
  workspace.classList.remove('sidebar-open');
  updateSidebarState();
}

function activateConversation(id) {
  if (sending || id === activeConversationId) {
    closeMobileSidebar();
    return;
  }
  const conversation = conversations.find((entry) => entry.id === id);
  if (!conversation) return;

  saveActiveDraft();
  activeConversationId = id;
  history = conversation.messages;
  selectedImages = conversation.draftImages;
  input.value = conversation.draftText;
  input.style.height = 'auto';
  renderSelectedImages();
  renderHistory();
  renderConversationList();
  hideError();
  updateSendButton();
  saveConversations();
  closeMobileSidebar();
}

function createConversation() {
  if (sending) return;
  const hadActiveConversation = Boolean(getActiveConversation());
  if (hadActiveConversation) saveActiveDraft();

  const conversation = {
    id: crypto.randomUUID(),
    title: 'New chat',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: [],
    draftText: hadActiveConversation ? '' : input.value,
    draftImages: hadActiveConversation ? [] : selectedImages,
  };
  conversations.unshift(conversation);
  activeConversationId = conversation.id;
  history = conversation.messages;
  selectedImages = conversation.draftImages;
  input.value = conversation.draftText;
  input.style.height = 'auto';
  saveConversations();
  renderConversationList();
  renderHistory();
  renderSelectedImages();
  hideError();
  updateSendButton();
  closeMobileSidebar();
  input.focus();
}

async function deleteConversation(id) {
  if (sending) return;
  const conversation = conversations.find((entry) => entry.id === id);
  if (!conversation) return;
  if (!window.confirm(`Delete "${conversation.title || 'New chat'}"? This cannot be undone.`)) return;
  if (id === activeConversationId) saveActiveDraft();

  conversations = conversations.filter((entry) => entry.id !== id);
  if (id === activeConversationId) {
    activeConversationId = conversations[0]?.id || '';
    const nextConversation = getActiveConversation();
    history = nextConversation?.messages || [];
    selectedImages = nextConversation?.draftImages || [];
    input.value = nextConversation?.draftText || '';
    input.style.height = 'auto';
    renderHistory();
    renderSelectedImages();
    updateSendButton();
  }
  saveConversations();
  renderConversationList();

  const imageIds = [
    ...conversation.messages.flatMap((message) => message.images || []).map((image) => image.id),
    ...conversation.draftImages.map((image) => image.id),
  ];
  try {
    await window.qwen.deleteImages(imageIds);
  } catch (error) {
    showError(`Could not remove images from the deleted conversation: ${error.message}`);
  }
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

function startEditingMessage(index, message) {
  if (sending) return;
  hideError();

  const row = messageList.children[index];
  const content = row?.querySelector('.message-content');
  if (!content) return;

  const editor = document.createElement('textarea');
  editor.className = 'message-edit-input';
  editor.value = message.content;
  editor.setAttribute('aria-label', 'Edit your message');
  editor.rows = Math.min(8, Math.max(3, message.content.split('\n').length));

  const controls = document.createElement('div');
  controls.className = 'message-edit-actions';
  const cancelButton = document.createElement('button');
  cancelButton.className = 'clear-button';
  cancelButton.type = 'button';
  cancelButton.textContent = 'Cancel';
  cancelButton.addEventListener('click', renderHistory);

  const saveButton = document.createElement('button');
  saveButton.className = 'send-button';
  saveButton.type = 'button';
  saveButton.textContent = 'Save & regenerate';
  saveButton.addEventListener('click', () => {
    void saveEditedMessage(index, editor.value);
  });

  controls.append(cancelButton, saveButton);
  content.replaceChildren(editor, controls);
  editor.focus();
  editor.setSelectionRange(editor.value.length, editor.value.length);
}

async function saveEditedMessage(index, updatedText) {
  if (sending) return;
  const message = history[index];
  if (!message || message.role !== 'user') return;
  if (!selectedModel) {
    showError('Select an installed model before regenerating a response.');
    return;
  }

  const content = updatedText.trim();
  if (!content && !message.images?.length) {
    showError('A message cannot be empty.');
    return;
  }

  const removedMessages = history.slice(index + 1);
  const removedImageIds = removedMessages.flatMap((entry) => entry.images || []).map((image) => image.id);
  history = history.slice(0, index + 1);
  message.content = content || 'Please describe the attached image.';
  message.createdAt = new Date().toISOString();
  if (!history.slice(0, index).some((entry) => entry.role === 'user')) {
    const conversation = getActiveConversation();
    if (conversation) conversation.title = formatConversationTitle(message.content);
  }
  saveHistory();
  renderHistory();
  hideError();

  await requestAssistantResponse(selectedModel, index);
  if (removedImageIds.length > 0) {
    try {
      await window.qwen.deleteImages(removedImageIds);
    } catch (error) {
      showError(`Could not remove images from the replaced conversation: ${error.message}`);
    }
  }
}

async function requestAssistantResponse(modelForRequest, editedMessageIndex) {
  if (sending) return;
  sending = true;
  updateSendButton();
  messageList.querySelectorAll('.message-edit-action').forEach((button) => {
    button.disabled = true;
  });

  const typing = document.createElement('article');
  typing.className = 'message assistant';
  typing.setAttribute('aria-label', `${modelForRequest} is thinking`);
  const bubble = document.createElement('div');
  bubble.className = 'message-content typing-indicator';
  bubble.innerHTML = '<span></span><span></span><span></span>';
  typing.append(bubble);
  messageList.append(typing);
  chat.scrollTop = chat.scrollHeight;

  let hasImageInput = false;
  try {
    const contextStart = editedMessageIndex === undefined
      ? Math.max(0, history.length - 100)
      : Math.max(0, editedMessageIndex - 99);
    const context = history.slice(contextStart, contextStart + 100);
    const imageMessages = new Set(
      context.filter((message) => message.role === 'user' && message.images?.length).slice(-2),
    );
    hasImageInput = imageMessages.size > 0;
    const latestMessageHasImages = Boolean(context.at(-1)?.images?.length);
    const messages = await Promise.all(context.map(async (message) => ({
      role: message.role,
      content: message.content,
      ...(imageMessages.has(message) && {
        images: await Promise.all(message.images.map(async (asset) => (await getImageData(asset)).base64)),
      }),
    })));
    let response;
    try {
      response = await window.qwen.chat(modelForRequest, messages);
    } catch (error) {
      const errorMessage = error.message || '';
      const unsupportedImages = /multimodal data provided|does not support multimodal/i.test(errorMessage);
      if (!hasImageInput || latestMessageHasImages || !unsupportedImages) throw error;

      const textOnlyMessages = messages.map(({ role, content }) => ({ role, content }));
      response = await window.qwen.chat(modelForRequest, textOnlyMessages);
    }
    history.push({
      role: 'assistant',
      model: modelForRequest,
      content: response,
      images: [],
      createdAt: new Date().toISOString(),
    });
    saveHistory();
  } catch (error) {
    const message = error.message || 'The request to Ollama failed.';
    if (hasImageInput && /multimodal data provided|does not support multimodal/i.test(message)) {
      showError(
        `The selected model (${modelForRequest}) does not support images. Switch to a vision-capable model such as gemma3:4b, then edit this prompt to regenerate it.`,
      );
    } else {
      showError(message);
    }
  } finally {
    sending = false;
    updateSendButton();
    renderHistory();
    input.focus();
  }
}

async function sendMessage(text) {
  const content = text.trim();
  if ((!content && selectedImages.length === 0) || sending || !selectedModel) return;
  if (!getActiveConversation()) createConversation();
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
  saveActiveDraft();
  await requestAssistantResponse(modelForRequest);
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
    saveActiveDraft();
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

sidebarToggle.addEventListener('click', () => {
  if (window.matchMedia('(max-width: 700px)').matches) {
    workspace.classList.toggle('sidebar-open');
  } else {
    workspace.classList.toggle('sidebar-collapsed');
  }
  updateSidebarState();
});

workspace.addEventListener('wheel', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target || target.closest('.chat')) return;

  const conversationListElement = target.closest('.conversation-list');
  if (conversationListElement && canScrollVertically(conversationListElement, event.deltaY)) return;
  chat.scrollTop += event.deltaY;
}, { passive: true });

let touchScrollY = null;
let touchConversationList = null;
workspace.addEventListener('touchstart', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const touch = event.touches[0];
  if (!target || !touch || target.closest('.chat')) {
    touchScrollY = null;
    touchConversationList = null;
    return;
  }
  touchScrollY = touch.clientY;
  touchConversationList = target.closest('.conversation-list');
}, { passive: true });

workspace.addEventListener('touchmove', (event) => {
  const touch = event.touches[0];
  if (touchScrollY === null || !touch) return;
  const deltaY = touchScrollY - touch.clientY;
  touchScrollY = touch.clientY;
  if (touchConversationList && canScrollVertically(touchConversationList, deltaY)) return;
  chat.scrollTop += deltaY;
}, { passive: true });

workspace.addEventListener('touchend', () => {
  touchScrollY = null;
  touchConversationList = null;
}, { passive: true });
workspace.addEventListener('touchcancel', () => {
  touchScrollY = null;
  touchConversationList = null;
}, { passive: true });

sidebarBackdrop.addEventListener('click', closeMobileSidebar);
document.getElementById('newConversationButton').addEventListener('click', createConversation);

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
  saveActiveDraft();
  updateSendButton();
});

input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    if (!sendButton.disabled) sendMessage(input.value);
  }
});

clearButton.addEventListener('click', async () => {
  if (sending || (history.length === 0 && selectedImages.length === 0)) return;
  const imageIds = [
    ...history.flatMap((message) => message.images || []).map((image) => image.id),
    ...selectedImages.map((image) => image.id),
  ];
  history = [];
  selectedImages = [];
  saveHistory();
  saveActiveDraft();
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

window.addEventListener('resize', updateSidebarState);

try {
  const savedTheme = localStorage.getItem(THEME_KEY);
  setTheme(savedTheme === 'light' ? 'light' : 'dark');
} catch (error) {
  showError(`Could not load theme preference: ${error.message}`);
  document.documentElement.dataset.theme = 'dark';
}

renderHistory();
renderSelectedImages();
renderConversationList();
saveConversations();
updateSidebarState();
updateSendButton();
updateModels();
setInterval(updateModels, 10_000);
