/** Deliver tab tools: client galleries, favourites, orders and prints (state in hooks/useDeliver.ts). */
import React, { useId, useRef, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { useDeliver, type ApplyChoice, type ClientEntry, type DeliverState, type DeliverTool, type GalleryDraft } from '../../hooks/useDeliver';
import { useLibrary } from '../../hooks/useLibrary';
import { COLOR_TAGS, type ColorTag } from '../../services/library';
import type { AppliedMark } from '../../services/deliver/store';
import { canSaveFolder } from '../../services/deliver/targets';
import { localDate } from '../../services/deliver/gallery';
import { LIMITS } from '../../services/deliver/response';
import { CURRENCIES, formatMoney, MAX_LABEL, MAX_PRODUCTS, orderTotals, parsePrice, priceLabel, toPriceInput, type Currency, type PrintProduct } from '../../services/deliver/prices';
import { InfoTip } from '../ui/InfoTip';
import { IconButton, Segmented } from './controls';
import { OrderSummary } from './OrderSummary';

const CODE_TIP = 'Photos sit beside the page as ordinary files, so anyone with the folder or its web address can open them without the code. It only puts off casual visitors. For private photos, use password protection from your web host.';
const EXPIRY_TIP = 'After this day the page stops showing photos. The files stay where you put them until you delete them.';

const Row: React.FC<{ label: string; htmlFor: string; children: React.ReactNode }> = ({ label, htmlFor, children }) => (
  <div className="pg-row">
    <label className="pg-row-label" htmlFor={htmlFor}>{label}</label>
    {children}
  </div>
);

const clientTitle = (e: ClientEntry): string => e.stored.response.client.name || e.gallery.client || 'Client';

const Status: React.FC<{ d: DeliverState; tool: DeliverTool }> = ({ d, tool }) => (
  <>
    {d.progress?.tool === tool && (
      <div className="pg-row">
        <progress className="pg-progress flex-1" aria-label="Photos done" value={d.progress.done} max={d.progress.total} />
        <span className="pg-tool-state">{d.progress.done} of {d.progress.total}</span>
        <button type="button" className="pg-chip-btn" onClick={d.cancel}>Cancel</button>
      </div>
    )}
    <p className="pg-caption text-pg-text-2" role="status">{!d.progress && d.message?.tool === tool ? d.message.text : ''}</p>
  </>
);

/* ---------- client galleries ---------- */

export const GalleriesBody: React.FC = () => {
  const d = useDeliver();
  const { catalog } = useLibrary();
  const id = useId();
  const { draft } = d;
  const albums = catalog.collections.filter((c) => c.projectId === catalog.activeProjectId);
  const text = (key: 'title' | 'client' | 'replyEmail' | 'watermark' | 'accessCode', label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, after?: React.ReactNode) => (
    <Row label={label} htmlFor={`${id}-${key}`}>
      <input id={`${id}-${key}`} type="text" className="pg-select flex-1 min-w-0" maxLength={LIMITS.name} value={draft[key]} onChange={(e) => d.setDraft({ [key]: e.target.value })} {...extra} />
      {after}
    </Row>
  );
  const count = d.draftPhotos.length;
  const working = d.progress !== null;
  return (
    <div className="space-y-1">
      <Row label="Photos" htmlFor={`${id}-source`}>
        <select id={`${id}-source`} className="pg-select flex-1 min-w-0" value={draft.source} onChange={(e) => d.setDraft({ source: e.target.value })}>
          <option value="selection">Selected</option>
          <option value="all">All photos</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={`rating:${n}`}>{n === 5 ? '5★' : `${n}★ and up`}</option>
          ))}
          {albums.map((a) => (
            <option key={a.id} value={`album:${a.id}`}>{a.name}</option>
          ))}
        </select>
        <span className="pg-tool-state" data-testid="gallery-count">{count}</span>
      </Row>
      {text('title', 'Title')}
      {text('client', 'Client')}
      <Row label="Expires" htmlFor={`${id}-expires`}>
        <input id={`${id}-expires`} type="date" className="pg-select pg-date flex-1 min-w-0" min={localDate()} value={draft.expires} onChange={(e) => d.setDraft({ expires: e.target.value })} />
        <InfoTip label="expiry">{EXPIRY_TIP}</InfoTip>
      </Row>
      <div className="pg-row">
        <span className="pg-row-label">Previews</span>
        <Segmented<GalleryDraft['preview']>
          label="Preview size"
          value={draft.preview}
          options={[
            { value: 'standard', label: 'Standard' },
            { value: 'low', label: 'Low resolution' },
          ]}
          onChange={(preview) => d.setDraft({ preview })}
        />
      </div>
      {text('watermark', 'Watermark', { placeholder: 'None', maxLength: 60 })}
      {text('replyEmail', 'Your email', { type: 'email', maxLength: LIMITS.email })}
      {text('accessCode', 'Access code', { placeholder: 'None', maxLength: 40, autoComplete: 'off' }, <InfoTip label="access code">{CODE_TIP}</InfoTip>)}
      {draft.accessCode.trim() && <p className="pg-caption pg-under-label text-warn">Deters casual viewing only</p>}
      <div className="pg-row">
        <label className="pg-check pg-under-label">
          <input type="checkbox" className="accent-accent" checked={draft.orders && d.prices.products.length > 0} disabled={d.prices.products.length === 0} onChange={(e) => d.setDraft({ orders: e.target.checked })} />
          {d.prices.products.length === 0 ? 'No prices set' : 'Print orders'}
        </label>
      </div>
      <div className="flex gap-1">
        {canSaveFolder() && (
          <button type="button" className="pg-chip-btn is-primary flex-1" disabled={working || count === 0} onClick={() => void d.exportGallery('folder')}>
            Save folder…
          </button>
        )}
        <button type="button" className={`pg-chip-btn flex-1 ${canSaveFolder() ? '' : 'is-primary'}`} disabled={working || count === 0} onClick={() => void d.exportGallery('zip')}>
          Save ZIP
        </button>
      </div>
      <Status d={d} tool="galleries" />
    </div>
  );
};

