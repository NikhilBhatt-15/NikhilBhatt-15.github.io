import { VERT, BAKE, SCENE, TILE } from './shaders';
import { Desert } from './sound';

export type Phase = 'idle' | 'calling' | 'silence' | 'breach' | 'swallowed';
type V2 = [number, number];

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const PERIOD = 1.15; // seconds between thumps, same as in the shader
const ARC = 30; // radius of the arch the worm rises along, same as in the shader
const BASE = 84; // how far from the camera it comes up
const CALL = 9.2; // seconds of thumping before the ground goes quiet
const EYE = 3.1;

export interface Options {
  still: boolean; // reduced motion: draw only when something changes, no shake
  onPhase: (p: Phase) => void;
}

export function createDesert(canvas: HTMLCanvasElement, opt: Options) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;

  // Without a real GPU the browser draws this on the processor, so start small and march fewer steps.
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const low = /swiftshader|llvmpipe|basic render|software/i.test(gpu);

  const program = (fs: string) => {
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(p)!.map((s) => gl.getShaderInfoLog(s)).join('\n');
      throw new Error(`Desert shader: ${gl.getProgramInfoLog(p)} ${logs}`);
    }
    return p;
  };

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // ── Bake the dunes once, and keep a copy of the heights so the camera and thumper can stand on them.
  const N = low ? 1024 : 2048;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, N, N);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const bake = program(BAKE);
  gl.useProgram(bake);
  gl.uniform1f(gl.getUniformLocation(bake, 'uSize'), N);
  gl.viewport(0, 0, N, N);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const raw = new Float32Array(N * N * 4);
  gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, raw);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
  const heights = new Float32Array(N * N);
  for (let i = 0; i < heights.length; i++) heights[i] = raw[i * 4];
  const wrap = (i: number) => ((i % N) + N) % N;
  const H = (x: number, z: number) => {
    const u = (x / TILE) * N - 0.5;
    const v = (z / TILE) * N - 0.5;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const at = (a: number, b: number) => heights[wrap(b) * N + wrap(a)];
    return mix(mix(at(i, j), at(i + 1, j), u - i), mix(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
  };

  const scene = program(SCENE(low));
  gl.useProgram(scene);
  const loc = new Map<string, WebGLUniformLocation | null>();
  const U = (n: string) => {
    if (!loc.has(n)) loc.set(n, gl.getUniformLocation(scene, n));
    return loc.get(n)!;
  };

  // ── Where to stand: scan the desert for a high spot with open, lower ground ahead.
  let home: V2 = [0, 0];
  let best = -1e9;
  for (let x = 0; x < TILE; x += 8)
    for (let z = 0; z < TILE; z += 8) {
      const y = H(x, z) + EYE;
      let score = Math.min(H(x, z), 14) * 0.6;
      for (let r = 6; r < 130; r += 8)
        for (const a of [-0.42, -0.2, 0, 0.2, 0.42]) {
          const over = H(x + Math.sin(a) * r, z + Math.cos(a) * r) - (y - r * 0.035);
          if (over > 0) score -= over * (r < 60 ? 1.6 : 0.5);
        }
      if (score > best) {
        best = score;
        home = [x, z];
      }
    }
  const eye: [number, number, number] = [home[0], H(...home) + EYE, home[1]];
  // Is the straight line from the eye to a point clear of sand?
  const visible = (x: number, y: number, z: number) => {
    for (let k = 0.05; k < 0.97; k += 0.02)
      if (mix(eye[1], y, k) < H(mix(eye[0], x, k), mix(eye[2], z, k))) return false;
    return true;
  };
  // The lone figure stands on the highest crest in view, left of centre.
  let fig: V2 = [home[0] - 12, home[1] + 44];
  let top = -1e9;
  for (let r = 26; r < 64; r += 1.5)
    for (let a = -0.42; a < -0.1; a += 0.02) {
      const x = home[0] + Math.sin(a) * r;
      const z = home[1] + Math.cos(a) * r;
      const y = H(x, z);
      const s = (y - eye[1]) / r - Math.abs(r - 38) * 0.002;
      if (s > top && visible(x, y + 0.3, z)) {
        top = s;
        fig = [x, z];
      }
    }

  // ── State ──
  const sound = new Desert();
  let phase: Phase = 'idle';
  let since = 0; // when this phase began
  let clock = 0;
  let night = 0;
  let nightTo = 0;
  let storm = 0;
  let black = 0;
  let px = 0;
  let py = 0;
  let yaw = 0;
  let pitch = 0;
  let beats = 0;
  let thumper: [number, number, number] = [0, -99, 0];
  let planted = 0;
  let from: V2 = [0, 0];
  const mound = { x: 0, z: 0, dir: 0, h: 0 };
  const worm = { x: 0, y: 0, z: 0, head: 0, dir: [0, -1] as V2 };
  const dust = new Float32Array(24);
  const dustA = new Float32Array(6);
  const setDust = (i: number, x: number, y: number, z: number, r: number, a: number) => {
    dust.set([x, y, z, r], i * 4);
    dustA[i] = a;
  };
  const go = (p: Phase) => {
    phase = p;
    since = clock;
    opt.onPhase(p);
  };
  const basePitch = -0.03;

  const step = (dt: number) => {
    clock += dt;
    const t = clock - since;
    night += (nightTo - night) * (1 - Math.exp(-dt * 1.6));
    let shake = 0;
    let yawTo = px * 0.1;
    let pitchTo = basePitch - py * 0.035;
    let stormTo = 0;
    let speed = 2.4;
    dustA.fill(0);

    if (phase === 'calling') {
      planted = smooth(0, 0.35, t);
      if (Math.floor(t / PERIOD) >= beats) {
        beats++;
        sound.thump();
      }
      // The ridge starts far off and closes in on the thumper, faster and faster.
      const k = Math.pow(clamp((t - 1.6) / (CALL - 1.6)), 1.5);
      const swing = Math.sin(k * Math.PI) * 26;
      const dx = thumper[0] - from[0];
      const dz = thumper[2] - from[1];
      const len = Math.hypot(dx, dz);
      const x = from[0] + dx * k + (-dz / len) * swing;
      const z = from[1] + dz * k + (dx / len) * swing;
      if (k > 0 && k < 1 && Math.hypot(x - mound.x, z - mound.z) > 1e-3) mound.dir = Math.atan2(z - mound.z, x - mound.x);
      mound.x = x;
      mound.z = z;
      mound.h = 3.6 * smooth(0, 0.12, k);
      setDust(0, x, H(x, z) + 3.5, z, 11, 0.85 * smooth(0, 0.15, k));
      setDust(1, x - Math.cos(mound.dir) * 15, H(x, z) + 5, z - Math.sin(mound.dir) * 15, 16, 0.5 * smooth(0, 0.15, k));
      stormTo = 0.75 * k;
      shake = k * k * 0.5;
      sound.rumble(k);
      yawTo += Math.atan2(x - eye[0], z - eye[2]) * 0.35;
      if (t >= CALL) go('silence');
    } else if (phase === 'silence') {
      // The thumper is dragged under. Nothing moves. This is the frightening part.
      planted = 1 - smooth(0, 0.5, t);
      mound.h = 3.6 * (1 - smooth(0, 0.7, t));
      setDust(0, thumper[0], thumper[1] + 1, thumper[2], 7, 0.8 * (1 - smooth(0.2, 1.5, t)));
      stormTo = 0.55;
      sound.rumble(0);
      if (t > 1.9) {
        sound.roar(4.2);
        go('breach');
      }
    } else if (phase === 'breach') {
      const rise = 1 - Math.pow(1 - clamp(t / 3), 2.6);
      const fall = Math.pow(clamp((t - 3.5) / 1.35), 2.1);
      worm.head = mix(-0.35, 1.72, rise) + fall * 1.12 + Math.sin(t * 1.7) * 0.02;
      const dist = mix(BASE, ARC * 1.93, fall);
      worm.x = eye[0] - worm.dir[0] * dist;
      worm.z = eye[2] - worm.dir[1] * dist;
      const gy = H(worm.x, worm.z);
      const by = H(eye[0] - worm.dir[0] * BASE, eye[2] - worm.dir[1] * BASE);
      worm.y = mix(by - 1, eye[1] - 7, fall);
      const burst = smooth(0, 0.35, t) * (1 - smooth(2.2, 5.5, t) * 0.55);
      const side: V2 = [-worm.dir[1], worm.dir[0]];
      const grow = 1 - Math.exp(-t * 1.1);
      for (let i = 0; i < 5; i++) {
        const o = (i - 2) * 9;
        setDust(i, worm.x + side[0] * o * (0.7 + grow), gy + 3 + grow * (13 - Math.abs(i - 2) * 4), worm.z + side[1] * o * (0.7 + grow), 9 + grow * 13, burst * 1.7);
      }
      // Sand pouring off the head as it comes up.
      const hd = ARC - ARC * Math.cos(worm.head);
      setDust(5, worm.x + worm.dir[0] * hd, worm.y + ARC * Math.sin(worm.head) - 9, worm.z + worm.dir[1] * hd, 13, 0.9 * smooth(0.5, 1.4, t) * (1 - smooth(2.6, 3.6, t)));
      const hx = worm.x + worm.dir[0] * hd - eye[0];
      const hz = worm.z + worm.dir[1] * hd - eye[2];
      const look = Math.atan2(worm.y + ARC * Math.sin(worm.head) - eye[1], Math.max(8, Math.hypot(hx, hz)));
      yawTo = Math.atan2(-worm.dir[0], -worm.dir[1]);
      pitchTo = clamp(look * 0.8 - 0.03, basePitch, 0.75);
      stormTo = 0.28;
      shake = 0.9 * Math.exp(-t * 0.7) + fall * 1.2;
      speed = 3.4;
      sound.rumble(clamp(1.1 - t * 0.12));
      const end = opt.still ? smooth(3, 4, t) : smooth(4.55, 4.85, t);
      black = end;
      if (end >= 1) go('swallowed');
    } else if (phase === 'swallowed') {
      black = 1;
      sound.rumble(0);
    } else {
      black = Math.max(0, black - dt * 0.9);
      sound.rumble(0);
    }

    storm += (stormTo - storm) * (1 - Math.exp(-dt * 1.3));
    const ease = 1 - Math.exp(-dt * speed);
    yaw += (yawTo - yaw) * ease;
    pitch += (pitchTo - pitch) * ease;
    if (opt.still) shake = 0;
    return shake;
  };

  // ── Drawing, at whatever resolution keeps it smooth ──
  const cap = low ? 0.4 : 1;
  const floor = low ? 0.16 : 0.4;
  let scale = low ? 0.3 : 0.75;
  // Time the graphics card itself where the browser allows it. The gap between frames is a poor
  // stand-in: a 30 Hz screen or battery saver looks "slow" however little there is to draw.
  const TIME = 0x88bf; // TIME_ELAPSED_EXT
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let query: WebGLQuery | null = null;
  const retune = (ms: number, budget: number) => {
    const want = scale * Math.sqrt(budget / ms); // cost follows the number of pixels
    if (ms > budget * 1.15 || (ms < budget * 0.7 && scale < cap)) scale = clamp(mix(scale, want, 0.6), floor, cap);
  };
  const readTimer = () => {
    if (!query || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
    if (ms > 0.2 && !gl.getParameter(timer.GPU_DISJOINT_EXT)) times.push(ms);
    gl.deleteQuery(query);
    query = null;
    if (times.length >= 12) {
      retune(times.sort((a, b) => a - b)[6], 13);
      times = [];
    }
  };
  let times: number[] = [];
  const fit = () => {
    const d = Math.min(devicePixelRatio || 1, 1.5) * scale;
    const w = Math.max(2, Math.round(canvas.clientWidth * d));
    const h = Math.max(2, Math.round(canvas.clientHeight * d));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };
  const draw = (shake = 0) => {
    fit();
    const s = (f: number, k: number) => Math.sin(clock * f + k) * Math.sin(clock * f * 0.37 + k * 2);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(U('uRes'), canvas.width, canvas.height);
    gl.uniform1f(U('uT'), clock);
    gl.uniform3f(U('uRo'), eye[0] + s(31, 1) * shake * 0.16, eye[1] + s(37, 2) * shake * 0.2, eye[2]);
    gl.uniform3f(U('uLook'), yaw + s(29, 3) * shake * 0.012, pitch + s(33, 4) * shake * 0.014, s(23, 5) * shake * 0.012);
    gl.uniform1f(U('uNight'), night);
    gl.uniform1f(U('uStorm'), storm);
    gl.uniform1f(U('uBlack'), black);
    gl.uniform4f(U('uThump'), ...thumper, planted);
    gl.uniform1f(U('uBeat'), phase === 'calling' ? clock - since : -1);
    gl.uniform4f(U('uMound'), mound.x, mound.z, mound.dir, mound.h);
    gl.uniform4f(U('uWorm'), worm.x, worm.y, worm.z, phase === 'breach' ? worm.head : 0);
    gl.uniform2f(U('uWormDir'), ...worm.dir);
    gl.uniform3f(U('uFig'), fig[0], H(...fig) - 0.05, fig[1]);
    gl.uniform4fv(U('uDust'), dust);
    gl.uniform1fv(U('uDustA'), dustA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  let raf = 0;
  let last = 0;
  let inView = true;
  const settled = () => opt.still && phase === 'idle' && black === 0 && Math.abs(nightTo - night) < 0.004;
  const frame = (now: number) => {
    const ms = last ? now - last : 16;
    last = now;
    const shake = step(Math.min(ms, 100) / 1000);
    if (timer) {
      readTimer();
      const timing = !query;
      if (timing) gl.beginQuery(TIME, (query = gl.createQuery()!));
      draw(shake);
      if (timing) gl.endQuery(TIME);
    } else {
      draw(shake);
      if (ms < 400) times.push(ms);
      if (times.length >= 24) {
        const avg = times.reduce((a, b) => a + b) / times.length;
        // Only ever step down here, and only when it is well under 30 frames a second.
        if (avg > 38) retune(avg, 30);
        times = [];
      }
    }
    raf = 0;
    if (phase !== 'swallowed' && !settled()) wake();
  };
  const wake = () => {
    if (!raf && inView && !document.hidden) raf = requestAnimationFrame(frame);
  };
  const rest = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };
  new IntersectionObserver(([e]) => {
    inView = e.isIntersecting;
    inView ? wake() : rest();
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => (document.hidden ? rest() : wake()));
  new ResizeObserver(() => (raf ? undefined : draw())).observe(canvas);

  /** Where a ray through this point of the canvas (0..1, from top left) meets the sand. */
  const pick = (u: number, v: number): V2 | null => {
    const x = ((2 * u - 1) * canvas.clientWidth) / canvas.clientHeight;
    const y = 1 - 2 * v;
    const f = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const up = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
    const d = [0, 1, 2].map((i) => x * r[i] + y * up[i] + 1.75 * f[i]);
    const l = Math.hypot(...d);
    for (let t = 2; t < 90; t += 0.15) {
      const q = d.map((c, i) => eye[i] + (c / l) * t);
      if (q[1] < H(q[0], q[2])) return [q[0], q[2]];
    }
    return null;
  };

  wake();
  return {
    low,
    sound,
    get phase() {
      return phase;
    },
    look(x: number, y: number) {
      px = x;
      py = y;
      if (!opt.still) wake();
    },
    setNight(on: boolean) {
      nightTo = on ? 1 : 0;
      wake();
    },
    /** Plant the thumper where the visitor clicked, or somewhere sensible in front of them. */
    plant(u = 0.6, v = 0.8) {
      if (phase !== 'idle') return false;
      const spot = pick(u, v) ?? pick(u, 0.8) ?? [home[0] + 2, home[1] + 10];
      // Keep it close enough to see and far enough not to block the view.
      const dx = spot[0] - eye[0];
      const dz = spot[1] - eye[2];
      const r = Math.hypot(dx, dz);
      const k = clamp(r, 7, 34) / r;
      const x = eye[0] + dx * k;
      const z = eye[2] + dz * k;
      thumper = [x, H(x, z), z];
      beats = 0;
      const a = Math.atan2(x - eye[0], z - eye[2]) * 0.4;
      worm.dir = [-Math.sin(a), -Math.cos(a)];
      from = [eye[0] + Math.sin(a + 0.42) * 250, eye[2] + Math.cos(a + 0.42) * 250];
      mound.x = from[0];
      mound.z = from[1];
      go('calling');
      wake();
      return true;
    },
    reset() {
      planted = 0;
      mound.h = 0;
      yaw = pitch = 0;
      storm = 0;
      go('idle');
      wake();
    },
    /** Development only: jump the clock, draw one frame at a chosen resolution, and time it (ms). */
    seek(seconds: number, res = scale) {
      rest();
      for (let i = 0; i < seconds * 30; i++) step(1 / 30);
      scale = res;
      const px = new Uint8Array(4);
      draw();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const t = performance.now();
      for (let i = 0; i < 6; i++) {
        draw();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      }
      return (performance.now() - t) / 6;
    },
  };
}
