/* Guided tours (ORURCT1-30, ORURCT1-41).
   Two tours: "home" (the Home page) and "intake" (the Intake Requests form in
   the portal). Each starts the first time a person reaches its page, and can
   be replayed from any element with data-tour-start="<tour>" (the Home footer
   link, the link above the intake form). Each step points at a part of the
   page; a step whose target is hidden is shown in the middle of the window,
   or, for a site menu link on small screens, at the menu button. A step
   marked optional is left out when its target is hidden (the Admin Portal in
   User view). Finishing or skipping a tour is remembered in this browser. */
(function () {
  var navLink = function (href) { return '.header-nav-menu a[href="' + href + '"]'; };
  var TOURS = {
    home: { key: 'oru.tour.done', steps: [
      { title: 'Welcome to the O&R Innovation Hub',
        text: 'This short tour shows you where everything is. It takes less than a minute.' },
      { target: '#welcome', title: 'Start with the video',
        text: 'A 35-second introduction to the hub and what you can do here.' },
      { target: navLink('initiatives.html'), title: 'Initiatives',
        text: 'See the initiatives under way across O&R and how they help teams work smarter.' },
      { target: navLink('training.html'), title: 'Training',
        text: 'Find training sessions, and request one for your team.' },
      { target: navLink('share.html'), title: 'Share an Idea',
        text: 'Have a better way to work or to serve our customers? Suggest it here.' },
      { target: navLink('intake.html'), title: 'Intake Requests',
        text: 'Ask for a new report, a fix or data. Then follow its progress in My Requests.' },
      { target: navLink('lab.html'), title: 'Lab',
        text: 'Try the tools the team is building next, such as the report generator.' },
      { target: navLink('portal.html#exec'), title: 'Admin Portal', optional: true,
        text: 'Manage requests, the register and the reporting desk.' },
      { title: 'You are all set',
        text: 'You can take this tour again at any time from the link at the bottom of the page.' }
    ] },
    intake: { key: 'oru.tour.intake.done', steps: [
      { title: 'Raising a request',
        text: 'This quick tour walks you through the form, field by field. It takes less than a minute.' },
      { target: '#nkTitle', title: 'Request',
        text: 'Say what you need in one line, the way you would say it out loud.' },
      { target: '#nkType', title: 'Request Type',
        text: 'Choose what kind of request it is, such as a regulatory request, an executive request or a defect. The type decides who picks it up and how quickly; the note under the field shows the target time.' },
      { target: '#nkDept', title: 'Department',
        text: 'Filled in from your profile. Change it if the request is for another department.' },
      { target: '#nkSys', title: 'System and Business Area',
        text: 'Choose the system the data comes from, and the area the request is for. If you are not sure of the area, leave it as Not Sure.' },
      { target: '#nkDesc', title: 'Description',
        text: 'What is happening now, what you need instead, and who it affects. The clearer it is, the faster it moves.' },
      { target: '#nkDrop', title: 'Attachments',
        text: 'Optional. Add a screenshot, a sample spreadsheet or a document: drag files here or click to choose.' },
      { target: '#nkGuide', title: 'About Your Request',
        text: 'This panel explains each choice as you make it, and what happens after you send the request.' },
      { target: '#nkSubmit', title: 'Raise It',
        text: 'Send the request. You get a request number straight away, and you are kept informed as it moves.' },
      { target: '#rail [data-go="mine"]', title: 'My Requests', optional: true,
        text: 'Follow every request you raised, see where it is, and add comments or files.' },
      { title: 'You are all set',
        text: 'You can take this tour again at any time from the link at the top of the form.' }
    ] }
  };

  var css = [
    '.oru-tour-ring{position:fixed;z-index:100000;border-radius:12px;pointer-events:none;',
    'box-shadow:0 0 0 3px #E77613,0 0 0 9999px rgba(20,24,33,.55);transition:left .3s ease,top .3s ease,width .3s ease,height .3s ease}',
    // Same two shadows as a step with a target, so moving between them never animates the shadow.
    '.oru-tour-ring.center{left:50%;top:50%;width:0;height:0;box-shadow:0 0 0 0 transparent,0 0 0 9999px rgba(20,24,33,.55)}',
    '.oru-tour-card{position:fixed;z-index:100001;width:min(340px,calc(100vw - 32px));background:#fff;color:#2A2A2A;',
    'border-top:5px solid #E77613;border-radius:10px;box-shadow:0 18px 50px rgba(0,0,0,.35);padding:18px 20px 16px;',
    'font:15px/1.5 Outfit,Inter,Arial,sans-serif;text-align:left;transition:top .3s ease,left .3s ease}',
    '.oru-tour-card h3{margin:0 0 6px;font-size:18px;font-weight:700;color:#2A2A2A}',
    '.oru-tour-card p{margin:0 0 14px;color:#4b5563}',
    '.oru-tour-foot{display:flex;align-items:center;gap:8px}',
    '.oru-tour-count{font-size:12px;color:#6b7280;margin-right:auto}',
    '.oru-tour-card button{font:inherit;font-size:14px;font-weight:600;border-radius:6px;padding:7px 14px;cursor:pointer;border:1px solid #d1d5db;background:#fff;color:#374151}',
    '.oru-tour-card button.next{background:#c24e17;border-color:#c24e17;color:#fff}',
    '.oru-tour-card button.skip{border:0;background:none;color:#6b7280;padding:7px 4px}',
    '.oru-tour-card button:focus-visible{outline:3px solid #E77613;outline-offset:2px}'
  ].join('');

  var ring, card, tour, steps, at = 0, last;

  function visible(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }
  // The element a step points at, or null to show it in the middle.
  function targetOf(step) {
    if (!step.target) return null;
    var el = document.querySelector(step.target);
    if (visible(el)) return el;
    var menu = document.querySelector('.mobile-menu-offcanvas-toggler');
    return step.target.indexOf('.header-nav-menu') === 0 && visible(menu) ? menu : null;
  }

  function place() {
    if (!card) return;
    var el = targetOf(steps[at]);
    var vw = window.innerWidth, vh = window.innerHeight, pad = 8;
    var cw = card.offsetWidth, ch = card.offsetHeight;
    if (!el) {
      ring.className = 'oru-tour-ring center';
      ring.removeAttribute('style');
      card.style.left = Math.max(16, (vw - cw) / 2) + 'px';
      card.style.top = Math.max(16, (vh - ch) / 2) + 'px';
      return;
    }
    var r = el.getBoundingClientRect();
    ring.className = 'oru-tour-ring';
    ring.style.left = (r.left - pad) + 'px';
    // Kept on screen: a menu link sits at the very top of the window.
    var ringTop = Math.max(3, r.top - pad);
    ring.style.top = ringTop + 'px';
    ring.style.width = (r.width + pad * 2) + 'px';
    ring.style.height = (r.bottom + pad - ringTop) + 'px';
    // Below the target if it fits, otherwise above, otherwise beside it; kept inside the window.
    var top = r.bottom + pad + 14, left = r.left + r.width / 2 - cw / 2;
    if (top + ch > vh - 16) top = r.top - pad - 14 - ch;
    if (top < 16) {
      top = Math.min(Math.max(16, r.top), vh - ch - 16);
      left = r.right + pad + 14 + cw <= vw - 16 ? r.right + pad + 14 : r.left - pad - 14 - cw;
    }
    card.style.top = Math.max(16, top) + 'px';
    card.style.left = Math.min(Math.max(16, left), vw - cw - 16) + 'px';
  }

  // Scrolls a target into view. The site header is only pinned once the page
  // has scrolled a little, so for a menu link that is off screen the page
  // goes back to the top.
  function bringIntoView(el, done) {
    if (!el) return done();
    var r = el.getBoundingClientRect(), inHeader = !!el.closest('header');
    if (r.top >= (inHeader ? 0 : 80) && r.bottom <= window.innerHeight - 40) return done();
    var smoother = window.ScrollSmoother && ScrollSmoother.get && ScrollSmoother.get();
    if (inHeader) smoother ? smoother.scrollTo(0, false) : window.scrollTo(0, 0);
    else if (smoother) smoother.scrollTo(el, false, 'center center');
    else el.scrollIntoView({ block: 'center' });
    setTimeout(done, 350);
  }

  function show(i) {
    at = i;
    var s = steps[at];
    card.querySelector('h3').textContent = s.title;
    card.querySelector('p').textContent = s.text;
    card.querySelector('.oru-tour-count').textContent = 'Step ' + (at + 1) + ' of ' + steps.length;
    card.querySelector('.back').style.display = at ? '' : 'none';
    card.querySelector('.skip').style.display = at === steps.length - 1 ? 'none' : '';
    card.querySelector('.next').textContent = at === steps.length - 1 ? 'Finish' : at ? 'Next' : 'Start the tour';
    bringIntoView(targetOf(s), function () { place(); if (card) card.querySelector('.next').focus(); });
  }

  function end() {
    if (!card) return;
    try { localStorage.setItem(tour.key, '1'); } catch (e) {}
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
    document.removeEventListener('keydown', onKey, true);
    ring.remove(); card.remove(); ring = card = null;
    if (last && last.focus && document.contains(last)) last.focus();
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); end(); }
    else if (e.key === 'ArrowRight' && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName)) card.querySelector('.next').click();
    else if (e.key === 'ArrowLeft' && at && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName)) show(at - 1);
  }

  function start(name) {
    if (card) return;
    tour = TOURS[name || 'home'];
    if (!tour) return;
    last = document.activeElement;
    steps = tour.steps.filter(function (s) { return !s.optional || visible(document.querySelector(s.target)); });
    if (!document.getElementById('oru-tour-css')) {
      var st = document.createElement('style'); st.id = 'oru-tour-css'; st.textContent = css; document.head.appendChild(st);
    }
    ring = document.createElement('div');
    card = document.createElement('div');
    card.className = 'oru-tour-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Guided tour');
    card.innerHTML = '<h3></h3><p></p><div class="oru-tour-foot"><span class="oru-tour-count"></span>' +
      '<button type="button" class="skip">Skip</button><button type="button" class="back">Back</button>' +
      '<button type="button" class="next"></button></div>';
    document.body.appendChild(ring);
    document.body.appendChild(card);
    card.querySelector('.skip').onclick = end;
    card.querySelector('.back').onclick = function () { show(at - 1); };
    card.querySelector('.next').onclick = function () { at < steps.length - 1 ? show(at + 1) : end(); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('keydown', onKey, true);
    show(0);
  }

  // Starts a tour once, the first time its page is reached in this browser.
  function auto(name, delay) {
    var t = TOURS[name], seen;
    if (!t) return;
    try { seen = localStorage.getItem(t.key); } catch (e) { seen = '1'; }
    if (!seen) setTimeout(function () { start(name); }, delay || 800);
  }

  window.OruTour = { start: start, auto: auto, end: end };
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-tour-start]');
    if (a) { e.preventDefault(); start(a.getAttribute('data-tour-start') || 'home'); }
  });
  // Home: the page with the welcome video.
  if (document.getElementById('oruWelcomeVideo')) {
    var go = function () { auto('home', 1200); };
    document.readyState === 'complete' ? go() : window.addEventListener('load', go);
  }
})();
