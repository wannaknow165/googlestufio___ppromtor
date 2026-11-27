import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { NodeKind, NodeStatus, WorkflowEdge, WorkflowNode } from '../types/workspace.ts';

// Pre-allocated math helpers outside render loop (zero GC churn)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _mouse = new THREE.Vector2();

const STATUS_COLORS: Record<NodeStatus, number> = {
  idle: 0x475569,
  pending: 0x64748b,
  queued: 0x38bdf8,
  running: 0x10b981,
  verifying: 0xa78bfa,
  completed: 0x34d399,
  failed: 0xf43f5e,
  paused: 0xf59e0b,
  rolled_back: 0xf97316,
};

const EDGE_COLORS: Record<WorkflowEdge['kind'], number> = {
  control: 0x38bdf8,
  data: 0x10b981,
  dependency: 0x64748b,
  security: 0xf59e0b,
  verification: 0xa78bfa,
};

interface NodeVisual {
  id: string;
  data: WorkflowNode;
  group: THREE.Group;
  ringMesh: THREE.Mesh;
  coreMesh: THREE.Mesh;
  rotorGroup?: THREE.Group;
  labelSprite: THREE.Sprite;
  labelMat: THREE.SpriteMaterial;
  hitbox: THREE.Mesh;
  targetScale: number;
  pulseEnergy: number;
  baseY: number;
}

interface EdgeVisual {
  id: string;
  data: WorkflowEdge;
  curve: THREE.CatmullRomCurve3;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

interface DataPacket {
  mesh: THREE.Mesh;
  curve: THREE.CatmullRomCurve3;
  t: number;
  speed: number;
  targetNodeId: string;
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class WorkflowScene {
  private container: HTMLElement;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private clock = new THREE.Clock();

  private nodeMap = new Map<string, NodeVisual>();
  private edgeMap = new Map<string, EdgeVisual>();
  private packets: DataPacket[] = [];
  private hitboxes: THREE.Mesh[] = [];

  private selectedNodeId: string | null = null;
  private hoveredNodeId: string | null = null;
  private showLabels = true;
  private frameId = 0;
  private disposed = false;
  private lastHoverCast = 0;

  // Smooth camera transition targets (cancelled immediately on user OrbitControls start)
  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;

  // Shared procedural resources
  private packetGeo = new THREE.SphereGeometry(0.14, 12, 12);
  private envTexture: THREE.Texture;
  private floorGridTex: THREE.CanvasTexture;
  private onSelectCallback: (nodeId: string | null) => void;

  constructor(container: HTMLElement, onSelect: (nodeId: string | null) => void) {
    this.container = container;
    this.onSelectCallback = onSelect;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    this.renderer.setSize(width, height);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090d11);
    this.scene.fog = new THREE.FogExp2(0x090d11, 0.017);

    // Studio RoomEnvironment reflection map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 200);
    this.camera.position.set(13, 10.5, 16);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 45;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.target.set(0, 0.8, 0);

    // Cancel scripted camera transition immediately when user interacts
    this.controls.addEventListener('start', () => {
      this.camGoalPos = null;
      this.camGoalTarget = null;
    });

    this.setupLighting();
    this.floorGridTex = this.createFloorEnvironment();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.tick();
  }

  private setupLighting() {
    // Warm key directional light
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(12, 18, 10);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 50;
    const d = 18;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    // Cool hemisphere sky/ground fill
    const hemi = new THREE.HemisphereLight(0x7dd3fc, 0x0f172a, 0.85);
    this.scene.add(hemi);

    // Emerald rim backlight for architectural depth
    const rim = new THREE.DirectionalLight(0x34d399, 1.1);
    rim.position.set(-14, 9, -12);
    this.scene.add(rim);
  }

  private createFloorEnvironment(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#0c1117';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(52, 211, 153, 0.08)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let i = 0; i <= 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 512, 512);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(16, 16);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();

    const floorGeo = new THREE.PlaneGeometry(90, 90);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.88,
      metalness: 0.15,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.02;
    floor.receiveShadow = !this.isSoftwareGl;
    this.scene.add(floor);

    return tex;
  }

