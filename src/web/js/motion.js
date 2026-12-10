// Page motion: Lenis smooth scrolling and the staggered fade-up on
// [data-reveal] elements. Its own module script, like planet.js, so a CDN
// that can't be reached never stops the app from booting.
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function initReveal() {
  const items = document.querySelectorAll("[data-reveal]");
  if (reducedMotion || !("IntersectionObserver" in window)) {
    items.forEach((el) => el.classList.add("in"));
    return;
  }
  // Elements inside a hidden screen never intersect, so they reveal the
  // first time their tab is opened rather than all at once on load.
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("in");
        io.unobserve(entry.target);
      }
    },
    { threshold: 0.18, rootMargin: "0px 0px -8% 0px" }
  );
  items.forEach((el) => io.observe(el));
}

async function initLenis() {
  if (reducedMotion) return;
  try {
    const { default: Lenis } = await import("https://unpkg.com/lenis@1.3.23/dist/lenis.mjs");
    const lenis = new Lenis({ duration: 1.15, smoothWheel: true, touchMultiplier: 1.5 });
    const raf = (t) => {
      lenis.raf(t);
      requestAnimationFrame(raf);
    };
    requestAnimationFrame(raf);
  } catch (err) {
    console.warn("motion: smooth scroll unavailable", err);
  }
}

initReveal();
initLenis();
