"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { TiffinFallbackSvg } from "./TiffinFallbackSvg";

interface TiffinCanvasProps {
  progress: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function createSteelTier(
  radius: number,
  height: number,
  steelMat: THREE.Material,
  innerMat: THREE.Material,
  bandColor: number | null,
): THREE.Group {
  const group = new THREE.Group();

  // Outer hollow wall
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.985, height, 48, 1, true),
    steelMat,
  );
  outer.castShadow = true;
  outer.receiveShadow = true;
  group.add(outer);

  // Inner wall lining
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(radius - 0.04, radius * 0.985 - 0.04, height - 0.04, 40, 1, true),
    innerMat,
  );
  inner.position.y = 0.02;
  group.add(inner);

  // Bottom disc
  const bottom = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.985, radius * 0.985, 0.05, 48),
    steelMat,
  );
  bottom.position.y = -height / 2 + 0.025;
  bottom.receiveShadow = true;
  group.add(bottom);

  // Rolled top lip
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.042, 14, 52),
    steelMat,
  );
  lip.rotation.x = Math.PI / 2;
  lip.position.y = height / 2;
  group.add(lip);

  // Subtle decorative coloured band
  if (bandColor !== null) {
    const bandMat = new THREE.MeshStandardMaterial({
      color: bandColor,
      metalness: 0.25,
      roughness: 0.42,
    });
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 0.008, radius + 0.008, 0.09, 48, 1, true),
      bandMat,
    );
    band.position.y = -height * 0.14;
    group.add(band);
  }

  return group;
}

function addBiryani(parent: THREE.Group, topY: number): void {
  const riceBaseMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    roughness: 0.85,
    metalness: 0.02,
  });
  const saffronMat = new THREE.MeshStandardMaterial({
    color: 0xf2b705,
    roughness: 0.72,
    metalness: 0.04,
  });
  const spicedRiceMat = new THREE.MeshStandardMaterial({
    color: 0xd97a16,
    roughness: 0.8,
  });
  const mintMat = new THREE.MeshStandardMaterial({
    color: 0x0f4d2e,
    roughness: 0.65,
  });
  const chilliMat = new THREE.MeshStandardMaterial({
    color: 0xc62828,
    roughness: 0.45,
  });
  const onionMat = new THREE.MeshStandardMaterial({
    color: 0x6b3f1d,
    roughness: 0.75,
  });

  // Base rice mound
  const mound = new THREE.Mesh(
    new THREE.SphereGeometry(0.92, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.52),
    riceBaseMat,
  );
  mound.scale.set(1, 0.34, 1);
  mound.position.y = topY - 0.14;
  parent.add(mound);

  // Decorative individual rice grains
  const grainGeo = new THREE.CapsuleGeometry(0.026, 0.07, 4, 6);
  for (let i = 0; i < 42; i++) {
    const angle = i * 2.39996;
    const r = 0.12 + Math.sqrt(i / 42) * 0.72;
    const h = Math.cos((r / 0.92) * Math.PI * 0.48) * 0.28;
    const mat = i % 5 === 0 ? saffronMat : i % 7 === 0 ? spicedRiceMat : riceBaseMat;
    const grain = new THREE.Mesh(grainGeo, mat);
    grain.position.set(Math.cos(angle) * r, topY - 0.12 + h, Math.sin(angle) * r);
    grain.rotation.set(Math.PI / 2 + (i % 3) * 0.15, angle * 0.7, (i % 4) * 0.25);
    parent.add(grain);
  }

  // Caramelized onion arcs
  const onionGeo = new THREE.TorusGeometry(0.11, 0.015, 6, 12, Math.PI * 1.1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const ring = new THREE.Mesh(onionGeo, onionMat);
    ring.position.set(Math.cos(a) * 0.36, topY + 0.1, Math.sin(a) * 0.36);
    ring.rotation.set(Math.PI / 2 - 0.25, 0.2, a);
    parent.add(ring);
  }

  // Mint leaves crown
  const leafGeo = new THREE.SphereGeometry(0.095, 10, 8);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, mintMat);
    leaf.scale.set(1.4, 0.25, 0.65);
    leaf.position.set(Math.cos(a) * 0.16, topY + 0.19, Math.sin(a) * 0.16);
    leaf.rotation.set(0.22, -a, 0.15);
    parent.add(leaf);
  }

  // Red chilli garnish slice
  const chilli = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.22, 6, 8), chilliMat);
  chilli.position.set(0.28, topY + 0.13, 0.12);
  chilli.rotation.set(0.1, 0.4, Math.PI / 2.2);
  parent.add(chilli);
}

