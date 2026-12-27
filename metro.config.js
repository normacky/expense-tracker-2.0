// Metro is the tool that bundles the app's code before it runs.
// This file adds two things:
// 1. What the on-phone database (expo-sqlite) needs when the app is previewed
//    in a desktop browser during development. Phones don't need it.
// 2. What the PDF reader in vendor/pdfjs needs to be bundled at all.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The PDF reader (vendor/pdfjs) is also written to run on a computer, outside
// a browser, and there it loads these six tools. In the app it never uses
// them. But Metro insists on finding every file that code names, and these do
// not exist on a phone. So Metro is told they are empty, and ONLY when the
// request comes from inside vendor/pdfjs. Any other code naming them still
// gets the usual error.
const COMPUTER_ONLY = new Set(['canvas', 'fs', 'http', 'https', 'url', 'zlib']);
const pdfjsFolder = path.join(__dirname, 'vendor', 'pdfjs') + path.sep;
const resolveAsUsual = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (COMPUTER_ONLY.has(moduleName) && context.originModulePath.startsWith(pdfjsFolder)) {
    return { type: 'empty' };
  }
  return (resolveAsUsual ?? context.resolveRequest)(context, moduleName, platform);
};

// The browser build of SQLite ships as a .wasm file. Tell Metro to bundle it.
if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}

// The browser build of SQLite needs these two headers to be allowed to run.
const enhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, metroServer) => {
  const enhanced = enhanceMiddleware ? enhanceMiddleware(middleware, metroServer) : middleware;
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    return enhanced(req, res, next);
  };
};

module.exports = config;
