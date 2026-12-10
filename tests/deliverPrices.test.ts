import { describe, expect, it } from 'vitest';
import {
  EMPTY_PRICE_LIST,
  formatMoney,
  orderTotals,
  parsePrice,
  parsePriceList,
  priceLabel,
  toPriceInput,
} from '../services/deliver/prices';

const list = {
  currency: 'GBP' as const,
  products: [
    { id: 'a', size: '8 × 10 in', finish: 'Lustre', price: 1999 },
    { id: 'b', size: 'A3', finish: '', price: 10 },
  ],
};

describe('price maths', () => {
  it('reads prices into whole pence', () => {
    expect(parsePrice('12')).toBe(1200);
    expect(parsePrice('12.5')).toBe(1250);
    expect(parsePrice(' £19.99 ')).toBe(1999);
    expect(parsePrice('12,50')).toBe(1250);
    expect(parsePrice('1,250')).toBe(125000);
    expect(parsePrice('₦12,500.00')).toBe(1250000);
    expect(parsePrice('0')).toBe(0);
  });

  it('refuses anything that is not a price', () => {
    ['', 'abc', '-1', '1.999', '1e5', 'NaN', '1.2.3', '99999999999'].forEach((t) => expect(parsePrice(t)).toBeNull());
  });

  it('round-trips a price through its input text', () => {
    [0, 5, 10, 1999, 125000].forEach((p) => expect(parsePrice(toPriceInput(p))).toBe(p));
  });

  it('formats in the list currency', () => {
    expect(formatMoney(1999, 'GBP')).toBe('£19.99');
    expect(formatMoney(1250000, 'NGN')).toContain('12,500.00');
  });

  it('totals without floating-point drift', () => {
    // 0.10 × 3 + 19.99 × 7: 0.1 + 0.1 + 0.1 is not 0.3 in floating point.
    const t = orderTotals([{ photo: 'p1', product: 'b', quantity: 3 }, { photo: 'p2', product: 'a', quantity: 7 }], list);
    expect(t.lines.map((l) => l.total)).toEqual([30, 13993]);
    expect(t.total).toBe(14023);
    expect(t.prints).toBe(10);
  });

  it('ignores lines for products that are not on the list', () => {
    expect(orderTotals([{ photo: 'p1', product: 'gone', quantity: 3 }], list)).toEqual({ lines: [], total: 0, prints: 0 });
  });

  it('labels a product by size and finish', () => {
    expect(priceLabel(list.products[0])).toBe('8 × 10 in, Lustre');
    expect(priceLabel(list.products[1])).toBe('A3');
  });

  it('falls back to an empty pound list when the stored list is damaged', () => {
    expect(EMPTY_PRICE_LIST).toEqual({ currency: 'GBP', products: [] });
    expect(parsePriceList('nonsense')).toEqual(EMPTY_PRICE_LIST);
    expect(parsePriceList('{"currency":"XXX","products":[]}')).toEqual(EMPTY_PRICE_LIST);
    expect(parsePriceList(JSON.stringify({ currency: 'GBP', products: [{ id: 'a', size: 'A4', finish: '', price: -1 }, list.products[0]] })).products).toEqual([list.products[0]]);
    expect(parsePriceList(JSON.stringify(list))).toEqual(list);
  });
});
