import { create } from 'zustand';

export interface ThemeTransitionRequest {
  id: number;
  toDark: boolean;
  onFlip: () => void;
}

interface ThemeTransitionState {
  active: ThemeTransitionRequest | null;
  trigger: (toDark: boolean, onFlip: () => void) => void;
  clear: (id: number) => void;
}

let seq = 0;

export const useThemeTransitionStore = create<ThemeTransitionState>((set, get) => ({
  active: null,
  trigger: (toDark, onFlip) => {
    // Prevent overlapping double-taps mid-animation
    if (get().active) return;
    seq += 1;
    set({ active: { id: seq, toDark, onFlip } });
  },
  clear: (id) => {
    if (get().active?.id === id) {
      set({ active: null });
    }
  },
}));
