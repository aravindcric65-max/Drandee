import { useEffect } from 'react';
import { isProductionHost } from '../config/seo';

export function useNoindex(robotsContent = 'noindex, follow') {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    let meta = document.querySelector('meta[name="robots"]');
    let created = false;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
      created = true;
    }
    const prevContent = meta.content;
    meta.content = robotsContent;
    return () => {
      if (created && meta.parentNode) {
        meta.parentNode.removeChild(meta);
      } else {
        meta.content = isProductionHost() ? (prevContent || 'index,follow') : 'noindex,nofollow';
      }
    };
  }, [robotsContent]);
}

export default useNoindex;
