/** The photographer's print price list and order totals. Money is whole minor units (pence, kobo, cents) throughout. */

export type Currency = 'GBP' | 'NGN' | 'EUR' | 'USD';
export const CURRENCIES: readonly Currency[] = Object.freeze(['GBP', 'NGN', 'EUR', 'USD'] as const);

export interface PrintProduct {
  readonly id: string;
  readonly size: string;
  readonly finish: string;
  /** Minor units: £15.00 is 1500. */
  readonly price: number;
}

export interface PriceList {
  readonly currency: Currency;
  readonly products: readonly PrintProduct[];
}

export interface OrderLine {
  readonly photo: string;
  readonly product: string;
  readonly quantity: number;
}

export interface PricedLine extends OrderLine {
  readonly item: PrintProduct;
  readonly total: number;
}

export const EMPTY_PRICE_LIST: PriceList = Object.freeze({ currency: 'GBP', products: [] });
export const MAX_PRODUCTS = 100;
export const MAX_LABEL = 60;
const MAX_PRICE = 99_999_999_99;
const STORE_KEY = 'pg.deliver.prices.v1';

/** "£1,250.50" → 125050. Null when the text is not a price. */
export function parsePrice(text: string): number | null {
  const t = text.replace(/[\s£₦€$]/g, '');
  const plain = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(plain);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

export const toPriceInput = (minor: number): string => (minor / 100).toFixed(2);

export function formatMoney(minor: number, currency: Currency): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100);
}

export const priceLabel = (p: Pick<PrintProduct, 'size' | 'finish'>): string => (p.finish ? `${p.size}, ${p.finish}` : p.size);

export function orderTotals(order: readonly OrderLine[], list: PriceList): { lines: readonly PricedLine[]; total: number; prints: number } {
  const byId = new Map(list.products.map((p) => [p.id, p]));
  const lines = order.flatMap((l) => {
    const item = byId.get(l.product);
    return item ? [{ ...l, item, total: item.price * l.quantity }] : [];
  });
  return { lines, total: lines.reduce((sum, l) => sum + l.total, 0), prints: lines.reduce((n, l) => n + l.quantity, 0) };
}

function isProduct(v: unknown): v is PrintProduct {
  const p = v as PrintProduct | null;
  return (
    typeof p === 'object' && p !== null &&
    typeof p.id === 'string' && p.id !== '' &&
    typeof p.size === 'string' && p.size.trim() !== '' &&
    typeof p.finish === 'string' &&
    Number.isInteger(p.price) && p.price >= 0 && p.price <= MAX_PRICE
  );
}

export function parsePriceList(text: string | null): PriceList {
  try {
    const raw = JSON.parse(text ?? 'null') as Partial<PriceList> | null;
    if (!raw || !CURRENCIES.includes(raw.currency as Currency) || !Array.isArray(raw.products)) return EMPTY_PRICE_LIST;
    return { currency: raw.currency as Currency, products: raw.products.filter(isProduct).slice(0, MAX_PRODUCTS) };
  } catch {
    return EMPTY_PRICE_LIST;
  }
}

export function loadPriceList(): PriceList {
  try {
    return parsePriceList(localStorage.getItem(STORE_KEY));
  } catch {
    return EMPTY_PRICE_LIST;
  }
}

/** Throws when the browser refuses to store it (quota); the caller reports it. */
export function savePriceList(list: PriceList): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(list));
}
