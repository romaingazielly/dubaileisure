import { formatMoney } from '@theme/money-formatting';

const dubaiClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/**
 * A single Shopify variant select is the source of truth for both rides.
 * The shared dlh-moment component handles quantity, totals, gallery and cart.
 */
class DlhVehiclePicker extends HTMLElement {
  connectedCallback() {
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.booking = this.closest('dlh-moment');
    this.form = this.closest('form');
    this.actions = this.form.querySelector('.dlh-moment__actions');
    this.select = this.querySelector('select[name="id"]');
    this.options = [...this.select.options].filter((option) => !option.disabled);
    this.times = this.form.querySelector('[data-times]');
    this.calendar = this.form.querySelector('dlh-calendar');
    this.error = this.form.querySelector('[role="alert"]');
    if (!this.calendar.setMinimum) return;
    this.slots = [...(this.times?.querySelectorAll('input') || [])];

    this.addEventListener('input', (event) => {
      if (event.target.matches('input[type="radio"]')) this.choose(event.target);
    }, { signal });
    this.booking.querySelector('.dlh-ride__rates').addEventListener('click', (event) => {
      const link = event.target.closest('[data-rate]');
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const option = this.options.find((item) => item.value === link.dataset.rate);
      if (!option) return;
      event.preventDefault();
      this.preferred = { ...option.dataset };
      this.apply(option, true);
      const target = this.calendar.querySelector('[data-cal-trigger]');
      target.focus({ preventScroll: true });
      this.form.scrollIntoView({
        block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
    }, { signal });

    document.addEventListener('dlh:date-select', (event) => {
      if (event.detail.source === this.calendar) this.syncTimes();
    }, { signal });
    this.calendar.querySelector('[data-cal-trigger]').addEventListener('click', () => this.syncTimes(), {
      signal, capture: true,
    });
    this.form.addEventListener('submit', (event) => this.validate(event), { signal, capture: true });
    // The helper radios are not Shopify line properties.
    this.form.addEventListener('formdata', ({ formData }) => {
      this.querySelectorAll('input[type="radio"]').forEach(({ name }) => formData.delete(name));
    }, { signal });

    const restore = () => {
      this.preferred = { ...this.select.selectedOptions[0].dataset };
      this.apply(this.select.selectedOptions[0]);
      this.syncTimes();
    };
    restore();
    window.addEventListener('pageshow', restore, { signal });
    for (const slot of this.slots) slot.required = false; // Use the translated error in the enhanced form.
    this.setAttribute('data-ready', '');
    this.inert = false;
  }

  disconnectedCallback() {
    this.controller.abort();
    this.removeAttribute('data-ready');
  }

  choose(field) {
    const current = this.select.selectedOptions[0].dataset;
    const ride = field.name === 'ride' ? field.value : current.ride;
    // Remember the guest's choices if they compare a 4-seat buggy with a smaller quad and back.
    if (field.hasAttribute('data-seats')) this.preferred.seats = field.value;
    if (field.hasAttribute('data-duration')) this.preferred.duration = field.value;
    const options = this.options.filter((option) => option.dataset.ride === ride);
    // Compare capacity first, then length. Never synthesize a variant that Shopify does not sell.
    const distance = (option, key) => {
      if (option.dataset[key] === this.preferred[key]) return 0;
      return Math.abs(parseInt(option.dataset[key], 10) - parseInt(this.preferred[key], 10)) || Infinity;
    };
    options.sort((a, b) => distance(a, 'seats') - distance(b, 'seats')
      || distance(a, 'duration') - distance(b, 'duration')
      || a.dataset.price - b.dataset.price);
    this.apply(options[0], true);
  }

  apply(option, updateUrl = false) {
    if (!option || option.disabled) return;
    const { ride, seats, duration } = option.dataset;
    const radio = this.querySelector(`input[name="ride"][value="${ride}"]`);
    const changed = this.select.value !== option.value;
    this.select.value = option.value;
    radio.checked = true;
    this.actions.dataset.productId = radio.dataset.product;
    const productId = this.form.elements.namedItem('product-id');
    if (productId) productId.value = radio.dataset.product;
    const match = this.querySelector('[data-match]');
    match.textContent = this.preferred.seats === seats && this.preferred.duration === duration
      ? '' : [match.dataset.match, seats, duration].join(' · ');

    this.querySelectorAll('[data-options]').forEach((panel) => {
      panel.hidden = panel.dataset.options !== ride;
      panel.querySelectorAll('fieldset').forEach((group) => (group.disabled = panel.hidden));
      if (panel.hidden) return;
      panel.querySelectorAll('input[data-seats]').forEach((input) => (input.checked = input.value === seats));
      const variants = this.options.filter((opt) => opt.dataset.ride === ride && opt.dataset.seats === seats);
      const { currency, format, soldOut } = this.actions.dataset;
      panel.querySelectorAll('input[data-duration]').forEach((input) => {
        const choice = variants.find((opt) => opt.dataset.duration === input.value);
        input.disabled = !choice;
        input.checked = choice === option;
        input.parentElement.querySelector('[data-unit-price]').textContent = choice
          ? formatMoney(Number(choice.dataset.price), format, currency).replace(/[.,]00(?=\D*$)/, '')
          : soldOut;
      });
    });

    const nextCover = this.booking.querySelector(`[data-cover="${ride}"]`);
    if (nextCover.hidden) this.switchPhoto(nextCover);
    const photos = this.booking.querySelector('[data-view-photo]');
    if (photos) {
      const image = this.booking.querySelector(`[data-ride-image="${ride}"]`);
      photos.hidden = !image;
      if (image) {
        photos.dataset.viewPhoto = radio.dataset.photo;
        photos.href = image.src;
      }
    }
    const barTitle = this.booking.querySelector('[data-bar-name]');
    if (barTitle) {
      barTitle.textContent = radio.dataset.name;
      this.booking.querySelector('[data-bar-details]').textContent = ` · ${seats} · ${option.dataset.duration}`;
    }
    this.booking.querySelector('[data-rate][aria-current]')?.removeAttribute('aria-current');
    this.booking.querySelector(`[data-rate="${option.value}"]`)?.setAttribute('aria-current', 'true');

    if (updateUrl && !window.Shopify?.designMode) {
      // Use each product's own localized variant URL so even a shared link works without JavaScript.
      const url = new URL(location.href);
      url.pathname = new URL(radio.dataset.url, location.href).pathname;
      url.searchParams.set('variant', option.value);
      url.searchParams.delete('option_values');
      if (url.hash.startsWith('#rates-')) url.hash = '';
      history.replaceState(history.state, '', url);
    }
    if (changed) this.select.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async switchPhoto(cover) {
    // Keep the previous photograph visible while the on-demand one decodes.
    const image = cover.querySelector('img');
    if (image) {
      image.loading = 'eager';
      image.fetchPriority = 'high';
      await image.decode().catch(() => {});
    }
    if (!this.isConnected || this.select.selectedOptions[0].dataset.ride !== cover.dataset.cover) return;
    this.booking.setAttribute('data-switched', '');
    this.booking.querySelectorAll('[data-cover]').forEach((item) => (item.hidden = item !== cover));
  }

  syncTimes() {
    const parts = Object.fromEntries(dubaiClock.formatToParts().map(({ type, value }) => [type, value]));
    const today = new Date(parts.year, parts.month - 1, parts.day);
    const time = `${parts.hour}:${parts.minute}`;
    const upcoming = (slot) => !slot.hasAttribute('data-sold-out') && slot.value > time;
    const firstDay = new Date(today);
    const noTimesLeft = this.times && !this.slots.some(upcoming);
    firstDay.setDate(today.getDate() + Math.max(Number(this.dataset.leadDays), noTimesLeft ? 1 : 0));
    this.calendar.setMinimum(firstDay, today);

    if (!this.times) return;
    const date = this.calendar.selectedDate;
    this.times.hidden = this.times.disabled = !date;
    if (!date) return;

    for (const slot of this.slots) {
      slot.disabled = slot.hasAttribute('data-sold-out') || date < firstDay || (date <= today && !upcoming(slot));
      if (slot.disabled) slot.checked = false;
    }
    this.times.querySelector('[data-no-time]').hidden = !!this.times.querySelector('input:enabled');
  }

  validate(event) {
    this.syncTimes();
    if (!this.times || !this.form.elements.namedItem('properties[Date]').value) return;
    if (this.times.querySelector('input:enabled:checked')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const slot = this.times.querySelector('input:enabled');
    this.error.textContent = slot ? this.times.dataset.missing : this.times.querySelector('[data-no-time]').textContent;
    this.error.hidden = false;
    (slot || this.calendar.querySelector('[data-cal-trigger]')).focus();
  }
}

if (!customElements.get('dlh-vehicle-picker')) customElements.define('dlh-vehicle-picker', DlhVehiclePicker);
