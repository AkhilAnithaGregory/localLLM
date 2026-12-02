const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('qwen', {
  getModels: () => ipcRenderer.invoke('ollama:models'),
  pullModel: (name) => ipcRenderer.invoke('ollama:pull', name),
  onModelPullProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('ollama:pull-progress', listener);
    return () => ipcRenderer.removeListener('ollama:pull-progress', listener);
  },
  chat: (model, messages) => ipcRenderer.invoke('ollama:chat', { model, messages }),
  chooseImages: (remaining) => ipcRenderer.invoke('images:choose', remaining),
  getImageData: (id) => ipcRenderer.invoke('images:get-data', id),
  deleteImages: (ids) => ipcRenderer.invoke('images:delete', ids),
  getImageGeneratorStatus: () => ipcRenderer.invoke('imagegen:status'),
  generateImage: (prompt, checkpoint) => ipcRenderer.invoke('imagegen:generate', { prompt, checkpoint }),
  saveGeneratedImage: (image) => ipcRenderer.invoke('imagegen:save', image),
});
