import { useState } from 'react';
import { allocation, earlyPlan } from '../api/pace.js';
import { mult, pretty, qty, step, shortDate, shift } from './shared.jsx';
import { ArrowUpRight, CalendarClock, ChartNoAxesCombined } from 'lucide-react';
import History from './History.jsx';

const total = (items) => items.reduce((n, item) => n + item, 0);

function DemandBars({ demand, p, today }) {
  const [focus, show] = useState(null);
  const [days, pick] = useState(14);
  let running = 0;
  const values = demand.slice(0, 14).map((q) => (running += q));
  const end = days - 1;
  const current = focus == null ? end : Math.min(focus, end);
  const ceiling = Math.max(1, values[end]);
  return (
    <section className="demand-bars" aria-label="Cumulative demand over time">
      <div className="bar-heading">
        <h3>Cumulative demand</h3>
        <div className="chart-periods">
          {[7, 14].map((n) => (
            <button
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                pick(n);
                show(null);
              }}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      <div className="chart-readout" aria-live="polite">
        {qty(values[current], p)} through {shortDate(shift(today, current))}
      </div>
      <div className="day-columns" onMouseLeave={() => show(null)}>
        {values.slice(0, days).map((n, i) => {
          const tooltip = pretty(shift(today, i)) + ' · ' + qty(n, p) + ' cumulative demand';
          return (
            <button
              key={i}
              aria-label={tooltip}
              title={tooltip}
              className={(i > 6 ? 'later ' : '') + (focus === i ? 'inspected' : '')}
              onMouseEnter={() => show(i)}
              onFocus={() => show(i)}
              onBlur={() => show(null)}
              onClick={() => show(i)}
            >
              <span style={{ height: (100 * n) / ceiling + '%' }} className={n === 0 ? 'zero' : ''} />
            </button>
          );
        })}
      </div>
      <div className="bar-totals">
        <span>7 days · {qty(values[6], p)}</span>
        <span>14 days · {qty(values[13], p)}</span>
      </div>
    </section>
  );
}

function basis(early, manual, model) {
  if (manual) return 'This rate applies from now. Clear it to see the original estimate.';
  if (model) return 'Based on completed sales days. Today includes only the demand still to come.';
  if (!early)
    return 'No sales history yet. This example uses 75% of the target, rounded to the selling unit.';
  if (early.source === 'today')
    return 'Using today’s sales as a provisional daily rate. Those purchases are already deducted.';
  const sample = early.count + ' recent in-stock ' + (early.count === 1 ? 'day' : 'days');
  if (!early.rate)
    return 'No sales recorded in ' + sample + '. All current stock is projected to remain.';
  return 'Based on ' + sample + '. This estimate can change quickly.';
}

export default function Deadline({ product: p, lots, s, open, reload }) {
  const [rate, setRate] = useState('');
  const a = p.plan,
    f = a?.forecast;
  if (!f)
    return (
      <div className="panel" role="status">
        Calculating demand…
      </div>
    );
  const model = !!f.values?.length;
  // Older Render deployments include the completed-day rate, but omit starter
  // and earlyLeft. Compute the missing numbers from the same stock snapshot.
  const soldToday =
    f.soldToday ??
    total(
      (s.events || [])
        .filter((e) => e.day === s.today && e.sku === p.sku && e.kind === 'sale')
        .map((e) => e.qty)
    );
  const early = model ? null : (a.starter ?? earlyPlan(f.recentRate, f.observed, soldToday));
  const showExample = !model && !early;
  const targets = allocation(lots);
  const pace = targets.at(-1)?.target ?? 0;
  const valid =
    rate !== '' &&
    (mult(p) === 1000 ? /^\d{1,6}(\.\d{1,3})?$/ : /^\d{1,6}$/).test(rate) &&
    Number(rate) <= 100000;
  const manual = valid;
  const scenario = manual || showExample;
  const selected = manual ? Math.round(Number(rate) * mult(p)) : Math.round(0.75 * pace);
  const demand = scenario ? Array(14).fill(selected) : model ? f.values : early.days;
  const trial = allocation(lots, selected);
  const estimated = early ? allocation(lots, early.rate, soldToday) : null;
  const original = lots.map((b, i) => (model ? b.risk : (b.earlyLeft ?? estimated?.[i].remaining)));
  const left = lots.map((b, i) => (scenario ? trial[i].remaining : original[i]));
  const stock = total(lots.map((b) => b.qty)),
    balance = total(left),
    sold = stock - balance;
  const label = manual
    ? 'Your scenario'
    : showExample
      ? 'Planning scenario'
      : model
        ? f.model
        : 'Early estimate';
  const count = f.observed ?? 0,
    stockouts = f.stockouts14 ?? 0;
  const piece = (n) => qty(n, p);
  const canRate = mult(p) * 100000;
  return (
    <>
      {!!lots.length ? (
        <>
          <div className="outlook-grid">
            <section className="outlook-main" aria-label="Expiry projection">
              <div className="source-tag">
                <ChartNoAxesCombined size={17} aria-hidden="true" />
                {label}
              </div>
              <div className="outlook-number" aria-live="polite">
                {piece(balance)} left
              </div>
              <div className="balance-sub">
                {scenario
                  ? 'At expiry with ' + piece(selected) + ' / day'
                  : 'At expiry across active batches'}
              </div>
              <div className="sold-track" aria-hidden="true">
                <i style={{ width: (100 * sold) / stock + '%' }} />
              </div>
              <div className="split-numbers">
                <span>{piece(sold)} projected sales</span>
                <span aria-hidden="true">·</span>
                <span>{piece(stock)} on hand</span>
              </div>
              <p>{basis(early, manual, model)}</p>
            </section>
            <DemandBars demand={demand} p={p} today={s.today} />
          </div>
          <section className="pace-box">
            <div className="pace-control">
              <h3>Clear all batches at {piece(pace)} / day</h3>
              <div className="rate-options">
                {[
                  ['Slower', 0.75],
                  ['Target', 1],
                  ['Faster', 1.25],
                ].map(([name, m]) => {
                  const v = Math.round(pace * m);
                  return (
                    <button
                      key={name}
                      disabled={v > canRate}
                      aria-pressed={scenario && selected === v}
                      onClick={() => setRate(String(v / mult(p)))}
                    >
                      <span>{name}</span>
                      <small>{piece(v)} / day</small>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="edit-pace">
              <label htmlFor="sales-rate">Daily sales ({p.unit})</label>
              <div>
                <input
                  id="sales-rate"
                  aria-label="Daily sales"
                  type="number"
                  min="0"
                  max="100000"
                  step={step(p)}
                  placeholder="Try a rate"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />
                {rate !== '' && (
                  <button className="link" onClick={() => setRate('')}>
                    Clear
                  </button>
                )}
              </div>
              {rate !== '' && !valid ? (
                <small role="alert" className="red">
                  Use 0 to 100,000 {p.unit}{' '}
                  {mult(p) === 1 ? 'in whole units.' : 'with up to three decimal places.'}
                </small>
              ) : (
                <small>Trying a rate leaves stock and sales unchanged.</small>
              )}
            </div>
          </section>
          <div className="stock-heading">
            <h2>
              <CalendarClock size={21} aria-hidden="true" />
              Stock at expiry
            </h2>
            <p>
              Earliest expiry first. Each target includes earlier batches. Sales stop at the start of the
              expiry date.
            </p>
          </div>
          <div className="expiry-batches">
            {lots.map((b, i) => (
              <article className="lot-prediction" key={b.id} aria-label={'Batch ' + b.lot}>
                <div className="batch-heading">
                  <h3>
                    {b.lot} · {pretty(b.expiry)}
                  </h3>
                  <button
                    className="link"
                    aria-label={'Review ' + b.lot}
                    onClick={() => open('batch', { b })}
                  >
                    Review <ArrowUpRight size={16} />
                  </button>
                </div>
                <p>
                  {piece(b.qty)} on hand · {b.days} selling {b.days === 1 ? 'day' : 'days'}
                </p>
                <div className="target-qty">
                  Target&nbsp; <b>{piece(targets[i].target)} / day</b>
                </div>
                <div className="lot-amount">
                  <small>
                    {scenario
                      ? 'Scenario at expiry'
                      : model && b.extended
                        ? 'Long-range forecast at expiry'
                        : 'Forecast at expiry'}
                  </small>
                  <strong className={left[i] > 0 ? 'warn-qty' : 'enough'}>{piece(left[i])} left</strong>
                  <p>{piece(b.qty - left[i])} projected sales before expiry</p>
                </div>
                {manual && original[i] != null && (
                  <small>Base estimate · {piece(original[i])} left</small>
                )}
                {s.manager && (
                  <button className="link price-link" onClick={() => open('batch', { b })}>
                    Price optimizer <ArrowUpRight size={15} />
                  </button>
                )}
              </article>
            ))}
          </div>
          {model && !scenario && lots.some((b) => b.days > 90) && (
            <small className="forecast-foot">
              Beyond day 90, estimates use the average of the last seven in-stock days.
            </small>
          )}
        </>
      ) : (
        <div className="panel">No sellable stock for this product.</div>
      )}
      <section className="history-state">
        <div>
          <h3>
            {count} completed in-stock {count === 1 ? 'day' : 'days'}
          </h3>
          <progress
            aria-label="In-stock days toward full forecast"
            max={14}
            value={Math.min(count, 14)}
          />
          <small>
            {stockouts} stockout {stockouts === 1 ? 'day' : 'days'} in the last 14. Full forecasts need
            14 completed in-stock days and at most 3 recent stockouts. Today counts after midnight in
            India.
          </small>
          {!s.manager && !model && (
            <small>A manager can enter real sales from before tracking began.</small>
          )}
          {model && a.reorder != null && (
            <b>
              Next order · {piece(a.reorder)}{' '}
              {a.before > 0 ? ' · Shortfall before delivery ' + piece(a.before) : ''}
            </b>
          )}
          <details className="validation">
            <summary>How this estimate works</summary>
            <small>
              {model
                ? f.model + ' · ' + count + ' observed days'
                : early
                  ? early.source === 'today'
                    ? 'Today’s confirmed sales provide the first daily rate.'
                    : 'Early average · ' +
                      piece(Math.round(early.rate)) +
                      ' / day over the latest ' +
                      early.count +
                      ' in-stock ' +
                      (early.count === 1 ? 'day.' : 'days.')
                  : 'The first figure is a planning scenario. Enter real historical sales or record a sale to get an estimate.'}
            </small>
            <small>
              We allocate each sale once, starting with the earliest expiry. A zero-sales day counts when
              stock was available. Stockout days are excluded.
            </small>
            <small>
              After 14 eligible days we use a seven-day moving average. From 42 days the forecast service
              can compare a random forest and use it when its validation error is lower.
            </small>
            {f.validation && (
              <>
                <small>
                  Mean absolute error over {f.validation.count} days ({p.unit}) · Moving average{' '}
                  {(f.validation.average.mae / mult(p)).toFixed(2)} · Random forest{' '}
                  {(f.validation.forest.mae / mult(p)).toFixed(2)}
                </small>
                <small>
                  WAPE · Moving average {f.validation.average.wape ?? '—'}% · Random forest{' '}
                  {f.validation.forest.wape ?? '—'}%
                </small>
              </>
            )}
          </details>
        </div>
        {s.manager && s.supportsPrior && (
          <History
            key={p.prior?.id || 'new'}
            p={p}
            today={s.today}
            reload={async () => {
              setRate('');
              await reload();
            }}
          />
        )}
      </section>
    </>
  );
}
