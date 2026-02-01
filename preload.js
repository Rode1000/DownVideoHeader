const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
    analyzeUrl: (url, rawHeaders) => ipcRenderer.invoke('analyze-url', url, rawHeaders),
    startDownload: (options) => ipcRenderer.invoke('start-download', options),
    cancelDownload: () => ipcRenderer.invoke('cancel-download'),
    onDownloadProgressStatus: (callback) => ipcRenderer.on('download-progress-status', (event, data) => callback(data)),
    onDownloadError: (callback) => ipcRenderer.on('download-error', (event, msg) => callback(msg)),
    onDownloadComplete: (callback) => ipcRenderer.on('download-complete', (event) => callback())
});
