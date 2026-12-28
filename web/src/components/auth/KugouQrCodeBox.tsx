import React from 'react';
import type { KugouQrSession } from '../../api/client';
import { useTranslation } from '../../i18n';
import { MarkerButton } from '../ui/MarkerButton';

export interface KugouQrCodeBoxProps {
  loading: boolean;
  status: 'waiting' | 'scanned' | 'success' | 'expired' | 'failed';
  qrSession: KugouQrSession | null;
  errorMessage: string | null;
  onReload: () => void;
}

export const KugouQrCodeBox: React.FC<KugouQrCodeBoxProps> = ({
  loading,
  status,
  qrSession,
  errorMessage,
  onReload,
}) => {
  const { t } = useTranslation();

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        margin: '0 auto 1rem auto',
        width: '210px',
        height: '210px',
        backgroundColor: 'var(--qr-bg)',
        borderRadius: '8px',
        border: '2px solid var(--primary)',
        position: 'relative',
        boxShadow: 'var(--shadow-card)',
        overflow: 'hidden',
      }}
    >
      {loading ? (
        <div style={{ color: 'var(--text-faint)', fontSize: '0.9rem' }}>
          <div style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>⏳</div>
          <div>{t.kugouAuth.generatingQr}</div>
        </div>
      ) : status === 'expired' ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            padding: '1rem',
          }}
          onClick={onReload}
        >
          <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🔄</div>
          <div style={{ color: 'var(--status-error-text)', fontWeight: 600, fontSize: '0.85rem', marginBottom: '0.5rem' }}>
            {t.kugouAuth.loginExpired}
          </div>
          <MarkerButton
            variant="paper"
            onClick={(e) => {
              e.stopPropagation();
              onReload();
            }}
          >
            {t.kugouAuth.refreshQr}
          </MarkerButton>
        </div>
      ) : status === 'scanned' ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📱</div>
          <div style={{ color: 'var(--accent-sky)', fontWeight: 700, fontSize: '0.95rem' }}>
            {t.kugouAuth.scannedConfirm}
          </div>
        </div>
      ) : status === 'success' ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div style={{ fontSize: '2.5rem', color: 'var(--accent-mint)', marginBottom: '0.5rem' }}>✓</div>
          <div style={{ color: 'var(--accent-mint)', fontWeight: 700, fontSize: '0.95rem' }}>
            {t.kugouAuth.loginSuccess}
          </div>
        </div>
      ) : qrSession?.qrcodeImg ? (
        <img
          src={qrSession.qrcodeImg}
          alt="Kugou Login QR Code"
          style={{ width: '190px', height: '190px', objectFit: 'contain' }}
        />
      ) : (
        <div style={{ color: 'var(--status-error-text)', padding: '1rem', fontSize: '0.85rem' }}>
          {errorMessage || t.kugouAuth.qrLoadError}
          <div style={{ marginTop: '0.75rem' }}>
            <MarkerButton variant="paper" onClick={onReload}>
              {t.kugouAuth.refreshQr}
            </MarkerButton>
          </div>
        </div>
      )}
    </div>
  );
};

export default KugouQrCodeBox;
