import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { Subject, Subscription, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { NotificationService, RefereeService } from '@floorball/core';
import {
  CONFIRMATION_COMMENT_MAX_LENGTH,
  RefereeGameDay,
  RefereeGameDayGame,
  RefereeGameDayOfficial,
} from '@floorball/types';

@Component({
  templateUrl: './referee-game-days.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class RefereeGameDaysComponent implements OnInit, OnDestroy {
  gameDays: RefereeGameDay[] = [];

  // Frist der automatischen Bestätigung aus den Fristen der API, Vorgabe 48.
  get autoConfirmHours(): number {
    return (
      this.gameDays.find((g) => g.auto_confirm_hours)?.auto_confirm_hours ?? 48
    );
  }
  loading = true;
  confirmingId: number | null = null;

  // "Nicht ordnungsgemäß"-Flow: aktuell offener Spieltag + Antworten je Frage.
  rejectingId: number | null = null;
  rejectAnswers: Record<number, boolean | null> = {};
  // Freiwillige Anmerkung zum Einspruch, geht mit der Meldung an die SBK.
  rejectComment = '';
  readonly commentMaxLength = CONFIRMATION_COMMENT_MAX_LENGTH;

  // Einmalige Rückfrage zur Kontaktfreigabe: nur solange das Profil noch nie
  // geantwortet hat (null). Ein Ladefehler des Profils zeigt sie nicht.
  showSharePrompt = false;
  savingShare = false;
  // Eigene Freigabe: Die API liefert fremde Kontaktdaten nur auf
  // Gegenseitigkeit, die Maske erklärt dann, warum sie fehlen. undefined =
  // unbekannt (Profil noch nicht oder nicht ladbar), dann kein Hinweis.
  ownShares: boolean | null | undefined = undefined;

  private _destroy$ = new Subject<void>();
  // Laufender Abruf der Spieltage; ein neuer Abruf verwirft ihn, sonst kann
  // die ältere Antwort (ohne Kontaktdaten) die neuere überschreiben.
  private _loadSub?: Subscription;

  constructor(
    private _refereeService: RefereeService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._load();
    this._loadShareSetting();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  // Direktlink zur (öffentlichen) Spielseite: /:association/:leagueId/spiel/:matchId.
  // Nur wenn der Spieltag Verband-Slug und Liga-ID mitliefert (ältere Payloads
  // ohne diese Felder bleiben ohne Link).
  matchLink(
    gd: RefereeGameDay,
    g: RefereeGameDayGame
  ): (string | number)[] | null {
    if (!gd.game_operation_slug || !gd.league_id) return null;
    return ['/', gd.game_operation_slug, gd.league_id, 'spiel', g.id];
  }

  /** Aktion überhaupt nötig: nur wenn eine Checkliste existiert und noch offen. */
  needsAction(gd: RefereeGameDay): boolean {
    return gd.checklist_required && !gd.my_confirmed_at && !gd.auto_confirmed;
  }

  canConfirm(gd: RefereeGameDay): boolean {
    return this.needsAction(gd) && !this.notYetConfirmable(gd);
  }

  notYetConfirmable(gd: RefereeGameDay): boolean {
    if (!gd.confirmable_from) return false;
    return new Date(gd.confirmable_from).getTime() > Date.now();
  }

  roleKey(official: RefereeGameDayOfficial): string {
    switch (official.role) {
      case 'referee1':
        return 'refereeSelf.gameDays.roleReferee1';
      case 'referee2':
        return 'refereeSelf.gameDays.roleReferee2';
      default:
        return 'refereeSelf.gameDays.roleCoach';
    }
  }

  answerSharePrompt(share: boolean): void {
    this.savingShare = true;
    this._refereeService
      .updateProfile({ share_contact_with_officials: share })
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          this.savingShare = false;
          this.showSharePrompt = false;
          this.ownShares = share;
          this._cdr.markForCheck();
          // Erst jetzt liefert die API die freigegebenen Daten der anderen.
          if (share) this._load();
        },
        error: () => {
          this.savingShare = false;
          this._cdr.markForCheck();
          this._notificationService.error(
            this._transloco.translate(
              'refereeSelf.notifications.shareContactSaveError'
            ),
            { autoClose: false }
          );
        },
      });
  }

  startReject(gd: RefereeGameDay): void {
    this.rejectingId = gd.id;
    this.rejectAnswers = {};
    this.rejectComment = '';
    gd.checklist_items.forEach((i) => (this.rejectAnswers[i.id] = null));
  }

  cancelReject(): void {
    this.rejectingId = null;
    this.rejectAnswers = {};
    this.rejectComment = '';
  }

  setAnswer(itemId: number, value: boolean): void {
    this.rejectAnswers[itemId] = value;
  }

  allAnswered(gd: RefereeGameDay): boolean {
    return gd.checklist_items.every(
      (i) =>
        this.rejectAnswers[i.id] === true || this.rejectAnswers[i.id] === false
    );
  }

  confirmOk(gd: RefereeGameDay): void {
    this._submit(gd, true);
  }

  submitNotOk(gd: RefereeGameDay): void {
    if (!this.allAnswered(gd)) return;
    const answers = gd.checklist_items.map((i) => ({
      item_id: i.id,
      answer: this.rejectAnswers[i.id] as boolean,
    }));
    this._submit(gd, false, answers, this.rejectComment.trim() || null);
  }

  confirmationStatus(gd: RefereeGameDay): string {
    if (gd.my_confirmed_at) {
      return gd.properly_conducted === false ? 'not_ok' : 'confirmed';
    }
    if (gd.auto_confirmed) return 'auto';
    // Vor dem Freischaltzeitpunkt ist die Bestätigung technisch gar nicht
    // möglich – das ist kein „Ausstehend", sondern ein eigener Zustand.
    if (this.notYetConfirmable(gd)) return 'not_yet';
    return 'pending';
  }

  formatDate(iso: string): string {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('de-DE', {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  formatDateTime(iso: string): string {
    return new Date(iso).toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private _submit(
    gd: RefereeGameDay,
    properly: boolean,
    answers?: { item_id: number; answer: boolean }[],
    comment: string | null = null
  ): void {
    this.confirmingId = gd.id;
    this._refereeService
      .confirmGameDay(gd.id, { properly_conducted: properly, answers, comment })
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.gameDays = this.gameDays.map((g) =>
            g.id === gd.id
              ? {
                  ...g,
                  my_confirmed_at: res.confirmed_at,
                  properly_conducted: res.properly_conducted,
                  my_checklist_answers: res.checklist_answers,
                  my_comment: res.comment,
                }
              : g
          );
          this.confirmingId = null;
          this.rejectingId = null;
          this.rejectAnswers = {};
          this.rejectComment = '';
          this._cdr.markForCheck();
          this._notificationService.success(
            this._transloco.translate(
              properly
                ? 'refereeSelf.notifications.gameDayConfirmed'
                : 'refereeSelf.notifications.gameDayReportSaved'
            ),
            { autoClose: true, keepAfterRouteChange: false }
          );
        },
        error: () => {
          this.confirmingId = null;
          this._cdr.markForCheck();
          this._notificationService.error(
            this._transloco.translate(
              'refereeSelf.notifications.gameDaySaveError'
            ),
            {
              autoClose: false,
            }
          );
        },
      });
  }

  private _loadShareSetting(): void {
    this._refereeService
      .getProfile()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (profile) => {
          this.ownShares = profile.share_contact_with_officials ?? null;
          this.showSharePrompt = this.ownShares == null;
          this._cdr.markForCheck();
        },
        // Ohne Profil keine Rückfrage; die Spieltage laden davon unabhängig.
        error: () => {},
      });
  }

  private _load(): void {
    this._loadSub?.unsubscribe();
    this._loadSub = this._refereeService
      .getGameDays()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (days) => {
          this.gameDays = days;
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this._cdr.markForCheck();
        },
      });
  }
}
