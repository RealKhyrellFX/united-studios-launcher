
const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  dialog
} = require('electron');

const http = require('http');
const fs = require('fs');
const path = require('path');

const updateThenLaunch = require('./updater');

const PORT = 3000;
const HOME = `http://localhost:${PORT}/`;

let win;
let sessionToken = null;

function trustedSender(event) {
  try {
    const frame = event.senderFrame;
    if (!frame) return false;

    const actual = new URL(frame.url);
    const expected = new URL(HOME);

    return (
      actual.origin === expected.origin &&
      actual.pathname === '/' &&
      !actual.username &&
      !actual.password
    );
  } catch {
    return false;
  }
}

const server = http.createServer((req, res) => {
  let url;

  try {
    url = new URL(req.url, HOME);
  } catch {
    res.writeHead(400);
    return res.end('Bad request.');
  }

  const logo = path.join(__dirname, 'USX.png');

  if (url.pathname === '/USX.png' && fs.existsSync(logo)) {
    res.writeHead(200, { 'Content-Type': 'image/png' });
    return res.end(fs.readFileSync(logo));
  }

  if (url.pathname !== '/') {
    res.writeHead(404);
    return res.end();
  }

  const fromBrowser = !(
    req.headers['user-agent'] || ''
  ).includes('Electron');

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8'
  });

  if (fromBrowser) {
    if (url.searchParams.has('code') && win && !win.isDestroyed()) {
      win.loadURL(HOME + url.search);
      win.show();
      win.focus();

      return res.end(
        '<h2>Return to the United Studios app. You can close this tab.</h2>'
      );
    }

    return res.end(
      '<h2>Sign-in did not finish. Go back to the app and try again.</h2>'
    );
  }

  res.end(fs.readFileSync(path.join(__dirname, 'app.html')));
});

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: '#101014',
    icon: path.join(__dirname, 'USL.png'),

    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) {
      shell.openExternal(url);
    }

    return { action: 'deny' };
  });

  win.webContents.on('did-finish-load', async () => {
    if (!win || win.isDestroyed()) return;

    try {
      const version = app.getVersion();

      await win.webContents.executeJavaScript(`
        (() => {
          const sidebar = document.querySelector('.sidebar');
          if (!sidebar) return;

          const existing = document.getElementById('us-app-version');
          if (existing) existing.remove();

          const label = document.createElement('div');
          label.id = 'us-app-version';
          label.textContent = 'United Studios v${version}';

          Object.assign(label.style, {
            position: 'absolute',
            bottom: '14px',
            left: '18px',
            right: '18px',
            color: '#777780',
            fontSize: '11px',
            fontWeight: '600',
            letterSpacing: '0.3px',
            pointerEvents: 'none',
            zIndex: '10'
          });

          if (getComputedStyle(sidebar).position === 'static') {
            sidebar.style.position = 'relative';
          }

          sidebar.appendChild(label);
        })();
      `);
    } catch (error) {
      console.error('[United Studios] Version display error:', error);
    }
  });

  win.on('closed', () => {
    win = null;
    sessionToken = null;
  });

  win.loadURL(HOME);
}

ipcMain.handle('app-version', event => {
  if (!trustedSender(event)) {
    throw new Error('Untrusted version request.');
  }

  return app.getVersion();
});

ipcMain.on('auth-session', (event, token) => {
  if (!trustedSender(event)) return;

  if (
    token !== null &&
    (
      typeof token !== 'string' ||
      token.length < 20 ||
      token.length > 10000
    )
  ) {
    sessionToken = null;
    return;
  }

  sessionToken = token;
});

ipcMain.on('window', (event, action) => {
  if (!trustedSender(event) || !win || win.isDestroyed()) return;

  if (action === 'min') win.minimize();

  if (action === 'max') {
    win.isMaximized() ? win.unmaximize() : win.maximize();
  }

  if (action === 'close') win.close();
});

require('./games')(
  () => win,
  HOME,
  () => sessionToken
);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    server.on('error', () => {
      dialog.showErrorBox(
        'United Studios',
        `Port ${PORT} is being used by another program. Close it and try again.`
      );

      app.quit();
    });

    server.listen(PORT, 'localhost', () => {
      updateThenLaunch(createWindow);
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
