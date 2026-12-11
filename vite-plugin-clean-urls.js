// Vite resolves extensionless files like /resume itself. For directories
// without a trailing slash, serve the same index as GitHub Pages.
function directoryIndexes(server) {
    server.middlewares.use((req, res, next) => {
        req.url = req.url.replace(/^\/(?:ru|articles|ru\/articles)(?=\?|$)/, "$&/");
        next();
    });
}

export default function cleanUrlsPlugin() {
    return {
        name: "vite-plugin-clean-urls",
        apply: "serve",
        configureServer: directoryIndexes,
        configurePreviewServer: directoryIndexes,
    };
}
