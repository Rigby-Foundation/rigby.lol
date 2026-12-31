export interface DiffLine {
  type: "context" | "add" | "del";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface DiffResult {
  lines: DiffLine[];
  additions: number;
  deletions: number;
}

/**
 * Clean line-level LCS diff with fallback for very large files (>2000 lines)
 * so the browser never stalls.
 */
export function computeLineDiff(beforeText: string, afterText: string): DiffResult {
  const a = beforeText === "" ? [] : beforeText.replace(/\r\n/g, "\n").split("\n");
  const b = afterText === "" ? [] : afterText.replace(/\r\n/g, "\n").split("\n");

  // Trim common prefix and suffix to shrink DP table dramatically
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  const lines: DiffLine[] = [];
  let additions = 0;
  let deletions = 0;

  for (let i = 0; i < prefix; i++) {
    lines.push({ type: "context", oldLine: i + 1, newLine: i + 1, text: a[i] });
  }

  const n = midA.length;
  const m = midB.length;

  if (n * m > 4_000_000) {
    // Fast fallback for giant inputs
    for (let i = 0; i < n; i++) {
      lines.push({ type: "del", oldLine: prefix + i + 1, newLine: null, text: midA[i] });
      deletions++;
    }
    for (let j = 0; j < m; j++) {
      lines.push({ type: "add", oldLine: null, newLine: prefix + j + 1, text: midB[j] });
      additions++;
    }
  } else {
    const dp = new Int32Array((n + 1) * (m + 1));
    const stride = m + 1;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        lines.push({
          type: "context",
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: midA[i],
        });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        lines.push({ type: "del", oldLine: prefix + i + 1, newLine: null, text: midA[i] });
        deletions++;
        i++;
      } else {
        lines.push({ type: "add", oldLine: null, newLine: prefix + j + 1, text: midB[j] });
        additions++;
        j++;
      }
    }
    while (i < n) {
      lines.push({ type: "del", oldLine: prefix + i + 1, newLine: null, text: midA[i] });
      deletions++;
      i++;
    }
    while (j < m) {
      lines.push({ type: "add", oldLine: null, newLine: prefix + j + 1, text: midB[j] });
      additions++;
      j++;
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oldIdx = a.length - suffix + k;
    const newIdx = b.length - suffix + k;
    lines.push({ type: "context", oldLine: oldIdx + 1, newLine: newIdx + 1, text: a[oldIdx] });
  }

  return { lines, additions, deletions };
}
