"use client";

import React, { useEffect, useImperativeHandle, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { Box } from "lucide-react";
import { PropertyRecord } from "@/lib/schema/property";
import { cn } from "@/lib/utils";

export interface ArchitecturalModelHandle {
  resetCamera: () => void;
  zoomIn: () => void;
  exportObj: () => string | null;
}

interface ArchitecturalModel3DProps {
  property: PropertyRecord | null;
  wireframe: boolean;
  onToggleWireframe: () => void;
  modelRef: React.RefObject<ArchitecturalModelHandle | null>;
}

/**
 * Generates a crisp monochrome architectural massing model matching the Aura AI
 * reference aesthetic (charcoal walls, bright white window frames & eaves, clean plinth).
 * Silhouette adapts deterministically from the selected property's metadata.
 */
function buildArchitecturalGroup(property: PropertyRecord | null, wireframe: boolean): THREE.Group {
  const group = new THREE.Group();
  group.name = property ? property.id : "aura_default_home";

  const darkWallMat = new THREE.MeshStandardMaterial({
    color: 0x1e1d26,
    roughness: 0.62,
    metalness: 0.08,
    wireframe,
  });
  const midWallMat = new THREE.MeshStandardMaterial({
    color: 0x2d2b38,
    roughness: 0.68,
    metalness: 0.06,
    wireframe,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xf4f3f9,
    roughness: 0.4,
    metalness: 0.05,
    wireframe,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xe6e8f4,
    roughness: 0.18,
    metalness: 0.25,
    wireframe,
  });
  const edgeLineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });

  const addBlock = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    withEdges = true
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (withEdges && !wireframe) {
      const edges = new THREE.EdgesGeometry(geo);
      const line = new THREE.LineSegments(edges, edgeLineMat);
      line.position.set(x, y, z);
      group.add(line);
    }
    return mesh;
  };

  // Base plinth platform
  addBlock(6.2, 0.22, 4.6, 0, -0.11, 0, trimMat, false);

  const isPlot = property?.propertyType === "plot";
  const isTower =
    !isPlot &&
    (property?.propertyType === "apartment" ||
      property?.propertyType === "penthouse" ||
      (property?.totalFloors !== null && property?.totalFloors !== undefined && property.totalFloors > 5));

  if (isPlot) {
    // Crisp architectural residential site plot with boundary walls, road frontage, and buildable envelope
    const plotW = 4.6;
    const plotD = 3.4;
    const openSides = Math.min(Math.max(property?.openSides ?? 1, 1), 4);
    const floorsAllowed = Math.min(Math.max(property?.floorsAllowed ?? 3, 1), 5);

    // Site slab with plot grid lines
    addBlock(plotW, 0.16, plotD, 0, 0.08, 0, darkWallMat);
    const grid = new THREE.GridHelper(plotW - 0.3, 8, 0xffffff, 0x8b86a8);
    grid.position.y = 0.175;
    grid.scale.z = plotD / plotW;
    group.add(grid);

    // Perimeter boundary walls (leave open edges on road sides!)
    const wallH = 0.34;
    if (openSides < 4) addBlock(plotW, wallH, 0.08, 0, 0.16 + wallH / 2, -plotD / 2 + 0.04, midWallMat);
    if (openSides < 3) addBlock(0.08, wallH, plotD, -plotW / 2 + 0.04, 0.16 + wallH / 2, 0, midWallMat);
    if (openSides < 2) addBlock(0.08, wallH, plotD, plotW / 2 - 0.04, 0.16 + wallH / 2, 0, midWallMat);

    // Corner survey bollards
    const corners: Array<[number, number]> = [
      [-plotW / 2 + 0.08, -plotD / 2 + 0.08],
      [plotW / 2 - 0.08, -plotD / 2 + 0.08],
      [-plotW / 2 + 0.08, plotD / 2 - 0.08],
      [plotW / 2 - 0.08, plotD / 2 - 0.08],
    ];
    for (const [cx, cz] of corners) {
      addBlock(0.22, 0.56, 0.22, cx, 0.28, cz, trimMat, true);
    }

    // Road frontage strip along the primary open edge
    addBlock(plotW + 1.0, 0.05, 0.68, 0, 0.025, plotD / 2 + 0.45, midWallMat, false);

    // Translucent buildable FAR volume envelope scaled by floorsAllowed
    const envMat = new THREE.MeshStandardMaterial({
      color: 0x7c6ae6,
      transparent: true,
      opacity: wireframe ? 0.08 : 0.18,
      roughness: 0.35,
      wireframe,
    });
    const envH = floorsAllowed * 0.48;
    const envGeo = new THREE.BoxGeometry(plotW - 1.1, envH, plotD - 1.0);
    const envMesh = new THREE.Mesh(envGeo, envMat);
    envMesh.position.set(0, 0.16 + envH / 2, -0.05);
    group.add(envMesh);
    const envEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(envGeo),
      new THREE.LineBasicMaterial({ color: 0x5c46c9, transparent: true, opacity: 0.72 })
    );
    envEdges.position.copy(envMesh.position);
    group.add(envEdges);
  } else if (isTower) {
    // High-rise residential tower scaled by totalFloors & BHK
    const floorCount = Math.min(Math.max(property?.totalFloors ?? 14, 5), 26);
    const visualStories = Math.min(Math.max(Math.round(floorCount / 2.2), 4), 10);
    const storyH = 0.42;
    const width = 2.5 + Math.min((property?.bhk ?? 3) * 0.22, 1.0);
    const depth = 2.1;

    // Podium base
    addBlock(width + 1.1, 0.48, depth + 0.9, 0, 0.24, 0, darkWallMat);
    // Main tower shaft
    const towerH = visualStories * storyH;
    addBlock(width, towerH, depth, -0.25, 0.48 + towerH / 2, 0, darkWallMat);
    // Secondary wing
    const wingH = Math.max(visualStories - 2, 3) * storyH;
    addBlock(1.15, wingH, depth * 0.78, width / 2 + 0.25, 0.48 + wingH / 2, -0.15, midWallMat);

    // Repeating floor slabs & window mullions
    for (let i = 1; i <= visualStories; i++) {
      const y = 0.48 + i * storyH;
      addBlock(width + 0.16, 0.055, depth + 0.16, -0.25, y, 0, trimMat, false);
      // Front balcony glazing strip
      const winCount = 3 + (property?.bhk && property.bhk >= 4 ? 1 : 0);
      const span = width - 0.5;
      for (let w = 0; w < winCount; w++) {
        const wx = -0.25 - span / 2 + (w / Math.max(winCount - 1, 1)) * span;
        addBlock(0.32, storyH * 0.56, 0.06, wx, y - storyH * 0.48, depth / 2 + 0.02, glassMat, false);
        addBlock(0.32, storyH * 0.56, 0.06, wx, y - storyH * 0.48, -depth / 2 - 0.02, glassMat, false);
      }
    }

    // Penthouse crown
    if (property?.propertyType === "penthouse" || floorCount >= 18) {
      addBlock(width * 0.65, 0.44, depth * 0.62, -0.25, 0.48 + towerH + 0.22, 0, midWallMat);
      addBlock(width * 0.74, 0.07, depth * 0.72, -0.25, 0.48 + towerH + 0.46, 0, trimMat, false);
    }
  } else {
    // Classic monochrome architectural house / villa / builder floor (closest to mockup!)
    const stories = property?.propertyType === "builder_floor" ? Math.min(property.totalFloors ?? 3, 3) : 2;
    const baseW = 3.9 + Math.min((property?.bhk ?? 3) * 0.18, 0.9);
    const baseD = 2.6;
    const firstH = 1.15;

    // Ground floor main volume
    addBlock(baseW, firstH, baseD, 0, firstH / 2, -0.15, darkWallMat);

    // Wrap-around porch deck & columns
    addBlock(baseW + 0.95, 0.14, 1.05, 0, 0.07, baseD / 2 + 0.3, trimMat, false);
    addBlock(baseW + 0.98, 0.09, 1.1, 0, firstH + 0.02, baseD / 2 + 0.3, darkWallMat);
    const colPositions = [-baseW / 2 - 0.3, -baseW / 6, baseW / 6, baseW / 2 + 0.3];
    for (const cx of colPositions) {
      addBlock(0.11, firstH - 0.08, 0.11, cx, 0.14 + (firstH - 0.08) / 2, baseD / 2 + 0.72, trimMat, false);
    }

    // Porch entry steps
    addBlock(1.05, 0.08, 0.35, 0, 0.04, baseD / 2 + 0.96, trimMat, false);

    // Upper floor(s)
    const upperW = baseW * 0.86;
    const upperH = 0.98;
    for (let s = 1; s < stories; s++) {
      const yBase = firstH + 0.06 + (s - 1) * upperH;
      addBlock(upperW, upperH, baseD * 0.92, -0.1, yBase + upperH / 2, -0.18, midWallMat);
      addBlock(upperW + 0.28, 0.07, baseD * 0.98, -0.1, yBase + upperH, -0.18, trimMat, false);

      // Upper window grid
      const upperWins = Math.min(Math.max((property?.bhk ?? 3) + 1, 3), 5);
      for (let i = 0; i < upperWins; i++) {
        const wx = -0.1 - (upperW - 0.8) / 2 + (i / Math.max(upperWins - 1, 1)) * (upperW - 0.8);
        addBlock(0.46, 0.56, 0.08, wx, yBase + upperH * 0.5, (baseD * 0.92) / 2 - 0.16, glassMat, false);
      }
    }

    // Ground floor windows & front door
    for (const wx of [-1.45, -0.75, 0.75, 1.45]) {
      addBlock(0.48, 0.62, 0.08, wx, firstH * 0.52, baseD / 2 - 0.13, glassMat, false);
    }
    addBlock(0.54, 0.78, 0.09, 0, 0.46, baseD / 2 - 0.13, trimMat, false);

    // Pitched architectural gable roof + dormer
    const roofBaseY = firstH + 0.06 + (stories - 1) * upperH;
    const roofGeo = new THREE.ConeGeometry(baseW * 0.62, 1.05, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.scale(1.18, 1, 0.82);
    const roofMesh = new THREE.Mesh(roofGeo, darkWallMat);
    roofMesh.position.set(-0.1, roofBaseY + 0.52, -0.18);
    roofMesh.castShadow = true;
    group.add(roofMesh);
    if (!wireframe) {
      const roofEdges = new THREE.LineSegments(new THREE.EdgesGeometry(roofGeo), edgeLineMat);
      roofEdges.position.copy(roofMesh.position);
      group.add(roofEdges);
    }

    // Chimney accent
    addBlock(0.32, 0.85, 0.32, 0.65, roofBaseY + 0.72, -0.45, midWallMat);
  }

  return group;
}

