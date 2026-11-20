import { useEffect } from 'react';

const CONTROL = 'input:not([type="hidden"]),select,textarea';
let counter = 0;

/** Hubungkan <label> ke kolom isian terdekat di dalam induk yang sama. */
const linkLabel = (label: HTMLLabelElement): void => {
  if (label.htmlFor || label.querySelector(CONTROL)) return;
  const parent = label.parentElement;
  if (!parent) return;
  let sibling = label.nextElementSibling;
  let control: HTMLElement | null = null;
  while (sibling && !control) {
    control = sibling.matches(CONTROL) ? (sibling as HTMLElement) : sibling.querySelector<HTMLElement>(CONTROL);
    if (sibling.tagName === 'LABEL') break;
    sibling = sibling.nextElementSibling;
  }
  if (!control || control.hasAttribute('aria-label') || control.hasAttribute('aria-labelledby')) return;
  if (!control.id) control.id = `field-${++counter}`;
  const alreadyLabelled = document.querySelector(`label[for="${control.id}"]`);
  if (!alreadyLabelled) label.htmlFor = control.id;
};

const markHeaders = (root: ParentNode): void => {
  root.querySelectorAll<HTMLTableCellElement>('th:not([scope])').forEach((th) => {
    th.scope = th.closest('thead') ? 'col' : 'row';
  });
};

const sweep = (root: ParentNode): void => {
  root.querySelectorAll<HTMLLabelElement>('label').forEach(linkLabel);
  markHeaders(root);
};

/**
 * Melengkapi aksesibilitas formulir dan tabel secara terpusat:
 * label tanpa `htmlFor` dihubungkan ke isian di sebelahnya, dan `<th>`
 * mendapat `scope` (col di thead, row di tempat lain).
 */
export const FormA11y: React.FC = () => {
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        sweep(document);
      });
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    sweep(document);
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return null;
};
