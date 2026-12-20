import { useState } from 'react';
import { allocation } from '../api/pace.js';
import { mult, pretty, qty, step, shortDate, shift } from './shared.jsx';
import { ArrowUpRight, CalendarClock, ChartNoAxesCombined } from 'lucide-react';
import History from './History.jsx';

const total = (list) => list.reduce((n, x) => n + x, 0);
function Curve({ demand, p, today, days, pick }) {
  const [index, hover] = useState(null);
  const values = demand.slice(0, days);
  const sum = values.map((_, i) => total(values.slice(0, i + 1)));
  const ceiling = Math.max(1, ...sum);
  const value = index != null ? Math.min(index, days - 1) : days - 1;
  const coords = sum.map((n, i) => [(100 * (i + 1)) / days, 100 - (92 * n) / ceiling]);
  const points = '0,100 ' + coords.map((x) => x.join(',')).join(' ');
  return (
    <div className="outlook-curve">
      <div className="row">
        <b>Cumulative demand</b>
        <div className="horizon">
          {[7, 14].map((n) => (
            <button
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                hover(null);
                pick(n);
              }}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      <div className="curve-number">
        {qty(sum[value], p)} <span> through {shortDate(shift(today, value))}</span>
      </div>
      <div className="curve-plot" onMouseLeave={() => hover(null)}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="shadeDemand" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#48b58a" stopOpacity=".38" />
              <stop offset="1" stopColor="#e1f5e0" stopOpacity=".16" />
            </linearGradient>
          </defs>
          <polygon points={points + ' 100,100'} fill="url(#shadeDemand)" />
          <polyline
            points={points}
            vectorEffect="non-scaling-stroke"
            fill="none"
            stroke="#127358"
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
        </svg>
        {coords.map(([x, y], i) => (
          <button
            key={i}
            aria-label={pretty(shift(today, i)) + ' cumulative ' + qty(sum[i], p)}
            onMouseEnter={() => hover(i)}
            onClick={() => hover(i)}
            onFocus={() => hover(i)}
            onBlur={() => hover(null)}
            style={{ width: 100 / days + '%' }}
          >
            <i className={i === value ? 'on' : ''} style={{ top: y + '%' }} />
          </button>
        ))}
      </div>
      <div className="row plot-axis">
        <span>Now</span>
        <span>{shortDate(shift(today, Math.floor(days / 2)))}</span>
        <span>{shortDate(shift(today, days - 1))}</span>
      </div>
    </div>
  );
}

export default function Deadline({ lots, product: p, open, s, reload }) {
  const [rate, setRate] = useState(''),
    [windowSize, setWindow] = useState(7);
  const a = p.plan,
    f = a?.forecast;
  if (!f) return <p>Calculating demand…</p>;
  const model = f.values.length > 0;
  const early = a.starter;
  const example = !model && !early;
  const deadlines = allocation(lots);
  const pace = deadlines.at(-1)?.target || 0;
  const valid =
    rate !== '' &&
    (mult(p) === 1000 ? /^\d{1,6}(\.\d{1,3})?$/ : /^\d{1,6}$/).test(rate) &&
    Number(rate) <= 100000;
  const input = valid ? Math.round(Number(rate) * mult(p)) : null;
  const manual = input != null;
  const scenario = manual || example;
  const selected = input ?? Math.round(0.75 * pace);
  const demand = scenario ? Array(14).fill(selected) : model ? f.values : early.days;
  const results = allocation(lots, selected);
  const left = lots.map((b, i) => (scenario ? results[i].remaining : model ? b.risk : b.earlyLeft));
  const stock = total(lots.map((b) => b.qty)),
    balance = total(left),
    sold = stock - balance;
  const label = manual
    ? 'Your scenario'
    : example
      ? 'Planning scenario'
      : model
        ? f.model
        : 'Early estimate';
  const description = manual
    ? 'Your rate applies from now. It does not change stock or the model.'
    : example
      ? 'No sales data yet. This example uses 75% of the daily target, rounded to your selling unit. Try another pace or add real past sales.'
      : model
        ? 'Based on completed sales days. Today includes only remaining demand.'
        : early.source === 'today'
          ? 'Uses today’s sales as a full-day rate. Today’s purchases have already been deducted.'
          : 'Based on the latest ' +
            early.count +
            ' completed in-stock ' +
            (early.count === 1 ? 'day.' : 'days.') +
            ' The estimate will change as sales come in.';
  return (
    <>
      {!!lots.length && (
        <div className="outlook-grid">
          <div className="outlook-main">
            <span className="source-tag">
              <ChartNoAxesCombined size={16} /> {label}
            </span>
            <div className="outlook-title">
              {scenario ? 'At ' + qty(selected, p) + ' / day' : 'Across all active batches'}
            </div>
            <div className="outlook-number">{qty(balance, p)}</div>
            <div className="balance-sub">left at expiry</div>
            <div className="sold-track">
              <i style={{ width: (100 * sold) / stock + '%' }} />
            </div>
            <div className="row split-numbers">
              <span>{qty(sold, p)} projected sales</span>
              <span>{qty(stock, p)} on hand</span>
            </div>
          </div>
          <Curve demand={demand} p={p} today={s.today} days={windowSize} pick={setWindow} />
        </div>
      )}
      <p className="source-detail">
        {!lots.length ? 'No sellable stock for this product.' : description}
      </p>
      {!!lots.length && (
        <div className="pace-box">
          <div className="pace-control">
            <b>Compare sales rates</b>
            <div className="rate-options">
              {[
                ['Slower', 0.75],
                ['Target', 1],
                ['Faster', 1.25],
              ].map(([title, m]) => {
                const val = Math.round(pace * m);
                return (
                  <button
                    key={title}
                    onClick={() => setRate(String(val / mult(p)))}
                    aria-pressed={scenario && selected === val}
                  >
                    <small>{title}</small>
                    <b>{qty(val, p)} / day</b>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="edit-pace">
            <label>
              Daily sales ({p.unit})
              <input
                aria-label="Daily sales"
                type="number"
                min="0"
                max="100000"
                step={step(p)}
                placeholder="Custom rate"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </label>
            {rate !== '' && (
              <button className="link" onClick={() => setRate('')}>
                Clear
              </button>
            )}
          </div>
          {rate !== '' && !valid && (
            <small className="red" role="alert">
              Enter 0 to 100,000 {p.unit}{' '}
              {mult(p) === 1 ? 'in whole units.' : 'with up to 3 decimal places.'}
            </small>
          )}
        </div>
      )}
      <div className="history-state">
        <div>
          <b>
            {model
              ? f.model + ' · ' + f.observed + ' observed days'
              : Math.min(f.observed, 14) + ' / 14 in-stock days'}
          </b>
          {model && a.reorder != null && (
            <small>
              Next order · {qty(a.reorder, p)}{' '}
              {a.before > 0 ? ' · Shortfall before delivery ' + qty(a.before, p) : ''}
            </small>
          )}
          {!model && (
            <>
              <progress max={14} value={Math.min(f.observed, 14)} />
              <small>
                Full forecasts need 14 completed days and at most 3 stockout days in the last 14. Recent
                stockouts · {f.stockouts14 ?? 0}.
              </small>
            </>
          )}
          {!s.manager && !model && <small>A manager can add past sales to start sooner.</small>}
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
      </div>
      {!!lots.length && (
        <>
          <div className="stock-heading">
            <CalendarClock size={19} />
            <h3>Stock at expiry</h3>
          </div>
          {lots.map((b, i) => (
            <article className="lot-prediction" key={b.id}>
              <div>
                <b>
                  {b.lot} · {pretty(b.expiry)}
                </b>
                <small>
                  {qty(b.qty, p)} on hand · {b.days} selling {b.days === 1 ? 'day' : 'days'}
                </small>
              </div>
              <div>
                <small>Daily target</small>
                <b>{qty(deadlines[i].target, p)} / day</b>
              </div>
              <div>
                <small>
                  {scenario
                    ? 'Scenario'
                    : model
                      ? b.extended
                        ? 'Long-range estimate'
                        : 'Forecast'
                      : 'Early estimate'}
                </small>
                <b className={left[i] > 0 ? 'warn-qty' : 'enough'}>
                  {qty(left[i], p)} {scenario || !model ? 'left' : 'at risk'}
                </b>
                {manual && (model || early) && (
                  <small>Base estimate · {qty(model ? b.risk : b.earlyLeft, p)} left</small>
                )}
                {b.blocked || b.suggestion > 0 ? (
                  <small>
                    {b.blocked ? 'Markdown below cost' : 'Review ' + b.suggestion + '% markdown'}
                  </small>
                ) : null}
              </div>
              <button className="link" onClick={() => open('batch', { b })}>
                Review <ArrowUpRight size={14} />
              </button>
            </article>
          ))}
          <div className="forecast-foot">
            Earlier expiries get sales first. The target clears this lot and all earlier lots. Sales stop
            on the expiry date.{' '}
            {lots.some((b) => b.days > 90) &&
              'After day 90 the full forecast uses the latest seven observed days’ average. Scenarios use the chosen rate throughout.'}
          </div>
        </>
      )}
      {f.validation && (
        <details className="validation">
          <summary>Forecast validation · {f.validation.count} days</summary>
          <small>
            Mean absolute error in {p.unit} · Moving average{' '}
            {(f.validation.average.mae / mult(p)).toFixed(2)} · Random forest{' '}
            {(f.validation.forest.mae / mult(p)).toFixed(2)}
          </small>
          <small>
            WAPE · Moving average {f.validation.average.wape ?? '—'}% · Random forest{' '}
            {f.validation.forest.wape ?? '—'}%
          </small>
        </details>
      )}
    </>
  );
}
