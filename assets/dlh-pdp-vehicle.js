const dubaiClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/**
 * Rental choices for the Safari booking card. The card owns progression, the
 * calendar, totals display, dialog and cart. Moving its form must not reset a ride.
 */
class DlhVehiclePicker extends HTMLElement {
  setup(booking) {
    this.booking = booking;
    this.form = booking.form;
    this.calendar = booking.calendar;
    const { signal } = booking.controller;
    const section = booking.closest('.shopify-section');
    this.gallery = section.querySelector('dlh-safari-gallery');
    this.rates = section.querySelector('.dlh-ride__rates');
    this.select = this.querySelector('select[name="id"]');
    this.options = [...this.select.options].filter((option) => !option.disabled);
    this.choices = [...this.form.querySelectorAll('[data-choice]')];
    this.quantity = this.form.elements.namedItem('quantity');
    this.down = this.form.querySelector('[data-step-down]');
    this.up = this.form.querySelector('[data-step-up]');
    this.price = booking.querySelector('.dlh-price-pill__amount');
    this.pricePrefix = booking.querySelector('.dlh-price-pill__label');
    this.selection = {};
    this.rates.querySelector('[aria-current]')?.removeAttribute('aria-current');
    this.times = this.form.querySelector('[data-times]');
    this.hours = [...this.times.querySelectorAll('[data-hour]')];
    this.slots = [...this.times.querySelectorAll('input')].filter((slot) => slot.value);
    this.times.querySelector('[data-any-time]').hidden = true;
    this.times.querySelector('[data-hours]').hidden = false;

    booking.querySelector('[data-terms]').addEventListener('click', (event) => {
      const question = document.getElementById(event.currentTarget.hash.slice(1));
      question?.querySelector('[data-dlh-faq-trigger][aria-expanded="false"]')?.click();
      if (booking.dialog.open) booking.dialog.close();
    }, { signal });
    this.form.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button || button.disabled) return;
      if (button.dataset.choice) this.choose(button.dataset.choice, button.value);
      if (button === this.down || button === this.up) {
        if (button === this.down) this.quantity.stepDown();
        else this.quantity.stepUp();
        this.quantity.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (button.hasAttribute('data-hour')) {
        this.syncTimes(button.dataset.hour);
        this.update();
        if (event.detail === 0) this.slots.find((slot) => slot.checked && !slot.disabled)?.focus();
      }
    }, { signal });
    this.form.addEventListener('input', () => {
      booking.toggleError('[data-form-error]', false);
      this.update();
    }, { signal });
    this.times.addEventListener('change', () => this.syncTimes(), { signal });
    this.form.addEventListener('formdata', ({ formData }) => {
      if (!formData.get('properties[Time]')) formData.delete('properties[Time]');
    }, { signal });
    this.rates.addEventListener('click', (event) => {
      const link = event.target.closest('[data-rate]');
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const option = this.options.find((item) => item.value === link.dataset.rate);
      if (!option) return;
      event.preventDefault();
      this.selectVariant(option, true);
    }, { signal });

    // Keep the minimum day and remaining quarters current in Dubai, including after a tab switch.
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      this.syncTimes();
      if (booking.selectedDate) this.update();
      const quarter = 15 * 60 * 1000;
      timer = setTimeout(refresh, quarter - (Date.now() % quarter));
    };
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    document.addEventListener('visibilitychange', refresh, { signal });
    window.addEventListener('pageshow', refresh, { signal });
    refresh();
    const id = new URL(location.href).searchParams.get('variant');
    const linked = this.options.find((option) => option.value === id);
    if (linked) this.selectVariant(linked, false);
    this.setAttribute('data-ready', '');
    this.inert = false;
  }

  selectVariant(option, focus) {
    const { ride, seats, duration } = option.dataset;
    this.selection = { ride, seats, duration };
    this.booking.answered.add('ride').add('seats');
    this.apply(option, focus);
    this.booking.answer('duration', focus);
  }

  choose(key, value) {
    // A different vehicle needs a new capacity and price. Retain the guest's date and requests.
    if (this.selection[key] !== value) {
      if (key === 'ride') {
        this.selection = {};
        this.booking.answered.delete('seats');
      }
      if (key !== 'duration') {
        delete this.selection.duration;
        this.booking.answered.delete('duration');
      }
      this.selection[key] = value;
      this.apply(this.matchingOptions()[0], true);
    }
    this.booking.answer(key, true);
  }

  matchingOptions() {
    const choices = Object.entries(this.selection);
    return this.options.filter((option) => choices.every(([key, value]) => option.dataset[key] === value));
  }

  apply(option, updateUrl) {
    const group = option.parentElement.dataset;
    const { ride, seats, duration } = this.selection;
    this.select.value = option.value;
    this.booking.dataset.productId = group.product;
    this.gallery?.showCover?.(group.cover);
    this.booking.toggleError('[data-form-error]', false);
    this.rates.querySelector('[aria-current]')?.removeAttribute('aria-current');
    if (duration) this.rates.querySelector(`[data-rate="${option.value}"]`)?.setAttribute('aria-current', 'true');

    const variants = this.options.filter((item) => item.dataset.ride === ride);
    for (const button of this.choices) {
      button.hidden = button.dataset.handle !== ride;
      if (button.hidden) continue;
      const isSeat = button.dataset.choice === 'seats';
      const match = variants.find(({ dataset }) => isSeat ? dataset.seats === button.value
        : dataset.seats === seats && dataset.duration === button.value);
      button.disabled = !match;
      if (!isSeat) {
        button.querySelector('[data-unit-price]').textContent = match
          ? this.booking.money(Number(match.dataset.price)) : this.dataset.soldOut;
      }
    }

    if (updateUrl && !window.Shopify?.designMode) {
      const url = new URL(location.href);
      url.pathname = new URL(group.url, location.href).pathname;
      if (duration) url.searchParams.set('variant', option.value);
      else url.searchParams.delete('variant');
      url.searchParams.delete('option_values');
      if (url.hash.startsWith('#rates-')) url.hash = '';
      history.replaceState(history.state, '', url);
    }
  }

  update() {
    const { booking, quantity } = this;
    // Reopen an expired date unless the guest is editing an earlier answer.
    if (!booking.current) booking.current = booking.pending;
    const { ride, seats, duration } = this.selection;
    const option = this.select.selectedOptions[0];
    const { min, max, step } = option.dataset;
    if (quantity.min !== min || quantity.max !== max || quantity.step !== step) {
      quantity.min = min;
      quantity.max = max;
      quantity.step = step;
      if (!quantity.validity.valid) quantity.value = min;
    }
    this.down.disabled = quantity.valueAsNumber <= Number(min);
    this.up.disabled = !!max && quantity.valueAsNumber + Number(step) > Number(max);
    const name = ride && option.parentElement.label;
    const price = Math.min(...this.matchingOptions().map((item) => Number(item.dataset.price)));
    const unit = booking.money(price);
    this.price.textContent = unit;
    this.pricePrefix.hidden = !!duration;
    const total = quantity.validity.valid ? booking.money(price * quantity.valueAsNumber) : '';
    booking.querySelector('[data-total]').textContent = total;
    booking.updateStages({
      ride: () => name,
      seats: () => seats,
      duration: () => `${duration} · ${unit}`,
      date: () => this.calendar.format(booking.selectedDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    });
    const time = this.slots.find((slot) => slot.checked && !slot.disabled)?.value;
    booking.updateBar(duration ? total : `${this.pricePrefix.textContent.trim()} ${unit}`, [name, seats, duration, time]);
  }

  // An hour picks its first open quarter. No preference clears the line property.
  syncTimes(chosenHour) {
    const parts = Object.fromEntries(dubaiClock.formatToParts().map(({ type, value }) => [type, value]));
    const today = new Date(parts.year, parts.month - 1, parts.day);
    const time = `${parts.hour}:${parts.minute}`;
    const isOpen = (slot) => !slot.hasAttribute('data-sold-out');
    const firstDay = new Date(today);
    const noTimesLeft = !this.slots.some((slot) => isOpen(slot) && slot.value > time);
    firstDay.setDate(today.getDate() + Math.max(Number(this.dataset.leadDays), noTimesLeft ? 1 : 0));
    this.calendar.setMinimum(firstDay, today);

    const date = this.calendar.selectedDate;
    if (!date) return;
    const tooLate = date < firstDay;
    this.calendar.querySelector('[data-no-time]').hidden = !tooLate;
    if (tooLate) this.booking.answered.delete('date');
    const selected = this.slots.find((slot) => slot.checked);
    const hour = chosenHour ?? selected?.value.slice(0, 2) ?? '';
    const available = new Set();
    for (const slot of this.slots) {
      const start = slot.value.slice(0, 2);
      const open = !tooLate && isOpen(slot) && (date > today || slot.value > time);
      if (open) available.add(start);
      slot.parentElement.hidden = start !== hour;
      slot.disabled = !open || start !== hour;
    }
    for (const button of this.hours) {
      const value = button.dataset.hour;
      button.disabled = !!value && !available.has(value);
      button.classList.toggle('is-active', value === hour);
      button.setAttribute('aria-pressed', String(value === hour));
    }
    this.times.querySelector('.dlh-pv__slots').hidden = !hour;
    if (chosenHour !== undefined) {
      if (selected) selected.checked = false;
      const first = this.slots.find((slot) => !slot.disabled);
      if (first) first.checked = true;
    }
    const expired = selected?.checked && selected.disabled;
    this.times.querySelector('[data-expired]').hidden = tooLate || !expired;
  }

  validate() {
    if (!this.slots.some((slot) => slot.checked && slot.disabled)) return true;
    this.hours.find((button) => !button.disabled)?.focus();
    return false;
  }

  cartItem() {
    const data = new FormData(this.form);
    const properties = {};
    for (const [key, value] of data) {
      const property = key.match(/^properties\[(.+)\]$/);
      if (property && value) properties[property[1]] = value;
    }
    return { id: Number(data.get('id')), quantity: Number(data.get('quantity')), properties };
  }
}

if (!customElements.get('dlh-vehicle-picker')) customElements.define('dlh-vehicle-picker', DlhVehiclePicker);
