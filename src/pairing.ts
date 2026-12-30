import { randomInt } from "node:crypto";

/** For friends. Letters and digits that are easy to mix up are left out. */
export function inviteCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");
}

const LIFETIME = 10 * 60_000;
const MAX_WRONG = 5;

/** A six-digit code that is replaced after ten minutes or five wrong attempts. */
export class Pairing {
  #show: (code: string) => void;
  #now: () => number;
  #code = "";
  #expires = 0;
  #wrong = 0;

  constructor(show: (code: string) => void, now: () => number = Date.now) {
    this.#show = show;
    this.#now = now;
    this.#renew();
  }

  /** Returns the active code and counts the attempt when it doesn't match. */
  check(attempt: string): string {
    if (this.#now() > this.#expires || this.#wrong >= MAX_WRONG) this.#renew();
    if (attempt !== this.#code) this.#wrong++;
    return this.#code;
  }

  #renew(): void {
    this.#code = String(randomInt(1_000_000)).padStart(6, "0");
    this.#expires = this.#now() + LIFETIME;
    this.#wrong = 0;
    this.#show(this.#code);
  }
}
