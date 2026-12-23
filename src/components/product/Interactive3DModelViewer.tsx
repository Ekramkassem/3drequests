import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { loadEnhanced3MFFromBuffer } from './enhanced3MFLoader.ts';
import {
  fetchArrayBufferWithProgress,
  type ModelLoadProgressSnapshot,
} from '../../utils/modelLoadProgress.ts';
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Maximize2,
  RefreshCw,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import type {
  LightingPresetId,
  ModelFormat3D,
  ProceduralModelPreset,
  ProductFileAsset,
  ProductViewerSettings,
} from '../../types.ts';
import {
  DEFAULT_PRODUCT_VIEWER_SETTINGS,
  LIGHTING_PRESET_CONFIGS,
  sanitizeProductViewerSettings,
} from '../../utils/productDeliveryMath.ts';
import {
  buildProceduralShowcaseModel,
  createBrushedBumpTexture,
  normalizeModelGroup,
} from './procedural3DModels.ts';
import { soundFX } from '../../utils/soundFX.ts';

export type { LightingPresetId };

export type CameraAngleId = 'hero' | 'front' | 'side' | 'back' | 'top' | 'detail';

export type ViewerLoadState = 'idle' | 'loading' | 'ready' | 'error';

interface Interactive3DModelViewerProps {
  modelUrl?: string | null;
  fallbackDriveProxyUrl?: string | null;
  modelFormat?: ModelFormat3D;
  proceduralPreset?: ProceduralModelPreset;
  productName: string;
  activeFileLabel?: string;
  versions?: ProductFileAsset[];
  activeVersionId?: string;
  paused?: boolean;
  viewerSettings?: ProductViewerSettings;
  onSelectVersion?: (versionId: string) => void;
  onLoadStateChange?: (state: ViewerLoadState, progress?: ModelLoadProgressSnapshot) => void;
  className?: string;
}

const CAMERA_PRESETS: Record<
  CameraAngleId,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  hero: { label: '3/4 Hero', pos: [3.85, 2.35, 4.45], target: [0, 0.78, 0] },
  front: { label: 'Front', pos: [0, 1.15, 4.65], target: [0, 0.82, 0] },
  side: { label: 'Side', pos: [4.65, 1.15, 0], target: [0, 0.82, 0] },
  back: { label: 'Back', pos: [0, 1.2, -4.65], target: [0, 0.82, 0] },
  top: { label: 'Top', pos: [0.01, 4.9, 1.15], target: [0, 0.75, 0] },
  detail: { label: 'Close-Up', pos: [1.95, 1.45, 2.25], target: [0, 1.0, 0] },
};

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _rotBox = new THREE.Box3();
const _rotCenter = new THREE.Vector3();

const INITIAL_PROGRESS: ModelLoadProgressSnapshot = {
  percent: 0,
  stage: 'Preparing 3D stage...',
  detail: 'Initializing WebGL viewport',
  loadedBytes: 0,
  totalBytes: 0,
};

