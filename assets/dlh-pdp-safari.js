/* Safari PDP booking card: one step at a time (guests per variant, shared seats or private vehicle, date),
   then live total and multi-line add to cart. */
/* Date picker. Every instance (booking card, sticky bar) shares the same selected date.
   With data-inline (booking card) the calendar is always open and has no trigger. */
class DlhSafariDate extends HTMLElement {
  static selected = null;

  connectedCallback() {
    const now = new Date();
    this.month = now.getMonth();
    this.year = now.getFullYear();
    this.popup = this.querySelector('[data-cal-popup]');
    this.inline = this.hasAttribute('data-inline');
    if (this.inline) this.popup.classList.add('is-open');

    this.querySelector('[data-cal-trigger]')?.addEventListener('click', () => this.toggle());
    this.querySelector('[data-cal-prev]').addEventListener('click', () => this.shift(-1));
    this.querySelector('[data-cal-next]').addEventListener('click', () => this.shift(1));
    this.querySelector('[data-cal-days]').addEventListener('click', (event) => {
      const day = event.target.closest('[data-day]');
      if (day) this.select(new Date(this.year, this.month, Number(day.dataset.day)));
    });
    document.addEventListener('click', (event) => {
      if (!event.composedPath().includes(this)) this.toggle(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.toggle(false);
    });
    document.addEventListener('dlh:safari-date', () => this.sync());
    this.render();
  }

  toggle(open = !this.popup.classList.contains('is-open')) {
    if (this.inline) return;
    this.popup.classList.toggle('is-open', open);
  }

  shift(delta) {
    const target = new Date(this.year, this.month + delta, 1);
    this.month = target.getMonth();
    this.year = target.getFullYear();
    this.render();
  }

  select(date) {
    DlhSafariDate.selected = date;
    this.toggle(false);
    document.dispatchEvent(new CustomEvent('dlh:safari-date', { detail: { date, source: this } }));
  }

  sync() {
    const date = DlhSafariDate.selected;
    const label = this.querySelector('[data-date-label]');
    if (label) {
      label.textContent = date.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
      label.classList.remove('dlh-pv__date-txt--placeholder');
    }
    this.classList.add('is-filled');
    this.month = date.getMonth();
    this.year = date.getFullYear();
    this.render();
  }

  render() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const selected = DlhSafariDate.selected?.getTime();
    const offset = new Date(this.year, this.month, 1).getDay();
    const days = new Date(this.year, this.month + 1, 0).getDate();
    const blank = '<span class="dlh-pv__cal-day dlh-pv__cal-day--other"></span>';
    let html = blank.repeat(offset);

    for (let day = 1; day <= days; day++) {
      const date = new Date(this.year, this.month, day);
      const classes = ['dlh-pv__cal-day'];
      if (date.getTime() === today.getTime()) classes.push('dlh-pv__cal-day--today');
      if (date.getTime() === selected) classes.push('is-active');
      html += `<button type="button" class="${classes.join(' ')}" ${date < today ? 'disabled' : ''} data-day="${day}">${day}</button>`;
    }

    this.querySelector('[data-cal-days]').innerHTML = html;
    this.querySelector('[data-cal-month-title]').textContent = new Date(this.year, this.month).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
    this.querySelector('[data-cal-prev]').disabled = this.year === today.getFullYear() && this.month === today.getMonth();
  }
}

if (!customElements.get('dlh-safari-date')) {
  customElements.define('dlh-safari-date', DlhSafariDate);
}

