/** Printable summary of one client's print order: on paper only this sheet prints (styles/deliver.css). */
import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { ClientEntry } from '../../hooks/useDeliver';
import { formatMoney, orderTotals, priceLabel } from '../../services/deliver/prices';
import { IconButton } from './controls';

export const OrderSummary: React.FC<{ entry: ClientEntry; onClose: () => void }> = ({ entry, onClose }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const { response } = entry.stored;
  const { gallery } = entry;
  const { lines, total, prints } = orderTotals(response.order, gallery.prices);
  const money = (n: number) => formatMoney(n, gallery.prices.currency);
  const nameOf = new Map(gallery.photos.map((p) => [p.id, p.name]));
  const { client } = response;
  return createPortal(
    <dialog ref={dialog} className="pg-order-dialog" aria-labelledby="order-summary-title" onClose={onClose} onKeyDown={(e) => e.stopPropagation()}>
      <div className="pg-dialog-head pg-no-print">
        <span>Order summary</span>
        <span className="flex items-center gap-1">
          <button type="button" className="pg-chip-btn is-primary" onClick={() => window.print()}>
            Print
          </button>
          <IconButton label="Close" onClick={() => dialog.current?.close()}>
            <X size={14} />
          </IconButton>
        </span>
      </div>
      <div className="pg-order-sheet">
        <h2 id="order-summary-title">{gallery.title}</h2>
        <p>
          {[client.name || gallery.client, client.email, new Date(response.createdAt).toLocaleDateString('en-GB', { dateStyle: 'long' })].filter(Boolean).join(' · ')}
        </p>
        <table>
          <thead>
            <tr>
              <th scope="col">Line</th>
              <th scope="col">Photo</th>
              <th scope="col">Print</th>
              <th scope="col" className="is-number">Price</th>
              <th scope="col" className="is-number">Quantity</th>
              <th scope="col" className="is-number">Total</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{nameOf.get(l.photo)}</td>
                <td>{priceLabel(l.item)}</td>
                <td className="is-number">{money(l.item.price)}</td>
                <td className="is-number">{l.quantity}</td>
                <td className="is-number">{money(l.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={4}>Total</th>
              <td className="is-number">{prints}</td>
              <td className="is-number">{money(total)}</td>
            </tr>
          </tfoot>
        </table>
        {client.note && <p className="is-note">{client.note}</p>}
        <p>Not paid online</p>
      </div>
    </dialog>,
    document.body,
  );
};
