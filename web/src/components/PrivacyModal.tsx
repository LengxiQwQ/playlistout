import React from 'react';
import { useTranslation } from '../i18n';
import { PaperModal } from './ui/PaperModal';
import { MarkerButton } from './ui/MarkerButton';

export interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({ isOpen, onClose }) => {
  const { t } = useTranslation();

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title={t.privacy.modalTitle}
      titleId="privacy-modal-title"
      closeLabel={t.privacy.closeLabel}
      testId="privacy-modal"
      maxWidth="620px"
      surfaceColor="var(--bg-surface)"
      footerBg="var(--bg-page)"
      contentStyle={{ fontSize: '0.95rem' }}
      footer={
        <MarkerButton
          type="button"
          variant="ink"
          rotateDeg={-0.5}
          onClick={onClose}
          className="btn-modal-confirm"
          style={{ padding: '0.5rem 1.5rem', fontSize: '1.05rem' }}
        >
          {t.privacy.confirmButton}
        </MarkerButton>
      }
    >
      <section className="privacy-section" style={{ marginBottom: '1.25rem' }}>
        <h3 className="font-marker" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
          {t.privacy.section1Title}
        </h3>
        <p className="font-sans" style={{ color: 'var(--text-muted)', margin: 0 }}>
          {t.privacy.section1Content}
        </p>
      </section>

      <section className="privacy-section" style={{ marginBottom: '1.25rem' }}>
        <h3 className="font-marker" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
          {t.privacy.section2Title}
        </h3>
        <p className="font-sans" style={{ color: 'var(--text-muted)', margin: 0 }}>
          {t.privacy.section2Content}
        </p>
      </section>

      <section className="privacy-section" style={{ marginBottom: '1.25rem' }}>
        <h3 className="font-marker" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
          {t.privacy.section3Title}
        </h3>
        <p className="font-sans" style={{ color: 'var(--text-muted)', margin: 0 }}>
          {t.privacy.section3Content}
        </p>
      </section>

      <section className="privacy-section" style={{ marginBottom: '1.25rem' }}>
        <h3 className="font-marker" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
          {t.privacy.section4Title}
        </h3>
        <p className="font-sans" style={{ color: 'var(--text-muted)', margin: 0 }}>
          {t.privacy.section4Content}
        </p>
      </section>

      <section className="privacy-section">
        <h3 className="font-marker" style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>
          {t.privacy.section5Title}
        </h3>
        <p className="font-sans" style={{ color: 'var(--text-muted)', margin: 0 }}>
          {t.privacy.section5Content}
        </p>
      </section>
    </PaperModal>
  );
};
