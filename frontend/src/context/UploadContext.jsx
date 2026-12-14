import { trackEvent } from '../utils/analytics';
import React, { createContext, useContext, useState, useCallback } from 'react';
import { parseApiResponse } from '../utils/apiHelper';

const ALLOWED_MEDIA_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;  // 10 MB
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB
const MAX_POLL_ATTEMPTS = 60;

function resolveMediaMimeType(file) {
  if (!file) return '';
  if (file.type && ALLOWED_MEDIA_TYPES.has(file.type)) {
    return file.type;
  }
  const lower = String(file.name || '').toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return file.type || '';
}

function validateUploadFile(file, label = 'File') {
  if (!file) {
    throw new Error(`${label} is missing.`);
  }
  const mediaType = resolveMediaMimeType(file);
  if (!ALLOWED_MEDIA_TYPES.has(mediaType)) {
    throw new Error(`Unsupported ${label.toLowerCase()} type. Allowed: MP4, WebM, MOV, JPEG, PNG, WebP.`);
  }
  const size = Number(file.size || 0);
  const maxBytes = mediaType.startsWith('image/') ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (!Number.isFinite(size) || size <= 0 || size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`${label} size must be between 1 byte and ${maxMb}MB.`);
  }
  return {
    mediaType,
    fileName: file.name || (mediaType.startsWith('image/') ? 'upload.jpg' : 'upload.mp4'),
    fileSize: size,
  };
}

function postFormDataWithProgress(url, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);

    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      };
    }

    xhr.onload = () => {
      let body = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        body = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && body && body.url) {
        resolve(body);
        return;
      }

      const message =
        body?.message ||
        body?.error?.message ||
        body?.error ||
        `Media upload failed (${xhr.status || 'network error'})`;
      reject(new Error(message));
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading media to storage.'));
    };

    xhr.onabort = () => {
      reject(new Error('Media upload was cancelled.'));
    };

    xhr.send(formData);
  });
}

