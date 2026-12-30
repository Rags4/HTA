// Only handle page navigations. Never store sessions, customer data or API results.
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.mode !== "navigate" || request.method !== "GET" ||
      url.origin !== self.location.origin || /^\/(api|__)(\/|$)/.test(url.pathname)) return;
  event.respondWith(fetch(request).catch(() => new Response(
    '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HTA offline</title><body style="padding:10%;background:#fbf7f0;color:#5e1f27;font:18px system-ui"><h1>HTA is offline</h1><p>Reconnect to sign in and explore heritage sites.</p><a href="/">Try again</a></body></html>',
    {headers: {"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store"}}
  )));
});
