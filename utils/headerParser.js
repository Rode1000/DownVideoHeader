function parseRawHeaders(rawHeaders) {
    if (!rawHeaders) return [];

    const lines = rawHeaders.split('\n');
    const args = [];

    lines.forEach(line => {
        line = line.trim();
        if (!line) return;

        // Skip HTTP method line usually at the top (GET /... HTTP/1.1)
        if (line.match(/^(GET|POST|HEAD|PUT|DELETE|OPTIONS)\s/)) return;

        const colonIndex = line.indexOf(':');
        if (colonIndex === -1) return;

        const key = line.substring(0, colonIndex).trim();
        const value = line.substring(colonIndex + 1).trim();

        // Special handling for standard headers that yt-dlp might have specific flags for,
        // but consistently using --add-header is safer and easier.
        // Except for Referer and User-Agent which are very common.

        if (key.toLowerCase() === 'user-agent') {
            args.push('--user-agent', value);
        } else if (key.toLowerCase() === 'referer') {
            args.push('--referer', value);
        } else {
            args.push('--add-header', `${key}: ${value}`);
        }
    });

    return args;
}

module.exports = { parseRawHeaders };
