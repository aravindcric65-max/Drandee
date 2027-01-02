const path = require('path');
const { defineConfig, loadEnv } = require('vite');

function fallbackSiteUrlHtmlPlugin(siteUrl) {
  return {
    name: 'drandee-fallback-site-url-html',
    transformIndexHtml(html) {
      return html.replace(/%VITE_SITE_URL%/g, siteUrl);
    },
  };
}

module.exports = defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const siteUrl = (env.VITE_SITE_URL || process.env.VITE_SITE_URL || 'https://drandee.in')
    .trim()
    .replace(/\/+$/, '');

  // Ensure Vite's built-in HTML %VITE_*% replacement sees a defined default in CI builds
  if (!env.VITE_SITE_URL && !process.env.VITE_SITE_URL) {
    process.env.VITE_SITE_URL = siteUrl;
  }

  const { default: react } = await import('@vitejs/plugin-react');

  return {
    root: __dirname,
    plugins: [
      react(),
      fallbackSiteUrlHtmlPlugin(siteUrl),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
        src: path.resolve(__dirname, 'src'),
      },
    },
    server: {
      port: 3000,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5000',
          changeOrigin: true,
        },
        '/uploads': {
          target: 'http://127.0.0.1:5000',
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: 'build',
      emptyOutDir: true,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'vendor-firebase', test: /node_modules[\\/](@?firebase)[\\/]/, priority: 20 },
              { name: 'vendor-motion', test: /node_modules[\\/]framer-motion[\\/]/, priority: 15 },
              { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/, priority: 10 },
            ],
          },
        },
      },
    },
  };
});
