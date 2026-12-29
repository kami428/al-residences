/* AL — the living emboss.
   The monogram is drawn as a height field, pressed into the paper and lit by a
   slow raking light. WebGL2 only; without it the static plates stay in place. */
(function () {
  'use strict';

  var hero = document.querySelector('.hero');
  var canvas = document.querySelector('.hero__relief');
  if (!hero || !canvas) return;

  var gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false });
  if (!gl) return;

  var root = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(pointer: fine)').matches;
  var floatTargets = !!gl.getExtension('EXT_color_buffer_float');

  /* ---------- shaders ---------- */

  var VERT = '#version 300 es\n' +
    'in vec2 p; out vec2 uv;\n' +
    'void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';

  // Separable Gaussian: the bevel of the press.
  var BLUR = '#version 300 es\nprecision highp float;\n' +
    'in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 dir; uniform float sigma;\n' +
    'void main(){\n' +
    '  float acc = 0.0, wsum = 0.0;\n' +
    '  for (int i = -24; i <= 24; i++) {\n' +
    '    float x = float(i) * sigma / 8.0;\n' +
    '    float w = exp(-0.5 * (x * x) / (sigma * sigma));\n' +
    '    acc += texture(src, uv + dir * x).r * w; wsum += w;\n' +
    '  }\n' +
    '  o = vec4(acc / wsum, 0.0, 0.0, 1.0);\n' +
    '}';

  var SHADE = '#version 300 es\nprecision highp float;\n' +
    'in vec2 uv; out vec4 o;\n' +
    'uniform sampler2D hmap, paperDay, paperNight;\n' +
    'uniform vec2 res, tile; uniform vec3 L; uniform float strength, night, depth;\n' +
    'float H(vec2 q){ return smoothstep(0.06, 0.94, texture(hmap, q).r); }\n' +
    'void main(){\n' +
    '  vec2 px = 1.0 / res;\n' +
    '  vec2 tuv = gl_FragCoord.xy / tile; tuv.y = 1.0 - tuv.y;\n' +
    '  vec3 aD = texture(paperDay, tuv).rgb, aN = texture(paperNight, tuv).rgb;\n' +
    '  vec3 albedo = mix(aD, aN, night);\n' +
    '  float h = H(uv) * strength;\n' +
    '  float dx = (H(uv + vec2(px.x, 0.0)) - H(uv - vec2(px.x, 0.0))) * strength;\n' +
    '  float dy = (H(uv + vec2(0.0, px.y)) - H(uv - vec2(0.0, px.y))) * strength;\n' +
    '  vec3 N = normalize(vec3(-dx * depth, -dy * depth, 1.0));\n' +
    '  vec3 l = normalize(L);\n' +
    '  float lit = dot(N, l) - l.z;\n' +                       // 0 on flat paper
    '  float shade = 1.0 + lit * mix(0.62, 0.85, night);\n' +
    // Soft self-shadow: the raised paper hides the light from its lee side.
    '  vec2 back = normalize(l.xy) * px * 2.5;\n' +
    '  float occ = 0.0;\n' +
    '  for (int i = 1; i <= 6; i++) { occ = max(occ, H(uv + back * float(i)) * strength - h - 0.16 * float(i)); }\n' +
    '  shade *= 1.0 - clamp(occ * 0.9, 0.0, 0.16);\n' +
    // A whisper of sheen on the lit shoulders, cooler at night.
    '  float sheen = pow(max(dot(reflect(-l, N), vec3(0.0, 0.0, 1.0)), 0.0), 18.0) * length(vec2(dx, dy)) * 3.0;\n' +
    '  vec3 tint = mix(vec3(1.0, 0.99, 0.96), vec3(0.86, 0.92, 1.05), night);\n' +
    '  vec3 col = albedo * shade + sheen * tint * mix(0.025, 0.03, night);\n' +
    // Moonlight catches the lit shoulders; the shadow side sinks a little deeper.
    '  col += tint * max(lit, 0.0) * 0.16 * night;\n' +
    '  col *= 1.0 + min(lit, 0.0) * 0.35 * night;\n' +
    '  o = vec4(col, 1.0);\n' +
    '}';

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(frag) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'p');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  var blurProg, shadeProg;
  try { blurProg = program(BLUR); shadeProg = program(SHADE); } catch (e) { return; }

  var quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function texture(w, h, wrap, filter) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter || gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE);
    return t;
  }

  /* ---------- paper ---------- */

  var paper = { day: null, night: null };
  function loadPaper(key, url) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        var t = texture(0, 0, gl.MIRRORED_REPEAT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        paper[key] = t; paper[key + 'Size'] = [img.naturalWidth, img.naturalHeight];
        resolve();
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  /* ---------- the letters as a height field ---------- */

  var W = 0, H = 0, dpr = 1, hmap = null, fboA = null, fboB = null, texA = null, texB = null;
  var maskCanvas = document.createElement('canvas');

  // Size the pair by its real drawn width, so it holds the sheet at any viewport.
  function layout(cw, ch) {
    var c = maskCanvas.getContext('2d');
    c.font = '400 100px "Source Serif 4", Georgia, serif';
    var a = c.measureText('A').width, l = c.measureText('L').width;
    var ratio = (a + l - a * 0.2) / 100;
    var mobile = cw < 700;
    var em = mobile ? Math.min(cw * 0.9 / ratio, ch * 0.34 / 0.66)
                    : Math.min(cw * 0.6 / ratio, ch * 0.54 / 0.66);
    var baseline = ch * (mobile ? 0.5 : 0.68);
    return { em: em, baseline: baseline };
  }

  function buildHeight() {
    var cw = hero.clientWidth, ch = hero.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    W = Math.round(cw * dpr); H = Math.round(ch * dpr);
    canvas.width = W; canvas.height = H;

    var lay = layout(cw, ch);
    var em = lay.em * dpr, base = lay.baseline * dpr;

    maskCanvas.width = W; maskCanvas.height = H;
    var c = maskCanvas.getContext('2d');
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff';
    c.font = '400 ' + em + 'px "Source Serif 4", Georgia, serif';
    c.textBaseline = 'alphabetic';
    var mA = c.measureText('A'), mL = c.measureText('L');
    // The L leans into the A, as on the comp's seal.
    var overlap = mA.width * 0.2;
    var total = mA.width + mL.width - overlap;
    var x0 = (W - total) / 2;
    c.fillText('A', x0, base);
    c.fillText('L', x0 + mA.width - overlap, base);

    // Share the geometry with CSS so the object can stand in front of the letters.
    var cap = (mA.actualBoundingBoxAscent || em * 0.66) / dpr;
    hero.style.setProperty('--al-left', (x0 / dpr).toFixed(1) + 'px');
    hero.style.setProperty('--al-width', (total / dpr).toFixed(1) + 'px');
    hero.style.setProperty('--al-base', (base / dpr).toFixed(1) + 'px');
    hero.style.setProperty('--al-cap', cap.toFixed(1) + 'px');
    hero.classList.add('has-geometry');

    var fmt = floatTargets ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    [hmap, texA, texB].forEach(function (t) { if (t) gl.deleteTexture(t); });
    [fboA, fboB].forEach(function (f) { if (f) gl.deleteFramebuffer(f); });

    hmap = texture();
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

    texA = texture(); gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], W, H, 0, fmt[1], fmt[2], null);
    texB = texture(); gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], W, H, 0, fmt[1], fmt[2], null);
    fboA = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texA, 0);
    fboB = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texB, 0);

    // Two passes: mask -> A (horizontal) -> B (vertical). B is the height field.
    var sigma = em * 0.0085;
    gl.useProgram(blurProg);
    gl.viewport(0, 0, W, H);
    gl.uniform1f(gl.getUniformLocation(blurProg, 'sigma'), sigma);
    gl.uniform1i(gl.getUniformLocation(blurProg, 'src'), 0);
    gl.activeTexture(gl.TEXTURE0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fboA);
    gl.bindTexture(gl.TEXTURE_2D, hmap);
    gl.uniform2f(gl.getUniformLocation(blurProg, 'dir'), 1 / W, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fboB);
    gl.bindTexture(gl.TEXTURE_2D, texA);
    gl.uniform2f(gl.getUniformLocation(blurProg, 'dir'), 0, 1 / H);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    depthScale = sigma * 0.32;
  }

  /* ---------- light ---------- */

  var depthScale = 1;
  var u = {};
  ['hmap', 'paperDay', 'paperNight', 'res', 'tile', 'L', 'strength', 'night', 'depth'].forEach(function (k) {
    u[k] = gl.getUniformLocation(shadeProg, k);
  });

  var start = performance.now();
  var night = root.getAttribute('data-theme') === 'night' ? 1 : 0, nightTarget = night;
  var px = 0, py = 0, tx = 0, ty = 0;
  var visible = true, raf = null, ready = false;

  function frame(now) {
    raf = null;
    if (!texB || !paper.daySize || !paper.night) return;
    var t = (now - start) / 1000;
    var arrive = reduce ? 1 : Math.min(1, t / 2.8);
    var strength = 1 - Math.pow(1 - arrive, 3);

    night += (nightTarget - night) * (reduce ? 1 : 0.06);
    px += (tx - px) * 0.035; py += (ty - py) * 0.035;

    // One slow rake across the sheet, nudged by the hand.
    var sweep = reduce ? 0 : Math.sin(t * 2 * Math.PI / 26);
    var ang = (148 + sweep * 16 + px * 22) * Math.PI / 180;   // from the upper left
    var elev = 0.42 + py * 0.08;
    var L = [Math.cos(ang), Math.sin(ang), elev];

    gl.useProgram(shadeProg);
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texB);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, paper.day);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, paper.night);
    gl.uniform1i(u.hmap, 0); gl.uniform1i(u.paperDay, 1); gl.uniform1i(u.paperNight, 2);
    gl.uniform2f(u.res, W, H);
    gl.uniform2f(u.tile, paper.daySize[0] * dpr, paper.daySize[1] * dpr);
    gl.uniform3f(u.L, L[0], L[1], L[2]);
    gl.uniform1f(u.strength, strength);
    gl.uniform1f(u.night, night);
    gl.uniform1f(u.depth, depthScale);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // The stone sits nearer the eye than the paper: it drifts further with the hand and the page.
    var sy = Math.min(window.scrollY || 0, hero.clientHeight);
    hero.style.setProperty('--ox', (px * -14).toFixed(2) + 'px');
    hero.style.setProperty('--oy', (py * -8 - sy * 0.12).toFixed(2) + 'px');

    if (!ready) { ready = true; hero.classList.add('relief-ready'); }

    var settling = Math.abs(nightTarget - night) > 0.002 || Math.abs(tx - px) > 0.002 || Math.abs(ty - py) > 0.002;
    if (visible && (!reduce || settling || arrive < 1)) schedule();
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }

  /* ---------- wiring ---------- */

  var fontReady = document.fonts && document.fonts.load
    ? document.fonts.load('400 200px "Source Serif 4"') : Promise.resolve();

  Promise.all([
    fontReady,
    loadPaper('day', 'assets/plates/paper-day-tile.jpg'),
    loadPaper('night', 'assets/plates/paper-night-tile.jpg')
  ]).then(function () {
    buildHeight();
    start = performance.now();
    schedule();
  }).catch(function () { /* the static plates remain */ });

  var resizeT = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeT);
    resizeT = setTimeout(function () { if (paper.day) { buildHeight(); schedule(); } }, 160);
  });

  new MutationObserver(function () {
    nightTarget = root.getAttribute('data-theme') === 'night' ? 1 : 0;
    schedule();
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  if (fine && !reduce) {
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      schedule();
    });
  }

  window.addEventListener('scroll', schedule, { passive: true });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (en) {
      visible = en[0].isIntersecting;
      if (visible) schedule();
    }).observe(hero);
  }

  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); hero.classList.remove('relief-ready'); });
})();
