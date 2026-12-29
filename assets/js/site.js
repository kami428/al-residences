(function () {
  'use strict';

  var root = document.documentElement;
  var meta = document.getElementById('theme-color');
  var toggle = document.querySelector('.theme-toggle');
  var label = toggle && toggle.querySelector('.theme-toggle__label');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- Day / night ---- */
  function paint(theme) {
    root.setAttribute('data-theme', theme);
    if (meta) meta.setAttribute('content', theme === 'night' ? '#343946' : '#e8e6d9');
    if (toggle) {
      label.textContent = theme === 'night' ? 'Day' : 'Night';
      toggle.setAttribute('aria-label', theme === 'night' ? 'Switch to the day edition' : 'Switch to the night edition');
    }
  }
  paint(root.getAttribute('data-theme') || 'day');

  if (toggle) {
    toggle.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'night' ? 'day' : 'night';
      paint(next);
      try { localStorage.setItem('al-theme', next); } catch (e) {}
    });
  }

  /* ---- Raking light follows the hand, slowly ---- */
  var light = document.querySelector('.hero__light');
  var hero = document.querySelector('.hero');
  if (light && hero && !reduce && window.matchMedia('(pointer: fine)').matches) {
    var tx = 34, ty = 30, x = 34, y = 30, raf = null;
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      tx = 20 + ((e.clientX - r.left) / r.width) * 40;
      ty = 18 + ((e.clientY - r.top) / r.height) * 30;
      if (!raf) raf = requestAnimationFrame(step);
    });
    function step() {
      x += (tx - x) * 0.04;
      y += (ty - y) * 0.04;
      light.style.setProperty('--lx', x.toFixed(2) + '%');
      light.style.setProperty('--ly', y.toFixed(2) + '%');
      raf = (Math.abs(tx - x) > 0.05 || Math.abs(ty - y) > 0.05) ? requestAnimationFrame(step) : null;
    }
  }

  if (!('IntersectionObserver' in window)) return;

  /* ---- Method: the step being read stands in the light ---- */
  var steps = document.querySelector('.steps');
  if (steps && !reduce) {
    var items = Array.prototype.slice.call(steps.querySelectorAll('.step'));
    var current = null;
    var so = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) current = en.target;
      });
      if (current) {
        steps.classList.add('is-tracking');
        items.forEach(function (it) { it.classList.toggle('is-current', it === current); });
      }
    }, { rootMargin: '-45% 0px -45% 0px', threshold: 0 });
    items.forEach(function (it) { so.observe(it); });

    var leave = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) {
          steps.classList.remove('is-tracking');
          items.forEach(function (it) { it.classList.remove('is-current'); });
          current = null;
        }
      });
    }, { threshold: 0 });
    leave.observe(steps);
  }
})();
