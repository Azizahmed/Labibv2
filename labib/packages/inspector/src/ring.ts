/**
 * A bounded list that forgets its oldest items: at most `capacity` items and at most `maxBytes` of their (estimated)
 * size, whichever comes first. Items are kept in the order they came; `after` reads the newest ones from the end, so
 * reading what is new since the last read costs what is new, not the whole list.
 */
export class Ring<T> {
  private items: (T | undefined)[];
  private head = 0;
  private len = 0;
  private sizes: number[];
  private total = 0;
  /** items forgotten to make room, since the start or the last `clear` */
  dropped = 0;

  constructor(readonly capacity: number, readonly maxBytes = Number.POSITIVE_INFINITY) {
    if (!(capacity >= 1)) throw new Error('a ring holds at least one item');
    this.items = new Array<T | undefined>(capacity);
    this.sizes = new Array<number>(capacity).fill(0);
  }

  get length(): number { return this.len; }
  get bytes(): number { return this.total; }

  /** Adds an item at the end, forgetting the oldest ones while there is no room. */
  push(item: T, size = 0): void {
    while (this.len > 0 && (this.len >= this.capacity || this.total + size > this.maxBytes)) this.shift();
    const at = (this.head + this.len) % this.capacity;
    this.items[at] = item;
    this.sizes[at] = size;
    this.total += size;
    this.len++;
  }

  /** The newest item. */
  last(): T | undefined {
    return this.len ? this.items[(this.head + this.len - 1) % this.capacity] : undefined;
  }

  /** Replaces the newest item (it grew): its size is counted again. */
  replaceLast(item: T, size = 0): void {
    if (!this.len) return this.push(item, size);
    const at = (this.head + this.len - 1) % this.capacity;
    this.total += size - this.sizes[at]!;
    this.items[at] = item;
    this.sizes[at] = size;
    // it may have grown past the budget: older items make room (never itself)
    while (this.len > 1 && this.total > this.maxBytes) this.shift();
  }

  at(i: number): T | undefined {
    return i >= 0 && i < this.len ? this.items[(this.head + i) % this.capacity] : undefined;
  }

  /** Oldest first. */
  toArray(): T[] {
    const out: T[] = [];
    for (let i = 0; i < this.len; i++) out.push(this.items[(this.head + i) % this.capacity]!);
    return out;
  }

  /**
   * The items from the end back to (not including) the first that `isOld` says is old, oldest first: with items kept
   * in order of a number that only grows, the ones after a given number.
   */
  after(isOld: (item: T) => boolean): T[] {
    let i = this.len;
    while (i > 0 && !isOld(this.items[(this.head + i - 1) % this.capacity]!)) i--;
    const out: T[] = [];
    for (; i < this.len; i++) out.push(this.items[(this.head + i) % this.capacity]!);
    return out;
  }

  clear(): void {
    this.items = new Array<T | undefined>(this.capacity);
    this.sizes.fill(0);
    this.head = 0;
    this.len = 0;
    this.total = 0;
    this.dropped = 0;
  }

  private shift(): void {
    this.total -= this.sizes[this.head]!;
    this.items[this.head] = undefined;
    this.sizes[this.head] = 0;
    this.head = (this.head + 1) % this.capacity;
    this.len--;
    this.dropped++;
  }
}
