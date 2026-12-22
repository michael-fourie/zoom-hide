/** Tiny DOM helpers. All user text goes through textContent; only our own SVG strings use innerHTML. */
type Child = Node | string | null | undefined | false;
type Props = {
  class?: string; text?: string; label?: string; disabled?: boolean; type?: string; title?: string; id?: string; key?: string;
  on?: Partial<Record<string, (e: any) => void>>; attrs?: Record<string, string | number>;
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, p: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (p.class) el.className = p.class;
  if (p.text !== undefined) el.textContent = p.text;
  if (p.label) el.setAttribute('aria-label', p.label);
  if (p.id) el.id = p.id;
  if (p.title) el.title = p.title;
  if (p.key) el.dataset.fk = p.key;
  if (tag === 'button') (el as HTMLButtonElement).type = (p.type as 'button') ?? 'button';
  else if (p.type) el.setAttribute('type', p.type);
  if (p.disabled) (el as HTMLButtonElement).disabled = true;
  if (p.attrs) for (const [k, v] of Object.entries(p.attrs)) el.setAttribute(k, String(v));
  if (p.on) for (const [k, f] of Object.entries(p.on)) if (f) el.addEventListener(k, f);
  for (const c of kids) if (c) add(el, c);
  return el;
}

/** Trusted, static SVG markup only. */
export function svg(markup: string, cls = 'ic'): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  const s = t.content.firstElementChild as SVGSVGElement;
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  return s;
}

/** Replace children only when `sig` changed, keeping keyboard focus on the element with the same data-fk. */
export function rebuild(el: HTMLElement, sig: string, make: () => Child[]): void {
  if ((el as any).__sig === sig) return;
  (el as any).__sig = sig;
  const f = document.activeElement as HTMLElement | null;
  const key = f && el.contains(f) ? f.dataset.fk : undefined;
  const top = el.scrollTop;
  el.replaceChildren(...(make().filter(Boolean) as Node[]));
  el.scrollTop = top;
  if (key) el.querySelector<HTMLElement>(`[data-fk="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

export function setText(el: { textContent: string | null }, s: string): void { if (el.textContent !== s) el.textContent = s; }
export function toggle(el: Element, cls: string, on: boolean): void { if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on); }
export function press(el: Element, on: boolean): void { const v = String(on); if (el.getAttribute('aria-pressed') !== v) el.setAttribute('aria-pressed', v); }
export const hueColor = (hue: number): string => `oklch(0.8 0.14 ${Math.round(hue)})`;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export function fmtClock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** Restart a CSS animation class. */
export function replay(el: HTMLElement, cls: string, ms: number): void {
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  clearTimeout((el as any)[`__${cls}`]);
  (el as any)[`__${cls}`] = setTimeout(() => el.classList.remove(cls), ms);
}
/** Element.append, sidestepping the Workers type of the same name that shares our tsconfig. */
export function add(parent: { append(...n: any[]): void }, ...kids: (Node | string)[]): void { parent.append(...kids); }