export function ArchitecturalModel3D({
  property,
  wireframe,
  onToggleWireframe,
  modelRef,
}: ArchitecturalModel3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const autoRotateRef = useRef(true);
  const [autoRotate, setAutoRotate] = useState(true);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useImperativeHandle(modelRef, () => ({
    resetCamera: () => {
      if (cameraRef.current && controlsRef.current) {
        cameraRef.current.position.set(5.4, 3.6, 6.2);
        controlsRef.current.target.set(0, 1.35, 0);
        controlsRef.current.update();
      }
    },
    zoomIn: () => {
      if (cameraRef.current && controlsRef.current) {
        const dir = new THREE.Vector3()
          .subVectors(controlsRef.current.target, cameraRef.current.position)
          .normalize();
        const nextPos = cameraRef.current.position.clone().addScaledVector(dir, 1.15);
        if (nextPos.distanceTo(controlsRef.current.target) > 2.6) {
          cameraRef.current.position.copy(nextPos);
          controlsRef.current.update();
        }
      }
    },
    exportObj: () => {
      if (!modelGroupRef.current) return null;
      const exporter = new OBJExporter();
      return exporter.parse(modelGroupRef.current);
    },
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const width = Math.max(container.clientWidth, 240);
    const height = Math.max(container.clientHeight, 260);
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(5.4, 3.6, 6.2);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.target.set(0, 1.35, 0);
    controls.minDistance = 3.2;
    controls.maxDistance = 15;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 0.65;
    controls.update();
    controlsRef.current = controls;

    // Soft studio lighting matching the crisp white gallery backdrop
    const ambient = new THREE.AmbientLight(0xf6f5ff, 0.92);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(6, 10, 7);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd9d3ff, 0.65);
    rimLight.position.set(-6, 5, -5);
    scene.add(rimLight);

    const group = buildArchitecturalGroup(property, wireframe);
    scene.add(group);
    modelGroupRef.current = group;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(entry.contentRect.width, 160);
        const h = Math.max(entry.contentRect.height, 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, [property, wireframe]);

  return (
    <div className="relative h-full min-h-[280px] w-full overflow-hidden rounded-[20px] bg-gradient-to-b from-[#fafaff] via-[#f6f5fc] to-[#eeedf8]">
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Subtle architectural spec badge */}
      <div className="pointer-events-none absolute left-3 top-3 rounded-full border border-white/90 bg-white/78 px-2.5 py-1 text-[10.5px] font-medium text-[#524c6e] shadow-sm backdrop-blur-sm">
        {property
          ? `${property.bhk ? `${property.bhk} BHK · ` : ""}${property.propertyType.replace("_", " ")} massing`
          : "Conceptual Villa Preview"}
      </div>

      {/* Bottom-right floating 3D cube button matching mockup */}
      <div className="absolute bottom-3 right-3 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          className={cn(
            "rounded-xl border border-white/90 px-2 py-1.5 text-[10px] font-semibold shadow-sm backdrop-blur-md transition-colors",
            autoRotate
              ? "bg-white/90 text-[#1b1734]"
              : "bg-white/60 text-[#6c668a] hover:bg-white/85"
          )}
          title="Toggle auto-rotate"
        >
          {autoRotate ? "Orbit ON" : "Orbit OFF"}
        </button>
        <button
          type="button"
          onClick={onToggleWireframe}
          aria-label="Toggle wireframe mode"
          title="Toggle wireframe / solid 3D view"
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-xl border border-white/90 shadow-md backdrop-blur-md transition-all",
            wireframe
              ? "bg-[#1b1734] text-white"
              : "bg-white/90 text-[#5a48c4] hover:bg-white"
          )}
        >
          <Box className="h-4.5 w-4.5" />
        </button>
      </div>
    </div>
  );
}
