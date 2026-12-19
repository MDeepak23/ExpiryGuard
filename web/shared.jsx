import { Milk, Apple, Wheat, CupSoda, Package, IceCreamBowl, Egg } from 'lucide-react';
export const mult = (p) => (p.unit === 'kg' ? 1000 : 1);
export const val = (q, p) => q / mult(p);
export const qty = (q, p) =>
  q == null ? '—' : val(q, p).toLocaleString('en-IN', { maximumFractionDigits: 3 }) + ' ' + p.unit;
export const rupees = (v, n = 2) =>
  '₹' + (v / 100).toLocaleString('en-IN', { maximumFractionDigits: n, minimumFractionDigits: n });
export const pretty = (day, fmt = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { timeZone: 'UTC', ...fmt });
export const shift = (d, n) => new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
export const step = (p) => (p?.unit === 'kg' ? 0.001 : 1);
export const token = () => JSON.parse(sessionStorage.getItem('eg') || 'null');
export const shortDate = (d) => pretty(d, { day: 'numeric', month: 'short' });
export const uid = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((v) => v.toString(16).padStart(2, '0')).join('');
export async function api(path, body, download) {
  const options = {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token()?.token || '') },
    signal: AbortSignal.timeout(60000),
  };
  if (body) options.body = JSON.stringify(body);
  const resp = await fetch(process.env.PUBLIC_API_ORIGIN + '/api/' + path, options);
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    if (resp.status === 401 && path !== 'login') {
      sessionStorage.removeItem('eg');
      location.reload();
    }
    throw Error(err.error || 'Could not complete the request.');
  }
  if (download) {
    const url = URL.createObjectURL(await resp.blob()),
      a = document.createElement('a');
    a.download = download;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return;
  }
  return resp.json();
}
export function decorate(s, plan) {
  const products = s.products.map((p) => ({ ...p, plan: plan?.results.find((r) => r.sku === p.sku) }));
  const product = (sku) => products.find((p) => p.sku === sku);
  const lots = s.batches
    .filter((b) => b.qty > 0)
    .map((b) => {
      const p = product(b.sku),
        days = (Date.parse(b.expiry) - Date.parse(s.today)) / 86400000;
      return {
        ...b,
        p,
        days,
        kind: days <= 0 ? 'Blocked' : days <= 2 ? 'Urgent' : days <= 7 ? 'Soon' : 'Fresh',
        ...p.plan?.batches.find((x) => x.id === b.id),
      };
    })
    .sort((a, b) => a.days - b.days || a.lot.localeCompare(b.lot));
  return { ...s, products, product, lots, plan, manager: token()?.role === 'manager' };
}
export function Product({ p, sub }) {
  const icons = {
    Dairy: Milk,
    Bakery: Wheat,
    Produce: Apple,
    Chilled: IceCreamBowl,
    Pantry: Wheat,
    Drinks: CupSoda,
  };
  const Icon = p.sku === 'EGG-06' ? Egg : Object.hasOwn(icons, p.category) ? icons[p.category] : Package;
  return (
    <div className="product">
      <span className={'tile ' + (Object.hasOwn(icons, p.category) ? p.category : '')}>
        <Icon size={19} />
      </span>
      <div>
        <b>{p.name}</b>
        <small>{sub ?? p.sku}</small>
      </div>
    </div>
  );
}
export function Tag({ b }) {
  return (
    <span className={'tag ' + b.kind}>
      <i />
      {b.days <= 0 ? 'Blocked' : b.days === 1 ? '1 day' : b.days + ' days'}
    </span>
  );
}
export const empty = <div className="empty">No records to show.</div>;
export function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" />
      ExpiryGuard
    </div>
  );
}
export const labels = {
  receive: 'Batch saved',
  sale: 'Sale saved',
  waste: 'Write-off saved',
  price: 'Price change saved',
  order: 'Order saved',
  cancel: 'Order cancelled',
};
