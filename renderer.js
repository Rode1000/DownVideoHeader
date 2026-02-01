const analyzeBtn = document.getElementById('analyzeBtn');
const urlInput = document.getElementById('urlInput');
const headersInput = document.getElementById('headersInput');

const loadingSection = document.getElementById('loadingSection');
const selectionSection = document.getElementById('selectionSection');
const progressSection = document.getElementById('progressSection');

const filenameInput = document.getElementById('filenameInput');
const videoSelect = document.getElementById('videoSelect');
const audioSelect = document.getElementById('audioSelect');
const subsList = document.getElementById('subsList');
const downloadBtn = document.getElementById('downloadBtn');
const cancelBtn = document.getElementById('cancelBtn');

const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const logOutput = document.getElementById('logOutput');

analyzeBtn.addEventListener('click', async () => {
    const url = urlInput.value.trim();
    const rawHeaders = headersInput.value;

    if (!url) {
        alert('Por favor ingresa una URL');
        return;
    }

    loadingSection.classList.remove('hidden');
    selectionSection.classList.add('hidden');
    progressSection.classList.add('hidden');
    analyzeBtn.disabled = true;

    try {
        const result = await window.api.analyzeUrl(url, rawHeaders);
        console.log('Analysis result:', result);

        if (result.success) {
            populateSelection(result.info);
            selectionSection.classList.remove('hidden');
        } else {
            alert('Error al analizar: ' + result.error);
        }
    } catch (error) {
        console.error(error);
        alert('Error inesperado: ' + error.message);
    } finally {
        loadingSection.classList.add('hidden');
        analyzeBtn.disabled = false;
    }
});

function populateSelection(info) {
    filenameInput.value = info.title || 'video_descargado';

    // Clear previous options
    videoSelect.innerHTML = '';
    audioSelect.innerHTML = '';
    subsList.innerHTML = '';

    // Populate Video
    if (info.formats && info.formats.length > 0) {
        const videoFormats = info.formats.filter(f => f.vcodec !== 'none');
        videoFormats.reverse(); // Best quality usually at the end

        videoFormats.forEach(f => {
            const option = document.createElement('option');
            option.value = f.format_id;
            const size = f.filesize ? ` - ${(f.filesize / 1024 / 1024).toFixed(2)} MB` : '';
            option.textContent = `${f.height}p (${f.ext})${size} - ${f.format_note || ''}`;
            videoSelect.appendChild(option);
        });
    }

    // Populate Audio
    if (info.formats && info.formats.length > 0) {
        const audioFormats = info.formats.filter(f => f.acodec !== 'none' && f.vcodec === 'none');

        audioFormats.forEach(f => {
            const option = document.createElement('option');
            option.value = f.format_id;
            option.textContent = `${f.abr || '?'}kbps (${f.ext}) - ${f.format_note || ''}`;
            audioSelect.appendChild(option);
        });
    }

    // Populate Subtitles
    subsList.innerHTML = '';
    const allSubs = { ...info.subtitles };
    // Optionally include automatic captions? user didn't specify, but it's good to have.
    // Let's stick to normal subtitles first as they are higher quality.

    if (Object.keys(allSubs).length > 0) {
        Object.keys(allSubs).forEach(lang => {
            const subInfos = allSubs[lang];
            const subName = subInfos[0].name || lang;

            const div = document.createElement('div');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = lang;
            checkbox.id = `sub_${lang}`;

            const label = document.createElement('label');
            label.htmlFor = `sub_${lang}`;
            label.textContent = `${subName} (${lang})`;
            label.style.display = 'inline';
            label.style.marginLeft = '8px';

            div.appendChild(checkbox);
            div.appendChild(label);
            subsList.appendChild(div);
        });
    } else {
        subsList.textContent = 'No hay subtítulos disponibles';
    }
}

downloadBtn.addEventListener('click', async () => {
    // Get selected subtitles
    const selectedSubs = Array.from(subsList.querySelectorAll('input:checked')).map(cb => cb.value);

    const options = {
        url: urlInput.value.trim(),
        rawHeaders: headersInput.value,
        filename: filenameInput.value,
        videoFormat: videoSelect.value,
        audioFormat: audioSelect.value,
        subtitleLangs: selectedSubs
    };

    selectionSection.classList.add('hidden');
    progressSection.classList.remove('hidden');

    window.api.startDownload(options);
});

cancelBtn.addEventListener('click', () => {
    if (confirm('¿Estás seguro de cancelar la descarga? Se eliminarán los archivos parciales.')) {
        window.api.cancelDownload();
        // UI reset handled by listeners or manual here? 
        // Let's assume onDownloadError or specific event will handle it, or we force it.
        // But better to wait for backend confirmation/error.
    }
});


window.api.onDownloadProgressStatus((data) => {
    // data: { phase, currentPart, totalParts, percent, speed, eta }

    // Logic to handle undefined percent/eta
    let percentNum = parseFloat(data.percent);
    if (isNaN(percentNum)) percentNum = 0;

    // Update progress bar
    // Optionally: Make progress bar overall progress based on parts?
    // Or just part progress. User usually prefers part progress if phase is explicit.
    // Let's stick to current part progress for the bar, but text explains context.

    progressFill.style.width = `${percentNum}%`;

    let statsText = '';
    if (data.speed && data.eta) {
        statsText = ` - ${data.speed} - ETA: ${data.eta}`;
    }

    progressText.textContent = `Parte ${data.currentPart}/${data.totalParts}: ${data.phase} (${percentNum.toFixed(1)}%)${statsText}`;

    // Log hidden but updated just in case someone checks devtools
    // logOutput.textContent += ...
});

window.api.onDownloadComplete(() => {
    progressFill.style.width = '100%';
    progressFill.style.backgroundColor = '#03dac6';
    progressText.textContent = '¡Descarga y Procesamiento Completados!';

    // Enable buttons again
    downloadBtn.disabled = false;
    analyzeBtn.disabled = false;
});


window.api.onDownloadError((msg) => {
    progressText.textContent = 'ERROR';
    progressFill.style.backgroundColor = '#cf6679';
    logOutput.textContent += `\nERROR: ${msg}\n`;
});
