import { Injectable, signal } from '@angular/core';

export type TreeNodeKind = 'category' | 'brand' | 'group';

export interface ExpandableTreeCategory {
  id: string;
  brands: readonly {
    id: string;
    groups: readonly { id: string }[];
  }[];
  directGroups: readonly { id: string }[];
}

@Injectable({
  providedIn: 'root'
})
export class ProductTreeUiStateService {
  private readonly _expandedKeys = signal<Set<string>>(new Set());

  readonly expandedKeys = this._expandedKeys.asReadonly();
  readonly isEditMode = signal<boolean>(false);
  readonly searchName = signal<string>('');
  readonly searchBarcode = signal<string>('');
  readonly barcodeMatchMode = signal<'contains' | 'exact'>('contains');
  readonly scrollTop = signal<number>(0);

  nodeKey(kind: TreeNodeKind, id: string): string {
    return `${kind}:${id}`;
  }

  isExpanded(kind: TreeNodeKind, id: string): boolean {
    return this._expandedKeys().has(this.nodeKey(kind, id));
  }

  toggleNode(kind: TreeNodeKind, id: string): void {
    const key = this.nodeKey(kind, id);
    this._expandedKeys.update((current) => {
      const next = new Set(current);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  setExpanded(kind: TreeNodeKind, id: string, expanded: boolean): void {
    const key = this.nodeKey(kind, id);
    this._expandedKeys.update((current) => {
      const hasKey = current.has(key);
      if (expanded && hasKey) {
        return current;
      }
      if (!expanded && !hasKey) {
        return current;
      }
      const next = new Set(current);
      if (expanded) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }

  expandAll(categories: readonly ExpandableTreeCategory[]): void {
    const next = new Set<string>();
    for (const cat of categories) {
      next.add(this.nodeKey('category', cat.id));
      for (const brand of cat.brands) {
        next.add(this.nodeKey('brand', brand.id));
        for (const group of brand.groups) {
          next.add(this.nodeKey('group', group.id));
        }
      }
      for (const group of cat.directGroups) {
        next.add(this.nodeKey('group', group.id));
      }
    }
    this._expandedKeys.set(next);
  }

  collapseAll(): void {
    this._expandedKeys.set(new Set());
  }

  toggleEditMode(): void {
    this.isEditMode.update((active) => !active);
  }

  clearSearch(): void {
    this.searchName.set('');
    this.searchBarcode.set('');
    this.barcodeMatchMode.set('contains');
  }
}
