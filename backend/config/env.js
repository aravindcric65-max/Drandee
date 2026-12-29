'use strict';

require('dotenv').config();
const { logger } = require('../utils/logger');
const { getSiteUrl } = require('./site');
const {
  cleanEnvString,
  decodeSupabaseKeyRole,
  formatKeyPrefix,
  isValidServiceKey,
  resolveStorageConfig,
} = require('../lib/storageSupabase');

const REQUIRED_VARS = [
  'DATABASE_URL',
  'JWT_SECRET',
];

const STRING_ENV_VARS_TO_TRIM = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_BUCKET',
  'ADMIN_UIDS',
  'ADMIN_FIREBASE_UIDS',
  'FRONTEND_URL',
  'ALLOWED_ORIGINS',
  'REDIS_URL',
  'JWT_SECRET',
  'DATABASE_URL',
];

function sanitizeStringEnvVars() {
  for (const name of STRING_ENV_VARS_TO_TRIM) {
    if (process.env[name] !== undefined) {
      let cleaned = cleanEnvString(process.env[name]);
      if (name === 'SUPABASE_URL') {
        cleaned = cleaned.replace(/\/+$/, '');
      }
      process.env[name] = cleaned;
    }
  }
}

function validateEnv() {
  sanitizeStringEnvVars();
  const missingRequired = [];

  for (const varName of REQUIRED_VARS) {
    if (!process.env[varName] || String(process.env[varName]).trim() === '') {
      missingRequired.push(varName);
    }
  }

  if (missingRequired.length > 0) {
    const errorMsg = `FATAL: Missing required environment variables: ${missingRequired.join(', ')}`;
    logger.fatal({ missing: missingRequired }, errorMsg);
    console.error(errorMsg);
    process.exit(1);
  }

  // Warn about optional services
  if (!process.env.REDIS_URL) {
    logger.warn('Redis disabled (REDIS_URL absent); caching and velocity signals disabled');
  }

  const hasFirebaseCreds = process.env.FIREBASE_PROJECT_ID &&
    (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || (process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY));
  if (!hasFirebaseCreds) {
    logger.warn('Firebase credentials absent; phone/social auth features will use dev fallback');
  }

  const hasImageKit = process.env.IMAGEKIT_PUBLIC_KEY && process.env.IMAGEKIT_PRIVATE_KEY && process.env.IMAGEKIT_URL_ENDPOINT;
  if (!hasImageKit) {
    logger.warn('ImageKit credentials absent; upload features will use local storage fallback');
  }

  const nodeEnv = process.env.NODE_ENV || 'development';
  const siteUrl = getSiteUrl();

  const rawSupabaseUrl = cleanEnvString(process.env.SUPABASE_URL).replace(/\/+$/, '');
  const rawServiceKey = cleanEnvString(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const keyRole = decodeSupabaseKeyRole(rawServiceKey);
  const keyPrefix = formatKeyPrefix(rawServiceKey);

  if (rawSupabaseUrl) {
    try {
      resolveStorageConfig({
        SUPABASE_URL: rawSupabaseUrl,
        SUPABASE_SERVICE_ROLE_KEY: rawServiceKey,
        SUPABASE_BUCKET: process.env.SUPABASE_BUCKET,
      });
    } catch (err) {
      console.warn(`⚠️ Invalid SUPABASE_URL (${err?.message || 'INVALID_URL'}). Storage will be disabled.`);
      logger.warn({ reason: err?.reason || 'INVALID_URL' }, 'Invalid SUPABASE_URL');
    }
  }

  if (rawServiceKey && !isValidServiceKey(rawServiceKey)) {
    console.warn(`⚠️ Supabase key role is ${keyRole}. Storage will be disabled.`);
    console.warn('   Fix: paste the service_role/secret key from Supabase.');
    logger.warn({ keyRole, keyPrefix }, `Supabase key role is ${keyRole}. Storage will be disabled.`);
  } else if (nodeEnv === 'production' && (!rawSupabaseUrl || !rawServiceKey)) {
    const missingStorage = [];
    if (!rawSupabaseUrl) missingStorage.push('SUPABASE_URL');
    if (!rawServiceKey) missingStorage.push('SUPABASE_SERVICE_ROLE_KEY');
    console.warn(
      `⚠️ Supabase Storage incomplete (missing: ${missingStorage.join(', ')}). Storage will be disabled.`
    );
    logger.warn(
      { missing: missingStorage, keyRole, keyPrefix },
      `Supabase Storage incomplete: missing ${missingStorage.join(', ')}`
    );
  }

  return {
    PORT: Number(process.env.PORT) || 5000,
    NODE_ENV: nodeEnv,
    SITE_URL: siteUrl,
    FRONTEND_URL: process.env.FRONTEND_URL || (nodeEnv === 'production' ? siteUrl : 'http://localhost:3000'),
    JWT_SECRET: process.env.JWT_SECRET,
    DATABASE_URL: process.env.DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
  };
}

module.exports = { validateEnv };
