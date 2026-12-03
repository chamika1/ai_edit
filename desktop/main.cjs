const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, shell } = require('electron');
const { spawn } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { readFile, writeFile, rename, mkdir, rm, stat } = require('node:fs/promises');
const { createWriteStream, existsSync } = require('node:fs');
const { join, delimiter, dirname, extname, isAbsolute } = require('node:path');
const { createInterface } = require('node:readline');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');

const port = process.env.DESKTOP_PORT || '32143';
const origin = `http://127.0.0.1:${port}`;
const token = randomBytes(32).toString('hex');
let server;
let mainWindow;
let settingsWindow;
let saved = Promise.resolve();
let pendingExport;

function exportFolderFile() { return join(app.getPath('userData'), 'export-folder.json'); }

async function getExportFolder() {
  try {
    const folder = JSON.parse(await readFile(exportFolderFile(), 'utf8'));
    if (typeof folder === 'string' && isAbsolute(folder) && (await stat(folder)).isDirectory()) return folder;
  } catch { /* Use Downloads when a saved folder is unavailable. */ }
  return app.getPath('downloads');
}

async function rememberExportFolder(folder) {
  await mkdir(app.getPath('userData'), { recursive: true });
  await writeFile(exportFolderFile(), JSON.stringify(folder), { mode: 0o600 });
  return folder;
}

function encryptedStorage() {
  return safeStorage.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
}

function profileFile() { return join(app.getPath('userData'), 'providers.bin'); }

async function providerSettings() {
  if (!encryptedStorage()) return {};
  try { return JSON.parse(safeStorage.decryptString(await readFile(profileFile()))); }
  catch { return {}; }
}

async function startServer() {
  const settings = await providerSettings();
  const workspace = app.getAppPath();
  const userData = app.getPath('userData');
  const tools = [settings.mediaTools, process.env.PATH];
  const python = process.platform === 'win32' ? join(userData, 'worker', 'Scripts', 'python.exe') : join(userData, 'worker', 'bin', 'python');
  if (existsSync(python)) tools.unshift(dirname(python));
  const env = {
    ...process.env, ELECTRON_RUN_AS_NODE: '1', NEXT_TELEMETRY_DISABLED: '1',
    PATH: tools.filter(Boolean).join(delimiter), MEDIA_DIR: join(userData, 'media'), HF_HOME: process.env.HF_HOME || join(userData, 'models'),
    DESKTOP_IMPORT_TOKEN: token, ENABLE_REFERENCE_DOWNLOADS: '1',
    ...(settings.claudeKey ? { ANTHROPIC_API_KEY: settings.claudeKey } : {}),
    ...(settings.geminiKey ? { GEMINI_API_KEY: settings.geminiKey } : {}),
    ...(settings.deepseekKey ? { DEEPSEEK_API_KEY: settings.deepseekKey } : {}),
    ...(settings.googleProject ? { GOOGLE_STT_PROJECT: settings.googleProject } : {}),
    ...(settings.googleCredentials ? { GOOGLE_APPLICATION_CREDENTIALS: settings.googleCredentials } : {}),
    ...(settings.python || existsSync(python) ? { EDITOR_PYTHON: settings.python || python } : {}),
    ...(settings.whisperModel ? { WHISPER_MODEL: settings.whisperModel } : {}),
  };
  server = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', port], {
    cwd: workspace, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => process.stdout.write(chunk));
  let startupError = '';
  server.stderr.on('data', (chunk) => { startupError = (startupError + chunk).slice(-1200); });
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error(startupError || 'Could not start the editor.');
    try {
      const response = await fetch(`${origin}/api/settings`, {
        headers: { 'x-desktop-token': token }, signal: AbortSignal.timeout(600),
      });
      if (response.ok && (await response.json()).desktopAuthorized) return;
    } catch { /* The local server is still starting. */ }
    await delay(180);
  }
  throw new Error('The local editor did not start. Build first with npm run build.');
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const process = server;
  await Promise.race([
    new Promise((resolve) => { process.once('exit', resolve); process.kill(); }),
    delay(2400),
  ]);
}

function validEditor(event) {
  if (event.sender !== mainWindow?.webContents || !event.senderFrame?.url.startsWith(origin + '/')) {
    throw new Error('Invalid desktop editor request.');
  }
}

function openSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) { settingsWindow.focus(); return; }
  settingsWindow = new BrowserWindow({
    title: 'AI Edit Studio Settings', width: 600, height: 650, parent: mainWindow, modal: true,
    webPreferences: { preload: join(__dirname, 'settings-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  settingsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  void settingsWindow.loadFile(join(__dirname, 'settings.html'));
}

function validSettings(event) {
  if (event.sender !== settingsWindow?.webContents) throw new Error('Invalid settings window.');
}

ipcMain.handle('editor:choose-media', async (event) => {
  validEditor(event);
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [
      { name: 'Media, LUTs and fonts', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'mp3', 'wav', 'm4a', 'flac', 'aac', 'ogg', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'cube', '3dl', 'ttf', 'otf'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (canceled) return {};
  return importFile(filePaths[0]);
});
ipcMain.handle('editor:import-file', (event, file) => {
  validEditor(event);
  return importFile(file);
});
async function importFile(file) {
  if (typeof file !== 'string' || !file) return { error: 'Choose a local file.' };
  const response = await fetch(`${origin}/api/desktop/import`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-desktop-token': token },
    body: JSON.stringify({ file }),
  });
  return response.json();
}
ipcMain.handle('editor:settings', (event) => { validEditor(event); openSettings(); });
ipcMain.handle('editor:export-folder', (event) => { validEditor(event); return getExportFolder(); });
ipcMain.handle('editor:choose-export-folder', async (event) => {
  validEditor(event);
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose default export folder', defaultPath: await getExportFolder(), properties: ['openDirectory', 'createDirectory'],
  });
  return canceled || !filePaths[0] ? null : rememberExportFolder(filePaths[0]);
});
ipcMain.handle('editor:choose-export-file', async (event, format) => {
  validEditor(event);
  pendingExport = undefined;
  const extension = format === 'transparent' ? 'webm' : format;
  if (!['mp4', 'mov', 'webm', 'gif'].includes(extension)) throw new Error('Choose a valid export format.');
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Save video export',
    defaultPath: join(await getExportFolder(), `AI Edit export.${extension}`),
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  });
  if (canceled || !filePath) return null;
  const suffix = extname(filePath);
  if (suffix.toLowerCase() !== `.${extension}`) throw new Error(`Save the export with the .${extension} extension.`);
  const id = randomUUID();
  pendingExport = { id, filePath };
  return id;
});
ipcMain.handle('editor:write-export', async (event, id, download) => {
  validEditor(event);
  if (!pendingExport || pendingExport.id !== id ||
    typeof download !== 'string' || !/^\/api\/jobs\/[0-9a-f-]{36}\/download$/.test(download)) {
    throw new Error('Choose a destination for this export.');
  }
  const { filePath } = pendingExport;
  pendingExport = undefined;
  const part = join(dirname(filePath), `.ai-edit-${randomUUID()}.part`);
  try {
    const response = await fetch(`${origin}${download}`, { redirect: 'error' });
    if (!response.ok || !response.body) throw new Error('The rendered video is unavailable.');
    await pipeline(response.body, createWriteStream(part, { flags: 'wx', mode: 0o600 }));
    await rename(part, filePath);
    await rememberExportFolder(dirname(filePath)).catch(() => undefined);
    return dirname(filePath);
  } catch (error) {
    await rm(part, { force: true }).catch(() => undefined);
    if (error.message === 'The rendered video is unavailable.') throw error;
    throw new Error('Could not write the export to the selected folder.');
  }
});
ipcMain.handle('editor:project-load', async (event) => {
  validEditor(event);
  try { return await readFile(join(app.getPath('userData'), 'project.json'), 'utf8'); }
  catch { return null; }
});
ipcMain.handle('editor:project-save', (event, json) => {
  validEditor(event);
  if (typeof json !== 'string' || json.length > 36_000_000) throw new Error('Project data is too large.');
  const target = join(app.getPath('userData'), 'project.json');
  saved = saved.catch(() => undefined).then(async () => {
    await writeFile(target + '.tmp', json, { mode: 0o600 });
    await rename(target + '.tmp', target);
  });
  return saved;
});