/* ---------- favourites ---------- */

const ImportRow: React.FC = () => {
  const d = useDeliver();
  const input = useRef<HTMLInputElement>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  return (
    <>
      <div className="flex gap-1">
        <button type="button" className="pg-chip-btn is-primary flex-1" onClick={() => input.current?.click()} title="Import a client's response file (or drop it on the window)">
          Import response…
        </button>
        <button type="button" className="pg-chip-btn" aria-expanded={pasting} onClick={() => setPasting((p) => !p)}>
          Paste
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          multiple
          hidden
          aria-label="Client response file"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void d.importFiles(files);
          }}
        />
      </div>
      {pasting && (
        <div className="space-y-1">
          <textarea aria-label="Pasted response" className="pg-select pg-textarea w-full" value={text} maxLength={LIMITS.fileChars} onChange={(e) => setText(e.target.value)} />
          <button
            type="button"
            className="pg-chip-btn w-full"
            disabled={!text.trim()}
            onClick={async () => {
              if (!(await d.importText(text))) return;
              setText('');
              setPasting(false);
            }}
          >
            Import pasted text
          </button>
        </div>
      )}
    </>
  );
};

const CHOICES: readonly { value: string; label: string; choice: ApplyChoice }[] = [
  { value: 'rating:5', label: '5 stars', choice: { kind: 'rating', rating: 5 } },
  { value: 'rating:4', label: '4 stars', choice: { kind: 'rating', rating: 4 } },
  ...COLOR_TAGS.map((t) => ({ value: `tag:${t.id}`, label: `${t.label} tag`, choice: { kind: 'tag' as const, tag: t.id as ColorTag } })),
  { value: 'album', label: 'New album', choice: { kind: 'album' } },
];

const appliedValue = (a: AppliedMark): string =>
  a.kind === 'album' ? 'album' : a.plan.mark.kind === 'rating' ? `rating:${a.plan.mark.rating}` : `tag:${a.plan.mark.tag}`;

const changedSince = (e: ClientEntry): boolean => {
  const used = e.stored.applied?.favourites ?? [];
  const now = e.stored.response.favourites;
  return used.length !== now.length || now.some((p) => !used.includes(p));
};

const DeleteClient: React.FC<{ entry: ClientEntry }> = ({ entry }) => {
  const d = useDeliver();
  const [asking, setAsking] = useState(false);
  return asking ? (
    <button type="button" autoFocus className="pg-chip-btn text-danger-text" onClick={() => void d.removeClient(entry)} onBlur={() => setAsking(false)}>
      {entry.stored.applied ? 'Delete, keep marks' : 'Delete response'}
    </button>
  ) : (
    <IconButton label={`Delete ${clientTitle(entry)}'s response`} onClick={() => setAsking(true)}>
      <Trash2 size={13} />
    </IconButton>
  );
};

