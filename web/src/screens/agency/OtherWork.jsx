import { useNavigate } from 'react-router-dom';
import { ago, inr } from './Shell.jsx';
import { useT } from './lang.jsx';

// Callers to the hiring line who wanted none of the agency's open jobs: what they want instead, and
// what they told us about themselves. Shown under Jobs (Want other work) and on Today. A row opens
// the caller's page (their answers, the call and the recording).

const STATUS = { callback: 'Call ended early', not_fit: 'Call finished', review: 'Asked for a person' };

/** The work they want, in our words when we know it, otherwise theirs. */
export function wantedText(r, t) {
  return r.wanted || t('Not said');
}

export function payText(r, t) {
  if (!r.pay) return t('Not said');
  return r.pay.unit === 'day' ? t('{pay} a day', { pay: inr(r.pay.value) }) : t('{pay} a month', { pay: inr(r.pay.value) });
}

export function OtherWorkTable({ rows, compact = false }) {
  const t = useT();
  const navigate = useNavigate();
  const yesNo = (v) => (v === true ? t('Yes') : v === false ? t('No') : t('Not said'));
  return (
    <div className="tbl-wrap"><table className="tbl">
      <thead>
        <tr>
          <th>{t('Caller')}</th>
          <th>{t('Wants')}</th>
          <th>{t('Lives in')}</th>
          {!compact && <th>{t('Experience')}</th>}
          {!compact && <th>{t('Aadhaar')}</th>}
          {!compact && <th className="r">{t('Age')}</th>}
          {!compact && <th className="r">{t('Expected pay')}</th>}
          <th>{t('Called')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="click" onClick={() => navigate(`/admin/candidates/${r.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/admin/candidates/${r.id}`)}>
            <td>
              {r.name}
              {STATUS[r.status] && <div className="sub">{t(STATUS[r.status])}</div>}
            </td>
            <td>{wantedText(r, t)}</td>
            <td>{r.area || t('Not said')}</td>
            {!compact && <td>{r.experience || t('Not said')}</td>}
            {!compact && <td>{yesNo(r.aadhaar)}</td>}
            {!compact && <td className="r mono">{r.age || '–'}</td>}
            {!compact && <td className="r">{payText(r, t)}</td>}
            <td>{ago(r.at)}</td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}
