import { useEffect, useState } from 'react';
import { api, qty, rupees, pretty, mult } from './shared.jsx';
import { ArrowRight, CheckCircle2, LockKeyhole, SlidersHorizontal, TrendingUp } from 'lucide-react';

// Keep unverified demand increases out of the store estimate. Use the same
// read-only calculation as the editable comparison for the optional second line.
const trialLift = 10;
function usePriceExample(data, busy) {
  const [sample, setSample] = useState(null);
  useEffect(() => {
    const current = data?.rows.find((o) => o.percent === data.active);
    if (
      !current ||
      busy ||
      data.manualLift ||
      data.measured ||
      data.example ||
      current.sold === 0 ||
      current.left === 0
    )
      return;
    let valid = true;
    api('pricing', { batchId: data.batchId, minimum: data.minimum, daily: data.daily, lift: trialLift })
      .then((v) => {
        if (
          valid &&
          v.rev === data.rev &&
          v.today === data.today &&
          v.batchId === data.batchId &&
          v.active === data.active &&
          v.lift === trialLift &&
          v.rows.some((o) => o.percent === v.active && o.sold === current.sold) &&
          v.rows.some((o) => o.sold !== current.sold)
        ) {
          setSample({ forData: data, rows: v.rows });
        }
      })
      .catch(() => {
        // The baseline and the editable input still work when an example is unavailable.
        if (valid) setSample(null);
      });
    return () => {
      valid = false;
    };
  }, [data, busy]);
  return !busy && sample?.forData === data ? sample.rows : null;
}

