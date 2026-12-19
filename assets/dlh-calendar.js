/* Booking calendar shared by the product pages. Every instance on a page (booking card, sticky bar)
   shows the same selected date and writes it to its Date line item property, when it has one.
   data-inline: always open, no trigger. data-min: first selectable day (YYYY-MM-DD), today by default.
   data-locale: language of the visible dates, English by default.
   data-unmarked: keeps the selected date but stops highlighting it, while a visitor changes it. */
class DlhCalendar extends HTMLElement {
  static selected = null;

  connectedCallback() {
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.locale = this.dataset.locale || 'en-US';
    this.popup = this.querySelector('[data-cal-popup]');
    this.trigger = this.querySelector('[data-cal-trigger]');
    const nativeDate = this.querySelector('input[required][name="properties[Date]"]');
    if (nativeDate) {
      nativeDate.type = 'hidden';
      // A hidden input no longer enforces required. Protect native submits if the cart module failed.
      document.addEventListener('submit', (event) => {
        if (event.target !== nativeDate.form || event.defaultPrevented || nativeDate.value) return;
        event.preventDefault();
        this.trigger?.focus();
        this.toggle(true);
      }, { signal });
    }
    this.inline = this.hasAttribute('data-inline');
    if (this.inline) this.popup.classList.add('is-open');

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [year, month, day] = (this.dataset.min || '').split('-').map(Number);
    this.min = day ? new Date(year, month - 1, day) : today;
    if (this.min < today) this.min = today;
    this.show(DlhCalendar.selected || this.min);

    this.querySelectorAll('.dlh-pv__cal-dow').forEach((cell, index) => {
      cell.textContent = this.format(new Date(2026, 0, 4 + index), { weekday: 'narrow' });
    });
    this.trigger?.addEventListener('click', () => this.toggle(), { signal });
    this.querySelector('[data-cal-prev]').addEventListener('click', () => this.shift(-1), { signal });
    this.querySelector('[data-cal-next]').addEventListener('click', () => this.shift(1), { signal });
    this.querySelector('[data-cal-days]').addEventListener(
      'click',
      (event) => {
        const picked = event.target.closest('[data-day]');
        if (picked) this.select(new Date(this.year, this.month, Number(picked.dataset.day)));
      },
      { signal }
    );
    document.addEventListener(
      'click',
      (event) => {
        if (!event.composedPath().includes(this)) this.toggle(false);
      },
      { signal }
    );
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape' || !this.open || this.inline) return;
        this.toggle(false);
        this.trigger?.focus({ preventScroll: true });
      },
      { signal }
    );
    // A page restored from the history can come back with a date the calendar no longer shows.
    window.addEventListener('pageshow', () => this.sync(), { signal });
    this.sync();
  }

  disconnectedCallback() {
    this.controller.abort();
  }

  get open() {
    return this.popup.classList.contains('is-open');
  }

  get selectedDate() {
    return DlhCalendar.selected;
  }

  // A tour can start in a different time zone or have no more departures today.
  setMinimum(min, today) {
    if (this.min.getTime() === min.getTime() && this.today?.getTime() === today.getTime()) return;
    if ((!this.today && !this.selectedDate) || new Date(this.year, this.month + 1, 0) < min) this.show(min);
    this.today = today;
    this.min = min;
    this.render();
  }

  format(date, options) {
    return date.toLocaleDateString(this.locale, options);
  }

  toggle(open = !this.open) {
    if (this.inline) return;
    this.popup.classList.toggle('is-open', open);
    this.trigger?.setAttribute('aria-expanded', String(open));
    // Bring the days into view when the popup opens past the edge of the screen.
    if (open) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.popup.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'instant' });
    }
  }

  show(date) {
    this.month = date.getMonth();
    this.year = date.getFullYear();
  }

  shift(delta) {
    this.show(new Date(this.year, this.month + delta, 1));
    this.render();
  }

  select(date) {
    DlhCalendar.selected = date;
    document.querySelectorAll('dlh-calendar').forEach((calendar) => calendar.sync());
    if (!this.inline) {
      this.toggle(false);
      this.trigger?.focus({ preventScroll: true });
    }
    document.dispatchEvent(new CustomEvent('dlh:date-select', { detail: { date, source: this } }));
  }

  sync() {
    const date = DlhCalendar.selected;
    const input = this.querySelector('input[name="properties[Date]"]');
    // Orders always carry the date in the same English format, whatever the page language.
    if (input) {
      input.value = date
        ? date.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
        : '';
    }
    if (date) {
      const label = this.querySelector('[data-date-label]');
      if (label) {
        label.textContent = this.format(date, { weekday: 'short', day: 'numeric', month: 'short' });
      }
      this.classList.add('is-filled');
      this.show(date);
    }
    this.render();
  }

  render() {
    const today = this.today || new Date();
    today.setHours(0, 0, 0, 0);
    const selected = this.hasAttribute('data-unmarked') ? null : DlhCalendar.selected?.getTime();
    const offset = new Date(this.year, this.month, 1).getDay();
    const days = new Date(this.year, this.month + 1, 0).getDate();
    const cells = [];

    for (let index = 0; index < offset; index++) {
      const blank = document.createElement('span');
      blank.className = 'dlh-pv__cal-day dlh-pv__cal-day--other';
      cells.push(blank);
    }
    for (let day = 1; day <= days; day++) {
      const date = new Date(this.year, this.month, day);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dlh-pv__cal-day';
      button.classList.toggle('dlh-pv__cal-day--today', date.getTime() === today.getTime());
      button.classList.toggle('is-active', date.getTime() === selected);
      button.setAttribute('aria-pressed', String(date.getTime() === selected));
      button.setAttribute('aria-label', this.format(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
      button.disabled = date < this.min;
      button.dataset.day = String(day);
      button.textContent = String(day);
      cells.push(button);
    }

    this.querySelector('[data-cal-days]').replaceChildren(...cells);
    this.querySelector('[data-cal-month-title]').textContent = this.format(new Date(this.year, this.month), {
      month: 'long',
      year: 'numeric',
    });
    this.querySelector('[data-cal-prev]').disabled =
      this.year === this.min.getFullYear() && this.month === this.min.getMonth();
  }
}

if (!customElements.get('dlh-calendar')) {
  customElements.define('dlh-calendar', DlhCalendar);
}
