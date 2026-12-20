import { useState } from 'react';
import { api, mult, pretty, shift, uid } from './shared.jsx';
import { CalendarDays, ChevronDown } from 'lucide-react';

export default function History({ p, reload, today }) {
  const [draft, set] = useState(() =>
    (p.prior?.values || []).map((q) => (q == null ? 'x' : q / mult(p))).join(' ')
  );
  const [busy, lock] = useState(false),
    [error, warn] = useState(''),
    [clear, confirm] = useState(false);
  const tokens = draft.trim() ? draft.trim().split(/\s+/) : [];
  const valid = mult(p) === 1000 ? /^\d{1,6}(\.\d{1,3})?$/ : /^\d{1,6}$/;
  const max = Math.min(90, 180 - Math.round((Date.parse(today) - Date.parse(p.since)) / 86400000));
  const values = tokens.map((t) => (t.toLowerCase() === 'x' ? null : t));
  const invalid = values.findIndex((t) => t != null && (!valid.test(t) || Number(t) > 100000));
  const observed = values.filter((t) => t != null).length;
  if (!p.since || (max <= 0 && !p.prior)) return null;
  const issue =
    tokens.length > max
      ? 'Enter at most ' + max + ' days.'
      : invalid >= 0
        ? 'Check day ' +
          (invalid + 1) +
          '. Use ' +
          (mult(p) === 1000 ? 'up to three decimal places.' : 'whole units.')
        : !observed
          ? 'Enter at least one observed day.'
          : '';
  async function save(remove) {
    lock(true);
    warn('');
    try {
      await api('actions/prior', {
        sku: p.sku,
        values: remove ? [] : values,
        previousId: p.prior?.id || null,
        requestId: uid(),
      });
      await reload();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <details className="sales-entry">
      <summary>
        <CalendarDays size={17} />
        {p.prior ? 'Edit past sales' : 'Add past sales'}
        <ChevronDown size={16} />
      </summary>
      <div>
        <b>
          Daily totals for {p.name} ({p.unit})
        </b>
        <p>
          Use actual sales from before your first receipt. Enter one total per day, oldest first, ending{' '}
          {pretty(shift(p.since, -1))}. Separate days with spaces or new lines. Use 0 for no sales and x
          for a stockout.
        </p>
        <textarea
          aria-label="Daily totals"
          rows="3"
          maxLength="1100"
          value={draft}
          disabled={busy}
          onChange={(e) => {
            set(e.target.value);
            confirm(false);
            warn('');
          }}
          placeholder="Paste daily quantities here"
        />
        {draft.trim() && (
          <p className={issue ? 'red' : ''}>
            {issue ||
              pretty(shift(p.since, -values.length)) +
                ' → ' +
                pretty(shift(p.since, -1)) +
                ' · ' +
                observed +
                ' observed days'}
          </p>
        )}
        <p>
          This replaces the saved past totals for this SKU. Stock, receipts and revenue stay unchanged.
        </p>
        {error && (
          <p className="red" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button className="primary" disabled={!!issue || busy} onClick={() => save(false)}>
            {busy ? 'Updating…' : 'Save past sales'}
          </button>
          {p.prior && (
            <button
              className="plain red"
              disabled={busy}
              onClick={() => (clear ? save(true) : confirm(true))}
            >
              {clear ? 'Confirm removal' : 'Remove past totals'}
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
