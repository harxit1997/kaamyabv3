import { useT } from './lang.jsx';

// How a Kaamyab call to a worker is going, in one line, while the lead is still "calling". Shared by
// Hire from the network, Kaamyab leads (agency and shop) and "See all calls for this job".
// `dial` comes from the server (network.js leadDial: dialing, connected, failed with a reason);
// `phoneLine` says if a real phone line is set up.

// Why the phone call could not be placed (server/voice-line.js dialFailure).
const DIAL_FAIL = {
  key: 'Phone call not placed: Sarvam refused the API key. Check SARVAM_VA_API_KEY.',
  not_allowed: 'Phone call not placed: this number is not in OUTBOUND_ALLOW.',
  not_set_up: 'Phone call not placed: the phone line is not set up.',
  failed: 'Phone call not placed: the phone line gave an error.',
  no_answer: 'No answer. Call again later.',
};

/** "Call now" / "Call again" is offered: a phone line, and the call was not rung yet or did not go through. */
export const canDial = (phoneLine, dial) => !!phoneLine && (!dial || dial.status === 'failed');
/** "Play the call (demo)" is offered unless the worker is on the phone right now. */
export const canPlay = (dial) => dial?.status !== 'connected';

/** `results`: shown on a results list with no call buttons, so it never says "press ...". */
export default function CallProgress({ dial, tries = 0, phoneLine, results = false }) {
  const t = useT();
  const text = results && dial?.status === 'failed' && dial.reason === 'no_answer' ? t('No answer.')
    : results && !['dialing', 'retry', 'connected', 'failed'].includes(dial?.status) ? t('Not reached yet.')
    : dial?.status === 'failed' ? t(DIAL_FAIL[dial.reason] || DIAL_FAIL.failed)
    : ['dialing', 'retry'].includes(dial?.status) ? t('Ringing their phone · try {n} of 3', { n: Math.min(3, tries + 1) })
      : dial?.status === 'connected' ? t('On the call now')
        : phoneLine ? t('Not rung yet. Press Call now.')
          : t('Waiting: no phone line. Play the call here.');
  return <span className={dial?.status === 'failed' && dial.reason !== 'no_answer' ? 'call-progress warn' : 'call-progress'}>{text}</span>;
}
