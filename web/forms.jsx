import { unitNames } from '../api/units.js';
import { useState, useRef, useEffect } from 'react';
import { X, ArrowRight, ShoppingBasket } from 'lucide-react';
import { qty, rupees, step, pretty, uid, api, shift, val, Product, Tag } from './shared.jsx';

function Field({ label, children, ...props }) {
  return (
    <label>
      {label}
      {children || <input aria-label={label} required {...props} />}
    </label>
  );
}
function Choices({ s, sku, setSku }) {
  return (
    <Field label="Product">
      <select aria-label="Product" value={sku} required onChange={(e) => setSku(e.target.value)}>
        <option value="">Select a product</option>
        {s.products.map((p) => (
          <option value={p.sku} key={p.sku}>
            {p.name} · {p.sku}
          </option>
        ))}
      </select>
    </Field>
  );
}
const collect = (e) => Object.fromEntries(new FormData(e.currentTarget));
function Submit({ busy, children }) {
  return (
    <button className="primary wide" disabled={busy}>
      {busy ? 'Please wait…' : children} <ArrowRight size={17} />
    </button>
  );
}
function Receive({ s, run, busy, order }) {
  const [sku, setSku] = useState(order?.sku || ''),
    [unit, setUnit] = useState('pc');
  const p = s.product(sku.trim().toUpperCase()),
    u = p?.unit || unit;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run('receive', { ...collect(e), sku, unit: u, verified: true, orderId: order?.id });
      }}
    >
      <p>
        {order
          ? 'Match the entire planned delivery before saving.'
          : 'Use the barcode or SKU to match an existing product.'}
      </p>
      <Field
        label="SKU or barcode"
        list="skus"
        value={sku}
        readOnly={!!order}
        onChange={(e) => setSku(e.target.value)}
        placeholder="Scan or enter a code"
        maxLength={40}
      />
      <datalist id="skus">
        {s.products.map((p) => (
          <option key={p.sku} value={p.sku}>
            {p.name}
          </option>
        ))}
      </datalist>
      {p ? (
        <div className="note">
          <Product p={p} sub={'Existing product · ' + u} />
        </div>
      ) : (
        <>
          <Field label="Product name" name="name" placeholder="e.g. Ground coffee" maxLength={60} />
          <div className="two">
            <Field label="Category" name="category" defaultValue="General" maxLength={30} />
            <Field label="Unit">
              <select aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)}>
                {Object.entries(unitNames).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label} ({key})
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </>
      )}
      <div className="two">
        <Field label="Lot code" name="lot" maxLength={40} placeholder="e.g. A932" />
        <Field label="Expiry date" type="date" min={shift(s.today, 1)} name="expiry" />
      </div>
      <div className="two">
        <Field
          label={'Quantity (' + u + ')'}
          name="quantity"
          type="number"
          min={step({ unit: u })}
          step={step({ unit: u })}
          max={100000}
          readOnly={!!order}
          defaultValue={order ? val(order.qty, p) : ''}
        />
        {!p ? (
          <Field label="Lead time (days)" type="number" defaultValue={2} name="lead" min="1" max="21" />
        ) : (
          <div className="note">Lead time · {p.lead} days</div>
        )}
      </div>
      <div className="two">
        <Field label={'Cost per ' + u + ' (₹)'} name="cost" type="number" step=".01" min=".01" />
        <Field label={'Price per ' + u + ' (₹)'} name="price" type="number" step=".01" min=".01" />
      </div>
      <label className="consent">
        <input type="checkbox" required /> I checked the lot, date, quantity and prices against the label
        or supplier record.
      </label>
      <Submit busy={busy}>Save batch</Submit>
    </form>
  );
}

