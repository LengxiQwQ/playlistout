import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PaperModal } from '../components/ui/PaperModal';
import { PrivacyModal } from '../components/PrivacyModal';
import { DisambiguationModal } from '../components/playlist/DisambiguationModal';
import { KugouAuthModal } from '../components/auth/KugouAuthModal';
import * as apiClient from '../api/client';

describe('useDialog focus management & modal accessibility', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  const ModalHarness: React.FC = () => {
    const [open, setOpen] = useState(false);
    return (
      <div id="root">
        <button type="button" onClick={() => setOpen(true)}>
          打开弹窗
        </button>
        <button type="button">外部按钮</button>
        <PaperModal
          isOpen={open}
          onClose={() => setOpen(false)}
          title="测试标题"
          footer={
            <button type="button" onClick={() => setOpen(false)}>
              确定
            </button>
          }
        >
          <input type="text" aria-label="输入框" />
        </PaperModal>
      </div>
    );
  };

  it('moves focus inside modal, marks #root inert, traps Tab/Shift+Tab, closes on Esc, and restores focus', () => {
    render(<ModalHarness />);

    const triggerBtn = screen.getByRole('button', { name: '打开弹窗' });
    const rootEl = document.getElementById('root')!;
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    fireEvent.click(triggerBtn);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'paper-modal-title');
    expect(document.getElementById('paper-modal-title')).toHaveTextContent('测试标题');
    expect(rootEl).toHaveAttribute('inert');

    const closeBtn = screen.getByRole('button', { name: '关闭对话框' });
    const input = screen.getByLabelText('输入框');
    const confirmBtn = screen.getByRole('button', { name: '确定' });

    // Initial focus lands inside the modal (on close button)
    expect(document.activeElement).toBe(closeBtn);

    // Shift+Tab from first focusable wraps to last focusable
    fireEvent.keyDown(document, { key: 'Shift', shiftKey: true });
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirmBtn);

    // Tab from last focusable wraps back to first focusable
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    // Move focus to last element manually and verify Tab wraps forward
    confirmBtn.focus();
    expect(document.activeElement).toBe(confirmBtn);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    // Input remains reachable inside modal
    input.focus();
    expect(document.activeElement).toBe(input);

    // Escape closes the modal and restores focus to triggerBtn & removes inert
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(rootEl).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('wires aria-labelledby to the title heading in PrivacyModal, DisambiguationModal, and KugouAuthModal', async () => {
    vi.spyOn(apiClient, 'fetchKugouQrCode').mockResolvedValue({
      success: false,
      error: { code: 'UPSTREAM_ERROR', message: 'unavailable' },
    });

    const { rerender } = render(
      <PrivacyModal isOpen={true} onClose={vi.fn()} />,
    );
    const privacyDialog = screen.getByRole('dialog');
    const privacyTitleId = privacyDialog.getAttribute('aria-labelledby')!;
    expect(document.getElementById(privacyTitleId)?.textContent).toBe('隐私政策与数据说明');

    rerender(
      <DisambiguationModal
        isOpen={true}
        onClose={vi.fn()}
        queryId="123"
        candidates={[]}
        onSelectPlaylist={vi.fn()}
        onSelectUserPlaylists={vi.fn()}
      />,
    );
    const disambigDialog = screen.getByRole('dialog');
    const disambigTitleId = disambigDialog.getAttribute('aria-labelledby')!;
    expect(document.getElementById(disambigTitleId)?.textContent).toBe('发现多个匹配目标');

    rerender(<KugouAuthModal isOpen={true} onClose={vi.fn()} />);
    const kugouDialog = screen.getByRole('dialog');
    const kugouTitleId = kugouDialog.getAttribute('aria-labelledby')!;
    const titleEl = document.getElementById(kugouTitleId);
    expect(titleEl?.tagName).toBe('H2');
    expect(titleEl).toHaveTextContent('酷狗音乐 · 扫码解锁');
    await waitFor(() => {
      expect(apiClient.fetchKugouQrCode).toHaveBeenCalled();
    });
  });
});
