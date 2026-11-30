import { useSyncExternalStore } from "react";

export interface Toast {
  id: number;
  text: string;
}
let toasts: Toast[] = [];
let next = 1;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function toast(text: string, ms = 3600) {
  const id = next++;
  toasts = [...toasts.slice(-2), { id, text }];
  emit();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, ms);
}
export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => toasts,
    () => toasts,
  );
}
