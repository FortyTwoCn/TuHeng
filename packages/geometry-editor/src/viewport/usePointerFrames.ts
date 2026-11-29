import { useCallback, useEffect, useRef } from 'react';

/** 把高频指针预览合并到动画帧。电子笔原始采样仍由调用方逐次收集。 */
export function usePointerFrames() {
  const motion = useRef<number | null>(null);
  const pending = useRef<(() => void) | null>(null);

  const discardMotion = useCallback(() => {
    if (motion.current !== null) cancelAnimationFrame(motion.current);
    motion.current = null;
    pending.current = null;
  }, []);

  const flushMotion = useCallback(() => {
    const latest = pending.current;
    discardMotion();
    latest?.();
  }, [discardMotion]);

  function queueMotion(move: () => void) {
    pending.current = move;
    if (motion.current === null) motion.current = requestAnimationFrame(flushMotion);
  }

  useEffect(() => discardMotion, [discardMotion]);

  return { queueMotion, flushMotion, discardMotion };
}
