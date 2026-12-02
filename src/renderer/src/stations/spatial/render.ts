import * as THREE from 'three';
import { colorTokens } from '@renderer/design/tokens';
import { segmentsFor, type Segment } from './kinematics';
import type { Pose } from './so101';
import { SENSOR } from './lidar';
import { buildPhysicalOverlayScene, type PhysicalOverlaySelection, type PhysicalOverlayToggles } from './physical-overlays';
import type { Embodiment } from '../../../../shared/embodiment/types';

/**
 * The viewport's picture: the arm at a pose, drawn as the same capsules the
 * sweep intersects, and the sweep's returns as points coloured by range.
 *
 * Everything here is chrome and data from the token registry. There is no hex
 * literal in this file, because the registry is the only place a colour may be
 * defined and a shader is not an exception to a rule.
 *
 * Nothing in this module decides a number. The pose comes from kinematics, the
 * cloud from the sweep, and the budget from `thin`: this file turns them into
 * pixels and says whether it could.
 */

export interface SpatialDraw {
  readonly available: boolean;
  setPose(pose: Pose): void;
  setPoints(positions: Float32Array, ranges: Float32Array, intensities: Float32Array): void;
  clearPoints(): void;
  setPhysicalOverlay(embodiment: Embodiment | null, toggles: PhysicalOverlayToggles, selected?: PhysicalOverlaySelection): void;
  resize(width: number, height: number, ratio: number): void;
  render(): void;
  /** What the last frame asked the GPU for. Zero calls is a picture that is not there. */
  stats(): { calls: number; triangles: number; points: number };
  orbit(deltaAzimuth: number, deltaElevation: number): void;
  zoom(factor: number): void;
  dispose(): void;
}

function colour(name: keyof typeof colorTokens): THREE.Color {
  return new THREE.Color(colorTokens[name].value);
}

const POINT_VERTEX = `
  attribute float intensity;
  attribute float range;
  uniform float pixelRatio;
  uniform float size;
  uniform float nearRange;
  uniform float farRange;
  uniform vec3 nearColour;
  uniform vec3 farColour;
  varying vec3 vColour;
  void main() {
    vec4 eye = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * eye;
    float share = clamp((range - nearRange) / max(0.001, farRange - nearRange), 0.0, 1.0);
    vColour = mix(nearColour, farColour, share) * (0.55 + 0.45 * intensity);
    float ahead = max(0.05, -eye.z);
    gl_PointSize = clamp(pixelRatio * size / ahead, 1.0, 6.0);
  }
`;

const POINT_FRAGMENT = `
  varying vec3 vColour;
  void main() {
    vec2 offset = gl_PointCoord - vec2(0.5);
    if (dot(offset, offset) > 0.25) {
      discard;
    }
    gl_FragColor = vec4(vColour, 1.0);
  }
`;

/** A capsule between two world points, as three's own geometry. */
function capsuleMesh(segment: Segment): THREE.Mesh {
  const from = new THREE.Vector3(segment.from[0], segment.from[1], segment.from[2]);
  const to = new THREE.Vector3(segment.to[0], segment.to[1], segment.to[2]);
  const length = from.distanceTo(to);
  const geometry = new THREE.CapsuleGeometry(segment.radius, Math.max(0.001, length), 4, 10);
  const material = new THREE.MeshLambertMaterial({ color: colour('stone') });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    to.clone().sub(from).normalize(),
  );
  return mesh;
}

function jointMesh(at: Segment['to'], radius: number): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(radius, 12, 8);
  const material = new THREE.MeshLambertMaterial({ color: colour('mute') });
  return new THREE.Mesh(geometry, material).translateX(at[0]).translateY(at[1]).translateZ(at[2]);
}

function planeOutline(width: number, height: number): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-width / 2, -height / 2, 0),
    new THREE.Vector3(width / 2, -height / 2, 0),
    new THREE.Vector3(width / 2, height / 2, 0),
    new THREE.Vector3(-width / 2, height / 2, 0),
    new THREE.Vector3(-width / 2, -height / 2, 0),
  ]);
  return new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({ color: colour('hairline') }),
  );
}

