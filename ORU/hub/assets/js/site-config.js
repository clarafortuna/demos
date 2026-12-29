/* ============================================================================
   O&R portal: name and editable copy, in one place.

   NAME: the working name is "O&R Innovation Hub". The final name comes
   from the internal naming contest; change `name` below and every page
   (header, footer, browser tab, Admin Portal) picks it up.

   COPY: the homepage text that Corporate Affairs will refine. Each entry is
   matched to an element carrying data-copy="<key>". Edit the text here; the
   HTML keeps the same wording as a fallback. Plain text only.
   ============================================================================ */
window.ORU_SITE = {
  name: 'O&R Innovation Hub',
  tagline: 'Where Ideas Become Impact',

  /* Where the portal is published. The pop-up builds its Copy link URL from
     this: inside Power Apps the portal runs in an iframe, so it cannot read
     the address bar the reader would actually copy. Pasting that URL with
     #story-<id> on the end opens straight at the initiative. Empty falls
     back to the page the portal is served from. */
  shareBase: 'https://apps.powerapps.com/play/e/5c344ac0-7294-e6e9-8c4e-0ad374893c12/app/0a0c6fa7-a7ff-4976-b967-dbec9ad797b2?tenantId=c99ea5cd-d25c-4d09-b7be-5ec537eedeed',

  copy: {
    /* Hero */
    'home.hero.eyebrow': 'Innovation at O&R',
    'home.hero.line1': 'HUMAN',
    'home.hero.line2': 'INGENUITY',
    'home.hero.line3': 'AMPLIFIED',
    'home.hero.intro': 'Every day, our teams find better ways to serve our customers and communities. Technology gives them better tools to do it, and innovation still starts with them.',

    /* Welcome video, under the hero */

    /* Band under the hero photo */
    'home.band.1.title': 'People First',
    'home.band.1.text': 'Technology supports the knowledge and judgement of our teams.',
    'home.band.2.title': 'Real Challenges',
    'home.band.2.text': 'Innovation starts with the everyday work our people know best.',
    'home.band.3.title': 'Shared Ideas',
    'home.band.3.text': 'Every employee can suggest a better way to work and serve our customers.',

    /* CR-16: the tile band under the hero. Six destinations, one click. */
    'home.go.label': 'Navigation',
    'home.go.title': 'Go straight to what you need',
    'home.go.1.title': 'Initiatives',
    'home.go.1.text': 'What teams have proposed, what each is worth and how many people it reaches.',
    'home.go.2.title': 'Training',
    'home.go.2.text': 'Courses, AI certifications and who has completed them.',
    'home.go.3.title': 'Intake Requests',
    'home.go.3.text': 'Raise a reporting request and follow where it stands.',
    'home.go.4.title': 'Lab',
    'home.go.4.text': 'Tools that take the manual work out of reports, slides and summaries.',
    'home.go.5.title': 'Share an Idea',
    'home.go.5.text': 'Suggest a better way to work and serve our customers.',
    'home.go.6.title': 'Admin Portal',
    'home.go.6.text': 'The full register, the reporting desk and every sortable list.',

    /* Our story */
    'home.story.label': 'Our Story',
    'home.story.title': 'How we put technology to work.',
    'home.story.text': 'At Orange & Rockland, technology is a means, not an end. The meters in the field, the systems in the control room and the tools on every desk exist for one reason: to help our people deliver value to our customers. The best ideas come from the challenges our teams see every day.',
    'home.story.1.title': 'More Time for Customers',
    'home.story.1.text': 'Simplify repetitive work so teams can spend their time where it counts.',
    'home.story.2.title': 'Clearer Answers, Faster',
    'home.story.2.text': 'Make information easier to find, so decisions rest on the facts.',
    'home.story.3.title': 'Better Experiences',
    'home.story.3.text': 'Find smarter ways to support employees, customers and communities.',

    /* Initiatives teaser */
    'home.initiatives.label': 'Innovation in Action',
    'home.initiatives.title': 'Innovation is already taking shape.',
    'home.initiatives.intro': 'Across Orange & Rockland, teams are finding smarter ways to take on real business challenges. Discover some of the initiatives helping shape what’s next.',

    /* Share an idea */
    'home.share.title': 'What if your idea is the next big thing?',
    'home.share.intro': 'You know your work better than anyone. Whether it’s a repetitive task, a difficult process, or an opportunity to do something differently, your perspective could inspire the next innovation at O&R. No technical expertise required. Just an idea.',

    /* Footer, every page */
    'footer.about': 'A place for employees across O&R to discover initiatives, explore new possibilities, and share ideas that create value for our customers.'
  }
};

