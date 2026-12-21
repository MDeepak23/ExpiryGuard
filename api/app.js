import express from 'express';
import { scrypt, randomBytes, timingSafeEqual, randomUUID, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { resolve } from 'node:path';
import {
  dateInIndia,
  check,
  alerts,
  quote,
  quoteCart,
  empty,
  Problem,
  scale,
  product,
  shift,
} from './rules.js';
import { storage } from './storage.js';
import { demo } from './demo.js';
import { priceReview } from './pricing.js';
import { planner, history } from './plan.js';
const derive = promisify(scrypt);
const sessionKey = (token) => createHash('sha256').update(token).digest('hex');
const sessionMs = 8 * 60 * 60 * 1000;
const csvLine = (cells) =>
  cells
    .map((v) => {
      let txt = String(v ?? '');
      if (typeof v === 'string' && /^\s*[=+@-]/.test(txt)) txt = "'" + txt;
      return '"' + txt.replaceAll('"', '""') + '"';
    })
    .join(',');
function report(s, kind, today) {
  const types = {
    inventory: () => [
      ['sku', 'product', 'lot', 'expiry', 'quantity', 'unit', 'cost_INR', 'current_INR', 'status'],
      ...s.batches.map((b) => {
        const p = product(s, b.sku);
        return [
          b.sku,
          p.name,
          b.lot,
          b.expiry,
          b.qty / scale(p),
          p.unit,
          b.cost / 100,
          b.rate / 100,
          !b.qty ? 'empty' : b.expiry <= today ? 'blocked' : 'available',
        ];
      }),
    ],
    sales: () => [
      ['date', 'sku', 'quantity', 'unit', 'last_price_INR', 'possible_stockout', 'source'],
      ...s.products.flatMap((p) =>
        history(s, p, today).map((r) => [
          r.day,
          p.sku,
          r.qty / scale(p),
          p.unit,
          r.prior ? '' : r.price / 100,
          r.censored,
          r.prior ? 'past daily total' : 'store',
        ])
      ),
    ],
    ledger: () => [
      [
        'id',
        'timestamp',
        'actor',
        'type',
        'sku',
        'lot',
        'qty',
        'unit',
        'sale_INR',
        'cost_INR',
        'details',
      ],
      ...s.events.map((e) => {
        const p = product(s, e.sku);
        return [
          e.id,
          e.at,
          e.actor,
          e.kind,
          e.sku,
          e.lot ?? e.lines?.map((l) => l.lot + ' x ' + l.qty / scale(p)).join(' | '),
          e.qty ? e.qty / scale(p) : '',
          p.unit,
          e.total ? e.total / 100 : '',
          e.cost != null ? e.cost / 100 : '',
          e.reason ?? e.due ?? (e.kind === 'price' ? e.percent + '%' : ''),
        ];
      }),
    ],
  };
  check(Object.hasOwn(types, kind), 'Unknown export.', 404);
  return '\ufeff' + types[kind]().map(csvLine).join('\r\n') + '\r\n';
}
export async function createApp(opts = {}) {
  const today = opts.today || dateInIndia,
    isDemo = opts.demo === true;
  const accounts =
    opts.accounts || (isDemo ? { manager: 'Demo-Manager-11', staff: 'Demo-Staff-11' } : {});
  const secret = randomBytes(48);
  check(
    [accounts.manager, accounts.staff].every(
      (p) => typeof p === 'string' && p.length >= 10 && p.length <= 128
    ) && accounts.manager !== accounts.staff,
    'Set different manager and staff passwords of 10 to 128 characters.'
  );
  const users = {};
  for (const name of ['manager', 'staff']) {
    const salt = randomBytes(16);
    users[name] = { name, role: name, salt, digest: await derive(accounts[name], salt, 64) };
  }
  const db = await storage({
    ...opts,
    initial: opts.initial ?? (isDemo ? demo(today()) : empty()),
    storeId: isDemo ? 'demo' : 'store',
  });
  const app = express(),
    sessions = new Map(),
    limits = new Map(),
    predict = planner(opts.mlUrl);
  let cached = null;
  function currentAlerts(s) {
    const day = today();
    if (cached?.rev !== s.rev || cached.day !== day) cached = { rev: s.rev, day, items: alerts(s, day) };
    return cached.items;
  }
  const timer = setInterval(async () => {
    const now = Date.now();
    for (const [id, v] of sessions) if (v <= now) sessions.delete(id);
    for (const [id, v] of limits) if (v.until <= now) limits.delete(id);
    try {
      currentAlerts(await db.read());
    } catch {
      console.error('Could not refresh alerts. Retrying in a minute.');
    }
  }, 60000);
  timer.unref();
  app.disable('x-powered-by');
  if (opts.webOrigin) {
    const origin = new URL(opts.webOrigin);
    if (!['https:', 'http:'].includes(origin.protocol) || opts.webOrigin !== origin.origin)
      throw Error('Set WEB_ORIGIN to the dashboard origin without a trailing slash.');
    app.use('/api', (req, res, next) => {
      res.vary('Origin');
      if (req.get('Origin') === origin.origin) {
        res.set({
          'Access-Control-Allow-Origin': origin.origin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        });
        if (req.method === 'OPTIONS') return res.sendStatus(204);
      } else if (req.method === 'OPTIONS') return res.sendStatus(403);
      next();
    });
  }
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    );
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '32kb' }));
  app.get('/api/health', (_, res) =>
    res.json({ ok: true, demo: isDemo, storage: db.mode, version: '2.3.0' })
  );
  app.post('/api/login', async (req, res) => {
    const id = req.ip,
      now = Date.now(),
      bucket = limits.get(id);
    if (!bucket || bucket.until <= now) limits.set(id, { count: 0, until: now + 60000 });
    check(++limits.get(id).count <= 15, 'Too many attempts. Wait a minute.', 429);
    const { name, password } = req.body || {};
    check(
      typeof name === 'string' && typeof password === 'string' && password.length <= 128,
      'Check username and password.',
      401
    );
    const known = Object.hasOwn(users, name),
      user = known ? users[name] : users.staff;
    const match = timingSafeEqual(await derive(password, user.salt, 64), user.digest);
    check(known && match, 'Check username and password.', 401);
    limits.delete(id);
    const role = user.role,
      expiresAt = new Date(Date.now() + sessionMs);
    let token;
    if (db.sessions) {
      // Production tokens survive a sleeping Render instance. Store only their digests.
      token = randomBytes(32).toString('base64url');
      await db.sessions.insertOne({ _id: sessionKey(token), name, expiresAt });
    } else {
      const jti = randomUUID();
      token = jwt.sign({ name, role, jti }, secret, {
        algorithm: 'HS256',
        expiresIn: '8h',
        issuer: 'expiryguard',
      });
      sessions.set(jti, expiresAt.getTime());
    }
    res.json({ token, name, role, expiresAt });
  });
  app.use('/api', async (req, res, next) => {
    const h = req.get('authorization') || '';
    const denied = () => res.status(401).json({ error: 'Please sign in again.' });
    if (!h.startsWith('Bearer ')) return denied();
    const token = h.slice(7);
    if (db.sessions) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return denied();
      const key = sessionKey(token);
      // TTL cleanup is asynchronous. Always enforce the deadline here.
      const user = await db.sessions.findOne({ _id: key, expiresAt: { $gt: new Date() } });
      if (!user || !Object.hasOwn(users, user.name)) return denied();
      req.user = { name: user.name, role: users[user.name].role, jti: key };
    } else {
      try {
        req.user = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'expiryguard' });
        if (!sessions.has(req.user.jti)) return denied();
      } catch {
        return denied();
      }
    }
    next();
  });
  app.post('/api/logout', async (req, res) => {
    if (db.sessions) await db.sessions.deleteOne({ _id: req.user.jti });
    else sessions.delete(req.user.jti);
    res.json({ ok: true });
  });
  app.get('/api/store', async (req, res) => {
    const s = await db.read(),
      { rev, products, batches, orders } = s;
    const events = s.events.map(({ fingerprint, confirmation, ...e }) => e);
    const trend = Array.from({ length: 14 }, (_, i) => {
      const day = shift(today(), i - 13);
      const simulated = s.history
        .filter((h) => h.day === day)
        .reduce((v, h) => v + Math.round((h.qty * h.price) / scale(product(s, h.sku))), 0);
      return {
        day,
        value:
          simulated +
          events.filter((e) => e.day === day && e.kind === 'sale').reduce((v, e) => v + e.total, 0),
      };
    });
    res.json({
      rev,
      products,
      batches,
      orders,
      events,
      trend,
      today: today(),
      alerts: currentAlerts(s),
      demo: isDemo,
      mode: db.mode,
      supportsCart: true,
      supportsPrior: true,
      supportsPricing: true,
      role: req.user.role,
    });
  });
  app.get('/api/plan', async (req, res) => res.json(await predict(await db.read(), today())));
  app.post('/api/pricing', async (req, res) => {
    check(req.user.role === 'manager', 'Manager approval required.', 403);
    res.json(await priceReview(await db.read(), today(), req.body || {}, predict));
  });
  app.post('/api/cart/quote', async (req, res) => {
    res.json(quoteCart(await db.read(), req.body?.items, today()));
  });
  app.post('/api/quote', async (req, res) => res.json(quote(await db.read(), req.body || {}, today())));
  app.post('/api/actions/:kind', async (req, res) => {
    const r = await db.act(req.params.kind, req.body || {}, req.user, today);
    res.status(r.replayed ? 200 : 201).json(r);
  });
  app.get('/api/export/:kind', async (req, res) => {
    check(req.user.role === 'manager', 'Manager role required.', 403);
    const body = report(await db.read(), req.params.kind, today());
    res
      .attachment('expiryguard-' + req.params.kind + '.csv')
      .type('text/csv')
      .send(body);
  });
  app.use('/api', (_, res) => res.status(404).json({ error: 'Unknown route.' }));
  app.use(express.static(resolve('dist')));
  app.use((err, req, res, next) => {
    if (err instanceof Problem) return res.status(err.status).json({ error: err.message });
    if ([400, 413].includes(err.status))
      return res.status(err.status).json({ error: 'Invalid payload.' });
    console.error('Request failed', err.name, err.code || '');
    res.status(500).json({ error: 'Inventory service unavailable. Please retry.' });
  });
  return {
    app,
    db,
    close: async () => {
      clearInterval(timer);
      await db.close();
    },
  };
}
