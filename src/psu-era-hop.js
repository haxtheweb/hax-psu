/**
 * Copyright 2026 The Pennsylvania State University
 * @license Apache-2.0, see LICENSE for full text.
 *
 * `psu-era-hop`: the Future Traveler in the homepage's shout-out. Hover him
 * and he phases through the eras he has been to (the real eras from
 * hax-network-bar/lib/hax-future-traveler.js), the way the HAX bar's
 * traveler remixes them; press him to step one era at a time and stay there.
 * No change comes faster than once a second, and a visitor who asks for less
 * motion only moves him by pressing.
 */
import { html, css } from "lit";
import { DDD } from "@haxtheweb/d-d-d/d-d-d.js";
import {
  HAX_TRAVELER_ERAS,
  futureTraveler,
  HaxFutureTravelerStyles,
} from "@haxtheweb/hax-network-bar/lib/hax-future-traveler.js";

const STEP_MS = 1200;

export class PsuEraHop extends DDD {
  static get tag() {
    return "psu-era-hop";
  }
  static get properties() {
    return {
      ...super.properties,
      era: { type: Number, state: true },
      _tear: { type: Boolean, state: true },
    };
  }
  constructor() {
    super();
    this.era = 0;
    this._tear = false;
    this._timer = null;
    this._pinned = false;
  }
  disconnectedCallback() {
    this._halt();
    super.disconnectedCallback();
  }
  _still() {
    return (
      globalThis.matchMedia &&
      globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }
  _go(era) {
    if (era === this.era) {
      return;
    }
    this.era = era;
    this._tear = true;
    globalThis.setTimeout(() => {
      this._tear = false;
    }, 300);
  }
  _next() {
    this._go((this.era + 1) % HAX_TRAVELER_ERAS.length);
  }
  /** a mouse resting on him: a new era every STEP_MS until it leaves */
  _start(e) {
    if (e.pointerType !== "mouse" || this._timer || this._still()) {
      return;
    }
    this._next();
    this._timer = globalThis.setInterval(() => this._next(), STEP_MS);
  }
  _halt() {
    globalThis.clearInterval(this._timer);
    this._timer = null;
  }
  /** he goes back to today, unless a press chose the era he is in */
  _stop() {
    this._halt();
    if (!this._pinned) {
      this._go(0);
    }
  }
  _press() {
    this._halt();
    this._next();
    this._pinned = this.era !== 0;
  }
  static get styles() {
    return [
      super.styles,
      HaxFutureTravelerStyles,
      css`
        :host {
          display: inline-flex;
          flex-direction: column;
          align-items: center;
          gap: var(--ddd-spacing-1);
          width: 120px;
        }
        button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 44px;
          min-height: 44px;
          padding: var(--ddd-spacing-1);
          border: 0;
          border-radius: var(--ddd-radius-md);
          background: transparent;
          color: inherit;
          cursor: pointer;
          --future-traveler-size: 72px;
        }
        button:focus-visible {
          outline: var(--ddd-border-size-md) solid currentColor;
          outline-offset: 2px;
        }
        .era {
          min-height: 2.6em;
          font-family: var(--ddd-font-navigation);
          font-size: 13px;
          line-height: 1.3;
          text-align: center;
        }
      `,
    ];
  }
  render() {
    const e = HAX_TRAVELER_ERAS[this.era];
    return html`<button
        class="ft-host ${this._tear ? "ft-glitch" : ""}"
        type="button"
        aria-label="Send the Future Traveler to another era"
        title="Send him to another era"
        @pointerenter="${this._start}"
        @pointerleave="${this._stop}"
        @click="${this._press}"
      >
        ${futureTraveler(e.id)}
      </button>
      <span class="era" aria-live="polite">${e.label}</span>`;
  }
}
globalThis.customElements.define(PsuEraHop.tag, PsuEraHop);