function addDosa(parent: THREE.Group, topY: number, steelMat: THREE.Material): void {
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0x3b2a1c,
    roughness: 0.72,
    metalness: 0.08,
  });
  const basePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 0.92, 0.05, 40),
    plateMat,
  );
  basePlate.position.y = topY - 0.09;
  parent.add(basePlate);

  // Golden crispy rolled dosa
  const dosaMat = new THREE.MeshStandardMaterial({
    color: 0xd98f22,
    roughness: 0.58,
    metalness: 0.05,
  });
  const dosaInnerMat = new THREE.MeshStandardMaterial({
    color: 0xf2b705,
    roughness: 0.75,
  });
  const masalaMat = new THREE.MeshStandardMaterial({
    color: 0xf4c430,
    roughness: 0.85,
  });

  const dosaGroup = new THREE.Group();
  const roll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.15, 1.38, 28, 1, false),
    dosaMat,
  );
  roll.rotation.z = Math.PI / 2;
  roll.castShadow = true;
  dosaGroup.add(roll);

  // Roasted crisp bands on dosa
  const crispGeo = new THREE.TorusGeometry(0.185, 0.012, 8, 24);
  for (let i = -1; i <= 1; i++) {
    const band = new THREE.Mesh(crispGeo, new THREE.MeshStandardMaterial({ color: 0xa45c10, roughness: 0.72 }));
    band.position.x = i * 0.28;
    band.rotation.y = Math.PI / 2;
    const s = 1 - i * 0.08;
    band.scale.set(s, s, 1);
    dosaGroup.add(band);
  }

  // Potato masala peeking from the wider opening
  const masala = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), masalaMat);
  masala.position.set(-0.68, 0, 0);
  masala.scale.set(0.65, 0.9, 0.9);
  dosaGroup.add(masala);

  const rimEnd = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.02, 8, 24), dosaInnerMat);
  rimEnd.position.set(-0.68, 0, 0);
  rimEnd.rotation.y = Math.PI / 2;
  dosaGroup.add(rimEnd);

  dosaGroup.position.set(-0.02, topY + 0.14, -0.18);
  dosaGroup.rotation.set(0, 0.25, 0.04);
  parent.add(dosaGroup);

  // Three tiny chutney katoris
  const chutneys = [
    { x: -0.34, z: 0.34, color: 0xfffdf7 }, // Coconut
    { x: 0.06, z: 0.42, color: 0x2e7d32 },  // Mint
    { x: 0.44, z: 0.28, color: 0xc62828 },  // Tomato / spicy
  ];
  for (const c of chutneys) {
    const katori = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.13, 0.18, 22),
      steelMat,
    );
    katori.position.set(c.x, topY + 0.02, c.z);
    parent.add(katori);

    const fill = new THREE.Mesh(
      new THREE.CylinderGeometry(0.148, 0.148, 0.04, 20),
      new THREE.MeshStandardMaterial({ color: c.color, roughness: 0.48 }),
    );
    fill.position.set(c.x, topY + 0.1, c.z);
    parent.add(fill);
  }
}

