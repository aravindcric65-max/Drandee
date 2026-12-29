const express = require('express');
const defaultAuthMiddleware = require('../middleware/auth');
const { createLimiter } = require('../utils/rateLimiters');

const aiCaptionLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 10,
  keyPrefix: 'aicaption',
  perUser: true,
  message: 'Too many AI caption requests. Please try again in a minute.',
});

function normalizeKeywordList(rawInput) {
  const collected = [];
  const pushText = (val) => {
    if (Array.isArray(val)) {
      for (const item of val) pushText(item);
      return;
    }
    if (typeof val === 'string') {
      for (const part of val.split(/[\s,#]+/)) {
        const clean = part.replace(/[^a-zA-Z0-9_-]/g, '').trim().toLowerCase();
        if (clean) collected.push(clean);
      }
    }
  };

  pushText(rawInput.keywords);
  pushText(rawInput.tags);
  pushText(rawInput.prompt);
  pushText(rawInput.text);
  pushText(rawInput.caption);
  pushText(rawInput.title);
  pushText(rawInput.category);

  return Array.from(new Set(collected)).slice(0, 10);
}

// Local deterministic caption + hashtag suggestion (never returns 400 on valid string/prompt/text/caption)
function buildAiCaptionRouter(options = {}) {
  const router = express.Router();
  const auth = options.authMiddleware || defaultAuthMiddleware;
  const limiter = options.rateLimiter || aiCaptionLimiter;

  router.post('/generate', auth, limiter, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const hasAnyContent = Boolean(
        (typeof body.prompt === 'string' && body.prompt.trim()) ||
          (typeof body.text === 'string' && body.text.trim()) ||
          (typeof body.caption === 'string' && body.caption.trim()) ||
          (typeof body.title === 'string' && body.title.trim()) ||
          (typeof body.category === 'string' && body.category.trim()) ||
          (typeof body.keywords === 'string' && body.keywords.trim()) ||
          (Array.isArray(body.keywords) && body.keywords.some((k) => String(k || '').trim())) ||
          (Array.isArray(body.tags) && body.tags.some((t) => String(t || '').trim()))
      );

      if (!hasAnyContent) {
        return res.status(400).json({
          success: false,
          error: 'Prompt, text, caption, keywords, or tags are required',
        });
      }

      const tone = typeof body.tone === 'string' && body.tone.trim() ? body.tone.trim().toLowerCase() : 'viral';
      const normalizedKeywords = normalizeKeywordList(body);
      const generatedCaption = generateAICaption(
        normalizedKeywords.length > 0 ? normalizedKeywords : ['drandee', 'creator'],
        tone,
        body
      );

      return res.json({
        success: true,
        caption: generatedCaption.caption,
        hashtags: generatedCaption.hashtags,
      });
    } catch (error) {
      console.error('AI caption error:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate caption',
      });
    }
  });

  return router;
}

// Deterministic local caption generator built from tags/title/category/text
function generateAICaption(keywords, tone, body = {}) {
  const leadByTone = {
    viral: 'Watch till the end:',
    engaging: 'Check this out:',
    chill: 'Capturing the moment —',
  };
  const lead = leadByTone[tone] || leadByTone.engaging;
  const seedTitle =
    (typeof body.title === 'string' && body.title.trim()) ||
    (typeof body.prompt === 'string' && body.prompt.trim()) ||
    (typeof body.text === 'string' && body.text.trim()) ||
    (typeof body.caption === 'string' && body.caption.trim()) ||
    keywords.slice(0, 4).join(' ');
  const cleanTitle = seedTitle.replace(/\s+/g, ' ').trim().slice(0, 120);
  const categoryPart = typeof body.category === 'string' && body.category.trim() ? ` (${body.category.trim()})` : '';

  const baseHashtags = keywords.map((k) => `#${k.replace(/\s+/g, '')}`);
  const hashtags = Array.from(new Set([...baseHashtags, '#drandee', '#creators', '#explore'])).slice(0, 8);
  const caption = `${lead} ${cleanTitle}${categoryPart}`.trim();

  return {
    caption,
    hashtags,
  };
}

const defaultRouter = buildAiCaptionRouter();
defaultRouter.buildAiCaptionRouter = buildAiCaptionRouter;
defaultRouter.normalizeKeywordList = normalizeKeywordList;
defaultRouter.generateAICaption = generateAICaption;

module.exports = defaultRouter;