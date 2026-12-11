import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import { useT } from './lang.jsx';

// The role field on Post a job: type to search every role (in English, Hindi or Marathi), or add a
// new one when the work is not in the list. Keyboard: arrows move, Enter picks, Escape closes.
export default function RolePicker({ roles, value, onPick, onAdd, id = 'role' }) {
  const t = useT();
  const L = t.lang;
  const listId = useId();
  const box = useRef(null);
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const nameOf = (r) => r?.name?.[L] || r?.name?.en || '';
  const picked = roles.find((r) => r.key === value);

  const q = query.trim().toLowerCase();
  const hits = (r) => !q || ['en', 'hi', 'mr'].some((l) => (r.name?.[l] || '').toLowerCase().includes(q));
  const groups = useMemo(() => [
    [t('Staff'), roles.filter((r) => !r.trade && !r.custom && hits(r))],
    [t('Skilled trades'), roles.filter((r) => r.trade && hits(r))],
    [t('Roles added by agencies'), roles.filter((r) => r.custom && hits(r))],
  ].filter(([, list]) => list.length), [roles, q, L]);
  const flat = groups.flatMap(([, list]) => list);
  const exact = roles.some((r) => ['en', 'hi', 'mr'].some((l) => (r.name?.[l] || '').toLowerCase() === q));
  const canAdd = q.length >= 2 && !exact;
  const count = flat.length + (canAdd ? 1 : 0);

  useEffect(() => { setActive(0); }, [q]);
  // Close when focus or a click goes outside the field.
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) { setOpen(false); setQuery(''); } };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const choose = (r) => { onPick(r.key); setOpen(false); setQuery(''); input.current?.blur(); };
  const add = async () => {
    if (!canAdd || busy) return;
    setBusy(true);
    try { const r = await onAdd(query.trim()); if (r) choose(r); } finally { setBusy(false); }
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => Math.min(count - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (active < flat.length) { if (flat[active]) choose(flat[active]); } else add(); }
    else if (e.key === 'Escape') { setOpen(false); setQuery(''); }
  };

  let n = -1;
  return (
    <div className="role-pick" ref={box}>
      <div className="role-input">
        <input
          ref={input} id={id} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && count ? `${listId}-${active}` : undefined}
          value={open ? query : nameOf(picked)} placeholder={open ? (nameOf(picked) || t('Search or type a role')) : t('Search or type a role')}
          onFocus={() => { setOpen(true); setQuery(''); }} onChange={(e) => { setQuery(e.target.value); setOpen(true); }} onKeyDown={onKey}
          autoComplete="off"
        />
        <ChevronDown size={18} aria-hidden="true" />
      </div>
      {open && (
        <ul className="role-list" id={listId} role="listbox" aria-label={t('Roles')}>
          {groups.map(([label, list]) => (
            <li key={label} role="presentation">
              <div className="role-grp">{label}</div>
              <ul role="presentation">
                {list.map((r) => {
                  n += 1;
                  const i = n;
                  return (
                    <li key={r.key} id={`${listId}-${i}`} role="option" aria-selected={r.key === value} className={i === active ? 'on' : ''}
                      onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); choose(r); }}>
                      {nameOf(r)}{L !== 'en' && r.name?.en && r.name.en !== nameOf(r) && <span className="en">{r.name.en}</span>}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
          {canAdd && (
            <li id={`${listId}-${flat.length}`} role="option" aria-selected={false} className={`role-add ${active === flat.length ? 'on' : ''}`}
              onMouseEnter={() => setActive(flat.length)} onMouseDown={(e) => { e.preventDefault(); add(); }}>
              <Plus size={16} aria-hidden="true" /> {busy ? t('Adding…') : t('Add "{name}" as a new role', { name: query.trim() })}
            </li>
          )}
          {!count && <li className="role-none" role="presentation">{t('Type at least 2 letters to add a new role')}</li>}
        </ul>
      )}
    </div>
  );
}
