import { shift, empty, scale } from './rules.js';
export function demo(today) {
  const s = empty();
  const rows = [
    [
      'MILK-01',
      'Toned milk',
      'Dairy',
      12,
      24,
      30,
      [
        [5, 100],
        [9, 24],
      ],
    ],
    [
      'BRD-02',
      'Whole wheat bread',
      'Bakery',
      8,
      32,
      45,
      [
        [2, 26],
        [5, 20],
      ],
    ],
    [
      'CRD-03',
      'Natural curd',
      'Dairy',
      9,
      19,
      25,
      [
        [1, 7],
        [6, 36],
      ],
    ],
    ['ATR-04', 'Wheat flour', 'Pantry', 3, 38, 48, [[18, 32.5]], 'kg'],
    ['JCE-05', 'Orange juice', 'Drinks', 5, 55, 70, [[4, 34]]],
    ['EGG-06', 'Farm eggs', 'Dairy', 18, 5, 7, [[8, 55]]],
    [
      'PNR-07',
      'Fresh paneer',
      'Dairy',
      6,
      82,
      105,
      [
        [-1, 4],
        [3, 15],
      ],
    ],
    ['BUN-08', 'Brioche rolls', 'Bakery', 4, 38, 39, [[2, 19]]],
    ['RIC-09', 'Sona masuri rice', 'Pantry', 6, 52, 65, [[42, 45.25]], 'kg'],
    ['TOF-10', 'Silken tofu', 'Chilled', 0, 60, 85, [[6, 14]]],
    ['BTR-11', 'Salted butter', 'Dairy', 4, 44, 58, [[21, 14]]],
    ['APP-12', 'Gala apples', 'Produce', 3, 140, 175, [[3, 14.75]], 'kg'],
  ];
  for (const [i, [sku, name, category, rate, cost, price, lots, unit = 'pc']] of rows.entries()) {
    const p = { sku, name, category, unit, lead: 2, since: shift(today, rate ? -90 : 0) };
    s.products.push(p);
    for (const [j, [life, v]] of lots.entries()) {
      const qty = v * scale(p);
      s.batches.push({
        id: sku + '-' + j,
        sku,
        lot: 'EG-' + (100 + i) + (j ? 'B' : 'A'),
        expiry: shift(today, life),
        qty,
        received: qty,
        cost: cost * 100,
        rate: price * 100,
        list: price * 100,
        arrived: shift(today, rate ? -2 : 0),
      });
    }
    if (rate)
      for (let d = 90; d > 0; d--) {
        const day = shift(today, -d),
          weekend = [0, 6].includes(new Date(day).getUTCDay());
        const delta = i === 0 ? 0 : (weekend ? 2 : 0) + ((i * 5 + d * 7) % 3) - 1;
        s.history.push({
          sku,
          day,
          qty: (rate + delta) * scale(p),
          price: price * 100,
          censored: false,
        });
      }
  }
  s.orders.push({ id: 'sample-order', sku: 'EGG-06', qty: 30, due: shift(today, 2), status: 'open' });
  return s;
}
