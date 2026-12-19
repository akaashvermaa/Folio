import { create } from 'zustand';

export interface DialogButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
}

export interface DialogRequest {
  title: string;
  message?: string;
  buttons?: DialogButton[];
}

interface DialogStoreState {
  current: DialogRequest | null;
  show: (req: DialogRequest) => void;
  hide: () => void;
}

export const useDialogStore = create<DialogStoreState>((set) => ({
  current: null,
  show: (req) => set({ current: req }),
  hide: () => set({ current: null }),
}));

export function showDialog(
  title: string,
  message?: string,
  buttons?: DialogButton[]
): void {
  useDialogStore.getState().show({
    title,
    message,
    buttons: buttons && buttons.length > 0 ? buttons : [{ text: 'OK' }],
  });
}
