import { useEffect, useRef, useState } from 'react';
import { Search, Loader2, MapPin, X } from 'lucide-react';
import { searchPlaces, TransitApiError } from '../services/transitService';
import type { PlaceSuggestion } from '../types/transit';

interface PlaceAutocompleteProps {
  label?: string;
  placeholder?: string;
  valueText?: string;
  onSelect: (place: PlaceSuggestion) => void;
  onClear?: () => void;
}

export function PlaceAutocomplete({
  label,
  placeholder = 'Search place in Chennai (e.g. T. Nagar, Koyambedu, Adyar)',
  valueText = '',
  onSelect,
  onClear,
}: PlaceAutocompleteProps) {
  const [input, setInput] = useState(valueText);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const skipNextFetchRef = useRef(false);

  useEffect(() => {
    skipNextFetchRef.current = true;
    setInput(valueText);
  }, [valueText]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const trimmed = input.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      setError(null);
      setOpen(false);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await searchPlaces(trimmed);
        setSuggestions(res.data);
        setOpen(true);
      } catch (err) {
        if (err instanceof TransitApiError) {
          setError(err.message);
        } else {
          setError('Unable to search places right now.');
        }
        setSuggestions([]);
        setOpen(true);
      } finally {
        setLoading(false);
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [input]);

  const handleChoose = (place: PlaceSuggestion) => {
    skipNextFetchRef.current = true;
    setInput(place.name);
    setOpen(false);
    setError(null);
    onSelect(place);
  };

  const handleClearInput = () => {
    skipNextFetchRef.current = true;
    setInput('');
    setSuggestions([]);
    setError(null);
    setOpen(false);
    onClear?.();
  };

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 pointer-events-none" />
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => {
            if (suggestions.length > 0 || error) setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full min-h-[44px] pl-9 pr-9 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 dark:focus:border-blue-500 transition-colors"
          aria-label={label || 'Search Chennai location'}
        />
        {loading ? (
          <Loader2 className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin absolute right-3" />
        ) : input ? (
          <button
            type="button"
            onClick={handleClearInput}
            aria-label="Clear search"
            className="absolute right-1.5 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg max-h-64 overflow-y-auto">
          {error ? (
            <div className="px-3.5 py-3 text-xs text-red-600 dark:text-red-400">{error}</div>
          ) : suggestions.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-slate-400">
              No Chennai locations matched "{input.trim()}".
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {suggestions.map((place) => (
                <li key={place.id}>
                  <button
                    type="button"
                    onClick={() => handleChoose(place)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-left flex items-start gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  >
                    <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {place.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                        {place.displayName}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