const blank = { minimum: '', daily: '', lift: '' };
export default function Pricing({ b, run, busy }) {
  const [options, setOptions] = useState(blank);
  const [data, setData] = useState(null);
  const [choice, pick] = useState(null);
  const [error, warn] = useState('');
  const [retry, again] = useState(0);
  const [waiting, setWait] = useState(true);
  useEffect(() => {
    let valid = true;
    const timer = setTimeout(
      async () => {
        try {
          const v = await api('pricing', { batchId: b.id, ...options });
          if (valid) {
            setData(v);
            warn('');
          }
        } catch (e) {
          if (valid)
            warn(
              e.message === 'Unknown route.'
                ? 'Update the Render API to version 2.3 to compare prices.'
                : e.message
            );
        } finally {
          if (valid) setWait(false);
        }
      },
      options === blank ? 0 : 280
    );
    return () => {
      valid = false;
      clearTimeout(timer);
    };
  }, [options, b.id, retry]);
  function edit(key, value) {
    setWait(true);
    setOptions({ ...options, [key]: value });
  }
  function reset() {
    warn('');
    setWait(true);
    setOptions(blank);
    pick(null);
    again((n) => n + 1);
  }
  const sample = usePriceExample(data, waiting || !!error);
  if (!data)
    return error ? (
      <div role="alert" className="note warning">
        {error}{' '}
        <button className="link" onClick={reset}>
          Retry
        </button>
      </div>
    ) : (
      <div role="status" className="note">
        Checking batch sales…
      </div>
    );
  const d = data;
  const q = (n) => qty(n, b.p);
  const active = d.rows.find((o) => o.percent === d.active);
  const row =
    d.rows.find((o) => o.percent === choice) ??
    (d.suggestion != null ? d.rows.find((o) => o.percent === d.suggestion) : active);
  const extra = row.sold - active.sold;
  const soldPct = Math.min(100, (100 * row.sold) / d.qty);
  const delta =
    extra === 0
      ? 'Same sales as current price'
      : q(Math.abs(extra)) + (extra > 0 ? ' more' : ' fewer') + ' than current price';
  const canChange = !waiting && !busy && !error && !row.blocked && row.price !== d.price;
  const cost = d.cost;
  const needed =
    active.profit > 0 && row.price < d.price && row.unitProfit > 0
      ? Math.ceil((active.profit * mult(b.p)) / row.unitProfit)
      : null;
  const trial = (percent, field) => {
    const value = sample?.find((o) => o.percent === percent)?.[field];
    if (value == null) return null;
    return (
      <span
        className="price-trial-value"
        aria-label={'What-if ' + field + ' ' + (field === 'profit' ? rupees(value) : q(value))}
      >
        {field === 'profit' ? rupees(value) : q(value)}
      </span>
    );
  };
  const flat = d.rows.every((o) => o.sold === active.sold);
  const reason =
    active.sold === 0
      ? 'Your baseline is zero. Enter daily sales to test a positive rate.'
      : active.left === 0 && flat
        ? 'Projected sales already cover all available stock.'
        : !d.measured && !d.manualLift && flat
          ? 'Too few days at different prices. The forecast stays at ' +
            q(active.sold) +
            ' for each discount.'
          : null;
  const context = d.manualLift ? 'What-if scenario' : d.source;

  return (
    <section className="price-lab" aria-label="Price optimizer">
      <div className="price-stats">
        {[
          ['On hand', q(d.qty)],
          ['Original / ' + d.unit, rupees(d.list)],
          ['Current / ' + d.unit, rupees(d.price)],
          ['Cost / ' + d.unit, rupees(cost)],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      <div className="real-sales">
        <TrendingUp size={18} />
        <div>
          <b>Actual sales at the current price</b>
          <small>
            Since {pretty(d.current.since)} · {d.active}% off
          </small>
        </div>
        <div>
          <b>{q(d.current.sold)} sold</b>
          <small>
            {rupees(d.current.revenue)} revenue · {rupees(d.current.profit)} gross profit
          </small>
        </div>
      </div>
      <div className="price-heading">
        <h3>Price optimizer</h3>
        <span>
          Target <b>{q(d.target)} / day</b> by {pretty(d.expiry)}
        </span>
      </div>
      <div className="price-controls">
        <label>
          Minimum margin (%)
          <input
            aria-label="Minimum margin"
            type="text"
            inputMode="decimal"
            value={options.minimum}
            placeholder={String((b.marginBps ?? 1000) / 100)}
            disabled={busy}
            onChange={(e) => edit('minimum', e.target.value)}
          />
        </label>
        <label>
          Daily sales ({d.unit})
          <input
            aria-label="Daily sales at current price"
            type="text"
            inputMode="decimal"
            value={options.daily}
            placeholder="Use forecast"
            disabled={busy}
            onChange={(e) => edit('daily', e.target.value)}
          />
        </label>
        <label>
          Extra demand per 5% off (%)
          <input
            aria-label="Extra demand per 5% off"
            type="text"
            inputMode="decimal"
            placeholder={'Auto · ' + (d.measured?.lift ?? 0) + '%'}
            value={options.lift}
            disabled={busy}
            onChange={(e) => edit('lift', e.target.value)}
          />
        </label>
        <button className="link" onClick={reset} disabled={busy}>
          Reset
        </button>
      </div>
      {error && (
        <div className="note warning" role="alert">
          {error}
        </div>
      )}
      <div className="basis-price">
        <b>{context}</b>
        {' · '}
        {d.manualLift
          ? d.lift + '% extra demand per 5% off. This is your assumption.'
          : d.measured
            ? 'Estimated ' +
              d.lift +
              '% extra per step from ' +
              d.measured.regular +
              ' regular and ' +
              d.measured.discounted +
              ' discounted days. Other factors can affect sales.'
            : d.example
              ? 'Enter daily sales to replace this example with your own rate.'
              : reason || 'No measured increase yet. Enter a percentage to try a scenario.'}
        {(d.manualLift || d.measured) && reason && ' ' + reason}
        {d.manualLift && (
          <button
            className="link price-auto"
            onClick={() => edit('lift', '')}
            disabled={busy || waiting}
          >
            Use automatic estimate
          </button>
        )}
      </div>
      {sample && (
        <div className="price-trial-key">
          <div>
            <b>What if demand rises {trialLift}% for every 5% off?</b>
            <span>Blue figures show this example. The first line is your current estimate.</span>
          </div>
          <button className="outline" disabled={busy} onClick={() => edit('lift', String(trialLift))}>
            Try {trialLift}% example
          </button>
        </div>
      )}
      <div className="price-compare" aria-busy={waiting} aria-label="Projected results before expiry">
        <div className="price-head">
          {['Discount', 'Price', 'Margin', 'Projected sales', 'Left', 'Gross profit'].map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        {d.rows.map((o) => (
          <button
            key={o.percent}
            className={
              'price-option' +
              (row.percent === o.percent ? ' chosen' : '') +
              (o.blocked ? ' limited' : '')
            }
            aria-pressed={o.percent === row.percent}
            aria-label={o.percent + '%'}
            onClick={() => pick(o.percent)}
            disabled={busy}
          >
            <span className="price-discount">
              <b>
                {o.percent}%
                {o.blocked ? (
                  <LockKeyhole size={14} aria-label="Blocked" />
                ) : o.percent === d.active ? (
                  <em>Live</em>
                ) : d.suggestion === o.percent ? (
                  <CheckCircle2 size={15} aria-label="Suggested" />
                ) : null}
              </b>
              {sample && <span className="price-trial-value">What if</span>}
            </span>
            <span data-label="Price">{rupees(o.price)}</span>
            <span data-label="Margin">{o.margin}%</span>
            <span data-label="Projected sales">
              {q(o.sold)}
              {trial(o.percent, 'sold')}
            </span>
            <strong data-label="Left">
              {q(o.left)}
              {trial(o.percent, 'left')}
            </strong>
            <span data-label="Gross profit">
              {rupees(o.profit)}
              {trial(o.percent, 'profit')}
            </span>
          </button>
        ))}
      </div>
      {sample && (
        <small className="price-baseline-note">
          The recommendation and totals below use the first line. Choose Try {trialLift}% example to
          explore the blue figures.
        </small>
      )}
      <div className="price-action" aria-live="polite">
        <span>
          {waiting ? (
            'Updating…'
          ) : error ? (
            'Correct the inputs to update the comparison.'
          ) : d.manualLift ? (
            <>
              <b>Scenario · </b>
              <span>{d.advice}</span>
            </>
          ) : reason && !d.measured && !d.example ? (
            'There is too little evidence to recommend a discount based on extra sales.'
          ) : (
            d.advice
          )}
        </span>
        {d.suggestion != null && row.percent !== d.suggestion && (
          <button onClick={() => pick(d.suggestion)} className="link">
            View {d.suggestion}% <ArrowRight size={14} />
          </button>
        )}
      </div>
      <div className="offer" aria-live="polite">
        <div>
          <small>
            {row.percent}% off · {rupees(row.price)} / {d.unit}
          </small>
          <strong>{q(row.left)} left at expiry</strong>
          <div className="offer-track" aria-hidden="true">
            <div style={{ width: soldPct + '%' }} />
          </div>
          <b>{q(row.sold)} projected sales</b>
          <small>{delta}</small>
        </div>
        <div>
          {[
            ['Profit / ' + d.unit, rupees(row.unitProfit)],
            ['Revenue', rupees(row.revenue)],
            ['Gross profit', rupees(row.profit)],
            ['If leftovers are discarded', rupees(row.afterWaste)],
          ].map(([label, val]) => (
            <div className="price-pair" key={label}>
              <span>{label}</span>
              <b>{val}</b>
            </div>
          ))}
        </div>
      </div>
      {needed != null && !row.blocked && (
        <div className="price-threshold">
          <b>Match current gross profit</b>
          <span>
            At {rupees(row.price)}, you would need about {q(needed)} in sales to earn{' '}
            {rupees(active.profit)} before write-offs.
            {needed > d.qty ? ' This exceeds the stock on hand.' : ''}
          </span>
        </div>
      )}
      <small>
        Actual sales at {rupees(row.price)} over this lot’s history · {q(row.actual.sold)} sold ·{' '}
        {rupees(row.actual.revenue)} revenue
      </small>
      <details className="pricing-help">
        <summary>
          <SlidersHorizontal size={14} /> How prices and sales are compared
        </summary>
        <p>
          All discounts apply to the original price. Gross margin is the profit per unit divided by its
          selling price. Your minimum applies when you approve a new price. Only the manager can change
          it.
        </p>
        <p>
          Each row is a separate scenario. We allocate demand to earlier expiry dates first. The target
          includes earlier batches. Enter a daily rate for the product from now at the current price.
          Extra demand scales relative to the list price. For example, 10 means 10% extra at 5% off and
          20% extra at 10% off. The current price is the starting point.
        </p>
        <p>
          Automatic comparisons need at least three full, in-stock days at the original price and three
          at one discounted price. They use recent days with a single active lot. Historical daily totals
          without verified prices only inform the baseline.
        </p>
        <p>
          We prefer the smallest discount that clears stock within your margin. Otherwise we prioritize
          fewer leftovers, then higher proceeds. The discard figure subtracts the cost of all remaining
          stock from projected revenue. Actual sales include confirmed checkouts only.
        </p>
      </details>
      {row.blocked ? (
        <div role="alert" className="note warning">
          {row.blocked}
        </div>
      ) : row.price === d.price ? (
        <small>This price is already active. Select a different discount to preview a change.</small>
      ) : (
        <div className="price-confirm">
          <div>
            <b>
              {rupees(d.price)} → {rupees(row.price)} per {d.unit}
            </b>
            <small>
              Lot {b.lot} only · Minimum margin {d.minimum}%
            </small>
          </div>
          <button
            className="primary"
            disabled={!canChange}
            onClick={() =>
              run('price', {
                batchId: b.id,
                percent: row.percent,
                minimum: d.minimum,
                expectedRev: d.rev,
                expectedDay: d.today,
              })
            }
          >
            Approve price
          </button>
        </div>
      )}
    </section>
  );
}
