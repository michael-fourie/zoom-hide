import type { UIHandlers, UIOptions } from './types';
export interface Ctx {
  handlers: UIHandlers; options: UIOptions;
  toast(text: string, kind?: 'info' | 'good' | 'bad'): void;
  /** In-page confirm built on <dialog>. */
  confirm(o: { title: string; body: string; yes: string; no?: string }, then: () => void): void;
}
