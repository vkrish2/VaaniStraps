// Pre-launch password lock for the whole site (pages, images, scripts).
//
// Controlled by two environment variables (Netlify needs a redeploy after
// changing them):
//   SITE_LOCKED    "false" opens the site to everyone. Anything else, or not
//                  set at all, keeps it locked, so a typo can't expose it.
//   SITE_PASSWORD  what visitors type to get in. Locked with no password set
//                  means nobody gets in.
//
// /.netlify/* is excluded so Stripe's webhook can still reach the functions.
// The admin API there checks its own password.

const COOKIE = 'vaani_site_access';
const COOKIE_DAYS = 7;

export default async (request) => {
  if ((Netlify.env.get('SITE_LOCKED') || '').trim().toLowerCase() === 'false') return;

  const password = Netlify.env.get('SITE_PASSWORD');
  if (!password) return lockPage(503, 'The site is locked and no password has been set up yet.', false);

  // The cookie holds a value derived from the password, never the password
  // itself. Changing SITE_PASSWORD signs everyone out.
  const token = await sign(password, 'site-access');

  if (readCookie(request, COOKIE) === token) return;

  if (request.method === 'POST') {
    let entered = '';
    try {
      entered = String((await request.formData()).get('site_password') || '');
    } catch {
      // Not a form submission: treat as a wrong password.
    }
    if ((await sign(password, entered)) !== (await sign(password, password))) {
      return lockPage(401, 'That password is not right. Please try again.');
    }
    const url = new URL(request.url);
    return new Response(null, {
      status: 303,
      headers: {
        Location: url.origin + url.pathname + url.search,
        'Cache-Control': 'no-store',
        // Lax (not Strict) so the cookie is sent when Stripe returns the
        // customer to success.html.
        'Set-Cookie':
          `${COOKIE}=${token}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; SameSite=Lax` +
          (url.protocol === 'https:' ? '; Secure' : ''),
      },
    });
  }

  return lockPage(401, '');
};

export const config = { path: '/*', excludedPath: '/.netlify/*' };

async function sign(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const [key, value] = part.trim().split('=');
    if (key === name) return value;
  }
  return null;
}

function lockPage(status, message, showForm = true) {
  const form = `<form method="post">
      <label for="site_password">Password</label>
      <input id="site_password" name="site_password" type="password" autocomplete="current-password" required autofocus>
      <button type="submit">Enter</button>
    </form>`;
  return new Response(
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Vaani Straps | Coming soon</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #faf6f0; color: #3b2a20; font-family: Georgia, serif; }
    main { width: min(20rem, 85vw); text-align: center; }
    label { display: block; text-align: left; margin-bottom: .4rem; }
    input, button { width: 100%; box-sizing: border-box; padding: .75rem; font: inherit; border-radius: 6px; border: 1px solid #8a7364; }
    button { margin-top: .75rem; background: #3b2a20; color: #fff; cursor: pointer; }
    .msg { color: #9b1c1c; }
  </style>
</head>
<body>
  <main>
    <h1>Vaani Straps</h1>
    <p>Our shop is opening soon.</p>
    ${message ? `<p class="msg" role="alert">${message}</p>` : ''}
    ${showForm ? form : ''}
  </main>
</body>
</html>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex',
      },
    }
  );
}
