import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';
import { Textarea } from './Form';

export interface ConfirmOptions {
  title?: ReactNode;
  message?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  /** red confirm button */
  danger?: boolean;
  /** ask for a text (e.g. reason). Resolves with the text instead of `true`. */
  input?: { label?: string; placeholder?: string; required?: boolean };
}

export interface ConfirmDialogProps extends ConfirmOptions {
  open: boolean;
  onConfirm: (text?: string) => void;
  onCancel: () => void;
  loading?: boolean;
}

/** Controlled confirmation dialog. Prefer the `useConfirm()` hook. */
export function ConfirmDialog({
  open,
  onConfirm,
  onCancel,
  title = 'Xác nhận',
  message,
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  danger,
  input,
  loading,
}: ConfirmDialogProps) {
  const [text, setText] = useState('');
  const invalid = !!input?.required && !text.trim();
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel}>
            {cancelText}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            disabled={invalid}
            loading={loading}
            onClick={() => {
              onConfirm(input ? text.trim() : undefined);
              setText('');
            }}
          >
            {confirmText}
          </Button>
        </>
      }
    >
      {message && <div className="text-sm text-fg-muted">{message}</div>}
      {input && (
        <Textarea
          className="mt-3"
          label={input.label}
          placeholder={input.placeholder}
          required={input.required}
          value={text}
          autoFocus
          onChange={(e) => setText(e.target.value)}
        />
      )}
    </Modal>
  );
}

type ConfirmFn = (opts: ConfirmOptions | string) => Promise<boolean | string>;
const Ctx = createContext<ConfirmFn | null>(null);

/** Mount once near the root (done in App). */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { open: boolean }) | null>(null);
  const resolver = useRef<(v: boolean | string) => void>();

  const confirm = useCallback<ConfirmFn>((opts) => {
    const o = typeof opts === 'string' ? { message: opts } : opts;
    setState({ ...o, open: true });
    return new Promise((res) => (resolver.current = res));
  }, []);

  const close = (v: boolean | string) => {
    resolver.current?.(v);
    resolver.current = undefined;
    setState((s) => (s ? { ...s, open: false } : s));
  };

  return (
    <Ctx.Provider value={confirm}>
      {children}
      {state && (
        <ConfirmDialog {...state} open={state.open} onCancel={() => close(false)} onConfirm={(t) => close(state.input ? (t ?? '') : true)} />
      )}
    </Ctx.Provider>
  );
}

/**
 * const confirm = useConfirm();
 * if (await confirm({ title: 'Xóa trận?', message: '…', danger: true })) …
 * With `input`, resolves to the entered string ('' never when required) or `false` if cancelled.
 */
export function useConfirm(): ConfirmFn {
  const c = useContext(Ctx);
  if (!c) throw new Error('useConfirm must be used inside <ConfirmProvider>');
  return c;
}
