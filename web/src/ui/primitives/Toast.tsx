import { Toast as T } from 'radix-ui';
import { Check } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { ToastContext, type ToastFn } from './toastContext';

interface Item {
  id: number;
  message: string;
}

let nextId = 1;

/** Provides toast() to the tree and renders the toasts bottom-centre, announced politely. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const toast = useCallback<ToastFn>((message) => {
    const id = nextId++;
    setItems((list) => [...list.slice(-2), { id, message }]);
  }, []);
  const drop = (id: number) => setItems((list) => list.filter((i) => i.id !== id));

  return (
    <ToastContext.Provider value={toast}>
      <T.Provider swipeDirection="down" duration={2600}>
        {children}
        {items.map((item) => (
          <T.Root
            key={item.id}
            onOpenChange={(open) => !open && drop(item.id)}
            className="surface-overlay flex items-center gap-2.5 rounded-control px-3.5 py-2.5 text-caption text-fg data-[state=closed]:animate-[fade-out_140ms_ease-in] data-[state=open]:animate-[toast-in_220ms_var(--ease-out-soft)] data-[swipe=end]:animate-[fade-out_140ms_ease-in]"
          >
            <Check className="size-4 text-accent-ink" aria-hidden="true" />
            <T.Title>{item.message}</T.Title>
          </T.Root>
        ))}
        <T.Viewport className="fixed bottom-6 left-1/2 z-[70] flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col items-center gap-2 outline-none" />
      </T.Provider>
    </ToastContext.Provider>
  );
}
