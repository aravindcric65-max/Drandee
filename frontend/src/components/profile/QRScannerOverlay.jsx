import React, { useState, useRef, useEffect } from 'react';
import { extractProfileIdentifierFromUrl } from '../../config/seo';

const QRScannerOverlay = ({ onClose, onSuccess }) => {
  const [scanError, setScanError] = useState(null);
  const [scanStatus, setScanStatus] = useState('Requesting camera access...');
  const hasScanned = useRef(false);
  const unmountedRef = useRef(false);

  useEffect(() => {
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);

  useEffect(() => {
    let html5QrCode = null;

    const start = async () => {
      try {
        const { Html5Qrcode: H5QR } = await import('html5-qrcode');
        if (unmountedRef.current) return;
        html5QrCode = new H5QR('qr-reader-container');
        await html5QrCode.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText) => {
            if (hasScanned.current) return;
            const identifier = extractProfileIdentifierFromUrl(decodedText);
            if (identifier) {
              hasScanned.current = true;
              onSuccess(identifier);
            } else if (!unmountedRef.current) {
              setScanError('Not a valid Drandee profile QR code.');
              setTimeout(() => {
                if (!unmountedRef.current) setScanError(null);
              }, 3000);
            }
          },
          () => {}
        );
        if (unmountedRef.current) {
          if (html5QrCode.isScanning) {
            html5QrCode.stop().then(() => { try { html5QrCode.clear(); } catch (_) {} }).catch(() => {});
          }
          return;
        }
        setScanStatus('');
      } catch (err) {
        if (!unmountedRef.current) {
          const m = (err?.message || '').toLowerCase();
          if (m.includes('permission')) {
            setScanError('Camera permission denied. Please allow camera access and try again.');
          } else if (m.includes('not found') || m.includes('no camera') || m.includes('device')) {
            setScanError('No camera found on this device or browser.');
          } else {
            setScanError('Could not start camera: ' + (err?.message || 'Unknown error.'));
          }
          setScanStatus('');
        }
      }
    };

    start();

    return () => {
      unmountedRef.current = true;
      if (html5QrCode) {
        if (html5QrCode.isScanning) {
          html5QrCode.stop().then(() => { try { html5QrCode.clear(); } catch (_) {} }).catch(() => {});
        } else {
          try { html5QrCode.clear(); } catch (_) {}
        }
      }
    };
  }, [onSuccess]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan Drandee QR Code"
      style={{
        position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.96)',
        zIndex: 999999, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div style={{ width: '100%', maxWidth: 420, padding: 24 }}>
        <div style={{ color: '#fff', textAlign: 'center', fontSize: 18, fontWeight: 700, marginBottom: 4 }}>
          Scan Drandee QR Code
        </div>
        {scanStatus ? (
          <div style={{ color: '#ccc', textAlign: 'center', fontSize: 14, marginBottom: 16 }}>{scanStatus}</div>
        ) : (
          <div style={{ color: '#b3b3b3', textAlign: 'center', fontSize: 13, marginBottom: 16 }}>
            Point at a Drandee profile QR code
          </div>
        )}
        <div
          id="qr-reader-container"
          style={{ width: '100%', borderRadius: 16, overflow: 'hidden', background: '#111', minHeight: 280 }}
        />
        {scanError && (
          <div role="alert" style={{
            marginTop: 14, padding: '12px 16px',
            background: 'rgba(255,59,48,0.15)', border: '1px solid #FF3B30',
            color: '#FF6B6B', borderRadius: 10, textAlign: 'center', fontSize: 14,
          }}>
            {scanError}
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          style={{
            marginTop: 22, width: '100%', padding: '13px',
            background: '#222', color: '#fff', border: '1px solid #555',
            borderRadius: 12, fontWeight: 600, fontSize: 16, cursor: 'pointer',
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

export default QRScannerOverlay;
