
const { ipcRenderer, contextBridge } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  setSession: token => {
    ipcRenderer.send(
      'auth-session',
      typeof token === 'string' ? token : null
    );
  },

  getVersion: () => ipcRenderer.invoke('app-version'),

  state: game => ipcRenderer.invoke('game-state', game),
  install: game => ipcRenderer.invoke('game-install', game),
  play: game => ipcRenderer.invoke('game-play', game),
  deleteGame: game => ipcRenderer.invoke('game-delete', game),

  onProgress: callback => {
    if (typeof callback !== 'function') return () => {};

    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('game-progress', listener);

    return () => ipcRenderer.removeListener('game-progress', listener);
  }
});

window.addEventListener('DOMContentLoaded', () => {
  const bar = document.querySelector('.titlebar');
  if (!bar) return;

  bar.style.webkitAppRegion = 'drag';

  [...bar.children].forEach((button, index) => {
    button.style.webkitAppRegion = 'no-drag';
    button.style.cursor = 'pointer';

    button.onclick = () => {
      ipcRenderer.send('window', ['min', 'max', 'close'][index]);
    };
  });
});
