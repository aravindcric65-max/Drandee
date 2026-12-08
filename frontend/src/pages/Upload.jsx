import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import VideoUploadStudio from '../components/studio/VideoUploadStudio';
import TextPostStudio from '../components/studio/TextPostStudio';
import CreateChoice from '../components/studio/CreateChoice';

const Upload = () => {
  const navigate = useNavigate();
  const [studioMode, setStudioMode] = useState(null); // null | 'choice' | 'video' | 'text'
  React.useEffect(() => { document.title = 'Upload — Drandee'; }, []);

  return (
    <div className="h-[100dvh] overflow-y-auto bg-[var(--bg-primary)] lg:pl-[240px] pb-[calc(80px+env(safe-area-inset-bottom))] lg:pb-12">
      {(!studioMode || studioMode === 'choice') && <>
      {/* Header */}
      <header className="sticky top-0 z-40 bg-[var(--bg-primary)]/90 backdrop-blur-lg border-b border-[var(--border)] pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <h1 className="text-xl font-bold text-[var(--text-primary)]">Create</h1>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStudioMode('text')}
                className="px-4 py-2 min-h-[44px] bg-[var(--bg-secondary)] border border-[var(--border)] text-[var(--text-primary)] font-semibold rounded-full hover:bg-[var(--border-light)] transition-all active:scale-98"
              >
                Create Text
              </button>
              <button
                type="button"
                onClick={() => setStudioMode('video')}
                className="px-4 py-2 min-h-[44px] bg-gradient-to-r from-primary to-secondary text-white font-semibold rounded-full hover:opacity-90 transition-all active:scale-98"
              >
                Create Video
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-12">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center"
        >
          {/* Icon */}
          <div className="w-16 h-16 sm:w-24 sm:h-24 mx-auto mb-4 sm:mb-6 rounded-full bg-gradient-to-br from-primary/20 to-secondary/20 flex items-center justify-center">
            <svg
              className="w-8 h-8 sm:w-12 sm:h-12 text-primary"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M15 10l4.553-2.276A1 1 0 0 1 21 8.723v6.554a1 1 0 0 1-1.447.894L15 14M3 8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
              />
            </svg>
          </div>

          {/* Title */}
          <h2 className="text-2xl sm:text-4xl font-bold text-[var(--text-primary)] mb-3 sm:mb-4">
            Create & Share Posts
          </h2>

          {/* Subtitle */}
          <p className="text-[var(--text-muted)] text-base sm:text-lg mb-6 sm:mb-8 max-w-2xl mx-auto">
            Share videos, photos, or write a text post with hashtags for your followers.
          </p>

          {/* CTA Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setStudioMode('choice')}
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 sm:px-8 sm:py-4 min-h-[44px] w-full sm:w-auto bg-gradient-to-r from-primary to-secondary text-white font-semibold rounded-xl hover:opacity-90 transition-all active:scale-98 shadow-lg shadow-primary/25"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 4v16m8-8H4"
                />
              </svg>
              Start Creating
            </button>
            <button
              type="button"
              onClick={() => setStudioMode('text')}
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 sm:px-8 sm:py-4 min-h-[44px] w-full sm:w-auto bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--text-primary)] font-semibold rounded-xl hover:bg-[var(--bg-secondary)] transition-all active:scale-98"
            >
              Write Text Post
            </button>
          </div>

          {/* Features */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 mt-10 sm:mt-16">
            {[
              {
                icon: (
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.276A1 1 0 0 1 21 8.723v6.554a1 1 0 0 1-1.447.894L15 14M3 8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                  </svg>
                ),
                title: 'Upload Videos',
                description: 'Upload up to 500MB in MP4, MOV, or WebM format',
              },
              {
                icon: (
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                  </svg>
                ),
                title: 'Add Music',
                description: 'Choose from our library of royalty-free tracks',
              },
              {
                icon: (
                  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 8h10M7 12H4m1 0a1 1 0 110 2H6a1 1 0 110-2H6zm1 0a1 1 0 110 2h-1a1 1 0 110-2h1zm1 0a1 1 0 110 2H9a1 1 0 110-2h1zM19 12a1 1 0 110 2h-1a1 1 0 110-2h1zm1 0a1 1 0 110 2h-1a1 1 0 110-2h1zm-9-8a1 1 0 110 2H9a1 1 0 110-2h1zm1 0a1 1 0 110 2h-1a1 1 0 110-2h1z" />
                  </svg>
                ),
                title: 'Smart Captions',
                description: 'AI-powered caption suggestions and hashtags',
              },
            ].map((feature, index) => (
              <motion.div
                key={index}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: index * 0.1 }}
                className="bg-[var(--bg-elevated)] rounded-2xl p-6 border border-[var(--border)]"
              >
                <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-4">
                  {feature.icon}
                </div>
                <h3 className="text-[var(--text-primary)] font-semibold text-lg mb-2">
                  {feature.title}
                </h3>
                <p className="text-[var(--text-muted)]">{feature.description}</p>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </main>
      </>}

      <CreateChoice
        isOpen={studioMode === 'choice'}
        onClose={() => setStudioMode(null)}
        onSelectType={(type) => {
          if (type === 'text') setStudioMode('text');
          else setStudioMode('video');
        }}
      />

      {/* Upload Studio Modals */}
      <AnimatePresence>
        {studioMode === 'video' && (
          <VideoUploadStudio onClose={() => setStudioMode(null)} />
        )}
        {studioMode === 'text' && (
          <TextPostStudio
            onClose={() => setStudioMode(null)}
            onPublished={() => navigate('/feed')}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default Upload;