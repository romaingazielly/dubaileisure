import { CartAddEvent } from '@theme/events';

/* One booking card, shared by safaris and rentals, on the page and in the bottom bar. */
class DlhSafariBooking extends HTMLElement {
  connectedCallback() {
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.form = this.querySelector('[data-booking-form]');
    this.content = this.querySelector('.dlh-ps__card-scroll');
    this.dialog = this.querySelector('[data-booking-dialog]');
    this.calendar = this.querySelector('dlh-calendar');
    this.picker = this.querySelector('dlh-vehicle-picker');
    // Leave the native product form usable if a rental dependency failed to load.
    if (this.picker && (!this.picker.setup || !this.calendar?.setMinimum)) return;
    this.guests = [...this.querySelectorAll('[data-guest]')];
    this.upsells = [...this.querySelectorAll('[data-upsell]')];
    this.maxGuests = Number(this.dataset.maxGuests) || 20;
    this.rides = [...this.querySelectorAll('button[data-ride]')];
    this.slots = [...this.querySelectorAll('[data-slot]')];
    this.hours = [...this.querySelectorAll('[data-pickup-hour]')];
    this.hourPrompt = this.querySelector('[data-hour-prompt]');
    this.privateOnly = this.hasAttribute('data-private-only');
    this.privateSeats = Number(this.dataset.privateSeats) || 6;
    this.privateUnits = Number(this.dataset.privateUnits) || this.privateSeats;
    this.privateTitle = this.dataset.privateTitle || 'Private vehicle';
    this.bar = this.closest('.shopify-section')?.querySelector('[data-booking-bar]');

    /* Steps, in page order. `current` is the open one; null once all are answered (total and buttons show). */
    this.stages = [...this.querySelectorAll('[data-stage]')];
    this.answered = new Set();
    this.current = this.stages[0].dataset.stage;
    this.ride = this.privateOnly ? 'private' : null;
    this.pickup = null;
    this.pickupHour = null;
    this.selectedDate = null;
    /* A step reopened from its recap shows no choice, so the guest picks again to move on. */
    this.editing = null;

    [...this.guests, ...this.upsells].forEach((row) => {
      row.querySelectorAll('[data-step]').forEach((button) => {
        button.addEventListener('click', () => this.step(row, Number(button.dataset.step)), { signal });
      });
    });
    this.stages.forEach((stage) => {
      stage.querySelector('[data-stage-recap]').addEventListener('click', () => this.edit(stage.dataset.stage), { signal });
    });
    this.querySelectorAll('[data-photo-open]').forEach((button) => {
      const dialog = button.nextElementSibling;
      button.addEventListener('click', () => dialog.showModal(), { signal });
      dialog.querySelector('[data-photo-close]').addEventListener('click', () => dialog.close(), { signal });
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      }, { signal });
    });
    this.querySelector('[data-stage-next]')?.addEventListener('click', () => {
      if (this.totalGuests === 0) return this.toggleError('[data-guests-error]', true);
      this.answer('guests', true);
    }, { signal });
    this.rides.forEach((button) => {
      button.addEventListener('click', () => {
        if (this.picker) return this.picker.choose('ride', button.dataset.ride);
        this.ride = button.dataset.ride;
        this.answer('ride', true);
      }, { signal });
    });
    this.form.addEventListener('submit', (event) => this.submit(event), { signal });
    if (this.bar) this.setupBar();
    this.picker?.setup(this);
    if (this.slots.length) {
      this.dubaiClock = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Dubai', year: 'numeric', month: 'numeric', day: 'numeric',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      });
      this.hours.forEach((button) => {
        button.addEventListener('click', (event) => {
          this.refreshPickups();
          if (button.disabled) return this.open(this.pending, true);
          const hour = button.dataset.pickupHour;
          if (this.pickupHour !== hour) {
            this.pickup = null;
            this.answered.delete('time');
          }
          this.pickupHour = hour;
          const options = this.slots.filter((slot) => slot.dataset.slot.startsWith(hour));
          // The last hour has a single departure, even on a future date.
          if (options.length === 1) return this.selectPickup(options[0]);
          this.update();
          if (event.detail === 0) {
            const selected = options.find((slot) => slot.dataset.slot === this.pickup);
            (selected || options.find((slot) => !slot.disabled))?.focus();
          }
        }, { signal });
      });
      this.slots.forEach((button) => {
        button.addEventListener('click', () => this.selectPickup(button), { signal });
      });
      // Retire passed pickups even if the visitor leaves this step open.
      const refresh = () => {
        clearTimeout(this.pickupTimer);
        if (document.hidden) return;
        this.refreshPickups();
        if (!this.current) this.current = this.pending;
        this.update();
        const quarter = 15 * 60 * 1000;
        this.pickupTimer = setTimeout(refresh, quarter - (Date.now() % quarter));
      };
      document.addEventListener('visibilitychange', refresh, { signal });
      refresh();
    }
    document.addEventListener('dlh:date-select', (event) => {
      if (event.detail.source !== this.calendar || !event.detail.date) return;
      if (this.slots.length && this.selectedDate?.getTime() !== event.detail.date.getTime()) {
        this.pickup = null;
        this.pickupHour = null;
        this.answered.delete('time');
        this.toggleError('[data-pickup-expired]', false);
      }
      this.selectedDate = event.detail.date;
      if (!this.refreshPickups()) return this.open('date', true);
      this.answer('date', true);
    }, { signal });

    window.addEventListener('pageshow', () => this.setBusy(false), { signal });
    this.update();
  }

  disconnectedCallback() {
    this.controller.abort();
    clearTimeout(this.pickupTimer);
    this.barVisibility?.disconnect();
    this.barSize?.disconnect();
    if (this.bar) document.documentElement.style.removeProperty('--dlh-booking-bar-height');
  }

  get totalGuests() {
    return this.guests.reduce((sum, row) => sum + this.qty(row), 0);
  }

  qty(row) {
    return Number(row.querySelector('[data-qty]').textContent) || 0;
  }

  get date() {
    return this.form.querySelector('input[name="properties[Date]"]').value;
  }

  /* Every step answered and nothing reopened: the booking can be sent. */
  get ready() {
    return !this.pending;
  }

  selectPickup(button) {
    this.refreshPickups();
    if (button.disabled) {
      this.toggleError('[data-pickup-expired]', true);
      return this.open(this.pending, true);
    }
    this.pickup = button.dataset.slot;
    this.toggleError('[data-pickup-expired]', false);
    this.answer('time', true);
  }

  /* The calendar represents days at the visitor's local midnight. Compare those day labels
     against Dubai's clock, regardless of where the visitor is booking from. */
  refreshPickups() {
    if (this.picker) {
      this.picker.syncTimes();
      return !this.selectedDate || this.selectedDate >= this.calendar.min;
    }
    if (!this.slots.length) return true;
    const now = Object.fromEntries(this.dubaiClock.formatToParts().map(({ type, value }) => [type, value]));
    const today = new Date(now.year, now.month - 1, now.day);
    // Both the clock and data-slot use zero-padded 24-hour HH:mm.
    const time = `${now.hour}:${now.minute}`;
    const firstDay = new Date(today);
    if (time >= this.slots.at(-1).dataset.slot) firstDay.setDate(firstDay.getDate() + 1);
    this.calendar.setMinimum(firstDay, today);
    for (const button of this.slots) {
      button.disabled = !this.selectedDate || this.selectedDate < firstDay ||
        (this.selectedDate.getTime() === today.getTime() && button.dataset.slot <= time);
      if (button.disabled && this.pickup === button.dataset.slot) {
        this.pickup = null;
        this.answered.delete('time');
        this.toggleError('[data-pickup-expired]', true);
      }
    }
    for (const button of this.hours) {
      const hour = button.dataset.pickupHour;
      button.disabled = !this.slots.some((slot) => !slot.disabled && slot.dataset.slot.startsWith(hour));
      if (button.disabled && this.pickupHour === hour) this.pickupHour = null;
    }
    if (this.selectedDate && this.selectedDate < firstDay) {
      // Clear the calendar's saved date too, so reopening it cannot restore an expired month.
      this.selectedDate = null;
      this.calendar.select(null);
      this.answered.delete('date');
      this.current = 'date';
      return false;
    }
    return true;
  }

  /* One fixed fare or a full set of adult seats for each vehicle. */
  get isPrivate() {
    return this.ride === 'private';
  }

  get vehicles() {
    return Math.max(1, Math.ceil(this.totalGuests / this.privateSeats));
  }

  get privateTotal() {
    return this.vehicles * Number(this.dataset.privateTotal);
  }

  get privateLabel() {
    return this.vehicles > 1 ? `${this.vehicles} × ${this.privateTitle}` : this.privateTitle;
  }

  /* Use natural counts in the recap and keep the variant labels on private orders. */
  party(recap = false) {
    return this.guests
      .filter((row) => this.qty(row) > 0)
      .map((row) => {
        const count = this.qty(row);
        const noun = count === 1 ? row.dataset.one : row.dataset.many;
        return recap && noun ? `${count} ${noun}` : `${count} × ${row.querySelector('.dlh-ps__guest-info b').textContent.trim()}`;
      })
      .join(', ');
  }

  get guestCountLabel() {
    return `${this.totalGuests} ${this.totalGuests === 1 ? this.dataset.guestSingular : this.dataset.guestPlural}`;
  }

  get dateLabel() {
    return this.selectedDate?.toLocaleDateString(this.calendar.locale, { weekday: 'short', day: 'numeric', month: 'short' }) ?? '';
  }

  /* Keep extras in the total while editing an earlier answer. */
  get selectedUpsells() {
    return this.upsells.filter((row) => this.qty(row) > 0);
  }

  stage(name) {
    return this.stages.find((stage) => stage.dataset.stage === name);
  }

  /* Marks a step as answered and opens the next unanswered one. */
  answer(name, focus) {
    this.editing = null;
    this.answered.add(name);
    const next = this.stages.find((stage) => !this.answered.has(stage.dataset.stage));
    this.open(next ? next.dataset.stage : null, focus);
  }

  /* Opens a step (null: the total and buttons). With focus, the keyboard and the scroll follow. */
  open(name, focus = false) {
    if ((name === 'date' || name === 'time') && !this.refreshPickups()) name = 'date';
    if (name !== this.editing) this.editing = null;
    this.current = name;
    this.update();
    if (!focus) return;
    this.focusStep();
  }

  /* Reopens an answered step with its choice cleared on screen; the answer itself stays until replaced. */
  edit(name) {
    this.editing = name;
    this.open(name, true);
  }

  focusStep(review = false) {
    if (review) {
      this.content.scrollTop = 0;
      this.querySelector('[data-stage-recap]').focus({ preventScroll: true });
      return;
    }
    const name = this.current;
    const target = name ? this.stage(name) : this.querySelector('[data-checkout]');
    const control = name
      ? target.querySelector('[aria-pressed="true"]:enabled, .dlh-pv__cal-day.is-active:enabled') ||
        target.querySelector('[data-day]:enabled') || target.querySelector('button:enabled:not([hidden])')
      : target.querySelector('[data-extras-title], [data-action="checkout"]');
    control?.focus({ preventScroll: true });
    // Only scroll the form inside the dialog, never the page behind it.
    const top = target.getBoundingClientRect().top - this.content.getBoundingClientRect().top + this.content.scrollTop;
    this.content.scrollTop = top + target.offsetHeight <= this.content.clientHeight ? 0 : top;
    if (this.dialog.open) return;
    // The card changes height with each step: bring it back whole when it fits the screen, else the step alone.
    const room = window.innerHeight - parseFloat(getComputedStyle(this).scrollMarginTop || 0);
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    (this.offsetHeight <= room ? this : target).scrollIntoView({ block: 'nearest', behavior });
  }

  step(row, delta) {
    const isUpsell = row.hasAttribute('data-upsell');
    if (delta > 0) {
      if (isUpsell && this.qty(row) >= Number(row.dataset.max || 10)) return;
      if (!isUpsell && this.totalGuests >= this.maxGuests) return;
    }
    row.querySelector('[data-qty]').textContent = String(Math.max(0, this.qty(row) + delta));
    this.toggleError('[data-form-error]', false);
    if (!isUpsell) {
      this.toggleError('[data-guests-error]', false);
      // An empty party is not an answer: the flow comes back to this step.
      if (this.totalGuests === 0) this.answered.delete('guests');
    }
    this.update();
  }

  money(cents) {
    const format = this.dataset.moneyFormat || '{{amount}}';
    const group = (value, separator) => value.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
    const [whole, decimals] = (cents / 100).toFixed(2).split('.');
    // Like snippets/dlh-money.liquid: whole prices show without ".00".
    const fraction = decimals === '00' ? '' : decimals;
    const values = {
      amount: group(whole, ',') + (fraction && `.${fraction}`),
      amount_no_decimals: group(String(Math.round(cents / 100)), ','),
      amount_with_comma_separator: group(whole, '.') + (fraction && `,${fraction}`),
      amount_no_decimals_with_comma_separator: group(String(Math.round(cents / 100)), '.'),
    };
    return format.replace(/\{\{\s*(\w+)\s*\}\}/, (match, key) => values[key] ?? values.amount);
  }

  update() {
    if (this.picker) return this.picker.update();
    const lineTotal = (rows) => rows.reduce((sum, row) => sum + this.qty(row) * Number(row.dataset.price), 0);
    const count = this.totalGuests;
    const upsells = this.selectedUpsells;
    const isPrivate = this.isPrivate;
    const sharedTotal = this.privateOnly ? 0 : lineTotal(this.guests);
    const baseTotal = isPrivate ? this.privateTotal : sharedTotal;
    const extrasTotal = lineTotal(upsells.filter((row) => row.dataset.variantId));
    const total = baseTotal + extrasTotal;

    this.guests.forEach((row) => {
      row.querySelector('[data-step="-1"]').disabled = this.qty(row) === 0;
      row.querySelector('[data-step="1"]').disabled = row.hasAttribute('data-unavailable') || count >= this.maxGuests;
    });
    this.upsells.forEach((row) => {
      row.querySelector('[data-step="-1"]').disabled = this.qty(row) === 0;
      row.querySelector('[data-step="1"]').disabled = this.qty(row) >= Number(row.dataset.max || 10);
      row.classList.toggle('is-active', this.qty(row) > 0);
    });
    if (this.rides.length) this.updateRides(sharedTotal);
    if (this.hourPrompt) this.hourPrompt.hidden = !!this.pickupHour;
    this.hours.forEach((button) => {
      const active = this.pickupHour === button.dataset.pickupHour;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    this.slots.forEach((button) => {
      const active = this.pickup === button.dataset.slot && this.editing !== 'time';
      if (this.hours.length) button.hidden = !this.pickupHour || !button.dataset.slot.startsWith(this.pickupHour);
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    this.updateStages({
      guests: () => (this.guests.length > 1 ? this.party(true) : this.guestCountLabel),
      ride: () =>
        `${this.isPrivate ? this.privateLabel : this.querySelector('[data-ride="shared"] b').textContent.trim()} · ${this.money(baseTotal)}`,
      date: () => this.dateLabel,
      time: () => `${this.pickup} · ${this.querySelector('[data-time-zone]').textContent}`,
    });
    this.querySelector('[data-next-total]').textContent = count ? this.money(total) : '';
    this.querySelector('[data-total]').textContent = this.money(total);
    const detail = this.querySelector('[data-total-detail]');
    detail.textContent = extrasTotal ? `${detail.dataset.included} ${this.money(extrasTotal)}` : '';
    const shortDate = this.answered.has('date') &&
      this.selectedDate.toLocaleDateString(this.calendar.locale, { day: 'numeric', month: 'short' });
    this.updateBar(count ? this.money(total) : '', [this.guestCountLabel, shortDate, this.pickup]);
  }

  updateBar(price, details) {
    if (!this.bar) return;
    this.bar.querySelector('[data-bar-total]').textContent = price;
    this.bar.querySelector('[data-bar-detail]').textContent = details.filter(Boolean).join(' · ');
    const labels = this.barButton.dataset;
    this.barButton.querySelector('[data-bar-label]').textContent = this.ready
      ? labels.review : this.answered.size ? labels.continue : labels.start;
  }

  /* One step open at a time; answered ones fold into their recap line, later ones stay out of sight. */
  updateStages(recaps) {
    const unmarked = this.editing === 'date';
    if (this.calendar && this.calendar.hasAttribute('data-unmarked') !== unmarked) {
      this.calendar.toggleAttribute('data-unmarked', unmarked);
      this.calendar.render();
    }
    this.stages.forEach((stage) => {
      const name = stage.dataset.stage;
      const isOpen = name === this.current;
      const isAnswered = this.answered.has(name);
      stage.hidden = !isOpen && !isAnswered;
      stage.classList.toggle('is-open', isOpen);
      stage.querySelector('[data-stage-panel]').hidden = !isOpen;
      stage.querySelector('[data-stage-recap]').hidden = isOpen || !isAnswered;
      stage.querySelector('[data-stage-value]').textContent = isAnswered ? recaps[name]() : '';
    });
    const done = this.ready;
    this.querySelector('[data-checkout]').hidden = !done;
    const reassurance = this.querySelector('[data-reassurance]');
    if (reassurance) reassurance.hidden = !done;
  }

  /* Both options show what this party would pay, so the choice is a plain comparison. */
  updateRides(sharedTotal) {
    const count = this.totalGuests;
    const text = this.querySelector('[data-private-text]');
    this.classList.toggle('is-private', this.isPrivate);
    this.rides.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.ride === this.ride && this.editing !== 'ride'));
    });
    this.querySelector('[data-ride-price="shared"]').textContent = this.money(sharedTotal);
    this.querySelector('[data-ride-price="private"]').textContent = this.money(this.privateTotal);
    if (this.vehicles > 1) {
      text.textContent = `${this.vehicles} ${this.dataset.privateMany}`;
    } else if (this.privateUnits > 1 && count > 0 && sharedTotal >= this.privateTotal) {
      text.textContent = this.dataset.privateIncluded;
    } else {
      text.textContent = text.dataset.default;
    }
  }

  /* Keep the actual party on the line independently of the units Shopify charges. */
  privateLine(properties) {
    const quantity = this.vehicles * this.privateUnits;
    return {
      id: Number(this.dataset.privateVariantId),
      quantity,
      properties: {
        ...properties,
        'Private vehicle': this.privateUnits === 1 ? this.privateLabel : `${this.privateLabel}, your group only (priced as ${quantity} seats)`,
        Guests: this.party(this.privateOnly),
      },
    };
  }

  toggleError(selector, show, message) {
    const element = this.querySelector(selector);
    if (!element) return;
    if (message) element.textContent = message;
    element.hidden = !show;
  }

  /* The step still to answer, if any: an empty party first, then whatever is open. */
  get pending() {
    if (!this.picker && !this.totalGuests) return 'guests';
    if (this.current) return this.current;
    if (!this.date || (this.picker && this.selectedDate < this.calendar.min)) return 'date';
    if (this.slots.length && !this.pickup) return 'time';
    return null;
  }

  cartItems() {
    if (this.picker) return [this.picker.cartItem()];
    const properties = { Date: this.date };
    if (this.pickup) properties.Time = this.pickup;
    const items = this.isPrivate
      ? [this.privateLine(properties)]
      : this.guests.filter((row) => this.qty(row) > 0).map((row) => ({
          id: Number(row.dataset.variantId), quantity: this.qty(row), properties: { ...properties },
        }));

    // Keep an unpaid request on just one safari line, even for a mixed adult/child party.
    const requests = [];
    for (const row of this.selectedUpsells) {
      const quantity = this.qty(row);
      if (row.hasAttribute('data-request')) {
        requests.push(`${quantity} × ${row.dataset.request} (15 min)`);
        continue;
      }
      const extra = row.dataset.shortRide ? { Date: this.date, Duration: '15 min' } : properties;
      items.push({
        id: Number(row.dataset.variantId), quantity, properties: { ...extra, 'Booked with': this.dataset.productTitle },
      });
    }
    if (requests.length) items[0].properties[this.dataset.requestLabel] = requests.join(', ');
    return items;
  }

  setBusy(busy) {
    this.submitting = busy;
    this.form.inert = busy;
    this.form.setAttribute('aria-busy', String(busy));
    this.form.querySelectorAll('button[type="submit"]').forEach((button) => (button.disabled = busy));
    if (this.barButton) this.barButton.disabled = busy;
  }

  async submit(event) {
    event.preventDefault();
    if (this.submitting) return;
    const action = event.submitter?.dataset.action || this.form.querySelector('[data-action]').dataset.action;
    this.refreshPickups();
    this.toggleError('[data-form-error]', false);
    if (this.pending) {
      this.toggleError('[data-guests-error]', !this.totalGuests);
      this.open(this.pending, true);
      return;
    }
    if (this.picker && !this.picker.validate()) return;

    const drawer = action === 'cart' && document.querySelector('cart-drawer-component');
    const sectionId = drawer && drawer.querySelector('cart-items-component')?.dataset.sectionId;
    const payload = { items: this.cartItems() };
    if (sectionId) {
      payload.sections = [sectionId];
      payload.sections_url = location.pathname + location.search;
    }

    this.setBusy(true);
    let result;
    try {
      const options = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      };
      let response = await fetch(this.dataset.cartAddUrl, options);
      // Some storefront previews serve localized carts but only expose the root add route.
      // Never repeat a request on a network error or a Shopify product/stock error.
      if (response.status === 404 && this.dataset.cartAddUrl !== '/cart/add.js' &&
          response.headers.get('content-type')?.startsWith('text/html')) {
        response = await fetch('/cart/add.js', options);
      }
      result = await response.json().catch(() => null);
      if (!response.ok || !result || result.status) {
        this.showCartError(result?.description || result?.message);
        return;
      }
    } catch {
      return this.showCartError();
    }

    if (action === 'checkout') return location.assign(this.dataset.checkoutUrl);
    if (!drawer?.open || !result.sections?.[sectionId]) return location.assign(this.dataset.cartUrl);

    // Restore the form and reading position before the drawer locks the page.
    if (this.dialog.open) {
      const closed = new Promise((resolve) => this.dialog.addEventListener('close', resolve, { once: true }));
      this.dialog.close();
      await closed;
    }
    this.setBusy(false);
    this.dispatchEvent(new CartAddEvent(result, String(payload.items[0].id), {
      source: 'product-form-component',
      productId: this.dataset.productId,
      itemCount: payload.items.reduce((count, item) => count + item.quantity, 0),
      sections: result.sections,
    }));
    if (!drawer.hasAttribute('auto-open')) drawer.open();
  }

  showCartError(message) {
    this.setBusy(false);
    this.toggleError('[data-form-error]', true, [message, this.dataset.tryAgain].filter(Boolean).join(' '));
    if (this.dialog.open) this.content.scrollTop = this.content.scrollHeight;
    else if (!this.bar || this.bar.hidden) this.querySelector('[data-form-error]').scrollIntoView({ block: 'nearest' });
  }

  /* Reconnecting the calendar normally resets it to the selected date. Keep the
     month a visitor was browsing even when they haven't chosen a day yet. */
  moveForm(container) {
    const { year, month } = this.calendar;
    container.append(this.content);
    if (month !== this.calendar.month || year !== this.calendar.year) {
      this.calendar.show(new Date(year, month, 1));
      this.calendar.render();
    }
    this.refreshPickups();
  }

  /* Reuse the actual controls, including the calendar, validation and cart actions.
     Reserving the card's space keeps the reader's place while the dialog is open. */
  setupBar() {
    const { signal } = this.controller;
    this.barButton = this.bar.querySelector('[data-bar-cta]');
    this.barVisibility = new IntersectionObserver(([entry]) => {
      this.bar.hidden = entry.isIntersecting;
    }, { rootMargin: `-${parseFloat(getComputedStyle(this).getPropertyValue('--header-height')) || 0}px 0px 0px` });
    this.barVisibility.observe(this);
    /* The footer ends its last links above the bar, whatever height the bar wraps to. */
    this.barSize = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--dlh-booking-bar-height', `${this.bar.offsetHeight}px`);
    });
    this.barSize.observe(this.bar);
    this.barButton.addEventListener('click', () => {
      if (this.dialog.open) return;
      this.style.height = `${this.getBoundingClientRect().height}px`;
      this.moveForm(this.dialog);
      this.open(this.pending);
      this.dialog.showModal();
      this.focusStep(this.ready);
    }, { signal });
    this.dialog.querySelector('[data-close-booking]').addEventListener('click', () => this.dialog.close(), { signal });
    this.dialog.addEventListener('click', (event) => {
      if (event.target === this.dialog) this.dialog.close();
    }, { signal });
    this.dialog.addEventListener('close', () => {
      const section = this.closest('.shopify-section');
      const bottom = section.getBoundingClientRect().bottom;
      this.moveForm(this);
      this.style.removeProperty('height');
      this.update();
      // If the card is above the reader, compensate for its new height on short pages too.
      if (this.getBoundingClientRect().top < 0) {
        window.scrollBy({ top: section.getBoundingClientRect().bottom - bottom, behavior: 'instant' });
      }
      this.barButton.focus({ preventScroll: true });
    }, { signal });
  }
}

if (!customElements.get('dlh-safari-booking')) {
  customElements.define('dlh-safari-booking', DlhSafariBooking);
}
