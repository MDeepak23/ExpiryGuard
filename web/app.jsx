import { createRoot } from 'react-dom/client';
import { useState, useEffect, useRef } from 'react';
import {
  LayoutDashboard,
  Package,
  ChartNoAxesCombined,
  Bell,
  ClipboardList,
  ChartColumn,
  Plus,
  ShoppingBasket,
  Menu,
  RefreshCw,
  LogOut,
  Store,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { Brand, api, token, decorate, pretty, labels, rupees } from './shared.jsx';
import { pages } from './views.jsx';
import { Modal } from './forms.jsx';
const nav = [
  ['Overview', LayoutDashboard],
  ['Inventory', Package],
  ['Alerts', Bell],
  ['Forecasts', ChartNoAxesCombined],
  ['Orders', ClipboardList],
  ['Reports', ChartColumn],
];
const titles = {
  Overview: 'Stock overview',
  Inventory: 'Batch inventory',
  Alerts: 'Expiry alerts',
  Forecasts: 'Demand forecasts',
  Orders: 'Purchase orders',
  Reports: 'Store reports',
};
function Login({ enter }) {
  const [demo, mode] = useState(false),
    [error, fail] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api('health')
      .then((r) => mode(r.demo))
      .catch(() => fail('Cannot reach the store. Wait a minute and refresh this page.'));
  }, []);
  async function signIn(payload) {
    setBusy(true);
    fail('');
    try {
      const session = await api('login', payload);
      sessionStorage.setItem('eg', JSON.stringify(session));
      enter(session);
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <div className="loginbox">
        <Brand />
        <h1>{demo ? 'Explore the demo store' : 'Sign in to your store'}</h1>
        {demo ? (
          <div className="stack">
            <p>
              Try checkout, expiry alerts and order planning with simulated stock. Changes stay in this
              demo.
            </p>
            {['manager', 'staff'].map((name) => (
              <button
                key={name}
                className={name === 'manager' ? 'primary' : 'outline'}
                disabled={busy}
                onClick={() =>
                  signIn({ name, password: name === 'manager' ? 'Demo-Manager-11' : 'Demo-Staff-11' })
                }
              >
                Continue as {name} <ArrowRight size={17} />
              </button>
            ))}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              signIn(Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <label>
              Username
              <input name="name" required autoComplete="username" />
            </label>
            <label>
              Password
              <input type="password" name="password" required autoComplete="current-password" />
            </label>
            <button className="primary" disabled={busy}>
              Sign in
            </button>
          </form>
        )}
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
function App() {
  const [user, enter] = useState(token),
    [tab, setTab] = useState('Overview'),
    [modal, popup] = useState(null),
    [store, setStore] = useState(null),
    [plan, setPlan] = useState(null);
  const [notice, tell] = useState(''),
    [filter, setFilter] = useState('All'),
    [issue, fail] = useState(''),
    [drawer, menu] = useState(false);
  const version = useRef(0),
    last = useRef('');
  async function load(force = false) {
    const current = ++version.current;
    try {
      const inventory = await api('store');
      if (version.current !== current) return;
      setStore(inventory);
      fail('');
      const key = inventory.today + '/' + inventory.rev;
      if (key !== last.current || force) {
        if (last.current !== key) setPlan(null);
        const next = await api('plan');
        if (version.current !== current) return;
        if (next.rev === inventory.rev && next.today === inventory.today) {
          last.current = key;
          setPlan(next);
        } else load();
      }
    } catch (e) {
      if (version.current === current) fail(e.message);
    }
  }
  useEffect(() => {
    if (!user) return;
    load(true);
    const timer = setInterval(() => load(true), 60000);
    return () => {
      clearInterval(timer);
      version.current++;
    };
  }, [user]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => tell(''), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  if (!user) return <Login enter={enter} />;
  const open = (mode, props) => popup({ mode, ...props });
  const go = (name, kind = 'All') => {
    setTab(name);
    setFilter(kind);
    menu(false);
    window.scrollTo(0, 0);
  };
  const finish = (e) => {
    popup(null);
    tell(labels[e.kind] + (e.total ? ' · ' + rupees(e.total) : ''));
    load(true);
  };
  const logout = async () => {
    try {
      await api('logout', {});
    } catch {}
    sessionStorage.removeItem('eg');
    location.reload();
  };
  const download = (kind) =>
    api('export/' + kind, null, 'ExpiryGuard-' + kind + '.csv').catch((e) => fail(e.message));
  if (!store)
    return (
      <div className="login">
        <div className="loginbox">
          {issue || 'Opening your store…'}
          {issue && (
            <button className="outline" onClick={() => load(true)}>
              Retry
            </button>
          )}
        </div>
      </div>
    );
  const s = decorate(store, plan),
    Page = pages[tab];
  return (
    <div className="shell">
      {drawer && <div className="scrim" onClick={() => menu(false)} />}
      <aside className={drawer ? 'show' : ''}>
        <Brand />
        <div className="branch">
          <Store size={19} />
          <div>
            {s.demo ? 'Demo grocery' : 'Main store'}
            <small>{s.demo ? 'Simulated data' : 'Store inventory'}</small>
          </div>
        </div>
        <nav>
          <small>WORKSPACE</small>
          {nav.map(([name, Icon]) => (
            <button key={name} className={tab === name ? 'active' : ''} onClick={() => go(name)}>
              <Icon size={19} />
              {name}
              {name === 'Alerts' && s.alerts.length > 0 && <span>{s.alerts.length}</span>}
            </button>
          ))}
        </nav>
        <div className="account">
          <span>{user.name[0].toUpperCase()}</span>
          <div>
            <b>{user.name}</b>
            <small>
              {s.mode} · {s.demo ? 'Demo' : 'Store'}
            </small>
          </div>
          <button aria-label="Sign out" title="Sign out" onClick={logout}>
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <main>
        <div className="inside">
          <div className="top">
            <div>
              <button className="mobileNav icon" aria-label="Navigation" onClick={() => menu(true)}>
                <Menu />
              </button>
              <span>
                {pretty(s.today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </span>
            </div>
            <div>
              <span className="source">
                <i />
                {!plan
                  ? 'Calculating'
                  : plan.engine === 'service'
                    ? 'Forecast service'
                    : plan.engine === 'fallback'
                      ? 'Fallback forecast'
                      : 'Local forecast'}
              </span>
              <button title="Refresh" aria-label="Refresh" className="icon" onClick={() => load(true)}>
                <RefreshCw size={17} />
              </button>
              <button
                title="Expiry alerts"
                aria-label="Expiry alerts"
                className="icon bell"
                onClick={() => go('Alerts')}
              >
                <Bell size={19} />
                {!!s.alerts.length && <i />}
              </button>
            </div>
          </div>
          <div className="row title">
            <h1>{titles[tab]}</h1>
            <div className="actions">
              <button className="outline" onClick={() => open('checkout')}>
                <ShoppingBasket size={18} />
                Checkout
              </button>
              <button className="primary" onClick={() => open('receive')}>
                <Plus size={18} />
                Receive stock
              </button>
            </div>
          </div>
          {issue && (
            <div role="alert" className="error">
              {issue}{' '}
              <button className="link" onClick={() => load(true)}>
                Try again
              </button>
            </div>
          )}
          {plan?.engine === 'fallback' && (
            <div className="note warning">
              The forecasting service is offline. Estimates use a seven-day moving average.
            </div>
          )}
          <Page
            key={tab}
            {...{ s, go, open, filter, setFilter, download, reload: () => load(true) }}
            alerts={tab === 'Alerts'}
          />
          <footer>
            {s.demo ? 'Simulated inventory · ' : ''}Store time in India · Expiry day is blocked ·{' '}
            {s.mode}
          </footer>
        </div>
      </main>
      {modal && <Modal key={modal.mode} {...{ modal, s, open, finish }} close={() => popup(null)} />}
      {notice && (
        <div className="toast" role="status">
          <ShieldCheck size={18} />
          {notice}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
