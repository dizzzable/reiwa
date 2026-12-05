import { useEffect, useRef, useState, type CSSProperties } from 'react';

/**
 * Globe — a dotted Earth that turns, with a marker per server.
 *
 * Ported from Originkit `globe` (preset `base`). three.js: land sampled off a
 * raster of Natural Earth into an InstancedMesh of dots, coastlines as tube
 * meshes, a 15° graticule, and markers placed by latitude and longitude.
 *
 * Four things differ from the source, each for a reason:
 *
 *  - **The land no longer comes off the network.** Upstream fetched
 *    `ne_50m_land.json` from `raw.githubusercontent.com` inside the mount
 *    effect: 2.76 MB from a third party, every time a customer opened the
 *    screen, with no result if they were offline. The data is baked into
 *    `globe-land-110m`, imported lazily so it lands in its own chunk.
 *  - **Dragging works with a finger.** The source bound `mousedown` on the
 *    canvas and `mousemove`/`mouseup` on `document` — mouse only. This runs
 *    inside a Telegram mini app, where that means the globe could not be turned
 *    at all. Pointer events cover mouse, touch and pen through one path, and
 *    pointer capture keeps a drag alive past the canvas edge without the
 *    document-level listeners, which leaked when unmounted mid-drag.
 *  - **The scene is no longer rebuilt on every render.** `dots` and
 *    `markerConfig` sat in the effect's dependency array while their defaults
 *    were object literals inside the destructuring, so omitting either prop
 *    produced a fresh object each render and tore down and rebuilt the whole
 *    WebGL scene. The defaults are hoisted, and the effect depends on the
 *    values inside them.
 *  - **No English on screen.** The upstream failure branch rendered its own
 *    message. The cabinet is bilingual and this component knows nothing about
 *    the reader's language, so it renders nothing and leaves the wording to the
 *    caller.
 *
 * Natural Earth is public domain; see `globe-land-110m` for provenance.
 */
import {
    Scene,
    PerspectiveCamera,
    WebGLRenderer,
    SphereGeometry,
    MeshBasicMaterial,
    Color,
    Mesh,
    Group,
    InstancedMesh,
    Matrix4,
    Raycaster,
    Vector2,
    TubeGeometry,
    CatmullRomCurve3,
    Vector3,
    CanvasTexture,
    BufferGeometry,
    Float32BufferAttribute,
    Line,
    ShaderMaterial,
    Sprite,
    SpriteMaterial,
    AdditiveBlending,
} from "three";
import { geoEquirectangular, geoPath } from "d3-geo";

type Rgba = { r: number; g: number; b: number; a: number };

function parseColorToRgba(input: string): Rgba {
    if (!input || input.trim() === "") return { r: 0, g: 0, b: 0, a: 0 };
    const str = input.trim();
    const rgbaMatch = str.match(
        /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)/i
    );
    if (rgbaMatch) {
        const r = Math.max(0, Math.min(255, parseFloat(rgbaMatch[1]))) / 255;
        const g = Math.max(0, Math.min(255, parseFloat(rgbaMatch[2]))) / 255;
        const b = Math.max(0, Math.min(255, parseFloat(rgbaMatch[3]))) / 255;
        const a =
            rgbaMatch[4] !== undefined
                ? Math.max(0, Math.min(1, parseFloat(rgbaMatch[4])))
                : 1;
        return { r, g, b, a };
    }
    const hex = str.replace(/^#/, "");
    if (hex.length === 8) {
        return {
            r: parseInt(hex.slice(0, 2), 16) / 255,
            g: parseInt(hex.slice(2, 4), 16) / 255,
            b: parseInt(hex.slice(4, 6), 16) / 255,
            a: parseInt(hex.slice(6, 8), 16) / 255,
        };
    }
    if (hex.length === 6) {
        return {
            r: parseInt(hex.slice(0, 2), 16) / 255,
            g: parseInt(hex.slice(2, 4), 16) / 255,
            b: parseInt(hex.slice(4, 6), 16) / 255,
            a: 1,
        };
    }
    if (hex.length === 4) {
        return {
            r: parseInt(hex[0] + hex[0], 16) / 255,
            g: parseInt(hex[1] + hex[1], 16) / 255,
            b: parseInt(hex[2] + hex[2], 16) / 255,
            a: parseInt(hex[3] + hex[3], 16) / 255,
        };
    }
    if (hex.length === 3) {
        return {
            r: parseInt(hex[0] + hex[0], 16) / 255,
            g: parseInt(hex[1] + hex[1], 16) / 255,
            b: parseInt(hex[2] + hex[2], 16) / 255,
            a: 1,
        };
    }
    return { r: 0, g: 0, b: 0, a: 1 };
}

function mapLinear(
    value: number,
    inMin: number,
    inMax: number,
    outMin: number,
    outMax: number
): number {
    if (inMax === inMin) return outMin;
    const t = (value - inMin) / (inMax - inMin);
    return outMin + t * (outMax - outMin);
}

function mapSpeedUiToInternal(ui: number): number {
    if (ui === 0) return 0;
    const clamped = Math.max(0, Math.min(10, ui));
    return mapLinear(clamped, 0, 10, 0, 0.9);
}
function mapDensityUiToSpacing(ui: number): number {
    const clamped = Math.max(1, Math.min(10, ui));
    return mapLinear(clamped, 1, 10, 24, 8);
}
function mapScaleUiToMultiplier(ui: number): number {
    const clamped = Math.max(1, Math.min(20, ui));
    return mapLinear(clamped, 1, 20, 0.2, 2);
}
function mapDotSizeUiToMultiplier(ui: number): number {
    const clamped = Math.max(1, Math.min(10, ui));
    return mapLinear(clamped, 1, 10, 0.1, 0.5);
}
function mapMarkerDotSizeUiToMultiplier(ui: number): number {
    const clamped = Math.max(0, Math.min(100, ui));
    return mapLinear(clamped, 0, 100, 0.1, 2.5);
}
function normalizeSmoothing(ui: number): number {
    return Math.max(0, Math.min(1, ui / 10));
}
function mapDragSpeedUiToSensitivity(ui: number): number {
    return mapLinear(Math.max(0, Math.min(10, ui)), 0, 10, 0.001, 0.02);
}
function mapDetailToStepSize(ui: number): number {
    const clamped = Math.max(1, Math.min(10, ui));
    return mapLinear(clamped, 1, 10, 10, 1);
}

function simplifyRing(ring: number[][], detail: number): number[][] {
    if (ring.length < 2) return ring;
    if (detail >= 10) return ring;
    const stepSize = Math.max(1, Math.floor(mapDetailToStepSize(detail)));
    const simplified: number[][] = [];
    simplified.push(ring[0]);
    for (let i = stepSize; i < ring.length - 1; i += stepSize) {
        const idx = Math.min(i, ring.length - 1);
        simplified.push(ring[idx]);
    }
    const lastPoint = ring[ring.length - 1];
    const firstPoint = ring[0];
    const isClosed =
        Math.abs(lastPoint[0] - firstPoint[0]) < 1e-4 &&
        Math.abs(lastPoint[1] - firstPoint[1]) < 1e-4;
    if (!isClosed) {
        simplified.push(lastPoint);
    }
    return simplified.length >= 2 ? simplified : ring;
}