function Checkout({ s, run, busy, review, b }) {
  const [sku, choose] = useState(b?.sku || ''),
    [id, select] = useState(b?.id || ''),
    [q, setQ] = useState(''),
    [offer, setOffer] = useState(null);
  const p = s.product(sku),
    lots = s.lots.filter((l) => l.sku === sku && l.days > 0);
  const body = { sku, batchId: id, quantity: q };
  if (offer)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run('sale', { ...body, confirmation: offer.confirmation });
        }}
      >
        <Product p={p} sub={qty(offer.qty, p)} />
        <p>Match these lots to the packs at checkout. Each lot shows the first blocked date.</p>
        {offer.lines.map((l) => (
          <div className="row note" key={l.id}>
            <div>
              <b>
                {l.lot} · {qty(l.qty, p)}
              </b>
              <small>
                Expiry {pretty(l.expiry)} · {rupees(l.rate)}/{p.unit}
              </small>
            </div>
            <b>{rupees(l.value)}</b>
          </div>
        ))}
        <div className="row total">
          <span>Total</span>
          <b>{rupees(offer.total)}</b>
        </div>
        <Submit busy={busy}>Confirm sale</Submit>
        <button className="plain" type="button" onClick={() => setOffer(null)}>
          Change quantity or lot
        </button>
      </form>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        review(async () => setOffer(await api('quote', body)));
      }}
    >
      <Choices
        {...{ s, sku }}
        setSku={(v) => {
          choose(v);
          select('');
          setQ('');
        }}
      />
      {p && (
        <>
          <Field label="Physical lot">
            <select aria-label="Physical lot" value={id} onChange={(e) => select(e.target.value)}>
              <option value="">Earliest expiry first (FEFO)</option>
              {lots.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.lot} · {pretty(l.expiry)}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label={'Quantity (' + p.unit + ')'}
            type="number"
            min={step(p)}
            step={step(p)}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {!lots.length ? (
            <div className="note warning">No sellable batches. Expired stock is blocked.</div>
          ) : (
            <>
              <div className="note">
                {lots
                  .filter((l) => !id || l.id === id)
                  .map((l) => (
                    <div key={l.id} className="row">
                      <span>
                        <b>
                          {l.lot} · {qty(l.qty, p)}
                        </b>
                        <small>Expires {pretty(l.expiry)}</small>
                      </span>
                      {rupees(l.rate)}/{p.unit}
                    </div>
                  ))}
              </div>
              <Submit busy={busy}>Review sale</Submit>
            </>
          )}
        </>
      )}
    </form>
  );
}
function Order({ s, run, busy, product }) {
  const [sku, choose] = useState(product?.sku || '');
  const p = s.product(sku),
    a = p?.plan;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run('order', { sku, ...collect(e) });
      }}
    >
      <Choices s={s} sku={sku} setSku={choose} />
      {p && (
        <div className="stack" key={p.sku}>
          <p>
            {a?.reorder == null
              ? 'Choose the order manually.'
              : 'Suggested ' +
                qty(a.reorder, p) +
                ' for the seven days after delivery. Incoming stock within the planning window is ' +
                qty(a.incoming, p) +
                '.'}
          </p>
          <Field
            label={'Order quantity (' + p.unit + ')'}
            name="quantity"
            type="number"
            min={step(p)}
            step={step(p)}
            defaultValue={a?.reorder ? val(a.reorder, p) : ''}
          />
          <Field
            label="Expected delivery"
            name="due"
            type="date"
            min={shift(s.today, 1)}
            defaultValue={shift(s.today, p.lead)}
          />
          <div className="note">This records a local plan. Contact the supplier separately.</div>
          <Submit busy={busy}>Save order</Submit>
        </div>
      )}
    </form>
  );
}
function Batch({ b, s, run, busy, open }) {
  const [pct, setPct] = useState(b.suggestion || 5),
    [waste, setWaste] = useState(false);
  const after = Math.round((b.list * (100 - pct)) / 100),
    below = after < b.cost;
  return (
    <div className="stack">
      <div className="row">
        <Product p={b.p} sub={'Lot ' + b.lot} />
        <Tag b={b} />
      </div>
      <div className="two">
        {[
          ['On hand', qty(b.qty, b.p)],
          ['Expiry', pretty(b.expiry)],
          ['Cost / ' + b.p.unit, rupees(b.cost)],
          ['Current / ' + b.p.unit, rupees(b.rate)],
        ].map(([label, v]) => (
          <div key={label}>
            <small>{label}</small>
            <b>{v}</b>
          </div>
        ))}
      </div>
      {b.days <= 0 ? (
        <div className="note warning">
          Blocked at checkout. Separate this lot and record disposal when completed.
        </div>
      ) : (
        <>
          <div className="note">
            {b.risk != null ? (
              <>
                <b>{qty(b.risk, b.p)} projected surplus</b>
                <small>
                  Demand allocated to this lot is {qty(b.qty - b.risk, b.p)} over {b.days} selling days.{' '}
                  {b.p.plan.forecast.model}.{' '}
                  {b.extended && 'Days after day 90 use the latest seven observed days as an estimate.'}
                </small>
              </>
            ) : (
              <span>
                {b.p.plan?.forecast.reason ||
                  'Open Forecasts to see the daily target or try a sales rate.'}
              </span>
            )}
          </div>
          <button className="primary" onClick={() => open('checkout', { b })}>
            <ShoppingBasket size={18} /> Sell this lot
          </button>
          {s.manager && (
            <>
              <h3>Manager pricing</h3>
              <small>
                {b.blocked
                  ? 'Suggested ' + b.offered + '% would be below cost.'
                  : b.suggestion
                    ? 'Suggested markdown is ' + b.suggestion + '% based on surplus and days left.'
                    : 'No further markdown suggested.'}{' '}
                Original price {rupees(b.list)}.
              </small>
              <div className="toggle">
                {[0, 5, 10, 15, 20].map((n) => (
                  <button key={n} className={n === pct ? 'on' : ''} onClick={() => setPct(n)}>
                    {n}%
                  </button>
                ))}
              </div>
              <div className="row">
                <span>
                  New price <b>{rupees(after)}</b>
                </span>
                <span>Margin {rupees(after - b.cost)}</span>
              </div>
              {below ? (
                <div className="note warning">Below cost. This discount is blocked.</div>
              ) : (
                <button
                  className="outline"
                  disabled={busy || after === b.rate}
                  onClick={() => run('price', { batchId: b.id, percent: pct })}
                >
                  Approve price
                </button>
              )}
            </>
          )}
        </>
      )}
      {s.manager && (
        <>
          {waste ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                run('waste', { batchId: b.id, ...collect(e) });
              }}
            >
              <Field
                label={'Write-off quantity (' + b.p.unit + ')'}
                type="number"
                name="quantity"
                step={step(b.p)}
                min={step(b.p)}
                max={val(b.qty, b.p)}
                defaultValue={val(b.qty, b.p)}
              />
              <Field
                label="Reason"
                name="reason"
                maxLength={120}
                defaultValue={b.days <= 0 ? 'Expired' : ''}
              />
              <button disabled={busy} className="danger">
                Confirm write-off
              </button>
            </form>
          ) : (
            <button className="plain red" onClick={() => setWaste(true)}>
              Record waste
            </button>
          )}
        </>
      )}
    </div>
  );
}
const headings = {
  batch: 'Batch details',
  checkout: 'Checkout',
  receive: 'Receive stock',
  order: 'Plan an order',
  cancel: 'Cancel order',
};
export function Modal({ modal, s, open, close, finish }) {
  const { mode, order } = modal;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const request = useRef({}),
    dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
    return () => dialog.current?.close();
  }, []);
  async function review(fn) {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function run(kind, x) {
    const key = JSON.stringify([kind, x]);
    if (key !== request.current.key) request.current = { key, id: uid() };
    review(async () => {
      const r = await api('actions/' + kind, { ...x, requestId: request.current.id });
      finish(r.event);
    });
  }
  const props = { ...modal, s, run, busy, review, open };
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-labelledby="dialogTitle"
    >
      <div className="modal">
        <header className="row">
          <h2 id="dialogTitle">{headings[mode]}</h2>
          <button className="icon" disabled={busy} aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {mode === 'receive' ? (
          <Receive {...props} />
        ) : mode === 'checkout' ? (
          <Checkout {...props} />
        ) : mode === 'batch' ? (
          <Batch {...props} />
        ) : mode === 'order' ? (
          <Order {...props} />
        ) : (
          <>
            <p>
              Cancel the planned delivery of {qty(order.qty, s.product(order.sku))} of{' '}
              {s.product(order.sku).name} due {pretty(order.due)}?
            </p>
            <button
              className="danger"
              disabled={busy}
              onClick={() => run('cancel', { orderId: order.id })}
            >
              Cancel this order
            </button>
          </>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
      </div>
    </dialog>
  );
}
