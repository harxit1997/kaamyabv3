import { adminLocale, useT } from './lang.jsx';

// How a Kaamyab call to a worker is going on the phone (server/lead-calls.js), in one line. Shared by
// Hire from the network, Kaamyab leads (agency and shop) and "See all calls for this job".
// `phone` is { status, nextTryAt, error } from the server; `ready` says if a real phone line is set up.

const when = (ms) => {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(adminLocale(), { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(adminLocale(), { weekday: 'short' })} ${time}`;
};

/** True when the call can only be taken in the browser ("Play the call (demo)"). */
export const demoOnly = (ready, phone) => !ready || phone?.status === 'not_allowed';

export default function CallProgress({ phone, tries = 0, ready }) {
  const t = useT();
  const s = phone?.status;
  const next = phone?.nextTryAt ? when(phone.nextTryAt) : '';
  let text;
  if (s === 'not_allowed') text = t('This number is not on the list for real test calls (OUTBOUND_ALLOW). Play the call in the browser instead.');
  else if (!ready) text = t('No phone line is set up here, so the call waits. Play it in the browser to see what the worker hears.');
  else if (s === 'connected') text = t('On the call now.');
  else if (s === 'scheduled') text = t('Calls go out from 9 am to 8 pm. Kaamyab calls them at {time}.', { time: next });
  else if (s === 'no_answer') text = next ? t('Did not pick up. Kaamyab tries again at {time} (try {n} of 3).', { time: next, n: Math.min(3, tries + 1) }) : t('Did not pick up.');
  else if (s === 'failed') text = next ? t('Could not place the call ({error}). Kaamyab tries again at {time}.', { error: phone.error || '', time: next }) : t('Could not place the call ({error}).', { error: phone.error || '' });
  else text = t('Ringing them now. Up to 3 tries in about a day if they do not pick up.');
  return <span className={s === 'failed' || s === 'not_allowed' ? 'call-progress warn' : 'call-progress'}>{text}</span>;
}
