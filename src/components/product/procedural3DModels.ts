import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { ProceduralModelPreset } from '../../types.ts';

/**
 * Generates a tileable grayscale brushed-metal micro-relief bump CanvasTexture.
 */
export function createBrushedBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 1) {
      const shade = 112 + Math.floor(Math.sin(y * 1.7) * 14 + ((y * 37) % 19));
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(0, y, 256, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

/**
 * Generates a soft radial studio contact shadow disc texture.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0,0,0,0.72)');
    grad.addColorStop(0.52, 'rgba(0,0,0,0.34)');
    grad.addColorStop(0.85, 'rgba(0,0,0,0.08)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds composite 3–12 part studio-grade procedural 3D showcase models
 * with varied PBR roughness/metalness, beveled ExtrudeGeometry, LatheGeometry,
 * and TubeGeometry, pivoted at bottom-center.
 */
export function buildProceduralShowcaseModel(
  preset: ProceduralModelPreset,
  bumpMap: THREE.Texture
): THREE.Group {
  const group = new THREE.Group();
  group.name = `StudioShowcase_${preset}`;

  const primaryShellMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#23262e'),
    metalness: 0.72,
    roughness: 0.24,
    clearcoat: 0.55,
    clearcoatRoughness: 0.16,
    bumpMap,
    bumpScale: 0.008,
  });

  const matteArmorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3b3f4a'),
    metalness: 0.18,
    roughness: 0.72,
  });

  const accentMetalMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#d92638'),
    metalness: 0.84,
    roughness: 0.2,
    clearcoat: 0.8,
  });

  const titaniumTrimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#cfd5df'),
    metalness: 0.92,
    roughness: 0.18,
    bumpMap,
    bumpScale: 0.006,
  });

  const visorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0c1724'),
    metalness: 0.9,
    roughness: 0.08,
    clearcoat: 1.0,
    emissive: new THREE.Color('#13394a'),
    emissiveIntensity: 0.35,
  });

  if (preset === 'chrono-core') {
    // 1. Turned titanium outer case (LatheGeometry)
    const casePts = [
      new THREE.Vector2(0.75, 0.0),
      new THREE.Vector2(0.96, 0.06),
      new THREE.Vector2(1.04, 0.22),
      new THREE.Vector2(1.04, 0.54),
      new THREE.Vector2(0.94, 0.66),
      new THREE.Vector2(0.76, 0.66),
      new THREE.Vector2(0.72, 0.54),
      new THREE.Vector2(0.72, 0.12),
    ];
    const outerCase = new THREE.Mesh(new THREE.LatheGeometry(casePts, 48), titaniumTrimMat);
    outerCase.position.y = 0.22;
    group.add(outerCase);

    // 2. Matte recessed dial plate
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.14, 48), matteArmorMat);
    dial.position.y = 0.44;
    group.add(dial);

    // 3. Beveled sculptural tourbillon bridge (ExtrudeGeometry)
    const bridgeShape = new THREE.Shape();
    bridgeShape.moveTo(-0.78, -0.09);
    bridgeShape.lineTo(-0.24, -0.14);
    bridgeShape.lineTo(0.24, -0.14);
    bridgeShape.lineTo(0.78, -0.09);
    bridgeShape.lineTo(0.78, 0.09);
    bridgeShape.lineTo(0.24, 0.14);
    bridgeShape.lineTo(-0.24, 0.14);
    bridgeShape.lineTo(-0.78, 0.09);
    bridgeShape.closePath();
    const bridgeGeo = new THREE.ExtrudeGeometry(bridgeShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 3,
    });
    bridgeGeo.rotateX(-Math.PI / 2);
    const bridge = new THREE.Mesh(bridgeGeo, primaryShellMat);
    bridge.position.y = 0.64;
    group.add(bridge);

    // 4. Inner suspended balance ring
    const balanceRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.048, 20, 48),
      accentMetalMat
    );
    balanceRing.rotation.x = Math.PI / 2;
    balanceRing.position.y = 0.58;
    group.add(balanceRing);

    // 5. Central jewel pinion hub
    const centerHub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.28, 32), accentMetalMat);
    centerHub.position.y = 0.62;
    group.add(centerHub);

    // 6. Sculpted crown & knurled stem on right flank
    const crownStem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.26, 24), titaniumTrimMat);
    crownStem.rotation.z = Math.PI / 2;
    crownStem.position.set(1.12, 0.55, 0);
    group.add(crownStem);

    // 7. Twin curved lug conduits (TubeGeometry)
    [-1, 1].forEach((side) => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.46, 0.44, side * 0.96),
        new THREE.Vector3(-0.34, 0.22, side * 1.18),
        new THREE.Vector3(0.34, 0.22, side * 1.18),
        new THREE.Vector3(0.46, 0.44, side * 0.96),
      ]);
      const lug = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.075, 12, false), primaryShellMat);
      group.add(lug);
    });

    // 8. Pedestal display ring
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.22, 40), matteArmorMat);
    stand.position.y = 0.11;
    group.add(stand);

    // Tilt for dramatic display angle
    group.rotation.x = 0.28;
  } else if (preset === 'sentinel-bust') {
    // 1. Keyed collector plinth (LatheGeometry)
    const plinthPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.76, 0.0),
      new THREE.Vector2(0.72, 0.14),
      new THREE.Vector2(0.58, 0.22),
      new THREE.Vector2(0.54, 0.34),
      new THREE.Vector2(0.42, 0.42),
      new THREE.Vector2(0.0, 0.42),
    ];
    const plinth = new THREE.Mesh(new THREE.LatheGeometry(plinthPts, 40), matteArmorMat);
    group.add(plinth);

    // 2. Sculpted armored chest & collar
    const torsoPts = [
      new THREE.Vector2(0.36, 0.40),
      new THREE.Vector2(0.68, 0.54),
      new THREE.Vector2(0.78, 0.84),
      new THREE.Vector2(0.52, 1.04),
      new THREE.Vector2(0.28, 1.14),
      new THREE.Vector2(0.22, 1.32),
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 28), primaryShellMat);
    torso.scale.set(1.12, 1, 0.76);
    group.add(torso);

    // 3. Asymmetric shoulder pauldrons
    [-1, 1].forEach((side) => {
      const pauldron = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.55),
        titaniumTrimMat
      );
      pauldron.position.set(side * 0.64, 0.86, 0.02);
      pauldron.rotation.z = -side * 0.48;
      pauldron.scale.set(1.1, 0.9, 1.15);
      group.add(pauldron);
    });

    // 4. Sculpted angular head cranium
    const cranium = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 2), primaryShellMat);
    cranium.position.set(0, 1.62, 0.02);
    cranium.scale.set(0.86, 1.08, 0.98);
    group.add(cranium);

    // 5. Recessed faceplate mask
    const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.22, 0.46, 8), visorMat);
    mask.position.set(0, 1.56, 0.22);
    mask.rotation.y = Math.PI / 8;
    group.add(mask);

    // 6. Central crimson brow crest (ExtrudeGeometry)
    const crestShape = new THREE.Shape();
    crestShape.moveTo(0, 0);
    crestShape.lineTo(0.42, 0.16);
    crestShape.lineTo(0.26, 0.44);
    crestShape.lineTo(-0.34, 0.26);
    crestShape.lineTo(-0.42, -0.02);
    crestShape.closePath();
    const crestGeo = new THREE.ExtrudeGeometry(crestShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelSize: 0.02,
      bevelThickness: 0.02,
      bevelSegments: 2,
    });
    crestGeo.center();
    const crest = new THREE.Mesh(crestGeo, accentMetalMat);
    crest.rotation.y = Math.PI / 2;
    crest.position.set(0, 2.02, 0.04);
    group.add(crest);

    // 7. Neck cable conduits (TubeGeometry)
    [-1, 1].forEach((side) => {
      const cableCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.22, 1.38, 0.08),
        new THREE.Vector3(side * 0.34, 1.16, 0.22),
        new THREE.Vector3(side * 0.28, 0.94, 0.32),
      ]);
      const cable = new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 16, 0.045, 10, false), titaniumTrimMat);
      group.add(cable);
    });
  } else {
    // 'mecha-helm' — Valkyrie MK-IV Tactical Helmet (9 distinct composite parts)
    // 1. Main cranial dome shell
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.84, 36, 28), primaryShellMat);
    dome.position.set(0, 1.06, -0.04);
    dome.scale.set(0.94, 1.02, 1.12);
    group.add(dome);

    // 2. Sculpted jaw & mandible guard (ExtrudeGeometry with bevels)
    const jawShape = new THREE.Shape();
    jawShape.moveTo(-0.56, -0.28);
    jawShape.lineTo(-0.34, -0.54);
    jawShape.lineTo(0.34, -0.54);
    jawShape.lineTo(0.56, -0.28);
    jawShape.lineTo(0.46, 0.14);
    jawShape.lineTo(-0.46, 0.14);
    jawShape.closePath();
    const jawGeo = new THREE.ExtrudeGeometry(jawShape, {
      depth: 0.52,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 3,
    });
    jawGeo.center();
    const jaw = new THREE.Mesh(jawGeo, matteArmorMat);
    jaw.position.set(0, 0.64, 0.56);
    jaw.rotation.x = 0.14;
    group.add(jaw);

    // 3. Swept panoramic optical visor
    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.72, 0.38, 32, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
      visorMat
    );
    visor.position.set(0, 1.02, 0.16);
    visor.rotation.x = 0.08;
    group.add(visor);

    // 4. Center dorsal spine fin
    const finShape = new THREE.Shape();
    finShape.moveTo(-0.82, 0);
    finShape.lineTo(-0.28, 0.34);
    finShape.lineTo(0.68, 0.28);
    finShape.lineTo(0.84, 0.06);
    finShape.lineTo(0.62, -0.06);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 3,
    });
    finGeo.center();
    const fin = new THREE.Mesh(finGeo, accentMetalMat);
    fin.rotation.y = Math.PI / 2;
    fin.position.set(0, 1.92, -0.08);
    group.add(fin);

    // 5 & 6. Twin rotary ear gyro pods + comms antennae
    [-1, 1].forEach((side) => {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.24, 32), titaniumTrimMat);
      pod.rotation.z = Math.PI / 2;
      pod.position.set(side * 0.82, 0.96, -0.02);
      group.add(pod);

      const podCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.28, 24), accentMetalMat);
      podCap.rotation.z = Math.PI / 2;
      podCap.position.set(side * 0.86, 0.96, -0.02);
      group.add(podCap);

      // Swept ear-to-jaw reinforcement rail (TubeGeometry)
      const railCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.82, 0.96, 0.06),
        new THREE.Vector3(side * 0.72, 0.72, 0.42),
        new THREE.Vector3(side * 0.46, 0.56, 0.76),
      ]);
      const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 20, 0.052, 12, false), titaniumTrimMat);
      group.add(rail);
    });

    // 7. Chin respirator vent grille
    const chinVent = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.16), titaniumTrimMat);
    chinVent.position.set(0, 0.52, 0.86);
    group.add(chinVent);

    // 8. Display collar neck base (LatheGeometry)
    const collarPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.76, 0.0),
      new THREE.Vector2(0.72, 0.14),
      new THREE.Vector2(0.56, 0.28),
      new THREE.Vector2(0.52, 0.46),
      new THREE.Vector2(0.0, 0.46),
    ];
    const collar = new THREE.Mesh(new THREE.LatheGeometry(collarPts, 36), matteArmorMat);
    group.add(collar);
  }

  // Enable shadow flags and normalize bottom-center pivot
  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.originalMaterial = m.material;
    }
  });

  normalizeModelGroup(group, 2.25);
  return group;
}

