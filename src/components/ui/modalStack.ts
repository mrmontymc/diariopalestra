// LIFO stack for active dialogs/sheets, reactive subscriptions, inert isolation,
// and ref-counted body scroll locking.

const activeModalStack: string[] = [];
let stackSnapshot: readonly string[] = [];
const modalBackdrops = new Map<string, HTMLElement | null>();
const stackListeners = new Set<() => void>();

type SavedIsolationState = {
  hadInertAttr: boolean;
  inertAttrValue: string | null;
  inertProp: boolean | undefined;
};

const isolatedElements = new Map<HTMLElement, SavedIsolationState>();

const NON_INTERACTIVE_BODY_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'NOSCRIPT',
  'TEMPLATE'
]);

let bodyScrollLockCount = 0;
let savedBodyOverflow: string | null = null;

function emitStackChange(): void {
  stackSnapshot = [...activeModalStack];
  for (const listener of stackListeners) {
    listener();
  }
}

function setElementInert(el: HTMLElement, value: boolean): void {
  if (value) {
    el.setAttribute('inert', '');
  } else {
    el.removeAttribute('inert');
  }
  try {
    (el as HTMLElement & { inert?: boolean }).inert = value;
  } catch {
    // Ignore read-only environments
  }
}

function captureIsolationState(el: HTMLElement): SavedIsolationState {
  const maybeInertEl = el as HTMLElement & { inert?: boolean };
  return {
    hadInertAttr: el.hasAttribute('inert'),
    inertAttrValue: el.getAttribute('inert'),
    inertProp: 'inert' in el ? maybeInertEl.inert : undefined
  };
}

function restoreElementIsolation(el: HTMLElement, saved: SavedIsolationState): void {
  if (saved.hadInertAttr) {
    el.setAttribute('inert', saved.inertAttrValue ?? '');
  } else {
    el.removeAttribute('inert');
  }
  try {
    if ('inert' in el || saved.inertProp !== undefined) {
      (el as HTMLElement & { inert?: boolean }).inert = Boolean(saved.inertProp);
    }
  } catch {
    // Ignore read-only environments
  }
}

export function syncModalIsolation(): void {
  if (typeof document === 'undefined' || !document.body) return;

  if (activeModalStack.length === 0) {
    for (const [el, saved] of isolatedElements.entries()) {
      restoreElementIsolation(el, saved);
    }
    isolatedElements.clear();
    return;
  }

  const topId = activeModalStack[activeModalStack.length - 1];
  const topBackdrop = modalBackdrops.get(topId) ?? null;

  // Restore any tracked element that is no longer a sibling outside the top modal
  for (const [el, saved] of isolatedElements.entries()) {
    if (
      !document.body.contains(el) ||
      (topBackdrop && (el === topBackdrop || el.contains(topBackdrop)))
    ) {
      restoreElementIsolation(el, saved);
      isolatedElements.delete(el);
    }
  }

  // Isolate every interactive body child except the top modal container (or its ancestor)
  const bodyChildren = Array.from(document.body.children);
  for (const child of bodyChildren) {
    if (!(child instanceof HTMLElement)) continue;
    if (NON_INTERACTIVE_BODY_TAGS.has(child.tagName)) continue;
    if (topBackdrop && (child === topBackdrop || child.contains(topBackdrop))) {
      continue;
    }

    if (!isolatedElements.has(child)) {
      isolatedElements.set(child, captureIsolationState(child));
    }
    setElementInert(child, true);
  }
}

export function subscribeModalStack(listener: () => void): () => void {
  stackListeners.add(listener);
  return () => {
    stackListeners.delete(listener);
  };
}

export function getModalStackSnapshot(): readonly string[] {
  return stackSnapshot;
}

export function registerModal(id: string, backdropEl?: HTMLElement | null): void {
  let changed = false;
  if (!activeModalStack.includes(id)) {
    activeModalStack.push(id);
    changed = true;
  }
  if (backdropEl !== undefined) {
    modalBackdrops.set(id, backdropEl);
  } else if (!modalBackdrops.has(id)) {
    modalBackdrops.set(id, null);
  }
  syncModalIsolation();
  if (changed) {
    emitStackChange();
  }
}

export function setModalBackdropElement(id: string, backdropEl: HTMLElement | null): void {
  const prev = modalBackdrops.get(id) ?? null;
  if (prev === backdropEl) return;
  modalBackdrops.set(id, backdropEl);
  syncModalIsolation();
}

export function unregisterModal(id: string): void {
  const index = activeModalStack.indexOf(id);
  modalBackdrops.delete(id);
  if (index !== -1) {
    activeModalStack.splice(index, 1);
    syncModalIsolation();
    emitStackChange();
  } else {
    syncModalIsolation();
  }
}

export function isTopModal(id: string): boolean {
  return activeModalStack.length > 0 && activeModalStack[activeModalStack.length - 1] === id;
}

export function getModalStackIndex(id: string): number {
  const index = activeModalStack.indexOf(id);
  return index === -1 ? activeModalStack.length : index;
}

export function getActiveModalStack(): readonly string[] {
  return stackSnapshot;
}

export function lockBodyScroll(): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (bodyScrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  bodyScrollLockCount += 1;
}

export function unlockBodyScroll(): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (bodyScrollLockCount <= 0) {
    bodyScrollLockCount = 0;
    return;
  }
  bodyScrollLockCount -= 1;
  if (bodyScrollLockCount === 0) {
    document.body.style.overflow = savedBodyOverflow ?? '';
    savedBodyOverflow = null;
  }
}

export function getBodyScrollLockCount(): number {
  return bodyScrollLockCount;
}
