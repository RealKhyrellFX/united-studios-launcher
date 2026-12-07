
const { app, ipcMain, net, shell } = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const SUPABASE_URL = 'https://gwzdyqyedcklaztvmpfn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_HFZmduJaxNJu3UuiwcZ2vQ_-JNqQa6P';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/i;

module.exports = function games(getWindow, home, getSession) {
  const busy = new Set();

  function trustedSender(event) {
    try {
      if (!event.senderFrame) return false;

      const actual = new URL(event.senderFrame.url);
      const expected = new URL(home);

      return (
        actual.origin === expected.origin &&
        actual.pathname === '/'
      );
    } catch {
      return false;
    }
  }

  function check(event, game) {
    if (!trustedSender(event)) {
      throw new Error('Not allowed.');
    }

    if (
      !game ||
      !UUID.test(String(game.id || '')) ||
      !SHA256.test(String(game.sha256 || ''))
    ) {
      throw new Error('This game has invalid details.');
    }
  }

  function checkDelete(event, game) {
    if (!trustedSender(event)) {
      throw new Error('Not allowed.');
    }

    if (!game || !UUID.test(String(game.id || ''))) {
      throw new Error('This game has invalid details.');
    }
  }

  function gameFolderFor(id) {
    return path.join(app.getPath('userData'), 'games', id);
  }

  function fileFor(id) {
    return path.join(gameFolderFor(id), 'game.exe');
  }

  async function hashOf(file) {
    const hash = crypto.createHash('sha256');

    for await (const chunk of fs.createReadStream(file)) {
      hash.update(chunk);
    }

    return hash.digest('hex');
  }

  async function state(game) {
    const file = fileFor(game.id);

    if (!fs.existsSync(file)) {
      return 'missing';
    }

    return (await hashOf(file)) === game.sha256
      ? 'ready'
      : 'stale';
  }

  async function readJson(response) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  function hasActiveBan(data) {
    if (data === null || data === undefined || data === false) {
      return false;
    }

    if (Array.isArray(data)) {
      return data.length > 0;
    }

    if (typeof data === 'object') {
      if (data.banned === false || data.active === false) {
        return false;
      }

      return Object.keys(data).length > 0;
    }

    return Boolean(data);
  }

  async function verifyAccess() {
    const token = getSession();

    if (!token || typeof token !== 'string') {
      throw new Error('Sign in before installing or launching games.');
    }

    const headers = {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    };

    // Check the signed-in account's active ban.
    const accountResponse = await net.fetch(
      `${SUPABASE_URL}/rest/v1/rpc/my_ban`,
      {
        method: 'POST',
        headers,
        body: '{}'
      }
    );

    const accountData = await readJson(accountResponse);

    if (!accountResponse.ok) {
      throw new Error(
        'Could not verify your account. Please try again.'
      );
    }

    if (hasActiveBan(accountData)) {
      throw new Error(
        'Your United Studios account is currently restricted from launching games.'
      );
    }

    // Check the existing IP restriction system as well.
    const gateResponse = await net.fetch(
      `${SUPABASE_URL}/functions/v1/check-access`,
      {
        method: 'POST',
        headers,
        body: '{}'
      }
    );

    const gateData = await readJson(gateResponse);

    if (!gateResponse.ok || !gateData) {
      throw new Error(
        'Access verification is temporarily unavailable. Please try again.'
      );
    }

    if (hasActiveBan(gateData.ban)) {
      throw new Error(
        'Access to United Studios games is currently restricted.'
      );
    }

    return true;
  }

  function validDownloadUrl(value) {
    try {
      const url = new URL(value);

      return (
        url.protocol === 'https:' &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }

  ipcMain.handle('game-state', (event, game) => {
    check(event, game);
    return state(game);
  });

  ipcMain.handle('game-install', async (event, game) => {
    check(event, game);

    if (!validDownloadUrl(game.url)) {
      throw new Error('The download link must be a valid HTTPS URL.');
    }

    if (busy.has(game.id)) {
      throw new Error('Already downloading this game.');
    }

    busy.add(game.id);

    const file = fileFor(game.id);
    const part = file + '.part';

    try {
      await verifyAccess();

      fs.mkdirSync(path.dirname(file), { recursive: true });

      const response = await net.fetch(game.url);

      if (!response.ok || !response.body) {
        throw new Error(`Download failed (${response.status}).`);
      }

      if (response.url && !validDownloadUrl(response.url)) {
        throw new Error('The download redirected to an invalid URL.');
      }

      const total = Number(
        response.headers.get('content-length')
      ) || 0;

      const hash = crypto.createHash('sha256');

      let received = 0;
      let lastPercent = -1;

      const count = new Transform({
        transform(chunk, _encoding, done) {
          hash.update(chunk);
          received += chunk.length;

          const percent = total
            ? Math.floor(received * 100 / total)
            : 0;

          const window = getWindow();

          if (
            percent !== lastPercent &&
            window &&
            !window.isDestroyed()
          ) {
            window.webContents.send('game-progress', {
              id: game.id,
              percent
            });
          }

          lastPercent = percent;
          done(null, chunk);
        }
      });

      await pipeline(
        Readable.fromWeb(response.body),
        count,
        fs.createWriteStream(part)
      );

      if (hash.digest('hex').toLowerCase() !== game.sha256.toLowerCase()) {
        throw new Error(
          'The downloaded file does not match the original. The download was rejected.'
        );
      }

      fs.renameSync(part, file);
    } finally {
      fs.rmSync(part, { force: true });
      busy.delete(game.id);
    }
  });

  ipcMain.handle('game-play', async (event, game) => {
    check(event, game);

    // This check happens in Electron's main process,
    // immediately before the executable is opened.
    await verifyAccess();

    if ((await state(game)) !== 'ready') {
      throw new Error('The game file has changed. Update it first.');
    }

    const problem = await shell.openPath(fileFor(game.id));

    if (problem) {
      throw new Error(problem);
    }
  });

  ipcMain.handle('game-delete', async (event, game) => {
    checkDelete(event, game);

    if (busy.has(game.id)) {
      throw new Error(
        'Wait for the download to finish before deleting this game.'
      );
    }

    await fs.promises.rm(gameFolderFor(game.id), {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 100
    });

    return true;
  });
};
