/** Mulberry32. int() includes both endpoints. */
export class RNG {
  private state: number

  constructor(seed = Math.random() * 0x100000000) {
    this.state = seed >>> 0
  }

  next(): number {
    let t = this.state = (this.state + 0x6d2b79f5) | 0
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000
  }

  range(min: number, max: number) { return min + this.next() * (max - min) }
  int(min: number, max: number) { return Math.floor(this.range(min, max + 1)) }
  chance(p: number) { return this.next() < p }
  pick<T>(items: readonly T[]): T {
    if (!items.length) throw new RangeError('Cannot pick from an empty array')
    return items[this.int(0, items.length - 1)]
  }
}
