// Draws hundreds of thousands of roads as light, with a camera that can tilt.
// Used by the film and by the page's live map. Positions are Web Mercator,
// relative to an origin; `scale` is screen pixels per world width.
(function () {
  const RAMP = `vec3 ramp(float s){
    vec3 a=vec3(.294,.173,.525),b=vec3(.604,.196,.565),c=vec3(.831,.275,.416),d=vec3(.949,.490,.231),e=vec3(.984,.831,.298);
    if(s<50.)return mix(a,b,clamp((s-35.)/15.,0.,1.)); if(s<60.)return mix(b,c,(s-50.)/10.);
    if(s<70.)return mix(c,d,(s-60.)/10.); return mix(d,e,clamp((s-70.)/10.,0.,1.)); }`;
  const VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec2 q; layout(location=1) in vec4 ab; layout(location=2) in vec2 sc;
  uniform vec2 uC,uRes; uniform float uScale,uPitch,uBear,uD,uW,uGlow,uMin,uMax,uCat; uniform vec4 uRev;
  out float vS; out float vV; out float vA; out float vHalf;
  vec3 P(vec2 p){ vec2 v=(p-uC)*uScale; float c=cos(uBear),s=sin(uBear); v=vec2(c*v.x-s*v.y,s*v.x+c*v.y);
    float d=uD-v.y*sin(uPitch); return vec3(vec2(v.x,v.y*cos(uPitch))*uD/max(d,uD*.12),d); }
  void main(){ vec3 A=P(ab.xy),B=P(ab.zw); vec2 dir=B.xy-A.xy; float L=length(dir); dir=L>.0001?dir/L:vec2(1,0); vec2 n=vec2(-dir.y,dir.x);
    float hi=smoothstep(55.,92.,sc.x); float w=uW*(.65+.7*hi); float half_=w*.5+uGlow*(.45+.75*hi)+1.; vHalf=w*.5;
    vec2 p=mix(A.xy,B.xy,q.x)+dir*(q.x*2.-1.)*min(half_,w)*.5+n*q.y*half_;
    float r=distance(mix(ab.xy,ab.zw,.5),uRev.xy); float front=uRev.z-r; float seen=uRev.z<0.?1.:smoothstep(0.,uRev.w,front);
    float flash=uRev.z<0.?0.:seen*exp(-front/(uRev.w*1.6));
    vA=seen*(.34+.95*hi)*(1.+2.2*flash)*step(uMin,sc.x)*step(sc.x,uMax)*(uCat<0.||sc.y<=uCat+.1?1.:.0);
    vA*=smoothstep(uD*3.4,uD*1.3,max(A.z,B.z));
    if(min(A.z,B.z)<uD*.14||vA<.003)p=vec2(1e5);
    vS=sc.x; vV=q.y*half_; gl_Position=vec4(p.x*2./uRes.x,-p.y*2./uRes.y,0,1); }`;
  const FS = `#version 300 es
  precision highp float; in float vS,vV,vA,vHalf; uniform float uAlpha,uGlow; uniform vec4 uTint; out vec4 o; ${RAMP}
  void main(){ float d=abs(vV); float core=1.-smoothstep(max(vHalf-.7,0.),vHalf+.7,d); float g=uGlow>0.?exp(-d*d/(uGlow*uGlow*.18+.01))*.34:0.;
    vec3 c=mix(ramp(vS),uTint.rgb,uTint.a); float a=(core+g)*vA*uAlpha; o=vec4(c*a,a); }`;
  const sh = (gl, t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  window.Roads = class {
    constructor(canvas, opts) { const gl = (this.gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: !!(opts && opts.keep) })); if (!gl) throw new Error("no webgl2");
      const p = (this.p = gl.createProgram()); gl.attachShader(p, sh(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl, gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      this.u = {}; for (const k of ["uC", "uRes", "uScale", "uPitch", "uBear", "uD", "uW", "uGlow", "uMin", "uMax", "uCat", "uRev", "uAlpha", "uTint"]) this.u[k] = gl.getUniformLocation(p, k);
      this.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW); }
    /** segs: Float32Array of [x0,y0,x1,y1,score,kind] */
    add(segs) { const gl = this.gl, vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, segs, gl.STATIC_DRAW); for (const [i, n, o] of [[1, 4, 0], [2, 2, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 24, o); gl.vertexAttribDivisor(i, 1); }
      gl.bindVertexArray(null); return { vao, n: segs.length / 6 }; }
    clear(r, g, b) { const gl = this.gl; gl.viewport(0, 0, gl.canvas.width, gl.canvas.height); gl.clearColor(r, g, b, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    draw(set, c) { const gl = this.gl, u = this.u, W = c.w ?? gl.canvas.width, H = c.h ?? gl.canvas.height; gl.useProgram(this.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.blendEquation(c.max_ ? gl.MAX : gl.FUNC_ADD);
      gl.uniform2f(u.uC, c.x, c.y); gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uScale, c.scale); gl.uniform1f(u.uPitch, c.pitch || 0); gl.uniform1f(u.uBear, c.bearing || 0); gl.uniform1f(u.uD, H * 1.5);
      gl.uniform1f(u.uW, c.width ?? 1); gl.uniform1f(u.uGlow, c.glow ?? 0); gl.uniform1f(u.uMin, c.min ?? 0); gl.uniform1f(u.uMax, c.max ?? 200); gl.uniform1f(u.uCat, c.cat ?? -1); gl.uniform4f(u.uRev, ...(c.reveal ?? [0, 0, -1, 1])); gl.uniform1f(u.uAlpha, c.alpha ?? 1); gl.uniform4f(u.uTint, ...(c.tint ?? [0, 0, 0, 0]));
      gl.bindVertexArray(set.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, set.n); gl.bindVertexArray(null); }
  };
  /** Where a world point (and a height, in the same units) lands on screen, from the middle. */
  window.projectPoint = (c, H, x, y, z = 0) => { const D = H * 1.5; let vx = (x - c.x) * c.scale, vy = (y - c.y) * c.scale; const cb = Math.cos(c.bearing || 0), sb = Math.sin(c.bearing || 0); [vx, vy] = [cb * vx - sb * vy, sb * vx + cb * vy]; const h = z * c.scale, cp = Math.cos(c.pitch || 0), sp = Math.sin(c.pitch || 0); const d = D - vy * sp - h * cp; return [(vx * D) / d, ((vy * cp - h * sp) * D) / d, D / d]; };
})();
