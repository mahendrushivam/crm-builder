/**
 * Audits the upload directory against the database (defect D5 and D2 follow-up).
 *
 *   npm run uploads:audit --workspace server                 # report only (default, safe)
 *   npm run uploads:audit --workspace server -- --quarantine # move orphaned files to <UPLOAD_DIR>/_quarantine/<timestamp>/
 *
 * Reports:
 *  - orphaned files: on disk but referenced by no guideline or version (e.g. leftovers from deletes
 *    before M0, or uploads lost to the D4 race; review before purging the quarantine folder),
 *  - missing files: referenced by the database but absent on disk,
 *  - disallowed files: referenced files that would fail today's upload allowlist. They are already
 *    served safely (forced download / text/plain), but an admin may want to replace them.
 * Nothing is ever deleted by this script. It inspects the local upload directory (STORAGE_DRIVER=local).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { db, queryClient } from '../db/index.js';
import { guidelineVersions } from '../db/schema.js';
import { env } from '../env.js';
import { detectUploadType, readHead } from '../lib/fileTypes.js';
import { classifyUploads, type StoredFileInfo } from '../lib/uploadAudit.js';

const MIN_AGE_MS = 60 * 60 * 1000; // ignore files younger than 1h: they may be in-flight uploads
const quarantine = process.argv.includes('--quarantine');

const entries = await fs.readdir(env.uploadDir, { withFileTypes: true });
const files: StoredFileInfo[] = [];
for (const entry of entries) {
  if (!entry.isFile() || entry.name.startsWith('.')) continue;
  const stat = await fs.stat(path.join(env.uploadDir, entry.name));
  files.push({ name: entry.name, mtimeMs: stat.mtimeMs });
}

// Every file belongs to a version (M6 removed the copies on `guidelines`).
const archived = await db.select({ filePath: guidelineVersions.filePath }).from(guidelineVersions);
const referenced = new Set(archived.map((r) => r.filePath));

const { orphaned, recent, missing } = classifyUploads(files, referenced, Date.now(), MIN_AGE_MS);

const disallowed: string[] = [];
for (const name of referenced) {
  if (missing.includes(name)) continue;
  const originalName = name.replace(/^[0-9a-f-]{36}-/i, '');
  const head = await readHead(path.join(env.uploadDir, name));
  if (!detectUploadType(originalName, head)) disallowed.push(name);
}

const bytes = (list: StoredFileInfo[]) =>
  Promise.all(list.map((f) => fs.stat(path.join(env.uploadDir, f.name)).then((s) => s.size))).then(
    (sizes) => sizes.reduce((a, b) => a + b, 0),
  );

console.log(`Upload directory: ${path.resolve(env.uploadDir)}`);
console.log(`Files on disk: ${files.length} · referenced by database: ${referenced.size}\n`);
console.log(
  `Orphaned (unreferenced, older than 1h): ${orphaned.length} (${((await bytes(orphaned)) / 1024 / 1024).toFixed(1)} MB)`,
);
for (const f of orphaned) console.log(`  ${f.name}  modified ${new Date(f.mtimeMs).toISOString()}`);
if (recent.length) console.log(`Unreferenced but recent (skipped): ${recent.length}`);
console.log(`Missing on disk (referenced by database): ${missing.length}`);
for (const m of missing) console.log(`  ${m}`);
console.log(`Stored before the allowlist and not an allowed type: ${disallowed.length}`);
for (const d of disallowed) console.log(`  ${d}`);

if (quarantine && orphaned.length > 0) {
  const target = path.join(
    env.uploadDir,
    '_quarantine',
    new Date().toISOString().replace(/[:.]/g, '-'),
  );
  await fs.mkdir(target, { recursive: true });
  for (const f of orphaned)
    await fs.rename(path.join(env.uploadDir, f.name), path.join(target, f.name));
  console.log(
    `\nMoved ${orphaned.length} orphaned file(s) to ${target}. Review, then delete that folder.`,
  );
} else if (orphaned.length > 0) {
  console.log('\nDry run. Re-run with --quarantine to move orphaned files aside.');
}

await queryClient.end();
