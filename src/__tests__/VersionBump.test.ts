import { describe, it, expect } from 'vitest';
import { readCurrentVersions, checkVersionConsistency } from '../../scripts/bump-version.js';
import pkg from '../../package.json';

// Assert against package.json instead of a literal version so bumping
// the version never breaks this test (and a real desync still fails it).
describe('Version Consistency & Bump Script', () => {
  it('reads current versions across package.json, Cargo.toml and tauri.conf.json', () => {
    const versions = readCurrentVersions();
    expect(versions.packageJson).toBe(pkg.version);
    expect(versions.cargoToml).toBe(pkg.version);
    expect(versions.tauriConf).toBe(pkg.version);
  });

  it('validates that all version files are currently in complete sync', () => {
    const check = checkVersionConsistency();
    expect(check.consistent).toBe(true);
    expect(check.version).toBe(pkg.version);
  });
});
