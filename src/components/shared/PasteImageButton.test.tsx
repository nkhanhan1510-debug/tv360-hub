// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui/Toast';
import { PasteImageButton } from './PasteImageButton';

const setClipboard = (read: unknown) => Object.defineProperty(navigator, 'clipboard', { value: { read }, configurable: true });
const png = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
const mount = (onImage: (f: File) => Promise<void>) =>
  render(
    <ToastProvider>
      <PasteImageButton onImage={onImage} />
    </ToastProvider>,
  );
afterEach(cleanup);

describe('PasteImageButton', () => {
  it('uploads the image found in the clipboard', async () => {
    setClipboard(vi.fn().mockResolvedValue([{ types: ['text/plain', 'image/png'], getType: async () => png }]));
    const onImage = vi.fn().mockResolvedValue(undefined);
    mount(onImage);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Dán ảnh/ })));
    expect(onImage).toHaveBeenCalledTimes(1);
    expect(onImage.mock.calls[0][0].type).toBe('image/png');
  });
  it('shows a toast when the clipboard has no image', async () => {
    setClipboard(vi.fn().mockResolvedValue([{ types: ['text/plain'], getType: async () => new Blob(['x']) }]));
    const onImage = vi.fn();
    mount(onImage);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Dán ảnh/ })));
    expect(onImage).not.toHaveBeenCalled();
    expect(await screen.findByText(/Clipboard không có ảnh/)).toBeTruthy();
  });
  it('shows the same toast when permission is denied', async () => {
    setClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    mount(vi.fn());
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Dán ảnh/ })));
    expect(await screen.findByText(/Clipboard không có ảnh/)).toBeTruthy();
  });
  it('handles a Ctrl+V paste event', async () => {
    const onImage = vi.fn().mockResolvedValue(undefined);
    mount(onImage);
    const file = new File([png], 'a.png', { type: 'image/png' });
    await act(async () => fireEvent.paste(screen.getByRole('button', { name: /Dán ảnh/ }), { clipboardData: { files: [file] } }));
    expect(onImage).toHaveBeenCalledWith(file);
  });
});
