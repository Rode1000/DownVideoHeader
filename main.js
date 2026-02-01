const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

function createWindow() {
    const mainWindow = new BrowserWindow({
        width: 1000,
        height: 800,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    mainWindow.loadFile('index.html');
    // mainWindow.webContents.openDevTools(); // Uncomment for debugging
}

app.whenReady().then(() => {
    createWindow();

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});


const YtDlpWrap = require('yt-dlp-wrap').default;
const { parseRawHeaders } = require('./utils/headerParser');

// Initialize with system binary (assuming it's in PATH as user said they use it)
// Or we can let it download one. For now, let's assume system availability or simple init.
const ytDlpWrap = new YtDlpWrap();

// IPC Handlers
ipcMain.handle('analyze-url', async (event, url, rawHeaders) => {
    console.log('Analyzing:', url);
    const headerArgs = parseRawHeaders(rawHeaders);

    // yt-dlp-wrap expects an array of arguments
    const args = [...headerArgs, '--dump-json', url];

    try {
        const stdout = await ytDlpWrap.execPromise(args);
        const info = JSON.parse(stdout);
        return { success: true, info };
    } catch (error) {
        console.error('Error analyzing:', error);
        return { success: false, error: error.message };
    }
});




// Global abort controller for the current download
let currentController = null;
let currentDownloadFilename = null;

function cleanupFiles(filenamePrefix) {
    if (!filenamePrefix) return;

    // Safety check: Don't delete everything if filename is empty or dot
    if (filenamePrefix === '.' || filenamePrefix === '') return;

    const dir = path.dirname(path.resolve(filenamePrefix));
    const targetName = path.basename(filenamePrefix);

    fs.readdir(dir, (err, files) => {
        if (err) {
            console.error('Error listing files for cleanup:', err);
            return;
        }

        files.forEach(file => {
            // Delete if it starts with the target name (inclusive of parts, subs, muxed, etc.)
            // Be careful not to delete similarly named files unrelated (e.g. video1 vs video10)
            // But here we usually append extension so checking start is okay-ish if precise.
            // Better: startsWith targetName + '.'   OR is exactly targetName (no ext yet?)

            if (file.startsWith(targetName)) {
                console.log('Cleaning up:', file);
                fs.unlink(path.join(dir, file), () => { });
            }
        });
    });
}

ipcMain.handle('cancel-download', async (event) => {
    if (currentController) {
        console.log('Cancelling download...');
        currentController.abort(); // This triggers 'error' or 'close' in yt-dlp-wrap
        currentController = null;

        // Explicit cleanup execution
        cleanupFiles(currentDownloadFilename);

        return { success: true };
    }
    return { success: false, error: 'No active download' };
});

// IPC Handlers
ipcMain.handle('start-download', async (event, options) => {
    console.log('Downloading:', options);
    const { url, rawHeaders, filename, videoFormat, audioFormat, subtitleLangs } = options;
    const headerArgs = parseRawHeaders(rawHeaders);
    const webContents = event.sender;

    // Construct format selection
    let formatSelector = '';
    // Determine parts logic
    let totalParts = 0;

    // Video Part
    if (videoFormat) {
        totalParts++;
    }

    // Audio Part (if separate from video or explicitly requested)
    // yt-dlp usually downloads them separately if "+" is used
    if (audioFormat) {
        totalParts++;
    } else if (!videoFormat) {
        // Auto functionality might download separate parts too but let's assume 1 if indeterminate for now
        // Actually if we use 'best', it often does video+audio merge
    }

    // Subtitle Part
    const hasSubs = subtitleLangs && subtitleLangs.length > 0;
    if (hasSubs) {
        totalParts++;
    }

    // Merge Part (if we have video AND audio, or separated streams)
    const needsMerge = (videoFormat && audioFormat) || (formatSelector === 'best'); // heuristic
    if (needsMerge) {
        totalParts++;
    }

    // Safety fallback
    if (totalParts === 0) totalParts = 1;

    if (videoFormat && audioFormat) {
        formatSelector = `${videoFormat}+${audioFormat}`;
    } else if (videoFormat) {
        formatSelector = videoFormat;
    } else if (audioFormat) {
        formatSelector = audioFormat;
    } else {
        formatSelector = 'best';
        // 'best' often involves merging too
        if (totalParts < 2) totalParts = 2; // Assume download + merge
    }

    // Prepare arguments
    const args = [...headerArgs, '-f', formatSelector, '-o', `${filename}.%(ext)s`];

    // Subtitles logic
    if (hasSubs) {
        args.push('--write-subs', '--sub-langs', subtitleLangs.join(','));
        args.push('--embed-subs');
    }

    args.push(url);

    // State tracking
    let currentPart = 1;
    let currentPhase = 'Iniciando...';

    // Update global state
    currentDownloadFilename = filename;
    currentController = new AbortController();

    // Execute with event emitter
    const ytDlpEventEmitter = ytDlpWrap.exec(args, { shell: false, detached: false }, currentController.signal);

    ytDlpEventEmitter.on('progress', (progress) => {
        // progress object contains: percent, totalSize, currentSpeed, eta
        // Sometimes percent is undefined or weird.
        // We can send raw progress too if needed, but let's trust it a bit more or fallback

        webContents.send('download-progress-status', {
            phase: currentPhase,
            currentPart: currentPart,
            totalParts: totalParts,
            percent: progress.percent,
            speed: progress.currentSpeed,
            eta: progress.eta
        });
    });

    ytDlpEventEmitter.on('ytDlpEvent', (eventType, eventData) => {
        // Parse stdout logs to detect phases
        if (eventType === 'youtubeDlEvent') {
            const line = eventData;

            // Log for debugging
            // console.log('YT-LOG:', line); 

            // Detect Download Start (Generic)
            if (line.includes('[download] Destination:')) {
                // Determine type based on extension or context
                // HLS often has weird temp names, but usually ends in extensions before .part

                if (line.match(/\.(mp4|webm|mkv|avi|mov|flv)/i)) {
                    currentPhase = 'Descargando Video';
                    // Allow logic to auto-adjust part if we are still at 1 and it's definitely video
                    if (currentPart === 0) currentPart = 1;
                } else if (line.match(/\.(m4a|mp3|aac|wav|opus|ogg)/i)) {
                    currentPhase = 'Descargando Audio';
                    // If we were at 1, move to 2. If at 0, move to 1 (audio only)
                    if (currentPart < totalParts) currentPart = Math.max(currentPart + 1, 2);
                } else {
                    // Fallback if extension is obscure or temp
                    // If we are already doing video (part 1), maybe this is audio?
                    if (currentPhase === 'Descargando Video' && currentPart < totalParts) {
                        currentPhase = 'Descargando Audio/Otro';
                        currentPart++;
                    } else {
                        currentPhase = 'Descargando...';
                    }
                }
            }

            // Subtitles
            else if (line.includes('[info] Writing video subtitles')) {
                currentPhase = 'Descargando Subtítulos';
                // Move part logic: Subtitles usually come after A/V download
                // Try to find the "Subtitles part index". 
                // Using a simple increment might be safer than fixed numbers if order varies.
                if (currentPart < totalParts && currentPhase !== 'Descargando Subtítulos') {
                    currentPart++;
                }
            }

            // Merger
            else if (line.includes('[Merger] Merging formats')) {
                currentPhase = 'Uniendo Archivos (Muxing)';
                currentPart = totalParts;
            }

            // M3U8 Fixup (often happens for HLS)
            else if (line.includes('[FixupM3u8]')) {
                currentPhase = 'Procesando Manifest';
            }

            // Force update on phase change
            webContents.send('download-progress-status', {
                phase: currentPhase,
                currentPart: currentPart,
                totalParts: totalParts,
                percent: null,
                speed: null,
                eta: null
            });
        }
    });

    ytDlpEventEmitter.on('error', (error) => {
        if (error.message && error.message.includes('AbortError')) {
            webContents.send('download-error', 'Cancelado por usuario');
        } else {
            webContents.send('download-error', error.message);
        }
        currentController = null;
    });

    ytDlpEventEmitter.on('close', () => {
        // Cleanup subtitles ONLY if regular success (cancel handled separately or above)
        // If currentController is null, it might have been cancelled already? 
        // Actually close logic runs after cancel too probably.

        // If we are cancelled, we already cleaned up.
        // Let's check if we finished successfully to do "Subtitle only" cleanup
        // OR simpler: Always cleanup text tracks if success.

        if (hasSubs && currentController) { // Only if NOT cancelled (controller exists)
            const dir = path.dirname(path.resolve(filename));
            const targetName = filename;

            fs.readdir('.', (err, files) => {
                if (err) return;
                files.forEach(file => {
                    if (file.startsWith(targetName) && (file.endsWith('.vtt') || file.endsWith('.srt') || file.endsWith('.ass'))) {
                        fs.unlink(file, () => { });
                    }
                });
            });
        }

        if (currentController) {
            webContents.send('download-complete');
            currentController = null;
        }
    });

    return { success: true };
});
