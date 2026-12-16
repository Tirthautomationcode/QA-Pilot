/* global URLSearchParams */
// Fixture site with deliberately planted bugs. For QA Pilot's own regression tests only.
import http from 'node:http';

/** Test-only switches so a second run can show New / Fixed bugs (see /__fixture/*). */
export const state = { brokenLinkFixed: false, newBrokenImage: false };
export const hits = {
  postContact: 0,
  posts: [],
  robotsDisallowedVisited: 0,
  once: 0,
  /** POST /login requests (the only POST the portal may send, and only with a user-supplied login). */
  loginPosts: [],
};

export const TEST_LOGIN = { email: 'qa@example.com', password: 'correct-horse-battery' };
const loginPage = (error = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Log in - Test Site</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main><h1>Log in</h1>${error ? `<p role="alert">${error}</p>` : ''}<form action="/login" method="post"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password"><button type="submit">Log in</button></form></main></body></html>`;
const accountPage = () =>
  layout(
    'My account - Test Site',
    '<h1>My account</h1><p>Welcome back.</p><a href="/account/missing-orders">My orders</a> <a href="/account/settings">Settings</a><p>Private account page.</p>',
  );
const signedIn = (req) => /(?:^|; )session=ok(?:;|$)/.test(req.headers.cookie ?? '');

const menuCss = `<style>.menu-btn{display:none}@media (max-width:600px){header nav a{display:none}header nav.open a{display:block}.menu-btn{display:inline-block}}</style>`;
const menuBtn = (js) =>
  `<button class="menu-btn" type="button" aria-label="Menu" aria-controls="main-nav" aria-expanded="false" onclick="${js}">☰ Menu</button>`;
const nav = `<header>${menuBtn("var n=document.getElementById('main-nav');n.classList.toggle('open');this.setAttribute('aria-expanded',String(n.classList.contains('open')))")}<nav id="main-nav" aria-label="Main"><a href="/">Home</a> <a href="/about">About</a> <a href="/services">Services</a> <a href="/contact">Contact</a> <a href="/broken-link">Old page</a> <a href="/soft-404-page">Legacy</a> <a href="/private/secret">Private</a></nav></header>`;
const footer = `<footer><p>© 2019 Test Site</p></footer>`;
const layout = (title, body, extra = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1">${menuCss}${extra}</head><body>${nav}<main>${body}</main>${footer}</body></html>`;

const pages = {
  '/': () =>
    layout(
      'Home - Test Site',
      `
    <!-- BUG: web font 404 -->
    <h1 style="font-family:'BrandSans',sans-serif">Welcome to Test Site</h1>
    <!-- BUG: tiny tap target -->
    <div><a id="info-icon" href="/about" aria-label="Info" style="display:block;width:14px;height:14px;background:#369"></a></div>
    <!-- BUG: hidden in Firefox only (cross-browser difference) -->
    <a href="/broken-menu">Mobile preview</a> <a href="/trap">Keyboard demo</a>
    <!-- BUG: infinite animation that ignores prefers-reduced-motion -->
    <div id="pulse" style="width:12px;height:12px;background:#c33;animation:pulse 1s infinite"></div>
    <p id="promo">Special offer: book an audit this month.</p>
    <!-- BUG: broken image -->
    <img src="/images/missing-hero.png" alt="Hero banner">
    <!-- BUG: missing alt -->
    <img src="/images/logo.svg">
    ${state.newBrokenImage ? '<div style="height:200px;background:#fc0"><img src="/images/new-banner-missing.png" alt="New banner" width="600" height="200"></div>' : ''}
    <!-- BUG: low contrast text -->
    <p style="color:#bbb;background:#fff">Light grey text that is hard to read.</p>
    <!-- BUG: button that does nothing -->
    <button id="dead-button" type="button">Learn more</button>
    <form action="/search" method="get" role="search"><label for="q">Search</label><input id="q" type="search" name="q"><button type="submit">Go</button></form>
    <a href="https://qa-pilot-no-such-host.invalid/page">Partner site</a>
    <a href="https://qa-pilot-no-such-host.invalid/new-tab" target="_blank">Partner (new tab)</a>
    <!-- BUG: overlapping elements -->
    <div style="position:relative;height:60px"><a href="/services" style="position:absolute;left:0;top:0">Our services</a><a href="/about" style="position:absolute;left:10px;top:4px">About us</a></div>
    <script>console.error('Fixture console error: undefined is not a function');fetch('/api/fail').catch(()=>{});</script>`,
      `<style>@font-face{font-family:'BrandSans';src:url(/fonts/brand.woff2) format('woff2')}@supports (-moz-appearance:none){#promo{display:none}}@keyframes pulse{from{opacity:.3}to{opacity:1}}</style>`,
    ),
  '/about': () =>
    layout(
      'About - Test Site',
      `
    <h1>About Us</h1>
    <script>fetch('/api/once').catch(function(){});</script>
    <!-- BUG: horizontal overflow at 375px -->
    <div style="width:900px;background:#eef">A very wide fixed-width block that overflows small screens.</div>
    <!-- BUG: typo -->
    <p>We are a teem of dedicated professionals.</p>
    <p>More: <a href="/dead-end">Our archive</a> | <a href="/press-kit">Press kit</a></p>
    <!-- BUG: stretched image (100x100 drawn at 300x100) -->
    <img src="/images/square.svg" width="300" height="100" alt="Our office">
    <!-- BUG: clipped text -->
    <div id="clipped-title" style="width:120px;overflow:hidden;white-space:nowrap">An unreasonably long heading that gets cut off</div>
    <!-- BUG: focus outline removed -->
    <a class="nofocus" href="/services" style="outline:none">Browse services</a>
    <a href="/team/lead">Meet the lead</a>
    <a href="#missing-section">Jump to awards</a> <a href="#team-info">Jump to team</a><section id="team-info"><h2>Team</h2></section>`,
    ),
  '/services': () =>
    layout(
      'Services - Test Site',
      `<h1>Services</h1>
    <button id="toggle" type="button" aria-expanded="false" aria-controls="panel" onclick="var p=document.getElementById('panel');p.hidden=!p.hidden;this.setAttribute('aria-expanded',String(!p.hidden))">Show details</button><div id="panel" hidden>Extra details</div>
    <button id="open-modal" type="button" onclick="var d=document.createElement('div');d.setAttribute('role','dialog');d.textContent='Modal';document.body.appendChild(d)">Open offer</button>
    <script>fetch('/api/bad-json').then(function(r){return r.json()}).catch(function(){});</script>
    <!-- BUG: one button styled differently from its siblings -->
    <div id="cta-row"><button class="btn" type="button" onclick="this.classList.toggle('on')">Plan A</button> <button class="btn" type="button" onclick="this.classList.toggle('on')">Plan B</button> <button class="btn" type="button" onclick="this.classList.toggle('on')">Plan C</button> <button class="btn" type="button" onclick="this.classList.toggle('on')">Plan D</button> <button id="odd-btn" class="btn" type="button" style="border-radius:24px;font-size:22px" onclick="this.classList.toggle('on')">Plan E</button></div>
    <ul><li><a href="/services/audit">Audit</a></li><li><a href="/services/consulting">Consulting</a></li></ul>`,
    ),
  '/services/audit': () =>
    layout(
      'Audit - Test Site',
      `<h1>Audit</h1><!-- BUG: skipped heading level --><h4>Our values</h4><script>fetch('/api/big').then(function(r){return r.text()});</script><p>Lorem ipsum dolor sit amet.</p><a href="/contact">Contact us</a>`,
    ),
  '/services/consulting': () =>
    layout(
      'Consulting - Test Site',
      `<h1>Consulting</h1><p>Details.</p><script>fetch('/api/slow').catch(function(){});</script><!-- BUG: 400 KB image shown at 40px -->
    <img src="/images/huge.svg" width="40" alt="Decorative pattern">`,
    ),
  // BUG: mobile menu button that does nothing (nav links are hidden on small screens)
  '/broken-menu': () =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mobile preview - Test Site</title><meta name="viewport" content="width=device-width,initial-scale=1">${menuCss}</head><body><header>${menuBtn('')}<nav id="main-nav" aria-label="Main"><a href="/">Home</a> <a href="/about">About</a></nav></header><main><h1>Mobile preview</h1><p>This page has a menu button that does not work.</p></main>${footer}</body></html>`,
  '/team/lead': () =>
    layout(
      'Lead - Test Site',
      `<h1>The Lead</h1><script>Promise.reject(new Error('Unhandled rejection in fixture'));</script>`,
    ),
  // BUG: Tab is cancelled in the input, so keyboard focus is stuck
  '/trap': () =>
    layout(
      'Keyboard demo - Test Site',
      `<h1>Keyboard demo</h1><label for="trap">Name</label><input id="trap" type="text" onkeydown="if(event.key==='Tab'){event.preventDefault()}">`,
    ),
  // BUG: soft 404 (200 status with "not found" content)
  '/soft-404-page': () => layout('Page not found', `<h1>Sorry, page not found</h1>`),
  '/private/secret': () => {
    hits.robotsDisallowedVisited++;
    return layout('Private', '<h1>Private</h1>');
  },
  // BUG: a page without any navigation or links: visitors can only use the browser Back button.
  '/dead-end': () =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Archive - Test Site</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main><h1>Archive</h1><p>Nothing links out of this page.</p></main></body></html>`,
  // BUG: rewrites the browser history, so Back lands on this same page instead of the previous one.
  '/press-kit': () =>
    layout(
      'Press kit - Test Site',
      `<h1>Press kit</h1><p>Download our logos.</p><script>history.pushState({}, '', location.pathname + '#a');history.pushState({}, '', location.pathname + '#b');</script>`,
    ),
  '/contact': () =>
    layout(
      'Contact - Test Site',
      `
    <h1>Contact</h1>
    <form action="/contact" method="post" id="contact-form">
      <label for="email">Email</label><input id="email" name="email" type="email" required>
      <label for="phone">Phone</label><input id="phone" name="phone" type="tel">
      <!-- BUG: input without a label -->
      <input id="nickname" name="nickname" type="text">
      <label for="msg">Message</label><textarea id="msg" name="msg"></textarea>
      <button type="submit">Send message</button>
    </form>
    <!-- BUG: fixed-size box that cuts the text off when enlarged to 200% -->
    <div id="hours" style="width:260px;overflow:hidden;white-space:nowrap">Opening hours: 9 to 5 daily</div>
    <a href="mailto:hello@example.com">Email us</a> <a href="/checkout">Checkout</a>`,
    ),
  '/checkout': () => layout('Checkout', '<h1>Checkout</h1>'),
};

export function startFixture(port = 0) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'POST' && url.pathname === '/login') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const p = new URLSearchParams(body);
        const ok = p.get('email') === TEST_LOGIN.email && p.get('password') === TEST_LOGIN.password;
        hits.loginPosts.push(ok ? 'ok' : 'rejected');
        if (ok) {
          res.writeHead(302, {
            location: '/account',
            'set-cookie': 'session=ok; Path=/; HttpOnly',
          });
          return res.end();
        }
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(loginPage('Invalid email or password.'));
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      hits.posts.push(`${req.method} ${url.pathname}`);
      if (url.pathname === '/contact') hits.postContact++;
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end('received');
    }
    if (url.pathname === '/login') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(loginPage());
    }
    if (url.pathname === '/account') {
      if (!signedIn(req)) {
        res.writeHead(302, { location: '/login' });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(accountPage());
    }
    if (url.pathname === '/account/settings' && signedIn(req)) {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(layout('Settings - Test Site', '<h1>Settings</h1><p>Account settings.</p>'));
    }
    if (url.pathname.startsWith('/__fixture/')) {
      const what = url.pathname.slice('/__fixture/'.length);
      if (what === 'fix-broken-link') state.brokenLinkFixed = true;
      else if (what === 'add-broken-image') state.newBrokenImage = true;
      else if (what === 'reset')
        Object.assign(state, { brokenLinkFixed: false, newBrokenImage: false });
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(state));
    }
    if (url.pathname === '/broken-link' && state.brokenLinkFixed) {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(
        layout('Old page - Test Site', '<h1>Old page</h1><p>This page exists again.</p>'),
      );
    }
    if (url.pathname === '/robots.txt') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end(
        `User-agent: *\nDisallow: /private/\nSitemap: http://${req.headers.host}/sitemap.xml\n`,
      );
    }
    if (url.pathname === '/sitemap.xml') {
      res.writeHead(200, { 'content-type': 'application/xml' });
      return res.end(
        `<urlset><url><loc>http://${req.headers.host}/services/consulting</loc></url><url><loc>http://${req.headers.host}/hidden-from-nav</loc></url></urlset>`,
      );
    }
    if (url.pathname === '/hidden-from-nav') {
      res.writeHead(200, { 'content-type': 'text/html' });
      return res.end(
        layout(
          'Hidden - Test Site',
          "<h1>Only in sitemap</h1><script>fetch('/api/flaky').then(function(r){return r.json()});</script>",
        ),
      );
    }
    if (url.pathname === '/images/logo.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      return res.end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#369"/></svg>',
      );
    }
    if (url.pathname === '/images/square.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      return res.end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="45" fill="#963"/></svg>',
      );
    }
    if (url.pathname === '/api/bad-json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"items": [1, 2,');
    }
    if (url.pathname === '/api/slow') {
      return setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"ok":true}');
      }, 2300);
    }
    if (url.pathname === '/api/big') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(
        JSON.stringify({
          rows: Array.from({ length: 60000 }, (_, i) => ({ id: i, name: 'row-' + i })),
        }),
      );
    }
    if (url.pathname === '/api/once') {
      // BUG (intermittent): the 2nd request of the whole server lifetime fails, every other one works.
      hits.once++;
      const fail = hits.once === 2;
      res.writeHead(fail ? 500 : 200, { 'content-type': 'application/json' });
      return res.end(fail ? '{"error":"transient"}' : '{"ok":true}');
    }
    if (url.pathname === '/api/flaky') {
      // BUG: answers a browser fetch correctly but a plain GET with a server error (inconsistent)
      const fromBrowser = !!req.headers['sec-fetch-site'];
      res.writeHead(fromBrowser ? 200 : 500, { 'content-type': 'application/json' });
      return res.end(fromBrowser ? '{"ok":true}' : '{"error":"unstable"}');
    }
    if (url.pathname === '/images/huge.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      return res.end(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><!--' +
          'x'.repeat(400 * 1024) +
          '--><rect width="1000" height="1000" fill="#6a9"/></svg>',
      );
    }
    if (url.pathname === '/api/fail') {
      res.writeHead(500, { 'content-type': 'application/json' });
      return res.end('{"error":"boom"}');
    }
    if (url.pathname === '/search') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      // BUG: reflects the query without escaping (reflected XSS)
      return res.end(
        layout(
          'Search - Test Site',
          `<h1>Search results</h1><p>You searched for: ${url.searchParams.get('q') ?? ''}</p><p>No results.</p>`,
        ),
      );
    }
    if (
      url.pathname === '/services' &&
      url.searchParams.has('id') &&
      Number.isNaN(Number(url.searchParams.get('id')))
    ) {
      // BUG: unhandled bad parameter
      res.writeHead(500, { 'content-type': 'text/html' });
      return res.end(
        '<h1>Internal Server Error</h1><pre>Traceback (most recent call last):\n  File app.py, line 1</pre>',
      );
    }
    const page = pages[url.pathname];
    if (page) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(page());
    }
    res.writeHead(404, { 'content-type': 'text/html' });
    res.end(layout('Not found', '<h1>404</h1>'));
  });
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () =>
      resolve({
        server,
        port: server.address().port,
        url: `http://127.0.0.1:${server.address().port}`,
      }),
    ),
  );
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href
) {
  const { url } = await startFixture(Number(process.env.PORT ?? 4100));
  console.log(`Fixture test site running at ${url}`);
}
