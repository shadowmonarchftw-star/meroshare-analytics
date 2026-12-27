export interface ToastItem {
  id: number;
  message: string;
  kind: 'success' | 'error' | 'info';
}

export function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="ms-toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`ms-toast ${t.kind}`}>
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
