/* MŌMENT – Standby Clock. Keine Abhängigkeiten. */
(() => {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const h = (tag, cls, kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (kids != null) {
      if (typeof kids === 'string') e.textContent = kids;
      else (Array.isArray(kids) ? kids : [kids]).forEach(k => k && e.appendChild(k));
    }
    return e;
  };
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };

  /* Safari vor 14.1 kennt kein gap in Flexbox: erkennen und per CSS-Klasse ausgleichen. */
  const noFlexGap = (() => {
    const f = document.createElement('div');
    f.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
    f.appendChild(document.createElement('div'));
    f.appendChild(document.createElement('div'));
    document.body.appendChild(f);
    const missing = f.scrollHeight !== 1;
    document.body.removeChild(f);
    if (missing) document.documentElement.classList.add('no-flexgap');
    return missing;
  })();

  const THEMES = [
    { id: 'midnight', name: 'Midnight', bg: '#000000', tone: 'dark' },
    { id: 'flip', name: 'Flip', bg: '#0a0a0b', tone: 'dark' },
    { id: 'nothing', name: 'Nothing', bg: '#000000', tone: 'dark' },
    { id: 'sunset', name: 'Sunset', bg: '#2f1160', tone: 'dark' },
    { id: 'swiss', name: 'Swiss', bg: '#f2f1ed', tone: 'light' },
    { id: 'analog', name: 'Analog', bg: '#070708', tone: 'dark' },
    { id: 'aura', name: 'Aura', bg: '#04050a', tone: 'dark' },
    { id: 'led', name: 'Retro LED', bg: '#040302', tone: 'dark' },
    { id: 'paper', name: 'Paper', bg: '#f0e9da', tone: 'light' },
    { id: 'tokyo', name: 'Tokyo', bg: '#070707', tone: 'dark' }
  ];

  /* ───────────── Einstellungen ───────────── */

  const KEY = 'moment.settings.v1';
  const DEFAULTS = {
    theme: 'midnight', h12: false, seconds: true, weekday: true, date: true,
    scale: 100, color: 'auto', brightness: 100,
    night: 'off', nightFrom: '22:00', nightTo: '06:30',
    wake: true, seenHint: false
  };
  let firstRun = true;
  const S = (() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { firstRun = false; return Object.assign({}, DEFAULTS, JSON.parse(raw)); }
    } catch (e) { /* Speicher nicht verfügbar */ }
    return Object.assign({}, DEFAULTS);
  })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* ohne Speicher weiter */ } };

  /* ───────────── Zeitmodell ───────────── */

  const LOCALE = 'de-DE';
  const F = {
    wd: new Intl.DateTimeFormat(LOCALE, { weekday: 'long' }),
    wds: new Intl.DateTimeFormat(LOCALE, { weekday: 'short' }),
    mon: new Intl.DateTimeFormat(LOCALE, { month: 'long' }),
    mons: new Intl.DateTimeFormat(LOCALE, { month: 'short' })
  };
  const KANJI = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const kanji = n => {
    if (n < 10) return KANJI[n];
    const t = Math.floor(n / 10), o = n % 10;
    return (t > 1 ? KANJI[t] : '') + '十' + (o ? KANJI[o] : '');
  };
  const isoWeek = d => {
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return Math.ceil(((t - y0) / 864e5 + 1) / 7);
  };
  const dayOfYear = d => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);

  const HOURS = ['zwölf', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf'];
  function phrase(H, M) {
    let m = Math.round(M / 5) * 5, hr = H;
    const exact = M % 5 === 0;
    if (m === 60) { m = 0; hr = (hr + 1) % 24; }
    if (m === 0 && exact && hr === 0) return 'Es ist Mitternacht.';
    if (m === 0 && exact && hr === 12) return 'Es ist Mittag.';
    const cur = HOURS[hr % 12], nxt = HOURS[(hr + 1) % 12];
    let p;
    switch (m) {
      case 0: p = (hr % 12 === 1 ? 'ein' : cur) + ' Uhr'; break;
      case 5: p = 'fünf nach ' + cur; break;
      case 10: p = 'zehn nach ' + cur; break;
      case 15: p = 'Viertel nach ' + cur; break;
      case 20: p = 'zwanzig nach ' + cur; break;
      case 25: p = 'fünf vor halb ' + nxt; break;
      case 30: p = 'halb ' + nxt; break;
      case 35: p = 'fünf nach halb ' + nxt; break;
      case 40: p = 'zwanzig vor ' + nxt; break;
      case 45: p = 'Viertel vor ' + nxt; break;
      case 50: p = 'zehn vor ' + nxt; break;
      default: p = 'fünf vor ' + nxt;
    }
    return 'Es ist ' + (exact ? '' : 'etwa ') + p + '.';
  }

  let dayKey = '', dayInfo = null;
  function model(d) {
    const H = d.getHours(), M = d.getMinutes(), Sec = d.getSeconds();
    const key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
    if (key !== dayKey) {
      dayKey = key;
      const day = d.getDate(), mon = F.mon.format(d), y = d.getFullYear();
      const era = y - 2018;
      dayInfo = {
        wd: F.wd.format(d),
        wds: F.wds.format(d).replace('.', ''),
        dt: day + '. ' + mon,
        dtY: day + '. ' + mon + ' ' + y,
        dts: day + '. ' + F.mons.format(d).replace('.', ''),
        dnum: pad2(day) + '.' + pad2(d.getMonth() + 1) + '.',
        day: String(day),
        week: 'KW ' + isoWeek(d),
        doy: dayOfYear(d),
        jpWd: '日月火水木金土'[d.getDay()] + '曜日',
        jpDate: kanji(d.getMonth() + 1) + '月' + kanji(day) + '日',
        jpEra: era > 0 ? '令和' + (era === 1 ? '元' : kanji(era)) + '年' : ''
      };
    }
    const hr = S.h12 ? (H % 12 || 12) : H;
    return Object.assign({
      H, M, S: Sec,
      hh: S.h12 ? (hr < 10 ? ' ' + hr : String(hr)) : pad2(hr),
      mm: pad2(M), ss: pad2(Sec),
      ap: S.h12 ? (H < 12 ? 'AM' : 'PM') : '',
      pm: H >= 12
    }, dayInfo);
  }

  /* ───────────── Bausteine ───────────── */

  function Digit() {
    const el = h('span', 'd');
    let cur = null;
    return {
      el,
      set(v, anim) {
        if (v === cur) return;
        const txt = v === ' ' ? '' : v;
        const old = el.lastElementChild;
        const g = h('span', 'g', txt);
        el.setAttribute('data-v', txt);
        if (old) {
          if (anim) {
            old.classList.remove('in');
            old.classList.add('out');
            const rm = () => old.remove();
            old.addEventListener('animationend', rm, { once: true });
            setTimeout(rm, 1500);
            g.classList.add('in');
          } else {
            while (el.firstChild) el.firstChild.remove();
          }
        }
        el.appendChild(g);
        cur = v;
      }
    };
  }

  function textClock() {
    const hh = [Digit(), Digit()], mm = [Digit(), Digit()], ss = [Digit(), Digit()];
    const ap = h('span', 'ap');
    const el = h('div', 'time', [
      h('span', 'grp hh', [hh[0].el, hh[1].el]),
      h('span', 'col', ':'),
      h('span', 'grp mm', [mm[0].el, mm[1].el]),
      h('span', 'ss', [ss[0].el, ss[1].el]),
      ap
    ]);
    return {
      el,
      set(t, a) {
        hh[0].set(t.hh[0], a); hh[1].set(t.hh[1], a);
        mm[0].set(t.mm[0], a); mm[1].set(t.mm[1], a);
        if (S.seconds) { ss[0].set(t.ss[0], a); ss[1].set(t.ss[1], a); }
        setText(ap, t.ap);
      }
    };
  }

  function metaRow() {
    const wd = h('span', 'wd'), dt = h('span', 'dt');
    return { el: h('div', 'meta', [wd, dt]), set(t) { setText(wd, t.wd); setText(dt, t.dt); } };
  }

  function FlipCard(cls) {
    const mk = c => { const n = h('span', 'n'); return { e: h('div', c, [n]), n }; };
    const top = mk('half top'), bot = mk('half bot'), ft = mk('half top flap'), fb = mk('half bot flap');
    const el = h('div', 'card ' + cls, [top.e, bot.e, ft.e, fb.e, h('i', 'seam'), h('i', 'hinge l'), h('i', 'hinge r')]);
    let cur = null, timer = 0;
    const settle = () => {
      clearTimeout(timer);
      el.classList.remove('flip');
      top.n.textContent = bot.n.textContent = cur;
    };
    return {
      el,
      set(v, anim) {
        v = v.trim();
        if (v === cur) return;
        if (el.classList.contains('flip')) settle();
        const prev = cur;
        cur = v;
        if (prev === null || !anim) { top.n.textContent = bot.n.textContent = v; return; }
        ft.n.textContent = prev; bot.n.textContent = prev;
        fb.n.textContent = v; top.n.textContent = v;
        void el.offsetWidth;
        el.classList.add('flip');
        timer = setTimeout(settle, 720);
      }
    };
  }

  const GLYPH = {
    '0': '01110100011000110001100011000101110',
    '1': '00100011000010000100001000010001110',
    '2': '01110100010000100010001000100011111',
    '3': '11110000010000101110000010000111110',
    '4': '00010001100101010010111110001000010',
    '5': '11111100001111000001000011000101110',
    '6': '00110010001000011110100011000101110',
    '7': '11111000010001000100010000100001000',
    '8': '01110100011000101110100011000101110',
    '9': '01110100011000101111000010001001100'
  };
  function DotDigit() {
    const el = h('span', 'dm'), dots = [];
    for (let i = 0; i < 35; i++) {
      const d = h('i');
      d.style.setProperty('--i', (i % 5) + Math.floor(i / 5));
      dots.push(d); el.appendChild(d);
    }
    let cur = null;
    return {
      el,
      set(v) {
        if (v === cur) return;
        cur = v;
        const p = GLYPH[v] || '';
        for (let i = 0; i < 35; i++) dots[i].classList.toggle('on', p[i] === '1');
      }
    };
  }

  const SEG = {
    a: '14,9 23,0 77,0 86,9 77,18 23,18',
    b: '91,13 100,22 100,77 91,86 82,77 82,22',
    c: '91,94 100,103 100,158 91,167 82,158 82,103',
    d: '14,171 23,162 77,162 86,171 77,180 23,180',
    e: '9,94 18,103 18,158 9,167 0,158 0,103',
    f: '9,13 18,22 18,77 9,86 0,77 0,22',
    g: '14,90 23,81 77,81 86,90 77,99 23,99'
  };
  const SEGMAP = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg' };
  function SegDigit() {
    const el = h('span', 'seg');
    el.innerHTML = '<svg viewBox="0 0 100 180" aria-hidden="true">' +
      Object.keys(SEG).map(k => '<polygon data-s="' + k + '" points="' + SEG[k] + '"/>').join('') + '</svg>';
    const ps = Array.from(el.querySelectorAll('polygon'));
    let cur = null;
    return {
      el,
      set(v) {
        if (v === cur) return;
        cur = v;
        const on = SEGMAP[v] || '';
        ps.forEach(p => p.classList.toggle('on', on.indexOf(p.getAttribute('data-s')) > -1));
      }
    };
  }

  const fxLayer = html => { const fx = h('div', 'fx'); fx.innerHTML = html; return fx; };

  /* ───────────── Die zehn Zifferblätter ───────────── */

  const FACES = {
    midnight(el) {
      const c = textClock(), m = metaRow();
      el.appendChild(h('div', 'pad', [c.el, m.el]));
      return { update(t, a) { c.set(t, a); m.set(t); } };
    },

    flip(el) {
      const H = FlipCard('hr'), M = FlipCard('mn'), X = FlipCard('sec');
      const ap = h('span', 'ap'), m = metaRow();
      H.el.appendChild(ap);
      el.appendChild(h('div', 'pad', [h('div', 'cards', [H.el, M.el, X.el]), m.el]));
      return {
        update(t, a) {
          H.set(t.hh, a); M.set(t.mm, a);
          if (S.seconds) X.set(t.ss, a);
          setText(ap, t.ap); m.set(t);
        }
      };
    },

    nothing(el) {
      const d = [DotDigit(), DotDigit(), DotDigit(), DotDigit()];
      const wd = h('span', 'wd'), dt = h('span', 'dt'), ap = h('span', 'ap');
      const row = h('div', 'secrow'), secs = [];
      for (let i = 0; i < 60; i++) { const b = h('b'); secs.push(b); row.appendChild(b); }
      el.appendChild(h('div', 'pad', [h('div', 'nt', [
        h('div', 'nt-head', [h('span', 'nt-l', [h('i', 'nt-dot'), wd]), h('span', 'nt-r', [dt, ap])]),
        h('div', 'dmrow', [h('span', 'dmg', [d[0].el, d[1].el]), h('span', 'dmcol', [h('i'), h('i')]), h('span', 'dmg', [d[2].el, d[3].el])]),
        row
      ])]));
      let last = -1;
      return {
        update(t) {
          d[0].set(t.hh[0]); d[1].set(t.hh[1]); d[2].set(t.mm[0]); d[3].set(t.mm[1]);
          setText(wd, t.wd); setText(dt, t.dts); setText(ap, t.ap);
          if (S.seconds && t.S !== last) {
            last = t.S;
            for (let i = 0; i < 60; i++) secs[i].className = i < t.S ? 'past' : i === t.S ? 'now' : '';
          }
        }
      };
    },

    sunset(el) {
      const c = textClock(), m = metaRow();
      el.appendChild(fxLayer('<i class="b3"></i><i class="b2"></i><i class="b1"></i><i class="b4"></i><div class="grain"></div>'));
      el.appendChild(h('div', 'pad', [c.el, m.el]));
      return { update(t, a) { c.set(t, a); m.set(t); } };
    },

    swiss(el) {
      const c = textClock();
      const wd = h('span', 'wd'), dt = h('span', 'dt'), kw = h('span'), doy = h('span'), bar = h('i');
      const grid = h('div', 'sw-grid');
      for (let i = 0; i < 12; i++) grid.appendChild(h('i'));
      el.appendChild(h('div', 'pad', [h('div', 'sw', [
        grid,
        h('div', 'sw-top', [
          h('div', 'sw-bar', [bar]),
          h('div', 'sw-meta', [
            h('span', 'sw-c c-wd', [h('i', 'sq'), wd]),
            h('span', 'sw-c c-dt', [dt]),
            h('span', 'sw-c c-dt', [kw]),
            h('span', 'sw-c c-dt', [doy])
          ])
        ]),
        c.el
      ])]));
      let lastP = -1;
      return {
        update(t, a) {
          c.set(t, a);
          setText(wd, t.wd); setText(dt, t.dtY); setText(kw, t.week); setText(doy, 'Tag ' + t.doy);
          const p = S.seconds ? (t.S + 1) / 60 : (t.M * 60 + t.S + 1) / 3600;
          if (p !== lastP) {
            if (p < lastP || lastP < 0 || !a) {
              bar.classList.add('reset');
              bar.style.transform = 'scaleX(' + (lastP < 0 || !a ? p : 0) + ')';
              void bar.offsetWidth;
              bar.classList.remove('reset');
            }
            bar.style.transform = 'scaleX(' + p + ')';
            lastP = p;
          }
        }
      };
    },

    analog(el) {
      let svg = '<svg viewBox="-100 -100 200 200" aria-hidden="true">';
      for (let i = 0; i < 60; i++) {
        const r = 'transform="rotate(' + (i * 6) + ')"';
        if (i === 0) svg += '<line class="hb" x1="-2.1" y1="-78" x2="-2.1" y2="-93"/><line class="hb" x1="2.1" y1="-78" x2="2.1" y2="-93"/>';
        else if (i % 15 === 0) svg += '<line class="hb q" x1="0" y1="-78" x2="0" y2="-93" ' + r + '/>';
        else if (i % 5 === 0) svg += '<line class="hb" x1="0" y1="-81" x2="0" y2="-93" ' + r + '/>';
        else svg += '<line class="mt" x1="0" y1="-90" x2="0" y2="-93" ' + r + '/>';
      }
      svg += '</svg>';
      const dial = h('div', 'dial');
      dial.innerHTML = '<div class="dial-bg"></div>' + svg;
      const wd = h('div', 'wd'), dw = h('div', 'datew dt');
      const mk = c => h('div', 'hand ' + c, [h('i')]);
      const hr = mk('hr'), mn = mk('mn'), sc = mk('sc');
      [h('div', 'brand', 'MŌMENT'), wd, dw, hr, mn, sc, h('div', 'cap')].forEach(n => dial.appendChild(n));
      el.appendChild(h('div', 'pad', [dial]));

      const spin = (node, dur) => node.animate
        ? node.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: dur, iterations: Infinity })
        : null;
      const aS = spin(sc, 60000), aM = spin(mn, 3600000), aH = spin(hr, 43200000);
      const sync = () => {
        const d = new Date();
        const ms = d.getSeconds() * 1000 + d.getMilliseconds();
        const mm = d.getMinutes() * 60000 + ms;
        const hm = (d.getHours() % 12) * 3600000 + mm;
        if (aS) {
          const cur = (aS.currentTime || 0) % 60000;
          const drift = Math.abs(cur - ms);
          if (Math.min(drift, 60000 - drift) > 40) { aS.currentTime = ms; aM.currentTime = mm; aH.currentTime = hm; }
        } else {
          sc.style.transform = 'rotate(' + (ms / 60000 * 360) + 'deg)';
          mn.style.transform = 'rotate(' + (mm / 3600000 * 360) + 'deg)';
          hr.style.transform = 'rotate(' + (hm / 43200000 * 360) + 'deg)';
        }
      };
      if (aS) { aS.currentTime = -1; }
      return {
        update(t) { sync(); setText(wd, t.wd); setText(dw, t.day); },
        destroy() { [aS, aM, aH].forEach(a => a && a.cancel()); }
      };
    },

    aura(el) {
      const c = textClock(), m = metaRow();
      el.appendChild(fxLayer('<div class="orb o4"><i></i></div><div class="orb o2"><i></i></div><div class="orb o1"><i></i></div><div class="orb o3"><i></i></div><div class="grain"></div>'));
      el.appendChild(h('div', 'pad', [c.el, m.el]));
      return { update(t, a) { c.set(t, a); m.set(t); } };
    },

    led(el) {
      const d = [SegDigit(), SegDigit(), SegDigit(), SegDigit()], sd = [SegDigit(), SegDigit()];
      const am = h('span', '', 'AM'), pm = h('span', '', 'PM');
      const wd = h('span', 'wd'), dt = h('span', 'dt');
      el.appendChild(h('div', 'pad', [h('div', 'led-panel', [
        h('div', 'led-row', [d[0].el, d[1].el, h('span', 'lcol', [h('i'), h('i')]), d[2].el, d[3].el, h('span', 'led-ss', [sd[0].el, sd[1].el])]),
        h('div', 'led-foot', [h('span', 'led-ind', [am, pm]), h('span', 'led-date', [wd, dt])])
      ])]));
      return {
        update(t) {
          d[0].set(t.hh[0]); d[1].set(t.hh[1]); d[2].set(t.mm[0]); d[3].set(t.mm[1]);
          if (S.seconds) { sd[0].set(t.ss[0]); sd[1].set(t.ss[1]); }
          am.classList.toggle('on', S.h12 && !t.pm); pm.classList.toggle('on', S.h12 && t.pm);
          setText(wd, t.wds); setText(dt, t.dnum);
        }
      };
    },

    paper(el) {
      const c = textClock();
      const wd = h('span', 'wd'), dt = h('span', 'dt'), mast = h('span', 'mast'), say = h('div', 'pp-say');
      el.appendChild(fxLayer('<div class="grain"></div>'));
      el.appendChild(h('div', 'pad', [h('div', 'pp', [
        h('div', 'pp-top', [wd, mast, dt]), h('i', 'rule r2'), c.el, h('i', 'rule'), say
      ])]));
      return {
        update(t, a) {
          c.set(t, a);
          setText(wd, t.wd); setText(dt, t.dtY); setText(mast, '№ ' + t.doy);
          setText(say, phrase(t.H, t.M));
        }
      };
    },

    tokyo(el) {
      const c = textClock();
      const era = h('span', 'dt'), date = h('span', 'dt'), wd = h('span', 'wd');
      el.appendChild(fxLayer('<div class="sun"></div>'));
      el.appendChild(h('div', 'pad', [c.el]));
      el.appendChild(h('div', 'tk-v', [era, date, wd]));
      return {
        update(t, a) { c.set(t, a); setText(era, t.jpEra); setText(date, t.jpDate); setText(wd, t.jpWd); }
      };
    }
  };

  /* ───────────── Zifferblatt-Verwaltung ───────────── */

  const stage = $('#stage');
  const app = $('#app');
  const live = new Set();
  let nightNow = false;

  const hexRgb = hex => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  };

  function applyFace(f) {
    const c = f.el.classList, st = f.el.style;
    c.toggle('no-sec', !S.seconds);
    c.toggle('no-date', !S.date);
    c.toggle('no-day', !S.weekday);
    c.toggle('h12', !!S.h12);
    c.toggle('night', nightNow && !f.preview);
    st.setProperty('--k', String(S.scale / 100));
    const rgb = S.color === 'auto' ? null : hexRgb(S.color);
    if (rgb) { st.setProperty('--ua', S.color); st.setProperty('--ua-rgb', rgb); }
    else { st.removeProperty('--ua'); st.removeProperty('--ua-rgb'); }
  }

  function measure(f) {
    const w = f.el.clientWidth, ht = f.el.clientHeight;
    if (!w || !ht) return;
    const st = f.el.style;
    st.setProperty('--vw', (w / 100) + 'px');
    st.setProperty('--vh', (ht / 100) + 'px');
    st.setProperty('--vmin', (Math.min(w, ht) / 100) + 'px');
    st.setProperty('--vmax', (Math.max(w, ht) / 100) + 'px');
    f.el.classList.toggle('portrait', w / ht < 0.92);
  }

  function mountFace(id, parent, preview) {
    const el = h('div', 'face f-' + id);
    const api = FACES[id](el);
    const f = { id, el, preview: !!preview, update: api.update };
    parent.appendChild(el);
    applyFace(f);
    measure(f);
    let ro = null;
    if ('ResizeObserver' in window) { ro = new ResizeObserver(() => measure(f)); ro.observe(el); }
    f.destroy = () => {
      if (ro) ro.disconnect();
      if (api.destroy) api.destroy();
      live.delete(f);
      el.remove();
    };
    live.add(f);
    f.update(model(new Date()), false);
    return f;
  }

  if (!('ResizeObserver' in window)) {
    const remeasure = () => live.forEach(measure);
    window.addEventListener('resize', remeasure);
    window.addEventListener('orientationchange', () => setTimeout(remeasure, 300));
  }

  const inRange = (now, from, to) => {
    const p = s => { const a = String(s).split(':'); return (+a[0] || 0) * 60 + (+a[1] || 0); };
    const n = now.getHours() * 60 + now.getMinutes(), a = p(from), b = p(to);
    return a === b ? false : a < b ? (n >= a && n < b) : (n >= a || n < b);
  };
  const computeNight = now => S.night === 'on' || (S.night === 'auto' && inRange(now, S.nightFrom, S.nightTo));

  /* ───────────── Themewechsel ───────────── */

  let cur = null, trans = null;
  const themeIndex = id => Math.max(0, THEMES.findIndex(t => t.id === id));

  function begin(dir, idx) {
    const n = THEMES.length;
    const i = idx == null ? (cur.idx + dir + n) % n : idx;
    const face = mountFace(THEMES[i].id, stage, false);
    face.el.style.opacity = '0';
    trans = { dir, idx: i, face, p: 0, timer: 0, commit: false };
    setProgress(0);
  }
  function setProgress(p) {
    trans.p = p;
    const off = stage.clientWidth * 0.16;
    cur.face.el.style.transform = 'scale(' + (1 + 0.03 * p) + ')';
    trans.face.el.style.transform = 'translate3d(' + (trans.dir * (1 - p) * off) + 'px,0,0) scale(' + (1.05 - 0.05 * p) + ')';
    trans.face.el.style.opacity = String(p);
  }
  function settle() {
    const t = trans;
    if (!t) return;
    clearTimeout(t.timer);
    trans = null;
    const clean = f => { f.el.classList.remove('tr'); f.el.style.transform = ''; f.el.style.opacity = ''; };
    if (t.commit) {
      cur.face.destroy();
      cur = { idx: t.idx, face: t.face };
      clean(cur.face);
      S.theme = THEMES[cur.idx].id;
      save();
      chrome();
    } else {
      t.face.destroy();
      clean(cur.face);
    }
  }
  function finish(commit) {
    if (!trans) return;
    trans.commit = commit;
    cur.face.el.classList.add('tr');
    trans.face.el.classList.add('tr');
    void trans.face.el.offsetWidth;
    setProgress(commit ? 1 : 0);
    trans.timer = setTimeout(settle, 660);
  }
  function flush() { if (trans) settle(); }
  function step(dir) { flush(); begin(dir); void trans.face.el.offsetWidth; finish(true); }
  function jumpTo(i) {
    flush();
    if (i === cur.idx) return;
    begin(i > cur.idx ? 1 : -1, i);
    void trans.face.el.offsetWidth;
    finish(true);
  }

  /* ───────────── Rahmen: Farben, HUD, Abdunklung ───────────── */

  const hud = $('#hud'), dim = $('#dim'), themeMeta = $('meta[name="theme-color"]');
  const hudNum = $('#hud-num'), hudName = $('#hud-name'), hudDots = $('#hud-dots');
  THEMES.forEach(() => hudDots.appendChild(h('i')));

  function chrome() {
    const th = THEMES[cur.idx];
    const bg = nightNow ? '#000000' : th.bg;
    app.setAttribute('data-tone', nightNow ? 'dark' : th.tone);
    document.body.style.backgroundColor = bg;
    stage.style.backgroundColor = bg;
    if (themeMeta) themeMeta.setAttribute('content', bg);
    setText(hudNum, pad2(cur.idx + 1));
    setText(hudName, th.name);
    Array.from(hudDots.children).forEach((d, i) => d.classList.toggle('on', i === cur.idx));
    setText($('#set-theme-name'), pad2(cur.idx + 1) + '  ' + th.name);
    const nb = $('#hud-night-label');
    setText(nb, S.night === 'on' ? 'Nacht: Ein' : S.night === 'auto' ? 'Nacht: Auto' : 'Nacht: Aus');
  }

  function applyAll() {
    nightNow = computeNight(new Date());
    const t = model(new Date());
    live.forEach(f => { applyFace(f); f.update(t, false); });
    dim.style.opacity = String(1 - Math.max(10, Math.min(100, S.brightness)) / 100);
    if (cur) chrome();
  }

  let hudTimer = 0;
  function showHUD(ms) {
    hud.classList.add('on');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(hideHUD, ms || 3000);
  }
  function hideHUD() {
    clearTimeout(hudTimer);
    hud.classList.remove('on');
    if (hud.classList.contains('hint')) setTimeout(() => hud.classList.remove('hint'), 500);
  }

  const toastEl = $('#toast');
  let toastTimer = 0;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), 3200);
  }

  /* ───────────── Gesten ───────────── */

  const lp = $('#lp');
  let ptr = null;
  const hideLP = () => lp.classList.remove('on');

  const gDown = (id, x, y) => {
    if (ptr) return;
    flush();
    ptr = { id, x, y, mode: '', lx: x, lt: performance.now(), vx: 0, timer: 0 };
    lp.style.left = x + 'px';
    lp.style.top = y + 'px';
    lp.classList.remove('on'); void lp.offsetWidth; lp.classList.add('on');
    ptr.timer = setTimeout(() => {
      if (ptr && !ptr.mode) { ptr.mode = 'long'; hideLP(); openSettings(); }
    }, 600);
    acquireWake();
  };
  const gMove = (id, x, y) => {
    if (!ptr || id !== ptr.id) return;
    const dx = x - ptr.x, dy = y - ptr.y;
    if (!ptr.mode && Math.hypot(dx, dy) > 10) {
      clearTimeout(ptr.timer); hideLP();
      ptr.mode = Math.abs(dx) > Math.abs(dy) ? 'drag' : 'void';
    }
    if (ptr.mode !== 'drag') return;
    const now = performance.now();
    if (now > ptr.lt) { ptr.vx = (x - ptr.lx) / (now - ptr.lt); ptr.lx = x; ptr.lt = now; }
    if (dx === 0) return;
    const dir = dx < 0 ? 1 : -1;
    if (!trans || trans.dir !== dir) { if (trans) settle(); begin(dir); }
    setProgress(Math.min(1, Math.abs(dx) / (stage.clientWidth * 0.55)));
  };
  const gUp = (id, cancelled) => {
    if (!ptr || id !== ptr.id) return;
    clearTimeout(ptr.timer); hideLP();
    const mode = ptr.mode, vx = ptr.vx;
    ptr = null;
    if (mode === 'drag' && trans) {
      const flick = Math.abs(vx) > 0.45 && (vx < 0 ? 1 : -1) === trans.dir;
      finish(!cancelled && (trans.p > 0.3 || flick));
    } else if (mode === '' && !cancelled) {
      if (hud.classList.contains('on')) hideHUD(); else showHUD();
    }
  };

  if (window.PointerEvent) {
    stage.addEventListener('pointerdown', e => {
      if (e.button) return;
      try { stage.setPointerCapture(e.pointerId); } catch (_) { /* nicht kritisch */ }
      gDown(e.pointerId, e.clientX, e.clientY);
    });
    stage.addEventListener('pointermove', e => gMove(e.pointerId, e.clientX, e.clientY));
    stage.addEventListener('pointerup', e => gUp(e.pointerId, false));
    stage.addEventListener('pointercancel', e => gUp(e.pointerId, true));
  } else {
    /* iPadOS 12 und älter: Touch-Ereignisse statt Pointer-Ereignissen. */
    const touchOf = e => { for (let i = 0; i < e.changedTouches.length; i++) { if (ptr && e.changedTouches[i].identifier === ptr.id) return e.changedTouches[i]; } return null; };
    stage.addEventListener('touchstart', e => {
      e.preventDefault();
      const t = e.changedTouches[0];
      gDown(t.identifier, t.clientX, t.clientY);
    }, { passive: false });
    stage.addEventListener('touchmove', e => {
      e.preventDefault();
      const t = touchOf(e);
      if (t) gMove(t.identifier, t.clientX, t.clientY);
    }, { passive: false });
    stage.addEventListener('touchend', e => { e.preventDefault(); const t = touchOf(e); if (t) gUp(t.identifier, false); }, { passive: false });
    stage.addEventListener('touchcancel', e => { const t = touchOf(e); if (t) gUp(t.identifier, true); });
    stage.addEventListener('mousedown', e => { if (!e.button) gDown('mouse', e.clientX, e.clientY); });
    window.addEventListener('mousemove', e => gMove('mouse', e.clientX, e.clientY));
    window.addEventListener('mouseup', () => gUp('mouse', false));
  }
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());

  /* ───────────── Einstellungen (Oberfläche) ───────────── */

  const sheet = $('#sheet'), scrim = $('#scrim');
  const renderers = [];
  const renderSettings = () => renderers.forEach(r => r());
  const commit = () => { save(); renderSettings(); applyAll(); };

  function openSettings() {
    hideHUD();
    renderSettings();
    sheet.classList.add('on'); scrim.classList.add('on');
    sheet.setAttribute('aria-hidden', 'false');
  }
  function closeSettings() {
    sheet.classList.remove('on'); scrim.classList.remove('on');
    sheet.setAttribute('aria-hidden', 'true');
  }
  scrim.addEventListener('click', closeSettings);
  $('#set-done').addEventListener('click', closeSettings);

  const bindToggle = (id, key, after) => {
    const b = $('#' + id);
    b.addEventListener('click', () => { S[key] = !S[key]; commit(); if (after) after(); });
    renderers.push(() => b.setAttribute('aria-checked', String(!!S[key])));
  };
  const bindSeg = (id, get, set) => {
    const g = $('#' + id);
    g.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; set(b.getAttribute('data-v')); commit(); });
    renderers.push(() => Array.from(g.children).forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === get()))));
  };
  const bindRange = (id, key, outId) => {
    const r = $('#' + id), o = $('#' + outId);
    r.addEventListener('input', () => { S[key] = +r.value; commit(); });
    renderers.push(() => {
      r.value = S[key];
      r.style.setProperty('--p', ((S[key] - r.min) / (r.max - r.min) * 100) + '%');
      o.textContent = S[key] + ' %';
    });
  };

  bindSeg('set-h12', () => (S.h12 ? '12' : '24'), v => { S.h12 = v === '12'; });
  bindToggle('set-seconds', 'seconds');
  bindToggle('set-weekday', 'weekday');
  bindToggle('set-date', 'date');
  bindRange('set-scale', 'scale', 'out-scale');
  bindRange('set-brightness', 'brightness', 'out-brightness');
  bindSeg('set-night', () => S.night, v => { S.night = v; });
  bindToggle('set-wake', 'wake', () => { if (S.wake) acquireWake(true); else releaseWake(); });

  const nf = $('#set-night-from'), nt = $('#set-night-to');
  nf.addEventListener('change', () => { if (nf.value) { S.nightFrom = nf.value; commit(); } });
  nt.addEventListener('change', () => { if (nt.value) { S.nightTo = nt.value; commit(); } });
  renderers.push(() => {
    nf.value = S.nightFrom; nt.value = S.nightTo;
    Array.from(document.querySelectorAll('[data-auto]')).forEach(r => { r.hidden = S.night !== 'auto'; });
  });

  const SWATCHES = [
    ['#ffffff', 'Weiß'], ['#ffb340', 'Bernstein'], ['#ff6b4a', 'Koralle'], ['#ff3b30', 'Rot'],
    ['#ff7eb6', 'Rosé'], ['#5ee6a8', 'Mint'], ['#64d2ff', 'Eisblau'], ['#9f8bff', 'Flieder']
  ];
  const colorsEl = $('#set-colors');
  const swBtns = [];
  const mkSw = (val, label, cls) => {
    const b = h('button', 's-sw' + (cls ? ' ' + cls : ''));
    b.type = 'button'; b.setAttribute('aria-label', label);
    if (val !== 'auto') b.style.setProperty('--c', val);
    b.addEventListener('click', () => { S.color = val; commit(); });
    swBtns.push([val, b]); colorsEl.appendChild(b);
  };
  mkSw('auto', 'Automatisch', 'auto');
  SWATCHES.forEach(s => mkSw(s[0], s[1]));
  const customWrap = h('label', 's-sw custom');
  const customIn = h('input');
  customIn.type = 'color'; customIn.id = 'set-color-custom'; customIn.setAttribute('aria-label', 'Eigene Farbe');
  customWrap.appendChild(customIn); colorsEl.appendChild(customWrap);
  customIn.addEventListener('input', () => { S.color = customIn.value; commit(); });
  renderers.push(() => {
    let known = false;
    swBtns.forEach(p => { const on = p[0] === S.color; known = known || on; p[1].setAttribute('aria-pressed', String(on)); });
    customWrap.setAttribute('aria-pressed', String(!known));
    if (!known && hexRgb(S.color)) customIn.value = S.color;
  });

  /* ───────────── Wake Lock & Vollbild ───────────── */

  const wakeNote = $('#wake-note');
  const wakeSupported = 'wakeLock' in navigator;
  let wakeLock = null, wakeBusy = false;
  function wakeStatus() {
    if (!wakeSupported) wakeNote.textContent = 'Dieser Browser kann den Bildschirm nicht selbst wach halten. Stelle auf dem iPad unter Einstellungen → Anzeige & Helligkeit → Automatische Sperre „Nie“ ein.';
    else if (!S.wake) wakeNote.textContent = 'Der Bildschirm schaltet sich nach der üblichen Zeit ab.';
    else if (wakeLock) wakeNote.textContent = 'Aktiv. Der Bildschirm bleibt an, solange MŌMENT sichtbar ist.';
    else wakeNote.textContent = 'Wird beim nächsten Tippen auf die Uhr aktiviert.';
  }
  function acquireWake(verbose) {
    if (!S.wake || wakeLock || wakeBusy || document.hidden) return;
    if (!wakeSupported) { if (verbose) toast('Wachhalten wird von diesem Browser nicht unterstützt.'); wakeStatus(); return; }
    wakeBusy = true;
    navigator.wakeLock.request('screen').then(l => {
      wakeLock = l;
      l.addEventListener('release', () => { wakeLock = null; wakeStatus(); });
    }).catch(() => {
      if (verbose) toast('Der Bildschirm lässt sich hier nicht wach halten.');
    }).then(() => { wakeBusy = false; wakeStatus(); });
  }
  function releaseWake() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
    wakeStatus();
  }
  renderers.push(wakeStatus);

  const root = document.documentElement;
  const reqFS = root.requestFullscreen || root.webkitRequestFullscreen;
  const exitFS = document.exitFullscreen || document.webkitExitFullscreen;
  const isFS = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const standalone = !!navigator.standalone || (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches));
  const fsAvailable = !!reqFS && !standalone;
  function toggleFS() {
    if (!fsAvailable) return;
    try {
      const r = isFS() ? exitFS.call(document) : reqFS.call(root);
      if (r && r.catch) r.catch(() => toast('Vollbild ist hier nicht verfügbar. Lege MŌMENT auf den Home-Bildschirm.'));
    } catch (e) { toast('Vollbild ist hier nicht verfügbar. Lege MŌMENT auf den Home-Bildschirm.'); }
  }
  const fsRender = () => {
    setText($('#set-fs'), isFS() ? 'Beenden' : 'Starten');
    setText($('#hud-fs-label'), isFS() ? 'Verkleinern' : 'Vollbild');
  };
  $('#row-fs').hidden = !fsAvailable;
  $('#hud-fs').hidden = !fsAvailable;
  $('#install-note').hidden = standalone;
  $('#set-fs').addEventListener('click', toggleFS);
  document.addEventListener('fullscreenchange', fsRender);
  document.addEventListener('webkitfullscreenchange', fsRender);
  renderers.push(fsRender);

  /* ───────────── Theme-Auswahl mit Live-Vorschau ───────────── */

  const picker = $('#picker'), grid = $('#pk-grid');
  let pickerFaces = [];

  function layoutPicker() {
    const Ht = grid.clientHeight;
    let W = grid.clientWidth;
    const ar = stage.clientWidth / Math.max(1, stage.clientHeight);
    const n = THEMES.length, cap = 34;
    const gap = Math.round(Math.max(14, Math.min(26, W * 0.022)));
    if (noFlexGap) W -= gap;
    let best = null;
    for (let c = 2; c <= 6; c++) {
      const tw = Math.floor((W - gap * (c - 1)) / c);
      const rows = Math.ceil(n / c);
      const total = rows * (tw / ar + cap) + (rows - 1) * gap;
      if (total <= Ht && (!best || tw > best.tw)) best = { tw };
    }
    if (!best) best = { tw: Math.floor((W - gap * 2) / 3) };
    grid.style.setProperty('--tw', best.tw + 'px');
    grid.style.setProperty('--gap', gap + 'px');
    grid.style.setProperty('--ar', String(ar));
  }

  function openPicker() {
    hideHUD(); closeSettings(); flush();
    pickerFaces.forEach(f => f.destroy());
    pickerFaces = [];
    grid.textContent = '';
    layoutPicker();
    THEMES.forEach((th, i) => {
      const view = h('div', 'tile-view');
      const tile = h('button', 'tile' + (i === cur.idx ? ' sel' : ''), [view, h('div', 'tile-cap', [h('b', '', pad2(i + 1)), h('span', '', th.name)])]);
      tile.type = 'button';
      tile.style.setProperty('--n', String(i));
      tile.addEventListener('click', () => { closePicker(); jumpTo(i); });
      grid.appendChild(tile);
      pickerFaces.push(mountFace(th.id, view, true));
    });
    picker.classList.add('on');
    picker.setAttribute('aria-hidden', 'false');
  }
  function closePicker() {
    picker.classList.remove('on');
    picker.setAttribute('aria-hidden', 'true');
    const old = pickerFaces;
    pickerFaces = [];
    setTimeout(() => {
      old.forEach(f => f.destroy());
      if (!picker.classList.contains('on')) grid.textContent = '';
    }, 450);
  }
  $('#pk-close').addEventListener('click', closePicker);
  $('#set-themes').addEventListener('click', openPicker);
  window.addEventListener('resize', () => { if (picker.classList.contains('on')) layoutPicker(); });

  /* ───────────── HUD-Aktionen & Tastatur ───────────── */

  const cycleNight = () => {
    S.night = S.night === 'off' ? 'on' : S.night === 'on' ? 'auto' : 'off';
    commit();
    toast(S.night === 'on' ? 'Nachtmodus ein' : S.night === 'auto' ? 'Nachtmodus automatisch, ' + S.nightFrom + ' bis ' + S.nightTo + ' Uhr' : 'Nachtmodus aus');
  };
  hud.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.getAttribute('data-act');
    showHUD();
    if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'themes') openPicker();
    else if (act === 'night') cycleNight();
    else if (act === 'fs') toggleFS();
    else if (act === 'settings') openSettings();
  });

  document.addEventListener('keydown', e => {
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.key !== 'Escape') return;
    const overlay = picker.classList.contains('on') || sheet.classList.contains('on');
    if (e.key === 'Escape') { closePicker(); closeSettings(); hideHUD(); }
    else if (overlay) return;
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 't' || e.key === 'T') openPicker();
    else if (e.key === 's' || e.key === 'S') openSettings();
    else if (e.key === 'n' || e.key === 'N') cycleNight();
    else if (e.key === 'f' || e.key === 'F') toggleFS();
  });

  /* ───────────── Takt ───────────── */

  let tickTimer = 0;
  function tick() {
    clearTimeout(tickTimer);
    if (document.hidden) return;
    const now = new Date();
    if (computeNight(now) !== nightNow) applyAll();
    const t = model(now);
    live.forEach(f => f.update(t, true));
    tickTimer = setTimeout(tick, 1000 - now.getMilliseconds() + 6);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(tickTimer); return; }
    tick(); acquireWake();
  });

  /* ───────────── Start ───────────── */

  nightNow = computeNight(new Date());
  const startIdx = themeIndex(S.theme);
  cur = { idx: startIdx, face: mountFace(THEMES[startIdx].id, stage, false) };
  renderSettings();
  applyAll();
  tick();
  acquireWake();

  if (firstRun || !S.seenHint) {
    hud.classList.add('hint');
    showHUD(6000);
    S.seenHint = true;
    save();
  }

  window.__momentReady = true;

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    /* Übernimmt eine neue Version die Seite, einmal neu laden, damit sie sofort sichtbar ist. */
    if (navigator.serviceWorker.controller) {
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      });
    }
    window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* z. B. in eingebetteter Vorschau */ }); });
  }
})();
