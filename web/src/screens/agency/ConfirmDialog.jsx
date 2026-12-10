import { useEffect, useRef } from 'react';

/**
 * A yes/no question in a modal (native <dialog>: Esc and the backdrop cancel, focus stays inside).
 * Render it with `open` true; it calls onConfirm or onCancel and the parent hides it again.
 */
export default function ConfirmDialog({ open, title, body, confirmLabel = 'Yes', cancelLabel = 'Cancel', onConfirm, onCancel }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="confirm-dlg"
      aria-labelledby="confirm-dlg-title"
      onCancel={(e) => { e.preventDefault(); onCancel(); }}
      onClick={(e) => { if (e.target === ref.current) onCancel(); }}
    >
      <h2 id="confirm-dlg-title">{title}</h2>
      {body && <p>{body}</p>}
      <div className="confirm-dlg-actions">
        <button className="btn btn-outline" onClick={onCancel} autoFocus>{cancelLabel}</button>
        <button className="btn btn-black" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </dialog>
  );
}
