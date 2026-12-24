import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { readMarks, type Marks } from '../../../../island/src/codex/marks.ts';
import { codex } from './codex';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    () => window.matchMedia(query).matches
  );
}

function look(): Marks | null {
  try {
    return readMarks(window.localStorage, codex);
  } catch {
    return null;
  }
}

/** Follows the game when it is being played in another tab. */
export function useSavedMarks(): Marks | null {
  const [marks, setMarks] = useState(look);
  useEffect(() => {
    const again = (): void => setMarks(look());
    window.addEventListener('storage', again);
    window.addEventListener('pageshow', again);
    return () => {
      window.removeEventListener('storage', again);
      window.removeEventListener('pageshow', again);
    };
  }, []);
  return marks;
}

export const MarksContext = createContext<Marks | null>(null);
export const useMarks = (): Marks | null => useContext(MarksContext);

export function useTitle(title: string): void {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} · Codex · Arcane Familiars`;
    return () => {
      document.title = before;
    };
  }, [title]);
}