function addRasmalai(parent: THREE.Group, topY: number): void {
  // Glossy saffron milk pool
  const milkMat = new THREE.MeshStandardMaterial({
    color: 0xfbe6a0,
    roughness: 0.22,
    metalness: 0.06,
  });
  const milk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 0.92, 0.09, 44),
    milkMat,
  );
  milk.position.y = topY - 0.03;
  parent.add(milk);

  // Soft creamy rasmalai discs
  const discMat = new THREE.MeshStandardMaterial({
    color: 0xfffdf7,
    roughness: 0.52,
    metalness: 0.02,
  });
  const pistachioMat = new THREE.MeshStandardMaterial({
    color: 0x0f4d2e,
    roughness: 0.65,
  });
  const saffronStrandMat = new THREE.MeshStandardMaterial({
    color: 0xc62828,
    roughness: 0.45,
  });
  const goldPetalMat = new THREE.MeshStandardMaterial({
    color: 0xf2b705,
    roughness: 0.5,
  });

  const discs = [
    { x: -0.32, z: -0.14, r: 0.26 },
    { x: 0.30, z: -0.22, r: 0.24 },
    { x: 0.02, z: 0.29, r: 0.27 },
  ];

  for (const d of discs) {
    const disc = new THREE.Mesh(new THREE.SphereGeometry(d.r, 24, 14), discMat);
    disc.scale.set(1, 0.38, 1);
    disc.position.set(d.x, topY + 0.04, d.z);
    parent.add(disc);

    // Crushed pistachio flecks
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + d.x * 4;
      const fleck = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.018, 0.03), pistachioMat);
      fleck.position.set(d.x + Math.cos(a) * 0.08, topY + 0.13, d.z + Math.sin(a) * 0.08);
      fleck.rotation.y = a;
      parent.add(fleck);
    }

    // Saffron thread
    const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.09, 3, 5), saffronStrandMat);
    strand.position.set(d.x - 0.03, topY + 0.135, d.z + 0.02);
    strand.rotation.set(Math.PI / 2, 0.4, d.x);
    parent.add(strand);
  }

  // Saffron petals floating on milk
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), goldPetalMat);
    petal.scale.set(1.3, 0.28, 0.7);
    petal.position.set(Math.cos(a) * 0.62, topY + 0.02, Math.sin(a) * 0.62);
    parent.add(petal);
  }
}