export const Interactive3DModelViewer: React.FC<Interactive3DModelViewerProps> = ({
  modelUrl,
  fallbackDriveProxyUrl = null,
  modelFormat = 'glb',
  proceduralPreset = 'mecha-helm',
  productName,
  activeFileLabel,
  versions = [],
  activeVersionId,
  paused = false,
  viewerSettings,
  onSelectVersion,
  onLoadStateChange,
  className = '',
}) => {
  const mountRef = useRef<HTMLDivElement>(null);

  const resolvedSettings = sanitizeProductViewerSettings(
    viewerSettings || DEFAULT_PRODUCT_VIEWER_SETTINGS
  );

  const [dockCollapsed, setDockCollapsed] = useState<boolean>(true);
  const [activeAngle, setActiveAngle] = useState<CameraAngleId>('hero');
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [loadingState, setLoadingState] = useState<ViewerLoadState>(paused ? 'idle' : 'loading');
  const [loadProgress, setLoadProgress] = useState<ModelLoadProgressSnapshot>(INITIAL_PROGRESS);
  const [loadNotice, setLoadNotice] = useState<string>('');
  const [retryCounter, setRetryCounter] = useState<number>(0);
  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);
  const [hasInteracted, setHasInteracted] = useState<boolean>(false);

  const onLoadStateChangeRef = useRef(onLoadStateChange);
  onLoadStateChangeRef.current = onLoadStateChange;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const settingsRef = useRef<ProductViewerSettings>(resolvedSettings);
  settingsRef.current = resolvedSettings;
  const abortControllerRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef<number>(0);

  // Imperative bridge ref so React HUD / admin slider changes never rebuild the WebGLRenderer
  const engineRef = useRef<{
    applySettings: (settings: ProductViewerSettings) => void;
    transitionCamera: (angle: CameraAngleId) => void;
    setAutoRotate: (enabled: boolean) => void;
    loadSubject: (
      url: string | null | undefined,
      fallbackUrl: string | null | undefined,
      format: ModelFormat3D,
      preset: ProceduralModelPreset,
      isPaused: boolean
    ) => Promise<void>;
    requestRender: () => void;
  } | null>(null);

  const updateProgressState = (
    nextState: ViewerLoadState,
    snap?: ModelLoadProgressSnapshot
  ) => {
    setLoadingState(nextState);
    if (snap) {
      setLoadProgress(snap);
    }
    onLoadStateChangeRef.current?.(nextState, snap);
  };

  // Keyboard shortcut H to toggle Cinema / Zen Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initialize Three.js WebGL stage ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglUnavailable(true);
      setLoadingState('ready');
      return;
    }

    const initSettings = settingsRef.current;
    const initPreset = LIGHTING_PRESET_CONFIGS[initSettings.lightingPreset];
    const initBg = initSettings.backgroundColor || initPreset.bgHex;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initSettings.exposure;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(initBg);
    scene.fog = new THREE.FogExp2(initBg, 0.045);

    // Mandatory studio PBR environment reflections (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = initSettings.envIntensity;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80);
    camera.position.set(...CAMERA_PRESETS.hero.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.hero.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.enablePan = true;
    controls.minDistance = 1.3;
    controls.maxDistance = 10.5;
    controls.maxPolarAngle = Math.PI * 0.92;
    controls.minPolarAngle = Math.PI * 0.08;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 1.4;
    controls.update();

    // 3-Point Warm/Cool Studio Lighting Rig (driven by creator viewerSettings)
    const hemiLight = new THREE.HemisphereLight(
      initPreset.hemiSky,
      initPreset.hemiGround,
      initSettings.ambientIntensity
    );
    scene.add(hemiLight);

    const positionKeyLight = (light: THREE.DirectionalLight, settings: ProductViewerSettings) => {
      const radius = 8.75;
      const azRad = ((settings.keyLightAzimuth ?? 47) * Math.PI) / 180;
      const elRad = ((settings.keyLightElevation ?? 45) * Math.PI) / 180;
      const horiz = radius * Math.cos(elRad);
      light.position.set(horiz * Math.sin(azRad), radius * Math.sin(elRad), horiz * Math.cos(azRad));
    };

    const keyLight = new THREE.DirectionalLight(initPreset.keyColor, initSettings.keyIntensity);
    positionKeyLight(keyLight, initSettings);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 18;
      keyLight.shadow.camera.left = -3.2;
      keyLight.shadow.camera.right = 3.2;
      keyLight.shadow.camera.top = 3.2;
      keyLight.shadow.camera.bottom = -3.2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initPreset.rimColor, initSettings.rimIntensity);
    rimLight.position.set(-4.2, 3.6, -4.4);
    scene.add(rimLight);

    const brushedBumpTex = createBrushedBumpTexture();
    const subjectHolder = new THREE.Group();
    scene.add(subjectHolder);

    // Track disposable override materials separately from model originals
    const overrideMaterials = new Set<THREE.Material>();
    let isDisposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let cameraAnimating = false;
    let continuousSpin = false;
    let lastTickMs = performance.now();

    function clearOverrideMaterials() {
      overrideMaterials.forEach((m) => m.dispose());
      overrideMaterials.clear();
    }

    function disposeSubjectGroup(obj: THREE.Object3D) {
      obj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          const orig = mesh.userData.originalMaterial;
          if (Array.isArray(orig)) {
            orig.forEach((m) => m?.dispose?.());
          } else if (orig?.dispose) {
            orig.dispose();
          }
        }
      });
    }

    function afterDraw(cb: () => void) {
      if (isDisposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (isDisposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    function requestRender() {
      if (isDisposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame((now) => {
        if (isDisposed) return;
        renderDirty = false;
        const dt = Math.min((now - lastTickMs) / 1000, 0.05);
        lastTickMs = now;

        if (cameraAnimating) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 7.5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 7.5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 7.5, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 7.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 7.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 7.5, dt);
          if (
            camera.position.distanceTo(_targetCamPos) < 0.015 &&
            controls.target.distanceTo(_targetLookAt) < 0.015
          ) {
            camera.position.copy(_targetCamPos);
            controls.target.copy(_targetLookAt);
            cameraAnimating = false;
          } else {
            renderDirty = true;
          }
        }

        const needsFollowUp = controls.update() || cameraAnimating || (continuousSpin && !isSoftwareGl);
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!isDisposed && (renderDirty || needsFollowUp)) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    const onControlStart = () => {
      cameraAnimating = false;
      setHasInteracted(true);
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    function applyMaterialSettings(settings: ProductViewerSettings) {
      clearOverrideMaterials();
      const tintColor = settings.modelColor ? new THREE.Color(settings.modelColor) : null;
      const overrideRoughness = settings.roughness !== null;
      const overrideMetalness = settings.metalness !== null;
      const hasOverride = Boolean(tintColor || overrideRoughness || overrideMetalness);

      const cloneWithOverrides = (baseMat: THREE.Material | undefined): THREE.Material => {
        const cloned = baseMat?.clone ? baseMat.clone() : new THREE.MeshStandardMaterial();
        const std = cloned as THREE.MeshStandardMaterial;
        if (tintColor) {
          if ('color' in std && std.color) {
            std.color.copy(tintColor);
          }
          // Suspend per-vertex multi-color and diffuse map so creator solid color tint is clean.
          if ('vertexColors' in std) {
            std.vertexColors = false;
          }
          if ('map' in std) {
            std.map = null;
          }
        }
        if (overrideRoughness && 'roughness' in std) {
          std.roughness = settings.roughness as number;
          if ('roughnessMap' in std) {
            std.roughnessMap = null;
          }
        }
        if (overrideMetalness && 'metalness' in std) {
          std.metalness = settings.metalness as number;
          if ('metalnessMap' in std) {
            std.metalnessMap = null;
          }
        }
        cloned.needsUpdate = true;
        overrideMaterials.add(cloned);
        return cloned;
      };

      subjectHolder.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;

        if (!hasOverride) {
          if (mesh.userData.originalMaterial) {
            mesh.material = mesh.userData.originalMaterial;
          }
          return;
        }

        const orig = mesh.userData.originalMaterial;
        if (Array.isArray(orig)) {
          mesh.material = orig.map((m) => cloneWithOverrides(m));
        } else {
          mesh.material = cloneWithOverrides(orig);
        }
      });
    }

    function applyModelRotation(settings: ProductViewerSettings) {
      subjectHolder.rotation.order = 'YXZ';
      subjectHolder.rotation.set(
        THREE.MathUtils.degToRad(settings.modelRotationX ?? 0),
        THREE.MathUtils.degToRad(settings.modelRotationY ?? 0),
        THREE.MathUtils.degToRad(settings.modelRotationZ ?? 0)
      );
      subjectHolder.position.set(0, 0, 0);
      if (subjectHolder.children.length === 0) return;
      subjectHolder.updateMatrixWorld(true);
      _rotBox.setFromObject(subjectHolder);
      if (_rotBox.isEmpty()) return;
      _rotBox.getCenter(_rotCenter);
      subjectHolder.position.x = -_rotCenter.x;
      subjectHolder.position.z = -_rotCenter.z;
      subjectHolder.position.y = -(_rotBox.min.y - 0.02);
      subjectHolder.updateMatrixWorld(true);
    }

    function applySettings(settings: ProductViewerSettings) {
      const cfg = LIGHTING_PRESET_CONFIGS[settings.lightingPreset];
      const bgHex = settings.backgroundColor || cfg.bgHex;
      scene.background = new THREE.Color(bgHex);
      scene.fog = new THREE.FogExp2(bgHex, 0.045);
      keyLight.color.set(cfg.keyColor);
      keyLight.intensity = settings.keyIntensity;
      positionKeyLight(keyLight, settings);
      hemiLight.color.set(cfg.hemiSky);
      hemiLight.groundColor.set(cfg.hemiGround);
      hemiLight.intensity = settings.ambientIntensity;
      rimLight.color.set(cfg.rimColor);
      rimLight.intensity = settings.rimIntensity;
      scene.environmentIntensity = settings.envIntensity;
      renderer.toneMappingExposure = settings.exposure;
      applyModelRotation(settings);
      applyMaterialSettings(settings);
      requestRender();
    }

    function transitionCamera(angleId: CameraAngleId) {
      const preset = CAMERA_PRESETS[angleId];
      _targetCamPos.set(...preset.pos);
      _targetLookAt.set(...preset.target);
      if (isSoftwareGl) {
        camera.position.copy(_targetCamPos);
        controls.target.copy(_targetLookAt);
        controls.update();
        cameraAnimating = false;
      } else {
        cameraAnimating = true;
      }
      requestRender();
    }

    function setModelObject(nextObj: THREE.Object3D) {
      while (subjectHolder.children.length > 0) {
        const old = subjectHolder.children[0];
        subjectHolder.remove(old);
        disposeSubjectGroup(old);
      }
      clearOverrideMaterials();

      nextObj.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = !isSoftwareGl;
          mesh.receiveShadow = !isSoftwareGl;
          if (!mesh.userData.originalMaterial) {
            mesh.userData.originalMaterial = mesh.material;
          }
        }
      });

      subjectHolder.rotation.set(0, 0, 0);
      subjectHolder.position.set(0, 0, 0);
      subjectHolder.updateMatrixWorld(true);

      normalizeModelGroup(nextObj, 2.25);
      subjectHolder.add(nextObj);
      applySettings(settingsRef.current);

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      requestRender();
    }

    const yieldFrame = () => new Promise<void>((resolve) => window.setTimeout(resolve, 16));

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/gltf/');

    async function loadSubject(
      url: string | null | undefined,
      fallbackUrl: string | null | undefined,
      format: ModelFormat3D,
      preset: ProceduralModelPreset,
      isPaused: boolean
    ) {
      abortControllerRef.current?.abort();
      const seq = ++loadSeqRef.current;

      if (isPaused) {
        updateProgressState('idle', {
          percent: 0,
          stage: 'Select a version to begin',
          detail: 'Waiting for version choice',
          loadedBytes: 0,
          totalBytes: 0,
        });
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoadNotice('');
      updateProgressState('loading', {
        percent: 5,
        stage: 'Preparing 3D asset...',
        detail: 'Initializing loader',
        loadedBytes: 0,
        totalBytes: 0,
      });

      if (!url || format === 'zip') {
        updateProgressState('loading', {
          percent: 42,
          stage: 'Building studio 3D showcase...',
          detail: '58% remaining',
          loadedBytes: 0,
          totalBytes: 0,
        });
        await yieldFrame();
        if (isDisposed || seq !== loadSeqRef.current) return;

        updateProgressState('loading', {
          percent: 86,
          stage: 'Compiling studio shaders & lighting...',
          detail: '14% remaining',
          loadedBytes: 0,
          totalBytes: 0,
        });
        await yieldFrame();
        if (isDisposed || seq !== loadSeqRef.current) return;

        const proc = buildProceduralShowcaseModel(preset, brushedBumpTex);
        setModelObject(proc);
        updateProgressState('ready', {
          percent: 100,
          stage: '3D Model Ready',
          detail: 'Interactive inspection unlocked',
          loadedBytes: 0,
          totalBytes: 0,
        });
        if (format === 'zip' && url) {
          setLoadNotice('ZIP delivery bundle attached · Displaying interactive studio preview');
        }
        return;
      }

      const candidateUrls = [url];
      if (fallbackUrl && fallbackUrl !== url) {
        candidateUrls.push(fallbackUrl);
      }

      let downloadedBuffer: ArrayBuffer | null = null;
      let downloadSucceeded = false;
      let resolvedUrl = url;
      let lastStreamErr: unknown = null;

      try {
        for (let i = 0; i < candidateUrls.length; i += 1) {
          const targetUrl = candidateUrls[i];
          try {
            downloadedBuffer = await fetchArrayBufferWithProgress(targetUrl, {
              signal: controller.signal,
              retries: 2,
              timeoutMs: 45000,
              onProgress: (snap) => {
                if (isDisposed || seq !== loadSeqRef.current) return;
                updateProgressState('loading', snap);
              },
            });
            resolvedUrl = targetUrl;
            break;
          } catch (attemptErr) {
            if (controller.signal.aborted || seq !== loadSeqRef.current) return;
            lastStreamErr = attemptErr;
          }
        }

        if (!downloadedBuffer) {
          throw lastStreamErr instanceof Error
            ? lastStreamErr
            : new Error('Unable to download external 3D asset');
        }
        downloadSucceeded = true;

        if (isDisposed || seq !== loadSeqRef.current) return;

        const resourcePath = resolvedUrl.includes('/')
          ? resolvedUrl.slice(0, resolvedUrl.lastIndexOf('/') + 1)
          : '';
        const totalSize = downloadedBuffer.byteLength;

        updateProgressState('loading', {
          percent: 88,
          stage: `Parsing .${format.toUpperCase()} geometry...`,
          detail: '12% remaining · Finalizing mesh',
          loadedBytes: totalSize,
          totalBytes: totalSize,
        });
        await yieldFrame();
        if (isDisposed || seq !== loadSeqRef.current) return;

        let loadedObj: THREE.Object3D;
        if (format === 'stl') {
          const stlLoader = new STLLoader();
          const geometry = stlLoader.parse(downloadedBuffer);
          geometry.computeVertexNormals();
          const mat = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color('#cfd5df'),
            roughness: 0.34,
            metalness: 0.35,
            clearcoat: 0.25,
          });
          loadedObj = new THREE.Mesh(geometry, mat);
        } else if (format === '3mf') {
          loadedObj = await loadEnhanced3MFFromBuffer(downloadedBuffer, (pct, stageText) => {
            if (isDisposed || seq !== loadSeqRef.current) return;
            const remaining = Math.max(1, 100 - pct);
            updateProgressState('loading', {
              percent: pct,
              stage: stageText,
              detail: `${remaining}% remaining · Applying multi-color layers`,
              loadedBytes: totalSize,
              totalBytes: totalSize,
            });
          });
        } else if (format === 'obj') {
          const objLoader = new OBJLoader();
          loadedObj = objLoader.parse(new TextDecoder().decode(downloadedBuffer));
        } else if (format === 'fbx') {
          const fbxLoader = new FBXLoader();
          loadedObj = fbxLoader.parse(downloadedBuffer, resourcePath);
        } else {
          const gltfLoader = new GLTFLoader();
          gltfLoader.setDRACOLoader(dracoLoader);
          gltfLoader.setMeshoptDecoder(MeshoptDecoder);
          const gltf = await gltfLoader.parseAsync(downloadedBuffer, resourcePath);
          loadedObj = gltf.scene;
        }

        if (isDisposed || seq !== loadSeqRef.current) return;

        updateProgressState('loading', {
          percent: 97,
          stage: 'Preparing WebGL lighting & shadows...',
          detail: '3% remaining · Compiling shaders',
          loadedBytes: totalSize,
          totalBytes: totalSize,
        });
        await yieldFrame();
        if (isDisposed || seq !== loadSeqRef.current) return;

        setModelObject(loadedObj);
        updateProgressState('ready', {
          percent: 100,
          stage: '3D Model Ready',
          detail: 'Interactive inspection unlocked',
          loadedBytes: totalSize,
          totalBytes: totalSize,
        });
      } catch (err) {
        if (isDisposed || controller.signal.aborted || seq !== loadSeqRef.current) return;
        console.warn('[3D Viewer] Falling back to studio preview mesh:', err);
        const fallback = buildProceduralShowcaseModel(preset, brushedBumpTex);
        setModelObject(fallback);
        updateProgressState('ready', {
          percent: 100,
          stage: 'Studio Fallback Ready',
          detail: downloadSucceeded
            ? 'Could not decode 3D geometry; studio preview active'
            : 'Could not reach external file; studio preview active',
          loadedBytes: 0,
          totalBytes: 0,
        });
        const errMsg = err instanceof Error ? err.message : '';
        const isMissingTempLocal =
          url?.includes('/api/products/local-model/') && /404|not found/i.test(errMsg);
        setLoadNotice(
          isMissingTempLocal
            ? '3D file expired from temporary storage — re-upload to Cloud/Drive in CRM · Showing template preview'
            : downloadSucceeded
              ? '3D file could not be decoded in browser · Showing studio preview'
              : 'External 3D file could not stream right now · Showing studio preview'
        );
      }
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const onContextRestored = () => {
      setWebglUnavailable(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || isDisposed) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 280);
      const h = Math.max(Math.floor(entry.contentRect.height), 280);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    });
    resizeObserver.observe(container);

    engineRef.current = {
      applySettings,
      transitionCamera,
      setAutoRotate: (enabled) => {
        continuousSpin = enabled && !isSoftwareGl;
        controls.autoRotate = continuousSpin;
        requestRender();
      },
      loadSubject,
      requestRender,
    };

    // Initial load (respects paused prop so modal stays 100% responsive)
    loadSubject(
      modelUrl,
      fallbackDriveProxyUrl,
      modelFormat,
      proceduralPreset,
      pausedRef.current
    );

    return () => {
      isDisposed = true;
      abortControllerRef.current?.abort();
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      clearOverrideMaterials();
      while (subjectHolder.children.length > 0) {
        const old = subjectHolder.children[0];
        subjectHolder.remove(old);
        disposeSubjectGroup(old);
      }
      brushedBumpTex.dispose();
      envTarget.dispose();
      dracoLoader.dispose();
      renderer.dispose();
      engineRef.current = null;
    };
  }, []);

  // Reload model only when source URL / format / preset / paused / retry changes
  const prevSourceKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${modelUrl || ''}::${fallbackDriveProxyUrl || ''}::${modelFormat}::${proceduralPreset}::${paused ? 'paused' : 'active'}::${retryCounter}`;
    if (!prevSourceKeyRef.current) {
      prevSourceKeyRef.current = key;
      return;
    }
    if (prevSourceKeyRef.current !== key) {
      prevSourceKeyRef.current = key;
      engineRef.current?.loadSubject(
        modelUrl,
        fallbackDriveProxyUrl,
        modelFormat,
        proceduralPreset,
        paused
      );
    }
  }, [modelUrl, fallbackDriveProxyUrl, modelFormat, proceduralPreset, paused, retryCounter]);

  // Live-apply creator lighting/exposure/color/finish/rotation changes imperatively without reloading model
  const settingsKey = `${resolvedSettings.lightingPreset}|${resolvedSettings.exposure}|${resolvedSettings.keyIntensity}|${resolvedSettings.keyLightAzimuth ?? 47}|${resolvedSettings.keyLightElevation ?? 45}|${resolvedSettings.ambientIntensity}|${resolvedSettings.rimIntensity}|${resolvedSettings.envIntensity}|${resolvedSettings.modelColor}|${resolvedSettings.backgroundColor}|${resolvedSettings.roughness ?? 'orig'}|${resolvedSettings.metalness ?? 'orig'}|${resolvedSettings.modelRotationX ?? 0}|${resolvedSettings.modelRotationY ?? 0}|${resolvedSettings.modelRotationZ ?? 0}`;
  useEffect(() => {
    engineRef.current?.applySettings(settingsRef.current);
  }, [settingsKey]);

  const handleSelectAngle = (angle: CameraAngleId) => {
    soundFX.playSelect();
    setActiveAngle(angle);
    engineRef.current?.transitionCamera(angle);
  };

  const handleToggleAutoRotate = () => {
    soundFX.playSelect();
    const next = !autoRotate;
    setAutoRotate(next);
    engineRef.current?.setAutoRotate(next);
  };

  const handleResetView = () => {
    soundFX.playSelect();
    setActiveAngle('hero');
    setAutoRotate(false);
    engineRef.current?.setAutoRotate(false);
    engineRef.current?.transitionCamera('hero');
  };

  const activeBgHex =
    resolvedSettings.backgroundColor ||
    LIGHTING_PRESET_CONFIGS[resolvedSettings.lightingPreset].bgHex;

  return (
    <div
      data-testid="product-3d-viewport"
      data-version={activeVersionId || 'default'}
      data-color={resolvedSettings.modelColor || 'original'}
      data-camera={activeAngle}
      data-lighting={resolvedSettings.lightingPreset}
      style={{ backgroundColor: activeBgHex }}
      className={`relative w-full h-full min-h-[400px] overflow-hidden select-none ${className}`}
    >
      {/* Dedicated Isolated WebGL Canvas Container */}
      <div
        ref={mountRef}
        data-testid="product-3d-canvas"
        aria-label={`Interactive 3D viewer for ${productName}`}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
      />

      {/* Minimal Flashing Orbit & Zoom Arrow Cues (Icon-First, Zero Clutter) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-10 transition-opacity duration-700 ${
          hasInteracted ? 'opacity-25' : 'opacity-85'
        }`}
      >
        {/* Left & Right Pulsing Orbit Arrows */}
        <div className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center gap-0.5 text-[#fcfcfc]/80 animate-pulse">
          <ChevronLeft className="w-5 h-5 text-[#fe1e34]" />
          <ChevronLeft className="w-4 h-4 -ml-2.5 opacity-60" />
        </div>
        <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-0.5 text-[#fcfcfc]/80 animate-pulse">
          <ChevronRight className="w-4 h-4 -mr-2.5 opacity-60" />
          <ChevronRight className="w-5 h-5 text-[#fe1e34]" />
        </div>

        {/* Top & Bottom Subtle Pitch Orbit Chevrons */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 flex flex-col items-center text-[#fcfcfc]/70 animate-pulse">
          <ChevronUp className="w-4 h-4 text-white/80" />
        </div>
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 flex flex-col items-center text-[#fcfcfc]/70 animate-pulse">
          <ChevronDown className="w-4 h-4 text-white/80" />
        </div>

        {/* Compact Top-Left 360° Orbit + Zoom Arrow Indicators */}
        <div className="absolute top-4 left-4 flex items-center gap-2">
          <div
            title="Drag to orbit 360°"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-[9px] bg-[#111116]/85 border border-white/12 text-[#e4e2ec]"
          >
            <ChevronLeft className="w-3.5 h-3.5 text-[#fe1e34] animate-pulse" />
            <span className="text-[11px] font-mono font-semibold tracking-wider">360°</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#fe1e34] animate-pulse" />
          </div>
          <div
            title="Scroll or pinch to zoom"
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[9px] bg-[#111116]/85 border border-white/12 text-[#22d3ee]"
          >
            <Maximize2 className="w-3.5 h-3.5 animate-pulse" />
            <span className="text-[11px] font-mono font-semibold tracking-wider text-[#d4d2dc]">
              −/+
            </span>
          </div>
        </div>
      </div>

      {/* Always-Visible Multi-File Version Tabs inside the 3D Inspector */}
      {versions.length > 1 && onSelectVersion && (
        <div
          role="tablist"
          aria-label="3D model versions"
          data-testid="inspector-version-tabs"
          className="absolute top-14 left-3 right-3 sm:top-4 sm:left-auto sm:right-4 z-20 sm:max-w-[calc(100%-210px)] flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-1 p-1.5 sm:p-1 rounded-[10px] bg-[#111116]/95 border border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.55)] sm:overflow-x-auto"
        >
          {versions.map((ver, idx) => {
            const isActive = ver.id === activeVersionId || (!activeVersionId && idx === 0);
            return (
              <button
                key={ver.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  soundFX.playSelect();
                  onSelectVersion(ver.id);
                }}
                className={`flex-1 sm:flex-none min-w-[130px] sm:min-w-0 inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 py-2 sm:py-1.5 rounded-[7px] text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#fe1e34] text-white'
                    : 'bg-white/[0.04] sm:bg-transparent text-[#d4d2dc] sm:text-[#c9c6d4] hover:text-white hover:bg-white/10'
                }`}
              >
                <span className="max-w-[165px] sm:max-w-[200px] truncate">{ver.label}</span>
                <span
                  className={`font-mono text-[10px] uppercase px-1 py-0.5 rounded-[4px] shrink-0 ${
                    isActive ? 'bg-black/25 text-white' : 'bg-white/10 text-[#22d3ee]'
                  }`}
                >
                  .{ver.format}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Loading Progress & Remaining Overlay (Target: div:nth-of-type(4) inside viewport) */}
      {loadingState === 'loading' && (
        <div
          data-testid="product-3d-loading-overlay"
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0c0d10]/88 px-6"
        >
          <div className="w-full max-w-sm rounded-[16px] bg-[#121218]/96 border border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.75)] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-5 h-5 rounded-full border-2 border-white/15 border-t-[#fe1e34] animate-spin shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#fcfcfc] truncate">
                    {activeFileLabel || productName}
                  </p>
                  <p className="text-[11px] font-mono text-[#a6a3b5] truncate">
                    {loadProgress.stage}
                  </p>
                </div>
              </div>
              <span
                data-testid="product-3d-progress-percent"
                className="font-mono text-sm font-bold tabular-nums text-[#22d3ee] shrink-0"
              >
                {loadProgress.percent}%
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="3D model loading progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={loadProgress.percent}
              className="h-2.5 w-full rounded-full bg-[#09090d] border border-white/10 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#fe1e34] via-[#ff4b5c] to-[#22d3ee] transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(4, loadProgress.percent)}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#9b98a6] tabular-nums">
              <span className="truncate">{loadProgress.detail}</span>
              <span className="shrink-0 text-[#c9c7d1]">
                {Math.max(0, 100 - loadProgress.percent)}% left
              </span>
            </div>
          </div>
        </div>
      )}

      {loadNotice && (
        <div className="absolute top-14 left-4 z-20 max-w-md flex items-center gap-2.5 px-3 py-1.5 rounded-[8px] bg-[#16141a]/95 border border-amber-400/35 text-[11px] font-mono text-amber-200">
          <span className="truncate">{loadNotice}</span>
          <button
            type="button"
            onClick={() => setRetryCounter((c) => c + 1)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-amber-400/15 hover:bg-amber-400/25 text-amber-100 shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {webglUnavailable && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0c0d10] text-center p-6">
          <p className="font-display text-lg font-bold text-[#fcfcfc]">{productName}</p>
          <p className="text-xs text-[#9e9b9b] mt-1">
            WebGL 3D rendering is currently unavailable on this browser context.
          </p>
        </div>
      )}

      {/* Collapsible Unified Bottom Control Dock (Zero Viewport Occlusion, Zero backdrop-blur over WebGL) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(780px,calc(100%-24px))] flex flex-col items-center pointer-events-none">
        {/* Collapse / Expand Handle */}
        <button
          type="button"
          onClick={() => {
            soundFX.playHover();
            setDockCollapsed((prev) => !prev);
          }}
          aria-expanded={!dockCollapsed}
          className={`pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#121217]/95 border border-white/15 text-[11px] font-mono text-[#d4d2dc] hover:text-white transition-colors cursor-pointer ${
            dockCollapsed ? 'rounded-[10px] shadow-[0_10px_28px_rgba(0,0,0,0.55)]' : 'rounded-t-[10px] border-b-0'
          }`}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-[#fe1e34]" />
              <span>Show 3D Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5 text-[#9e9b9b]" />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full rounded-[14px] bg-[#111116]/96 border border-white/15 shadow-[0_18px_48px_rgba(0,0,0,0.65)] p-2.5 sm:p-3 space-y-2.5">
            {/* Visitor Camera Controls Only — Lighting, Exposure & Color are Admin-Curated */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="inline-flex items-center gap-1 px-2 text-[11px] font-mono text-[#9b98a6] shrink-0">
                  <Camera className="w-3.5 h-3.5 text-[#fe1e34]" />
                  <span className="hidden sm:inline">View</span>
                </span>
                {(Object.keys(CAMERA_PRESETS) as CameraAngleId[]).map((angleId) => {
                  const active = activeAngle === angleId;
                  return (
                    <button
                      key={angleId}
                      type="button"
                      onClick={() => handleSelectAngle(angleId)}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-[8px] text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#fe1e34]/20 border-[#fe1e34] text-white'
                          : 'bg-[#191920] border-white/10 text-[#c9c7d1] hover:border-white/30 hover:text-white'
                      }`}
                    >
                      {CAMERA_PRESETS[angleId].label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleAutoRotate}
                  aria-pressed={autoRotate}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    autoRotate
                      ? 'bg-white/14 border-[#22d3ee] text-[#22d3ee]'
                      : 'bg-white/[0.04] border-white/12 text-[#c9c7d1] hover:text-white'
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Spin</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetView}
                  aria-label="Reset 3D camera angle"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-xs font-medium bg-white/[0.04] border border-white/12 text-[#c9c7d1] hover:text-white hover:border-white/30 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
