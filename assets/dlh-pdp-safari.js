/* Safari booking: guests, optional ride, date and optional Dubai pickup, then a multi-line cart. */
class DlhSafariBooking extends HTMLElement {
  connectedCallback() {
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.form = this.querySelector('[data-booking-form]');
    this.guests = [...this.querySelectorAll('[data-guest]')];
    this.upsells = [...this.querySelectorAll('[data-upsell]')];
    this.upsellField = this.querySelector('[data-upsell-field]');
    this.maxGuests = Number(this.dataset.maxGuests) || 20;
    this.rides = [...this.querySelectorAll('[data-ride]')];
    this.slots = [...this.querySelectorAll('[data-slot]')];
    this.privateSeats = Number(this.dataset.privateSeats) || 6;
    this.privateUnits = Number(this.dataset.privateUnits) || this.privateSeats;
    this.privateTitle = this.dataset.privateTitle || 'Private vehicle';
    this.bar = this.closest('.shopify-section')?.querySelector('[data-booking-bar]');

    /* Steps, in page order. `current` is the open one; null once all are answered (total and buttons show). */
    this.stages = [...this.querySelectorAll('[data-stage]')];
    this.answered = new Set();
    this.current = this.stages[0].dataset.stage;
    this.ride = this.rides.length ? null : 'shared';
    this.pickup = null;
    this.selectedDate = null;

    [...this.guests, ...this.upsells].forEach((row) => {
      row.querySelectorAll('[data-step]').forEach((button) => {
        button.addEventListener('click', () => this.step(row, Number(button.dataset.step)), { signal });
      });
    });
    this.stages.forEach((stage) => {
      stage.querySelector('[data-stage-recap]').addEventListener('click', () => this.open(stage.dataset.stage, true), { signal });
    });
    this.querySelector('[data-stage-next]').addEventListener('click', () => {
      if (this.totalGuests === 0) return this.toggleError('[data-guests-error]', true);
      this.answer('guests', true);
    }, { signal });
    this.rides.forEach((button) => {
      button.addEventListener('click', () => {
        this.ride = button.dataset.ride;
        this.answer('ride', true);
      }, { signal });
    });
    this.form.addEventListener('submit', (event) => this.submit(event), { signal });
    if (this.slots.length) {
      this.calendars = [...this.closest('.shopify-section').querySelectorAll('dlh-calendar')];
      this.dubaiClock = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Dubai', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23',
      });
      this.slots.forEach((button) => {
        button.addEventListener('click', () => {
          this.refreshPickups();
          if (button.disabled) {
            this.toggleError('[data-pickup-expired]', true);
            return this.open(this.pending, true);
          }
          this.pickup = button.dataset.slot;
          this.toggleError('[data-pickup-expired]', false);
          this.answer('time', true);
        }, { signal });
      });
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        this.refreshPickups();
        if (!this.current && this.pending) this.open(this.pending);
        else this.update();
      }, { signal });
      this.refreshPickups();
    }
    document.addEventListener('dlh:date-select', (event) => {
      if (!this.closest('.shopify-section').contains(event.detail.source)) return;
      if (this.slots.length && this.selectedDate?.getTime() !== event.detail.date.getTime()) {
        this.pickup = null;
        this.answered.delete('time');
        this.toggleError('[data-pickup-expired]', false);
      }
      this.selectedDate = event.detail.date;
      // A date picked in the sticky bar answers the step without moving the page to the card.
      const inCard = this.contains(event.detail.source);
      if (!this.refreshPickups()) return this.open('date', inCard);
      if (this.current === 'date' || this.current === null) this.answer('date', inCard);
      else {
        this.answered.add('date');
        this.update();
      }
    }, { signal });

    if (this.bar) this.setupBar();
    this.update();
  }

  disconnectedCallback() {
    this.controller.abort();
    this.barVisibility?.disconnect();
    this.barSize?.disconnect();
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

  /* The calendars represent days at the visitor's local midnight. Compare those day labels
     against Dubai's clock, regardless of where the visitor is booking from. */
  refreshPickups() {
    if (!this.slots.length) return true;
    const now = Object.fromEntries(this.dubaiClock.formatToParts().map(({ type, value }) => [type, Number(value)]));
    const today = new Date(now.year, now.month - 1, now.day);
    const firstDay = new Date(today);
    if (now.hour >= parseInt(this.slots.at(-1).dataset.slot, 10)) firstDay.setDate(firstDay.getDate() + 1);
    for (const calendar of this.calendars) {
      if (calendar.min?.getTime() === firstDay.getTime()) continue;
      calendar.min = firstDay;
      if (new Date(calendar.year, calendar.month + 1, 0) < firstDay) calendar.show(firstDay);
      calendar.render();
    }
    for (const button of this.slots) {
      button.disabled = !this.selectedDate || this.selectedDate < firstDay ||
        (this.selectedDate.getTime() === today.getTime() && parseInt(button.dataset.slot, 10) <= now.hour);
      if (button.disabled && this.pickup === button.dataset.slot) {
        this.pickup = null;
        this.answered.delete('time');
        this.toggleError('[data-pickup-expired]', true);
      }
    }
    if (this.selectedDate && this.selectedDate < firstDay) {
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

  /* The real party, by guest type: "2 × Adult, 1 × Children". */
  get party() {
    return this.guests
      .filter((row) => this.qty(row) > 0)
      .map((row) => `${this.qty(row)} × ${row.querySelector('.dlh-ps__guest-info b').textContent.trim()}`)
      .join(', ');
  }

  get guestCountLabel() {
    return `${this.totalGuests} ${this.totalGuests === 1 ? this.dataset.guestSingular : this.dataset.guestPlural}`;
  }

  /* Upsells come with the total, once every step is answered. */
  get selectedUpsells() {
    return this.ready ? this.upsells.filter((row) => this.qty(row) > 0) : [];
  }

  stage(name) {
    return this.stages.find((stage) => stage.dataset.stage === name);
  }

  /* Marks a step as answered and opens the next unanswered one. */
  answer(name, focus) {
    this.answered.add(name);
    const next = this.stages.find((stage) => !this.answered.has(stage.dataset.stage));
    this.open(next ? next.dataset.stage : null, focus);
  }

  /* Opens a step (null: the total and buttons). With focus, the keyboard and the scroll follow. */
  open(name, focus = false) {
    if ((name === 'date' || name === 'time') && !this.refreshPickups()) name = 'date';
    this.current = name;
    this.update();
    if (!focus) return;
    const target = name ? this.stage(name) : this.querySelector('[data-checkout]');
    const control = name
      ? target.querySelector('[aria-pressed="true"]:enabled, .dlh-pv__cal-day.is-active:enabled') ||
        target.querySelector('[data-day]:enabled') || target.querySelector('button:enabled:not([hidden])')
      : target.querySelector('[data-action="checkout"]');
    control?.focus({ preventScroll: true });
    // The card changes height with each step: bring it back whole when it fits the screen, else the step alone.
    const room = window.innerHeight - parseFloat(getComputedStyle(this).scrollMarginTop || 0);
    (this.offsetHeight <= room ? this : target).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  step(row, delta) {
    const isUpsell = row.hasAttribute('data-upsell');
    if (delta > 0) {
      if (isUpsell && this.qty(row) >= Number(row.dataset.max || 10)) return;
      if (!isUpsell && this.totalGuests >= this.maxGuests) return;
    }
    row.querySelector('[data-qty]').textContent = String(Math.max(0, this.qty(row) + delta));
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
    const lineTotal = (rows) => rows.reduce((sum, row) => sum + this.qty(row) * Number(row.dataset.price), 0);
    const count = this.totalGuests;
    const upsells = this.selectedUpsells;
    const extras = upsells.reduce((sum, row) => sum + this.qty(row), 0);
    const isPrivate = this.isPrivate;
    const sharedTotal = lineTotal(this.guests);
    const baseTotal = isPrivate ? this.privateTotal : sharedTotal;
    const total = baseTotal + lineTotal(upsells);
    const guestsText = count ? this.guestCountLabel : '';
    const extrasText = extras ? `${extras} ${extras === 1 ? 'extra' : 'extras'}` : '';
    // The sticky bar is narrow on phones: one word for the private vehicle.
    const barDetail = [isPrivate ? (this.vehicles > 1 ? `${this.vehicles} private` : 'Private') : '', guestsText, extrasText]
      .filter(Boolean)
      .join(' · ');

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
    this.slots.forEach((button) => {
      const active = this.pickup === button.dataset.slot;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    this.updateStages(baseTotal);
    if (this.upsellField) this.upsellField.hidden = this.upsells.length === 0;
    this.querySelector('[data-next-total]').textContent = count ? this.money(baseTotal) : '';
    this.querySelector('[data-total]').textContent = this.money(total);
    // Guests, vehicle and date sit in the recap lines just above: only the extras are news here.
    this.querySelector('[data-total-detail]').textContent = extrasText && `incl. ${extrasText}`;
    if (this.bar) {
      this.bar.querySelector('[data-bar-total]').textContent = this.money(total);
      this.bar.querySelector('[data-bar-detail]').textContent = this.pickup || barDetail;
    }
  }

  /* One step open at a time; answered ones fold into their recap line, later ones stay out of sight. */
  updateStages(baseTotal) {
    const recaps = {
      guests: () => (this.guests.length > 1 ? this.party : this.guestCountLabel),
      ride: () =>
        `${this.isPrivate ? this.privateLabel : this.querySelector('[data-ride="shared"] b').textContent.trim()} · ${this.money(baseTotal)}`,
      date: () => this.selectedDate?.toLocaleDateString(this.calendars?.[0].locale || 'en-US', { weekday: 'short', day: 'numeric', month: 'short' }) ?? '',
      time: () => `${this.pickup} · ${this.querySelector('[data-time-zone]').textContent}`,
    };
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
    this.rides.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.ride === this.ride)));
    this.querySelector('[data-ride-price="shared"]').textContent = this.money(sharedTotal);
    this.querySelector('[data-ride-price="private"]').textContent = this.money(this.privateTotal);
    if (this.vehicles > 1) {
      text.textContent = `${this.vehicles} vehicles, only your group of ${count}`;
    } else if (this.privateUnits > 1 && count > 0 && sharedTotal >= this.privateTotal) {
      text.textContent = 'Your own vehicle, at no extra cost';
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
        Guests: this.party,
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
    if (!this.totalGuests) return 'guests';
    if (this.current) return this.current;
    if (!this.date) return 'date';
    if (this.slots.length && !this.pickup) return 'time';
    return null;
  }

  async submit(event) {
    event.preventDefault();
    if (this.submitting) return;
    const action = event.submitter?.dataset.action || 'checkout';
    this.refreshPickups();
    const properties = { Date: this.date };
    if (this.pickup) properties.Time = this.pickup;
    const lines = this.guests.filter((row) => this.qty(row) > 0);
    const upsells = this.selectedUpsells;

    this.toggleError('[data-form-error]', false);
    if (this.pending) {
      this.toggleError('[data-guests-error]', lines.length === 0);
      this.open(this.pending, true);
      return;
    }

    this.submitting = true;
    const buttons = [...this.form.querySelectorAll('button[type="submit"]')];
    if (this.bar) buttons.push(this.bar.querySelector('[data-bar-cta]'));
    buttons.forEach((button) => (button.disabled = true));
    try {
      const response = await fetch(this.dataset.cartAddUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          items: [
            ...(this.isPrivate
              ? [this.privateLine(properties)]
              : lines.map((row) => ({
                  id: Number(row.dataset.variantId),
                  quantity: this.qty(row),
                  properties,
                }))),
            ...upsells.map((row) => ({
              id: Number(row.dataset.variantId),
              quantity: this.qty(row),
              properties: { ...properties, 'Booked with': this.dataset.productTitle },
            })),
          ],
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.description || result.message || 'Booking failed');
      window.location.href = action === 'cart' ? this.dataset.cartUrl : '/checkout';
    } catch (error) {
      this.submitting = false;
      this.toggleError('[data-form-error]', true, `${error.message} ${this.dataset.tryAgain}`);
      buttons.forEach((button) => (button.disabled = false));
    }
  }

  /* Sticky bar: visible while the booking card is off screen. Its button books once every step
     is answered; until then it brings the guest back to the step that is waiting. */
  setupBar() {
    this.barVisibility = new IntersectionObserver(([entry]) => {
      this.bar.hidden = entry.isIntersecting;
    });
    this.barVisibility.observe(this);
    /* The footer ends its last links above the bar, whatever height the bar wraps to. */
    this.barSize = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--dlh-booking-bar-height', `${this.bar.offsetHeight}px`);
    });
    this.barSize.observe(this.bar);
    this.bar.querySelector('[data-bar-cta]').addEventListener('click', () => {
      if (this.pending) {
        this.open(this.pending);
        this.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        this.form.requestSubmit(this.form.querySelector('[data-action="checkout"]'));
      }
    }, { signal: this.controller.signal });
  }
}

if (!customElements.get('dlh-safari-booking')) {
  customElements.define('dlh-safari-booking', DlhSafariBooking);
}
