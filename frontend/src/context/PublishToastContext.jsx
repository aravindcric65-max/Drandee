import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

const listeners = new Set();
let nextToastId = 1;

export const publishToast = {
  show(options = {}) {
    const item = {
      id: `pt-${Date.now()}-${nextToastId++}`,
      type: options.type === 'error' ? 'error' : 'success',
      title: options.title || (options.type === 'error' ? "Couldn't publish. Tap to retry." : 'Posted · Your video is live'),
      action: options.action || null,
      postId: options.postId ?? null,
      durationMs: Number(options.durationMs) > 0 ? Number(options.durationMs) : 4000,
    };

    if (item.type === 'success' && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('publish_notification', {
          detail: {
            id: item.id,
            title: item.title,
            postId: item.postId,
          },
        })
      );
    }

    for (const listener of listeners) {
      listener({ action: 'show', toast: item });
    }
    return item.id;
  },
  dismiss(id) {
    for (const listener of listeners) {
      listener({ action: 'dismiss', id });
    }
  },
};

const PublishToastContext = createContext({
  toasts: [],
  show: publishToast.show,
  dismiss: publishToast.dismiss,
});

export function PublishToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const timers = new Map();

    const handleEvent = (evt) => {
      if (evt.action === 'show' && evt.toast) {
        setToasts([evt.toast]);
        for (const tid of timers.values()) clearTimeout(tid);
        timers.clear();
        const tid = setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== evt.toast.id));
          timers.delete(evt.toast.id);
        }, evt.toast.durationMs || 4000);
        timers.set(evt.toast.id, tid);
      } else if (evt.action === 'dismiss') {
        if (evt.id && timers.has(evt.id)) {
          clearTimeout(timers.get(evt.id));
          timers.delete(evt.id);
        }
        setToasts((prev) => (evt.id ? prev.filter((t) => t.id !== evt.id) : []));
      }
    };

    listeners.add(handleEvent);
    return () => {
      listeners.delete(handleEvent);
      for (const tid of timers.values()) clearTimeout(tid);
      timers.clear();
    };
  }, []);

  const show = useCallback((opts) => publishToast.show(opts), []);
  const dismiss = useCallback((id) => publishToast.dismiss(id), []);

  return (
    <PublishToastContext.Provider value={{ toasts, show, dismiss }}>
      {children}
    </PublishToastContext.Provider>
  );
}

export function usePublishToast() {
  return useContext(PublishToastContext);
}
