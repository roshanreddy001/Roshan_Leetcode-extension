/**
 * Line-by-line LCS diff engine for Solution Version History comparison.
 */

export function computeLineDiff(oldText = '', newText = '') {
  const a = String(oldText).replace(/\r\n/g, '\n').split('\n');
  const b = String(newText).replace(/\r\n/g, '\n').split('\n');
  const m = a.length;
  const n = b.length;

  // Guard against huge files causing O(M*N) memory spikes
  if (m * n > 250000) {
    return fallbackDiff(a, b);
  }

  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  let oldLine = 1;
  let newLine = 1;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({ type: 'equal', text: a[i], oldLine: oldLine++, newLine: newLine++ });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ type: 'remove', text: a[i], oldLine: oldLine++, newLine: null });
      i++;
    } else {
      ops.push({ type: 'add', text: b[j], oldLine: null, newLine: newLine++ });
      j++;
    }
  }

  while (i < m) {
    ops.push({ type: 'remove', text: a[i], oldLine: oldLine++, newLine: null });
    i++;
  }
  while (j < n) {
    ops.push({ type: 'add', text: b[j], oldLine: null, newLine: newLine++ });
    j++;
  }

  const additions = ops.filter((o) => o.type === 'add').length;
  const deletions = ops.filter((o) => o.type === 'remove').length;

  return { lines: ops, additions, deletions };
}

function fallbackDiff(a, b) {
  const ops = [];
  const maxLen = Math.max(a.length, b.length);
  let additions = 0;
  let deletions = 0;
  for (let i = 0; i < maxLen; i++) {
    if (i < a.length && i < b.length && a[i] === b[i]) {
      ops.push({ type: 'equal', text: a[i], oldLine: i + 1, newLine: i + 1 });
    } else {
      if (i < a.length) {
        deletions++;
        ops.push({ type: 'remove', text: a[i], oldLine: i + 1, newLine: null });
      }
      if (i < b.length) {
        additions++;
        ops.push({ type: 'add', text: b[i], oldLine: null, newLine: i + 1 });
      }
    }
  }
  return { lines: ops, additions, deletions };
}
