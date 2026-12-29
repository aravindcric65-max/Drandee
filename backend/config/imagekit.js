'use strict';

require('dotenv').config();

let cachedClient = null;

function getCredentials() {
  return {
    publicKey: process.env.IMAGEKIT_PUBLIC_KEY,
    privateKey: process.env.IMAGEKIT_PRIVATE_KEY,
    urlEndpoint: process.env.IMAGEKIT_URL_ENDPOINT,
  };
}

function isConfigured() {
  const { publicKey, privateKey, urlEndpoint } = getCredentials();
  return Boolean(publicKey && privateKey && urlEndpoint);
}

/**
 * Lazy factory: only requires the `imagekit` npm package and constructs
 * the client when all IMAGEKIT_* environment variables are present.
 */
function getImageKit() {
  if (!isConfigured()) {
    return null;
  }
  if (!cachedClient) {
    const { publicKey, privateKey, urlEndpoint } = getCredentials();
    try {
      const ImageKit = require('imagekit');
      cachedClient = new ImageKit({
        publicKey,
        privateKey,
        urlEndpoint,
      });
    } catch (err) {
      if (err && err.code === 'MODULE_NOT_FOUND') {
        return null;
      }
      throw err;
    }
  }
  return cachedClient;
}

const testConnection = async () => {
  const client = getImageKit();
  if (!client) {
    return false;
  }
  try {
    await client.listFiles({ limit: 1 });
    return true;
  } catch {
    return false;
  }
};

const getUploadParameters = (options = {}) => {
  const client = getImageKit();
  if (!client) {
    throw new Error('ImageKit is retired and not configured');
  }
  const {
    fileName = 'upload',
    folder = '/uploads',
    useUniqueFileName = true,
    tags = [],
    customCoordinates = null,
    responseTransformation = null,
  } = options;

  return client.getUploadParameters({
    upload: {
      fileName,
      folder,
      useUniqueFileName,
      tags,
      customCoordinates,
      responseTransformation,
    },
  });
};

const getAuthenticationParameters = (options = {}) => {
  const client = getImageKit();
  if (!client) {
    throw new Error('ImageKit is retired and not configured');
  }
  const {
    path = '/',
    expiryInSeconds = 3600,
  } = options;

  return client.getAuthenticationParameters(path, expiryInSeconds);
};

module.exports = {
  getImageKit,
  isConfigured,
  getUploadParameters,
  getAuthenticationParameters,
  testConnection,
  upload: (...args) => {
    const client = getImageKit();
    if (!client) {
      return Promise.reject(new Error('ImageKit is retired and not configured'));
    }
    return client.upload(...args);
  },
  getFileDetails: (...args) => {
    const client = getImageKit();
    if (!client) {
      return Promise.reject(new Error('ImageKit is retired and not configured'));
    }
    return client.getFileDetails(...args);
  },
};
