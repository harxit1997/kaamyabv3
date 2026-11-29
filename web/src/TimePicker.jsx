import { useMemo } from 'react';
import Dropdown from './Dropdown.jsx';

/** "22:00" -> "10:00 pm" */
export function timeLabel(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** Time picker in 30-minute steps, styled like the other dropdowns. Typing filters ("10" -> 10:00 am, 10:30 am, 10:00 pm…). */
export default function TimePicker({ value, onChange, label, id }) {
  const options = useMemo(() => {
    const list = HALF_HOURS.includes(value) || !value ? HALF_HOURS : [...HALF_HOURS, value].sort();
    return list.map((t) => ({ value: t, label: timeLabel(t) }));
  }, [value]);
  return <Dropdown id={id} label={label} value={value} onChange={onChange} options={options} searchable />;
}

/** Hours between two times, crossing midnight if needed: 22:00 -> 07:00 = 9. */
export function shiftHours(start, end) {
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  let d = toMin(end) - toMin(start);
  if (d <= 0) d += 24 * 60;
  return Math.round((d / 60) * 10) / 10;
}
