// 1. Imports and dependencies
import { NgStyle, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  TemplateRef,
  ViewChild,
  ViewEncapsulation,
  inject
} from '@angular/core';
import { FormsModule } from '@angular/forms';

// 2. Component configuration
@Component({
  selector: 'app-floating-dropdown',
  standalone: true,
  imports: [NgStyle, NgTemplateOutlet, FormsModule],
  templateUrl: './floating-dropdown.component.html',
  styleUrl: './floating-dropdown.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class FloatingDropdownComponent implements OnInit, OnChanges {
  // 3. State and properties
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  @Input() isOpen = false;
  @Input() trigger?: HTMLElement;
  @Input() options: any[] = [];
  @Input() displayKey = 'name';
  @Input() searchable = true;
  @Input() searchPlaceholder = 'بحث...';
  @Input() title?: string;
  @Input() titleIcon?: string;
  @Input() itemIcon?: string;
  @Input() addActionText?: string;
  @Input() emptyMessage = 'لا توجد بيانات';
  @Input() multiSelect = false;
  @Input() itemTemplate?: TemplateRef<any>;

  @Output() itemSelected = new EventEmitter<any>();
  @Output() addClicked = new EventEmitter<void>();
  @Output() closeDropdown = new EventEmitter<void>();

  @ViewChild('floatingPanel') floatingPanel?: ElementRef<HTMLElement>;

  searchTerm = '';
  filteredOptions: any[] = [];
  overlayStyle: Record<string, string> = {};
  placement: 'left' | 'right' = 'left';

  private positionTimer: ReturnType<typeof setTimeout> | null = null;

  // 4. Initialization
  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clearPositionTimer();
    });
  }

  ngOnInit(): void {
    this.filteredOptions = this.options;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['options'] || changes['searchTerm']) {
      this.filterOptions();
    }

    if (changes['isOpen']) {
      if (this.isOpen) {
        this.searchTerm = '';
        this.filterOptions();
        this.schedulePositionOverlay();
      } else {
        this.clearPositionTimer();
      }
    }
  }

  // 5. Event handlers
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.isOpen) {
      this.close();
    }
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    if (this.isOpen) {
      this.positionOverlay();
    }
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    if (this.isOpen) {
      this.positionOverlay();
    }
  }

  onSelect(item: any, event: MouseEvent): void {
    event.stopPropagation();
    this.itemSelected.emit(item);
    if (!this.multiSelect) {
      this.close();
    }
  }

  onAdd(event: MouseEvent): void {
    event.stopPropagation();
    this.addClicked.emit();
  }

  close(): void {
    this.clearPositionTimer();
    this.closeDropdown.emit();
  }

  // 6. Business operations
  filterOptions(): void {
    if (!this.searchTerm.trim()) {
      this.filteredOptions = this.options;
      return;
    }

    const term = this.searchTerm.trim().toLowerCase();
    this.filteredOptions = this.options.filter((item) => {
      const value = item?.[this.displayKey];
      return value != null && String(value).toLowerCase().includes(term);
    });
  }

  // 7. Helper methods
  private schedulePositionOverlay(): void {
    this.clearPositionTimer();
    this.positionTimer = setTimeout(() => {
      this.positionTimer = null;
      this.positionOverlay();
    }, 0);
  }

  private clearPositionTimer(): void {
    if (this.positionTimer !== null) {
      clearTimeout(this.positionTimer);
      this.positionTimer = null;
    }
  }

  private positionOverlay(): void {
    if (!this.trigger) {
      return;
    }

    const panelEl = this.floatingPanel?.nativeElement;
    if (!panelEl) {
      return;
    }

    const rect = this.trigger.getBoundingClientRect();
    const pad = 16;
    const gap = 24;
    const width = 320;
    const height = panelEl.offsetHeight || 300;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let placement: 'left' | 'right' = 'left';
    const spaceLeft = rect.left - pad;
    const spaceRight = vw - rect.right - pad;

    if (spaceLeft >= width + gap) {
      placement = 'left';
    } else if (spaceRight >= width + gap) {
      placement = 'right';
    } else {
      placement = spaceLeft > spaceRight ? 'left' : 'right';
    }

    let left = placement === 'left' ? rect.left - width - gap : rect.right + gap;
    left = Math.max(pad, Math.min(left, vw - width - pad));

    let top = rect.top + rect.height / 2 - height / 2;
    top = Math.max(pad, Math.min(top, vh - height - pad));

    let arrowY = rect.top + rect.height / 2 - top;
    arrowY = Math.max(20, Math.min(arrowY, height - 20));

    this.overlayStyle = {
      top: `${top}px`,
      left: `${left}px`,
      width: `${width}px`,
      '--floating-arrow-y': `${arrowY}px`
    };
    this.placement = placement;
    this.cdr.markForCheck();
  }
}
