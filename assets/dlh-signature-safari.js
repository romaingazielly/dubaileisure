/* Signature safari spotlight: scene tabs that swap the photo, shift the sky and carry the sun along its arc.
   One progress value runs across all scenes. It places the sun on the arc and draws the horizon line below it,
   so the line stays continuous from scene to scene. Scenes advance on their own while the section is on screen,
   pause on hover or focus, and stop for good once the visitor picks a scene. At the end of the last scene the
   moon and the line fade out and the sun fades back in at the start. No autoplay with reduced motion. */
const SCENE_MS = 6500;
const GLIDE_MS = 900;
const WRAP_MS = 600; /* a 0.45s fade-out in CSS, then a short beat of empty sky */

class DlhSignatureSafari extends HTMLElement {
  connectedCallback() {
    this.tabs = [...this.querySelectorAll('[role="tab"]')];
    this.scenes = [...this.querySelectorAll('[data-scene]')];
    if (!this.tabs.length) return;

    this.orbit = this.querySelector('.dlh-ss__orbit');
    this.trail = this.querySelector('.dlh-ss__trail');
    this.frame = this.querySelector('.dlh-ss__frame');
    this.tablist = this.querySelector('[role="tablist"]');

    this.count = this.tabs.length;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.canHover = window.matchMedia('(hover: hover)').matches;
    this.autoplay = !this.reducedMotion && this.count > 1;
    this.visible = false;
    /* Progress counts scenes: 0 is the start of the first one, `count` the end of the last.
       Without autoplay the sun rests above the middle of the active tab. */
    this.progress = this.autoplay ? 0 : 0.5;

    this.tabs.forEach((tab, i) => tab.addEventListener('click', () => this.pick(i)));
    this.tablist.addEventListener('keydown', (event) => this.onKey(event));

    this.observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) this.loadImages();
        this.visible = entry.intersectionRatio >= 0.35;
        this.schedule();
      },
      { rootMargin: '200px 0px', threshold: [0, 0.35] }
    );
    this.observer.observe(this);

    this.select(0);
    this.render();
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.wrapTimer);
  }

  /* Hidden scenes are lazy images that would never load; fetch them once the section is near. */
  loadImages() {
    if (this.imagesLoaded) return;
    this.imagesLoaded = true;
    this.querySelectorAll('.dlh-ss__img').forEach((img) => (img.loading = 'eager'));
  }

  /* Pause while the visitor looks at the photo or the scene list, not anywhere over the large section. */
  held() {
    if (this.tablist.matches(':focus-within')) return true;
    return this.canHover && (this.frame?.matches(':hover') || this.tablist.matches(':hover'));
  }

  schedule() {
    if (this.raf) return;
    const playing = this.autoplay && this.visible && !this.wrapping;
    if (!playing && !this.glide) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame((now) => this.tick(now));
  }

  tick(now) {
    this.raf = 0;
    /* Cap the step so a background tab or a long frame never skips ahead. */
    const elapsed = Math.min(Math.max(now - this.last, 0), 100);

    if (this.glide) {
      const t = Math.min((now - this.glide.start) / GLIDE_MS, 1);
      this.progress = this.glide.from + (this.glide.to - this.glide.from) * (1 - (1 - t) ** 4);
      if (t === 1) this.glide = null;
    } else if (this.autoplay && this.visible && !this.wrapping && !this.held()) {
      this.progress += elapsed / SCENE_MS;
      if (this.progress >= this.count) {
        this.wrap();
      } else if (Math.floor(this.progress) !== this.index) {
        this.select(Math.floor(this.progress));
      }
    }

    this.render();
    this.schedule();
  }

  /* End of the last scene: fade the moon and the line out, jump back while hidden, fade the sun in. */
  wrap() {
    this.wrapping = true;
    this.progress = this.count;
    this.classList.add('is-wrapping');
    this.wrapTimer = setTimeout(() => {
      this.progress = 0;
      this.select(0);
      this.render();
      void this.orbit?.offsetWidth; /* commit the hidden jump before fading back in */
      this.classList.remove('is-wrapping');
      this.wrapping = false;
      this.schedule();
    }, WRAP_MS);
  }

  /* A visitor's choice ends autoplay; the sun glides along the arc to rest above the chosen tab. */
  pick(i) {
    this.autoplay = false;
    clearTimeout(this.wrapTimer);
    this.wrapping = false;
    this.classList.remove('is-wrapping');
    this.select(i);

    const to = i + 0.5;
    if (this.reducedMotion) {
      this.glide = null;
      this.progress = to;
      this.render();
      return;
    }
    this.glide = { from: this.progress, to, start: performance.now() };
    this.schedule();
  }

  select(i) {
    this.index = i;
    this.tabs.forEach((tab, n) => {
      const active = n === i;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    this.scenes.forEach((scene, n) => scene.classList.toggle('is-active', n === i));
    this.dataset.tone = this.tabs[i].dataset.tone || 'gold';
  }

  /* The arc is a half-ellipse spanning the tabs: x runs with the progress, y follows the curve. */
  render() {
    const share = Math.min(Math.max(this.progress / this.count, 0), 1);
    const x = 2 * share - 1;
    const y = Math.sqrt(Math.max(1 - x * x, 0));
    if (this.orbit) this.orbit.style.transform = `translate(${(share * 100).toFixed(3)}%, ${(-y * 100).toFixed(3)}%)`;
    if (this.trail) this.trail.style.transform = `scaleX(${share.toFixed(4)})`;
  }

  onKey(event) {
    const last = this.tabs.length - 1;
    const keys = { ArrowRight: this.index + 1, ArrowLeft: this.index - 1, Home: 0, End: last };
    if (!(event.key in keys)) return;
    event.preventDefault();
    const next = (keys[event.key] + this.tabs.length) % this.tabs.length;
    this.pick(next);
    this.tabs[next].focus();
  }
}

if (!customElements.get('dlh-signature-safari')) customElements.define('dlh-signature-safari', DlhSignatureSafari);
