import { DialogComponent, DialogOpenEvent } from '@theme/dialog';

/** Show the uncropped photo in the same dialog, keeping the visitor's place in the grid. */
class DlhSafariGallery extends DialogComponent {
  #index = 0;
  #scrollTop = 0;
  #fromPreview = false;
  /** @type {Touch | null} */
  #touch = null;

  connectedCallback() {
    super.connectedCallback();
    this.refs.dialog.addEventListener('keydown', this.#onKey);
    this.refs.dialog.addEventListener('close', this.#reset);
    if (this.classList.contains('dlh-ps__mosaic')) {
      this.refs.frame.addEventListener('touchstart', this.#startSwipe, { passive: true });
      this.refs.frame.addEventListener('touchend', this.#endSwipe, { passive: true });
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.refs.dialog.removeEventListener('keydown', this.#onKey);
    this.refs.dialog.removeEventListener('close', this.#reset);
    this.refs.frame.removeEventListener('touchstart', this.#startSwipe);
    this.refs.frame.removeEventListener('touchend', this.#endSwipe);
  }

  /** A combined album can promote a product's photo without changing its viewer index. */
  showCover(mediaId) {
    const preview = this.querySelector(`.dlh-ps__preview[data-media-id="${mediaId}"]`);
    const current = this.querySelector('.dlh-ps__preview');
    if (!preview || preview === current) return;
    const cover = preview.querySelector('img');
    const previous = current.querySelector('img');
    [cover.sizes, previous.sizes] = [previous.sizes, cover.sizes];
    cover.loading = 'eager';
    this.prepend(preview);
  }

  /** @param {number | Event} index Album position from a preview, or the click on View all. */
  openGallery(index) {
    this.addEventListener(DialogOpenEvent.eventName, () => {
      this.refs.dialog.scrollTop = 0;
      if (typeof index === 'number') {
        this.#fromPreview = true;
        this.showPhoto(index);
      }
    }, { once: true });
    this.showDialog();
  }

  /** @param {number} index */
  showPhoto(index) {
    const { dialog, tiles, grid, viewer, frame, position, back } = this.refs;
    this.#index = (Number(index) + tiles.length) % tiles.length;
    const image = tiles[this.#index].querySelector('img').cloneNode();
    image.removeAttribute('class');
    image.removeAttribute('style');
    image.sizes = '(min-width: 1100px) 1024px, 96vw';
    image.loading = 'eager';
    frame.replaceChildren(image);
    if (position) position.textContent = `${this.#index + 1} / ${tiles.length}`;

    if (viewer.hidden) {
      this.#scrollTop = dialog.scrollTop;
      grid.hidden = true;
      viewer.hidden = back.hidden = false;
      back.focus({ preventScroll: true });
    }
  }

  previous() {
    this.showPhoto(this.#index - 1);
  }

  next() {
    this.showPhoto(this.#index + 1);
  }

  showGrid() {
    const { dialog, tiles } = this.refs;
    this.#reset();
    dialog.scrollTop = this.#scrollTop;
    tiles[this.#index].focus({ preventScroll: true });
    tiles[this.#index].scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }

  #reset = () => {
    const { viewer, back, grid, frame } = this.refs;
    this.#fromPreview = false;
    this.#touch = null;
    viewer.hidden = back.hidden = true;
    grid.hidden = false;
    frame.replaceChildren();
  };

  /** @param {TouchEvent} event */
  #startSwipe = (event) => {
    this.#touch = event.touches.length === 1 ? event.touches[0] : null;
  };

  /** @param {TouchEvent} event */
  #endSwipe = (event) => {
    if (!this.#touch) return;
    const dx = event.changedTouches[0].clientX - this.#touch.clientX;
    const dy = event.changedTouches[0].clientY - this.#touch.clientY;
    this.#touch = null;
    if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy)) return;
    if (dx < 0) this.next();
    else this.previous();
  };

  /** @param {KeyboardEvent} event */
  #onKey = (event) => {
    if (this.refs.viewer.hidden) return;
    // Escape returns to the grid only when it was the starting point.
    if (event.key === 'Escape' && !this.#fromPreview) this.showGrid();
    else if (event.key === 'ArrowLeft') this.previous();
    else if (event.key === 'ArrowRight') this.next();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
}

if (!customElements.get('dlh-safari-gallery')) {
  customElements.define('dlh-safari-gallery', DlhSafariGallery);
}
