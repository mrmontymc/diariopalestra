import React, { useRef } from 'react';
import { Check } from 'lucide-react';

export interface FilterChipOption<T extends string = string> {
  id: T;
  label: string;
  ariaLabel?: string;
  title?: string;
}

interface FilterChipsBarBaseProps<T extends string> {
  items: FilterChipOption<T>[];
  ariaLabel: string;
  layout?: 'scroll' | 'wrap';
  showCheckOnActive?: boolean;
  className?: string;
}

export type FilterChipsBarProps<T extends string = string> =
  | (FilterChipsBarBaseProps<T> & {
      mode?: 'single';
      value: T;
      onChange: (value: T) => void;
    })
  | (FilterChipsBarBaseProps<T> & {
      mode: 'multiple';
      value: T[];
      onChange: (value: T[]) => void;
    });

export function FilterChipsBar<T extends string = string>(props: FilterChipsBarProps<T>) {
  const {
    items,
    ariaLabel,
    layout = 'scroll',
    showCheckOnActive = false,
    className = ''
  } = props;
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const isSelected = (id: T): boolean => {
    if (props.mode === 'multiple') {
      return props.value.includes(id);
    }
    return props.value === id;
  };

  const handleToggle = (id: T) => {
    if (props.mode === 'multiple') {
      const exists = props.value.includes(id);
      const next = exists ? props.value.filter(item => item !== id) : [...props.value, id];
      props.onChange(next);
    } else {
      props.onChange(id);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (items.length <= 1) return;
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (idx + 1) % items.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (idx - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = items.length - 1;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      buttonRefs.current[nextIndex]?.focus();
    }
  };

  const layoutClass =
    layout === 'wrap'
      ? 'flex flex-wrap items-center gap-1.5'
      : 'flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5';

  return (
    <div role="group" aria-label={ariaLabel} className={`${layoutClass} ${className}`}>
      {items.map((item, idx) => {
        const active = isSelected(item.id);
        return (
          <button
            key={item.id}
            ref={el => {
              buttonRefs.current[idx] = el;
            }}
            type="button"
            aria-pressed={active}
            aria-label={item.ariaLabel}
            title={item.title}
            onClick={() => handleToggle(item.id)}
            onKeyDown={e => handleKeyDown(e, idx)}
            className={`min-h-[44px] px-3.5 rounded-xl text-xs whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition-colors border shrink-0 ${
              active
                ? 'bg-emerald-500 border-emerald-400 text-zinc-950 font-bold shadow-sm'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 font-medium'
            }`}
          >
            {(showCheckOnActive || props.mode === 'multiple') && active && (
              <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" aria-hidden="true" />
            )}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
