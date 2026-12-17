import { CartAddEvent } from '@theme/events';
import { formatMoney } from '@theme/money-formatting';

class DlhMoment extends HTMLElement {
  connectedCallback() {
    this.controller = new AbortController();
    this.setupGallery();
    this.form = this.querySelector('form');
    if (!this.form) return;

    this.actions = this.form.querySelector('.dlh-moment__actions');
    this.bar = this.querySelector('.dlh-moment__bar');
    this.barLabel = this.bar?.querySelector('[data-bar-label]');
    this.barQuantity = this.bar?.querySelector('[data-bar-quantity]');
    this.bookLabel = this.barLabel?.textContent;
    this.date = this.form.elements.namedItem('properties[Date]');
    this.dateTrigger = this.form.querySelector('[data-cal-trigger]');
    this.quantity = this.form.elements.namedItem('quantity');
    this.error = this.form.querySelector('[role="alert"]');
    this.quoteLink = this.form.querySelector('[data-quote-link]');

    this.listen(this.form, 'submit', (event) => this.submit(event));
    this.listen(this.form, 'input', () => {
      this.error.hidden = true;
      this.update();
    });
    this.listen(this.form, 'change', (event) => {
      if (event.target.name === 'id') {
        const url = new URL(location.href);
        const group = event.target.selectedOptions?.[0]?.parentElement;
        if (group?.dataset.url) {
          url.pathname = new URL(group.dataset.url, location.href).pathname;
          url.searchParams.delete('option_values');
          this.actions.dataset.productId = group.dataset.product;
          const product = this.form.elements.namedItem('product-id');
          if (product) product.value = group.dataset.product;
          const barName = this.bar?.querySelector('[data-bar-name]');
          if (barName) barName.textContent = group.label;
        }
        url.searchParams.set('variant', event.target.value);
        history.replaceState(history.state, '', url);
      }
      this.update();
    });
    for (const button of this.form.querySelectorAll('[data-step-down], [data-step-up]')) {
      this.listen(button, 'click', () => {
        if (button.hasAttribute('data-step-down')) this.quantity.stepDown();
        else this.quantity.stepUp();
        this.quantity.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    // The date is picked in the shared calendar (dlh-calendar.js), which fills the hidden field.
    this.listen(document, 'dlh:date-select', () => {
      this.error.hidden = true;
      this.update();
    });
    if (this.bar) this.setupBar();
    this.listen(this.form.querySelector('[data-terms]'), 'click', (event) => {
      const question = document.getElementById(event.currentTarget.hash.slice(1));
      question?.querySelector('[data-dlh-faq-trigger][aria-expanded="false"]')?.click();
    });
    this.listen(window, 'pageshow', () => {
      this.setBusy(false);
      this.update();
    });
    this.update();
  }

  listen(element, type, callback) {
    element.addEventListener(type, callback, { signal: this.controller.signal });
  }

  disconnectedCallback() {
    this.controller.abort();
    this.visibility?.disconnect();
    this.chatClearance?.disconnect();
    this.resize?.disconnect();
    document.documentElement.style.removeProperty('--dlh-booking-bar-height');
  }

  get selectedVariant() {
    return this.form.querySelector('input[name="id"]:checked, input[name="id"][type="hidden"], select[name="id"] option:checked');
  }

  get quote() {
    return this.form.querySelector('[data-quote]:checked');
  }

  update() {
    const option = this.selectedVariant;
    const quantity = this.quantity;
    if (quantity.type === 'number') {
      const { min, max, step } = option.dataset;
      if (quantity.min !== min || quantity.max !== max || quantity.step !== step) {
        quantity.min = min;
        quantity.max = max;
        quantity.step = step;
        if (!quantity.validity.valid) quantity.value = min;
      }
      this.form.querySelector('[data-step-down]').disabled = quantity.valueAsNumber <= Number(min);
      this.form.querySelector('[data-step-up]').disabled = !!max && quantity.valueAsNumber + Number(step) > Number(max);
    }

    const { format, currency } = this.actions.dataset;
    const amount = Number(option.dataset.price) * Number(quantity.value);
    const total = quantity.validity.valid ? formatMoney(amount, format, currency).replace(/[.,]00(?=\D*$)/, '') : '';
    this.querySelectorAll('[data-total]').forEach((el) => (el.textContent = total));
    if (this.barQuantity) this.barQuantity.textContent = quantity.value > 1 ? `${quantity.value} × ` : '';

    // Never imply a bookable group price when only one session variant exists.
    const quote = this.quote;
    if (this.bar) {
      this.bar.querySelector('[data-total]').hidden = !!quote;
      this.barLabel.textContent = quote ? this.quoteLink.textContent.trim() : this.bookLabel;
    }
    if (quote && this.quoteLink.hostname === 'api.whatsapp.com') {
      const url = new URL(this.quoteLink.href);
      url.searchParams.set('text', [quote.dataset.quote, this.date.value].filter(Boolean).join(' '));
      this.quoteLink.href = url.href.replaceAll('+', '%20');
    }
  }

  setupBar() {
    const headerHeight = parseFloat(getComputedStyle(this).getPropertyValue('--header-height')) || 0;
    this.visibility = new IntersectionObserver(([entry]) => {
      this.bar.hidden = entry.intersectionRatio >= 0.99;
    }, { rootMargin: `-${headerHeight}px 0px 0px`, threshold: 0.99 });
    this.visibility.observe(this.actions);

    // Reserve the corner for checkout while the floating chat button would cover it.
    const chat = document.querySelector('[data-dlh-whatsapp-button]');
    if (chat) {
      const offset = parseFloat(getComputedStyle(chat).getPropertyValue('--dlh-wa-bottom')) || 20;
      this.chatClearance = new IntersectionObserver(([entry]) => {
        this.bar.toggleAttribute('data-chat-overlap', entry.intersectionRatio < 0.99);
      }, { rootMargin: `0px 0px -${offset + 76}px`, threshold: 0.99 });
      this.chatClearance.observe(this.actions);
    }

    this.resize = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--dlh-booking-bar-height', this.bar.offsetHeight + 'px');
    });
    this.resize.observe(this.bar);
    this.listen(this.bar.querySelector('a'), 'click', (event) => {
      event.preventDefault();
      const select = this.form.querySelector('select[name="id"]');
      const field = select?.offsetWidth ? select : this.form.querySelector('input:checked') || this.dateTrigger;
      field.focus({ preventScroll: true });
      this.form.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    });
  }

  setBusy(busy) {
    this.form.setAttribute('aria-busy', String(busy));
    this.actions.querySelectorAll('button').forEach((button) => (button.disabled = busy));
  }

  async submit(event) {
    event.preventDefault();
    if (this.form.getAttribute('aria-busy') === 'true') return;
    if (this.quote) {
      this.quoteLink.click();
      return;
    }
    if (!this.date.value) {
      this.error.textContent = this.actions.dataset.missing;
      this.error.hidden = false;
      this.dateTrigger.focus();
      this.dateTrigger.closest('dlh-calendar')?.toggle?.(true);
      return;
    }

    const body = new FormData(this.form);
    const goToCheckout = !event.submitter?.hasAttribute('data-cart-button');
    const { cart, checkout, productId, error } = this.actions.dataset;
    const drawer = document.querySelector('cart-drawer-component');
    const sectionId = drawer?.querySelector('cart-items-component')?.dataset.sectionId;
    if (!goToCheckout && sectionId) {
      body.set('sections', sectionId);
      body.set('sections_url', location.pathname + location.search);
    }

    this.error.hidden = true;
    this.setBusy(true);
    try {
      const response = await fetch(this.form.action + '.js', {
        method: 'POST', headers: { Accept: 'application/json' }, body,
      });
      const result = await response.json();
      if (!response.ok || result.status) {
        this.error.textContent = result.description || result.message || error;
        this.error.hidden = false;
        this.setBusy(false);
        return;
      }

      if (goToCheckout || !drawer?.open || !result.sections?.[sectionId]) {
        location.assign(goToCheckout ? checkout : cart);
        return;
      }
      this.dispatchEvent(new CartAddEvent(result, body.get('id'), {
        source: 'product-form-component', productId, itemCount: Number(body.get('quantity')), sections: result.sections,
      }));
      if (!drawer.hasAttribute('auto-open')) drawer.open();
      this.setBusy(false);
    } catch {
      this.error.textContent = error;
      this.error.hidden = false;
      this.setBusy(false);
    }
  }

  setupGallery() {
    const viewer = this.querySelector('dialog');
    if (!viewer) return;
    const slides = viewer.querySelector('.dlh-moment__slides');
    const position = viewer.querySelector('[data-index]');
    const count = slides.children.length;
    const current = () => Math.round(slides.scrollLeft / slides.clientWidth);
    const show = (index) => {
      slides.scrollLeft = ((index + count) % count) * slides.clientWidth;
    };

    this.querySelectorAll('[data-view-photo]').forEach((link) => {
      this.listen(link, 'click', (event) => {
        if (!viewer.showModal || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        viewer.showModal();
        show(Number(link.dataset.viewPhoto));
      });
    });
    this.listen(viewer.querySelector('[data-close]'), 'click', () => viewer.close());
    if (count < 2) return;
    this.listen(slides, 'scroll', () => (position.textContent = String(current() + 1)));
    this.listen(viewer.querySelector('[data-next]'), 'click', () => show(current() + 1));
    this.listen(viewer.querySelector('[data-prev]'), 'click', () => show(current() - 1));
    this.listen(viewer, 'keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      show(current() + (event.key === 'ArrowRight' ? 1 : -1));
    });
  }
}

if (!customElements.get('dlh-moment')) customElements.define('dlh-moment', DlhMoment);
