// One unit per SKU. All persisted quantities are integers.
export const unitNames = Object.freeze({
  pc: 'Pieces',
  kg: 'Kilograms',
  g: 'Grams',
  L: 'Litres',
  mL: 'Millilitres',
  pack: 'Packs',
  box: 'Boxes',
  btl: 'Bottles',
});
export const factor = (p) => (['kg', 'L'].includes(p?.unit) ? 1000 : 1);
export const stepSize = (p) => 1 / factor(p);
