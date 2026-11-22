/**
 * Task 5 input normalization and trimming.
 * Email is lowercased and outer-trimmed.
 * Password letter case is preserved; leading/trailing whitespace is removed.
 */
export function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function trimPassword(value) {
  return typeof value === "string" ? value.trim() : "";
}

