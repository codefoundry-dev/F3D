import { useTranslation } from '@forethread/i18n';
import { Button, formatCurrency } from '@forethread/ui-components';

import type { PriceHint } from '../utils/price-book-fill';

/** "100" not "100.0000"; at most four places, as the Pack Quantity is stored. */
function qty(value: number): string {
  return String(Math.round(value * 1e4) / 1e4);
}

/**
 * Under a PO line (FOR-422): the pack conversion the buyer confirms, or why
 * the Price Book filled no price in. A filled price is marked in its own cell.
 */
export function PriceBookNote({
  hint,
  onConfirmConversion,
}: {
  hint: PriceHint;
  onConfirmConversion: () => void;
}) {
  const { t } = useTranslation('purchaseOrders');

  if (hint.kind === 'filled') return null;

  if (hint.kind === 'convert') {
    return (
      <div
        className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-foreground"
        data-testid="price-book-conversion"
      >
        <span>
          {t('create.priceBook.conversion', {
            needed: qty(hint.needed),
            baseUnit: hint.baseUnit,
            packQuantity: qty(hint.packQuantity),
            sellingUnit: hint.sellingUnit,
            packs: hint.packs,
            covered: qty(hint.covered),
          })}
        </span>
        <span className="text-muted-foreground">
          {t('create.priceBook.packPrice', {
            price: formatCurrency(hint.price),
            sellingUnit: hint.sellingUnit,
          })}
        </span>
        {hint.packs > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={onConfirmConversion}>
            {t('create.priceBook.confirmConversion', {
              packs: hint.packs,
              sellingUnit: hint.sellingUnit,
            })}
          </Button>
        )}
      </div>
    );
  }

  return (
    <p className="text-xs text-muted-foreground" data-testid="price-book-no-price">
      {t(`create.priceBook.reason.${hint.reason}`, {
        sellingUnit: hint.sellingUnit ?? '',
        baseUnit: hint.baseUnit ?? '',
      })}
    </p>
  );
}