  private makeLabelTexture(title: string, subtitle: string, status: NodeStatus): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 144;
    const ctx = canvas.getContext('2d')!;

    ctx.clearRect(0, 0, 512, 144);
    ctx.fillStyle = 'rgba(13, 19, 27, 0.92)';
    ctx.strokeStyle = '#' + STATUS_COLORS[status].toString(16).padStart(6, '0');
    ctx.lineWidth = 4;

    const r = 18;
    ctx.beginPath();
    ctx.moveTo(r, 8);
    ctx.lineTo(504 - r, 8);
    ctx.quadraticCurveTo(504, 8, 504, 8 + r);
    ctx.lineTo(504, 136 - r);
    ctx.quadraticCurveTo(504, 136, 504 - r, 136);
    ctx.lineTo(r, 136);
    ctx.quadraticCurveTo(8, 136, 8, 136 - r);
    ctx.lineTo(8, 8 + r);
    ctx.quadraticCurveTo(8, 8, r, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Status accent bar on left
    ctx.fillStyle = '#' + STATUS_COLORS[status].toString(16).padStart(6, '0');
    ctx.fillRect(22, 28, 10, 88);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 28px Inter, Heebo, sans-serif';
    ctx.textBaseline = 'middle';
    const clippedTitle = title.length > 26 ? title.slice(0, 25) + '…' : title;
    ctx.fillText(clippedTitle, 46, 54);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 20px JetBrains Mono, monospace';
    ctx.fillText(subtitle.toUpperCase(), 46, 98);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  // Composite 3-8 part procedural assembly per node kind (never bare single primitive)
  private createCompositeNode(node: WorkflowNode): NodeVisual {
    const group = new THREE.Group();
    group.position.set(node.position.x, node.position.y, node.position.z);

    const statusColor = STATUS_COLORS[node.status];
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x161f2c,
      roughness: 0.78,
      metalness: 0.25,
    });
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.22,
      metalness: 0.88,
    });
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: statusColor,
      emissive: statusColor,
      emissiveIntensity: node.status === 'running' ? 0.65 : 0.22,
      roughness: 0.24,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: statusColor,
      emissive: statusColor,
      emissiveIntensity: node.status === 'running' ? 1.1 : 0.35,
      roughness: 0.2,
      metalness: 0.85,
    });

    // 1. Contact shadow grounding disc (prevents floating appearance)
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.15, 24),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.01 - node.position.y;
    group.add(shadowDisc);

    // 2. Stepped hexagonal plinth (grounded bottom-center)
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.04, 0.28, 6), baseMat);
    plinth.position.y = 0.14;
    plinth.castShadow = !this.isSoftwareGl;
    plinth.receiveShadow = !this.isSoftwareGl;
    group.add(plinth);

    // 3. Machined metallic collar
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.76, 0.14, 16), collarMat);
    collar.position.y = 0.35;
    collar.castShadow = !this.isSoftwareGl;
    group.add(collar);

    // 4. Status telemetry torus ring
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.045, 10, 32), ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = 0.32;
    group.add(ringMesh);

    // 5+. Role/Kind-specific upper assembly
    let coreMesh: THREE.Mesh;
    let rotorGroup: THREE.Group | undefined;
    const kind: NodeKind = node.kind;

    if (kind === 'orchestrator') {
      coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.54, 0), coreMat);
      coreMesh.position.y = 1.25;
      coreMesh.castShadow = !this.isSoftwareGl;
      group.add(coreMesh);

      rotorGroup = new THREE.Group();
      rotorGroup.position.y = 1.25;
      const gyro1 = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.035, 10, 36), collarMat);
      const gyro2 = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.03, 10, 36), ringMat);
      gyro2.rotation.x = Math.PI / 3;
      rotorGroup.add(gyro1, gyro2);
      group.add(rotorGroup);

      // Four vertical pylon struts
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2 + Math.PI / 4;
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.1), collarMat);
        strut.position.set(Math.cos(angle) * 0.65, 0.72, Math.sin(angle) * 0.65);
        group.add(strut);
      }
    } else if (kind === 'security') {
      // Armored shield turret
      const chassis = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.62, 0.68, 6), baseMat);
      chassis.position.y = 0.76;
      chassis.castShadow = !this.isSoftwareGl;
      group.add(chassis);

      coreMesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), coreMat);
      coreMesh.position.y = 1.32;
      group.add(coreMesh);

      const shieldCrown = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.05, 8, 6), collarMat);
      shieldCrown.rotation.x = Math.PI / 2;
      shieldCrown.position.y = 1.1;
      group.add(shieldCrown);
    } else if (kind === 'database') {
      // Stacked storage platters + vertical bus spine
      const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.92, 12), collarMat);
      spine.position.y = 0.88;
      group.add(spine);

      for (let i = 0; i < 3; i++) {
        const platter = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.14, 24), baseMat);
        platter.position.y = 0.56 + i * 0.26;
        platter.castShadow = !this.isSoftwareGl;
        group.add(platter);
      }

      coreMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.16, 24), coreMat);
      coreMesh.position.y = 1.34;
      group.add(coreMesh);
    } else if (kind === 'qa') {
      // Twin verification pillars + optical lens dome
      for (const sx of [-0.42, 0.42]) {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.78, 0.26), baseMat);
        pillar.position.set(sx, 0.81, 0);
        pillar.castShadow = !this.isSoftwareGl;
        group.add(pillar);
      }
      coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.36, 20, 16), coreMat);
      coreMesh.position.y = 1.05;
      group.add(coreMesh);

      const arch = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.04, 8, 24, Math.PI), collarMat);
      arch.position.y = 1.08;
      group.add(arch);
    } else if (kind === 'api') {
      // Relay pylon + parabolic dish + beacon
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.82, 12), collarMat);
      mast.position.y = 0.82;
      group.add(mast);

      const dish = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.34, 20, 1, true), baseMat);
      dish.rotation.x = Math.PI;
      dish.position.y = 1.24;
      group.add(dish);

      coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), coreMat);
      coreMesh.position.y = 1.42;
      group.add(coreMesh);
    } else {
      // Agent / Service / Module reactor tower
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.62, 12), baseMat);
      body.position.y = 0.72;
      body.castShadow = !this.isSoftwareGl;
      group.add(body);

      coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), coreMat);
      coreMesh.position.y = 1.28;
      coreMesh.castShadow = !this.isSoftwareGl;
      group.add(coreMesh);

      rotorGroup = new THREE.Group();
      rotorGroup.position.y = 1.28;
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.03, 8, 24), collarMat);
      halo.rotation.x = Math.PI / 2.4;
      rotorGroup.add(halo);
      group.add(rotorGroup);
    }

    // Floating crisp CanvasTexture label sprite
    const subtitle = `${node.role ? node.role.replace('_', ' ') : node.kind} · ${node.status}`;
    const labelTex = this.makeLabelTexture(node.label, subtitle, node.status);
    const labelMat = new THREE.SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthWrite: false,
    });
    const labelSprite = new THREE.Sprite(labelMat);
    labelSprite.position.set(0, 2.25, 0);
    labelSprite.scale.set(2.9, 0.82, 1);
    labelSprite.visible = this.showLabels;
    group.add(labelSprite);

    // Simplified invisible hitbox on layer 1 for high-performance raycasting
    const hitbox = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.15, 2.3, 8),
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    hitbox.position.y = 1.1;
    hitbox.userData.nodeId = node.id;
    group.add(hitbox);

    // Start scaled down for smooth real-time assembly damping
    group.scale.setScalar(0.05);
    this.scene.add(group);
    this.hitboxes.push(hitbox);

    return {
      id: node.id,
      data: node,
      group,
      ringMesh,
      coreMesh,
      rotorGroup,
      labelSprite,
      labelMat,
      hitbox,
      targetScale: 1,
      pulseEnergy: 0,
      baseY: node.position.y,
    };
  }

  public syncGraph(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
    const incomingIds = new Set(nodes.map((n) => n.id));
    for (const [id, vis] of this.nodeMap.entries()) {
      if (!incomingIds.has(id)) {
        this.disposeNodeVisual(vis);
        this.nodeMap.delete(id);
      }
    }

    for (const n of nodes) {
      const existing = this.nodeMap.get(n.id);
      if (!existing) {
        this.nodeMap.set(n.id, this.createCompositeNode(n));
      } else {
        this.updateNodeVisual(existing, n);
      }
    }

    // Rebuild edges cleanly when topology changes
    const incomingEdgeIds = new Set(edges.map((e) => e.id));
    for (const [id, ev] of this.edgeMap.entries()) {
      if (!incomingEdgeIds.has(id)) {
        this.scene.remove(ev.mesh);
        ev.mesh.geometry.dispose();
        ev.material.dispose();
        this.edgeMap.delete(id);
      }
    }

    for (const e of edges) {
      if (this.edgeMap.has(e.id)) continue;
      const fromVis = this.nodeMap.get(e.from);
      const toVis = this.nodeMap.get(e.to);
      if (!fromVis || !toVis) continue;

      const p1 = new THREE.Vector3(fromVis.data.position.x, fromVis.data.position.y + 0.55, fromVis.data.position.z);
      const p3 = new THREE.Vector3(toVis.data.position.x, toVis.data.position.y + 0.55, toVis.data.position.z);
      const mid = p1.clone().add(p3).multiplyScalar(0.5);
      mid.y += Math.min(1.8, 0.45 + p1.distanceTo(p3) * 0.08);

      const curve = new THREE.CatmullRomCurve3([p1, mid, p3]);
      const geo = new THREE.TubeGeometry(curve, 24, 0.045, 8, false);
      const color = EDGE_COLORS[e.kind] || 0x64748b;
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.25,
        roughness: 0.35,
        metalness: 0.6,
        transparent: true,
        opacity: 0.78,
      });
      const mesh = new THREE.Mesh(geo, mat);
      this.scene.add(mesh);
      this.edgeMap.set(e.id, { id: e.id, data: e, curve, mesh, material: mat });
    }
  }

  public upsertNode(node: WorkflowNode) {
    const existing = this.nodeMap.get(node.id);
    if (!existing) {
      this.nodeMap.set(node.id, this.createCompositeNode(node));
    } else {
      this.updateNodeVisual(existing, node);
    }
  }

  public addEdge(edge: WorkflowEdge) {
    if (this.edgeMap.has(edge.id)) return;
    const fromVis = this.nodeMap.get(edge.from);
    const toVis = this.nodeMap.get(edge.to);
    if (!fromVis || !toVis) return;

    const p1 = new THREE.Vector3(fromVis.data.position.x, fromVis.data.position.y + 0.55, fromVis.data.position.z);
    const p3 = new THREE.Vector3(toVis.data.position.x, toVis.data.position.y + 0.55, toVis.data.position.z);
    const mid = p1.clone().add(p3).multiplyScalar(0.5);
    mid.y += Math.min(1.8, 0.45 + p1.distanceTo(p3) * 0.08);

    const curve = new THREE.CatmullRomCurve3([p1, mid, p3]);
    const geo = new THREE.TubeGeometry(curve, 24, 0.045, 8, false);
    const color = EDGE_COLORS[edge.kind] || 0x64748b;
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.6,
      transparent: true,
      opacity: 0.82,
    });
    const mesh = new THREE.Mesh(geo, mat);
    this.scene.add(mesh);
    this.edgeMap.set(edge.id, { id: edge.id, data: edge, curve, mesh, material: mat });
  }

  public spawnTransferPacket(fromId: string, toId: string, kind: WorkflowEdge['kind']) {
    let matchedEdge: EdgeVisual | undefined;
    for (const ev of this.edgeMap.values()) {
      if (ev.data.from === fromId && ev.data.to === toId) {
        matchedEdge = ev;
        break;
      }
    }
    if (!matchedEdge) return;

    const color = EDGE_COLORS[kind] || 0x10b981;
    const mat = new THREE.MeshBasicMaterial({ color });
    const mesh = new THREE.Mesh(this.packetGeo, mat);
    this.scene.add(mesh);
    this.packets.push({
      mesh,
      curve: matchedEdge.curve,
      t: 0,
      speed: 1.4,
      targetNodeId: toId,
    });
    matchedEdge.material.emissiveIntensity = 0.95;
  }

  private updateNodeVisual(vis: NodeVisual, next: WorkflowNode) {
    const statusChanged = vis.data.status !== next.status || vis.data.label !== next.label;
    vis.data = next;
    vis.baseY = next.position.y;

    const col = STATUS_COLORS[next.status];
    const coreMat = vis.coreMesh.material as THREE.MeshPhysicalMaterial;
    const ringMat = vis.ringMesh.material as THREE.MeshStandardMaterial;

    coreMat.color.setHex(col);
    coreMat.emissive.setHex(col);
    coreMat.emissiveIntensity = next.status === 'running' ? 0.75 : next.status === 'failed' ? 0.65 : 0.25;

    ringMat.color.setHex(col);
    ringMat.emissive.setHex(col);
    ringMat.emissiveIntensity = next.status === 'running' ? 1.2 : 0.38;

    if (statusChanged) {
      vis.pulseEnergy = 1.0;
      const oldTex = vis.labelMat.map;
      const subtitle = `${next.role ? next.role.replace('_', ' ') : next.kind} · ${next.status}`;
      vis.labelMat.map = this.makeLabelTexture(next.label, subtitle, next.status);
      vis.labelMat.needsUpdate = true;
      oldTex?.dispose();
    }
  }

  public setSelectedNode(nodeId: string | null) {
    this.selectedNodeId = nodeId;
    if (nodeId) {
      this.focusNode(nodeId);
    }
  }

  public focusNode(nodeId: string) {
    const vis = this.nodeMap.get(nodeId);
    if (!vis) return;
    this.camGoalTarget = new THREE.Vector3(vis.data.position.x, vis.data.position.y + 1.0, vis.data.position.z);
    this.camGoalPos = new THREE.Vector3(vis.data.position.x + 5.2, vis.data.position.y + 4.4, vis.data.position.z + 6.4);
  }

  public setCameraPreset(preset: 'overview' | 'top' | 'workflow') {
    if (preset === 'overview') {
      this.camGoalTarget = new THREE.Vector3(0, 0.8, 0);
      this.camGoalPos = new THREE.Vector3(13, 10.5, 16);
    } else if (preset === 'top') {
      this.camGoalTarget = new THREE.Vector3(0, 0.4, 0.5);
      this.camGoalPos = new THREE.Vector3(0, 24, 3.5);
    } else if (preset === 'workflow') {
      this.camGoalTarget = new THREE.Vector3(0, 0.8, 0);
      this.camGoalPos = new THREE.Vector3(0, 7.5, 18.5);
    }
  }

  public setLabelsVisible(visible: boolean) {
    this.showLabels = visible;
    for (const vis of this.nodeMap.values()) {
      vis.labelSprite.visible = visible;
    }
  }

  public capturePngDataUrl(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  private bindEvents() {
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('click', this.onClick);
    window.addEventListener('resize', this.onResize);
  }

  private updateMouse(e: PointerEvent | MouseEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onPointerMove = (e: PointerEvent) => {
    const now = performance.now();
    if (now - this.lastHoverCast < 55) return;
    this.lastHoverCast = now;

    this.updateMouse(e);
    this.raycaster.setFromCamera(_mouse, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitboxes, false);
    const nextHover = hits.length ? (hits[0].object.userData.nodeId as string) : null;
    if (nextHover !== this.hoveredNodeId) {
      this.hoveredNodeId = nextHover;
      this.renderer.domElement.style.cursor = nextHover ? 'pointer' : 'grab';
    }
  };

  private onClick = (e: MouseEvent) => {
    this.updateMouse(e);
    this.raycaster.setFromCamera(_mouse, this.camera);
    const hits = this.raycaster.intersectObjects(this.hitboxes, false);
    if (hits.length) {
      const id = hits[0].object.userData.nodeId as string;
      this.selectedNodeId = id;
      this.focusNode(id);
      this.onSelectCallback(id);
    }
  };

  private onResize = () => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  };

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const delta = Math.min(0.1, this.clock.getDelta());
    const elapsed = this.clock.getElapsedTime();

    // Smooth camera preset transition with exponential damping
    if (this.camGoalPos && this.camGoalTarget) {
      const alpha = 1 - Math.exp(-6.5 * delta);
      this.camera.position.lerp(this.camGoalPos, alpha);
      this.controls.target.lerp(this.camGoalTarget, alpha);
      if (
        this.camera.position.distanceTo(this.camGoalPos) < 0.05 &&
        this.controls.target.distanceTo(this.camGoalTarget) < 0.05
      ) {
        this.camGoalPos = null;
        this.camGoalTarget = null;
      }
    }

    // Animate node assembly, active rotors, selection highlights, and arrival pulses
    for (const vis of this.nodeMap.values()) {
      const s = THREE.MathUtils.damp(vis.group.scale.x, vis.targetScale, 8, delta);
      vis.group.scale.setScalar(s);

      // Gentle float only on running nodes; grounded plinth stays anchored visually
      if (vis.data.status === 'running') {
        vis.coreMesh.rotation.y += delta * 1.8;
        if (vis.rotorGroup) vis.rotorGroup.rotation.y -= delta * 2.4;
      } else if (vis.rotorGroup) {
        vis.rotorGroup.rotation.y += delta * 0.35;
      }

      if (vis.pulseEnergy > 0.01) {
        vis.pulseEnergy = THREE.MathUtils.damp(vis.pulseEnergy, 0, 5, delta);
        const boost = 1 + vis.pulseEnergy * 0.22;
        vis.ringMesh.scale.set(boost, boost, 1);
      } else {
        vis.ringMesh.scale.set(1, 1, 1);
      }

      const isSelected = vis.id === this.selectedNodeId;
      const isHovered = vis.id === this.hoveredNodeId;
      const ringMat = vis.ringMesh.material as THREE.MeshStandardMaterial;
      if (isSelected) {
        ringMat.emissiveIntensity = 1.5 + Math.sin(elapsed * 4) * 0.25;
      } else if (isHovered) {
        ringMat.emissiveIntensity = 1.1;
      }
    }

    // Animate real backend-triggered data packets along curved conduits
    for (let i = this.packets.length - 1; i >= 0; i--) {
      const pkt = this.packets[i];
      pkt.t += delta * pkt.speed;
      if (pkt.t >= 1) {
        const target = this.nodeMap.get(pkt.targetNodeId);
        if (target) target.pulseEnergy = 1.0;
        this.scene.remove(pkt.mesh);
        (pkt.mesh.material as THREE.Material).dispose();
        this.packets.splice(i, 1);
      } else {
        pkt.curve.getPointAt(pkt.t, _vecA);
        pkt.mesh.position.copy(_vecA);
        _vecB.setScalar(1 + Math.sin(pkt.t * Math.PI) * 0.35);
        pkt.mesh.scale.copy(_vecB);
      }
    }

    // Cool down edge glow after packet traversal
    for (const ev of this.edgeMap.values()) {
      ev.material.emissiveIntensity = THREE.MathUtils.damp(ev.material.emissiveIntensity, 0.25, 3, delta);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private disposeNodeVisual(vis: NodeVisual) {
    const idx = this.hitboxes.indexOf(vis.hitbox);
    if (idx !== -1) this.hitboxes.splice(idx, 1);
    vis.labelMat.map?.dispose();
    vis.labelMat.dispose();
    vis.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material.dispose();
      }
    });
    this.scene.remove(vis.group);
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.onPointerMove);
    canvas.removeEventListener('click', this.onClick);
    window.removeEventListener('resize', this.onResize);

    for (const vis of this.nodeMap.values()) {
      this.disposeNodeVisual(vis);
    }
    this.nodeMap.clear();

    for (const ev of this.edgeMap.values()) {
      this.scene.remove(ev.mesh);
      ev.mesh.geometry.dispose();
      ev.material.dispose();
    }
    this.edgeMap.clear();

    for (const pkt of this.packets) {
      this.scene.remove(pkt.mesh);
      (pkt.mesh.material as THREE.Material).dispose();
    }
    this.packets = [];

    this.packetGeo.dispose();
    this.floorGridTex.dispose();
    this.envTexture.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
