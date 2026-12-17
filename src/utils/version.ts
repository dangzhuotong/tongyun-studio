import pkg from '../../package.json';

/**
 * Single source of truth for the version label shown in the UI.
 *
 * `scripts/bump-version.js` keeps package.json, Cargo.toml and
 * src-tauri/tauri.conf.json in sync, and CI (`npm run version:check`)
 * enforces it. Never hard-code a version string in components.
 */
export const APP_VERSION: string = pkg.version;
