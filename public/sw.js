// Multiplayer needs a live room. Never cache an invite, game state, or an
// old client bundle. Only handle navigation when the network is unreachable.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light dark"><title>Word Herd</title>
    <style>body{font:1rem system-ui;text-align:center;margin:30vh auto}button{font:inherit;border-radius:12px;padding:.8em 1.5em}</style>
    <h1>Word Herd</h1><p>Connect to the internet to play.</p>
    <button onclick="location.reload()">Try again</button></html>`,
          { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        )
    )
  )
})
