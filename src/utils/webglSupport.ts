import * as THREE from 'three';

export interface SafeWebGLResult {
  renderer: THREE.WebGLRenderer;
  isSoftwareGl: boolean;
  dispose: () => void;
}

export interface SafeWebGLOptions {
  canvas?: HTMLCanvasElement;
  antialias?: boolean;
  alpha?: boolean;
  premultipliedAlpha?: boolean;
  powerPreference?: WebGLPowerPreference;
  onContextLost?: () => void;
}

let cachedWebGLBlocked = false;

/**
 * Inspects a live WebGL rendering context to detect software rasterizers
 * (SwiftShader, llvmpipe, WARP) without ever creating throwaway probe canvases
 * or invoking WEBGL_lose_context.loseContext() (which can trip Chrome's
 * "Web page caused context loss and was blocked" safeguard).
 */
export function isSoftwareWebGLContext(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null
): boolean {
  if (!gl) return true;
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Disabled/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Safely acquires a WebGL2/WebGL1 context directly on the target canvas and
 * constructs a THREE.WebGLRenderer. Returns `null` cleanly (without throwing
 * or spamming Three.js context-creation errors) when WebGL is disabled,
 * hardware acceleration is unavailable, or the browser blocks context creation.
 */
export function createSafeWebGLRenderer(options: SafeWebGLOptions): SafeWebGLResult | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (cachedWebGLBlocked) {
    return null;
  }

  const targetCanvas = options.canvas ?? document.createElement('canvas');
  const contextAttributes: WebGLContextAttributes = {
    alpha: options.alpha ?? true,
    antialias: options.antialias ?? true,
    premultipliedAlpha: options.premultipliedAlpha ?? true,
    powerPreference: options.powerPreference ?? 'high-performance',
    failIfMajorPerformanceCaveat: false,
  };

  let gl: WebGL2RenderingContext | WebGLRenderingContext | null = null;
  try {
    gl =
      (targetCanvas.getContext('webgl2', contextAttributes) as WebGL2RenderingContext | null) ||
      (targetCanvas.getContext('webgl', contextAttributes) as WebGLRenderingContext | null) ||
      (targetCanvas.getContext('experimental-webgl', contextAttributes) as WebGLRenderingContext | null);
  } catch {
    gl = null;
  }

  if (!gl || gl.isContextLost()) {
    cachedWebGLBlocked = true;
    return null;
  }

  const isSoftwareGl = isSoftwareWebGLContext(gl);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: targetCanvas,
      context: gl,
      antialias: options.antialias ?? !isSoftwareGl,
      alpha: options.alpha ?? true,
      premultipliedAlpha: options.premultipliedAlpha ?? true,
      powerPreference: options.powerPreference ?? 'high-performance',
    });
  } catch {
    cachedWebGLBlocked = true;
    return null;
  }

  const handleContextLost = (e: Event) => {
    e.preventDefault();
    options.onContextLost?.();
  };

  targetCanvas.addEventListener('webglcontextlost', handleContextLost, false);

  const dispose = () => {
    targetCanvas.removeEventListener('webglcontextlost', handleContextLost, false);
    renderer.dispose();
  };

  return {
    renderer,
    isSoftwareGl,
    dispose,
  };
}
