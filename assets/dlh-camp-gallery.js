/* Camp gallery strip: below 990px the mosaic is one row of photos to swipe.
   The photos are lazy, so the ones off to the right would only start loading mid-swipe and pop in;
   they are fetched as soon as the section gets close instead. A hairline under the strip shows the
   position, since the scrollbar is hidden. */
class DlhCampGallery extends HTMLElement {
  connectedCallback() {
    this.scroller = this.querySelector('.dlh-cg__scroll');
    this.progress = this.querySelector('.dlh-cg__progress');
    this.thumb = this.querySelector('.dlh-cg__progress-thumb');
    if (!this.scroller) return;

    this.onScroll = () => {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.place();
      });
    };
    this.scroller.addEventListener('scroll', this.onScroll, { passive: true });

    this.resizeObserver = new ResizeObserver(() => this.measure());
    this.resizeObserver.observe(this.scroller);

    this.nearObserver = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        this.querySelectorAll('.dlh-cg__img').forEach((img) => (img.loading = 'eager'));
        this.nearObserver.disconnect();
      },
      { rootMargin: '800px 0px' }
    );
    this.nearObserver.observe(this);

    this.measure();
  }

  disconnectedCallback() {
    this.scroller?.removeEventListener('scroll', this.onScroll);
    this.resizeObserver?.disconnect();
    this.nearObserver?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  /* The thumb is as wide as the share of the strip on screen; nothing to show when it all fits. */
  measure() {
    if (!this.progress || !this.thumb) return;
    const { clientWidth, scrollWidth } = this.scroller;
    this.max = scrollWidth - clientWidth;
    const scrollable = this.max > 1;
    this.progress.hidden = !scrollable;
    if (!scrollable) return;
    this.share = clientWidth / scrollWidth;
    this.thumb.style.width = `${(this.share * 100).toFixed(2)}%`;
    this.place();
  }

  place() {
    if (!this.thumb || !this.share || this.max <= 1) return;
    const done = Math.min(Math.max(Math.abs(this.scroller.scrollLeft) / this.max, 0), 1);
    this.thumb.style.transform = `translateX(${(done * (1 / this.share - 1) * 100).toFixed(2)}%)`;
  }
}

if (!customElements.get('dlh-camp-gallery')) customElements.define('dlh-camp-gallery', DlhCampGallery);