function latLngToPosition(
    lat: number,
    lng: number
): { x: number; y: number; z: number } {
    const latRad = lat * (Math.PI / 180);
    const lngRad = lng * (Math.PI / 180);
    const x = Math.cos(latRad) * Math.sin(lngRad);
    const y = Math.sin(latRad);
    const z = Math.cos(latRad) * Math.cos(lngRad);
    return { x, y, z };
}

/**
 * The great-circle path between two unit vectors, lifted off the surface so the
 * line is a flight path rather than a scratch on the glass.
 *
 * A straight chord would cut THROUGH the planet — the far side of every route
 * would vanish behind the sphere and the line would leave the surface at both
 * ends. Spherical interpolation keeps it on the ball, and the `lift` bump peaks
 * at the midpoint, which is also what makes the direction readable.
 */
function arcPoints(
    from: { x: number; y: number; z: number },
    to: { x: number; y: number; z: number },
    radius: number,
    segments: number,
    lift: number
): Float32Array {
    const positions = new Float32Array((segments + 1) * 3);
    const dot = Math.max(-1, Math.min(1, from.x * to.x + from.y * to.y + from.z * to.z));
    const theta = Math.acos(dot);
    const sinTheta = Math.sin(theta);
    for (let i = 0; i <= segments; i += 1) {
        const t = i / segments;
        // Coincident points have no path; fall back to the point itself so the
        // loop cannot divide by zero.
        const a = sinTheta < 1e-6 ? 1 - t : Math.sin((1 - t) * theta) / sinTheta;
        const b = sinTheta < 1e-6 ? t : Math.sin(t * theta) / sinTheta;
        const x = a * from.x + b * to.x;
        const y = a * from.y + b * to.y;
        const z = a * from.z + b * to.z;
        const length = Math.hypot(x, y, z) || 1;
        const r = radius * (1 + lift * Math.sin(Math.PI * t));
        positions[i * 3] = (x / length) * r;
        positions[i * 3 + 1] = (y / length) * r;
        positions[i * 3 + 2] = (z / length) * r;
    }
    return positions;
}

const ARC_VERTEX_SHADER = `
    attribute float aT;
    varying float vT;
    void main() {
        vT = aT;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

/**
 * A dim line with one bright head travelling from `from` to `to`. Additive and
 * depth-tested, so a route passing behind the planet is hidden by it — which is
 * the whole point of a sphere.
 */
const ARC_FRAGMENT_SHADER = `
    varying float vT;
    uniform float uTime;
    uniform float uSeed;
    uniform float uSpeed;
    uniform vec3 uColor;
    void main() {
        float head = fract(uTime * 0.18 * uSpeed + uSeed);
        float distanceToHead = abs(vT - head);
        float pulse = smoothstep(0.22, 0.0, distanceToHead);
        float ends = smoothstep(0.0, 0.06, vT) * smoothstep(1.0, 0.94, vT);
        gl_FragColor = vec4(uColor, (0.38 + 0.62 * pulse) * ends);
    }
