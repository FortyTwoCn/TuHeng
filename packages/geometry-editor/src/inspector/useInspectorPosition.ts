/* 浮动摘要在对象旁定位，展开后由属性抽屉滚动。聚焦字段时暂停重定位。 */
import { useEffect, useRef, type RefObject } from 'react';
import {
  autoUpdate,
  computePosition,
  offset,
  flip,
  shift,
  size,
  type VirtualElement,
} from '@floating-ui/dom';
import type { GeometryDocument } from '@tuheng/contracts';
import { resolveReference, closestReference, targetFromKey } from '@tuheng/geometry-core';

export function useInspectorPosition(
  doc: GeometryDocument,
  key: string | undefined,
  svg: RefObject<SVGSVGElement | null>,
  cameraKey: string,
  expanded: boolean,
) {
  const node = useRef<HTMLDivElement>(null);
  const frozen = useRef(false);
  useEffect(() => {
    const el = node.current,
      canvas = svg.current;
    if (!el || !canvas || !key) return;
    const virtual: VirtualElement = {
      contextElement: canvas,
      getBoundingClientRect: () => {
        const shape = canvas.querySelector(`[data-entity-id="${CSS.escape(key)}"]`);
        if (shape) {
          const r = shape.getBoundingClientRect();
          return new DOMRect(r.x, r.y, r.width, r.height);
        }
        const m = canvas.getScreenCTM();
        if (!m) return canvas.getBoundingClientRect();
        const r = resolveReference(doc, targetFromKey(key));
        const b = canvas.viewBox.baseVal;
        const point = closestReference({ x: b.x + b.width / 2, y: -b.y - b.height / 2 }, r),
          q = new DOMPoint(point.x, -point.y).matrixTransform(m);
        return new DOMRect(q.x, q.y, 1, 1);
      },
    };
    if (expanded) {
      const pane = el.querySelector<HTMLElement>('.geo-card-details');
      if (!pane) return;
      let frame: number | undefined;
      const revealField = () => {
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const field = document.activeElement;
          if (
            !(field instanceof HTMLElement) ||
            !field.matches('input,select,textarea') ||
            !pane.contains(field)
          )
            return;
          const bounds = pane.getBoundingClientRect();
          const actions = pane.querySelector('.geo-form-actions')?.getBoundingClientRect();
          const bottom = Math.min(bounds.bottom, actions?.top ?? bounds.bottom) - 4;
          const rect = field.getBoundingClientRect();
          if (rect.bottom > bottom) pane.scrollTop += rect.bottom - bottom;
          else if (rect.top < bounds.top + 4) pane.scrollTop += rect.top - bounds.top - 4;
        });
      };
      const resize = new ResizeObserver(revealField);
      resize.observe(pane);
      window.visualViewport?.addEventListener('resize', revealField);
      el.addEventListener('focusin', revealField);
      return () => {
        resize.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
        window.visualViewport?.removeEventListener('resize', revealField);
        el.removeEventListener('focusin', revealField);
      };
    }
    let active = true;
    const update = () => {
      if (frozen.current) return;
      void computePosition(virtual, el, {
        strategy: 'fixed',
        placement: 'bottom',
        middleware: [
          offset(12),
          size({
            boundary: canvas,
            padding: 8,
            apply({ availableHeight, elements }) {
              elements.floating.style.maxHeight = `${Math.max(160, Math.min(availableHeight, 320, innerHeight * 0.45, canvas.getBoundingClientRect().height - 16))}px`;
            },
          }),
          flip({ boundary: canvas, fallbackPlacements: ['top', 'left', 'right'] }),
          shift({ boundary: canvas, padding: 8, crossAxis: true }),
        ],
      }).then(({ x, y }) => {
        if (active && !frozen.current) Object.assign(el.style, { left: x + 'px', top: y + 'px' });
      });
    };
    const cleanup = autoUpdate(virtual, el, update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      active = false;
      cleanup();
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, [doc, key, svg, cameraKey, expanded]);
  return {
    node,
    freezePosition: (value: boolean) => {
      frozen.current = value;
    },
  };
}
