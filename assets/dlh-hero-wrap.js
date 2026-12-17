/**
 * DLH Hero Video — starts the video when it comes into view.
 * Respects prefers-reduced-motion.
 */
class DlhHeroVideo extends HTMLElement {
  /** @type {HTMLVideoElement | null} */
  #video = null;

  /** @type {IntersectionObserver | null} */
  #observer = null;

  /** @type {boolean} */
  #started = false;

  connectedCallback() {
    this.#video = this.querySelector('video');
    if (!this.#video) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.#video.pause();
      return;
    }

    if (this.dataset.autoplay === 'true') {
      this.#lazyAutoplay();
    }
  }

  disconnectedCallback() {
    if (this.#observer) {
      this.#observer.disconnect();
      this.#observer = null;
    }
  }

  #lazyAutoplay() {
    if (!('IntersectionObserver' in window)) {
      this.#tryPlay();
      return;
    }

    this.#observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && !this.#started) {
            this.#tryPlay();
            break;
          }
        }
      },
      { rootMargin: '200px' }
    );
    this.#observer.observe(this);
  }

  #tryPlay() {
    if (!this.#video || this.#started) return;
    this.#started = true;

    const playPromise = this.#video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {});
    }

    if (this.#observer) {
      this.#observer.disconnect();
      this.#observer = null;
    }
  }
}

if (!customElements.get('dlh-hero-video')) {
  customElements.define('dlh-hero-video', DlhHeroVideo);
}
