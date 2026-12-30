// CLI helper: convert a local StudyOS v1 BACKUP.json into normalized StudyOS v4 JSON
// Usage: node scripts/convert-v1-to-v4.mjs <input.json> <output.json>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { normalizeBackupPayload } = require('../backend/src/services/migrationService');

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  console.error('Usage: node scripts/convert-v1-to-v4.mjs <input.json> <output.json>');
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(path.resolve(inputPath), 'utf8'));
const normalized = normalizeBackupPayload(raw);
const out = {
  version: 2,
  convertedFrom: 'studyos-v1',
  convertedAt: new Date().toISOString(),
  student: { name: normalized.name, targetYear: normalized.targetYear },
  data: normalized
};
fs.writeFileSync(path.resolve(outputPath), JSON.stringify(out, null, 2), 'utf8');
console.log(
  `Converted successfully -> ${outputPath} ` +
  `(${normalized.subjects.length} subjects, ${normalized.sessions.length} sessions, ` +
  `${normalized.chapters.length} chapters, ${normalized.tests.length} tests, ` +
  `${normalized.milestones.length} milestones, ${normalized.xpLedger.length} XP entries)`
);
