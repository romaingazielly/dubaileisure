import { DialogComponent } from '@theme/dialog';

/** Show the uncropped photo in the same dialog, keeping the visitor's place in the grid. */
class DlhSafariGallery extends DialogComponent {
  #index = 0;
  #scrollTop = 0;

  connectedCallback() {
    super.connectedCallback();
    this.refs.dialog.addEventListener('keydown', this.#onKey);
    this.refs.dialog.addEventListener('close', this.#reset);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.refs.dialog.removeEventListener('keydown', this.#onKey);
    this.refs.dialog.removeEventListener('close', this.#reset);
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
    viewer.hidden = back.hidden = true;
    grid.hidden = false;
    frame.replaceChildren();
  };

  /** @param {KeyboardEvent} event */
  #onKey = (event) => {
    if (this.refs.viewer.hidden) return;
    if (event.key === 'Escape') this.showGrid();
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
