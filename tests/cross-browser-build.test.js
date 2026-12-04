import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAllTargets } from '../scripts/build.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function listJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsFiles(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

describe('Cross-Browser Build & Manifest Validation', () => {
  it('builds valid MV3 packages for Chrome, Edge, Firefox, and Safari', () => {
    const targets = buildAllTargets();
    assert.equal(targets.length, 4);

    for (const t of targets) {
      const manifestPath = path.join(t.dir, 'manifest.json');
      assert.ok(fs.existsSync(manifestPath), `Missing manifest for ${t.target}`);
      assert.ok(fs.existsSync(t.package), `Missing archive package for ${t.target}`);

      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      assert.equal(manifest.manifest_version, 3);
      assert.equal(manifest.name, 'LeetCode AutoSync');

      // Minimal least-privilege permissions check
      assert.deepEqual(manifest.permissions, ['storage', 'alarms']);
      assert.ok(!manifest.permissions.includes('<all_urls>'));

      // Check referenced files exist inside built dist target
      assert.ok(fs.existsSync(path.join(t.dir, manifest.action.default_popup)));
      assert.ok(fs.existsSync(path.join(t.dir, manifest.options_ui.page)));
      for (const iconPath of Object.values(manifest.icons)) {
        assert.ok(fs.existsSync(path.join(t.dir, iconPath)), `Missing icon ${iconPath}`);
      }
      for (const cs of manifest.content_scripts) {
        for (const jsFile of cs.js) {
          assert.ok(fs.existsSync(path.join(t.dir, jsFile)), `Missing ${jsFile}`);
        }
        for (const cssFile of cs.css || []) {
          assert.ok(fs.existsSync(path.join(t.dir, cssFile)), `Missing ${cssFile}`);
        }
      }

      if (t.target === 'firefox') {
        assert.ok(Array.isArray(manifest.background.scripts));
        assert.equal(manifest.background.service_worker, undefined);
        assert.ok(manifest.browser_specific_settings?.gecko?.id);
      } else {
        assert.equal(manifest.background.service_worker, 'src/background/service-worker.js');
        assert.equal(manifest.background.scripts, undefined);
      }
    }

    // Ensure root source tree still matches built files cleanly
    assert.ok(fs.existsSync(path.join(ROOT, 'src/content/page-bridge.js')));
  });

  it('passes syntax checks on every JS file in src/', () => {
    const jsFiles = listJsFiles(path.join(ROOT, 'src'));
    assert.ok(jsFiles.length >= 14);
    for (const file of jsFiles) {
      const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
      assert.equal(res.status, 0, `Syntax check failed for ${file}: ${res.stderr}`);
    }
  });
});
