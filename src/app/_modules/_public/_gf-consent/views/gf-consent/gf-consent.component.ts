import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { GfConsentPreview, GfLicenseRequestService } from '@floorball/core';

/**
 * Zustimmung der Person (bzw. der Erziehungsberechtigten) zu einem
 * Zweitlizenz- oder Tauschantrag (api#1063), über den Link aus der Mail und
 * ohne Anmeldung. Wie bei der Transferbestätigung entscheidet erst der Klick,
 * nicht der Aufruf; das Token verlässt sofort die Adresszeile.
 */
@Component({
  templateUrl: './gf-consent.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GfConsentComponent implements OnInit, OnDestroy {
  loading = false;
  sending = false;
  invalid = false;
  failed = false;
  preview: GfConsentPreview | null = null;
  result: 'approve' | 'reject' | null = null;

  private _token = '';
  private _destroy$ = new Subject<void>();

  constructor(
    private _route: ActivatedRoute,
    private _router: Router,
    private _service: GfLicenseRequestService,
    private _meta: Meta,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    // Token im Fragment (#token=…, Review 23.12.2026): Der Browser schickt es
    // nie an einen Server. Ältere Links trugen es in der Abfrage.
    const fragment = new URLSearchParams(this._route.snapshot.fragment ?? '');
    const fromQuery = this._route.snapshot.queryParamMap.get('token');
    const token = fragment.get('token') || fromQuery;
    if (!token) {
      this.invalid = true;
      return;
    }
    this._meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
    this._token = token;
    this._router.navigate([], {
      relativeTo: this._route,
      queryParams: { token: null },
      queryParamsHandling: 'merge',
      fragment: undefined,
      replaceUrl: true,
    });
    this.loading = true;
    this._service
      .consentPreview(token)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (preview) => {
          this.preview = preview;
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.invalid = true;
          this.loading = false;
          this._cdr.markForCheck();
        },
      });
  }

  ngOnDestroy(): void {
    this._meta.removeTag("name='robots'");
    this._destroy$.next();
    this._destroy$.complete();
  }

  decide(decision: 'approve' | 'reject'): void {
    if (this.sending || !this._token) return;
    this.sending = true;
    this.failed = false;
    this._service
      .consentDecide(this._token, decision)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          this.sending = false;
          this.result = decision;
          this._cdr.markForCheck();
        },
        error: () => {
          this.sending = false;
          this.failed = true;
          this._cdr.markForCheck();
        },
      });
  }
}
