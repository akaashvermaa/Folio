import { create } from 'zustand';

export interface ToastPayload {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs?: number;
}

interface ToastStoreState {
  current: ToastPayload | null;
  show: (payload: Omit<ToastPayload, 'id'>) => void;
  dismiss: (id?: number) => void;
}

let nextToastId = 1;

export const useToastStore = create<ToastStoreState>((set, get) => ({
  current: null,
  show: (payload) => {
    const id = nextToastId++;
    set({ current: { ...payload, id } });
  },
  dismiss: (id) => {
    const curr = get().current;
    if (!curr) return;
    if (id == null || curr.id === id) {
      set({ current: null });
    }
  },
}));

export function showToast(
  message: string,
  actionLabel?: string,
  onAction?: () => void | Promise<void>,
  durationMs = 4800
): void {
  useToastStore.getState().show({ message, actionLabel, onAction, durationMs });
}
