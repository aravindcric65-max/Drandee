import { isMediaFailed, resolveMediaUrl } from './mediaUrl';

const VIDEO_URL_RE = /\.(mp4|webm|mov|m3u8)(\?|$)/i;

export function isVideoAssetUrl(url) {
  return typeof url === 'string' && VIDEO_URL_RE.test(url.trim());
}

function cleanThumbImage(raw) {
  const resolved = resolveMediaUrl(raw);
  if (!resolved || isVideoAssetUrl(resolved) || isMediaFailed(resolved)) {
    return null;
  }
  if (resolved.includes('via.placeholder.com')) {
    return resolved.replace('via.placeholder.com', 'placehold.co');
  }
  return resolved;
}

function extractFirstArrayImage(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  for (const entry of list) {
    if (!entry) continue;
    if (typeof entry === 'string') {
      const cleaned = cleanThumbImage(entry);
      if (cleaned) return cleaned;
    } else if (typeof entry === 'object') {
      const cand = cleanThumbImage(
        entry.thumbnailUrl || entry.thumbnail_url || entry.url || entry.imageUrl || entry.image_url
      );
      if (cand) return cand;
    }
  }
  return null;
}

/**
 * Returns deterministic post thumbnail sources { src, fallbackSrc, videoSrc }.
 * NEVER falls back to creator avatar / profilePic fields.
 */
export function getPostThumbSources(post) {
  if (!post || typeof post !== 'object') {
    return { src: null, fallbackSrc: null, videoSrc: null };
  }

  const imageCandidates = [
    cleanThumbImage(post.content?.thumbnailUrl),
    cleanThumbImage(post.content?.thumbnail_url),
    cleanThumbImage(post.thumbnailUrl),
    cleanThumbImage(post.thumbnail_url),
    cleanThumbImage(post.thumbnail),
    cleanThumbImage(post.posterUrl),
    cleanThumbImage(post.poster_url),
    cleanThumbImage(post.content?.imageUrl),
    cleanThumbImage(post.content?.image_url),
    cleanThumbImage(post.imageUrl),
    cleanThumbImage(post.image_url),
    cleanThumbImage(post.coverUrl),
    cleanThumbImage(post.cover_url),
    extractFirstArrayImage(post.content?.images),
    extractFirstArrayImage(post.images),
    extractFirstArrayImage(post.content?.media),
    extractFirstArrayImage(post.media),
    cleanThumbImage(post.mediaUrl),
    cleanThumbImage(post.media_url),
  ].filter(Boolean);

  const uniqueImages = [];
  for (const img of imageCandidates) {
    if (!uniqueImages.includes(img)) {
      uniqueImages.push(img);
    }
  }

  const rawMediaFallback = post.mediaUrl || post.media_url || null;
  const videoCandidates = [
    post.content?.videoUrl,
    post.content?.video_url,
    post.videoUrl,
    post.video_url,
    isVideoAssetUrl(rawMediaFallback) ? rawMediaFallback : null,
  ];

  let videoSrc = null;
  for (const rawVid of videoCandidates) {
    const resolved = resolveMediaUrl(rawVid);
    if (resolved && !isMediaFailed(resolved)) {
      videoSrc = resolved;
      break;
    }
  }

  return {
    src: uniqueImages[0] || null,
    fallbackSrc: uniqueImages[1] || null,
    videoSrc,
  };
}

export default getPostThumbSources;
