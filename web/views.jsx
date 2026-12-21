import Deadline from './Deadline.jsx';
import { useState } from 'react';
import {
  Package,
  CalendarClock,
  Ban,
  TrendingDown,
  ArrowRight,
  Search,
  ChevronRight,
  Download,
  Truck,
  ShoppingBag,
  ArrowUpRight,
  Wallet,
  Trash2,
  IndianRupee,
} from 'lucide-react';
import { Product, Tag, qty, rupees, pretty, shortDate, empty, mult, val } from './shared.jsx';
const groups = [
  ['Fresh', 'Over 7 days', '#258667'],
  ['Soon', '3–7 days', '#f5bb52'],
  ['Urgent', '1–2 days', '#f3884b'],
  ['Blocked', 'Expired', '#cc5060'],
];
const sum = (xs, f) => xs.reduce((acc, x) => acc + f(x), 0);
function Metrics({ items }) {
  return (
    <section className="metrics">
      {items.map(([Icon, label, value, caption, theme, click]) => (
        <button key={label} className={'metric ' + theme} onClick={click} disabled={!click}>
          <div className="row">
            <span>{label}</span>
            <span className="tile">
              <Icon size={19} />
            </span>
          </div>
          <strong>{value}</strong>
          <small>{caption}</small>
        </button>
      ))}
    </section>
  );
}
function Ring({ s, go }) {
  const total = s.lots.length;
  let start = 0;
  const arcs = groups.map(([key, name, color]) => {
    const n = s.lots.filter((b) => b.kind === key).length;
    const pct = (n * 100) / (total || 1),
      offset = start;
    start += pct;
    return { key, name, n, color, pct, offset };
  });
  return (
    <section className="panel ring">
      <h2>Expiry breakdown</h2>
      <div className="dial">
        <svg viewBox="0 0 120 120" role="img" aria-label="Batches by days to expiry">
          <circle cx="60" cy="60" r="49" stroke="#eff3ef" />
          {arcs
            .filter((a) => a.n > 0)
            .map((a) => (
              <circle
                key={a.key}
                cx="60"
                cy="60"
                r="49"
                pathLength="100"
                stroke={a.color}
                strokeDasharray={Math.max(0, a.pct - (a.pct < 100 ? 0.78 : 0)) + ' 100'}
                strokeDashoffset={-a.offset}
              />
            ))}
        </svg>
        <div>
          <strong>{total}</strong>
          <small>Batches</small>
        </div>
      </div>
      <div className="legend">
        {arcs.map((a) => (
          <button key={a.key} onClick={() => go('Inventory', a.key)}>
            <i style={{ background: a.color }} />
            {a.name}
            <b>{a.n}</b>
          </button>
        ))}
      </div>
    </section>
  );
}
function Quick({ s, go, open }) {
  const urgent = s.lots.filter((l) => l.days <= 7).slice(0, 5);
  return (
    <section className="panel">
      <div className="row">
        <h2>Needs attention</h2>
        <button className="link" onClick={() => go('Alerts')}>
          All alerts <ArrowRight size={15} />
        </button>
      </div>
      {urgent.length ? (
        <div className="priority">
          <div className="colheads">
            <span>Product / lot</span>
            <span>On hand</span>
            <span>Expiry</span>
            <span />
          </div>
          {urgent.map((l) => (
            <button key={l.id} className="pick" onClick={() => open('batch', { b: l })}>
              <Product p={l.p} sub={l.lot + (l.extended ? ' · Long-range estimate' : '')} />
              <span>{qty(l.qty, l.p)}</span>
              <Tag b={l} />
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      ) : (
        <div className="empty">No blocked lots or batches due within a week.</div>
      )}
    </section>
  );
}
function Trend({ s }) {
  const [selected, select] = useState('');
  const chosen = s.trend.find((d) => d.day === selected) || s.trend.at(-1);
  const sales = s.events.filter((e) => e.kind === 'sale' && e.day === chosen.day);
  const peak = s.trend.reduce((best, r) => (r.value >= best.value ? r : best));
  const max = Math.max(100, ...s.trend.map((r) => r.value));
  return (
    <section className="panel">
      <div className="row">
        <h2>Sales trend</h2>
        <span className="badge">14 days</span>
      </div>
      <div className="bars">
        {s.trend.map(({ day, value }, i) => (
          <div
            key={day}
            title={pretty(day) + ' · ' + rupees(value)}
            role="button"
            tabIndex={0}
            aria-label={pretty(day) + ' revenue ' + rupees(value)}
            aria-pressed={chosen.day === day}
            onClick={() => select(day)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                select(day);
              }
            }}
          >
            <div style={{ height: (value ? (100 * value) / max : 0) + '%' }} />
            <small>{i % 3 === 0 ? shortDate(day) : ''}</small>
          </div>
        ))}
      </div>
      <div className="revenue" aria-live="polite">
        <b>
          {shortDate(chosen.day)} · {rupees(chosen.value)} revenue
        </b>
        <small>
          {s.demo ? 'Includes simulated history. ' : ''}Peak revenue {rupees(peak.value)} on{' '}
          {shortDate(peak.day)}. Select a bar to inspect a day.
        </small>
        {!!sales.length && (
          <details key={chosen.day}>
            <summary>
              View {sales.length} sale {sales.length === 1 ? 'line' : 'lines'}
            </summary>
            {sales.map((e) => (
              <div key={e.id} className="row">
                <div>
                  {s.product(e.sku)?.name} · {qty(e.qty, s.product(e.sku))}
                  <small>Lot {e.lines.map((l) => l.lot).join(', ')}</small>
                </div>
                <b>{rupees(e.total)}</b>
              </div>
            ))}
          </details>
        )}
      </div>
    </section>
  );
}
function Summary({ s, go, open }) {
  const holds = s.lots.filter((l) => l.days <= 0),
    risk = s.lots.filter((l) => l.risk > 0);
  const cost = sum(risk, (b) => b.projectedCost);
  return (
    <>
      <Metrics
        items={[
          [
            Package,
            'Batches on hand',
            s.lots.length,
            s.products.length + ' products · all batches',
            'mint',
            () => go('Inventory'),
          ],
          [
            CalendarClock,
            'Expiring soon',
            s.alerts.length - holds.length,
            'Within 7 days',
            'orange',
            () => go('Alerts', 'Expiring'),
          ],
          [
            Ban,
            'Blocked lots',
            holds.length,
            'Excluded from checkout',
            'rose',
            () => go('Alerts', 'Blocked'),
          ],
          [
            TrendingDown,
            'Cost at risk',
            !s.plan ? '…' : s.lots.some((l) => l.risk != null) ? rupees(cost, 0) : '—',
            s.plan
              ? !s.lots.some((l) => l.risk != null)
                ? 'View daily sales scenarios'
                : risk.length +
                  ' lots with surplus' +
                  (risk.some((l) => l.extended) ? ' · includes estimates' : '')
              : 'Calculating forecast',
            'violet',
            () => go('Forecasts'),
          ],
        ]}
      />
      <div className="split">
        <Quick {...{ s, go, open }} />
        <Ring {...{ s, go }} />
      </div>
      <div className="split">
        <Trend s={s} />
        <section className="panel">
          <div className="row">
            <h2>Next deliveries</h2>
            <button className="link" onClick={() => go('Orders')}>
              Orders <ArrowRight size={15} />
            </button>
          </div>
          {!s.orders.some((o) => o.status === 'open')
            ? empty
            : s.orders
                .filter((o) => o.status === 'open')
                .sort((a, b) => a.due.localeCompare(b.due))
                .slice(0, 3)
                .map((o) => (
                  <div className="row shipment" key={o.id}>
                    <Product p={s.product(o.sku)} sub={qty(o.qty, s.product(o.sku))} />
                    <b>{shortDate(o.due)}</b>
                  </div>
                ))}
        </section>
      </div>
    </>
  );
}
function Table({ headers, children }) {
  return (
    <div className="table">
      <table>
        <thead>
          <tr>
            {headers.map((k) => (
              <th key={k}>{k}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
function Lots({ s, open, alerts, filter, setFilter }) {
  const [search, setSearch] = useState('');
  const items = s.lots.filter(
    (b) =>
      (!alerts || b.days <= 7) &&
      (filter === 'All' ||
        b.kind === filter ||
        (filter === 'Expiring' && b.days > 0 && b.days <= 7) ||
        (filter === 'Surplus' && b.risk > 0)) &&
      [b.p.name, b.lot, b.sku, b.p.category]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase())
  );
  return (
    <section className="panel">
      <div className="row tools">
        <div className="search">
          <Search size={18} />
          <input
            aria-label="Find inventory"
            placeholder="Find a product, SKU or lot"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select aria-label="Filter stock" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {[
            'All',
            ...(!alerts ? ['Fresh'] : []),
            'Soon',
            'Urgent',
            'Expiring',
            'Blocked',
            'Surplus',
          ].map((k) => (
            <option key={k} value={k}>
              {k === 'All'
                ? 'All batches'
                : k === 'Expiring'
                  ? 'Next 7 days'
                  : k === 'Fresh'
                    ? 'Over 7 days'
                    : k === 'Urgent'
                      ? '1–2 days'
                      : k === 'Soon'
                        ? '3–7 days'
                        : k}
            </option>
          ))}
        </select>
      </div>
      <Table headers={['Product / SKU', 'Lot', 'Remaining', 'Expiry', 'Status', 'Rate', 'At risk', '']}>
        {items.map((l) => (
          <tr key={l.id} onClick={() => open('batch', { b: l })}>
            <td>
              <Product p={l.p} />
            </td>
            <td>{l.lot}</td>
            <td>{qty(l.qty, l.p)}</td>
            <td>{pretty(l.expiry)}</td>
            <td>
              <Tag b={l} />
            </td>
            <td>{rupees(l.rate)}</td>
            <td>
              {l.risk != null
                ? qty(l.risk, l.p)
                : l.earlyLeft != null
                  ? qty(l.earlyLeft, l.p) + ' · early'
                  : l.days > 0 && l.target != null
                    ? qty(l.target, l.p) + '/day target'
                    : '—'}
            </td>
            <td>
              <button className="link" aria-label={'Review ' + l.lot}>
                Review <ChevronRight size={15} />
              </button>
            </td>
          </tr>
        ))}
      </Table>
      {!items.length ? (
        empty
      ) : (
        <small className="foot">
          {items.length} batches · Earliest expiry first. A dash means no estimate.
        </small>
      )}
    </section>
  );
}
function Forecasts({ s, open, reload }) {
  const [selected, select] = useState(s.products[0]?.sku);
  const p = s.product(selected) || s.products[0];
  if (!p) return empty;
  const lots = s.lots.filter((l) => l.sku === p.sku && l.days > 0);
  return (
    <>
      <section className="forecast-workspace">
        <div className="forecast-product">
          <label>
            <span>Product</span>
            <select aria-label="Forecast product" value={p.sku} onChange={(e) => select(e.target.value)}>
              {s.products.map((p) => (
                <option key={p.sku} value={p.sku}>
                  {p.name} · {p.sku}
                </option>
              ))}
            </select>
          </label>
          <small className="forecast-version">ExpiryGuard 2.3</small>
        </div>
        <Deadline key={p.sku} lots={lots} product={p} open={open} s={s} reload={reload} />
      </section>
      <section className="panel">
        <h2>Products with projected surplus</h2>
        {!s.lots.some((l) => l.risk > 0) ? (
          <div className="empty">
            No model-based surplus to review. Planning scenarios and early estimates stay separate.
          </div>
        ) : (
          s.lots
            .filter((l) => l.risk > 0)
            .map((l) => (
              <button
                className="row shipment jump"
                key={l.id}
                onClick={() => {
                  select(l.sku);
                  scrollTo(0, 0);
                }}
              >
                <Product p={l.p} sub={l.lot + (l.extended ? ' · Long-range estimate' : '')} />
                <b>
                  <span>{qty(l.risk, l.p)} at risk</span> · {rupees(l.projectedCost)}
                </b>
                <ArrowUpRight size={16} />
              </button>
            ))
        )}
      </section>
    </>
  );
}
function Orders({ s, open }) {
  const outstanding = s.orders.filter((o) => o.status === 'open');
  return (
    <>
      <section className="panel">
        <div className="row">
          <h2>Planned deliveries</h2>
          {s.manager && (
            <button className="outline" onClick={() => open('order')}>
              <Truck size={16} /> New order
            </button>
          )}
        </div>
        {!outstanding.length
          ? empty
          : outstanding.map((o) => (
              <div className="row shipment" key={o.id}>
                <Product p={s.product(o.sku)} sub={qty(o.qty, s.product(o.sku))} />
                <span className={o.due < s.today ? 'red' : ''}>
                  {o.due < s.today ? 'Overdue' : 'Due'} {shortDate(o.due)}
                </span>
                <div className="actions">
                  <button className="link" onClick={() => open('receive', { order: o })}>
                    Receive
                  </button>
                  {s.manager && (
                    <button className="plain red" onClick={() => open('cancel', { order: o })}>
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
      </section>
      <section className="panel">
        <h2>Suggested purchases</h2>
        <p>
          Seven days of demand from delivery, after FEFO allocation and incoming orders. Check overdue
          deliveries separately.
        </p>
        <Table headers={['Product', 'Lead time', 'Incoming', 'Before delivery gap', 'Suggested', '']}>
          {s.products.map((p) => (
            <tr key={p.sku}>
              <td>
                <Product p={p} sub={p.plan?.forecast.model} />
              </td>
              <td>{p.lead} days</td>
              <td>{qty(p.plan?.incoming, p)}</td>
              <td>{qty(p.plan?.before, p)}</td>
              <td>
                <b>{qty(p.plan?.reorder, p)}</b>
              </td>
              <td>
                {s.manager && (
                  <button className="link" onClick={() => open('order', { product: p })}>
                    Plan order
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </section>
    </>
  );
}
function PriceLog({ s }) {
  const byId = new Map(s.batches.map((b) => [b.id, b]));
  const periods = [],
    active = new Map(),
    stock = new Map();
  for (const e of s.events) {
    if (e.kind === 'receive') stock.set(e.batchId, e.qty);
    if (e.kind === 'price') {
      const b = byId.get(e.batchId);
      if (!b) continue;
      const before = active.get(b.id);
      if (before) before.ended = true;
      const row = {
        e,
        b,
        sold: 0,
        revenue: 0,
        profit: 0,
        left: e.qtyAtChange ?? stock.get(b.id) ?? b.received,
      };
      periods.push(row);
      active.set(b.id, row);
    }
    if (e.kind !== 'sale' && e.kind !== 'waste') continue;
    const lines = e.kind === 'sale' ? e.lines : [{ id: e.batchId, qty: e.qty }];
    for (const l of lines) {
      const b = byId.get(l.id);
      if (!b) continue;
      stock.set(b.id, (stock.get(b.id) ?? b.received) - l.qty);
      const row = active.get(b.id);
      if (!row) continue;
      row.left -= l.qty;
      if (e.kind === 'sale') {
        row.sold += l.qty;
        row.revenue += l.value;
        row.profit += l.value - Math.round((l.qty * b.cost) / mult(s.product(b.sku)));
      }
    }
  }
  if (!periods.length) return null;
  return (
    <section className="panel price-log">
      <h2>Price change results</h2>
      <p>
        Each row counts confirmed sales until the next price change or today. Stock left also reflects
        write-offs. Gross profit covers sold units only.
      </p>
      <Table
        headers={['Product · Lot', 'Applied', 'Price', 'Sold', 'Revenue', 'Gross profit', 'Stock left']}
      >
        {periods.reverse().map(({ e, b, sold, revenue, profit, left, ended }) => {
          const p = s.product(b.sku);
          return (
            <tr key={e.id}>
              <td>
                {p.name} · {b.lot}
              </td>
              <td>
                {pretty(e.day)} ·{' '}
                {ended ? 'Ended' : left === 0 ? 'Depleted' : b.expiry <= s.today ? 'Expired' : 'Current'}
              </td>
              <td>
                {rupees(e.rate)} · {e.percent}% off
              </td>
              <td>{qty(sold, p)}</td>
              <td>{rupees(revenue)}</td>
              <td>{rupees(profit)}</td>
              <td>{qty(left, p)}</td>
            </tr>
          );
        })}
      </Table>
    </section>
  );
}
function Reports({ s, download }) {
  const sales = s.events.filter((e) => e.kind === 'sale'),
    waste = s.events.filter((e) => e.kind === 'waste');
  const receipts = new Set(sales.map((e) => e.receiptId || e.id)).size;
  const stockouts = new Set(
    sales.filter((e) => e.soldOut).map((e) => (e.receiptId || e.id) + ':' + e.sku)
  ).size;
  const revenue = sum(sales, (e) => e.total),
    loss = sum(waste, (e) => e.cost),
    margin = revenue - loss - sum(sales, (e) => e.cost);
  return (
    <>
      <Metrics
        items={[
          [
            Wallet,
            'Recorded sales',
            rupees(revenue),
            receipts + (receipts === 1 ? ' checkout' : ' checkouts'),
            'mint',
          ],
          [Trash2, 'Waste at cost', rupees(loss), waste.length + ' write-offs', 'rose'],
          [IndianRupee, 'Contribution', rupees(margin), 'After goods and waste', 'violet'],
          [ShoppingBag, 'Stockouts', stockouts, 'Sales depleting a SKU', 'orange'],
        ]}
      />
      <Trend s={s} />
      {s.manager && <PriceLog s={s} />}
      <section className="panel">
        <div className="row tools">
          <h2>Activity log</h2>
          {s.manager && (
            <div className="actions">
              {['inventory', 'sales', 'ledger'].map((k) => (
                <button key={k} className="outline" onClick={() => download(k)}>
                  <Download size={15} /> {k} CSV
                </button>
              ))}
            </div>
          )}
        </div>
        <p>
          Totals reflect recorded transactions only. Stockouts count depletion events, not unobserved
          demand.
        </p>
        {!s.events.length ? (
          empty
        ) : (
          <Table headers={['Date', 'User', 'Action', 'Product', 'Quantity', 'Details']}>
            {[...s.events].reverse().map((e) => (
              <tr key={e.id}>
                <td>{pretty(e.day)}</td>
                <td>{e.actor}</td>
                <td style={{ textTransform: 'capitalize' }}>{e.kind}</td>
                <td>{s.product(e.sku).name}</td>
                <td>{e.qty == null ? '—' : qty(e.qty, s.product(e.sku))}</td>
                <td>
                  {e.kind === 'price'
                    ? e.percent + '% · ' + rupees(e.rate)
                    : e.kind === 'sale'
                      ? e.lines.map((l) => l.lot).join(', ') + ' · ' + rupees(e.total)
                      : e.reason || e.lot || e.due || '—'}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </section>
    </>
  );
}
export const pages = { Overview: Summary, Inventory: Lots, Alerts: Lots, Forecasts, Orders, Reports };
