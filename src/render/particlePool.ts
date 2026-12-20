// src/render/particlePool.ts
// 通用对象池：固定容量、复用已死亡粒子的插槽，避免逐帧 GC 压力，保持 60fps。
export class ObjectPool<T> {
  private items: T[];
  private alive: Uint8Array;
  readonly size: number;

  constructor(size: number, factory: () => T) {
    this.size = size;
    this.items = new Array(size);
    this.alive = new Uint8Array(size);
    for (let i = 0; i < size; i++) this.items[i] = factory();
  }

  /** 尝试复活一个空闲插槽并用 init 初始化；池满时返回 null（静默丢弃本次生成请求） */
  spawn(init: (item: T) => void): T | null {
    for (let i = 0; i < this.size; i++) {
      if (!this.alive[i]) {
        this.alive[i] = 1;
        init(this.items[i]);
        return this.items[i];
      }
    }
    return null;
  }

  kill(item: T): void {
    const idx = this.items.indexOf(item);
    if (idx >= 0) this.alive[idx] = 0;
  }

  killAll(): void {
    this.alive.fill(0);
  }

  /** 遍历所有存活粒子；回调返回 false 表示本帧该粒子应该死亡（回收插槽） */
  forEachAlive(fn: (item: T, index: number) => boolean | void): void {
    for (let i = 0; i < this.size; i++) {
      if (!this.alive[i]) continue;
      const keepAlive = fn(this.items[i], i);
      if (keepAlive === false) this.alive[i] = 0;
    }
  }

  countAlive(): number {
    let c = 0;
    for (let i = 0; i < this.size; i++) c += this.alive[i];
    return c;
  }
}
