import React from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { usePublishToast } from '../../context/PublishToastContext';
import './PublishToast.css';

export default function PublishToast() {
  const navigate = useNavigate();
  const { toasts, dismiss } = usePublishToast();

  if (!toasts || toasts.length === 0) return null;

  return (
    <div className="publish-toast-host" aria-live="polite" aria-atomic="true">
      {toasts.map((toast) => {
        const isError = toast.type === 'error';
        const handleBannerClick = () => {
          dismiss(toast.id);
          if (typeof toast.action?.onClick === 'function') {
            toast.action.onClick();
          } else if (toast.action?.to) {
            navigate(toast.action.to);
          }
        };

        const handleActionClick = (e) => {
          e.stopPropagation();
          dismiss(toast.id);
          if (typeof toast.action?.onClick === 'function') {
            toast.action.onClick();
          } else {
            navigate(toast.action?.to || (toast.postId ? `/post/${toast.postId}` : '/feed'));
          }
        };

        return (
          <div
            key={toast.id}
            role={isError ? 'alert' : 'status'}
            data-testid={`publish-toast-${toast.type}`}
            onClick={isError ? handleBannerClick : undefined}
            className={`publish-toast publish-toast--${toast.type}${isError ? ' publish-toast--clickable' : ''}`}
          >
            <span className="publish-toast__icon" aria-hidden="true">
              {isError ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
            </span>
            <span className="publish-toast__title">{toast.title}</span>
            {!isError && (
              <button
                type="button"
                className="publish-toast__action"
                onClick={handleActionClick}
              >
                {toast.action?.label || 'View'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
