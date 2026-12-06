                                                                                                                                                                                   
  
                                                                           
                                                                           
                                                                          
                                                                      
  
                                     
                                                                                    
                                                                             
                                                                                
                                                                            
                                                                            
                                                                                 
  
                                                                          
                           

import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion, readHexToken, readRgbToken } from './activityBus';

const SIM_SCALE = 0.6;                                                 
const MAX_DPR = 1.5;

const VERT = `#version 300 es
void main() {
  // Fullscreen triangle from gl_VertexID — no buffers needed.
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
out vec4 fragColor;
uniform vec2 u_res;       // backing-store pixels
uniform float u_time;     // energy-scaled flow clock (seconds)
uniform float u_energy;   // 0..1 global agent energy
uniform vec3 u_deep;      // bedrock ink
uniform vec3 u_glow;      // ambient caustic tint
uniform vec3 u_cur;       // The Current's hue
uniform vec3 u_abyss;     // cold under-light rising off the pool floor

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1, 0));
  float c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p = r * p * 2.03; a *= 0.5; }
  return v;
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  vec2 asp = vec2(u_res.x / u_res.y, 1.0);
  vec2 p = uv * asp;
  float t = u_time * 0.05;

  // ── Domain-warped medium: two fbm passes warp a third — laminar drift at
  //    rest, visibly livelier as u_time accelerates with energy.
  vec2 q = p * 2.6;
  vec2 warp = vec2(fbm(q + vec2(t, -t * 0.7)), fbm(q + vec2(-t * 0.8, t * 0.6)));
  float density = fbm(q + 1.8 * warp + vec2(0.0, t * 0.5));

  // ── Caustics: thresholded counter-warped fbm → thin specular light bands.
  float ca = fbm(q * 1.7 - 2.2 * warp + vec2(t * 1.4, -t));
  float caustic = pow(smoothstep(0.58, 0.92, ca), 3.0);

  // Substrate only. Peak agent work must NOT compete with The Current's one
  // tension/refraction signature — energy may slightly warm the medium, never
  // spike caustics into a second event system. Idle stays calm.
  float energy = clamp(u_energy, 0.0, 1.0);
  float substrate = energy * 0.35;
  vec3 col = u_deep;
  col += u_glow * (0.10 + 0.08 * substrate) * density;
  col += u_cur * caustic * (0.05 + 0.06 * substrate);

  // Cold under-light off the pool floor (uv.y = 0 is the bottom in GL):
  // a second hue so depth reads as DEPTH, with only a soft work-time lift.
  float floorGlow = smoothstep(0.85, 0.0, uv.y);
  col += u_abyss * floorGlow * (0.03 + 0.04 * substrate) * (0.35 + 0.65 * density);

  // Vignette so the pool darkens toward its shores.
  float vg = smoothstep(1.25, 0.45, length(uv - 0.5) * 1.6);
  col *= mix(0.72, 1.0, vg);
  fragColor = vec4(col, 1.0);
}`;

export interface LiquidFieldProps {
                                                            
  energy: number;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

   
                                                                             
                                                                 
   
export function LiquidField({ energy }: LiquidFieldProps) {
  const reduced = usePrefersReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fallback, setFallback] = useState(false);
  const energyRef = useRef(energy);
  energyRef.current = energy;

  useEffect(() => {
    if (reduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) {
      setFallback(true);
      return;
    }

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram();
    if (!vs || !fs || !prog) {
      setFallback(true);
      return;
    }
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      setFallback(true);
      return;
    }
    gl.useProgram(prog);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uEnergy = gl.getUniformLocation(prog, 'u_energy');
    const uDeep = gl.getUniformLocation(prog, 'u_deep');
    const uGlow = gl.getUniformLocation(prog, 'u_glow');
    const uCur = gl.getUniformLocation(prog, 'u_cur');
    const uAbyss = gl.getUniformLocation(prog, 'u_abyss');

                                                                             
    const deep = readHexToken(canvas, '--pool-depth', [0.012, 0.024, 0.031]);
    const glow = readRgbToken(canvas, '--pool-glow-rgb', [0.36, 0.7, 0.7]);
    const cur = readRgbToken(canvas, '--pool-current-rgb', [0.48, 0.83, 0.78]);
    const abyss = readRgbToken(canvas, '--pool-abyss-rgb', [0.38, 0.5, 0.82]);
    gl.uniform3f(uDeep, deep[0], deep[1], deep[2]);
    gl.uniform3f(uGlow, glow[0], glow[1], glow[2]);
    gl.uniform3f(uCur, cur[0], cur[1], cur[2]);
    gl.uniform3f(uAbyss, abyss[0], abyss[1], abyss[2]);

    let flowClock = 0;                                                 

                                                                                                                          
    const resize = () => {
      const b = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const w = Math.max(2, Math.round(b.width * dpr * SIM_SCALE));
      const h = Math.max(2, Math.round(b.height * dpr * SIM_SCALE));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

                                                                                    
    let raf = 0;
    let lost = false;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (lost || document.hidden) {
        last = now;
        return;
      }
                                                     
                                                                      
                                                                           
                                                     
      const calm = energyRef.current < 0.02;
      const interval = document.hasFocus() ? (calm ? 50 : 0) : 33;
      acc += now - last;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (interval > 0 && acc < interval) return;
      acc = 0;

                                                                             
                                                              
      flowClock += dt * (0.08 + 1.55 * Math.min(1, energyRef.current));

      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, flowClock);
      gl.uniform1f(uEnergy, Math.min(1, energyRef.current));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    raf = requestAnimationFrame(frame);

    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      setFallback(true);                                                  
    };
    canvas.addEventListener('webglcontextlost', onLost);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      try {
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.deleteVertexArray(vao);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
                                         
      }
    };
  }, [reduced]);

                                                                             
  if (reduced || fallback) {
    return <div className="pool-field pool-field-static" aria-hidden="true" />;
  }
  return <canvas ref={canvasRef} className="pool-field pool-field-canvas" aria-hidden="true" />;
}

export default LiquidField;
