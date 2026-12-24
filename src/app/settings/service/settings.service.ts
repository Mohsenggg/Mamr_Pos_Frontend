import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, of, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DEFAULT_POS_SETTINGS, POS_CONFIG_KEYS, PosSettingsResponseDto } from '../settings.models';

const SETTINGS_CACHE_KEY = 'pos_settings_cache_v2';

@Injectable({
  providedIn: 'root'
})
export class SettingsService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/pos/settings`;

  private readonly _settingsMap = signal<Record<string, string>>(this.readCache());
  private readonly _isLoading = signal<boolean>(false);

  readonly settingsMap = this._settingsMap.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();

  readonly enableRemainingAmountThreshold = computed(() => {
    const raw = this._settingsMap()[POS_CONFIG_KEYS.ENABLE_REMAINING_AMOUNT_THRESHOLD];
    return raw !== undefined ? raw.trim().toLowerCase() === 'true' : true;
  });

  readonly remainingAmountThreshold = computed(() => {
    const raw = this._settingsMap()[POS_CONFIG_KEYS.REMAINING_AMOUNT_THRESHOLD];
    const parsed = Number.parseFloat(raw ?? '');
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 50;
  });

  loadSettings(): Observable<PosSettingsResponseDto | null> {
    this._isLoading.set(true);
    return this.http.get<PosSettingsResponseDto>(this.apiUrl).pipe(
      tap((response) => {
        if (response?.settings) {
          const merged = { ...DEFAULT_POS_SETTINGS, ...response.settings };
          this._settingsMap.set(merged);
          this.writeCache(merged);
        }
        this._isLoading.set(false);
      }),
      catchError(() => {
        this._isLoading.set(false);
        return of(null);
      })
    );
  }

  getValue(key: string, fallback = ''): string {
    return this._settingsMap()[key] ?? fallback;
  }

  private readCache(): Record<string, string> {
    try {
      const raw = localStorage.getItem(SETTINGS_CACHE_KEY);
      if (raw) {
        return { ...DEFAULT_POS_SETTINGS, ...(JSON.parse(raw) as Record<string, string>) };
      }
    } catch {
      // Ignore storage/parse errors and use defaults
    }
    return { ...DEFAULT_POS_SETTINGS };
  }

  private writeCache(map: Record<string, string>): void {
    try {
      localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors
    }
  }
}
