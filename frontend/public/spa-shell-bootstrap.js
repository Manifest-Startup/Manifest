/**
 * Route-specific pre-hydration shell for crawlers and accessibility audits.
 * Mirrors backend/app/services/web/spa_prerender_shell.py ROUTE_SHELLS.
 */
(function applyManifestSpaShell() {
  var ROUTES = {
    "/": {
      title: "Manifest — Start with a thought. See where it takes you.",
      description:
        "Manifest helps you explore an idea before committing to it: see what already exists, get first drafts of how it could work, and decide your next step.",
      h1: "Start with a thought. See where it takes you.",
      body:
        '<p>Manifest helps you explore an idea before committing real time or money to it. You don’t need to start a company to use it.</p><p><a href="/auth">Sign in</a>, read the <a href="/docs/api">API docs</a> or the <a href="/agents.md">agent guide</a>.</p>',
      canonical: "/",
    },
    "/home": {
      title: "Manifest — Start with a thought. See where it takes you.",
      description:
        "Manifest helps you explore an idea before committing to it: see what already exists, get first drafts of how it could work, and decide your next step.",
      h1: "Start with a thought. See where it takes you.",
      body: "<p>Explore an idea before committing real time or money to it.</p>",
      canonical: "/",
    },
    "/login": {
      title: "Sign in to Manifest",
      description: "Sign in to Manifest with Open Media to keep exploring your ideas.",
      h1: "Sign in to Manifest",
      body: "<p>Sign in with Open Media to open your ideas, research and drafts.</p>",
      canonical: "/login",
    },
    "/signup": {
      title: "Create your Manifest account",
      description: "Start with a thought. See where it takes you.",
      h1: "Create your Manifest account",
      body: '<p>Continue with Open Media to create your account. Already have one? <a href="/login">Sign in</a>.</p>',
      canonical: "/login",
    },
    "/auth": {
      title: "Sign in to Manifest",
      description: "Sign in to Manifest with Open Media to keep exploring your ideas.",
      h1: "Sign in to Manifest",
      body: "<p>Sign in with Open Media to open your ideas, research and drafts.</p>",
      canonical: "/login",
    },
    "/shorts": {
      title: "Pitch shorts · Manifest",
      description: "Short video pitches for ideas shared on Manifest.",
      h1: "Pitch shorts",
      body: '<p>Short video pitches for ideas people chose to share. <a href="/pitch-reels">Open pitch shorts</a>.</p>',
      canonical: "/pitch-reels",
    },
    "/pitch-reels": {
      title: "Pitch shorts · Manifest",
      description: "Short video pitches for ideas shared on Manifest.",
      h1: "Pitch shorts",
      body: "<p>Short video pitches for ideas people chose to share.</p>",
      canonical: "/pitch-reels",
    },
  };

  function normalizePath(pathname) {
    if (!pathname || pathname === "/") return "/";
    return pathname.replace(/\/$/, "") || "/";
  }

  // The backend already rendered the full route shell (data-server-shell);
  // only fill in the shell when the HTML came from a static host.
  if (document.querySelector("[data-server-shell]")) return;

  var path = normalizePath(window.location.pathname);
  var shell = ROUTES[path];
  if (!shell) return;

  document.title = shell.title;

  var meta = document.querySelector('meta[name="description"]');
  if (meta) meta.setAttribute("content", shell.description);
  else {
    meta = document.createElement("meta");
    meta.name = "description";
    meta.content = shell.description;
    document.head.appendChild(meta);
  }

  var canonical = document.querySelector('link[rel="canonical"]');
  var href = shell.canonical || path;
  if (canonical) canonical.setAttribute("href", href);
  else {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    canonical.href = href;
    document.head.appendChild(canonical);
  }

  var root = document.getElementById("root");
  if (!root) return;

  var existing = document.getElementById("manifest-static-shell");
  var main = existing || document.createElement("main");
  main.id = "manifest-static-shell";
  main.className = "manifest-static-shell";
  main.innerHTML = "<h1>" + shell.h1 + "</h1>" + shell.body;
  if (!existing) root.insertBefore(main, root.firstChild);
})();