async function uploadDirectToImageKit(file, onProgress) {
  const { mediaType, fileName, fileSize } = validateUploadFile(file);

  const signatureRes = await fetch('/api/upload/signature', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, fileType: mediaType, fileSize }),
  });

  const sig = await parseApiResponse(signatureRes, 'Upload Signature');
  if (!sig?.publicKey || !sig?.token || !sig?.signature || !sig?.expire) {
    throw new Error('Upload signature response was incomplete.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('fileName', fileName);
  formData.append('publicKey', sig.publicKey);
  formData.append('token', sig.token);
  formData.append('signature', sig.signature);
  formData.append('expire', String(sig.expire));
  formData.append('useUniqueFileName', 'true');
  if (sig.folder) {
    formData.append('folder', sig.folder);
  }

  const ikResult = await postFormDataWithProgress(
    'https://upload.imagekit.io/api/v1/files/upload',
    formData,
    onProgress
  );

  return {
    mediaType,
    fileName,
    fileSize,
    url: ikResult.url,
    fileId: ikResult.fileId,
  };
}

export const UploadContext = createContext({
  uploads: [],
  startUpload: async () => {},
  clearUpload: () => {},
});

export const useUpload = () => useContext(UploadContext);

export const UploadProvider = ({ children }) => {
  const [uploads, setUploads] = useState([]); // Array of { id, progress, stage, error }

  const startUpload = useCallback(async (file, settings = {}, postType = 'video') => {
    const uploadId = Date.now().toString();
    setUploads((prev) => [...prev, { id: uploadId, progress: 0, stage: 'preparing', error: null }]);

    try {
      const { mediaType, fileName, fileSize } = validateUploadFile(file);

      // 1. Upload primary media directly to ImageKit using short-lived signature
      setUploads((prev) => prev.map((u) => (u.id === uploadId ? { ...u, stage: 'uploading', progress: 0 } : u)));

      const mediaUpload = await uploadDirectToImageKit(file, (progress) => {
        setUploads((prev) => prev.map((u) => (u.id === uploadId ? { ...u, progress } : u)));
      });

      setUploads((prev) => prev.map((u) => (u.id === uploadId ? { ...u, progress: 100, stage: 'processing' } : u)));

      // 2. Upload optional custom cover image directly to ImageKit (never persist blob: URLs)
      let persistentThumbnailUrl = null;
      if (settings?.coverFile) {
        const coverUpload = await uploadDirectToImageKit(settings.coverFile);
        persistentThumbnailUrl = coverUpload.url;
      } else {
        const candidateThumb = settings?.thumbnail_url || settings?.cover;
        if (typeof candidateThumb === 'string' && /^https:\/\//i.test(candidateThumb)) {
          persistentThumbnailUrl = candidateThumb;
        }
      }

      // 3. Register session + verified ImageKit storage URL on backend
      const sessionRes = await fetch('/api/upload/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaType, fileName, fileSize }),
      });

      const sessionData = await parseApiResponse(sessionRes, 'Upload Session');
      const { sessionId } = sessionData.data || sessionData;

      const completeRes = await fetch(`/api/upload/session/${sessionId}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storageUrl: mediaUpload.url,
          fileId: mediaUpload.fileId,
          processingMetadata: {
            thumbnailUrl: persistentThumbnailUrl,
            aspectRatio: settings?.aspectRatio || '9:16',
          },
        }),
      });
      const completeData = await parseApiResponse(completeRes, 'Session Complete');

      // 4. Only poll if backend still marks the session as processing
      let isReady = completeData?.data?.status === 'ready';
      let attempts = 0;
      while (!isReady) {
        if (attempts >= MAX_POLL_ATTEMPTS) {
          throw new Error('Upload processing timed out. Please try again.');
        }
        attempts += 1;
        await new Promise((r) => setTimeout(r, 2000));

        const statusRes = await fetch(`/api/upload/session/${sessionId}/status`);
        if (statusRes.ok) {
          const statusData = await parseApiResponse(statusRes, 'Check Status');
          if (statusData.data?.status === 'ready') {
            isReady = true;
          } else if (statusData.data?.status === 'failed') {
            throw new Error(statusData.data.error_message || 'Video processing failed');
          }
        }
      }

      // 5. Create post
      const postRes = await fetch('/api/upload/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          type: postType,
          caption: settings?.caption,
          hashtags: settings?.hashtags || [],
          visibility: settings?.privacy || 'public',
        }),
      });

      const postData = await parseApiResponse(postRes, 'Create Post');

      if (postData.data) {
        window.dispatchEvent(new CustomEvent('new_post_published', { detail: postData.data }));
        // GA4: post_published fires ONLY after the server confirms creation.
        // Map legacy 'photo' to 'image'; drop unknown content_type values.
        const mappedType = postType === 'photo' ? 'image' : postType;
        const allowedTypes = ['video', 'text', 'image', 'carousel'];
        if (allowedTypes.includes(mappedType)) {
          trackEvent('post_published', { content_type: mappedType });
        } else {
          trackEvent('post_published');
        }
      }

      setUploads((prev) => prev.map((u) => (u.id === uploadId ? { ...u, stage: 'completed' } : u)));

      setTimeout(() => {
        setUploads((prev) => prev.filter((u) => u.id !== uploadId));
      }, 5000);
    } catch (err) {
      console.error('Background Upload Error:', err);
      setUploads((prev) =>
        prev.map((u) => (u.id === uploadId ? { ...u, error: err.message || 'Upload failed', stage: 'failed' } : u))
      );
    }
  }, []);

  const clearUpload = useCallback((id) => {
    setUploads((prev) => prev.filter((u) => u.id !== id));
  }, []);

  return (
    <UploadContext.Provider value={{ uploads, startUpload, clearUpload }}>
      {children}
    </UploadContext.Provider>
  );
};
