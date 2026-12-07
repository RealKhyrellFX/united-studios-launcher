
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

module.exports = function updateThenLaunch(launch) {
  let splash = null;
  let launched = false;
  let updateAvailable = false;
  let checkTimeout = null;

  const startTime = Date.now();
  const MINIMUM_SPLASH_TIME = 1800;

  // Find packaged and development assets.
  function findAsset(name) {
    const locations = [
      path.join(app.getAppPath(), name),
      path.join(__dirname, name),
      path.join(process.resourcesPath || '', 'app', name),
      path.join(process.resourcesPath || '', name)
    ];

    for (const location of locations) {
      try {
        if (
          fs.existsSync(location) &&
          fs.statSync(location).isFile()
        ) {
          console.log(`[Splash] Found ${name}: ${location}`);
          return fs.readFileSync(location).toString('base64');
        }
      } catch (error) {
        console.error(`[Splash] Asset error:`, error);
      }
    }

    console.error(`[Splash] Could not find ${name}`);
    return null;
  }

  const splashImage = findAsset('splash.png');
  const logoImage = findAsset('USX.png');

  // Splash screen HTML.
  function buildHTML() {
    return `
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">

<title>United Studios</title>

<style>
* {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #101014;
  color: white;
  font-family: Arial, sans-serif;
}

.background {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: 0;
}

.fallback {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  background: #101014;
  z-index: 1;
}

.fallback img {
  width: 120px;
  height: 120px;
  object-fit: contain;
  margin-bottom: 20px;
}

.fallback-title {
  font-size: 24px;
  font-weight: 900;
  letter-spacing: 5px;
}

.status-area {
  position: absolute;
  z-index: 5;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 65px 36px 30px;
  background: linear-gradient(
    to bottom,
    transparent,
    rgba(0,0,0,.92)
  );
}

.brand {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 3px;
  color: rgba(255,255,255,.65);
  margin-bottom: 12px;
}

.status {
  font-size: 17px;
  font-weight: 600;
  min-height: 21px;
}

.track {
  width: 100%;
  height: 3px;
  margin-top: 19px;
  background: rgba(255,255,255,.2);
  border-radius: 10px;
  overflow: hidden;
}

.progress {
  height: 100%;
  width: 35%;
  background: white;
  border-radius: 10px;
  animation: loading 1.4s ease-in-out infinite;
}

.track.downloading .progress {
  width: var(--progress, 0%);
  animation: none;
}

@keyframes loading {
  0% {
    transform: translateX(-110%);
  }

  100% {
    transform: translateX(310%);
  }
}
</style>
</head>

<body>

${splashImage ? `
<img
  class="background"
  src="data:image/png;base64,${splashImage}"
  onerror="
    this.style.display='none';
    document.getElementById('fallback').style.display='flex';
  "
>
` : ''}

<div
  class="fallback"
  id="fallback"
  style="display:${splashImage ? 'none' : 'flex'}"
>
  ${logoImage ? `
  <img src="data:image/png;base64,${logoImage}">
  ` : ''}

  <div class="fallback-title">UNITED STUDIOS</div>
</div>

<div class="status-area">
  <div class="brand">UNITED STUDIOS</div>

  <div class="status" id="status">
    Starting United Studios...
  </div>

  <div class="track" id="track">
    <div class="progress" id="progress"></div>
  </div>
</div>

</body>
</html>`;
  }

  // Update the visible status.
  function setStatus(message, percent = null) {
    if (!splash || splash.isDestroyed()) return;

    const safeMessage = JSON.stringify(message);
    const safePercent = percent === null
      ? null
      : Math.max(0, Math.min(100, Number(percent) || 0));

    const script = `
      (() => {
        const status = document.getElementById('status');
        const track = document.getElementById('track');
        const progress = document.getElementById('progress');

        if (status) {
          status.textContent = ${safeMessage};
        }

        if (${safePercent === null ? 'null' : safePercent} === null) {
          track.classList.remove('downloading');
        } else {
          track.classList.add('downloading');
          progress.style.setProperty(
            '--progress',
            '${safePercent ?? 0}%'
          );
        }
      })();
    `;

    splash.webContents.executeJavaScript(script).catch(() => {});
  }

  // Display the splash window.
  function createSplash() {
    splash = new BrowserWindow({
      width: 960,
      height: 540,
      center: true,
      frame: false,
      resizable: false,
      movable: true,
      show: false,
      backgroundColor: '#101014',
      autoHideMenuBar: true,

      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    splash.on('closed', () => {
      splash = null;
    });

    splash.webContents.once('did-finish-load', () => {
      console.log('[Splash] HTML loaded.');

      if (splash && !splash.isDestroyed()) {
        splash.show();
        splash.focus();
      }
    });

    splash.webContents.on(
      'did-fail-load',
      (event, code, description) => {
        console.error(
          '[Splash] Failed to load:',
          code,
          description
        );

        if (splash && !splash.isDestroyed()) {
          splash.show();
        }
      }
    );

    // Save HTML as a real file instead of using a huge data URL.
    try {
      const htmlPath = path.join(
        app.getPath('temp'),
        'united-studios-splash.html'
      );

      fs.writeFileSync(htmlPath, buildHTML(), 'utf8');

      splash.loadFile(htmlPath).catch(error => {
        console.error('[Splash] loadFile error:', error);

        if (splash && !splash.isDestroyed()) {
          splash.show();
        }
      });
    } catch (error) {
      console.error('[Splash] HTML creation error:', error);

      if (splash && !splash.isDestroyed()) {
        splash.show();
      }
    }

    // Never leave the window hidden indefinitely.
    setTimeout(() => {
      if (splash && !splash.isDestroyed()) {
        splash.show();
      }
    }, 3000);
  }

  function clearCheckTimeout() {
    if (checkTimeout) {
      clearTimeout(checkTimeout);
      checkTimeout = null;
    }
  }

  // Close splash and launch the actual application.
  function launchApplication() {
    if (launched) return;

    launched = true;
    clearCheckTimeout();

    const elapsed = Date.now() - startTime;
    const remaining = Math.max(
      0,
      MINIMUM_SPLASH_TIME - elapsed
    );

    setStatus('Starting United Studios...');

    setTimeout(() => {
      if (splash && !splash.isDestroyed()) {
        splash.close();
      }

      console.log('[Launcher] Opening main application.');

      launch();
    }, remaining);
  }

  // Install a downloaded update.
  function installUpdate() {
    if (launched) return;

    launched = true;
    clearCheckTimeout();

    setStatus('Update installed. Restarting United Studios...');

    setTimeout(() => {
      try {
        if (splash && !splash.isDestroyed()) {
          splash.close();
        }

        const { autoUpdater } = require('electron-updater');

        autoUpdater.quitAndInstall(true, true);
      } catch (error) {
        console.error('[Updater] Installation failed:', error);
        app.quit();
      }
    }, 1200);
  }

  // Start splash first.
  createSplash();

  if (!app.isPackaged) {
    setStatus('Development mode. Starting launcher...');
    launchApplication();
    return;
  }

  let autoUpdater;

  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch (error) {
    console.error('[Updater] Could not load:', error);

    setStatus('Updater unavailable. Starting launcher...');
    launchApplication();
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => {
    console.log('[Updater] Checking for updates...');
    setStatus('Checking for updates...');
  });

  autoUpdater.on('update-available', info => {
    updateAvailable = true;
    clearCheckTimeout();

    console.log('[Updater] Update available:', info.version);

    setStatus(`Version ${info.version} found. Downloading...`);
  });

  autoUpdater.on('update-not-available', info => {
    console.log('[Updater] Up to date:', info.version);

    if (updateAvailable) return;

    setStatus('You are up to date. Starting launcher...');
    launchApplication();
  });

  autoUpdater.on('download-progress', progress => {
    const percent = Math.round(progress.percent || 0);

    console.log(`[Updater] Download progress: ${percent}%`);

    setStatus(`Downloading update... ${percent}%`, percent);
  });

  autoUpdater.on('update-downloaded', info => {
    console.log('[Updater] Update downloaded:', info.version);
    installUpdate();
  });

  autoUpdater.on('error', error => {
    console.error('[Updater] Error:', error);

    setStatus('Update unavailable. Starting installed version...');
    launchApplication();
  });

  setStatus('Checking for updates...');

  // Timeout only the update check, not an active download.
  checkTimeout = setTimeout(() => {
    if (!updateAvailable && !launched) {
      console.error('[Updater] Update check timed out.');

      setStatus('Update check timed out. Starting launcher...');
      launchApplication();
    }
  }, 20000);

  try {
    autoUpdater.checkForUpdates().catch(error => {
      console.error('[Updater] Check failed:', error);

      setStatus('Unable to check for updates. Starting launcher...');
      launchApplication();
    });
  } catch (error) {
    console.error('[Updater] Startup error:', error);

    setStatus('Updater error. Starting launcher...');
    launchApplication();
  }
};
