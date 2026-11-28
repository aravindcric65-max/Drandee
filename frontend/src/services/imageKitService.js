import { parseApiResponse } from '../utils/apiHelper';

class ImageKitService {
  async getUploadSignature(fileName, fileType, fileSize) {
    try {
      const response = await fetch('/api/upload/signature', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fileName,
          fileType,
          fileSize,
        }),
      });

      const data = await parseApiResponse(response, 'Upload Signature');
      return {
        success: true,
        token: data.token,
        signature: data.signature,
        expire: data.expire,
        publicKey: data.publicKey,
        folder: data.folder,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  async uploadFile(file, authParams) {
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('fileName', file.name || `upload_${Date.now()}`);
      formData.append('publicKey', authParams.publicKey);
      formData.append('token', authParams.token);
      formData.append('signature', authParams.signature);
      formData.append('expire', String(authParams.expire));
      formData.append('useUniqueFileName', 'true');
      if (authParams.folder) {
        formData.append('folder', authParams.folder);
      }

      const response = await fetch('https://upload.imagekit.io/api/v1/files/upload', {
        method: 'POST',
        body: formData,
      });

      const result = await parseApiResponse(response, 'ImageKit Upload');
      return {
        success: true,
        fileId: result.fileId,
        url: result.url,
        thumbnailUrl: result.thumbnailUrl,
        fileType: result.fileType,
        size: result.size,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  async uploadVideo(file, metadata = {}) {
    const signatureResult = await this.getUploadSignature(
      file.name,
      file.type,
      file.size
    );

    if (!signatureResult.success) {
      return signatureResult;
    }

    const uploadResult = await this.uploadFile(file, signatureResult);

    if (!uploadResult.success) {
      return uploadResult;
    }

    const metadataResult = await this.saveMetadata({
      mediaId: uploadResult.fileId,
      videoUrl: uploadResult.url,
      ...metadata,
    });

    return {
      success: true,
      ...uploadResult,
      metadata: metadataResult,
    };
  }

  async saveMetadata(metadata) {
    try {
      const response = await fetch('/api/media', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(metadata),
      });

      const data = await parseApiResponse(response, 'Save Metadata');
      return {
        success: true,
        media: data.media,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  getUrl(url, transformations = []) {
    const ikParams = transformations
      .map((t) => `${t.key}-${t.value}`)
      .join(',');

    if (url.includes('?')) {
      return `${url}&ik-sdk-version=1&tr=${ikParams}`;
    }
    return `${url}?ik-sdk-version=1&tr=${ikParams}`;
  }
}

const imageKitService = new ImageKitService();
export default imageKitService;
