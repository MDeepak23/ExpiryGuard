import { useState } from 'react';
import { allocation } from '../api/pace.js';
import { mult, pretty, qty, step } from './shared.jsx';

export default function Deadline({ lots, product: p, open }) {
  const [rate, setRate] = useState('');
  const valid =
    rate !== '' &&
    (p.unit === 'kg' ? /^\d{1,6}(\.\d{1,3})?$/ : /^\d{1,6}$/).test(rate) &&
    Number(rate) <= 100000;
  const scenarios = allocation(lots, valid ? Math.round(Number(rate) * mult(p)) : null);
  if (!lots.length) return <div className="empty">No sellable batches for this product.</div>;
  return (
    <>
      <div className="whatif">
        <div>
          <b>What if daily sales change?</b>
          <small>
            Try a daily rate for {p.name} from today. This calculation does not change stock, orders or
            sales history.
          </small>
        </div>
        <label>
          Daily sales ({p.unit})
          <input
            aria-label="Daily sales"
            type="number"
            min="0"
            step={step(p)}
            max="100000"
            placeholder="Enter a rate"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </label>
        {valid && (
          <button className="link" onClick={() => setRate('')}>
            Clear
          </button>
        )}
        {rate !== '' && !valid && (
          <small role="alert">
            Enter 0 to 100,000 {p.unit}{' '}
            {p.unit === 'pc' ? 'in whole pieces' : 'with up to 3 decimal places'}.
          </small>
        )}
      </div>
      <h3>Stock at expiry</h3>
      <small>
        Sales stop at the start of the expiry date. The daily target covers this batch and earlier ones,
        earliest expiry first.
      </small>
      <div aria-live="polite">
        {lots.map((b, i) => {
          const { target, remaining } = scenarios[i];
          return (
            <article className="deadline" key={b.id}>
              <div className="row">
                <div>
                  <b>
                    {b.lot} · {pretty(b.expiry)}
                  </b>
                  <small>
                    {qty(b.qty, p)} on hand · {b.days} selling {b.days === 1 ? 'day' : 'days'}
                  </small>
                </div>
                <button className="link" onClick={() => open('batch', { b })}>
                  Review
                </button>
              </div>
              <div className="deadlineFigures">
                <div>
                  <small>Daily target</small>
                  <b>{qty(target, p)} / day</b>
                </div>
                <div>
                  <small>{b.extended ? 'Long-range estimate' : 'Forecast at expiry'}</small>
                  {b.risk == null ? (
                    <b>Awaiting history</b>
                  ) : (
                    <>
                      <b>{qty(b.risk, p)} at risk</b>
                      <small>{qty(b.qty - b.risk, p)} expected sales</small>
                    </>
                  )}
                </div>
                {remaining != null && (
                  <div className="whatnumber">
                    <small>Your scenario</small>
                    <b>{qty(remaining, p)} left</b>
                    <small>{qty(b.qty - remaining, p)} sold</small>
                  </div>
                )}
              </div>
              {(b.blocked || b.suggestion > 0) && (
                <small>
                  {b.blocked ? 'Markdown below cost' : 'Review ' + b.suggestion + '% markdown'}
                </small>
              )}
            </article>
          );
        })}
      </div>
      {lots.some((b) => b.days > 90) && (
        <div className="note">
          Forecasts use the model for up to 90 days. After that, estimates use the average of the last
          seven observed days. Treat the longer estimate as approximate. A scenario uses only the rate
          you entered.
        </div>
      )}
    </>
  );
}