ipcMain.handle('settings:load', async (event) => {
  validSettings(event);
  const { claudeKey, geminiKey, deepseekKey, ...settings } = await providerSettings();
  return { ...settings, hasClaude: Boolean(claudeKey || process.env.ANTHROPIC_API_KEY), hasGemini: Boolean(geminiKey || process.env.GEMINI_API_KEY),
    hasDeepSeek: Boolean(deepseekKey || process.env.DEEPSEEK_API_KEY), encrypted: encryptedStorage() };
});
ipcMain.handle('settings:save', async (event, values) => {
  validSettings(event);
  if (!encryptedStorage()) throw new Error('Set up an operating system keychain, or supply provider keys as environment variables.');
  const existing = await providerSettings();
  const safe = {};
  for (const name of ['claudeKey', 'geminiKey', 'deepseekKey', 'googleProject', 'googleCredentials', 'python', 'mediaTools', 'whisperModel']) {
    const value = typeof values?.[name] === 'string' ? values[name].trim().slice(0, 800) : '';
    safe[name] = name.endsWith('Key') && !value ? existing[name] || '' : value;
  }
  // Restarting the worker would interrupt an existing export or transcription.
  const confirm = await dialog.showMessageBox(settingsWindow, {
    type: 'question', buttons: ['Restart worker', 'Cancel'], defaultId: 1, cancelId: 1,
    message: 'Save settings and restart the editor worker?',
    detail: 'Wait for any exports or AI jobs to finish before restarting.',
  });
  if (confirm.response !== 0) return false;
  await mkdir(app.getPath('userData'), { recursive: true });
  await writeFile(profileFile(), safeStorage.encryptString(JSON.stringify(safe)), { mode: 0o600 });
  await stopServer();
  await startServer();
  await mainWindow.loadURL(origin);
  return true;
});

let settingUp = false;
ipcMain.handle('settings:setup-worker', async (event, target) => {
  validSettings(event);
  if (!['all', 'whisper', 'vision', 'links'].includes(target)) throw new Error('Choose a worker component.');
  if (settingUp) throw new Error('Worker setup is already running.');
  settingUp = true;
  try {
    const directory = join(app.getPath('userData'), 'worker');
    await new Promise((resolve, reject) => {
      const installer = spawn(process.execPath, [join(app.getAppPath(), 'scripts', 'setup-worker.cjs'), directory, target], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      });
      let message = '';
      const lines = createInterface({ input: installer.stdout });
      lines.on('line', (line) => {
        const collecting = /^Collecting ([A-Za-z0-9_.-]+)/.exec(line);
        const progress = collecting ? `Preparing ${collecting[1]}…`
          : line.startsWith('Installing collected packages') ? 'Installing Python packages…'
            : line.startsWith('Creating the local Python') ? line : '';
        if (progress && !event.sender.isDestroyed()) event.sender.send('settings:setup-progress', progress);
      });
      installer.stderr.on('data', (chunk) => { message = (message + chunk).slice(-1200); });
      installer.on('error', reject);
      installer.on('close', (status) => status === 0 ? resolve() : reject(new Error(message.trim() || 'Worker setup failed.')));
    });
    return 'Selected components installed. Restart the editor to activate them.';
  } finally { settingUp = false; }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1480, height: 930, minWidth: 760, minHeight: 600, title: 'AI Edit Studio',
    backgroundColor: '#101014',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin + '/')) event.preventDefault();
  });
  mainWindow.webContents.session.on('will-download', (event, item) => {
    if (!item.getURL().startsWith(origin + '/') && !item.getURL().startsWith('blob:' + origin + '/')) {
      event.preventDefault();
      return;
    }
    item.setSaveDialogOptions({ title: 'Save export' });
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ label: 'Provider settings', click: openSettings }, { type: 'separator' }, { role: 'quit' }] },
    { role: 'editMenu' }, { role: 'viewMenu' },
  ]));
  return mainWindow.loadURL(origin);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => mainWindow?.focus());
  app.whenReady().then(async () => { await startServer(); await createWindow(); }).catch((error) => {
    dialog.showErrorBox('AI Edit Studio', error.message); app.quit();
  });
}
app.on('before-quit', () => server?.kill());
app.on('window-all-closed', () => app.quit());
