import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Inject,
  LOCALE_ID,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Subject, takeUntil } from 'rxjs';
import { NotificationService, RefereeFeedbackService } from '@floorball/core';
import {
  RefereeFeedbackAnswers,
  RefereeFeedbackGame,
  RefereeFeedbackTeamSettings,
} from '@floorball/types';

@Component({
  selector: 'fb-club-referee-feedback',
  templateUrl: './referee-feedback.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class RefereeFeedbackComponent implements OnInit, OnDestroy {
  games: RefereeFeedbackGame[] = [];
  loading = true;

  // Einstellung je Mannschaft, wer das Feedback abgibt. Die Werte hängen an der
  // Mannschaft, nicht am Konto: Mehrere Teammanager sehen denselben Eintrag.
  settings: RefereeFeedbackTeamSettings[] = [];
  savingTeamId: number | null = null;

  // Aktuell geöffnetes Formular (Spiel + Team).
  openKey: string | null = null;
  submittingKey: string | null = null;
  dismissingKey: string | null = null;

  private _destroy$ = new Subject<void>();

  constructor(
    private _feedbackService: RefereeFeedbackService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef,
    @Inject(LOCALE_ID) private _locale: string
  ) {}

  ngOnInit(): void {
    this._load();
    this._loadSettings();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  key(game: RefereeFeedbackGame): string {
    return `${game.game_id}:${game.team_id}`;
  }

  // Die Übersicht listet ein Spiel schon, während die Sperrfrist nach dem Spiel
  // noch läuft. Ohne verwertbaren Zeitpunkt (fillable_from null oder nicht
  // parsebar) gilt allein der abgeschlossene Bericht, das Spiel ist dann
  // ausfüllbar.
  notYetFillable(game: RefereeFeedbackGame): boolean {
    if (!game.fillable_from) {
      return false;
    }

    const from = new Date(game.fillable_from).getTime();
    return !isNaN(from) && from > Date.now();
  }

  get visibleGames(): RefereeFeedbackGame[] {
    return this.games.filter((game) => !this.isDismissed(game));
  }

  get dismissedGames(): RefereeFeedbackGame[] {
    return this.games.filter((game) => this.isDismissed(game));
  }

  // Nach der Abgabe (auch über den Einmal-Link) zählt der Vermerk nicht mehr.
  isDismissed(game: RefereeFeedbackGame): boolean {
    return !!game.dismissed_at && !game.done;
  }

  dismiss(game: RefereeFeedbackGame): void {
    if (
      !confirm(this._transloco.translate('refereeFeedback.team.dismissConfirm'))
    ) {
      return;
    }
    this._setDismissal(game, true);
  }

  restore(game: RefereeFeedbackGame): void {
    this._setDismissal(game, false);
  }

  open(game: RefereeFeedbackGame): void {
    this.openKey = this.key(game);
  }

  cancel(): void {
    this.openKey = null;
  }

  submit(game: RefereeFeedbackGame, answers: RefereeFeedbackAnswers): void {
    this.submittingKey = this.key(game);
    this._feedbackService
      .submit({
        game_id: game.game_id,
        team_id: game.team_id,
        ...answers,
      })
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.games = this.games.map((g) =>
            this.key(g) === this.key(game)
              ? { ...g, done: true, submitted_at: res.submitted_at }
              : g
          );
          this.submittingKey = null;
          this.openKey = null;
          this._cdr.markForCheck();
          this._notificationService.success(
            this._transloco.translate(
              'refereeFeedback.notifications.submitSuccess'
            ),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: () => {
          this.submittingKey = null;
          this._cdr.markForCheck();
          this._notificationService.error(
            this._transloco.translate(
              'refereeFeedback.notifications.submitError'
            ),
            {
              autoClose: false,
            }
          );
        },
      });
  }

  saveSetting(setting: RefereeFeedbackTeamSettings): void {
    this.savingTeamId = setting.team_id;
    this._feedbackService
      .updateSettings(setting.team_id, {
        feedback_contact_email: (setting.feedback_contact_email ?? '').trim(),
        feedback_contact_prefer_captain:
          setting.feedback_contact_prefer_captain,
      })
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.settings = this.settings.map((s) =>
            s.team_id === updated.team_id ? updated : s
          );
          this.savingTeamId = null;
          this._cdr.markForCheck();
          this._notificationService.success(
            this._transloco.translate(
              'refereeFeedback.notifications.settingSaved'
            ),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: () => {
          this.savingTeamId = null;
          this._cdr.markForCheck();
        },
      });
  }

  formatDate(iso: string): string {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString(this._locale, {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  formatDateTime(iso: string | null): string {
    if (!iso) {
      return '';
    }

    return new Date(iso).toLocaleString(this._locale, {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private _setDismissal(game: RefereeFeedbackGame, dismissed: boolean): void {
    const key = this.key(game);
    this.dismissingKey = key;
    const request = dismissed
      ? this._feedbackService.dismiss(game.game_id, game.team_id)
      : this._feedbackService.restore(game.game_id, game.team_id);
    request.pipe(takeUntil(this._destroy$)).subscribe({
      next: (res) => {
        this.games = this.games.map((g) =>
          this.key(g) === key ? { ...g, ...res } : g
        );
        this.dismissingKey = null;
        if (this.openKey === key) this.openKey = null;
        this._cdr.markForCheck();
      },
      // Die Meldung zeigt der ErrorInterceptor.
      error: () => {
        this.dismissingKey = null;
        this._cdr.markForCheck();
      },
    });
  }

  private _load(): void {
    this._feedbackService
      .getMyFeedbacks()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (games) => {
          this.games = games;
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this._cdr.markForCheck();
        },
      });
  }

  private _loadSettings(): void {
    this._feedbackService
      .getSettings()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (settings) => {
          this.settings = settings;
          this._cdr.markForCheck();
        },
        // Der ErrorInterceptor meldet den Fehler schon; ohne eigenen Handler
        // würde RxJS ihn zusätzlich als unbehandelt weiterwerfen und daraus in
        // Sentry ein Crash-Issue machen.
        error: () => {
          this._cdr.markForCheck();
        },
      });
  }
}