export function TiffinCanvas({ progress }: TiffinCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(progress);
  const [webglFailed, setWebglFailed] = useState(false);

  progressRef.current = progress;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    camera.position.set(0.45, 2.55, 7.6);
    camera.lookAt(0, 0.45, 0);

    // Warm culinary studio lighting
    const hemi = new THREE.HemisphereLight(0xfffdf7, 0x264435, 1.35);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff7e2, 2.6);
    key.position.set(4.5, 6.5, 5.2);
    key.castShadow = true;
    key.shadow.mapSize.width = 512;
    key.shadow.mapSize.height = 512;
    scene.add(key);

    const goldRim = new THREE.DirectionalLight(0xf2b705, 1.25);
    goldRim.position.set(-4.5, 3.2, -3.5);
    scene.add(goldRim);

    const steelFill = new THREE.DirectionalLight(0xc9ced3, 1.15);
    steelFill.position.set(-3.2, 2.0, 4.0);
    scene.add(steelFill);

    // Ground glow shadow disc
    const groundShadow = new THREE.Mesh(
      new THREE.CircleGeometry(1.75, 48),
      new THREE.MeshBasicMaterial({
        color: 0x0f4d2e,
        transparent: true,
        opacity: 0.14,
      }),
    );
    groundShadow.rotation.x = -Math.PI / 2;
    groundShadow.position.y = -1.42;
    scene.add(groundShadow);

    // Shared stainless steel materials
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xc9ced3,
      metalness: 0.86,
      roughness: 0.24,
      side: THREE.DoubleSide,
    });
    const steelDarkMat = new THREE.MeshStandardMaterial({
      color: 0x8e97a0,
      metalness: 0.82,
      roughness: 0.34,
    });
    const innerMat = new THREE.MeshStandardMaterial({
      color: 0x737b84,
      metalness: 0.72,
      roughness: 0.42,
      side: THREE.DoubleSide,
    });

    const root = new THREE.Group();
    scene.add(root);

    // Vertical carrier frame & latches
    const frameGroup = new THREE.Group();
    const strutGeo = new THREE.BoxGeometry(0.11, 2.86, 0.16);
    const leftStrut = new THREE.Mesh(strutGeo, steelDarkMat);
    leftStrut.position.set(-1.14, 0.08, 0);
    frameGroup.add(leftStrut);

    const rightStrut = new THREE.Mesh(strutGeo, steelDarkMat);
    rightStrut.position.set(1.14, 0.08, 0);
    frameGroup.add(rightStrut);

    const baseBar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.09, 0.22), steelDarkMat);
    baseBar.position.set(0, -1.32, 0);
    frameGroup.add(baseBar);

    const bailArch = new THREE.Mesh(
      new THREE.TorusGeometry(1.14, 0.06, 12, 48, Math.PI),
      steelDarkMat,
    );
    bailArch.position.set(0, 1.48, 0);
    frameGroup.add(bailArch);

    // Deep-green grip with gold inlay on bail handle
    const grip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.56, 20),
      new THREE.MeshStandardMaterial({ color: 0x0f4d2e, roughness: 0.42 }),
    );
    grip.rotation.z = Math.PI / 2;
    grip.position.set(0, 2.62, 0);
    frameGroup.add(grip);

    const gripRingL = new THREE.Mesh(
      new THREE.TorusGeometry(0.088, 0.015, 8, 20),
      new THREE.MeshStandardMaterial({ color: 0xf2b705, metalness: 0.7, roughness: 0.28 }),
    );
    gripRingL.rotation.y = Math.PI / 2;
    gripRingL.position.set(-0.22, 2.62, 0);
    frameGroup.add(gripRingL);

    const gripRingR = gripRingL.clone();
    gripRingR.position.x = 0.22;
    frameGroup.add(gripRingR);

    root.add(frameGroup);

    // 3 stacked food tiers
    const tierHeight = 0.84;

    const tier3 = createSteelTier(1.0, tierHeight, steelMat, innerMat, 0xf2b705);
    tier3.position.y = -0.86;
    addRasmalai(tier3, tierHeight / 2 - 0.1);
    root.add(tier3);

    const tier2 = createSteelTier(1.0, tierHeight, steelMat, innerMat, 0xc62828);
    tier2.position.y = 0.0;
    addDosa(tier2, tierHeight / 2 - 0.14, steelMat);
    root.add(tier2);

    const tier1 = createSteelTier(1.0, tierHeight, steelMat, innerMat, 0x0f4d2e);
    tier1.position.y = 0.86;
    addBiryani(tier1, tierHeight / 2 - 0.08);
    root.add(tier1);

    // Top domed lid
    const lid = new THREE.Group();
    const lidDisc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.02, 1.04, 0.15, 48),
      steelMat,
    );
    lidDisc.castShadow = true;
    lid.add(lidDisc);

    const lidDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.01, 40, 18, 0, Math.PI * 2, 0, Math.PI * 0.34),
      steelMat,
    );
    lidDome.scale.set(1, 0.34, 1);
    lidDome.position.y = 0.02;
    lid.add(lidDome);

    const knobStem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.14, 16), steelDarkMat);
    knobStem.position.y = 0.38;
    lid.add(knobStem);

    const knobTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 18, 12),
      new THREE.MeshStandardMaterial({ color: 0xf2b705, metalness: 0.72, roughness: 0.25 }),
    );
    knobTop.scale.set(1, 0.65, 1);
    knobTop.position.y = 0.46;
    lid.add(knobTop);

    lid.position.y = 1.36;
    root.add(lid);

    // Rising steam particles
    const steamGroup = new THREE.Group();
    const steamGeo = new THREE.SphereGeometry(0.14, 12, 10);
    const steamParticles: Array<{
      mesh: THREE.Mesh;
      mat: THREE.MeshBasicMaterial;
      phase: number;
      baseX: number;
      baseZ: number;
      speed: number;
      tier: number;
    }> = [];

    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 4 === 0 ? 0xffeeb3 : 0xfffdf7,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(steamGeo, mat);
      const p = {
        mesh,
        mat,
        phase: (i / 14) * Math.PI * 2,
        baseX: (Math.sin(i * 1.9) * 0.52),
        baseZ: (Math.cos(i * 2.3) * 0.42),
        speed: 0.55 + (i % 4) * 0.12,
        tier: i % 3,
      };
      steamGroup.add(mesh);
      steamParticles.push(p);
    }
    root.add(steamGroup);

    const resize = () => {
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      const isNarrow = w < 420;
      camera.position.z = isNarrow ? 8.8 : 7.6;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    let smoothedProgress = progressRef.current;
    let frameId = 0;
    const clock = new THREE.Clock();

    const applyPose = (p: number, elapsed: number) => {
      const frameOut = smoothstep(0.1, 0.28, p);
      const lidOpen = smoothstep(0.12, 0.36, p);
      const tier1Open = smoothstep(0.35, 0.62, p);
      const tier2Open = smoothstep(0.58, 0.86, p);

      // Gentle carrier angle showing off the food inside each opened tier
      const baseRotY = prefersReduced ? -0.35 : elapsed * 0.18 + p * 1.4;
      root.rotation.y = lerp(baseRotY, 0.18 + p * 0.9, frameOut * 0.6);
      root.rotation.x = lerp(0.16, 0.34, lidOpen);
      root.position.y = prefersReduced ? -0.25 : -0.25 + Math.sin(elapsed * 1.2) * 0.04;

      // Carrier bail frame slides gently back & down so tiers can fan out cleanly
      frameGroup.position.z = -frameOut * 0.72;
      frameGroup.position.y = -frameOut * 0.18;
      frameGroup.rotation.x = -frameOut * 0.2;

      // Lid lifts & tilts away
      lid.position.y = lerp(1.36, 2.75, lidOpen);
      lid.position.x = lerp(0, 0.78, lidOpen);
      lid.rotation.z = lerp(0, -0.48, lidOpen);

      // Tier 1 (Biryani) lifts up & left
      tier1.position.y = lerp(0.86, 1.88, tier1Open);
      tier1.position.x = lerp(0, -0.58, tier1Open);
      tier1.rotation.z = lerp(0, 0.06, tier1Open);

      // Tier 2 (Dosa) lifts up & right
      tier2.position.y = lerp(0.0, 0.56, tier2Open);
      tier2.position.x = lerp(0, 0.52, tier2Open);
      tier2.rotation.z = lerp(0, -0.05, tier2Open);

      // Tier 3 (Rasmalai) stays grounded and centres gently
      tier3.position.y = lerp(-0.86, -0.92, tier2Open);
      tier3.position.x = lerp(0, -0.08, tier2Open);

      // Steam rises from opened tiers
      for (const s of steamParticles) {
        const active =
          s.tier === 0 ? lidOpen : s.tier === 1 ? tier1Open : tier2Open;
        if (prefersReduced) {
          s.mat.opacity = active * 0.28;
          const origin = s.tier === 0 ? tier1 : s.tier === 1 ? tier2 : tier3;
          s.mesh.position.set(
            origin.position.x + s.baseX * 0.65,
            origin.position.y + 0.55 + (s.phase / (Math.PI * 2)) * 0.5,
            origin.position.z + s.baseZ * 0.6,
          );
          s.mesh.scale.setScalar(0.85);
          continue;
        }
        const cycle = (elapsed * s.speed + s.phase) % 1;
        const origin = s.tier === 0 ? tier1 : s.tier === 1 ? tier2 : tier3;
        s.mesh.position.set(
          origin.position.x + s.baseX * (0.6 + cycle * 0.45) + Math.sin(elapsed * 1.4 + s.phase) * 0.08,
          origin.position.y + 0.35 + cycle * 1.15,
          origin.position.z + s.baseZ * 0.6,
        );
        const scale = 0.5 + cycle * 1.2;
        s.mesh.scale.setScalar(scale);
        s.mat.opacity = active * Math.sin(cycle * Math.PI) * 0.44;
      }

      renderer.render(scene, camera);
    };

    const tick = () => {
      if (prefersReduced) {
        smoothedProgress = progressRef.current;
        applyPose(smoothedProgress, 0);
        return;
      }
      smoothedProgress += (progressRef.current - smoothedProgress) * 0.1;
      applyPose(smoothedProgress, clock.getElapsedTime());
      frameId = window.requestAnimationFrame(tick);
    };

    if (prefersReduced) {
      applyPose(progressRef.current, 0);
    } else {
      frameId = window.requestAnimationFrame(tick);
    }

    const onReducedScroll = () => {
      if (prefersReduced) {
        applyPose(progressRef.current, 0);
      }
    };
    window.addEventListener("scroll", onReducedScroll, { passive: true });

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("scroll", onReducedScroll);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglFailed) {
    return <TiffinFallbackSvg progress={progress} />;
  }

  return (
    <div
      ref={containerRef}
      className="tiffin-canvas-host"
      role="img"
      aria-label="Interactive 3D steel tiffin carrier opening as you scroll to reveal biryani, dosa, and rasmalai"
    />
  );
}
