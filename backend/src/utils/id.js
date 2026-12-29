const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateStudyOsId() {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `SOS-${code}`;
}

function normalizeUsername(raw) {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 24);
}

function isValidUsername(username) {
  return typeof username === 'string' && /^[a-z0-9_]{3,24}$/.test(username);
}

function orderedPair(id1, id2) {
  return id1 < id2 ? [id1, id2] : [id2, id1];
}

module.exports = { generateStudyOsId, normalizeUsername, isValidUsername, orderedPair };