class DlhSafariBooking extends HTMLElement {
  connectedCallback() {
    this.form = this.querySelector('[data-booking-form]');
    this.guests = [...this.querySelectorAll('[data-guest]')];
    this.upsells = [...this.querySelectorAll('[data-upsell]')];
    this.upsellField = this.querySelector('[data-upsell-field]');
    this.maxGuests = Number(this.dataset.maxGuests) || 20;
    this.rides = [...this.querySelectorAll('[data-ride]')];
    this.privateSeats = Number(this.dataset.privateSeats) || 6;
    this.privateTitle = this.dataset.privateTitle || 'Private vehicle';
    this.bar = this.closest('.shopify-section')?.querySelector('[data-booking-bar]');

    /* Steps, in page order. `current` is the open one; null once all are answered (total and buttons show). */
    this.stages = [...this.querySelectorAll('[data-stage]')];
    this.answered = new Set();
    this.current = this.stages[0].dataset.stage;
    this.ride = this.rides.length ? null : 'shared';

    [...this.guests, ...this.upsells].forEach((row) => {
      row.querySelectorAll('[data-step]').forEach((button) => {
        button.addEventListener('click', () => this.step(row, Number(button.dataset.step)));
      });
    });
    this.stages.forEach((stage) => {
      stage.querySelector('[data-stage-recap]').addEventListener('click', () => this.open(stage.dataset.stage, true));
    });
    this.querySelector('[data-stage-next]').addEventListener('click', () => {
      if (this.totalGuests === 0) return this.toggleError('[data-guests-error]', true);
      this.answer('guests', true);
    });
    this.rides.forEach((button) => {
      button.addEventListener('click', () => {
        this.ride = button.dataset.ride;
        this.answer('ride', true);
      });
    });
    this.form.addEventListener('submit', (event) => this.submit(event));
    document.addEventListener('dlh:safari-date', (event) => {
      this.form.querySelector('input[name="properties[Date]"]').value = event.detail.date.toLocaleDateString('en-US', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
      // A date picked in the sticky bar answers the step without moving the page to the card.
      const inCard = this.contains(event.detail.source);
      if (this.current === 'date') this.answer('date', inCard);
      else {
        this.answered.add('date');
        this.update();
      }
    });

    if (this.bar) this.setupBar();
    this.update();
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
    return this.current === null && Boolean(this.date) && this.totalGuests > 0;
  }

  /* Private vehicle: the group books every seat, whatever its size. A party larger than one vehicle gets several. */
  get isPrivate() {
    return this.ride === 'private';
  }

  get vehicles() {
    return Math.max(1, Math.ceil(this.totalGuests / this.privateSeats));
  }

  get privateTotal() {
    return this.vehicles * this.privateSeats * Number(this.dataset.privatePrice);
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
    this.current = name;
    this.update();
    if (!focus) return;
    const target = name ? this.stage(name) : this.querySelector('[data-checkout]');
    const control = name
      ? target.querySelector('[aria-pressed="true"], .dlh-pv__cal-day.is-active, button:not(:disabled):not([hidden])')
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
    const guestsText = count ? `${count} ${count === 1 ? 'guest' : 'guests'}` : '';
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
    this.updateStages(baseTotal);
    if (this.upsellField) this.upsellField.hidden = this.upsells.length === 0;
    this.querySelector('[data-next-total]').textContent = count ? this.money(baseTotal) : '';
    this.querySelector('[data-total]').textContent = this.money(total);
    // Guests, vehicle and date sit in the recap lines just above: only the extras are news here.
    this.querySelector('[data-total-detail]').textContent = extrasText && `incl. ${extrasText}`;
    if (this.bar) {
      this.bar.querySelector('[data-bar-total]').textContent = this.money(total);
      this.bar.querySelector('[data-bar-detail]').textContent = barDetail;
    }
  }

  /* One step open at a time; answered ones fold into their recap line, later ones stay out of sight. */
  updateStages(baseTotal) {
    const recaps = {
      guests: () => (this.guests.length > 1 ? this.party : `${this.totalGuests} ${this.totalGuests === 1 ? 'guest' : 'guests'}`),
      ride: () =>
        `${this.isPrivate ? this.privateLabel : this.querySelector('[data-ride="shared"] b').textContent.trim()} · ${this.money(baseTotal)}`,
      date: () => DlhSafariDate.selected?.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' }) ?? '',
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
    const done = this.current === null;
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
    } else if (count > 0 && sharedTotal >= this.privateTotal) {
      text.textContent = 'Your own vehicle, at no extra cost';
    } else {
      text.textContent = text.dataset.default;
    }
  }

  /* One cart line for the private vehicle: every seat at the adult price, the real party kept as a note. */
  privateLine(date) {
    const seats = this.vehicles * this.privateSeats;
    return {
      id: Number(this.dataset.privateVariantId),
      quantity: seats,
      properties: {
        Date: date,
        'Private vehicle': `${this.privateLabel}, your group only (priced as ${seats} seats)`,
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
    return this.totalGuests === 0 ? 'guests' : this.current;
  }

  async submit(event) {
    event.preventDefault();
    const action = event.submitter?.dataset.action || 'checkout';
    const date = this.date;
    const lines = this.guests.filter((row) => this.qty(row) > 0);
    const upsells = this.selectedUpsells;

    this.toggleError('[data-form-error]', false);
    if (this.pending) {
      this.toggleError('[data-guests-error]', lines.length === 0);
      this.open(this.pending, true);
      return;
    }

    const buttons = [...this.form.querySelectorAll('button[type="submit"]')];
    buttons.forEach((button) => (button.disabled = true));
    try {
      const response = await fetch(this.dataset.cartAddUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          items: [
            ...(this.isPrivate
              ? [this.privateLine(date)]
              : lines.map((row) => ({
                  id: Number(row.dataset.variantId),
                  quantity: this.qty(row),
                  properties: { Date: date },
                }))),
            ...upsells.map((row) => ({
              id: Number(row.dataset.variantId),
              quantity: this.qty(row),
              properties: { Date: date, 'Booked with': this.dataset.productTitle },
            })),
          ],
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.description || result.message || 'Booking failed');
      window.location.href = action === 'cart' ? this.dataset.cartUrl : '/checkout';
    } catch (error) {
      this.toggleError('[data-form-error]', true, `${error.message}. Please try again or contact us.`);
      buttons.forEach((button) => (button.disabled = false));
    }
  }

  /* Sticky bar: visible while the booking card is off screen. Its button books once every step
     is answered; until then it brings the guest back to the step that is waiting. */
  setupBar() {
    new IntersectionObserver(([entry]) => {
      this.bar.hidden = entry.isIntersecting;
    }).observe(this);
    /* The footer ends its last links above the bar, whatever height the bar wraps to. */
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--dlh-booking-bar-height', `${this.bar.offsetHeight}px`);
    }).observe(this.bar);
    this.bar.querySelector('[data-bar-cta]').addEventListener('click', () => {
      if (this.pending) {
        this.open(this.pending);
        this.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        this.form.requestSubmit(this.form.querySelector('[data-action="checkout"]'));
      }
    });
  }
}

if (!customElements.get('dlh-safari-booking')) {
  customElements.define('dlh-safari-booking', DlhSafariBooking);
}
