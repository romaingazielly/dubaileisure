/* Muted clips shown in place of photos (snippet dlh-lazy-video): the file is only requested when the clip
   comes within 300px of the viewport, then it plays while visible and pauses when scrolled away.
   With reduced motion the poster stays. The wrapper is display: contents, so the video is observed. */
class DlhLazyVideo extends HTMLElement {
  connectedCallback() {
    this.video = this.querySelector('video');
    if (!this.video) return;
    this.video.muted = true;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

    this.observer = new IntersectionObserver(([entry]) => this.toggle(entry.isIntersecting), {
      rootMargin: '300px 0px',
    });
    this.observer.observe(this.video);
  }

  disconnectedCallback() {
    this.observer?.disconnect();
  }

  toggle(near) {
    const { video } = this;
    if (!near) {
      video.pause();
      return;
    }
    if (this.reducedMotion.matches) return;
    if (!video.getAttribute('src')) video.src = video.dataset.src;
    video.play().catch(() => {});
  }
}

if (!customElements.get('dlh-lazy-video')) customElements.define('dlh-lazy-video', DlhLazyVideo);
