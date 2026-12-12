// LIFO stack for active dialogs/sheets and ref-counted body scroll locking.

const activeModalStack: string[] = [];
let bodyScrollLockCount = 0;
let savedBodyOverflow: string | null = null;

export function registerModal(id: string): void {
  if (!activeModalStack.includes(id)) {
    activeModalStack.push(id);
  }
}

export function unregisterModal(id: string): void {
  const index = activeModalStack.indexOf(id);
  if (index !== -1) {
    activeModalStack.splice(index, 1);
  }
}

export function isTopModal(id: string): boolean {
  return activeModalStack.length > 0 && activeModalStack[activeModalStack.length - 1] === id;
}

export function getModalStackIndex(id: string): number {
  const index = activeModalStack.indexOf(id);
  return index === -1 ? Math.max(0, activeModalStack.length - 1) : index;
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