/**
 * Centers any loaded or procedural 3D object on X/Z, scales max dimension to `targetSize`,
 * and seats its bottom bounding face flush on y = 0.02.
 */
export function normalizeModelGroup(root: THREE.Object3D, targetSize = 2.25): void {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return;

  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > 0.0001) {
    const scale = targetSize / maxDim;
    root.scale.multiplyScalar(scale);
  }

  root.updateMatrixWorld(true);
  const scaledBox = new THREE.Box3().setFromObject(root);
  const center = scaledBox.getCenter(new THREE.Vector3());
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= scaledBox.min.y - 0.02;
  root.updateMatrixWorld(true);
}

/**
 * Exports a procedural showcase model directly to a downloadable binary .glb Blob
 * so demo products also provide a genuine 3D file download!
 */
export async function exportProceduralPresetToGlbBlob(
  preset: ProceduralModelPreset
): Promise<Blob> {
  const bump = createBrushedBumpTexture();
  const group = buildProceduralShowcaseModel(preset, bump);
  const exporter = new GLTFExporter();
  return new Promise<Blob>((resolve, reject) => {
    exporter.parse(
      group,
      (result) => {
        bump.dispose();
        if (result instanceof ArrayBuffer) {
          resolve(new Blob([result], { type: 'model/gltf-binary' }));
        } else {
          resolve(new Blob([JSON.stringify(result)], { type: 'model/gltf+json' }));
        }
      },
      (error) => {
        bump.dispose();
        reject(error);
      },
      { binary: true }
    );
  });
}
