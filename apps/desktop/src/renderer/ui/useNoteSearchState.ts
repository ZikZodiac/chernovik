import { useEffect, useMemo, useRef, useState } from 'react';
import { tokenizeSearchQuery } from '@chernovik/core/markdown';
import type { DesktopSearchResult, NavigationView } from '../../shared/ipc.js';
import { strings } from '../../shared/strings.js';
import { getNoteListFilter } from './note-list-utils.js';

const searchDebounceMs = 120;

interface SearchState {
  key: string;
  results: DesktopSearchResult[];
  loading: boolean;
  error: boolean;
}

export function useNoteSearchState(
  view: NavigationView,
  searchOpen: boolean,
  searchText: string,
  refreshVersion: number,
  showToast: (message: string, role?: 'status' | 'alert') => void,
) {
  const [state, setState] = useState<SearchState>({
    key: '',
    results: [],
    loading: false,
    error: false,
  });
  const requestId = useRef(0);
  const previousKey = useRef('');
  const terms = useMemo(() => tokenizeSearchQuery(searchText), [searchText]);
  const filter = useMemo(() => getNoteListFilter(view), [view]);
  const key = JSON.stringify({ filter, query: searchText });

  useEffect(() => {
    const currentRequest = ++requestId.current;
    const hasQuery = searchOpen && terms.length > 0;
    if (!hasQuery) {
      previousKey.current = key;
      setState({ key, results: [], loading: false, error: false });
      return;
    }

    const sameQuery = previousKey.current === key;
    previousKey.current = key;
    setState((current) => ({
      key,
      results: sameQuery && current.key === key ? current.results : [],
      loading: true,
      error: false,
    }));

    let active = true;
    const timer = window.setTimeout(
      () => {
        void window.chernovik
          .searchNotes({ query: searchText, filter, limit: 200, prefix: true })
          .then((response) => {
            if (!active || requestId.current !== currentRequest) {
              return;
            }
            if (import.meta.env.MODE === 'e2e') {
              window.__chernovikSearchResponseReceived?.();
            }
            if (!response.ok) {
              setState({ key, results: [], loading: false, error: true });
              showToast(strings.searchError, 'alert');
              return;
            }
            setState({
              key,
              results: response.data.results,
              loading: false,
              error: false,
            });
          })
          .catch(() => {
            if (active && requestId.current === currentRequest) {
              setState({ key, results: [], loading: false, error: true });
              showToast(strings.searchError, 'alert');
            }
          });
      },
      sameQuery ? 0 : searchDebounceMs,
    );

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [filter, key, refreshVersion, searchOpen, searchText, showToast, terms]);

  const hasQuery = searchOpen && terms.length > 0;
  const currentState = state.key === key ? state : null;
  const error = hasQuery && currentState?.error === true;
  return {
    active: hasQuery && !error,
    error,
    loading: hasQuery && currentState?.loading !== false && !error,
    results:
      hasQuery && !error && currentState !== null ? currentState.results : [],
    terms,
  };
}
