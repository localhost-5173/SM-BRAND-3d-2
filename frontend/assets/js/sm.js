/* ============================================================
   SM BRAND — Advanced Motion, Interactions & Product Logic
   Integrated with Three.js, GSAP ScrollTrigger, Lenis, Lucide Icons
   ============================================================ */
(function () {
  'use strict';

  var WA = window.SM_FALLBACK_WA || '923102261760';
  var doc = document.documentElement;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia && matchMedia('(pointer:fine)').matches;
  var hasGsap = !!(window.gsap && window.ScrollTrigger);
  var SM = (window.SM = window.SM || {});
  var lenis = null;

  /* ---------- Helpers ---------- */
  SM.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  SM.safeUrl = function (u) {
    if (!u || typeof u !== 'string') return '';
    var s = u.trim();
    if (/^https:\/\//i.test(s)) return s;
    if (/^\/(?!\/)/.test(s)) return s;
    if (/^assets\/[a-zA-Z0-9_\-\.\/]+$/i.test(s)) return s;
    return '';
  };

  /* ---------- Dynamic Settings & Contact Details ---------- */
  SM.settings = null;

  SM.getWhatsAppNumber = function () {
    return (SM.settings && SM.settings.whatsapp_number) || window.SM_FALLBACK_WA || WA;
  };

  SM.getPhoneDisplay = function () {
    return (SM.settings && SM.settings.phone_display) || '+92 310 2261760';
  };

  SM.getEmail = function () {
    return (SM.settings && SM.settings.email) || 'ar7776845@gmail.com';
  };

  SM.waLink = function (text) {
    var num = SM.getWhatsAppNumber();
    return 'https://wa.me/' + num + (text ? '?text=' + encodeURIComponent(text) : '');
  };

  SM.quote = function (name) {
    window.open(SM.waLink('Salam SM Brand, mujhe ' + name + ' ka firm quote aur delivery time chahiye.'), '_blank', 'noopener');
  };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  SM.$ = $;
  SM.$$ = $$;

  SM.applySettings = function (data) {
    if (!data) return;
    SM.settings = data;
    var wa = SM.getWhatsAppNumber();
    var phone = SM.getPhoneDisplay();
    var email = SM.getEmail();

    // 1. Rewrite all WhatsApp CTA links
    $$('[data-wa-link]').forEach(function (el) {
      var msg = el.getAttribute('data-wa-text');
      if (!msg) {
        var href = el.getAttribute('href') || '';
        var match = href.match(/[?&]text=([^&]+)/);
        msg = match ? decodeURIComponent(match[1]) : 'Salam SM Brand, quote chahiye';
      }
      el.href = SM.waLink(msg);
    });

    var waFloat = document.getElementById('waFloat');
    if (waFloat) {
      var fMsg = waFloat.getAttribute('data-wa-text');
      if (!fMsg) {
        var fHref = waFloat.getAttribute('href') || '';
        var fMatch = fHref.match(/[?&]text=([^&]+)/);
        fMsg = fMatch ? decodeURIComponent(fMatch[1]) : 'Salam SM Brand, quote chahiye';
      }
      waFloat.href = SM.waLink(fMsg);
    }

    // 2. Rewrite phone display elements
    $$('[data-phone]').forEach(function (el) {
      el.textContent = phone;
    });

    // 3. Rewrite email elements
    $$('[data-email]').forEach(function (el) {
      if (el.tagName === 'A') {
        el.href = 'mailto:' + email;
      }
      el.textContent = email;
    });

    // 4. Rewrite operating hours
    if (data.operating_hours) {
      $$('[data-operating-hours]').forEach(function (el) {
        el.innerHTML = '<b>Monday – Saturday:</b> ' + SM.esc(data.operating_hours) +
          (data.emergency_hours ? '<br><b>Sunday:</b> ' + SM.esc(data.emergency_hours) : '');
      });
    }

    // 5. Rewrite depots list
    if (Array.isArray(data.depots) && data.depots.length) {
      $$('[data-depots]').forEach(function (ul) {
        ul.innerHTML = data.depots.map(function (d) {
          return '<li><b>' + SM.esc(d.city + (d.hub_name ? ' (' + d.hub_name + ')' : '')) + ':</b> ' +
            SM.esc(d.address || '') + (d.hours ? ' (' + SM.esc(d.hours) + ')' : '') + '</li>';
        }).join('');
      });
    }
  };

  function getApiBase() {
    var isHttp = typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol);
    return typeof window.SM_API_BASE === 'string'
      ? window.SM_API_BASE
      : (isHttp ? window.location.origin : '');
  }

  SM.fetchSettings = function () {
    try {
      var cached = sessionStorage.getItem('sm_settings');
      if (cached) {
        SM.applySettings(JSON.parse(cached));
      }
    } catch (e) {}

    var base = getApiBase();
    var isHttp = typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol);
    if (!isHttp && !base) return Promise.resolve(SM.settings);

    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { ctrl && ctrl.abort(); }, 5000);

    return fetch(base + '/api/settings', ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) {
        if (!r.ok) throw new Error('Settings fetch failed');
        return r.json();
      })
      .then(function (res) {
        if (res && res.success && res.data) {
          try {
            sessionStorage.setItem('sm_settings', JSON.stringify(res.data));
          } catch (e) {}
          SM.applySettings(res.data);
          return res.data;
        }
      })
      .catch(function () {})
      .then(function (res) {
        clearTimeout(timer);
        return res;
      });
  };

  // Global event delegation for quote buttons
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-quote]');
    if (b) {
      e.preventDefault();
      SM.quote(b.getAttribute('data-quote'));
    }
  });

  /* ---------- Fallback for no GSAP or reduced motion ---------- */
  if (!hasGsap || reduce) {
    doc.classList.add('no-anim');
  } else {
    gsap.registerPlugin(ScrollTrigger);
    setTimeout(function () {
      if (!document.body.classList.contains('sm-ready')) doc.classList.add('no-anim');
    }, 2500);
  }

  /* ---------- Lenis Smooth Scroll Integration ---------- */
  function initLenis() {
    if (!window.Lenis || reduce) return;
    lenis = new Lenis({
      duration: 1.2,
      easing: function (t) { return Math.min(1, 1.001 - Math.pow(2, -10 * t)); },
      smoothWheel: true,
      wheelMultiplier: 0.95
    });

    if (hasGsap) {
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(function (t) { lenis.raf(t * 1000); });
      gsap.ticker.lagSmoothing(0);
    } else {
      (function raf(t) {
        lenis.raf(t);
        requestAnimationFrame(raf);
      })(0);
    }

    // In-page anchor links with smooth offset
    document.addEventListener('click', function (e) {
      var a = e.target.closest('a[href^="#"]');
      if (!a || a.getAttribute('href') === '#') return;
      var target = $(a.getAttribute('href'));
      if (target) {
        e.preventDefault();
        lenis.scrollTo(target, { offset: -95 });
      }
    });
  }

  /* ---------- Header / Scroll Progress / Mobile Menu ---------- */
  function initChrome() {
    var header = $('.header'), bar = $('.progress'), lastY = 0;

    function onScroll() {
      var y = window.scrollY || 0;
      var maxH = doc.scrollHeight - innerHeight;
      if (bar) bar.style.transform = 'scaleX(' + (maxH > 0 ? y / maxH : 0) + ')';

      if (header) {
        if (y > lastY && y > 160 && !document.body.classList.contains('menu-open')) {
          header.classList.add('hide');
        } else {
          header.classList.remove('hide');
        }
      }
      lastY = y;
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Mobile Hamburger Navigation
    var burger = $('.burger'), menu = $('.mobile-menu');
    if (burger && menu) {
      var toggleMenu = function (open) {
        burger.setAttribute('aria-expanded', open);
        menu.classList.toggle('open', open);
        document.body.classList.toggle('menu-open', open);
        if (lenis) open ? lenis.stop() : lenis.start();
      };
      burger.addEventListener('click', function () {
        toggleMenu(burger.getAttribute('aria-expanded') !== 'true');
      });
      $$('a', menu).forEach(function (a) {
        a.addEventListener('click', function () { toggleMenu(false); });
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') toggleMenu(false);
      });
    }

    // Smooth Page Curtain Transition (Instant Native Navigation)
    var curtain = $('.curtain');
    if (curtain) {
      window.addEventListener('pageshow', function () { curtain.classList.remove('on'); });
      document.addEventListener('click', function (e) {
        var a = e.target.closest('a[href]');
        if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
        var href = a.getAttribute('href');
        if (!href || href.charAt(0) === '#' || /^(https?:|mailto:|tel:)/.test(href)) return;
        if (href.split('#')[0] === location.pathname.split('/').pop()) return;
        curtain.classList.add('on');
      });
    }

    // Dynamic Cursor Spotlight (Fine Pointers, Event-Driven RAF)
    var glow = $('.cursor-glow');
    if (glow && fine && !reduce) {
      var gx = 0, gy = 0, tx = 0, ty = 0, rafId = null, active = false;
      function tick() {
        var dx = tx - gx;
        var dy = ty - gy;
        gx += dx * 0.15;
        gy += dy * 0.15;
        glow.style.transform = 'translate(' + Math.round(gx) + 'px,' + Math.round(gy) + 'px)';
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          rafId = requestAnimationFrame(tick);
        } else {
          active = false;
          rafId = null;
        }
      }
      window.addEventListener('pointermove', function (e) {
        tx = e.clientX;
        ty = e.clientY;
        glow.classList.add('on');
        if (!active) {
          active = true;
          rafId = requestAnimationFrame(tick);
        }
      }, { passive: true });
    }
  }

  /* ---------- Typography Split Text Effect ---------- */
  function splitText() {
    $$('[data-split]').forEach(function (el) {
      if (el.dataset.splitDone) return;
      el.dataset.splitDone = '1';
      el.classList.add('split');
      (function walk(node) {
        Array.prototype.slice.call(node.childNodes).forEach(function (n) {
          if (n.nodeType === 3) {
            var frag = document.createDocumentFragment();
            n.textContent.split(/(\s+)/).forEach(function (part) {
              if (!part) return;
              if (/^\s+$/.test(part)) {
                frag.appendChild(document.createTextNode(' '));
                return;
              }
              var w = document.createElement('span');
              w.className = 'w';
              var i = document.createElement('span');
              i.textContent = part;
              w.appendChild(i);
              frag.appendChild(w);
            });
            node.replaceChild(frag, n);
          } else if (n.nodeType === 1) {
            walk(n);
          }
        });
      })(el);
    });
  }

  /* ---------- Advanced GSAP & ScrollTrigger Animations ---------- */
  function initAnimations() {
    if (!hasGsap || reduce) return;

    // Split Headings Reveal
    $$('.split').forEach(function (el) {
      var words = $$('.w > span', el);
      var trigger = el.closest('.hero') ? null : { trigger: el, start: 'top 88%', once: true };
      gsap.set(words, { yPercent: 110, opacity: 0 });
      var cfg = {
        yPercent: 0,
        opacity: 1,
        duration: 1.1,
        ease: 'expo.out',
        stagger: 0.045,
        delay: el.dataset.delay ? +el.dataset.delay : 0
      };
      if (trigger) cfg.scrollTrigger = trigger;
      gsap.to(words, cfg);
    });

    // Generic Scroll Reveals
    $$('[data-reveal]').forEach(function (el) {
      var kind = el.getAttribute('data-reveal');
      var from = { opacity: 0 };
      if (kind === 'scale') from.scale = 0.94;
      else if (kind !== 'fade') from.y = 35;
      var delay = el.dataset.delay ? +el.dataset.delay : 0;
      gsap.fromTo(el, from, {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 1.05,
        ease: 'expo.out',
        delay: delay,
        scrollTrigger: { trigger: el, start: 'top 90%', once: true }
      });
    });

    // Staggered Groups
    $$('[data-stagger]').forEach(function (group) {
      var kids = Array.prototype.slice.call(group.children);
      gsap.fromTo(kids, { opacity: 0, y: 40 }, {
        opacity: 1,
        y: 0,
        duration: 0.9,
        ease: 'expo.out',
        stagger: 0.08,
        scrollTrigger: { trigger: group, start: 'top 85%', once: true }
      });
    });

    // Subtle Parallax Elements
    $$('[data-parallax]').forEach(function (el) {
      var amt = parseFloat(el.getAttribute('data-parallax')) || 0.15;
      gsap.to(el, {
        yPercent: amt * -100,
        ease: 'none',
        scrollTrigger: {
          trigger: el.parentElement || el,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true
        }
      });
    });

    // Animated Metric Counters
    $$('[data-count]').forEach(function (el) {
      var end = parseFloat(el.dataset.count), obj = { val: 0 };
      var suffix = el.dataset.suffix || '';
      ScrollTrigger.create({
        trigger: el,
        start: 'top 90%',
        once: true,
        onEnter: function () {
          gsap.to(obj, {
            val: end,
            duration: 2.2,
            ease: 'power3.out',
            onUpdate: function () {
              el.innerHTML = Math.round(obj.val).toLocaleString('en-US') + '<em>' + suffix + '</em>';
            }
          });
        }
      });
    });

    // Process Timeline Step Highlighting
    var steps = $$('.step');
    steps.forEach(function (s) {
      ScrollTrigger.create({
        trigger: s,
        start: 'top 65%',
        end: 'bottom 40%',
        onToggle: function (self) {
          s.classList.toggle('active', self.isActive);
        }
      });
    });

    // Marquee Velocity Acceleration on Scroll
    var track = $('.marquee-track');
    if (track) {
      var tw = gsap.to(track, { xPercent: -50, repeat: -1, duration: 36, ease: 'none' });
      track.style.animation = 'none';
      ScrollTrigger.create({
        onUpdate: function (self) {
          var dir = self.direction || 1;
          var v = Math.min(4.5, 1 + Math.abs(self.getVelocity()) / 320);
          gsap.to(tw, {
            timeScale: v * dir,
            duration: 0.25,
            overwrite: true,
            onComplete: function () {
              gsap.to(tw, { timeScale: dir, duration: 1.2 });
            }
          });
        }
      });
    }

    // Hero Text Staggered Entrance
    var heroItems = $$('.hero [data-in]');
    if (heroItems.length) {
      gsap.from(heroItems, { opacity: 0, y: 32, duration: 1.1, ease: 'expo.out', stagger: 0.12, delay: 0.25 });
    }
  }

  /* ---------- Pointer Interactions (Spotlight, 3D Tilt, Magnetic) ---------- */
  function bindPointerFx(root) {
    root = root || document;

    // Spotlight coordinate tracking on tiles & cards
    $$('.tile, .pcard, .finder', root).forEach(function (t) {
      if (t.dataset.fx) return;
      t.dataset.fx = '1';
      t.addEventListener('pointermove', function (e) {
        var r = t.getBoundingClientRect();
        t.style.setProperty('--mx', (e.clientX - r.left) + 'px');
        t.style.setProperty('--my', (e.clientY - r.top) + 'px');
      });
    });

    if (!fine || reduce) return;

    // Restrained, subtle 3D tilt
    $$('[data-tilt]', root).forEach(function (el) {
      if (el.dataset.tiltOn) return;
      el.dataset.tiltOn = '1';
      var max = parseFloat(el.dataset.tilt) || 4;
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        if (hasGsap) {
          gsap.to(el, {
            rotateY: x * max,
            rotateX: -y * max,
            duration: 0.45,
            ease: 'power2.out',
            transformPerspective: 1200
          });
        }
      });
      el.addEventListener('pointerleave', function () {
        if (hasGsap) {
          gsap.to(el, { rotateX: 0, rotateY: 0, duration: 0.6, ease: 'power2.out' });
        }
      });
    });

    // Subtle Magnetic Buttons
    $$('[data-magnetic]', root).forEach(function (b) {
      if (b.dataset.magOn) return;
      b.dataset.magOn = '1';
      b.addEventListener('pointermove', function (e) {
        var r = b.getBoundingClientRect();
        var x = e.clientX - (r.left + r.width / 2);
        var y = e.clientY - (r.top + r.height / 2);
        if (hasGsap) {
          gsap.to(b, { x: x * 0.12, y: y * 0.15, duration: 0.35, ease: 'power3.out' });
        }
      });
      b.addEventListener('pointerleave', function () {
        if (hasGsap) {
          gsap.to(b, { x: 0, y: 0, duration: 0.5, ease: 'power2.out' });
        }
      });
    });
  }
  SM.bindFx = bindPointerFx;

  /* ---------- Product API & Fallback Data ---------- */
  SM.fetchProducts = function (category) {
    var base = getApiBase();
    var fallback = (window.SM_FALLBACK || []).filter(function (p) {
      return !category || p.category === category;
    });
    var isHttp = typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol);
    if (!isHttp && !base) return Promise.resolve(fallback);

    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { ctrl && ctrl.abort(); }, 5000);

    return fetch(base + '/api/products' + (category ? '?category=' + encodeURIComponent(category) : ''), ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) {
        if (!r.ok) throw new Error('Bad response');
        return r.json();
      })
      .then(function (d) {
        return Array.isArray(d) && d.length ? d : fallback;
      })
      .catch(function (e) {
        console.warn('SM Brand: Backend unreachable, loading high-res offline catalog.', e);
        return fallback;
      })
      .then(function (res) {
        clearTimeout(timer);
        return res;
      });
  };

  SM.fetchProduct = function (key) {
    var base = getApiBase();
    var local = (window.SM_FALLBACK || []).filter(function (p) {
      return p.slug === key || String(p.id) === key;
    })[0];
    var isHttp = typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol);
    if (!isHttp && !base) return Promise.resolve(local || null);

    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { ctrl && ctrl.abort(); }, 5000);

    return fetch(base + '/api/products/' + encodeURIComponent(key), ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) {
        if (!r.ok) throw new Error('Not found');
        return r.json();
      })
      .catch(function () {
        return local || null;
      })
      .then(function (res) {
        clearTimeout(timer);
        return res;
      });
  };

  // Upgraded Product Card Template (Validated URLs & Status Pill)
  SM.cardHTML = function (p) {
    var url = SM.safeUrl(window.SM_PRODUCT_URL ? window.SM_PRODUCT_URL(p.slug) : '') || ('product.html?slug=' + encodeURIComponent(p.slug));
    var rawImg = window.SM_ASSET_URL ? window.SM_ASSET_URL(p.img) : p.img;
    var img = SM.safeUrl(rawImg) || SM.fallbackImg(p.name);
    var isHot = /best|hot|new/i.test(p.badge || '');
    var pillClass = isHot ? 'status-pill orange' : 'status-pill active';
    var pillText = p.badge || 'In Stock';

    return '<article class="pcard" data-tag="' + SM.esc(p.tag || '') + '">' +
      '<a class="thumb" href="' + SM.esc(url) + '" aria-label="' + SM.esc(p.name) + '">' +
      '<div style="position:absolute;top:12px;left:12px;z-index:3">' +
      '<span class="' + pillClass + '"><span class="led"></span> ' + SM.esc(pillText) + '</span>' +
      '</div>' +
      '<img src="' + SM.esc(img) + '" alt="' + SM.esc(p.name) + '" loading="lazy" onerror="this.onerror=null;this.src=SM.fallbackImg(this.alt)">' +
      '</a>' +
      '<div class="pbody">' +
      '<h4><a href="' + SM.esc(url) + '">' + SM.esc(p.name) + '</a></h4>' +
      '<div class="spec">' + SM.esc(p.spec || '') + '</div>' +
      '<div class="pfoot">' +
      '<div class="price">' + SM.esc(p.price_label || p.price || '') + '</div>' +
      '<button class="btn btn-primary btn-sm" data-quote="' + SM.esc(p.name) + '" type="button">Quote <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>' +
      '</div></div></article>';
  };

  SM.fallbackImg = function (title) {
    var t = String(title || 'SM Brand').replace(/[<>&"']/g, '').slice(0, 40);
    var svg = "<svg xmlns='http://www.w3.org/2000/svg' width='800' height='640'><rect width='800' height='640' fill='#17191C'/><rect x='300' y='200' width='200' height='200' rx='28' fill='#d96b32'/><text x='400' y='325' font-family='sans-serif' font-weight='800' font-size='72' text-anchor='middle' fill='#ffffff'>SM</text><text x='400' y='500' font-family='sans-serif' font-weight='600' font-size='26' text-anchor='middle' fill='#A5A5A0'>" + t + "</text></svg>";
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  };

  SM.renderCards = function (container, list, filter) {
    var items = (list || []).filter(function (p) {
      if (!p || p.is_active === false) return false;
      return !filter || filter === 'all' || p.tag === filter;
    });
    if (!items.length) {
      container.innerHTML = '<div class="state">Is category me abhi koi product nahi. WhatsApp pe direct poochein.</div>';
      return;
    }
    container.innerHTML = items.map(function (p) { return SM.cardHTML(p); }).join('');
    bindPointerFx(container);
    if (window.lucide) {
      lucide.createIcons();
    }
    var cards = $$('.pcard', container);
    if (hasGsap && !reduce) {
      gsap.fromTo(cards, { opacity: 0, y: 36, scale: 0.97 }, {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.8,
        ease: 'expo.out',
        stagger: 0.07,
        clearProps: 'transform,opacity'
      });
      setTimeout(function () { ScrollTrigger.refresh(); }, 120);
    }
  };

  SM.productList = function (opts) {
    var container = $(opts.container);
    if (!container) return;
    container.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    var all = [], active = 'all';
    SM.fetchProducts(opts.category).then(function (list) {
      all = list;
      SM.renderCards(container, all, active);
    });
    $$(opts.filters + ' .fbtn').forEach(function (b) {
      b.addEventListener('click', function () {
        $$(opts.filters + ' .fbtn').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        active = b.dataset.f;
        SM.renderCards(container, all, active);
      });
    });
  };

  /* ---------- Comparison Matrix Table Hydration ---------- */
  SM.initCompareTable = function () {
    var tbl = document.getElementById('compareTable');
    if (!tbl) return;

    var base = getApiBase();
    var isHttp = typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol);
    if (!isHttp && !base) return;

    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { ctrl && ctrl.abort(); }, 5000);

    fetch(base + '/api/products?compared=true', ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) {
        if (!r.ok) throw new Error('Compare fetch failed');
        return r.json();
      })
      .then(function (products) {
        if (!Array.isArray(products) || !products.length) return;

        var thead = '<thead><tr><th>Specification</th>' + products.map(function (p) {
          return '<th>' + SM.esc(p.name) + (p.badge ? ' (' + SM.esc(p.badge) + ')' : '') + '</th>';
        }).join('') + '</tr></thead>';

        function getSpec(p, pattern) {
          if (!p.specs || !Array.isArray(p.specs)) return '—';
          for (var i = 0; i < p.specs.length; i++) {
            if (pattern.test(p.specs[i][0])) return SM.esc(p.specs[i][1]);
          }
          return '—';
        }

        var rows = [
          { label: 'Strapping Speed', fn: function (p) { return getSpec(p, /speed/i); } },
          { label: 'Compatible Strap', fn: function (p) { return getSpec(p, /strap/i); } },
          { label: 'Optimal Daily Volume', fn: function (p) {
            var v = getSpec(p, /volume|daily|capacity/i);
            if (v !== '—') return v;
            if (p.slug === 'sm450') return 'Under 200 boxes / day';
            if (p.slug === 'sm601') return '200 – 1,200 boxes / day';
            if (p.slug === 'sm801') return '1,200+ boxes / day';
            if (p.slug === 'sm950') return 'Continuous line (2,500+)';
            return '—';
          } },
          { label: 'Tension Control', fn: function (p) { return getSpec(p, /tension/i); } },
          { label: 'Power Requirement', fn: function (p) { return getSpec(p, /power/i); } },
          { label: 'Price', fn: function (p) { return '<b>' + SM.esc(p.price_label || 'On Inquiry') + '</b>'; } },
          { label: 'Action', fn: function (p) {
            var cls = p.badge === 'Best Seller' ? 'btn-primary' : 'btn-ghost';
            return '<button class="btn ' + cls + ' btn-sm" data-quote="' + SM.esc(p.name) + '">Quote</button>';
          } }
        ];

        var tbody = '<tbody>' + rows.map(function (row) {
          return '<tr><td>' + SM.esc(row.label) + '</td>' + products.map(function (p) {
            return '<td>' + row.fn(p) + '</td>';
          }).join('') + '</tr>';
        }).join('') + '</tbody>';

        tbl.innerHTML = thead + tbody;
        bindPointerFx(tbl);
      })
      .catch(function () {})
      .then(function () { clearTimeout(timer); });
  };

  /* ---------- Spares Inventory Table Hydration ---------- */
  SM.initSparesTable = function () {
    var tbody = document.getElementById('sparesBody');
    if (!tbody) return;

    var base = getApiBase();
    var isHttp = typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol);
    if (!isHttp && !base) return;

    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { ctrl && ctrl.abort(); }, 5000);

    fetch(base + '/api/spares', ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) {
        if (!r.ok) throw new Error('Spares fetch failed');
        return r.json();
      })
      .then(function (res) {
        if (!res || !res.success || !Array.isArray(res.data) || !res.data.length) return;

        tbody.innerHTML = res.data.map(function (item) {
          var pill = '<span class="status-pill active"><span class="led"></span> In Stock</span>';
          if (item.status_badge === 'lead_time') {
            pill = '<span class="status-pill warning"><span class="led"></span> 2–3 Days</span>';
          } else if (item.status_badge === 'discontinued') {
            pill = '<span class="status-pill"><span class="led"></span> On Request</span>';
          }
          return '<tr>' +
            '<td style="color:var(--ink);font-weight:700">' + SM.esc(item.name) + '</td>' +
            '<td>' + SM.esc(item.compatible_models || 'All Models') + '</td>' +
            '<td>' + pill + '</td>' +
            '<td><b>' + SM.esc(item.price_label || 'On Inquiry') + '</b></td>' +
            '<td style="text-align:right"><button class="btn btn-ghost btn-sm" data-quote="' + SM.esc(item.name) + '">Quote</button></td>' +
            '</tr>';
        }).join('');
        bindPointerFx(tbody);
      })
      .catch(function () {})
      .then(function () { clearTimeout(timer); });
  };

  /* ---------- Interactive Machine Finder Wizard ---------- */
  SM.initFinder = function () {
    var productSelect = $('#f_product');
    var volumeSelect = $('#f_volume');
    var budgetSelect = $('#f_budget');
    var resultBox = $('#finderResult');
    if (!productSelect || !volumeSelect || !budgetSelect || !resultBox) return;

    var productsCatalog = null;

    function selectValue(el, fallback) {
      return el && el.value ? el.value : fallback;
    }

    // Existing advisory rules. Product names and prices come from the live catalog below.
    function pickRecommendation() {
      var what = selectValue(productSelect, 'Carton Boxes');
      var vol = selectValue(volumeSelect, 'mid');
      var bud = selectValue(budgetSelect, 'mid');
      var rec;

      if (vol === 'low') {
        rec = bud === 'low'
          ? { slug: 'combo-kit-starter', n: 'Combo Kit Starter', note: 'Tensioner + Sealer + 2 Rolls. Chhote volume ke liye sab se sasta aur asaan setup.' }
          : { slug: 'sm450', n: 'SM-450 Eco Semi-Auto', note: '15 straps/min, 200 se kam boxes/day ke liye ideal. Low maintenance, fast operation.' };
      } else if (vol === 'high') {
        rec = bud === 'high'
          ? { slug: 'sm950', n: 'SM-950 High-Speed', note: '45 straps/min continuous full-auto conveyor line machine, heavy industrial grade.' }
          : { slug: 'sm801', n: 'SM-801 Auto Arch', note: '35 straps/min, PP/PET compatible, high speed export line strapping.' };
      } else {
        rec = bud === 'low'
          ? { slug: 'sm450', n: 'SM-450 Eco Semi-Auto', note: 'Budget me behtareen machine. Fast carton strapping with easy operation.' }
          : { slug: 'sm601', n: 'SM-601 Pro Semi-Auto', note: '200–1200 cartons/day ke liye Pakistan ka #1 best-seller. 1 year warranty + free installation.' };
      }

      if (what === 'Bricks / Tiles' && vol !== 'low') {
        rec = { slug: 'sm810', n: 'SM-810 Side Seal Auto', note: 'Bricks, tiles aur ceramic bundles ke liye specialized side-seal automatic machine.' };
      }
      if (what === 'Pallets / Export' && bud !== 'low' && vol === 'low') {
        rec = { slug: 'zp-19-battery-tool', n: 'ZP-19 Battery Tool', note: 'Cordless PET strapping tool pallets aur export containers ke liye. Compressor ki zaroorat nahi.' };
      }

      return rec;
    }

    // Resolve the rule to an active catalog product by slug first, then exact name.
    function matchCatalogProduct(rec) {
      if (!Array.isArray(productsCatalog) || !productsCatalog.length) return null;
      var active = productsCatalog.filter(function (p) { return p && p.is_active !== false; });
      var slug = String(rec.slug || '').toLowerCase();
      var name = String(rec.n || '').trim().toLowerCase();
      var bySlug = active.filter(function (p) { return String(p.slug || '').toLowerCase() === slug; })[0];
      if (bySlug) return bySlug;
      return active.filter(function (p) { return String(p.name || '').trim().toLowerCase() === name; })[0] || null;
    }

    function showResult() {
      var nameEl = $('#finderResult .rec-name');
      var noteEl = $('#finderResult .rec-note');
      var waBtn = $('#finderResult .rec-wa');

      // Wait for the catalog so an inactive or missing product is never shown.
      if (!Array.isArray(productsCatalog)) {
        if (nameEl) nameEl.textContent = 'Checking the best match…';
        if (noteEl) noteEl.textContent = 'Choose your options to update the recommendation.';
        if (waBtn) waBtn.setAttribute('data-quote', 'Strapping machine recommendation');
        return;
      }

      var rec = pickRecommendation();
      var match = matchCatalogProduct(rec);

      if (!match) {
        if (nameEl) nameEl.textContent = 'No exact match in the current catalog';
        if (noteEl) noteEl.textContent = 'Send your packaging details and our team will suggest the right machine.';
        if (waBtn) waBtn.setAttribute('data-quote', 'Strapping machine recommendation');
      } else {
        var price = match.price_label || '';
        if (nameEl) nameEl.innerHTML = SM.esc(match.name) + (price ? ' • <b>' + SM.esc(price) + '</b>' : '');
        if (noteEl) noteEl.textContent = rec.note;
        if (waBtn) waBtn.setAttribute('data-quote', match.name);
      }

      if (hasGsap && !reduce) {
        gsap.fromTo('#finderResult', { opacity: 0.4, y: 12 }, { opacity: 1, y: 0, duration: 0.55, ease: 'expo.out' });
      }
    }

    SM.fetchProducts('').then(function (list) {
      productsCatalog = Array.isArray(list) ? list : [];
      showResult();
    });

    [productSelect, volumeSelect, budgetSelect].forEach(function (s) {
      s.addEventListener('change', showResult);
    });
    showResult();
  };

  /* ---------- Quote & Lead Submission (with Auto-Save & Draft Recovery) ---------- */
  SM.initQuoteForm = function () {
    var form = $('#quoteForm');
    if (!form) return;

    var DRAFT_KEY = 'sm_brand_quote_draft_v1';
    var DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
    var submitting = false;
    var saveTimer = null;
    var draftEpoch = 0;

    function field(id) { return document.getElementById(id); }
    function setInvalid(id, bad) {
      var el = field(id);
      if (el) el.closest('.field').classList.toggle('invalid', bad);
    }

    function storageGet(key) {
      try {
        return window.localStorage ? window.localStorage.getItem(key) : null;
      } catch (e) {
        return null;
      }
    }

    function storageSet(key, val) {
      try {
        if (window.localStorage) window.localStorage.setItem(key, val);
      } catch (e) {}
    }

    function storageRemove(key) {
      try {
        if (window.localStorage) window.localStorage.removeItem(key);
      } catch (e) {}
    }

    function cancelPendingSave() {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      draftEpoch += 1;
    }

    function clearDraft() {
      cancelPendingSave();
      storageRemove(DRAFT_KEY);
    }

    function setSelectValueSafely(selectEl, value) {
      if (!selectEl || typeof value !== 'string') return;
      for (var i = 0; i < selectEl.options.length; i++) {
        if (selectEl.options[i].value === value || selectEl.options[i].text === value) {
          selectEl.selectedIndex = i;
          return;
        }
      }
    }

    function restoreDraft() {
      var raw = storageGet(DRAFT_KEY);
      if (!raw) return;

      var draft;
      try {
        draft = JSON.parse(raw);
      } catch (e) {
        storageRemove(DRAFT_KEY);
        return;
      }

      if (!draft || typeof draft !== 'object' || draft.v !== 1 || typeof draft.savedAt !== 'number' || !isFinite(draft.savedAt)) {
        storageRemove(DRAFT_KEY);
        return;
      }

      if (Date.now() - draft.savedAt > DRAFT_TTL_MS) {
        storageRemove(DRAFT_KEY);
        return;
      }

      if (field('q_name') && typeof draft.name === 'string') field('q_name').value = draft.name;
      if (field('q_wa') && typeof draft.whatsapp === 'string') field('q_wa').value = draft.whatsapp;
      if (field('q_msg') && typeof draft.message === 'string') field('q_msg').value = draft.message;
      setSelectValueSafely(field('q_city'), draft.city);
      setSelectValueSafely(field('q_need'), draft.need);
    }

    function saveDraft(expectedEpoch) {
      if (submitting || expectedEpoch !== draftEpoch) return;
      saveTimer = null;

      var payload = {
        v: 1,
        savedAt: Date.now(),
        name: field('q_name') ? field('q_name').value : '',
        whatsapp: field('q_wa') ? field('q_wa').value : '',
        city: field('q_city') ? field('q_city').value : '',
        need: field('q_need') ? field('q_need').value : '',
        message: field('q_msg') ? field('q_msg').value : ''
      };

      storageSet(DRAFT_KEY, JSON.stringify(payload));
    }

    function scheduleSave(immediate) {
      if (submitting) return;
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      var epoch = draftEpoch;
      if (immediate) {
        saveDraft(epoch);
      } else {
        saveTimer = setTimeout(function () {
          saveDraft(epoch);
        }, 250);
      }
    }

    // Restore saved draft before attaching auto-save listeners
    restoreDraft();

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (submitting) return;

      var name = (field('q_name') ? field('q_name').value : '').trim();
      var wa = (field('q_wa') ? field('q_wa').value : '').trim();
      var digits = wa.replace(/\D/g, '');
      if (digits.startsWith('03') && digits.length === 11) {
        digits = '92' + digits.substring(1);
      }
      var okName = name.length >= 2;
      var okWa = digits.length >= 10 && digits.length <= 15;

      setInvalid('q_name', !okName);
      setInvalid('q_wa', !okWa);
      if (!okName || !okWa) return;

      var city = field('q_city') ? field('q_city').value : 'Karachi';
      var need = field('q_need') ? field('q_need').value : 'Strapping Machine';
      var msg = (field('q_msg') ? field('q_msg').value : '').trim();

      var text = 'Salam SM Brand, mujhe quote chahiye.\n' +
        'Name: ' + name + '\n' +
        'WhatsApp: ' + wa + '\n' +
        'City: ' + city + '\n' +
        'Requirement: ' + need +
        (msg ? '\nNote: ' + msg : '');

      var waUrl = SM.waLink(text);
      var note = $('#quoteMsg');
      var submitBtn = form.querySelector('button[type=submit]');

      function handleSuccess() {
        clearDraft();
        form.reset();

        var win = window.open(waUrl, '_blank', 'noopener');
        if (note) {
          if (!win || win.closed || typeof win.closed === 'undefined') {
            note.innerHTML = '✓ Quote request logged. Popup window was blocked — <a href="' + SM.esc(waUrl) + '" target="_blank" rel="noopener" style="color:var(--text);text-decoration:underline;font-weight:700">Click here to open WhatsApp</a>.';
          } else {
            note.innerHTML = '✓ Done! WhatsApp window opened — send the prefilled message to receive your instant PDF quote. (<a href="' + SM.esc(waUrl) + '" target="_blank" rel="noopener" style="color:var(--text);text-decoration:underline">Re-open chat</a>)';
          }
          note.classList.add('show');
        }
      }

      var base = getApiBase();
      var isHttp = typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol);

      if (base || isHttp) {
        submitting = true;
        if (submitBtn) submitBtn.disabled = true;

        fetch((base || '') + '/api/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name,
            whatsapp: digits,
            city: city,
            need: need,
            message: msg,
            source_page: location.pathname.split('/').pop() || 'contact.html'
          })
        })
          .then(function (res) {
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok || (data && data.success === false)) {
                throw new Error((data && data.error && data.error.message) || 'Submission failed');
              }
              return data;
            });
          })
          .then(function () {
            handleSuccess();
          })
          .catch(function () {
            if (note) {
              note.innerHTML = 'Could not submit quote right now. Your form details are saved — please try again or <a href="' + SM.esc(waUrl) + '" target="_blank" rel="noopener" style="color:var(--text);text-decoration:underline;font-weight:700">send via WhatsApp directly</a>.';
              note.classList.add('show');
            }
          })
          .then(function () {
            submitting = false;
            if (submitBtn) submitBtn.disabled = false;
          });
      } else {
        // Offline file:// fallback
        handleSuccess();
      }
    });

    $$('#quoteForm .input').forEach(function (i) {
      i.addEventListener('input', function () {
        i.closest('.field').classList.remove('invalid');
        scheduleSave(false);
      });
      i.addEventListener('change', function () {
        i.closest('.field').classList.remove('invalid');
        scheduleSave(true);
      });
    });

    window.addEventListener('pagehide', function () {
      if (saveTimer) {
        saveDraft(draftEpoch);
      }
    });
  };

  /* ---------- Lucide Icons Initializer ---------- */
  function initLucideIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }
  SM.initIcons = initLucideIcons;

  /* ---------- System Boot ---------- */
  function boot() {
    initLenis();
    initChrome();
    splitText();
    bindPointerFx();
    initAnimations();
    SM.fetchSettings();
    SM.initCompareTable();
    SM.initSparesTable();
    SM.initFinder();
    SM.initQuoteForm();
    initLucideIcons();

    document.body.classList.add('sm-ready');
    if (hasGsap) {
      setTimeout(function () { ScrollTrigger.refresh(); }, 400);
    }
    window.addEventListener('load', function () {
      hasGsap && ScrollTrigger.refresh();
      initLucideIcons();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
