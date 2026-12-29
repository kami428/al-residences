/* AL — scroll engine. Vanilla, no third parties. */
(function () {
  'use strict';
  var root = document.documentElement;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var small = function () { return window.innerWidth < 861; };
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var seg = function (p, a, b) { return clamp((p - a) / (b - a), 0, 1); };
  // Piecewise-linear map through knots [[x, y], ...]
  var knots = function (p, k) {
    if (p <= k[0][0]) return k[0][1];
    for (var i = 1; i < k.length; i++) if (p <= k[i][0]) {
      var t = (p - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
      return k[i - 1][1] + t * (k[i][1] - k[i - 1][1]);
    }
    return k[k.length - 1][1];
  };
  var vh = window.innerHeight, vw = window.innerWidth;

  /* ---------- Day / night ---------- */
  var toggle = document.querySelector('.theme-toggle');
  function paint(t) {
    root.setAttribute('data-theme', t);
    if (!toggle) return;
    toggle.querySelector('.theme-toggle__label').textContent = t === 'night' ? 'Day' : 'Night';
    toggle.setAttribute('aria-label', t === 'night' ? 'Switch to the day edition' : 'Switch to the night edition');
  }
  paint(root.getAttribute('data-theme') || 'day');
  if (toggle) toggle.addEventListener('click', function () {
    var n = root.getAttribute('data-theme') === 'night' ? 'day' : 'night';
    paint(n); try { localStorage.setItem('al-theme', n); } catch (e) {}
  });

  /* ---------- Scroll-scrubbed films ---------- */
  function Film(section) {
    var c = section.querySelector('.film__canvas');
    this.section = section; this.stage = section.querySelector('.film__stage');
    this.canvas = c; this.ctx = c.getContext('2d');
    this.count = +c.dataset.count; this.base = c.dataset.frames;
    this.frames = new Array(this.count); this.loaded = 0; this.started = false;
    this.cur = 0; this.target = 0; this.zoom = 0; this.anchor = 0.5; this.fx = 0.5; this.fy = null; this.panx = 0.5; this.lastKey = '';
    // Sharp masters stand in for the soft video frames where the camera holds
    var self = this;
    this.hi = null; this.hi0 = null;
    ['hi', 'hi0'].forEach(function (k) {
      if (!c.dataset[k]) return;
      var im = new Image(); im.decoding = 'async';
      im.onload = function () { self[k] = im; self.lastKey = ''; kick(); };
      im.src = c.dataset[k];
    });
  }
  Film.prototype.load = function (onEach) {
    if (this.started) return; this.started = true;
    var self = this, order = [];
    for (var step = 8; step >= 1; step = step >> 1)
      for (var i = 0; i < this.count; i += step) if (order.indexOf(i) < 0) order.push(i);
    var active = 0;
    function store(i, im) { self.frames[i] = im; self.loaded++; self.lastKey = ''; if (onEach) onEach(self); kick(); }
    function next() {
      while (active < 6 && order.length) (function (i) {
        var im = new Image(); active++;
        im.onload = function () {
          var done = function () { active--; store(i, im); next(); };
          if (im.decode) im.decode().then(done, done); else done();
        };
        im.onerror = function () { active--; next(); };
        im.src = self.base + '/' + String(i).padStart(3, '0') + '.webp';
      })(order.shift());
    }
    next();
  };
  Film.prototype.nearest = function (i) {
    if (this.frames[i]) return this.frames[i];
    for (var d = 1; d < this.count; d++) {
      if (this.frames[i - d]) return this.frames[i - d];
      if (this.frames[i + d]) return this.frames[i + d];
    }
    return null;
  };
  Film.prototype.size = function () {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.canvas.clientWidth * dpr);
    this.canvas.height = Math.round(this.canvas.clientHeight * dpr);
    this.lastKey = '';
  };
  Film.prototype.draw = function () {
    var i = Math.round(this.cur), n = this.count - 1;
    var aHi = this.hi ? seg(this.cur, n - 10, n) : 0, aHi0 = this.hi0 ? 1 - seg(this.cur, 0, 4) : 0;
    var key = i + '|' + this.panx.toFixed(3) + '|' + this.zoom.toFixed(4) + '|' + this.anchor.toFixed(3) + '|' + this.fx + '|' + this.fy + '|' + aHi.toFixed(2) + '|' + aHi0.toFixed(2);
    if (key === this.lastKey) return;
    var im = this.nearest(i); if (!im && !this.hi0) return;
    var fy = this.fy == null ? this.anchor : this.fy, ctx = this.ctx;
    if (im && aHi0 < 1 && aHi < 1) paintImg(ctx, this.canvas, im, this.zoom, this.anchor, this.fx, fy, this.panx);
    if (aHi > 0) { ctx.globalAlpha = aHi; paintImg(ctx, this.canvas, this.hi, this.zoom, this.anchor, this.fx, fy, this.panx); ctx.globalAlpha = 1; }
    if (aHi0 > 0) { ctx.globalAlpha = aHi0; paintImg(ctx, this.canvas, this.hi0, this.zoom, this.anchor, this.fx, fy, this.panx); ctx.globalAlpha = 1; }
    this.lastKey = key;
  };

  // Cover-fit an image, then zoom about a focus point (fractions of the image) that stays put on screen.
  function smooth(t) { return t * t * (3 - 2 * t); }
  function paintImg(ctx, cv, im, zoom, anchor, fx, fy, panx) {
    var cw = cv.width, ch = cv.height, iw = im.naturalWidth, ih = im.naturalHeight;
    var s0 = Math.max(cw / iw, ch / ih), s = s0 * (1 + zoom);
    var x0 = (cw - iw * s0) * (panx == null ? 0.5 : panx), y0 = (ch - ih * s0) * anchor;
    var px = x0 + fx * iw * s0, py = y0 + fy * ih * s0;
    ctx.drawImage(im, px - fx * iw * s, py - fy * ih * s, iw * s, ih * s);
  }
  // Where an image point lands on screen (CSS px) at zoom 0
  function screenOf(cv, im, anchor, fx, fy) {
    var cw = cv.clientWidth, ch = cv.clientHeight, iw = im.naturalWidth, ih = im.naturalHeight;
    var s0 = Math.max(cw / iw, ch / ih);
    return { x: (cw - iw * s0) / 2 + fx * iw * s0, y: (ch - ih * s0) * anchor + fy * ih * s0 };
  }

  var films = [].map.call(document.querySelectorAll('.film'), function (s) { return new Film(s); });
  var build = films[0], hall = films[1];

  /* Only work on what is near the screen */
  if ('IntersectionObserver' in window) {
    var vis = new IntersectionObserver(function (es) {
      es.forEach(function (e) { e.target.__active = e.isIntersecting; });
      kick();
    }, { rootMargin: '20% 0px 20% 0px' });
    [].forEach.call(document.querySelectorAll('main > section'), function (s) { vis.observe(s); });
  }
  var isOn = function (el) { return el && (el.__active === undefined || el.__active); };

  /* ---------- Loader ---------- */
  var loaderLine = document.querySelector('.loader__line span');
  var released = false;
  function release() { if (released) return; released = true; root.classList.remove('is-loading'); kick(); }
  if (build) {
    var need = Math.ceil(build.count / 8) + 4;
    build.load(function (f) {
      if (loaderLine) loaderLine.style.transform = 'scaleX(' + clamp(f.loaded / need, 0, 1) + ')';
      if (f.loaded >= need) setTimeout(release, 300);
      if (f.loaded === f.count && hall) hall.load();
    });
    setTimeout(release, 9000);
  } else release();

  /* ---------- Opening: the film seen through the letters ---------- */
  var stage = build && build.stage;
  var NS = 'http://www.w3.org/2000/svg', knock, knockText, knockRect, knockGone = false;
  if (stage) {
    knock = document.createElementNS(NS, 'svg');
    knock.setAttribute('class', 'film__knock'); knock.setAttribute('aria-hidden', 'true');
    knock.innerHTML = '<defs><mask id="al-mask" maskUnits="userSpaceOnUse"><rect width="100%" height="100%" fill="#fff"/><text id="al-text" text-anchor="middle" fill="#000">AL</text></mask></defs><rect id="al-ink" width="100%" height="100%" fill="#121318" mask="url(#al-mask)"/>';
    stage.querySelector('.film__mark').appendChild(knock);
    knockText = knock.querySelector('#al-text'); knockRect = knock.querySelector('#al-ink');
  }
  var origin = { x: 0, y: 0 }, knockW = 0;
  function layoutKnock() {
    if (!knock) return;
    var w = stage.clientWidth, h = stage.clientHeight;
    var fs = Math.min(w * (small() ? 0.64 : 0.48), h * 0.8);
    knockText.removeAttribute('transform');
    knockText.setAttribute('font-size', fs);
    knockText.setAttribute('x', w / 2);
    knockText.setAttribute('y', h / 2 + fs * 0.34);
    // Centre the ink of the letters, not the advance box (the tracking is negative)
    var bb = null; try { bb = knockText.getBBox(); } catch (e) {}
    if (bb && bb.width) {
      knockText.setAttribute('x', (w / 2 + (w / 2 - (bb.x + bb.width / 2))).toFixed(1));
      knockText.setAttribute('y', (h / 2 + fs * 0.34 + (h / 2 - (bb.y + bb.height / 2))).toFixed(1));
    }
    origin.x = w / 2; origin.y = h / 2; knockW = w;
  }

  /* ---------- The house withdraws into the title ---------- */
  var fTitle = stage && stage.querySelector('.film__title'), fPaper = stage && stage.querySelector('.film__paper'), closing = false;
  // The page comes up over the house: its own ground, the title already set on it
  function closeIntoWords(k) {
    if (!fTitle) return;
    var on = k > 0;
    if (on !== closing) { closing = on; build.section.classList.toggle('is-closing', on); }
    if (!on) return;
    var e = k * k * (3 - 2 * k), y = ((1 - e) * stage.clientHeight).toFixed(1);
    fPaper.style.transform = 'translate3d(0,' + y + 'px,0)';
    fTitle.style.transform = 'translate3d(0,' + y + 'px,0)';
  }

  /* ---------- Principles: words light as they are read ---------- */
  [].forEach.call(document.querySelectorAll('.words'), function (el) {
    el.innerHTML = el.textContent.trim().split(/\s+/).map(function (w) { return '<span class="w">' + w + '</span>'; }).join(' ');
  });
  var words = [].slice.call(document.querySelectorAll('.words .w'));
  var principles = document.querySelector('.principles');
  var wordsBox = document.querySelector('.principles__title');

  /* ---------- Reveal on entry ---------- */
  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -12% 0px' }) : null;
  [].forEach.call(document.querySelectorAll('.vow'), function (v, i) { v.style.setProperty('--i', i); if (io) io.observe(v); else v.classList.add('is-in'); });
  [].forEach.call(document.querySelectorAll('.corr__inner > *'), function (el) { el.classList.add('rv'); if (io) io.observe(el); else el.classList.add('is-in'); });

  /* ---------- Craft: full-scale slabs ---------- */
  var craft = document.querySelector('.craft');
  var craftPin = craft && craft.querySelector('.craft__pin');
  var slabs = craft ? [].slice.call(craft.querySelectorAll('.slab')) : [];
  var craftIntro = craft && craft.querySelector('.craft__intro');
  var craftCount = craft && craft.querySelector('.craft__count-n');

  /* ---------- Plan ---------- */
  var plan = document.querySelector('.plan');
  var pg = plan ? {
    grid: plan.querySelector('.plan__grid'),
    walls: [].slice.call(plan.querySelectorAll('.plan__walls path')),
    poche: plan.querySelector('.plan__poche'), hatch: plan.querySelector('.plan__hatch'),
    detail: [].slice.call(plan.querySelectorAll('.plan__detail path')),
    dims: [].slice.call(plan.querySelectorAll('.plan__dims path')),
    labels: plan.querySelector('.plan__labels'), marks: plan.querySelector('.plan__marks')
  } : null;

  /* ---------- Method ---------- */
  var method = document.querySelector('.method');
  var steps = [].slice.call(document.querySelectorAll('.step'));

  /* ---------- Correspondence ---------- */
  var corr = document.querySelector('.corr');
  function sizeCorr() {}

  // Progress over the pinned stretch, excluding a final overlap of `tail` screens
  function pin(el, tail) {
    var r = el.getBoundingClientRect();
    return clamp(-r.top / (r.height - vh * (1 + (tail || 0))), 0, 1);
  }
  function rawp(el) { var r = el.getBoundingClientRect(); return -r.top / (r.height - vh); }
  function prog(el) {
    var r = el.getBoundingClientRect(), span = r.height - vh;
    return span > 0 ? clamp(-r.top / span, 0, 1) : clamp((vh - r.top) / (vh + r.height), 0, 1);
  }

  var chapters = build ? [].slice.call(build.section.querySelectorAll('.chapter')) : [];
  var finale = build && build.section.querySelector('.film__finale');
  var rail = build && build.section.querySelector('.film__rail');
  var ticks = rail ? [].slice.call(rail.querySelectorAll('.film__rail-tick')).map(function (t) { return { el: t, at: parseFloat(t.style.getPropertyValue('--at')) }; }) : [];
  var hint = build && build.section.querySelector('.film__hint');
  var hallLines = hall ? [].slice.call(hall.section.querySelectorAll('.hall__line')) : [];
  var inRange = function (el, p) { return p >= +el.dataset.from && p <= +el.dataset.to; };

  var ticking = false;
  function frame() {
    ticking = false;
    var moving = false;

    var dark = false, Y = 40;
    var covers = function (r) { return r.top <= Y && r.bottom > Y; };
    /* Build film */
    if (build && isOn(build.section)) {
      var br = build.section.getBoundingClientRect();
      var tail = 1.1;                         // screens kept after the story for the closing
      var p = pin(build.section, tail);       // story timeline
      var run = br.height - vh, story = run - tail * vh, done = clamp(-br.top, 0, run);
      // The closing starts while the finale is still being read: the page rises over the house.
      var k = seg(done, story * 0.85, run);
      build.section.style.setProperty('--k', k.toFixed(4));
      closeIntoWords(k);
      if (covers(br) && k < 0.93) dark = true;
      // Land passes quickly; the floating assembly is brief; the finished house is held.
      build.target = knots(p, [[0.05, 0], [0.13, 38], [0.42, 86], [0.5, 118], [0.8, 159]]);
      build.anchor = 0.62 - 0.12 * seg(p, 0.02, 0.13);
      build.fx = 0.5; build.fy = null;
      build.zoom = 0.18 * (1 - seg(p, 0.02, 0.13));
      build.canvas.style.animation = p > 0.85 ? 'none' : '';
      if (knock) {
        if (stage.clientWidth !== knockW) layoutKnock();
        var gone = p >= 0.1;
        if (gone !== knockGone) { knockGone = gone; knock.style.display = gone ? 'none' : ''; }
        if (!gone) {
          // Straight towards the viewer, about the centre of the screen. The ink thins as the letters pass.
          var kk = seg(p, 0, 0.1), s = 1 + Math.pow(kk, 2.2) * 11;
          knockText.setAttribute('transform', 'translate(' + origin.x + ' ' + origin.y + ') scale(' + s + ') translate(' + (-origin.x) + ' ' + (-origin.y) + ')');
          knockRect.style.opacity = (1 - seg(kk, 0.5, 0.95)).toFixed(3);
        }
      }
      if (hint) hint.style.opacity = p > 0.01 ? 0 : 1;
      chapters.forEach(function (c) { c.classList.toggle('is-on', inRange(c, p)); });
      if (finale) finale.classList.toggle('is-on', p > 0.78);   // stays until the closing takes it away
      build.section.style.setProperty('--fin', (seg(p, 0.7, 0.8) * (1 - seg(p, 0.9, 0.97))).toFixed(3));
      if (rail) { rail.style.setProperty('--p', seg(p, 0.05, 1).toFixed(4)); ticks.forEach(function (t) { t.el.classList.toggle('is-past', p >= t.at); }); }
      if (p > 0.6 && hall) hall.load();
    }

    /* Hall: arrives as a print, fills the screen, the oak doors open, the walk ends in the far window's light */
    if (hall) {
      var hr = hall.section.getBoundingClientRect();
      var hp = (-hr.top) / (hr.height - vh);
      if (hr.top < vh * 2) hall.load();
      var ent = seg((vh - hr.top) / vh, 0, 1); ent = 1 - Math.pow(1 - ent, 2);
      hall.stage.style.setProperty('--ent', (small() ? 0.84 : 0.7) + (1 - (small() ? 0.84 : 0.7)) * ent);
      hall.target = knots(hp, [[0.04, 0], [0.4, 104], [0.9, hall.count - 1]]);
      hallLines.forEach(function (l) { l.classList.toggle('is-on', inRange(l, hp)); });
      hall.fx = 0.5; hall.fy = 0.5;
      // phones see a narrow slice of the frame: start on the jamb and the bronze pull, follow the opening to the centre
      hall.panx = small() ? 0.25 + 0.25 * smooth(seg(hp, 0.16, 0.5)) : 0.5;
      hall.zoom = Math.pow(seg(hp, 0.86, 1), 1.6) * 0.5;
      hall.stage.style.setProperty('--flash', Math.pow(seg(hp, 0.87, 0.985), 1.3).toFixed(4));
      hall.stage.style.visibility = hp >= 0.999 ? 'hidden' : '';
      if (covers(hr) && hp < 0.9) dark = true;
    }

    films.forEach(function (f) {
      if (!isOn(f.section)) return;
      var d = f.target - f.cur;
      f.cur = reduce ? f.target : f.cur + d * 0.16;
      if (Math.abs(d) > 0.05) moving = true; else f.cur = f.target;
      f.draw();
    });

    /* Principles */
    if (wordsBox && isOn(principles)) {
      var r = wordsBox.getBoundingClientRect();
      var lit = Math.round(clamp((vh * 0.85 - r.top) / (vh * 0.55), 0, 1) * words.length);
      words.forEach(function (w, i) { w.classList.toggle('is-lit', i < lit); });
    }

    /* Craft: the window's light settles into the marble; the others open from a lit joint */
    if (craft) {
      var cp = pin(craft, 0), n = slabs.length, span = 0.25, cur = 0;
      var crr = craft.getBoundingClientRect();
      if (covers(crr) && cp > 0.05) dark = true;
      craftPin.style.setProperty('--cf', (1 - Math.pow(seg(cp, 0, 0.07), 0.8)).toFixed(4));
      slabs.forEach(function (sl, i) {
        var a = 0.16 + i * span;
        var open = i === 0 ? 1 : seg(cp, a - 0.07, a + 0.03);
        var local = seg(cp, a - 0.07, a + span);
        var after = i < n - 1 ? seg(cp, a + span - 0.07, a + span + 0.03) : 0;   // being covered by the next one
        sl.style.setProperty('--o', (1 - Math.pow(open, 0.9)).toFixed(4));
        // one direction only: a slow push in
        sl.style.setProperty('--z', i === 0 ? (1.16 - seg(cp, 0, a + span) * 0.16).toFixed(4) : (1.32 - local * 0.32).toFixed(4));
        sl.style.setProperty('--sweep', local.toFixed(4));
        sl.style.setProperty('--dim', (i === 0 ? seg(cp, 0.05, 0.09) * (1 - seg(cp, 0.13, 0.17)) : 0) + after * 0.6);
        if (cp >= a + 0.02) cur = i;
      });
      slabs[0].style.setProperty('--g0', seg(cp, 0.04, 0.09).toFixed(3));
      // Closing: the three materials set side by side, a triptych above the sentence
      var tri = seg(cp, 0.84, 0.93); tri = tri * tri * (3 - 2 * tri);
      var W = craftPin.clientWidth, H = craftPin.clientHeight, M = parseFloat(getComputedStyle(craftPin).paddingLeft) || 0;
      var mg = small() ? 20 : Math.max(20, Math.min(72, W * 0.04)), gap = small() ? 8 : W * 0.016;
      var top = H * (small() ? 0.2 : 0.15), bot = H * (small() ? 0.46 : 0.34), cw = (W - 2 * mg - 2 * gap) / 3;
      craftPin.style.setProperty('--pb', (bot / H * 100).toFixed(2) + 'vh');
      craftPin.style.setProperty('--gap', gap.toFixed(1) + 'px');
      craftPin.style.setProperty('--tb', ((bot - 0) / 2 + 0).toFixed(0) + 'px');
      slabs.forEach(function (sl, i) {
        sl.style.setProperty('--tri', tri.toFixed(4));
        if (tri > 0) {
          var Lx = mg + i * (cw + gap), Rx = W - Lx - cw;
          sl.style.clipPath = 'inset(' + (top * tri).toFixed(1) + 'px ' + (Rx * tri).toFixed(1) + 'px ' + (bot * tri).toFixed(1) + 'px ' + (Lx * tri).toFixed(1) + 'px)';
          sl.style.setProperty('--tx', (((Lx + cw / 2) - W / 2) * tri).toFixed(1) + 'px');
          sl.style.setProperty('--dim', (parseFloat(sl.style.getPropertyValue('--dim')) || 0) * (1 - tri));
        } else { sl.style.clipPath = ''; sl.style.setProperty('--tx', '0px'); }
        sl.classList.toggle('is-on', i === cur && cp > 0.17 && cp < 0.84);
      });
      if (craftCount) craftCount.textContent = '0' + (cur + 1);
      craftIntro.style.setProperty('--io', (seg(cp, 0.06, 0.09) * (1 - seg(cp, 0.13, 0.16))).toFixed(3));
      craftIntro.style.setProperty('--iy', (-seg(cp, 0.1, 0.16) * 60).toFixed(1) + 'px');
      craftPin.style.setProperty('--oo', seg(cp, 0.9, 0.96).toFixed(3));
    }

    /* Plan: on the same ink, the drawing is made line by line, then sealed */
    if (pg) {
      var plr = plan.getBoundingClientRect();
      if (covers(plr)) dark = true;
      var pp = pin(plan, 0);
      plan.style.setProperty('--ti', seg((vh - plr.top) / vh, 0.35, 1).toFixed(3));
      plan.style.setProperty('--cam', seg(pp, 0, 0.9).toFixed(4));
      pg.grid.style.setProperty('--g', seg(pp, 0, 0.06).toFixed(3));
      pg.walls.forEach(function (el, i) { el.style.setProperty('--d', seg(pp, 0.02 + i * 0.035, 0.16 + i * 0.035).toFixed(4)); });
      var f = seg(pp, 0.32, 0.4).toFixed(3);
      pg.poche.style.setProperty('--f', f); pg.hatch.style.setProperty('--f', f);
      pg.detail.forEach(function (el, i) { el.style.setProperty('--d', seg(pp, 0.38 + i * 0.03, 0.52 + i * 0.03).toFixed(4)); });
      var l = seg(pp, 0.56, 0.64).toFixed(3);
      pg.labels.style.setProperty('--l', l); pg.marks.style.setProperty('--l', l);
      pg.dims.forEach(function (el, i) { el.style.setProperty('--d', seg(pp, 0.6 + i * 0.05, 0.72 + i * 0.05).toFixed(4)); });
      plan.style.setProperty('--mat', seg(pp, 0.7, 0.84).toFixed(3));
      plan.style.setProperty('--s', seg(pp, 0.86, 0.94).toFixed(3));
    }

    /* Method: the file of six steps passes left; the counter rolls */
    if (method && steps.length) {
      var mr = method.getBoundingClientRect();
      if (covers(mr)) dark = true;
      var mp = pin(method, 0), N = steps.length;
      var raw = clamp((mp - 0.04) / 0.92, 0, 1) * (N - 1), base = Math.floor(raw), fr = smooth(seg(raw - base, 0.22, 0.82));
      var pos = Math.min(base + fr, N - 1);   // each card rests in place before the file moves on
      var stepW = steps[0].offsetWidth + (steps.length > 1 ? steps[1].offsetLeft - steps[0].offsetLeft - steps[0].offsetWidth : 0);
      method.style.setProperty('--tx', (-pos * stepW).toFixed(1) + 'px');
      steps.forEach(function (s, i) {
        var d = i - pos, ad = Math.abs(d);
        s.style.setProperty('--so', (d < 0 ? 1 - Math.min(ad * 1.15, 1) : 1 - Math.min(ad, 1.6) * 0.42).toFixed(3));
        s.style.setProperty('--sa', (1 - Math.min(ad, 1)).toFixed(3));
      });
      var best = clamp(Math.round(pos), 0, N - 1);
      method.style.setProperty('--step', best);
      method.style.setProperty('--mp', mp.toFixed(4));
    }

    /* Correspondence: the house rises out of the ink and its lights come on */
    if (corr) {
      var cr = corr.getBoundingClientRect();
      var ce = clamp((vh - cr.top) / vh, 0, 1);
      if (covers(cr)) dark = true;
      corr.style.setProperty('--lit', Math.pow(seg(ce, 0.35, 1), 1.2).toFixed(4));
      corr.style.setProperty('--cz', (1.1 - ce * 0.06).toFixed(4));
      corr.classList.toggle('is-lit', ce > 0.85);
    }

    root.classList.toggle('on-film', dark);
    if (moving) kick();
  }
  function kick() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }

  var lastW = 0, lastH = 0;
  function resize(force) {
    var w = window.innerWidth, h = window.innerHeight;
    // Mobile URL bars change the height constantly; only rebuild for real changes.
    if (force !== true && w === lastW && Math.abs(h - lastH) < 150) { vh = h; kick(); return; }
    lastW = w; lastH = h; vw = w; vh = h;
    films.forEach(function (f) { f.size(); });
    layoutKnock(); sizeCorr(); kick();
  }
  window.addEventListener('scroll', kick, { passive: true });
  window.addEventListener('hashchange', kick);
  window.addEventListener('resize', resize);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { resize(true); });
  window.addEventListener('load', function () { resize(true); });
  resize(true);
})();