export function createSpatialDraw(
  canvas: HTMLCanvasElement,
  options: { readonly preserveDrawingBuffer?: boolean } = {},
): SpatialDraw | null {
  // Asked before three asks, because three throws when it cannot have a context
  // and a machine without WebGL is a sentence to print, not an exception to log.
  // A runtime with no WebGL types at all — a test's DOM — is the same answer
  // without the request, so the harness does not log a failed context per mount.
  if (typeof WebGLRenderingContext === 'undefined') {
    return null;
  }
  // Asked on a throwaway canvas, never on this one: a context is created once per
  // canvas and keeps the attributes it was made with, so probing *here* would fix
  // `preserveDrawingBuffer` to false and make a harness's read-back of the
  // viewport come back transparent while the picture was on screen all along.
  const scratch = document.createElement('canvas');
  const probe = scratch.getContext('webgl2') ?? scratch.getContext('webgl');
  if (probe === null) {
    return null;
  }
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: options.preserveDrawingBuffer === true,
    });
  } catch {
    return null;
  }
  renderer.setClearColor(colour('canvas'), 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.02, 12);
  const target = new THREE.Vector3(0.14, 0.03, 0.14);
  // The camera stands in front of the arm, on the side the board is not: the
  // board is at +y and a plane is one sided, so a camera behind it sees the board
  // and nothing else. Azimuth is measured from +y, which is why it is past a
  // quarter turn.
  let azimuth = 2.55;
  let elevation = 0.42;
  let distance = 0.92;

  const placeCamera = (): void => {
    camera.position.set(
      target.x + distance * Math.cos(elevation) * Math.sin(azimuth),
      target.y + distance * Math.cos(elevation) * Math.cos(azimuth),
      target.z + distance * Math.sin(elevation),
    );
    camera.lookAt(target);
  };
  placeCamera();

  scene.add(new THREE.HemisphereLight(colour('mute').getHex(), colour('canvas').getHex(), 1.1));
  const key = new THREE.DirectionalLight(colour('charcoal').getHex(), 1.0);
  key.position.set(0.6, -0.8, 1.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(colour('info').getHex(), 0.35);
  rim.position.set(-0.9, 0.4, 0.6);
  scene.add(rim);

  // The cell the sweep casts against, drawn as the cell: a tabletop and a board.
  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.7),
    new THREE.MeshLambertMaterial({ color: colour('elevated') }),
  );
  scene.add(table);
  const tableEdge = planeOutline(0.9, 0.7);
  scene.add(tableEdge);
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 1.5),
    new THREE.MeshLambertMaterial({ color: colour('surface') }),
  );
  board.position.set(0, 0.55, 0.3);
  board.rotation.x = Math.PI / 2;
  scene.add(board);

  // The sensor, drawn where it was placed, because a cloud with no vantage is a
  // cloud a reader has to guess the meaning of.
  const sensorAt = new THREE.Vector3(SENSOR.origin[0], SENSOR.origin[1], SENSOR.origin[2]);
  const sensor = new THREE.Mesh(
    new THREE.SphereGeometry(0.012, 12, 8),
    new THREE.MeshBasicMaterial({ color: colour('info') }),
  );
  sensor.position.copy(sensorAt);
  scene.add(sensor);

  const arm = new THREE.Group();
  scene.add(arm);
  let physicalOverlay = new THREE.Group();
  physicalOverlay.name = 'physical-overlays';
  scene.add(physicalOverlay);

  const uniforms = {
    pixelRatio: { value: 1 },
    size: { value: 7.0 },
    nearRange: { value: 0.15 },
    farRange: { value: 2.6 },
    nearColour: { value: colour('info') },
    farColour: { value: colour('mute') },
  };
  const geometry = new THREE.BufferGeometry();
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: POINT_VERTEX,
    fragmentShader: POINT_FRAGMENT,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  return {
    available: true,
    setPose(pose: Pose): void {
      const segments = segmentsFor(pose);
      for (const child of [...arm.children]) {
        arm.remove(child);
        const mesh = child as THREE.Mesh;
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      for (const segment of segments) {
        arm.add(capsuleMesh(segment));
      }
      // A sphere at each joint, so the chain reads as joints rather than a bend.
      for (const segment of segments.slice(0, -1)) {
        arm.add(jointMesh(segment.to, segment.radius * 1.15));
      }
    },
    setPoints(positions: Float32Array, ranges: Float32Array, intensities: Float32Array): void {
      const attribute = new THREE.BufferAttribute(positions, 3);
      geometry.setAttribute('position', attribute);
      geometry.setAttribute('range', new THREE.BufferAttribute(ranges, 1));
      geometry.setAttribute('intensity', new THREE.BufferAttribute(intensities, 1));
      geometry.setDrawRange(0, positions.length / 3);
      geometry.computeBoundingSphere();
    },
    clearPoints(): void {
      geometry.setDrawRange(0, 0);
    },
    setPhysicalOverlay(embodiment: Embodiment | null, toggles: PhysicalOverlayToggles, selected?: PhysicalOverlaySelection): void {
      scene.remove(physicalOverlay);
      for (const item of physicalOverlay.children) {
        item.traverse((node) => {
          if (node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.LineSegments) {
            node.geometry.dispose();
            const material = node.material;
            if (Array.isArray(material)) material.forEach((one) => one.dispose());
            else material.dispose();
          }
        });
      }
      physicalOverlay = embodiment === null
        ? new THREE.Group()
        : buildPhysicalOverlayScene(embodiment, toggles, selected);
      physicalOverlay.name = 'physical-overlays';
      scene.add(physicalOverlay);
    },
    resize(width: number, height: number, ratio: number): void {
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      uniforms.pixelRatio.value = ratio;
    },
    render(): void {
      renderer.render(scene, camera);
    },
    stats(): { calls: number; triangles: number; points: number } {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        points: renderer.info.render.points,
      };
    },
    orbit(deltaAzimuth: number, deltaElevation: number): void {
      azimuth += deltaAzimuth;
      elevation = Math.max(-0.2, Math.min(1.35, elevation + deltaElevation));
      placeCamera();
    },
    zoom(factor: number): void {
      distance = Math.max(0.35, Math.min(3.2, distance * factor));
      placeCamera();
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
