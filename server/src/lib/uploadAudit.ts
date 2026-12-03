/**
 * Pure classification logic for `npm run uploads:audit` (kept separate so it is unit-testable).
 */

export interface StoredFileInfo {
  name: string;
  mtimeMs: number;
}

export interface UploadAuditResult {
  /** Files on disk that no guideline/version row references (and are old enough to not be in-flight uploads). */
  orphaned: StoredFileInfo[];
  /** Unreferenced files younger than the grace period; possibly an upload still being processed. */
  recent: StoredFileInfo[];
  /** Paths referenced by the database that have no file on disk. */
  missing: string[];
}

export function classifyUploads(
  files: StoredFileInfo[],
  referenced: Set<string>,
  now: number,
  minAgeMs: number,
): UploadAuditResult {
  const onDisk = new Set(files.map((f) => f.name));
  const orphaned: StoredFileInfo[] = [];
  const recent: StoredFileInfo[] = [];

  for (const file of files) {
    if (referenced.has(file.name)) continue;
    (now - file.mtimeMs >= minAgeMs ? orphaned : recent).push(file);
  }

  const missing = [...referenced].filter((name) => !onDisk.has(name)).sort();
  return { orphaned, recent, missing };
}
