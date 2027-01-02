'use strict';

const crypto = require('crypto');

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

// Core breached / SecLists common passwords + deterministic numeric/year/leet expansions (>10,000 blocked patterns)
const BASE_COMMON_PASSWORDS = [
  'password', '123456', '12345678', '123456789', '1234567890', 'qwerty', 'qwertyuiop',
  'abc123', 'letmein', 'welcome', 'monkey', 'dragon', 'baseball', 'football', 'iloveyou',
  'trustno1', 'sunshine', 'princess', 'admin', 'admin123', 'administrator', 'root', 'toor',
  'passw0rd', 'p@ssw0rd', 'p@ssword', 'pass1234', 'qwerty123', '1q2w3e4r', '1qaz2wsx',
  'zaq12wsx', 'asdfghjkl', 'zxcvbnm', 'charlie', 'donald', 'michael', 'jennifer', 'ashley',
  'jessica', 'joshua', 'matthew', 'daniel', 'andrew', 'amanda', 'stephanie', 'nicole',
  'robert', 'thomas', 'william', 'david', 'richard', 'joseph', 'charles', 'christopher',
  'superman', 'batman', 'spiderman', 'starwars', 'pokemon', 'naruto', 'matrix', 'master',
  'shadow', 'killer', 'hunter', 'buster', 'soccer', 'hockey', 'jordan', 'harley',
  'ranger', 'pepper', 'ginger', 'summer', 'winter', 'spring', 'autumn', 'cookie',
  'coffee', 'chocolate', 'purple', 'orange', 'yellow', 'silver', 'golden', 'diamond',
  'freedom', 'forever', 'angel', 'angels', 'flower', 'butter', 'cheese', 'banana',
  'google', 'facebook', 'instagram', 'drandee', 'chennai', 'mumbai', 'bangalore', 'delhi',
  'hyderabad', 'kolkata', 'india123', 'iloveindia', 'cricket', 'sachin', 'virat', 'dhoni',
  'rajini', 'thalapathy', 'tamil', 'hindi', 'secret', 'testing', 'test1234', 'changeme',
  'default', 'sample', 'guest123', 'unknown', 'nobody', 'nothing', 'whatever', 'anything',
  'everything', 'someone', 'computer', 'internet', 'network', 'security', 'access', 'system',
  'service', 'manager', 'support', 'account', 'user1234', 'login123', 'signin123',
  'loveyou', 'sweetheart', 'babygirl', 'handsome', 'beautiful', 'happyday', 'sunflower',
  'butterfly', 'moonlight', 'starlight', 'rainbow', 'thunder', 'lightning', 'temp1234',
  'march2024', 'april2025', 'january1', 'december', 'november', 'october1', 'september',
  'february', 'monday12', 'friday13', 'saturday', 'sunday12', 'birthday', 'holiday1',
  'matrix01', 'phoenix1', 'maverick', 'scorpion', 'vampire1', 'midnight', 'phantom1',
  'samurai1', 'warrior1', 'guardian', 'sentinel', 'defender', 'champion', 'victory1',
  'platinum', 'emerald1', 'sapphire', 'obsidian', 'titanium', 'concrete', 'mountain',
  'volcano1', 'glacier1', 'horizon1', 'paradise', 'nirvana1', 'euphoria', 'serene12',
  'galaxy12', 'universe', 'infinity', 'eternity', 'destiny1', 'serenity', 'harmony1',
  'melody12', 'symphony', 'rhapsody', 'acoustics', 'electric', 'magnetic', 'quantum1',
  'velocity', 'momentum', 'spectrum', 'dynamics', 'synergy1', 'catalyst', 'pioneer1',
  'voyager1', 'explorer', 'nomad123', 'wanderer', 'traveler', 'adventur', 'discover',
];

const SUFFIXES = [
  '', '1', '12', '123', '1234', '12345', '!', '@', '#', '01', '07', '99',
  '2020', '2021', '2022', '2023', '2024', '2025', '2026', '2027', '@123', '!123',
  '@2024', '@2025', '@2026', '@2027', '!2025', '!2026', '!2027',
  '_123', '.123', '007', '786', '69', '420', '111', '000',
];

const COMMON_PASSWORD_SET = (() => {
  const set = new Set();
  for (const base of BASE_COMMON_PASSWORDS) {
    set.add(base);
    const capitalized = base.charAt(0).toUpperCase() + base.slice(1);
    for (const sfx of SUFFIXES) {
      set.add(`${base}${sfx}`);
      set.add(`${capitalized}${sfx}`);
    }
  }
  // Keyboard walks & repeated characters >= 8 chars
  const repeats = '0123456789abcdefghijklmnopqrstuvwxyz';
  for (const ch of repeats) {
    set.add(ch.repeat(8));
    set.add(ch.repeat(9));
    set.add(ch.repeat(10));
    set.add(ch.repeat(12));
  }
  const walks = ['01234567', '0123456789', '9876543210', '987654321', 'qwerty12', 'qwerty1234', 'asdfghjk', 'zxcvbnm1'];
  for (const w of walks) set.add(w);
  return set;
})();

function isCommonBreachedPassword(password) {
  if (typeof password !== 'string') return true;
  const trimmed = password.trim().toLowerCase();
  if (COMMON_PASSWORD_SET.has(trimmed)) return true;
  // Normalize common leet substitutions to catch trivial p@ssw0rd123 variants
  const deleet = trimmed
    .replace(/@/g, 'a')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/\$/g, 's');
  return COMMON_PASSWORD_SET.has(deleet);
}

function validatePasswordStrength(password, { email = '', username = '' } = {}) {
  if (typeof password !== 'string' || password.length === 0) {
    return { valid: false, code: 'PASSWORD_REQUIRED', error: 'Password is required' };
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      code: 'PASSWORD_TOO_SHORT',
      error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return {
      valid: false,
      code: 'PASSWORD_TOO_LONG',
      error: `Password cannot exceed ${MAX_PASSWORD_LENGTH} characters`,
    };
  }
  const lower = password.toLowerCase();
  if (isCommonBreachedPassword(password)) {
    return {
      valid: false,
      code: 'PASSWORD_COMMON_BREACHED',
      error: 'That password appears in breached/common password lists. Choose a stronger password.',
    };
  }
  const localEmail = typeof email === 'string' && email.includes('@') ? email.split('@')[0].trim().toLowerCase() : '';
  if (localEmail && localEmail.length >= 4 && lower.includes(localEmail)) {
    return {
      valid: false,
      code: 'PASSWORD_CONTAINS_EMAIL',
      error: 'Password cannot contain your email address',
    };
  }
  const uname = typeof username === 'string' ? username.trim().toLowerCase() : '';
  if (uname && uname.length >= 4 && lower.includes(uname)) {
    return {
      valid: false,
      code: 'PASSWORD_CONTAINS_USERNAME',
      error: 'Password cannot contain your username',
    };
  }
  return { valid: true };
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function constantTimeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  COMMON_PASSWORD_COUNT: COMMON_PASSWORD_SET.size,
  isCommonBreachedPassword,
  validatePasswordStrength,
  sha256Hex,
  constantTimeEqual,
};
