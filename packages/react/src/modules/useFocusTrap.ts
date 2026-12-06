// Keeps the Tab key inside a layer while it is open, such as the full page mode or the lightbox of a
// question's images: Tab on the last control goes to the first, and Shift and Tab on the first goes to the
// last.

import { useEffect } from 'react';
import type { RefObject } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]):not([tabindex="-1"]), textarea, input:not([tabindex="-1"]), '
  + '[tabindex]:not([tabindex="-1"])';

// The element with focus, read from the layer's own root so it works inside a shadow root too.
function activeElement(layer: HTMLElement): Element | null {
  return (layer.getRootNode() as Document | ShadowRoot).activeElement;
}

export function useFocusTrap(layerRef: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const layer = layerRef.current;
    if (!enabled || !layer) {
      return undefined;
    }
    const onKey = (event: KeyboardEvent) => {
      const focusable = [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (event.key !== 'Tab' || focusable.length === 0) {
        return;
      }
      const edge = event.shiftKey ? focusable[0] : focusable[focusable.length - 1];
      if (activeElement(layer) === edge) {
        event.preventDefault();
        (event.shiftKey ? focusable[focusable.length - 1] : focusable[0]).focus();
      }
    };
    layer.addEventListener('keydown', onKey);
    return () => layer.removeEventListener('keydown', onKey);
  }, [layerRef, enabled]);
}