/* Applies the name and the copy. Runs at the end of <body>, before the page
   animations split the headings into words. */
(function () {
  var site = window.ORU_SITE;
  if (!site || !document.querySelectorAll) return;
  [].forEach.call(document.querySelectorAll('[data-site]'), function (el) {
    var v = site[el.getAttribute('data-site')];
    if (typeof v === 'string') el.textContent = v;
  });
  [].forEach.call(document.querySelectorAll('[data-copy]'), function (el) {
    var v = site.copy && site.copy[el.getAttribute('data-copy')];
    if (typeof v === 'string') el.textContent = v;
  });
  var page = document.documentElement.getAttribute('data-site-page');
  document.title = (page ? page + ' | ' : '') + site.name;
})();

/* User or Admin: who the portal is shown to. Users see the public pages and
   Intake Requests, where they raise requests and follow their own. Admins
   also see the Admin Portal: the register, the reporting desk and managing
   requests. The switch sits in the site header on every page and is kept in
   this browser. It decides what is shown, not who may see it: the Dataverse
   security roles decide what each person can read and change. Pages react to
   the `oru-role` event.

   Inside Power Apps the host (pa-host.js) checks the signed in person's role.
   A requester is always shown the User view and gets no switch; the switch is
   for the reporting team, to see the portal as a requester does. */
(function () {
  var KEY = 'oru.role';
  function requester() {
    try { return sessionStorage.getItem('oru.requester') === '1'; } catch (e) { return false; }
  }
  function get() {
    if (requester()) return 'user';
    try { return localStorage.getItem(KEY) === 'admin' ? 'admin' : 'user'; } catch (e) { return 'user'; }
  }
  // Links into the admin side: the Admin Portal and its deep links, on the
  // site pages (portal.html#...) and in the portal's own header (#exec).
  // Intake and Propose a Use Case are for everyone.
  var ADMIN_LINKS = 'a[href^="portal.html"]:not([href$="#intake"]):not([href$="#usecase"]):not([href$="#mine"]), .sn-portal, a.sn-portal';

  function apply() {
    var role = get();
    document.documentElement.setAttribute('data-oru-role', role);
    if (requester()) document.documentElement.setAttribute('data-oru-requester', '');
    else document.documentElement.removeAttribute('data-oru-requester');
    [].forEach.call(document.querySelectorAll(ADMIN_LINKS), function (a) {
      var item = a.closest('li') || a;
      item.style.display = role === 'admin' ? '' : 'none';
    });
    [].forEach.call(document.querySelectorAll('.oru-role button'), function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-role') === role));
    });
  }
  function set(role) {
    try { localStorage.setItem(KEY, role === 'admin' ? 'admin' : 'user'); } catch (e) {}
    apply();
    var ev;
    try { ev = new CustomEvent('oru-role', { detail: get() }); }
    catch (e) { ev = document.createEvent('CustomEvent'); ev.initCustomEvent('oru-role', false, false, get()); }
    window.dispatchEvent(ev);
  }

  var CSS = '.oru-role{display:inline-flex;flex:none;padding:3px;border-radius:999px;background:rgba(0,0,0,.06);gap:2px}' +
    '.oru-role button{border:0;background:transparent;color:inherit;font:inherit;font-size:13px;font-weight:600;line-height:1;' +
    'padding:8px 14px;border-radius:999px;cursor:pointer;opacity:.7}' +
    '.oru-role button[aria-pressed="true"]{background:var(--primary-color,#c24e17);color:#fff;opacity:1}' +
    'html[data-oru-requester] .oru-role{display:none!important}' +
    '.oru-role button:focus-visible{outline:2px solid var(--primary-color,#c24e17);outline-offset:2px}' +
    '.mobile-menu-modal-main-body .oru-role,.sn-mob .oru-role{margin:18px 0 0;align-self:flex-start}' +
    // The portal's own header has no room on a phone; its menu carries the switch.
    '@media (max-width:640px){.sn-in>.oru-role{display:none}}';
  function control() {
    var box = document.createElement('div');
    box.className = 'oru-role';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'View the portal as');
    box.innerHTML = '<button type="button" data-role="user">User</button><button type="button" data-role="admin">Admin</button>';
    box.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-role]');
      if (b) set(b.getAttribute('data-role'));
    });
    return box;
  }

  window.ORU_ROLE = { get: get, set: set, apply: apply };

  // Pages that are not the site (the welcome video) carry no header.
  if (!document.querySelector('.header-main, .sn-in')) return;
  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  // Desktop header, beside the menu; and the mobile menu.
  var header = document.querySelector('.header-main, .sn-in');
  var burger = header.querySelector('.mobile-menu-offcanvas-toggler, .sn-burger');
  header.insertBefore(control(), burger);
  var mobile = document.querySelector('.mobile-menu-modal-main-body, .sn-mob');
  if (mobile) mobile.appendChild(control());
  apply();
})();

