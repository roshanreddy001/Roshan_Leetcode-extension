import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAllTargets } from '../scripts/build.mjs';
import { THEME_PALETTES } from '../src/shared/constants.js';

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
      // Ensure root source tree still matches built files cleanly
      assert.ok(fs.existsSync(path.join(ROOT, 'src/content/page-bridge.js')));
      assert.deepEqual(manifest.web_accessible_resources?.[0]?.resources, ['src/content/page-bridge.js']);
      assert.ok(fs.existsSync(path.join(t.dir, 'src/shared/themes.css')));
    }
  });

  it('defines all 20 curated color palettes with distinct dark and light mode tokens', () => {
    assert.equal(THEME_PALETTES.length, 20);
    const themesCss = fs.readFileSync(path.join(ROOT, 'src/shared/themes.css'), 'utf8');
    const overlayCss = fs.readFileSync(path.join(ROOT, 'src/content/overlay.css'), 'utf8');
    for (const p of THEME_PALETTES) {
      assert.ok(themesCss.includes(`body[data-palette="${p.id}"]`), `Missing dark rule for ${p.id}`);
      assert.ok(
        themesCss.includes(`body.theme-light[data-palette="${p.id}"]`),
        `Missing light rule for ${p.id}`
      );
      if (p.id !== 'emerald') {
        assert.ok(
          overlayCss.includes(`#lc-autosync-pill-root[data-palette="${p.id}"]`),
          `Missing overlay dark rule for ${p.id}`
        );
        assert.ok(
          overlayCss.includes(`#lc-autosync-pill-root.lcas-theme-light[data-palette="${p.id}"]`),
          `Missing overlay light rule for ${p.id}`
        );
      }
      assert.notEqual(p.dark.bg, p.light.bg);
      assert.notEqual(p.dark.accent, p.light.accent);
    }
  });

  it('intercepts submit and check responses in page-bridge.js without disturbing fetch', async () => {
    const source = fs.readFileSync(path.join(ROOT, 'src/content/page-bridge.js'), 'utf8');
    const posted = [];
    const originalFetch = async (url) => {
      if (url.includes('/submit/')) {
        const payload = { submission_id: 4242 };
        return {
          ok: true,
          clone: () => ({ async json() { return payload; } }),
          async json() { return payload; },
        };
      }
      if (url.includes('/check/')) {
        const payload = {
          state: 'SUCCESS',
          status_code: 10,
          status_msg: 'Accepted',
          lang: 'python3',
          status_runtime: '4 ms',
        };
        return {
          ok: true,
          clone: () => ({ async json() { return payload; } }),
          async json() { return payload; },
        };
      }
      return { ok: true, clone: () => ({ async json() { return {}; } }) };
    };

    const sandbox = {
      window: {
        location: { origin: 'https://leetcode.com', href: 'https://leetcode.com/problems/two-sum/' },
        fetch: originalFetch,
        postMessage(msg) {
          posted.push(msg);
        },
        addEventListener() {},
      },
      history: { pushState() {}, replaceState() {} },
      XMLHttpRequest: function MockXHR() {},
      URL,
      Request: undefined,
    };
    sandbox.XMLHttpRequest.prototype = { open() {}, send() {} };
    sandbox.globalThis = sandbox.window;

    vm.runInNewContext(source, sandbox);

    await sandbox.window.fetch('https://leetcode.com/problems/two-sum/submit/', {
      method: 'POST',
      body: JSON.stringify({ lang: 'python3', typed_code: 'class Solution:\n    pass' }),
    });
    await sandbox.window.fetch('https://leetcode.com/submissions/detail/4242/check/');
    await new Promise((r) => setTimeout(r, 10));

    const started = posted.find((m) => m.type === 'SUBMISSION_STARTED');
    const result = posted.find((m) => m.type === 'SUBMISSION_RESULT');
    assert.ok(started);
    assert.equal(started.payload.submissionId, '4242');
    assert.ok(result);
    assert.equal(result.payload.isAccepted, true);
    assert.equal(result.payload.slug, 'two-sum');
    assert.equal(result.payload.code, 'class Solution:\n    pass');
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
