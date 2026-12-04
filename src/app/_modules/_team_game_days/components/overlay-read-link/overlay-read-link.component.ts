import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Input,
  OnDestroy,
} from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { TeamService } from '@floorball/core';
import { OverlayReadLinkCreated, OverlayReadLinkState } from '@floorball/types';

/**
 * Lesezugang für ein eigenes Overlay (feedback#82), je Mannschaft in der
 * Übersicht der Auswärtsspieltage. Das Token gilt für den Verein und den
 * Spieltag; es liest die Spieldaten ohne Verzögerung, aber nicht die
 * Einblendungen des Ausrichters, und es kann nichts schreiben.
 *
 * Eingeklappt, bis jemand den Abschnitt öffnet: Erst dann wird der Status
 * abgefragt, sonst stünde je Spieltag und Mannschaft ein Abruf beim Laden der
 * Seite an.
 */
@Component({
  selector: 'fb-overlay-read-link',
  templateUrl: './overlay-read-link.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class OverlayReadLinkComponent implements OnDestroy {
  @Input({ required: true }) gameDayId!: number;
  @Input({ required: true }) teamId!: number;

  open = false;
  loading = false;
  // Status nicht abrufbar: Dann ist unbekannt, ob ein Zugang aktiv ist, und
  // „Lesezugang erzeugen" würde ihn womöglich still ersetzen.
  loadFailed = false;
  busy = false;
  state: OverlayReadLinkState | null = null;
  // Klartext-URLs gibt es nur direkt nach dem Erzeugen, serverseitig liegt
  // bloß der Digest.
  created: OverlayReadLinkCreated | null = null;
  copied: string | null = null;
  copyFailed: string | null = null;

  private _destroy$ = new Subject<void>();
  private _copyTimer = 0;

  constructor(
    private _teamService: TeamService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnDestroy(): void {
    window.clearTimeout(this._copyTimer);
    this._destroy$.next();
    this._destroy$.complete();
  }

  toggle(): void {
    this.open = !this.open;
    if (this.open && !this.state && !this.loading) this._loadState();
  }

  retry(): void {
    if (!this.loading) this._loadState();
  }

  create(): void {
    this.busy = true;
    this._teamService
      .createOverlayReadLink(this.gameDayId, this.teamId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.created = res;
          this.state = res;
          this.busy = false;
          this._cdr.markForCheck();
        },
        // Die Meldung zeigt der ErrorInterceptor.
        error: () => {
          this.busy = false;
          this._cdr.markForCheck();
        },
      });
  }

  revoke(): void {
    this.busy = true;
    this._teamService
      .deleteOverlayReadLink(this.gameDayId, this.teamId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.state = res;
          this.created = null;
          this.busy = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.busy = false;
          this._cdr.markForCheck();
        },
      });
  }

  async copy(key: string, text: string): Promise<void> {
    try {
      if (!navigator.clipboard) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      this.copied = key;
      this.copyFailed = null;
    } catch {
      // Ohne Zwischenablage (unsicherer Kontext, alter Browser) bleibt die
      // Adresse im Feld stehen und lässt sich von Hand markieren; der Knopf
      // sagt das, statt still nichts zu tun.
      this.copied = null;
      this.copyFailed = key;
    }
    this._cdr.markForCheck();
    window.clearTimeout(this._copyTimer);
    this._copyTimer = window.setTimeout(() => {
      this.copied = null;
      this.copyFailed = null;
      this._cdr.markForCheck();
    }, 2000);
  }

  formatDateTime(iso: string | null | undefined): string {
    if (!iso) return '';
    return new Date(iso).toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private _loadState(): void {
    this.loading = true;
    this.loadFailed = false;
    this._teamService
      .getOverlayReadLink(this.gameDayId, this.teamId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.state = res;
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this.loadFailed = true;
          this._cdr.markForCheck();
        },
      });
  }
}
