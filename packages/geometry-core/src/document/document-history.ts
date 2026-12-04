import { GeometryDocument } from '@tuheng/contracts';

/** 历史仅保存确认后的文档。一个命令的复合几何变化作为同一次事务。 */
export class DocumentHistory {
  private past: { document: GeometryDocument; label: string }[] = [];
  private future: { document: GeometryDocument; label: string }[] = [];
  get operations() {
    return [
      ...this.past.map(({ label }) => ({ label, applied: true })),
      ...this.future
        .slice()
        .reverse()
        .map(({ label }) => ({ label, applied: false })),
    ];
  }
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  destination(direction: 'undo' | 'redo', count: number) {
    const stack = direction === 'undo' ? this.past : this.future;
    return stack[Math.max(0, stack.length - count)]?.document;
  }
  constructor(
    public current: GeometryDocument,
    private limit = 100,
  ) {
    this.current = GeometryDocument.parse(current);
  }
  commit(next: GeometryDocument, label = '编辑图形') {
    next = GeometryDocument.parse(next);
    if (JSON.stringify(next) === JSON.stringify(this.current)) return this.current;
    this.past.push({ document: this.current, label });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    this.current = next;
    return next;
  }
  replaceCurrent(next: GeometryDocument) {
    this.current = GeometryDocument.parse(next);
    this.future = [];
    return this.current;
  }
  undo() {
    const next = this.past.pop();
    if (next) {
      this.future.push({ document: this.current, label: next.label });
      this.current = next.document;
    }
    return this.current;
  }
  redo() {
    const next = this.future.pop();
    if (next) {
      this.past.push({ document: this.current, label: next.label });
      this.current = next.document;
    }
    return this.current;
  }
}
