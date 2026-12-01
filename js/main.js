(function () {
  'use strict';
  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasGsap = typeof window.gsap !== 'undefined' && typeof window.ScrollTrigger !== 'undefined';
  if (hasGsap && !reduced) root.classList.add('anim');

  /* ---------- numbers: decimals with the separator of the current language ---------- */
  function formatNum(v, el) {
    const dec = +(el.dataset.dec || 0);
    const s = dec ? v.toFixed(dec) : String(Math.round(v));
    return root.lang === 'it' ? s.replace('.', ',') : s;
  }
  function refreshNums() {
    document.querySelectorAll('.num').forEach(function (el) {
      const shown = parseFloat(el.textContent.replace(',', '.'));
      if (Number.isFinite(shown)) el.textContent = formatNum(shown, el);
    });
  }

  /* ---------- language ---------- */
  const labels = { it: { Ovale: 'Ovale', Rettangolo: 'Rettangolo', circuit: 'Circuito' }, en: { Ovale: 'Oval', Rettangolo: 'Rectangle', circuit: 'Track' } };
  function setLang(l) {
    root.lang = l;
    try { localStorage.setItem('lang', l); } catch (e) { /* storage unavailable */ }
    document.title = l === 'it' ? "Mario Simone — Ingegnere dell'Automazione" : 'Mario Simone — Automation Engineer';
    updateReelLabel();
    refreshNums();
    if (hasGsap) ScrollTrigger.refresh();
  }
  document.getElementById('langBtn').addEventListener('click', function () { setLang(root.lang === 'it' ? 'en' : 'it'); });
  refreshNums();

  /* ---------- nav: hide on scroll down, progress bar ---------- */
  const nav = document.getElementById('nav'), bar = document.getElementById('progress');
  let lastY = window.scrollY, ticking = false;
  function onScroll() {
    const y = window.scrollY, max = document.documentElement.scrollHeight - window.innerHeight;
    nav.classList.toggle('is-scrolled', y > 10);
    if (Math.abs(y - lastY) > 6) { nav.classList.toggle('is-hidden', y > lastY && y > 400); lastY = y; }
    bar.style.transform = 'scaleX(' + (max > 0 ? y / max : 0) + ')';
    ticking = false;
  }
  window.addEventListener('scroll', function () { if (!ticking) { requestAnimationFrame(onScroll); ticking = true; } }, { passive: true });
  onScroll();

  /* ---------- point clouds ---------- */
  try {
    if (window.PointCloudRobot) {
      const hero = document.getElementById('heroCloud');
      const small = window.innerWidth < 760;
      const heroCloud = new PointCloudRobot(hero, small
        ? { offsetX: 0.02, offsetY: 0.16, scale: 1.5, dist: 2.5, density: 0.7 }
        : { offsetX: 0.22, offsetY: 0.06, scale: 1.75, dist: 3.1, pitch: 0.26 });
      heroCloud.start();
    }
  } catch (err) { /* the hero cloud must never stop the rest of the page */ }

  /* ---------- line-follower reel ---------- */
  const video = document.getElementById('reelVideo'), label = document.getElementById('reelLabel');
  const thumbs = Array.prototype.slice.call(document.querySelectorAll('.reel__thumbs button'));
  let current = thumbs[0];
  function updateReelLabel() {
    const l = root.lang === 'en' ? 'en' : 'it', name = current.dataset.l;
    label.textContent = labels[l].circuit + ' “' + (labels[l][name] || name) + '”';
  }
  thumbs.forEach(function (b) {
    b.addEventListener('click', function () {
      if (b === current) return;
      current.classList.remove('is-on'); b.classList.add('is-on'); current = b;
      video.poster = 'assets/img/bee-' + b.dataset.v + '.webp';
      document.getElementById('reelBg').style.backgroundImage = 'url(assets/img/bee-' + b.dataset.v + '.webp)';
      video.src = 'assets/video/bee-' + b.dataset.v + '.mp4';
      video.play().catch(function () {});
      updateReelLabel();
    });
  });
  updateReelLabel();
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (en) {
      en.forEach(function (e) { if (e.isIntersecting && !reduced) video.play().catch(function () {}); else video.pause(); });
    }, { threshold: 0.35 }).observe(video);
  }

  /* ---------- other videos: play only while visible ---------- */
  document.querySelectorAll('video[data-autoplay]').forEach(function (v) {
    if (!('IntersectionObserver' in window)) return;
    new IntersectionObserver(function (en) {
      en.forEach(function (e) { if (e.isIntersecting && !reduced) v.play().catch(function () {}); else v.pause(); });
    }, { threshold: 0.3 }).observe(v);
  });

  /* ---------- KPI bars ---------- */
  const kpis = document.querySelector('.kpis');
  if (kpis && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (en, ob) { if (en[0].isIntersecting) { kpis.classList.add('is-in'); ob.disconnect(); } }, { threshold: 0.4 }).observe(kpis);
  } else if (kpis) kpis.classList.add('is-in');

  /* ---------- clock ---------- */
  const clock = document.getElementById('clock');
  function tick() {
    try {
      const s = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(new Date());
      clock.textContent = 'Matera · ' + s;
    } catch (e) { clock.textContent = 'Matera'; }
  }
  tick(); setInterval(tick, 30000);

  /* ---------- gallery ---------- */
  const gallery = document.getElementById('gallery'), track = document.getElementById('galleryTrack');

  if (!hasGsap || reduced) { gallery.classList.add('is-native'); return; }

  /* ---------- GSAP motion ---------- */
  gsap.registerPlugin(ScrollTrigger);
  const ease = 'expo.out';

  // hero intro
  const tl = gsap.timeline({ defaults: { ease: ease } });
  tl.from('.hero__title .ln > span', { yPercent: 105, duration: 1.4, stagger: 0.12 })
    .from('.hero__eyebrow', { opacity: 0, y: 12, duration: 1 }, 0.3)
    .from('.hero__lede', { opacity: 0, y: 24, duration: 1.2 }, 0.5)
    .from('.hero__meta > div', { opacity: 0, y: 16, duration: 1, stagger: 0.08 }, 0.65)
    .from('.hero__cloud', { opacity: 0, duration: 2.2, ease: 'power2.out' }, 0.2)
    .from('.nav > *', { opacity: 0, y: -10, duration: 1, stagger: 0.06 }, 0.4);

  // hero parallax out
  gsap.to('.hero__inner', { yPercent: -12, opacity: 0.2, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });

  // generic reveals
  ScrollTrigger.batch('.rv', {
    start: 'top 88%',
    once: true,
    onEnter: function (els) { gsap.to(els, { opacity: 1, y: 0, duration: 1.1, ease: ease, stagger: 0.08, overwrite: true }); }
  });

  // counters
  document.querySelectorAll('.num').forEach(function (el) {
    const to = +el.dataset.to, obj = { v: 0 };
    ScrollTrigger.create({
      trigger: el, start: 'top 90%', once: true,
      onEnter: function () { gsap.to(obj, { v: to, duration: 1.6, ease: 'power3.out', onUpdate: function () { el.textContent = formatNum(obj.v, el); } }); }
    });
  });

  // vitacam stack: gentle parallax layers
  gsap.to('.stack__a', { yPercent: -6, ease: 'none', scrollTrigger: { trigger: '.stack', scrub: true } });
  gsap.to('.stack__b', { yPercent: 8, ease: 'none', scrollTrigger: { trigger: '.stack', scrub: true } });
  gsap.to('.stack__c', { yPercent: -18, ease: 'none', scrollTrigger: { trigger: '.stack', scrub: true } });

  // go2 hero shot: slow zoom-out while scrolling through
  gsap.fromTo('.hero-shot img', { scale: 1.08 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.hero-shot', start: 'top bottom', end: 'bottom top', scrub: true } });

  // portrait parallax
  gsap.fromTo('.portrait img', { scale: 1.12 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.portrait', scrub: true } });

  // horizontal gallery, pinned on wide screens; native swipe on phones
  ScrollTrigger.matchMedia({
    '(min-width: 900px)': function () {
      const dist = function () { return Math.max(0, track.scrollWidth - window.innerWidth); };
      gsap.to(track, {
        x: function () { return -dist(); }, ease: 'none',
        scrollTrigger: { trigger: gallery, start: 'center center', end: function () { return '+=' + dist(); }, pin: true, scrub: 0.6, invalidateOnRefresh: true, anticipatePin: 1 }
      });
      gsap.from('.gallery figure', { y: 60, opacity: 0, duration: 1.2, ease: ease, stagger: 0.07, scrollTrigger: { trigger: gallery, start: 'top 80%' } });
    },
    '(max-width: 899px)': function () { gallery.classList.add('is-native'); return function () { gallery.classList.remove('is-native'); }; }
  });

  window.addEventListener('load', function () { ScrollTrigger.refresh(); });
})();
