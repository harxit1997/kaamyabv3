import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

/**
 * A compact, styled replacement for <select>. The native select stretches to its row's width and
 * the browser then opens a full-width, right-aligned menu; this one opens a neat menu anchored to
 * the value. Keyboard: Enter / Space / Arrow keys open it, arrows move, Enter picks, Esc closes,
 * typing jumps to a match (or filters, when `searchable`).
 *
 * @param {{ value: string, options: {value: string, label: string, hint?: string}[], onChange: (v: string) => void,
 *           label: string, align?: 'left'|'right', searchable?: boolean, block?: boolean }} props
 */
export default function Dropdown({ value, options, onChange, label, align = 'right', searchable = false, block = false, id }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState('');
  const wrap = useRef(null);
  const button = useRef(null);
  const list = useRef(null);
  const search = useRef(null);
  const typed = useRef({ text: '', at: 0 });
  const listId = useId();

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.hint || ''}`.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const current = options.find((o) => o.value === value);

  const openMenu = () => {
    setQuery('');
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) button.current?.focus();
  };
  const pick = (o) => {
    if (!o) return;
    onChange(o.value);
    close();
  };

  // Close on outside click.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrap.current?.contains(e.target)) close(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Focus the search box (or list) and keep the active option in view.
  useEffect(() => {
    if (!open) return;
    if (searchable) search.current?.focus();
    else list.current?.focus();
  }, [open, searchable]);
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, shown]);
  useEffect(() => setActive(0), [query]);

  const onKey = (e) => {
    if (!open) {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(shown.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(shown.length - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]); }
    else if (e.key === 'Tab') close(false);
    else if (!searchable && e.key.length === 1) {
      // Type-ahead: jump to the first option starting with what was typed.
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const i = shown.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) setActive(i);
    }
  };

  return (
    <div className={`dd ${block ? 'dd-block' : ''}`} ref={wrap} onKeyDown={onKey}>
      <button
        type="button" id={id} ref={button} className="dd-button"
        aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-label={`${label}: ${current?.label || ''}`}
        onClick={() => (open ? close() : openMenu())}
      >
        <span className="dd-value">{current?.label || 'Select…'}</span>
        <ChevronDown size={16} className={`dd-chevron ${open ? 'up' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className={`dd-menu ${align === 'left' ? 'left' : 'right'}`}>
          {searchable && (
            <label className="dd-search">
              <Search size={15} aria-hidden="true" />
              <input ref={search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${label.toLowerCase()}…`} aria-label={`Search ${label}`} />
            </label>
          )}
          <ul id={listId} ref={list} role="listbox" tabIndex={-1} aria-label={label} aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}>
            {shown.length === 0 && <li className="dd-empty">No matches</li>}
            {shown.map((o, i) => (
              <li
                key={o.value} id={`${listId}-${i}`} data-index={i} role="option" aria-selected={o.value === value}
                className={`dd-option ${i === active ? 'active' : ''} ${o.value === value ? 'selected' : ''}`}
                onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}
              >
                <span className="dd-check" aria-hidden="true">{o.value === value && <Check size={15} />}</span>
                <span className="dd-label">{o.label}{o.hint && <small>{o.hint}</small>}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
