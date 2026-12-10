// Typing Hindi or Marathi on an English keyboard. With हिंदी or मराठी picked, each word typed in
// English letters becomes Devanagari when the space bar (or Enter, comma, full stop) is pressed:
// "suraksha " -> "सुरक्षा ". Sarvam does the conversion (/api/admin/transliterate); without the key
// the switch says so and the fields stay plain. Typing with a Hindi or Marathi keyboard always works.
import { createContext, useContext, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import { api } from '../../api.js';
import { useT } from './lang.jsx';
import { FEATURES } from '../../features.js';

const KEY = 'kaamyab.typeLang';
const TypingCtx = createContext({ lang: 'en', noKey: () => {} });
const cache = new Map();

async function convert(word, lang) {
  const k = `${lang}|${word.toLowerCase()}`;
  if (!cache.has(k)) cache.set(k, api.post('/admin/transliterate', { text: word, lang }).then((r) => r.text));
  try { return await cache.get(k); } catch (e) { cache.delete(k); throw e; }
}

/** Holds the typing language for the fields inside it, with the English · हिंदी · मराठी switch on top. */
export function TypingLang({ children }) {
  // Hidden for now (web/src/features.js): no bar, and every field types plain text.
  if (!FEATURES.typeInHindiMarathi) return children;
  return <TypingLangOn>{children}</TypingLangOn>;
}

function TypingLangOn({ children }) {
  const t = useT();
  const [lang, setLang] = useState(() => (['hi', 'mr'].includes(localStorage.getItem(KEY)) ? localStorage.getItem(KEY) : 'en'));
  const [missing, setMissing] = useState(false);
  const pick = (l) => { setLang(l); localStorage.setItem(KEY, l); };
  return (
    <TypingCtx.Provider value={{ lang: missing ? 'en' : lang, noKey: () => setMissing(true) }}>
      <div className="typing-bar">
        <Keyboard size={17} aria-hidden="true" />
        <span className="k">{t('Type in')}</span>
        <div className="seg" role="group" aria-label={t('Type in')}>
          {[['en', 'English'], ['hi', 'हिंदी'], ['mr', 'मराठी']].map(([k, label]) => (
            <button key={k} type="button" lang={k} aria-pressed={lang === k} onClick={() => pick(k)}>{label}</button>
          ))}
        </div>
        <span className="hint-line">
          {missing && lang !== 'en'
            ? t('Sarvam key not set, so English letters are not converted. Type with a Hindi or Marathi keyboard instead.')
            : lang === 'en'
              ? t('Pick हिंदी or मराठी to type in English letters and get Devanagari.')
              : t('Type in English letters; each word changes when you press space. Example: {from} becomes {to}.', { from: 'suraksha', to: 'सुरक्षा' })}
        </span>
      </div>
      {children}
    </TypingCtx.Provider>
  );
}

const ENDS = new Set([' ', 'Enter', ',', '.', '?', ';']);

/**
 * An <input> or <textarea> that converts the word before the cursor when a word ends.
 * onChange gets { target: { value } } so the usual set('field') handlers work unchanged.
 */
export function TranslitField({ as: Tag = 'input', value, onChange, ...rest }) {
  const { lang, noKey } = useContext(TypingCtx);
  const ref = useRef(null);
  const latest = useRef(value);
  latest.current = value;

  const onKeyDown = (e) => {
    rest.onKeyDown?.(e);
    if (lang === 'en' || !ENDS.has(e.key) || (e.key === 'Enter' && Tag !== 'textarea')) return;
    const el = e.currentTarget;
    if (el.selectionStart !== el.selectionEnd) return;
    const m = el.value.slice(0, el.selectionStart).match(/[A-Za-z]+$/);
    if (!m) return;
    const word = m[0];
    const start = el.selectionStart - word.length;
    convert(word, lang).then((out) => {
      const now = latest.current || '';
      if (!out || now.slice(start, start + word.length) !== word) return; // edited meanwhile: leave it
      const next = now.slice(0, start) + out + now.slice(start + word.length);
      const shift = out.length - word.length;
      const caret = ref.current && document.activeElement === ref.current ? ref.current.selectionStart : null;
      onChange({ target: { value: next } });
      if (caret !== null) requestAnimationFrame(() => ref.current?.setSelectionRange(caret + shift, caret + shift));
    }).catch((err) => { if (err.status === 503) noKey(); });
  };

  return <Tag ref={ref} value={value} onChange={onChange} {...rest} onKeyDown={onKeyDown} lang={lang === 'en' ? undefined : lang} />;
}
