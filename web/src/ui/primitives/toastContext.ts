import { createContext, useContext } from 'react';

export type ToastFn = (message: string) => void;

export const ToastContext = createContext<ToastFn>(() => undefined);

/** Returns toast(message): a short confirmation, such as "Copied". A no-op outside the provider. */
export function useToast(): ToastFn {
  return useContext(ToastContext);
}