/* CR-16 (Janette Espino, 23 Dec 2026): "a visual cue when content continues
   below". The Admin Portal's report hero already has one; the public pages had
   none, so on a tall page the first screen looked like the whole page. This
   adds one cue, bottom centre, on any page that actually scrolls. It fades out
   as soon as the reader has started, and clicking it moves down one screen.

   Built here, with its own CSS, for the same reason the role switch is: it is
   a control this file creates, so nothing has to be added to six pages. It
   sits below the tour (z-index 100000) and the back-to-top control.

   Everything waits for the DOM: this script is included before the end of the
   body on every page, so neither the page height nor the Admin Portal's rail
   is there yet at the moment it runs. */
(function () {
  if (!window.matchMedia) return;

  function start() {
    /* Not in the Admin Portal: it is an application view with its own left
       rail and its own "Scroll" cue in the report hero, so a floating pill
       would sit on top of a table and say nothing new. */
    if (document.getElementById('rail')) return;

    var CSS = '.oru-cue{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:900;' +
      'display:inline-flex;align-items:center;gap:7px;padding:9px 16px;border:0;border-radius:999px;' +
      'font:inherit;font-size:13px;font-weight:600;letter-spacing:.2px;cursor:pointer;' +
      'color:#fff;background:rgba(26,26,26,.72);box-shadow:0 4px 14px rgba(0,0,0,.18);' +
      'opacity:0;visibility:hidden;transition:opacity .3s ease,visibility .3s ease}' +
      '.oru-cue[data-show="1"]{opacity:1;visibility:visible}' +
      '.oru-cue:hover{background:var(--primary-color,#c24e17)}' +
      '.oru-cue:focus-visible{outline:2px solid #fff;outline-offset:2px}' +
      '.oru-cue i{width:9px;height:9px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;' +
      'transform:rotate(45deg);margin-top:-3px;animation:oruCue 1.8s ease-in-out infinite}' +
      '@keyframes oruCue{0%,100%{transform:rotate(45deg) translate(0,0)}50%{transform:rotate(45deg) translate(2px,2px)}}' +
      '@media print{.oru-cue{display:none}}' +
      '@media (prefers-reduced-motion:reduce){.oru-cue{transition:none}.oru-cue i{animation:none}}';

    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'oru-cue';
    btn.setAttribute('aria-label', 'Scroll down for more on this page');
    btn.innerHTML = '<span>More below</span><i aria-hidden="true"></i>';
    btn.addEventListener('click', function () {
      var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: window.scrollY + window.innerHeight * 0.85, behavior: reduce ? 'auto' : 'smooth' });
    });
    document.body.appendChild(btn);

    /* Shown only while the reader is still at the top of a page that has a
       meaningful amount below the fold. 1.4 screens is the threshold: less
       than that and the cue would point at a sliver. */
    function update() {
      var tall = document.documentElement.scrollHeight > window.innerHeight * 1.4;
      btn.setAttribute('data-show', tall && window.scrollY < 120 ? '1' : '0');
    }
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    window.addEventListener('load', update);
    update();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
