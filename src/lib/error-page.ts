/**
 * What the server answers when it fails. The app's own requests get a short sentence, because it may
 * end up in a message on screen. Browsers opening a page get a page, which tries again by itself:
 * most failures are a server that is just starting or a database waking up.
 */
export function errorResponse(request: Request): Response {
  const fromApp = request.headers.has("x-tsr-serverfn") || new URL(request.url).pathname.startsWith("/_serverFn/");
  return fromApp
    ? new Response("The server had a problem. Please try again.", {
        status: 500,
        headers: { "content-type": "text/plain; charset=utf-8" },
      })
    : new Response(renderErrorPage(), { status: 500, headers: { "content-type": "text/html; charset=utf-8" } });
}

export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Ghostline isn't responding</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <style>
      :root { --page: #fff; --text: #111; --quiet: #5f5f5f; --line: #d9d9d9; }
      @media (prefers-color-scheme: dark) { :root { --page: #000; --text: #fff; --quiet: #a3a3a3; --line: #333; } }
      body { font: 16px/1.5 system-ui, -apple-system, sans-serif; background: var(--page); color: var(--text); display: grid; place-items: center; min-height: 100vh; min-height: 100dvh; margin: 0; }
      main { max-width: 26rem; text-align: center; padding: 2rem; }
      h1 { font-size: 1.5rem; margin: 0 0 0.5rem; }
      p { color: var(--quiet); margin: 0 0 1.5rem; }
      a, button { display: inline-block; min-height: 44px; box-sizing: border-box; padding: 0.6rem 1.25rem; border-radius: 99px; font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; border: 1px solid var(--line); background: none; color: var(--text); }
      button { background: var(--text); color: var(--page); }
    </style>
  </head>
  <body>
    <main>
      <h1>Ghostline isn't responding</h1>
      <p id="status" role="status">The server had a problem. Try again in a moment.</p>
      <button onclick="location.reload()">Try again</button>
      <a href="/">Go home</a>
    </main>
    <script>
      // Three tries, further and further apart. Counted for a minute, so a lasting fault doesn't loop.
      try {
        var saved = JSON.parse(sessionStorage.getItem("gl-retry") || "null");
        var tries = saved && Date.now() - saved.at < 60000 ? saved.n : 0;
        if (tries < 3) {
          sessionStorage.setItem("gl-retry", JSON.stringify({ n: tries + 1, at: Date.now() }));
          document.getElementById("status").textContent = "The server had a problem. Trying again…";
          setTimeout(function () { location.reload(); }, 1000 * Math.pow(2, tries));
        }
      } catch (e) {}
    </script>
  </body>
</html>`;
}
