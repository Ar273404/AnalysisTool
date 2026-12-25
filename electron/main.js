const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
} = require("electron");
const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const processStartedAt = Date.now();
const applicationOwnerId = randomUUID();
const hasSingleInstanceLock = app.requestSingleInstanceLock();
let mainWindow = null;
let splashWindow = null;
let backend = null;
let logFile = null;
let shutdownPromise = null;
let isFinalQuit = false;

function log(level, message, error) {
  const detail = error
    ? `${error.stack || error.message || String(error)}`
    : "";
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}${
    detail ? `\n${detail}` : ""
  }\n`;
  console[level === "error" ? "error" : "log"](line.trimEnd());
  if (logFile) {
    fs.appendFile(logFile, line, (writeError) => {
      if (writeError) {
        console.error("Could not write the application log:", writeError);
      }
    });
  }
}

function trustedIpcEvent(event) {
  return Boolean(mainWindow && event.sender === mainWindow.webContents);
}

function createSplashWindow() {
  const window = new BrowserWindow({
    width: 440,
    height: 260,
    frame: false,
    resizable: false,
    show: false,
    backgroundColor: "#0f172a",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.once("ready-to-show", () => window.show());
  window.loadFile(path.join(__dirname, "splash.html")).catch((error) => {
    log("error", "Could not load the startup screen.", error);
  });
  return window;
}

function createMainWindow() {
  const isDev = !app.isPackaged;
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: "#f8fafc",
    titleBarStyle: "hiddenInset",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });
  mainWindow = window;

  window.webContents.on("console-message", (_event, level, message, line, source) => {
    if (level >= 2) {
      log("error", `Renderer console error (${source}:${line}): ${message}`);
    }
  });
  window.webContents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      log("error", `Renderer failed to load (${code}): ${description} - ${url}`);
    }
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    log(
      "error",
      `Renderer process exited: ${details.reason} (exit code ${details.exitCode}).`,
    );
    dialog.showErrorBox(
      "Application page stopped",
      "The application page stopped unexpectedly. Check the application log in the user data folder for details.",
    );
  });
  window.webContents.on("did-finish-load", () => {
    log(
      "info",
      `Main renderer loaded in ${Date.now() - processStartedAt} ms.`,
    );
  });
  window.once("ready-to-show", () => {
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    splashWindow = null;
    window.show();
    log(
      "info",
      `Main window ready in ${Date.now() - processStartedAt} ms.`,
    );
  });
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });

  const startUrl = process.env.ELECTRON_START_URL;
  const loadPromise = isDev && startUrl
    ? window.loadURL(startUrl)
    : window.loadFile(path.join(app.getAppPath(), "dist", "index.html"));
  loadPromise.catch((error) => {
    log("error", "Could not load the application UI.", error);
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    splashWindow = null;
    if (!window.isDestroyed()) window.close();
    dialog.showErrorBox(
      "Application UI could not load",
      `The interface failed to load.\n\n${error.message}\n\nSee the application log for details.`,
    );
    app.quit();
  });
  return window;
}

async function initializeApplication() {
  const userDataDirectory = app.getPath("userData");
  const logDirectory = path.join(userDataDirectory, "logs");
  await fs.promises.mkdir(logDirectory, { recursive: true });
  logFile = path.join(logDirectory, "main.log");
  log("info", `Application startup began. Packaged: ${app.isPackaged}.`);

  splashWindow = createSplashWindow();
  backend = require("../backend/server");

  try {
    await backend.startServer({
      userDataDirectory,
      appDirectory: app.getAppPath(),
      isPackaged: app.isPackaged,
    });
  } catch (error) {
    log("error", "Required local backend failed to start.", error);
    if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
    splashWindow = null;
    dialog.showErrorBox(
      "Data Reader backend could not start",
      `${error.message}\n\nClose the other application using this local service, then restart Engineering Analysis Suite. See ${logFile} for details.`,
    );
    app.quit();
    return;
  }

  log(
    "info",
    `Backend ready on 127.0.0.1:${backend.getPort()} in ${Date.now() - processStartedAt} ms.`,
  );
  createMainWindow();
}

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) {
      if (backend) createMainWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  process.on("unhandledRejection", (reason) => {
    log("error", "Unhandled main-process promise rejection.", reason);
  });
  process.on("uncaughtException", (error) => {
    log("error", "Uncaught main-process exception.", error);
    if (!shutdownPromise) {
      shutdownPromise = (async () => {
        if (backend) {
          try {
            await backend.stopServer();
          } catch (shutdownError) {
            log("error", "Backend cleanup after an exception failed.", shutdownError);
          }
        }
        app.exit(1);
      })();
    }
  });

  app.whenReady().then(initializeApplication).catch((error) => {
    log("error", "Application initialization failed.", error);
    dialog.showErrorBox(
      "Application startup failed",
      `${error.message}\n\nSee the application log in the user data folder for details.`,
    );
    app.quit();
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && backend) {
      createMainWindow();
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", (event) => {
    if (isFinalQuit) return;
    event.preventDefault();
    if (shutdownPromise) return;
    shutdownPromise = (async () => {
      try {
        if (backend) await backend.stopServer();
        log("info", "Backend shutdown completed.");
      } catch (error) {
        log("error", "Backend shutdown failed.", error);
      } finally {
        isFinalQuit = true;
        app.exit(0);
      }
    })();
  });

  ipcMain.handle("dialog:openFile", async (event) => {
    if (!trustedIpcEvent(event)) throw new Error("Untrusted file dialog request.");
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      properties: ["openFile"],
      filters: [
        {
          name: "All supported files",
          extensions: ["txt", "csv", "json", "log", "dat"],
        },
        { name: "Text files", extensions: ["txt", "csv", "json", "log"] },
      ],
    });
    if (canceled || !filePaths.length) {
      return { canceled: true, path: null };
    }
    return { canceled: false, path: filePaths[0] };
  });

  ipcMain.handle("dialog:saveRadarTrackData", async (event, data) => {
    if (!trustedIpcEvent(event)) throw new Error("Untrusted file dialog request.");
    if (
      !data ||
      typeof data.defaultFileName !== "string" ||
      typeof data.csvContent !== "string"
    )
      throw new TypeError("Radar track export data is invalid.");

    const defaultPath = path.extname(data.defaultFileName)
      ? data.defaultFileName
      : `${data.defaultFileName}.csv`;
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath,
      filters: [{ name: "CSV files", extensions: ["csv"] }],
    });
    if (canceled || !filePath) return { canceled: true, path: null };

    const enteredExtension = path.extname(filePath).toLowerCase();
    const outputPath =
      enteredExtension === ".csv" ? filePath : `${filePath}.csv`;
    await fs.promises.writeFile(outputPath, data.csvContent, "utf8");
    return { canceled: false, path: outputPath };
  });

  ipcMain.handle("dialog:saveDataReaderFile", async (event, request) => {
    if (!trustedIpcEvent(event))
      throw new Error("Untrusted Data Reader export request.");
    if (
      !request ||
      typeof request.stream !== "string" ||
      typeof request.format !== "string"
    )
      throw new TypeError("Data Reader export request is invalid.");
    if (!backend) throw new Error("Data Reader backend is not ready.");
    const sourcePath = backend
      .getService()
      .getRecordingFile(request.stream, request.format);
    const extension = path.extname(sourcePath).slice(1);
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.basename(sourcePath),
      filters: [{ name: `${extension.toUpperCase()} files`, extensions: [extension] }],
    });
    if (canceled || !filePath) return { canceled: true, path: null };
    const outputPath =
      path.extname(filePath).toLowerCase() === `.${extension}`
        ? filePath
        : `${filePath}.${extension}`;
    await fs.promises.copyFile(sourcePath, outputPath);
    if (extension === "bin") {
      const metaPath = backend
        .getService()
        .getRecordingFile(request.stream, "binMeta");
      await fs.promises.copyFile(
        metaPath,
        `${outputPath.replace(/\.bin$/i, "")}.bin.meta.json`,
      );
    }
    return { canceled: false, path: outputPath };
  });

  ipcMain.handle("dialog:saveAllDataReaderFiles", async (event, streamIds) => {
    if (!trustedIpcEvent(event))
      throw new Error("Untrusted Data Reader export request.");
    if (!Array.isArray(streamIds) || streamIds.some((id) => typeof id !== "string"))
      throw new TypeError("Data Reader channel selection is invalid.");
    if (!backend) throw new Error("Data Reader backend is not ready.");
    const files = backend.getService().getRecordingFiles(streamIds);
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      properties: ["openDirectory", "createDirectory"],
      title: "Choose a folder for all channel recordings",
    });
    if (canceled || !filePaths.length)
      return { canceled: true, paths: [] };
    const savedPaths = [];
    for (const file of files) {
      const base = path.parse(file.name);
      let outputPath = path.join(filePaths[0], file.name);
      let suffix = 1;
      while (fs.existsSync(outputPath)) {
        outputPath = path.join(
          filePaths[0],
          `${base.name}_${String(suffix).padStart(3, "0")}${base.ext}`,
        );
        suffix += 1;
      }
      await fs.promises.copyFile(file.path, outputPath, fs.constants.COPYFILE_EXCL);
      savedPaths.push(outputPath);
    }
    return { canceled: false, paths: savedPaths };
  });

  ipcMain.handle("app:getDataReaderConfig", (event) => {
    if (!trustedIpcEvent(event)) throw new Error("Untrusted configuration request.");
    if (!backend || !backend.getPort()) {
      throw new Error("Data Reader backend is not ready.");
    }
    return { apiUrl: `http://127.0.0.1:${backend.getPort()}`, applicationOwnerId };
  });

  ipcMain.handle("app:readBundledSample", async (event, name) => {
    if (!trustedIpcEvent(event)) throw new Error("Untrusted asset request.");
    if (name !== "sample_gps.nmea") {
      throw new Error("Requested sample asset is not available.");
    }
    const assetDirectory = app.isPackaged
      ? path.join(app.getAppPath(), "dist")
      : path.join(app.getAppPath(), "public");
    return fs.promises.readFile(path.join(assetDirectory, name), "utf8");
  });

  ipcMain.handle("reports:open", async (event, reportId) => {
    if (!trustedIpcEvent(event)) throw new Error("Untrusted report request.");
    if (!backend || !backend.getReportWorkspace()) {
      throw new Error("Report workspace is not ready.");
    }
    const report = await backend.getReportWorkspace().resolveReport(reportId);
    if (!report || report.metadata.status !== "completed") {
      throw new Error("Completed report was not found.");
    }
    const error = await shell.openPath(report.outputPath);
    if (error) throw new Error(`Could not open report: ${error}`);
    return { opened: true };
  });

  ipcMain.handle("reports:openFolder", async (event, reportId) => {
    if (!trustedIpcEvent(event)) throw new Error("Untrusted report request.");
    if (!backend || !backend.getReportWorkspace()) {
      throw new Error("Report workspace is not ready.");
    }
    const report = await backend.getReportWorkspace().resolveReport(reportId);
    if (!report) throw new Error("Report was not found.");
    const error = await shell.openPath(report.directory);
    if (error) throw new Error(`Could not open report folder: ${error}`);
    return { opened: true };
  });

  ipcMain.handle("reports:openWorkspace", async (event) => {
    if (!trustedIpcEvent(event)) throw new Error("Untrusted report request.");
    if (!backend || !backend.getReportWorkspace()) {
      throw new Error("Report workspace is not ready.");
    }
    const error = await shell.openPath(backend.getReportWorkspace().rootDirectory);
    if (error) throw new Error(`Could not open report workspace: ${error}`);
    return { opened: true };
  });
}
