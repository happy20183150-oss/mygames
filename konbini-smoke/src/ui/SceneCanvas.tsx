import { useEffect, useRef } from 'react';
import type { KonbiniScene } from '../render/konbiniScene';

interface Props {
  scene: KonbiniScene;
  className?: string;
  label: string;
}

/** Hosts whichever canvas the shared scene currently draws into. */
export function SceneCanvas({ scene, className, label }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return undefined;
    scene.attach(canvas);
    const fit = (): void => scene.resize(host.clientWidth, host.clientHeight, window.devicePixelRatio);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
      scene.detach(canvas);
    };
  }, [scene]);

  return <canvas ref={ref} className={className} role="img" aria-label={label} data-testid="scene-canvas" />;
}
