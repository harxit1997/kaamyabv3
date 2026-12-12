import { useLayoutEffect, useRef } from 'react';

/**
 * The kaamyab wordmark. On load the letters rise in and the orange dot lands.
 * Then the first letter loops through three forms at the same size: K, a blue
 * collar (the workers we serve), and क (Hindi and Marathi), back to K. The slot
 * takes each form's own width, so every form sits flush against "aamyab".
 * A still K with reduced motion.
 */
export default function BrandMark() {
  const slot = useRef(null);
  useLayoutEffect(() => {
    const el = slot.current;
    if (!el) return;
    let live = true;
    const measure = () => {
      if (!live) return;
      const k = el.querySelector('.bm-f-k').getBoundingClientRect().width;
      const ka = el.querySelector('.bm-f-ka').getBoundingClientRect().width;
      el.style.setProperty('--w-k', `${k}px`);
      el.style.setProperty('--w-ka', `${ka}px`);
    };
    measure();
    document.fonts?.ready.then(measure);
    return () => { live = false; };
  }, []);

  return (
    <div className="bm" role="img" aria-label="kaamyab">
      <span className="bm-slot" ref={slot} aria-hidden="true">
        <span className="bm-f bm-f-k">K</span>
        <svg className="bm-f bm-f-collar" viewBox="0 0 52 52" preserveAspectRatio="xMidYMax meet">
          <path className="bm-band" d="M26 1 C 40 1 49 6 49 12.5 C 49 15.5 48 17.5 46 19.5 C 42 13.5 35 10.5 26 10.5 C 17 10.5 10 13.5 6 19.5 C 4 17.5 3 15.5 3 12.5 C 3 6 12 1 26 1 Z" />
          <path className="bm-band" d="M3 13 C 2 27 8 40 17 51 L 24 37 C 16 32 10 26 7.5 18 Z" />
          <path className="bm-band" d="M49 13 C 50 27 44 40 35 51 L 28 37 C 36 32 42 26 44.5 18 Z" />
          <circle className="bm-hole" cx="14.5" cy="42" r="1.8" />
          <circle className="bm-hole" cx="37.5" cy="42" r="1.8" />
        </svg>
        <span className="bm-f bm-f-ka" lang="hi">क</span>
      </span>
      <span className="bm-rest" aria-hidden="true">
        {'aamyab'.split('').map((c, i) => <span key={i} style={{ '--i': i }}>{c}</span>)}
      </span>
      <span className="bm-dot" aria-hidden="true" />
    </div>
  );
}

/** A faint drafting grid behind the login panel. */
export function BrandGrid() {
  return (
    <svg className="bm-grid" aria-hidden="true">
      <defs>
        <pattern id="bm-grid-cell" width="32" height="32" patternUnits="userSpaceOnUse">
          <path d="M32 0H0V32" fill="none" stroke="currentColor" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#bm-grid-cell)" />
    </svg>
  );
}
