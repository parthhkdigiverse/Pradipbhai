import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X, Plus } from 'lucide-react';
import { moveFocusRelative } from '../utils/keyboardNav';

export interface SearchableSelectOption {
  value: string;
  label: string;
  displayLabel?: string;
}

/**
 * Sorts dropdown options alphabetically by label (case-insensitive, natural numeric),
 * keeping any leading sentinel options (`value === 'All'`, `''`, or `'Unassigned'`) pinned at the top.
 */
export function sortSelectOptions(options: SearchableSelectOption[]): SearchableSelectOption[] {
  const pinned: SearchableSelectOption[] = [];
  const rest: SearchableSelectOption[] = [];
  for (const opt of options) {
    if (rest.length === 0 && (opt.value === 'All' || opt.value === '' || opt.value === 'Unassigned')) {
      pinned.push(opt);
    } else {
      rest.push(opt);
    }
  }
  rest.sort((a, b) =>
    (a.label || '').localeCompare(b.label || '', undefined, { sensitivity: 'base', numeric: true })
  );
  return [...pinned, ...rest];
}

interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  onCreateOption?: (searchQuery: string) => void;
  createOptionLabel?: string;
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Select option...',
  className = '',
  disabled = false,
  onCreateOption,
  createOptionLabel = 'Add New',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; showAbove: boolean }>({
    top: 0,
    left: 0,
    width: 0,
    showAbove: false,
  });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionsContainerRef = useRef<HTMLDivElement>(null);
  const initialQueryRef = useRef<string>('');

  const updateCoords = () => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const dropdownWidth = Math.max(rect.width, 180);
      const spaceBelow = window.innerHeight - rect.bottom;
      const showAbove = spaceBelow < 220 && rect.top > 220;

      const left = Math.max(8, Math.min(rect.left, window.innerWidth - dropdownWidth - 8));

      setCoords({
        top: showAbove ? rect.top - 4 : rect.bottom + 4,
        left,
        width: dropdownWidth,
        showAbove,
      });
    }
  };

  // Close when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        buttonRef.current && !buttonRef.current.contains(target) &&
        dropdownRef.current && !dropdownRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close on Escape anywhere while dropdown is open without closing parent modal
  useEffect(() => {
    if (!isOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onEsc, true);
    return () => document.removeEventListener('keydown', onEsc, true);
  }, [isOpen]);

  // Recalculate position on scroll or resize
  useEffect(() => {
    if (isOpen) {
      updateCoords();
      const handleScrollOrResize = () => updateCoords();
      window.addEventListener('scroll', handleScrollOrResize, true);
      window.addEventListener('resize', handleScrollOrResize);
      return () => {
        window.removeEventListener('scroll', handleScrollOrResize, true);
        window.removeEventListener('resize', handleScrollOrResize);
      };
    }
  }, [isOpen]);

  // Focus search input when dropdown opens
  useEffect(() => {
    if (isOpen) {
      setSearchQuery(initialQueryRef.current);
      initialQueryRef.current = '';
      setHighlightedIndex(0);
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 20);
    }
  }, [isOpen]);

  
  useEffect(() => {
    if (isOpen && optionsContainerRef.current) {
      const container = optionsContainerRef.current;
      const highlightedEl = container.children[highlightedIndex] as HTMLElement;
      if (highlightedEl) {
        const containerTop = container.scrollTop;
        const containerBottom = containerTop + container.clientHeight;
        const elTop = highlightedEl.offsetTop;
        const elBottom = elTop + highlightedEl.offsetHeight;

        if (elBottom > containerBottom) {
          container.scrollTop = elBottom - container.clientHeight;
        } else if (elTop < containerTop) {
          container.scrollTop = elTop;
        }
      }
    }
  }, [highlightedIndex, isOpen]);

  const selectedOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchQuery]);

  const filteredOptions = options.filter((opt) =>
    (opt.label || '').toString().toLowerCase().includes((searchQuery || '').toLowerCase())
  );

  
  
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const totalOptions = filteredOptions.length + (onCreateOption ? 1 : 0);

    if (e.key === 'Tab') {
      e.preventDefault();
      setIsOpen(false);
      moveFocusRelative(buttonRef.current, e.shiftKey ? -1 : 1);
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      buttonRef.current?.focus();
      return;
    }

    if (totalOptions === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % totalOptions);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + totalOptions) % totalOptions);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredOptions.length === 0 && onCreateOption) {
        handleCreate();
      } else if (highlightedIndex < filteredOptions.length) {
        handleSelect(filteredOptions[highlightedIndex].value);
      } else if (onCreateOption) {
        handleCreate();
      }
    }
  };

  const handleSelect = (val: string) => {
    onChange(val);
    setIsOpen(false);
    requestAnimationFrame(() => {
      buttonRef.current?.focus();
    });
  };

  const handleCreate = () => {
    if (onCreateOption) {
      const queryToPass = searchQuery;
      setIsOpen(false);
      onCreateOption(queryToPass);
    }
  };

  const handleToggle = () => {
    if (!disabled) {
      if (!isOpen) updateCoords();
      setIsOpen(!isOpen);
    }
  };

  const hasCustomWidth = className.split(' ').some(c => c.startsWith('w-'));

  return (
    <div className={`relative inline-block ${hasCustomWidth ? '' : 'w-full'} ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!isOpen) handleToggle();
          } else if ((e.key === 'Backspace' || e.key === 'Delete') && value && options.some(o => o.value === '')) {
            e.preventDefault();
            onChange('');
          } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            initialQueryRef.current = e.key;
            if (!isOpen) {
              updateCoords();
              setIsOpen(true);
            }
          }
        }}
        className={`w-full px-2.5 h-[38px] bg-white/50 hover:bg-white/70 border border-white/60 rounded-xl text-xs font-medium transition-all text-left flex items-center justify-between gap-1 focus:outline-none focus:ring-2 focus:ring-primary/50 text-gray-800 ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <span className="truncate">{selectedOption ? (selectedOption.displayLabel || selectedOption.label) : placeholder}</span>
        <div className="flex items-center gap-1 shrink-0">
          {value && !disabled && options.some(o => o.value === '') && (
            <span
              role="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
              title="Clear selection"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 text-gray-500 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
        </div>
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            data-searchable-select-dropdown="true"
            style={{
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              transform: coords.showAbove ? 'translateY(-100%)' : undefined,
            }}
            className="fixed z-[9999] bg-white/95 backdrop-blur-md border border-gray-200 rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="p-2 border-b border-gray-100 flex items-center gap-2 bg-gray-50/50">
              <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Search..."
                className="w-full text-xs bg-transparent border-none focus:outline-none text-gray-800 placeholder-gray-400"
              />
              {searchQuery && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setSearchQuery('')}
                  className="text-gray-400 hover:text-gray-600 p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div ref={optionsContainerRef}
            className="max-h-52 overflow-y-auto py-1 custom-scrollbar relative">
              {filteredOptions.length > 0 ? (
                <>
                  {filteredOptions.map((opt, index) => {
                    const isSelected = opt.value === value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        tabIndex={-1}
                        onClick={() => handleSelect(opt.value)}
                        className={`w-full text-left px-3 py-1.5 text-xs transition-colors flex items-center justify-between ${
                          highlightedIndex === index
                            ? 'bg-primary/20 font-bold text-primary ring-1 ring-primary/30'
                            : isSelected
                            ? 'bg-primary/10 font-bold text-primary'
                            : 'text-gray-700 hover:bg-gray-100/80'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />}
                      </button>
                    );
                  })}
                  {onCreateOption && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={handleCreate}
                      className={`w-full text-left px-3 py-2 text-xs font-bold text-indigo-700 transition-colors border-t border-indigo-100 flex items-center gap-1.5 mt-1 ${highlightedIndex === filteredOptions.length ? 'bg-indigo-100' : 'bg-indigo-50/80 hover:bg-indigo-100'}`}
                    >
                      <Plus className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span>{searchQuery ? `${createOptionLabel} "${searchQuery}"` : createOptionLabel}</span>
                    </button>
                  )}
                </>
              ) : (
                <div className="py-2 px-3">
                  <div className="text-xs text-gray-400 text-center mb-2">No matching options found</div>
                  {onCreateOption && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={handleCreate}
                      className="w-full text-center px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-100/90 hover:bg-indigo-200 border border-indigo-200 rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-2xs"
                    >
                      <Plus className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span>{searchQuery ? `${createOptionLabel} "${searchQuery}"` : createOptionLabel}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
