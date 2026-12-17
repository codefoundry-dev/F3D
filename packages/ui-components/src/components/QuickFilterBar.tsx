import { useRef, type ReactNode } from 'react';

import ChevronRightIcon from '../assets/icons/chevron-right.svg?react';
import { useScrollEdges } from '../hooks/useScrollEdges';
import { cn } from '../utils/cn';

export interface QuickFilterBarProps {
  /** Text shown before the chips, e.g. "Quick Filters:". */
  label?: ReactNode;
  /** The filter chips. */
  children: ReactNode;
  className?: string;
}

/**
 * QuickFilterBar — the quick-filter chips of a list toolbar, kept on one line
 * on desktop (FOR-428). Chips that do not fit scroll sideways; an arrow on
 * whichever edge still hides chips scrolls them into view. On laptops the
 * chips used to wrap onto three lines and push the table down.
 *
 * Phones keep the wrapping layout: the inner wrappers collapse
 * (`display: contents`), so the label and chips wrap as one group.
 */
export function QuickFilterBar({ label, children, className }: QuickFilterBarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(ref);
  const scrollBy = (direction: 1 | -1) => {
    const el = ref.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: 'smooth' });
  };
  const arrow =
    'absolute inset-y-0 hidden w-10 items-center from-background from-55% to-transparent text-gray-700 md:flex';

  return (
    <div
      className={cn('flex w-full min-w-0 items-center gap-2 max-md:flex-wrap md:flex-1', className)}
    >
      {label && <span className="whitespace-nowrap text-sm text-foreground">{label}</span>}
      <div className="relative min-w-0 max-md:contents md:flex-1">
        <div
          ref={ref}
          data-testid="quick-filter-scroll"
          className="flex items-center gap-2 max-md:contents md:overflow-x-auto md:px-0.5 md:py-1 md:[scrollbar-width:none] md:[&::-webkit-scrollbar]:hidden"
        >
          {children}
        </div>
        {edges.left && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Scroll filters left"
            onClick={() => scrollBy(-1)}
            className={cn(arrow, 'left-0 justify-start bg-gradient-to-r')}
          >
            <ChevronRightIcon className="size-4 rotate-180" />
          </button>
        )}
        {edges.right && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Scroll filters right"
            onClick={() => scrollBy(1)}
            className={cn(arrow, 'right-0 justify-end bg-gradient-to-l')}
          >
            <ChevronRightIcon className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}
