import { useState, useCallback } from 'react';
import { parseApiResponse } from '../utils/apiHelper';

const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm'];
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB

const useVideoUpload = () => {
  const [uploadState, setUploadState] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [uploadSpeed, setUploadSpeed] = useState(null);
  const [mediaId, setMediaId] = useState(null);

  const uploadVideo = useCallback(async (file, metadata) => {
    try {
      setUploadState('validating');
      setError(null);

      if (!file || !ALLOWED_VIDEO_TYPES.includes(file.type)) {
        throw new Error('Invalid file type. Allowed video formats: MP4, WebM.');
      }

      if (file.size <= 0 || file.size > MAX_VIDEO_BYTES) {
        throw new Error('File size exceeds 100 MB limit.');
      }

      setUploadState('requesting_signature');

      // Get short-lived upload signature from backend (never holds private key on client)
      const signatureResponse = await fetch('/api/upload/signature', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fileName: file.name,
          fileSize: file.size,
          fileType: file.type,
        }),
      });

      const { token, signature, expire, publicKey, folder } = await parseApiResponse(
        signatureResponse,
        'Upload Signature'
      );

      setUploadState('uploading');
      setProgress(0);

      // Direct client upload to ImageKit using short-lived HMAC-SHA1 signature
      const formData = new FormData();
      formData.append('file', file);
      formData.append('fileName', file.name || `video_${Date.now()}.mp4`);
      formData.append('publicKey', publicKey);
      formData.append('signature', signature);
      formData.append('expire', String(expire));
      formData.append('token', token);
      formData.append('useUniqueFileName', 'true');
      if (folder) {
        formData.append('folder', folder);
      }

      const uploadResponse = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
        method: 'POST',
        body: formData,
      });

      const uploadResult = await parseApiResponse(uploadResponse, 'ImageKit Upload');
      setMediaId(uploadResult.fileId);
      setUploadState('uploaded');
      setProgress(100);

      // Save metadata to backend
      setUploadState('processing');
      const metadataResponse = await fetch('/api/media', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mediaId: uploadResult.fileId,
          videoUrl: uploadResult.url,
          ...metadata,
        }),
      });

      await parseApiResponse(metadataResponse, 'Save Metadata');

      setUploadState('completed');
      return { success: true, mediaId: uploadResult.fileId, url: uploadResult.url };
    } catch (err) {
      setUploadState('failed');
      setError(err.message);
      return { success: false, error: err.message };
    }
  }, []);

  const cancelUpload = useCallback(() => {
    setUploadState('cancelled');
    setProgress(0);
  }, []);

  const pauseUpload = useCallback(() => {}, []);

  const resumeUpload = useCallback(() => {}, []);

  const resetUpload = useCallback(() => {
    setUploadState('idle');
    setProgress(0);
    setError(null);
    setUploadSpeed(null);
    setMediaId(null);
  }, []);

  return {
    uploadState,
    progress,
    error,
    uploadSpeed,
    mediaId,
    uploadVideo,
    cancelUpload,
    pauseUpload,
    resumeUpload,
    resetUpload,
  };
};

export default useVideoUpload;