const FavouriteThumbs: React.FC<{ entry: ClientEntry }> = ({ entry }) => {
  const d = useDeliver();
  const { response } = entry.stored;
  const nameOf = new Map(entry.gallery.photos.map((p) => [p.id, p.name]));
  const commentOf = new Map(response.comments.map((c) => [c.photo, c.text]));
  const ids = [...response.favourites, ...response.comments.map((c) => c.photo).filter((p) => !response.favourites.includes(p))];
  return (
    <ul className="pg-deliver-photos" aria-label={`${clientTitle(entry)}'s choices`}>
      {ids.map((p) => {
        const item = d.photoOf(entry, p);
        const favourite = response.favourites.includes(p);
        return (
          <li key={p} data-favourite={favourite}>
            <span className="pg-deliver-thumb">{item && <img src={item.processedUrl || item.originalUrl} alt="" loading="lazy" />}</span>
            <span className="min-w-0">
              <span className="flex items-center gap-1">
                <span className="truncate text-pg-text">{nameOf.get(p)}</span>
                {favourite && <span className="text-accent-line" role="img" aria-label="Favourite">♥</span>}
                {!item && <span className="pg-tool-state">Missing</span>}
              </span>
              {commentOf.has(p) && <span className="pg-deliver-comment">{commentOf.get(p)}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

const FavouritesOf: React.FC<{ entry: ClientEntry }> = ({ entry }) => {
  const d = useDeliver();
  const [value, setValue] = useState('rating:5');
  const { response, applied } = entry.stored;
  const n = response.favourites.length;
  return (
    <section className="pg-deliver-client" aria-label={clientTitle(entry)}>
      <div className="pg-row">
        <span className="flex-1 truncate text-pg-text" title={[clientTitle(entry), response.client.email].filter(Boolean).join(', ')}>{clientTitle(entry)}</span>
        <span className="pg-tool-state">{n === 1 ? '1 favourite' : `${n} favourites`}</span>
        <DeleteClient entry={entry} />
      </div>
      <p className="pg-caption truncate text-pg-text-3">{entry.gallery.title}</p>
      {response.client.note && <p className="pg-deliver-comment">{response.client.note}</p>}
      <FavouriteThumbs entry={entry} />
      {(n > 0 || applied) && (
        <div className="pg-row">
          <select aria-label="Apply favourites as" className="pg-select flex-1 min-w-0" value={applied ? appliedValue(applied) : value} disabled={Boolean(applied)} onChange={(e) => setValue(e.target.value)}>
            {CHOICES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          {applied && changedSince(entry) && <span className="pg-tool-state text-warn">Changed</span>}
          {applied ? (
            <button type="button" className="pg-chip-btn" onClick={() => void d.undoFavourites(entry)}>Undo</button>
          ) : (
            <button type="button" className="pg-chip-btn" onClick={() => void d.applyFavourites(entry, (CHOICES.find((c) => c.value === value) ?? CHOICES[0]).choice)}>Apply</button>
          )}
          <button type="button" className="pg-chip-btn" onClick={() => d.showFavourites(entry)}>Select</button>
        </div>
      )}
    </section>
  );
};

export const FavouritesBody: React.FC = () => {
  const d = useDeliver();
  return (
    <div className="space-y-1">
      <ImportRow />
      <Status d={d} tool="favourites" />
      {d.clients.map((e) => (
        <FavouritesOf key={e.stored.id} entry={e} />
      ))}
    </div>
  );
};

/* ---------- orders and prints ---------- */

const PriceRow: React.FC<{ product: PrintProduct; onChange: (p: PrintProduct) => void; onRemove: () => void }> = ({ product, onChange, onRemove }) => {
  const [draft, setDraft] = useState<{ key: 'size' | 'finish' | 'price'; text: string } | null>(null);
  const shown = { size: product.size, finish: product.finish, price: toPriceInput(product.price) };
  const commit = () => {
    if (!draft) return;
    const clean = draft.text.trim();
    if (draft.key === 'price') {
      const price = parsePrice(clean);
      if (price !== null) onChange({ ...product, price });
    } else if (draft.key === 'finish' || clean) onChange({ ...product, [draft.key]: clean });
    setDraft(null);
  };
  return (
    <div className="pg-price-row">
      {(['size', 'finish', 'price'] as const).map((key) => (
        <input
          key={key}
          type="text"
          inputMode={key === 'price' ? 'decimal' : undefined}
          maxLength={MAX_LABEL}
          aria-label={`${priceLabel(product)} ${key}`}
          className={`pg-select min-w-0 w-full ${key === 'price' ? 'text-right tabular-nums' : ''}`}
          value={draft?.key === key ? draft.text : shown[key]}
          onChange={(e) => setDraft({ key, text: e.target.value })}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      ))}
      <IconButton label={`Remove ${priceLabel(product)}`} onClick={onRemove}>
        <X size={13} />
      </IconButton>
    </div>
  );
};

const NEW_PRODUCT = { size: '', finish: '', price: '' };

const PriceList: React.FC = () => {
  const { prices, setPrices } = useDeliver();
  const [fresh, setFresh] = useState(NEW_PRODUCT);
  const price = parsePrice(fresh.price);
  const ready = fresh.size.trim() !== '' && price !== null && prices.products.length < MAX_PRODUCTS;
  const add = () => {
    if (!ready || price === null) return;
    const id = `pr${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    setPrices({ ...prices, products: [...prices.products, { id, size: fresh.size.trim(), finish: fresh.finish.trim(), price }] });
    setFresh(NEW_PRODUCT);
  };
  const labels = { size: 'Size', finish: 'Finish', price: 'Price' } as const;
  return (
    <div role="group" aria-label="Price list">
      {prices.products.map((p) => (
        <PriceRow
          key={p.id}
          product={p}
          onChange={(next) => setPrices({ ...prices, products: prices.products.map((x) => (x.id === p.id ? next : x)) })}
          onRemove={() => setPrices({ ...prices, products: prices.products.filter((x) => x.id !== p.id) })}
        />
      ))}
      <div className="pg-price-row">
        {(['size', 'finish', 'price'] as const).map((key) => (
          <input
            key={key}
            type="text"
            inputMode={key === 'price' ? 'decimal' : undefined}
            maxLength={MAX_LABEL}
            aria-label={`New ${key}`}
            placeholder={labels[key]}
            className={`pg-select min-w-0 w-full ${key === 'price' ? 'text-right tabular-nums' : ''}`}
            value={fresh[key]}
            onChange={(e) => setFresh({ ...fresh, [key]: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
        ))}
        <IconButton label="Add price" disabled={!ready} onClick={add}>
          <Plus size={14} />
        </IconButton>
      </div>
      <div className="pg-row">
        <select aria-label="Currency" className="pg-select" value={prices.currency} onChange={(e) => setPrices({ ...prices, currency: e.target.value as Currency })}>
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <span className="pg-tool-state">No online payment</span>
      </div>
    </div>
  );
};

const OrderOf: React.FC<{ entry: ClientEntry }> = ({ entry }) => {
  const d = useDeliver();
  const [summary, setSummary] = useState(false);
  const { currency } = entry.gallery.prices;
  const { lines, total, prints } = orderTotals(entry.stored.response.order, entry.gallery.prices);
  const nameOf = new Map(entry.gallery.photos.map((p) => [p.id, p.name]));
  return (
    <section className="pg-deliver-client" aria-label={`${clientTitle(entry)} order`}>
      <div className="pg-row">
        <span className="flex-1 truncate text-pg-text">{clientTitle(entry)}</span>
        <span className="pg-tool-state">{prints === 1 ? '1 print' : `${prints} prints`}</span>
      </div>
      <table className="pg-table pg-order-lines">
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td className="truncate" title={`${nameOf.get(l.photo)}, ${priceLabel(l.item)}`}>{nameOf.get(l.photo)}, {priceLabel(l.item)}</td>
              <td className="is-number">×{l.quantity}</td>
              <td className="is-number">{formatMoney(l.total, currency)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" colSpan={2}>Total</th>
            <td className="is-number" data-testid="order-total">{formatMoney(total, currency)}</td>
          </tr>
        </tbody>
      </table>
      <div className="flex gap-1 mt-1">
        <button type="button" className="pg-chip-btn flex-1" onClick={() => setSummary(true)}>Summary…</button>
        <button type="button" className="pg-chip-btn flex-1" disabled={d.progress !== null} onClick={() => void d.exportOrder(entry)}>Save files</button>
      </div>
      {summary && <OrderSummary entry={entry} onClose={() => setSummary(false)} />}
    </section>
  );
};

export const OrdersBody: React.FC = () => {
  const d = useDeliver();
  const orders = d.clients.filter((e) => e.stored.response.order.length > 0);
  return (
    <div className="space-y-1">
      <PriceList />
      <Status d={d} tool="orders" />
      {orders.map((e) => (
        <OrderOf key={e.stored.id} entry={e} />
      ))}
    </div>
  );
};