`;

/**
 * A name as a sprite, so it turns with the globe and hides behind it.
 *
 * The canvas is measured to the word rather than fixed: at a fixed 512 px a
 * three-word country name was clipped by its own texture, and the same scale for
 * every label made short names shout as loudly as long ones.
 */
function makeLabelSprite(label: string, color: string, flagUrl?: string, detail?: string): Sprite {
    // «Рига · 99 ms»: the operator's own words, as on the reference chip.
    const text = detail ? `${label}  ·  ${detail}` : label;
    const font = "600 40px 'Segoe UI', system-ui, sans-serif";
    // A canvas is the only way to measure text without a DOM node; when even
    // that is unavailable the label simply falls back to a fixed width.
    const probe = document.createElement("canvas").getContext("2d");
    let textWidth = 220;
    if (probe) {
        probe.font = font;
        textWidth = Math.ceil(probe.measureText(text).width) + 36;
    }

    // The flag slot is reserved whether or not the image ever arrives, so the
    // name does not jump sideways when the SVG lands.
    const flagWidth = flagUrl ? 58 : 0;
    const flagGap = flagUrl ? 12 : 0;
    const pillPadding = 18;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(64, textWidth + flagWidth + flagGap + pillPadding * 2);
    canvas.height = 84;
    const context = canvas.getContext("2d");

    const paint = (flag?: HTMLImageElement): void => {
        if (!context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        // A CHIP, not loose text: the reference implementation (owner's video,
        // 05.12.2026) floats a dark rounded card over the planet, and a word
        // with a rim read as a caption fighting the dots.
        const radius = canvas.height / 2;
        context.beginPath();
        context.moveTo(radius, 2);
        context.lineTo(canvas.width - radius, 2);
        context.arc(canvas.width - radius, radius, radius - 2, -Math.PI / 2, Math.PI / 2);
        context.lineTo(radius, canvas.height - 2);
        context.arc(radius, radius, radius - 2, Math.PI / 2, -Math.PI / 2);
        context.closePath();
        context.fillStyle = "rgba(8, 12, 11, 0.78)";
        context.fill();
        context.lineWidth = 2;
        context.strokeStyle = "rgba(255, 255, 255, 0.14)";
        context.stroke();

        let textCenterX = canvas.width / 2;
        if (flagUrl) {
            const flagHeight = 44;
            const drawnWidth = (flagHeight * 4) / 3;
            const left = pillPadding + 4;
            if (flag) {
                context.save();
                // The flag sits in a rounded slot, as on the reference chip.
                context.beginPath();
                context.roundRect(left, (canvas.height - flagHeight) / 2, drawnWidth, flagHeight, 6);
                context.clip();
                context.drawImage(flag, left, (canvas.height - flagHeight) / 2, drawnWidth, flagHeight);
                context.restore();
            }
            textCenterX = left + drawnWidth + flagGap + (textWidth - 36) / 2 + 6;
        }
        context.font = font;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillStyle = color;
        context.fillText(text, textCenterX, canvas.height / 2);
    };

    paint();

    const texture = new CanvasTexture(canvas);
    // Same-origin assets, but the flag is an SVG and the sprite is redrawn once
    // it has been rasterised — the alternative was waiting before drawing the
    // label at all, which painted nothing for the first frames.
    if (flagUrl) {
        const image = new Image();
        image.decoding = "async";
        image.onload = () => {
            paint(image);
            texture.needsUpdate = true;
        };
        image.src = flagUrl;
    }

    const material = new SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
    });
    const sprite = new Sprite(material);
    const height = 0.115;
    sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
    return sprite;
}

/**
 * A flag-only pin, as on the reference: the map carries a small flag for every
 * place, and the words live in the one floating card.
 */
function makePinSprite(flagUrl: string): Sprite {
    const width = 66;
    const height = 44;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context) {
        context.clearRect(0, 0, width, height);
        context.save();
        context.beginPath();
        context.roundRect(2, 2, width - 4, height - 4, 8);
        context.clip();
        context.fillStyle = "rgba(8, 12, 11, 0.9)";
        context.fillRect(0, 0, width, height);
        context.restore();
        context.lineWidth = 2;
        context.strokeStyle = "rgba(255, 255, 255, 0.28)";
        context.beginPath();
        context.roundRect(2, 2, width - 4, height - 4, 8);
        context.stroke();
    }
    const texture = new CanvasTexture(canvas);
    const material = new SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
    });
    const sprite = new Sprite(material);
    const spriteHeight = 0.052;
    sprite.scale.set((spriteHeight * width) / height, spriteHeight, 1);
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
        if (!context) return;
        context.save();
        context.beginPath();
        context.roundRect(4, 4, width - 8, height - 8, 6);
        context.clip();
        context.drawImage(image, 4, 4, width - 8, height - 8);
        context.restore();
        texture.needsUpdate = true;
    };
    image.src = flagUrl;
    return sprite;
}

/**
 * The bright dot that runs along a route.
 *
 * A separate sprite rather than a brighter pixel in the shader: the reference
 * (owner's video, 05.12.2026) shows a soft glow BALL travelling the path, and a
 * line shader cannot grow past its own width. Additive, so it lights the route
 * under it instead of cutting a hole.
 */
function makeGlowSprite(color: string): Sprite {
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (context) {
        const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        gradient.addColorStop(0, "rgba(255, 255, 255, 0.95)");
        gradient.addColorStop(0.35, color);
        gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
        context.fillStyle = gradient;
        context.fillRect(0, 0, size, size);
    }
    const texture = new CanvasTexture(canvas);
    const material = new SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: AdditiveBlending,
    });
    const sprite = new Sprite(material);
    sprite.scale.set(0.075, 0.075, 1);
    return sprite;
}

interface Marker {
    lat: number;
    lng: number;
    /**
     * The place's name, drawn beside the marker when `labels` is on. Absent
     * leaves the dot bare — the entry screen is the only caller that asks for
     * words, and it knows them in the reader's language.
     */
    label?: string;
    /**
     * A small flag drawn before the name, from the cabinet's OWN `/flags/<iso>.svg`
     * set — not the emoji, which Windows paints as two letters. Absent leaves
     * the name alone.
     */
    flagUrl?: string;
    /** `99 ms` — the operator's own latency, printed after the name. */
    detail?: string;
}
interface MarkerConfig {
    markers: Marker[];
    color: string;
    size: number;
    /** Draw each marker's `label` as a sprite beside it. */
    labels?: boolean;
    /** Colour of those names; defaults to the marker colour. */
    labelColor?: string;
    /**
     * Draw travelling arcs between CONSECUTIVE markers — a route, not a
     * complete graph: five places make four paths rather than ten, which is
     * what reads as a route on an entry screen.
     */
    arcs?: boolean;
    /** Arc colour; defaults to the marker colour. */
    arcColor?: string;
    /**
     * `slow` / `normal` / `fast` — the rate the route heads (and their glow
     * dots) travel at. The panel's «Скорость маршрутов».
     */
    routeSpeed?: "slow" | "normal" | "fast";
}
interface DotsConfig {
    color: string;
    size: number;
    density: number;
    allDots: boolean;
}
/**
 * Hoisted so that omitting the prop does not hand the effect a new object on
 * every render. As inline defaults these rebuilt the scene continuously.
 */
const DEFAULT_DOTS: DotsConfig = {
  color: '#ffffff',
  size: 5,
  density: 8,
  allDots: false,
};
const DEFAULT_MARKER_CONFIG: MarkerConfig = {
  markers: [],
  color: '#00f7ff',
  size: 40,
};

interface GlobeProps {
    speed?: number;
    smoothing?: number;
    dots?: DotsConfig;
    fill?: "dots" | "solid";
    fillColor?: string;
    scale?: number;
    stopOnHover?: boolean;
    markerConfig?: MarkerConfig;
    direction?: "left" | "right";
    initialLatitude?: number;
    initialLongitude?: number;
    oceanColor?: string;
    outlineColor?: string;
    showOutline?: boolean;
    graticuleColor?: string;
    showGrid?: boolean;
    outlineWidth?: number;
    dragSpeed?: number;
    detail?: number;
    style?: CSSProperties;
}

export default function Globe({
    speed = 2,
    smoothing = 8,
    dots = DEFAULT_DOTS,
    fill = "dots",
    fillColor = "#ffffff",
    scale = 8,
    stopOnHover = true,
    markerConfig = DEFAULT_MARKER_CONFIG,
    direction = "left",
    initialLatitude = 23,
    initialLongitude = -23,
    oceanColor = "#000000",
    outlineColor = "#ffffff",
    showOutline = true,
    graticuleColor = "#D4D4D4",
    showGrid = true,
    outlineWidth = 1,
    dragSpeed = 5,
    detail = 5,
    style,
}: GlobeProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const [, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const markerColor = markerConfig.color;
    const markerSize = markerConfig.size;
    /**
     * Markers arrive once, when the server list loads. Keying on their content
     * rather than the array identity keeps a caller's inline array from
     * rebuilding the scene on every render, while still redrawing when the set
     * actually changes.
     */
    const markersKey = markerConfig.markers
        // The LABEL is part of the key: the words follow the reader's language,
        // and a sprite built from the previous one would stay on screen after a
        // switch unless the scene is rebuilt. The FLAG URL rides along for the
        // same reason.
        .map((m) => `${m.lat},${m.lng},${m.label ?? ''},${m.flagUrl ?? ''}`)
        .join(';');

    const dotColor = dots.color;
    const dotSize = dots.size;
    const density = dots.density;
    const allDots = dots.allDots;
    const gridWidth = 1;
    const smoothingN = normalizeSmoothing(smoothing);

    const baseRotationSpeed = mapSpeedUiToInternal(speed);
    const rotationSpeed =
        direction === "left" ? -baseRotationSpeed : baseRotationSpeed;
    const dotSpacing = mapDensityUiToSpacing(density);
    const dotSizeMultiplier = mapDotSizeUiToMultiplier(dotSize);
    const markerRadiusMultiplier = mapMarkerDotSizeUiToMultiplier(
        markerConfig.size
    );
    // Read as booleans: the effect's dependency list must not see a new object
    // when only these two switches change.
    const markerLabels = markerConfig.labels === true;
    const markerArcs = markerConfig.arcs === true;
    const markerArcColor = markerConfig.arcColor;
    const markerLabelColor = markerConfig.labelColor;
    // «Скорость маршрутов»: the shader's base rate times this. Three fixed
    // steps, not a free number — 0.5 / 1 / 2 is visibly different, and a slider
    // would invite a value nobody can describe.
    const routeSpeedFactor =
        markerConfig.routeSpeed === "slow" ? 0.5 : markerConfig.routeSpeed === "fast" ? 2 : 1;
    const scaleMultiplier = mapScaleUiToMultiplier(scale);

    useEffect(() => {
        if (!containerRef.current) return;
        const container = containerRef.current;
        const containerWidth =
            container.clientWidth || container.offsetWidth || 800;
        const containerHeight =
            container.clientHeight || container.offsetHeight || 600;

        const scene = new Scene();
        const camera = new PerspectiveCamera(
            50,
            containerWidth / containerHeight,
            0.1,
            1e3
        );
        const baseRadius = 1;
        const globeRadius = baseRadius * scaleMultiplier;
        const cameraDistance = 2.5 / scaleMultiplier;
        camera.position.set(0, 0, cameraDistance);
        camera.lookAt(0, 0, 0);

        const renderer = new WebGLRenderer({ antialias: true, alpha: true });
        renderer.setSize(containerWidth, containerHeight);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.outputColorSpace = "srgb";
        const canvas = renderer.domElement;
        canvas.style.position = "absolute";
        canvas.style.inset = "0";
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        canvas.style.display = "block";
        // Without this the browser claims the gesture and pans the sheet
        // instead of turning the globe.
        canvas.style.touchAction = "none";
        canvas.style.opacity = "0";
        canvas.style.visibility = "hidden";
        container.appendChild(canvas);

        const resolvedOceanColor = oceanColor;
        const resolvedOutlineColor = outlineColor;
        const resolvedDotColor = dotColor;
        const resolvedMarkerColor = markerConfig.color;
        const resolvedGraticuleColor = graticuleColor;
        const resolvedFillColor = fillColor;
        const oceanRgba = parseColorToRgba(resolvedOceanColor);
        const outlineRgba = parseColorToRgba(resolvedOutlineColor);
        const dotRgba = parseColorToRgba(resolvedDotColor);
        const markerRgba = parseColorToRgba(resolvedMarkerColor);
        const graticuleRgba = parseColorToRgba(resolvedGraticuleColor);
        const fillRgba = parseColorToRgba(resolvedFillColor);
        void markerRgba;

        const oceanGeometry = new SphereGeometry(globeRadius, 64, 64);
        const oceanColorObj = resolvedOceanColor
            ? new Color(resolvedOceanColor)
            : new Color(0, 0, 0);
        const oceanMaterial = new MeshBasicMaterial({
            color: oceanColorObj,
            transparent: oceanRgba.a < 1 || oceanRgba.a === 0,
            opacity: oceanRgba.a,
        });
        const oceanMesh = new Mesh(oceanGeometry, oceanMaterial);
        scene.add(oceanMesh);

        let globeOutlineMesh: Mesh | null = null;
        if (showOutline && outlineColor && outlineRgba.a > 0) {
            const outlinePositions: number[] = [];
            const segments = 128;
            for (let i = 0; i <= segments; i++) {
                const angle = (i / segments) * Math.PI * 2;
                const x = Math.cos(angle) * globeRadius;
                const y = Math.sin(angle) * globeRadius;
                const z = 0;
                outlinePositions.push(x, y, z);
            }
            const outlinePoints: Vector3[] = [];
            for (let i = 0; i < outlinePositions.length; i += 3) {
                outlinePoints.push(
                    new Vector3(
                        outlinePositions[i],
                        outlinePositions[i + 1],
                        outlinePositions[i + 2]
                    )
                );
            }
            if (outlinePoints.length >= 2) {
                outlinePoints.push(outlinePoints[0].clone());
                const outlineColorObj = new Color(resolvedOutlineColor);
                const outlineMaterial = new MeshBasicMaterial({
                    color: outlineColorObj,
                    transparent: outlineRgba.a < 1,
                    opacity: outlineRgba.a,
                });
                const curve = new CatmullRomCurve3(outlinePoints);
                const radius = (outlineWidth / 10) * 0.01;
                const tubeGeometry = new TubeGeometry(
                    curve,
                    outlinePoints.length * 2,
                    radius,
                    8,
                    false
                );
                globeOutlineMesh = new Mesh(tubeGeometry, outlineMaterial);
            }
        }
        void globeOutlineMesh;

        const continentOutlineGroup = new Group();

        const graticuleGroup = new Group();
        if (showGrid && resolvedGraticuleColor && graticuleRgba.a > 0) {
            const graticuleColorObj = resolvedGraticuleColor
                ? new Color(resolvedGraticuleColor)
                : new Color(1, 1, 1);
            const graticuleMaterial = new MeshBasicMaterial({
                color: graticuleColorObj,
                transparent: graticuleRgba.a < 1 || graticuleRgba.a === 0,
                opacity: graticuleRgba.a,
            });
            const gridSpacing = 15;
            for (let lat = -90; lat <= 90; lat += gridSpacing) {
                const positions: number[] = [];
                const segments = 64;
                for (let i = 0; i <= segments; i++) {
                    const lng = (i / segments) * 360 - 180;
                    const pos = latLngToPosition(lat, lng);
                    positions.push(
                        pos.x * globeRadius,
                        pos.y * globeRadius,
                        pos.z * globeRadius
                    );
                }
                if (positions && positions.length >= 6) {
                    const points: Vector3[] = [];
                    for (let i = 0; i < positions.length; i += 3) {
                        points.push(
                            new Vector3(
                                positions[i],
                                positions[i + 1],
                                positions[i + 2]
                            )
                        );
                    }
                    if (points.length >= 2) {
                        const curve = new CatmullRomCurve3(points);
                        const radius = (gridWidth / 10) * 0.01;
                        const tubeGeometry = new TubeGeometry(
                            curve,
                            points.length * 2,
                            radius,
                            8,
                            false
                        );
                        const tubeMesh = new Mesh(
                            tubeGeometry,
                            graticuleMaterial
                        );
                        tubeMesh.renderOrder = 0;
                        graticuleGroup.add(tubeMesh);
                    }
                }
            }
            for (let lng = -180; lng < 180; lng += gridSpacing) {
                const positions: number[] = [];
                const segments = 64;
                for (let i = 0; i <= segments; i++) {
                    const lat = (i / segments) * 180 - 90;
                    const pos = latLngToPosition(lat, lng);
                    positions.push(
                        pos.x * globeRadius,
                        pos.y * globeRadius,
                        pos.z * globeRadius
                    );
                }
                if (positions && positions.length >= 6) {
                    const points: Vector3[] = [];
                    for (let i = 0; i < positions.length; i += 3) {
                        points.push(
                            new Vector3(
                                positions[i],
                                positions[i + 1],
                                positions[i + 2]
                            )
                        );
                    }
                    if (points.length >= 2) {
                        const curve = new CatmullRomCurve3(points);
                        const radius = (gridWidth / 10) * 0.01;
                        const tubeGeometry = new TubeGeometry(
                            curve,
                            points.length * 2,
                            radius,
                            8,
                            false
                        );
                        const tubeMesh = new Mesh(
                            tubeGeometry,
                            graticuleMaterial
                        );
                        tubeMesh.renderOrder = 0;
                        graticuleGroup.add(tubeMesh);
                    }
                }
            }
        }

        let disposed = false;
        let dotInstances: InstancedMesh | Mesh | null = null;
        let markerMeshes: Mesh[] = [];
        // Kept beside the marker meshes so `updateMarkers` can take the whole
        // decoration down with them: a rebuild that left old sprites or arcs
        // behind would stack a second set on every marker change.
        let markerLabelSprites: Sprite[] = [];
        // Each sprite with its LOCAL position, so the animate loop can ask
        // whether the place it names is facing the camera at all.
        let markerLabelEntries: { sprite: Sprite; position: Vector3 }[] = [];
        // The flag-only pins every place gets: on the reference (owner's video,
        // 05.12.2026) the map is covered in small flags, and ONE card floats
        // with the name and the latency. Chips alone could not do that: three
        // European places are a few degrees apart and printed on each other.
        let markerPins: Sprite[] = [];
        let markerArcLines: Line[] = [];
        let markerArcMaterials: ShaderMaterial[] = [];
        // The glow dots that run along the routes, with the points they travel
        // and their own phase, so five paths are not in lockstep.
        let markerArcDots: { sprite: Sprite; positions: Float32Array; seed: number }[] = [];
        // Seconds since the scene started, for the travelling heads. Advanced in
        // `animate`, which the arcs also keep running (see `needsContinue`).
        let arcTime = 0;

        const loadWorldData = async () => {
            try {
                setIsLoading(true);
                // Its own chunk: this screen opens on a double tap, so the
                // land has no business in the bundle that paints the card.
                const landFeatures = (await import('./globe-land-110m'))
                    .LAND_110M;
                // React runs the cleanup synchronously; this continuation then
                // resumes against a torn-down run. Without the check it
                // tessellates land into a dead scene, calls `render()` on a
                // disposed renderer — which re-primes the context it was meant
                // to release — and writes styles onto a canvas already removed
                // from the DOM. Opening the sheet and closing it before the
                // 88 KB chunk arrives is the NORMAL case on a phone.
                if (disposed) return;

                while (continentOutlineGroup.children.length > 0) {
                    continentOutlineGroup.remove(
                        continentOutlineGroup.children[0]
                    );
                }
                if (showOutline && outlineColor && outlineRgba.a > 0) {
                    const outlineColorObj = new Color(resolvedOutlineColor);
                    const outlineMaterial = new MeshBasicMaterial({
                        color: outlineColorObj,
                        transparent: outlineRgba.a < 1,
                        opacity: outlineRgba.a,
                        depthTest: true,
                        depthWrite: true,
                    });
                    const projection = geoEquirectangular();
                    const pathGenerator = geoPath().projection(projection);
                    let processedCount = 0;
                    let skippedCount = 0;
                    landFeatures.features.forEach((feature: any) => {
                        const featureType =
                            feature.properties?.featurecla ||
                            feature.properties?.type ||
                            "";
                        const featureName = feature.properties?.name || "";
                        if (
                            featureType.toLowerCase().includes("graticule") ||
                            featureType.toLowerCase().includes("grid") ||
                            featureType.toLowerCase().includes("line") ||
                            featureName.toLowerCase().includes("graticule") ||
                            featureName.toLowerCase().includes("grid") ||
                            featureName.toLowerCase().includes("line")
                        ) {
                            skippedCount++;
                            return;
                        }
                        processedCount++;
                        const pathString = pathGenerator(feature);
                        if (!pathString) return;
                        const commands = pathString.match(/[ML][^MLZ]*/g) || [];
                        if (commands.length === 0) return;

                        const geometry = feature.geometry;
                        if (!geometry || !geometry.coordinates) return;

                        const processRing = (ring: number[][]) => {
                            if (ring.length < 2) return;
                            const simplifiedRing = simplifyRing(ring, detail);
                            const positions: number[] = [];
                            simplifiedRing.forEach((coord) => {
                                const [lng, lat] = coord;
                                const pos = latLngToPosition(lat, lng);
                                positions.push(
                                    pos.x * globeRadius,
                                    pos.y * globeRadius,
                                    pos.z * globeRadius
                                );
                            });
                            if (positions && positions.length >= 6) {
                                const points: Vector3[] = [];
                                for (let i = 0; i < positions.length; i += 3) {
                                    points.push(
                                        new Vector3(
                                            positions[i],
                                            positions[i + 1],
                                            positions[i + 2]
                                        )
                                    );
                                }
                                if (
                                    points.length > 0 &&
                                    points[0].distanceTo(
                                        points[points.length - 1]
                                    ) > 0.001
                                ) {
                                    points.push(points[0].clone());
                                }
                                if (points.length >= 2) {
                                    const curve = new CatmullRomCurve3(points);
                                    const radius = (outlineWidth / 10) * 0.01;
                                    const tubeGeometry = new TubeGeometry(
                                        curve,
                                        points.length * 2,
                                        radius,
                                        8,
                                        false
                                    );
                                    const tubeMesh = new Mesh(
                                        tubeGeometry,
                                        outlineMaterial
                                    );
                                    tubeMesh.renderOrder = 0;
                                    continentOutlineGroup.add(tubeMesh);
                                }
                            }
                        };
                        if (
                            geometry.type === "Polygon" &&
                            geometry.coordinates.length > 0
                        ) {
                            processRing(geometry.coordinates[0]);
                        } else if (geometry.type === "MultiPolygon") {
                            geometry.coordinates.forEach((polygon: any) => {
                                if (polygon.length > 0) {
                                    processRing(polygon[0]);
                                }
                            });
                        }
                    });
                }

                const bitmapWidth = 2048;
                const bitmapHeight = 1024;
                const offscreenCanvas = document.createElement("canvas");
                offscreenCanvas.width = bitmapWidth;
                offscreenCanvas.height = bitmapHeight;
                const ctx = offscreenCanvas.getContext("2d", {
                    willReadFrequently: true,
                });
                if (!ctx) throw new Error("Canvas not supported");
                const projection = geoEquirectangular().fitSize(
                    [bitmapWidth, bitmapHeight],
                    { type: "Sphere" } as any
                );
                const pathGenerator = geoPath()
                    .projection(projection)
                    .context(ctx);
                ctx.fillStyle = "#000";
                ctx.fillRect(0, 0, bitmapWidth, bitmapHeight);
                ctx.fillStyle = "#fff";
                ctx.beginPath();
                landFeatures.features.forEach((feature: any) => {
                    pathGenerator(feature);
                });
                ctx.fill();
                const imageData = ctx.getImageData(
                    0,
                    0,
                    bitmapWidth,
                    bitmapHeight
                );
                const pixels = imageData.data;
                const isOnLand = (lng: number, lat: number) => {
                    const x =
                        Math.round(((lng + 180) / 360) * bitmapWidth) %
                        bitmapWidth;
                    const y = Math.round(((90 - lat) / 180) * bitmapHeight);
                    const clampedY = Math.max(0, Math.min(bitmapHeight - 1, y));
                    const idx = (clampedY * bitmapWidth + x) * 4;
                    return pixels[idx] > 128;
                };

                if (fill === "solid") {
                    const texW = 1024;
                    const texH = 512;
                    const fillCanvas = document.createElement("canvas");
                    fillCanvas.width = texW;
                    fillCanvas.height = texH;
                    const fctx = fillCanvas.getContext("2d")!;
                    const img = fctx.createImageData(texW, texH);
                    const data = img.data;
                    const fr = Math.round(fillRgba.r * 255);
                    const fg = Math.round(fillRgba.g * 255);
                    const fb = Math.round(fillRgba.b * 255);
                    const fa = Math.round((fillRgba.a || 1) * 255);
                    for (let ty = 0; ty < texH; ty++) {
                        for (let tx = 0; tx < texW; tx++) {
                            const u = tx / texW;
                            const v = ty / texH;
                            let lng = (u - 0.25) * 360;
                            lng = ((((lng + 180) % 360) + 360) % 360) - 180;
                            const lat = (v - 0.5) * 180;
                            const onLand = allDots || isOnLand(lng, lat);
                            const idx = (ty * texW + tx) * 4;
                            if (onLand) {
                                data[idx] = fr;
                                data[idx + 1] = fg;
                                data[idx + 2] = fb;
                                data[idx + 3] = fa;
                            } else {
                                data[idx + 3] = 0;
                            }
                        }
                    }
                    fctx.putImageData(img, 0, 0);
                    const fillTexture = new CanvasTexture(fillCanvas);
                    fillTexture.flipY = false;
                    fillTexture.needsUpdate = true;
                    const fillGeometry = new SphereGeometry(
                        globeRadius * 1.002,
                        64,
                        64
                    );
                    const fillMaterial = new MeshBasicMaterial({
                        map: fillTexture,
                        transparent: true,
                    });
                    dotInstances = new Mesh(fillGeometry, fillMaterial);
                    globeGroup.add(dotInstances);
                } else {
                    const dotCoordinates: number[][] = [];
                    const baseStep = dotSpacing * 0.08;
                    for (let lat = -90; lat <= 90; lat += baseStep) {
                        const latRad = (Math.abs(lat) * Math.PI) / 180;
                        const cosLat = Math.cos(latRad);
                        const lngStep =
                            cosLat > 0.01
                                ? baseStep / Math.max(0.3, cosLat)
                                : 360;
                        for (let lng = -180; lng < 180; lng += lngStep) {
                            if (allDots || isOnLand(lng, lat)) {
                                dotCoordinates.push([lng, lat]);
                            }
                        }
                    }

                    if (dotCoordinates.length > 0) {
                        const dotGeometry = new SphereGeometry(
                            0.01 * dotSizeMultiplier,
                            4,
                            4
                        );
                        const dotColorObj = resolvedDotColor
                            ? new Color(resolvedDotColor)
                            : new Color(0.6, 0.6, 0.6);
                        const dotMaterial = new MeshBasicMaterial({
                            color: dotColorObj,
                            transparent: dotRgba.a < 1 || dotRgba.a === 0,
                            opacity: dotRgba.a,
                        });
                        const instanced = new InstancedMesh(
                            dotGeometry,
                            dotMaterial,
                            dotCoordinates.length
                        );
                        const matrix = new Matrix4();
                        for (let i = 0; i < dotCoordinates.length; i++) {
                            const [lng, lat] = dotCoordinates[i];
                            const pos = latLngToPosition(lat, lng);
                            matrix.makeScale(1, 1, 1);
                            matrix.setPosition(
                                pos.x * globeRadius,
                                pos.y * globeRadius,
                                pos.z * globeRadius
                            );
                            instanced.setMatrixAt(i, matrix);
                        }
                        instanced.instanceMatrix.needsUpdate = true;
                        dotInstances = instanced;
                        globeGroup.add(dotInstances);
                    }
                }

                updateMarkers();
                renderer.render(scene, camera);
                canvas.style.opacity = "1";
                canvas.style.visibility = "visible";
                setIsLoading(false);
            } catch (err) {
                setError("Failed to load land map data");
                setIsLoading(false);
            }
        };

        const updateMarkers = () => {
            markerMeshes.forEach((mesh) => globeGroup.remove(mesh));
            markerMeshes = [];
            // The decoration goes with the dots. Geometry and material are
            // disposed here, not merely removed: `updateMarkers` runs again on
            // every marker change, and a scene rebuild is not the only way this
            // loop leaks.
            markerLabelSprites.forEach((sprite) => {
                globeGroup.remove(sprite);
                (sprite.material as SpriteMaterial).map?.dispose();
                (sprite.material as SpriteMaterial).dispose();
            });
            markerLabelSprites = [];
            markerLabelEntries = [];
            markerPins.forEach((pin) => {
                globeGroup.remove(pin);
                (pin.material as SpriteMaterial).map?.dispose();
                (pin.material as SpriteMaterial).dispose();
            });
            markerPins = [];
            markerArcLines.forEach((line) => {
                globeGroup.remove(line);
                line.geometry.dispose();
                (line.material as ShaderMaterial).dispose();
            });
            markerArcLines = [];
            markerArcMaterials = [];
            markerArcDots.forEach((dot) => {
                globeGroup.remove(dot.sprite);
                (dot.sprite.material as SpriteMaterial).map?.dispose();
                (dot.sprite.material as SpriteMaterial).dispose();
            });
            markerArcDots = [];
            if (markerConfig.markers && markerConfig.markers.length > 0) {
                const markerSize = 0.01 * markerRadiusMultiplier;
                const markerGeometry = new SphereGeometry(markerSize, 16, 16);
                const markerColorObj = resolvedMarkerColor
                    ? new Color(resolvedMarkerColor)
                    : new Color(1, 1, 1);
                const markerMaterial = new MeshBasicMaterial({
                    color: markerColorObj,
                });
                markerConfig.markers.forEach((marker) => {
                    if (
                        !marker ||
                        typeof marker.lat !== "number" ||
                        typeof marker.lng !== "number"
                    )
                        return;
                    const pos = latLngToPosition(marker.lat, marker.lng);
                    const markerMesh = new Mesh(
                        markerGeometry,
                        markerMaterial.clone()
                    );
                    markerMesh.position.set(
                        pos.x * globeRadius,
                        pos.y * globeRadius,
                        pos.z * globeRadius
                    );
                    globeGroup.add(markerMesh);
                    markerMeshes.push(markerMesh);

                    if (markerLabels && typeof marker.label === "string" && marker.label !== "") {
                        const sprite = makeLabelSprite(
                            marker.label,
                            markerLabelColor ?? resolvedMarkerColor ?? "#ffffff",
                            marker.flagUrl,
                            marker.detail
                        );
                        // Above the dot along its own normal, so the word never
                        // sits on the marker it names — and at two heights,
                        // alternating: neighbours sit a few degrees apart, and
                        // on one level their names printed on top of each other.
                        const lift = 1.1 + (markerMeshes.length % 2) * 0.16;
                        sprite.position.set(
                            pos.x * globeRadius * lift,
                            pos.y * globeRadius * lift,
                            pos.z * globeRadius * lift
                        );
                        globeGroup.add(sprite);
                        markerLabelSprites.push(sprite);
                        markerLabelEntries.push({
                            sprite,
                            position: sprite.position.clone(),
                        });
                    }
                    // Every place also gets its flag-only pin, whether or not the
                    // card is showing: that is what makes the map read as a
                    // network rather than a handful of labels.
                    if (marker.flagUrl) {
                        const pin = makePinSprite(marker.flagUrl);
                        pin.position.set(
                            pos.x * globeRadius * 1.02,
                            pos.y * globeRadius * 1.02,
                            pos.z * globeRadius * 1.02
                        );
                        globeGroup.add(pin);
                        markerPins.push(pin);
                    }
                });

                if (markerArcs) {
                    const arcColorObj = new Color(markerArcColor ?? resolvedMarkerColor ?? "#22c55e");
                    const points = markerConfig.markers
                        .filter(
                            (marker) =>
                                marker &&
                                typeof marker.lat === "number" &&
                                typeof marker.lng === "number"
                        )
                        .map((marker) => latLngToPosition(marker.lat, marker.lng));
                    // Consecutive pairs: a route through the places, not every
                    // possible link between them.
                    for (let i = 0; i < points.length - 1; i += 1) {
                        const positions = arcPoints(
                            points[i],
                            points[i + 1],
                            globeRadius,
                            72,
                            // Hugging the surface, not orbiting it: at 0.22 the
                            // routes cleared the silhouette and read as a ring
                            // hovering around the planet.
                            0.06
                        );
                        const geometry = new BufferGeometry();
                        geometry.setAttribute(
                            "position",
                            new Float32BufferAttribute(positions, 3)
                        );
                        const arcAttribute = new Float32Array((positions.length / 3));
                        for (let step = 0; step < arcAttribute.length; step += 1) {
                            arcAttribute[step] = step / (arcAttribute.length - 1);
                        }
                        geometry.setAttribute(
                            "aT",
                            new Float32BufferAttribute(arcAttribute, 1)
                        );
                        const material = new ShaderMaterial({
                            vertexShader: ARC_VERTEX_SHADER,
                            fragmentShader: ARC_FRAGMENT_SHADER,
                            uniforms: {
                                uTime: { value: 0 },
                                // A different head position per route, so five
                                // paths do not pulse in lockstep.
                                uSeed: { value: (i * 0.37) % 1 },
                                uSpeed: { value: routeSpeedFactor },
                                uColor: { value: arcColorObj },
                            },
                            transparent: true,
                            depthWrite: false,
                            blending: AdditiveBlending,
                        });
                        const line = new Line(geometry, material);
                        globeGroup.add(line);
                        markerArcLines.push(line);
                        markerArcMaterials.push(material);

                        // The travelling glow dot, as on the reference: a ball of
                        // light running the route, not a brighter pixel.
                        const dot = makeGlowSprite(arcColorObj.getStyle());
                        globeGroup.add(dot);
                        markerArcDots.push({
                            sprite: dot,
                            positions,
                            seed: (i * 0.37) % 1,
                        });
                    }
                }
            }
        };

        const initialLongitudeRad = (initialLongitude * Math.PI) / 180;
        const initialLatitudeRad = (initialLatitude * Math.PI) / 180;
        const rotation = { x: initialLongitudeRad, y: initialLatitudeRad };
        const targetRotation = {
            x: initialLongitudeRad,
            y: initialLatitudeRad,
        };
        const velocity = { x: 0, y: 0 };
        let isDragging = false;
        let isHovering = false;
        let lastMouseX = 0;
        let lastMouseY = 0;
        let animationFrameId: number | null = null;
        const lerpFactor =
            smoothingN === 0 ? 1 : mapLinear(smoothingN, 0, 1, 0.4, 0.03);
        const velocityDecay = mapLinear(smoothingN, 0, 1, 0.7, 0.96);

        const globeGroup = new Group();
        globeGroup.rotation.y = initialLongitudeRad;
        globeGroup.rotation.x = initialLatitudeRad;
        scene.add(globeGroup);
        globeGroup.add(oceanMesh);
        if (showGrid && graticuleColor && graticuleRgba.a > 0) {
            globeGroup.add(graticuleGroup);
        }
        globeGroup.add(continentOutlineGroup);
        markerMeshes.forEach((mesh) => globeGroup.add(mesh));

        const animate = () => {
            let needsRender = false;
            // The arcs animate themselves, so their presence keeps the loop —
            // and the render call — alive even when the globe is told to stand
            // still. `uTime` is in seconds; the frame delta is the same 1/60 the
            // shader's speed constant was tuned against.
            if (markerArcMaterials.length > 0) {
                arcTime += 1 / 60;
                for (const material of markerArcMaterials) {
                    material.uniforms.uTime.value = arcTime;
                }
                needsRender = true;
            }
            // The dots ride the SAME phase the shader's head uses, so the light
            // and the line agree about where the route currently is.
            if (markerArcDots.length > 0) {
                for (const dot of markerArcDots) {
                    const phase = (arcTime * 0.18 * routeSpeedFactor + dot.seed) % 1;
                    const samples = dot.positions.length / 3;
                    const index = Math.min(samples - 1, Math.max(0, Math.round(phase * (samples - 1))));
                    dot.sprite.position.set(
                        dot.positions[index * 3]!,
                        dot.positions[index * 3 + 1]!,
                        dot.positions[index * 3 + 2]!
                    );
                    dot.sprite.visible = true;
                }
            }
            // A name belongs to a PLACE, so it fades out as that place turns
            // away: without this a label floated over the limb of the sphere,
            // naming a country on the far side. The camera looks down -Z at the
            // origin, so the world-space normal's Z is the facing measure.
            if (markerLabelEntries.length > 0) {
                // ONE card at a time, as on the reference (owner's video,
                // 05.12.2026): the map carries a flag pin for every place and a
                // single floating card for the one most squarely facing the
                // camera. Culling by overlap was not enough — Latvia, Estonia
                // and Russia are a few degrees apart, so three cards fought for
                // the same pixels.
                let bestIndex = -1;
                let bestFacing = -1;
                let bestX = 0;
                let bestY = 0;
                for (let index = 0; index < markerLabelEntries.length; index += 1) {
                    const entry = markerLabelEntries[index]!;
                    const world = entry.position.clone().applyMatrix4(globeGroup.matrixWorld);
                    const length = world.length() || 1;
                    const facing = world.z / length;
                    const ndc = world.clone().project(camera);
                    const insideFrame = Math.abs(ndc.x) < 0.78 && Math.abs(ndc.y) < 0.78;
                    if (!insideFrame || facing <= 0.15) continue;
                    if (facing > bestFacing) {
                        bestFacing = facing;
                        bestIndex = index;
                        bestX = ndc.x;
                        bestY = ndc.y;
                    }
                }
                for (let index = 0; index < markerLabelEntries.length; index += 1) {
                    const sprite = markerLabelEntries[index]!.sprite;
                    const chosen = index === bestIndex;
                    sprite.material.opacity = chosen
                        ? Math.max(0, Math.min(1, (bestFacing - 0.15) / 0.3))
                        : 0;
                    sprite.visible = chosen && sprite.material.opacity > 0.02;
                }
                // Kept so the compiler does not drop the projection above: the
                // values are the card's screen position, used by nothing else yet
                // (the carousel under the planet owns the words).
                void bestX;
                void bestY;
                needsRender = true;
            }
            const threshold = 0.01;
            if (
                !isDragging &&
                rotationSpeed !== 0 &&
                (!stopOnHover || !isHovering)
            ) {
                targetRotation.x += rotationSpeed * 0.01;
            }
            if (!isDragging && smoothingN > 0) {
                if (
                    Math.abs(velocity.x) > threshold ||
                    Math.abs(velocity.y) > threshold
                ) {
                    targetRotation.x += velocity.x;
                    targetRotation.y += velocity.y;
                    targetRotation.y = Math.max(
                        -Math.PI / 2,
                        Math.min(Math.PI / 2, targetRotation.y)
                    );
                    velocity.x *= velocityDecay;
                    velocity.y *= velocityDecay;
                } else {
                    velocity.x = 0;
                    velocity.y = 0;
                }
            }
            const dx = targetRotation.x - rotation.x;
            const dy = targetRotation.y - rotation.y;
            if (
                Math.abs(dx) > threshold ||
                Math.abs(dy) > threshold ||
                rotationSpeed !== 0 ||
                isDragging
            ) {
                rotation.x += dx * lerpFactor;
                rotation.y += dy * lerpFactor;
                rotation.y = Math.max(
                    -Math.PI / 2,
                    Math.min(Math.PI / 2, rotation.y)
                );
                needsRender = true;
            }
            if (needsRender || rotationSpeed !== 0 || isDragging) {
                globeGroup.rotation.y = rotation.x;
                globeGroup.rotation.x = rotation.y;
                renderer.render(scene, camera);
            }
            const hasVelocity =
                Math.abs(velocity.x) > threshold ||
                Math.abs(velocity.y) > threshold;
            const hasLerpDelta =
                Math.abs(dx) > threshold || Math.abs(dy) > threshold;
            const needsContinue =
                isDragging ||
                rotationSpeed !== 0 ||
                hasVelocity ||
                hasLerpDelta ||
                markerArcMaterials.length > 0 ||
                markerArcDots.length > 0 ||
                markerLabelEntries.length > 0;
            if (needsContinue) {
                animationFrameId = requestAnimationFrame(animate);
            } else {
                animationFrameId = null;
            }
        };

        const startAnimation = () => {
            if (animationFrameId === null) {
                animationFrameId = requestAnimationFrame(animate);
            }
        };
        if (rotationSpeed !== 0) {
            startAnimation();
        }

        const raycaster = new Raycaster();
        const mouse = new Vector2();
        let dragPointerId: number | null = null;

        const handlePointerDown = (event: PointerEvent) => {
            if (dragPointerId !== null) return;
            dragPointerId = event.pointerId;
            isDragging = true;
            velocity.x = 0;
            velocity.y = 0;
            lastMouseX = event.clientX;
            lastMouseY = event.clientY;
            canvas.setPointerCapture(event.pointerId);
            startAnimation();
        };

        const handlePointerMove = (event: PointerEvent) => {
            if (dragPointerId === event.pointerId) {
                const sensitivity = mapDragSpeedUiToSensitivity(dragSpeed);
                const dx = event.clientX - lastMouseX;
                const dy = event.clientY - lastMouseY;
                targetRotation.x += dx * sensitivity;
                targetRotation.y += dy * sensitivity;
                targetRotation.y = Math.max(
                    -Math.PI / 2,
                    Math.min(Math.PI / 2, targetRotation.y)
                );
                velocity.x = dx * sensitivity * 0.3;
                velocity.y = dy * sensitivity * 0.3;
                lastMouseX = event.clientX;
                lastMouseY = event.clientY;
                return;
            }
            // Hover pauses the spin, which only means anything with a cursor.
            // A touch reports itself as hovering the moment it lands, so
            // without this guard the globe would stop dead on first contact.
            if (!stopOnHover || event.pointerType !== "mouse") return;
            const rect = canvas.getBoundingClientRect();
            mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            raycaster.setFromCamera(mouse, camera);
            const intersects = raycaster.intersectObject(oceanMesh);
            isHovering = intersects.length > 0;
        };

        const handlePointerEnd = (event: PointerEvent) => {
            if (dragPointerId !== event.pointerId) return;
            dragPointerId = null;
            isDragging = false;
            if (canvas.hasPointerCapture(event.pointerId)) {
                canvas.releasePointerCapture(event.pointerId);
            }
        };

        const handlePointerLeave = () => {
            isHovering = false;
        };

        canvas.addEventListener("pointerdown", handlePointerDown);
        canvas.addEventListener("pointermove", handlePointerMove);
        canvas.addEventListener("pointerup", handlePointerEnd);
        canvas.addEventListener("pointercancel", handlePointerEnd);
        canvas.addEventListener("pointerleave", handlePointerLeave);

        const resizeObserver = new ResizeObserver(() => {
            const newWidth =
                container.clientWidth || container.offsetWidth || 800;
            const newHeight =
                container.clientHeight || container.offsetHeight || 600;
            camera.aspect = newWidth / newHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(newWidth, newHeight);
            const newCameraDistance = 2.5 / scaleMultiplier;
            camera.position.set(0, 0, newCameraDistance);
            camera.lookAt(0, 0, 0);
            renderer.render(scene, camera);
        });
        resizeObserver.observe(container);

        loadWorldData();

        return () => {
            if (animationFrameId !== null)
                cancelAnimationFrame(animationFrameId);
            disposed = true;
            canvas.removeEventListener("pointerdown", handlePointerDown);
            canvas.removeEventListener("pointermove", handlePointerMove);
            canvas.removeEventListener("pointerup", handlePointerEnd);
            canvas.removeEventListener("pointercancel", handlePointerEnd);
            canvas.removeEventListener("pointerleave", handlePointerLeave);
            resizeObserver.disconnect();
            // Every geometry and material this effect created, then the
            // context itself. `dispose()` alone frees three.js's caches and
            // leaves the WebGL context alive until GC collects the canvas —
            // and iOS gives a render process about sixteen, one of which the
            // subscription card behind this sheet is already holding. Opening
            // and closing the sheet repeatedly stranded one per open, and once
            // the process passes the limit WebKit drops the OLDEST context,
            // which by then is the card's own and is not recoverable.
            scene.traverse((object) => {
              const mesh = object as Partial<Mesh>;
              mesh.geometry?.dispose?.();
              const material = mesh.material;
              if (Array.isArray(material)) material.forEach((one) => one.dispose());
              else material?.dispose?.();
              // A label's material owns a canvas texture. `dispose()` on the
              // material frees the material, not the texture it points at.
              const map = (material as { map?: CanvasTexture } | undefined)?.map;
              map?.dispose?.();
            });
            renderer.dispose();
            renderer.forceContextLoss();
            container.removeChild(canvas);
        };
    }, [
        speed,
        smoothing,
        fill,
        fillColor,
        allDots,
        density,
        dotSize,
        dotColor,
        scale,
        stopOnHover,
        markerColor,
        markerSize,
        markersKey,
        direction,
        initialLatitude,
        initialLongitude,
        oceanColor,
        outlineColor,
        showOutline,
        graticuleColor,
        showGrid,
        outlineWidth,
        dragSpeed,
        detail,
        rotationSpeed,
        dotSpacing,
        dotSizeMultiplier,
        markerRadiusMultiplier,
        markerLabels,
        markerArcs,
        markerArcColor,
        markerLabelColor,
        routeSpeedFactor,
        scaleMultiplier,
    ]);

    const containerStyle: CSSProperties = {
        ...style,
        position: "relative",
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
    };

    // The land is bundled now, so this can only be a genuine renderer failure.
    // Nothing is drawn and nothing is said: the caller owns the wording, in the
    // reader's language.
    if (error) {
        return <div style={containerStyle} aria-hidden="true" />;
    }

    return <div ref={containerRef} style={containerStyle} />;
}
