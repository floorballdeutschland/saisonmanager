import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewChild,
  ViewEncapsulation,
} from '@angular/core';
import { NgForm } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, forkJoin, takeUntil } from 'rxjs';
import {
  AssociationService,
  ClubService,
  NotificationService,
  RefereeService,
  SessionService,
} from '@floorball/core';
import {
  Club,
  RefereeLicenseLevel,
  RefereeAdmin,
  RefereeQualificationEntry,
  RefereeQualificationType,
  RefereeTag,
  StateAssociation,
} from '@floorball/types';

@Component({
  templateUrl: './referee-edit.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class RefereeEditComponent implements OnInit, OnDestroy {
  referee: Partial<RefereeAdmin> = {};
  /**
   * Eine einmal vergebene Lizenznummer bleibt, wie sie ist — das Feld ist
   * deshalb im Bearbeiten-Modus gesperrt. Nur wenn der Datensatz gar keine
   * trägt (ein Gast, oder ein Gast, dem sie beim Haken abgenommen wurde),
   * muss sie eintragbar bleiben: Sonst gäbe es keinen Weg zurück aus dem
   * Gast-Zustand, weil die Nummer für einen Nicht-Gast Pflicht ist.
   *
   * Beim Laden gesetzt und danach fest: Am `lizenznummer`-Feld selbst
   * ausgewertet, würde sich das Feld beim Tippen der ersten Ziffer sperren.
   */
  licenseNumberLocked = false;
  // Zuletzt im Nummernfeld stehender Wert: die Vorbelegung der Neuanlage oder
  // die Nummer des geladenen Datensatzes. Siehe setGuest().
  private _lizenznummerVorbelegung: number | null = null;
  editMode = false;
  loading = false;
  saving = false;
  userAccountLoading = false;
  userDeleteLoading = false;
  isRestricted = false;
  canDelete = false;
  canMerge = false;
  canCreateUserAccount = false;
  canDeleteUserAccount = false;
  stateAssociations: StateAssociation[] = [];
  clubs: Club[] = [];
  qualificationTypes: RefereeQualificationType[] = [];
  qualifications: RefereeQualificationEntry[] = [];
  availableTypesList: RefereeQualificationType[][] = [];
  licenseLevels: RefereeLicenseLevel[] = [];
  tags: RefereeTag[] = [];
  selectedTagIds: number[] = [];

  @ViewChild(NgForm) form?: NgForm;

  private _destroy$ = new Subject<void>();

  constructor(
    private _refereeService: RefereeService,
    private _associationService: AssociationService,
    private _clubService: ClubService,
    private _sessionService: SessionService,
    private _route: ActivatedRoute,
    private _router: Router,
    private _notificationService: NotificationService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._sessionService.currentUser$
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (user) => {
          this.isRestricted = !!user?.permissions['referee_edit_restricted'];
          this.canDelete = !this.isRestricted;
          this.canMerge = !!user?.permissions['referee_merge'];
          this.canCreateUserAccount =
            !!user?.permissions['referee_can_create_user'];
          this.canDeleteUserAccount =
            !!user?.permissions['referee_can_delete_user'];
          this._cdr.markForCheck();
        },
      });

    this._associationService.stateAssociations$
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          this.stateAssociations = result;
          this._cdr.markForCheck();
        },
      });

    forkJoin([
      this._clubService.getAdminClubAll(),
      this._refereeService.adminGetQualificationTypes(),
      this._refereeService.adminGetLicenseLevels(),
      this._refereeService.adminGetTags(),
    ])
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: ([clubs, types, levels, tags]) => {
          this.clubs = clubs.sort((a, b) => a.name.localeCompare(b.name));
          this.qualificationTypes = types.filter((t) => t.active);
          this.licenseLevels = levels.filter((l) => l.active);
          this.tags = tags;
          this._recomputeAvailableTypes();
          this._cdr.markForCheck();
        },
      });

    const param: string = this._route.snapshot.params['lizenznummer'];
    if (!param) {
      this._refereeService
        .adminGetNextLizenznummer()
        .pipe(takeUntil(this._destroy$))
        .subscribe({
          next: (res) => {
            this._lizenznummerVorbelegung = res.next_lizenznummer;
            // Nur vorbefüllen, wenn der Nutzer noch nichts eingegeben hat
            // (Antwort kann nach manueller Eingabe eintreffen) — und nicht bei
            // einem Gast: Der trägt keine Nummer, und der Haken kann schon
            // gesetzt sein, bevor die Antwort da ist (siehe setGuest).
            if (this.referee.lizenznummer || this.referee.guest) return;
            this.referee = {
              ...this.referee,
              lizenznummer: res.next_lizenznummer,
            };
            this._cdr.markForCheck();
          },
        });
    }
    if (param) {
      this.editMode = true;
      this.loading = true;

      if (param.startsWith('G-')) {
        const id = parseInt(param.slice(2), 10);
        this._refereeService
          .adminGetById(id)
          .pipe(takeUntil(this._destroy$))
          .subscribe({
            next: (r) => this._applyReferee(r),
            error: () => this._handleLoadError(),
          });
      } else {
        const lizenznummer = parseInt(param, 10);
        this._refereeService
          .adminGetAll({ q: param })
          .pipe(takeUntil(this._destroy$))
          .subscribe({
            next: (results) => {
              const match = results.find(
                (r) => r.lizenznummer === lizenznummer
              );
              if (match) {
                this._refereeService
                  .adminGetById(match.id)
                  .pipe(takeUntil(this._destroy$))
                  .subscribe({
                    next: (r) => this._applyReferee(r),
                    error: () => this._handleLoadError(),
                  });
              } else {
                this.loading = false;
                this._cdr.markForCheck();
              }
            },
            error: () => this._handleLoadError(),
          });
      }
    }
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  hasLicenseLevel(name: string): boolean {
    return this.licenseLevels.some((l) => l.name === name);
  }

  /**
   * Auswahl des Feldes „Verein". Ein deaktivierter Verein nimmt keinen
   * Schiedsrichter mehr auf und steht deshalb nicht zur Wahl (fe#318). Der
   * bereits eingetragene Verein bleibt in der Liste: `fb-select-search` liest
   * sein Label aus `items`, ohne ihn stünde das Feld leer, obwohl der Verein am
   * Schiedsrichter hängt. `clubs` bleibt vollständig, `derivedLandesverband`
   * schlägt dort nach.
   *
   * Bei unveränderter Auswahl kommt die bisherige Liste zurück, damit das
   * Suchfeld nicht bei jeder Change-Detection eine neue Referenz sieht (gleiches
   * Muster wie `selectableClubs` im Schiedsrichter-Profil).
   */
  get selectableClubs(): Club[] {
    const next = this.clubs.filter(
      (club) => !club.deactivated || club.id === this.referee.club_id
    );
    const cache = this._selectableClubsCache;
    if (
      next.length !== cache.length ||
      next.some((c, i) => c.id !== cache[i].id)
    ) {
      this._selectableClubsCache = next;
    }
    return this._selectableClubsCache;
  }

  private _selectableClubsCache: Club[] = [];

  get derivedLandesverband(): string {
    if (!this.referee.club_id) return '';
    const club = this.clubs.find((c) => c.id === this.referee.club_id);
    if (!club?.state_association_id) return '';
    const sa = this.stateAssociations.find(
      (s) => s.id === club.state_association_id
    );
    return sa?.name ?? '';
  }

  addQualification(): void {
    const usedTypeIds = new Set(
      this.qualifications.map((q) => q.qualification_type_id)
    );
    const nextType = this.qualificationTypes.find(
      (t) => !usedTypeIds.has(t.id)
    );
    if (!nextType) return;
    this.qualifications = [
      ...this.qualifications,
      { qualification_type_id: nextType.id },
    ];
    this._recomputeAvailableTypes();
  }

  removeQualification(index: number): void {
    this.qualifications = this.qualifications.filter((_, i) => i !== index);
    this._recomputeAvailableTypes();
  }

  onQualificationTypeChange(): void {
    this._recomputeAvailableTypes();
  }

  isTagSelected(id: number): boolean {
    return this.selectedTagIds.includes(id);
  }

  toggleTag(id: number): void {
    this.selectedTagIds = this.isTagSelected(id)
      ? this.selectedTagIds.filter((x) => x !== id)
      : [...this.selectedTagIds, id];
  }

  trackById(_index: number, item: { id: number }): number {
    return item.id;
  }

  /**
   * Ein Gast trägt keine Lizenznummer — er wird als „G-<id>" geführt. Das Feld
   * verschwindet mit dem Haken aus der Maske (`@if (!referee.guest)`),
   * `referee.lizenznummer` blieb aber im Modell stehen und ging in `submit()`
   * über `{ ...this.referee }` mit: Der Gast belegte damit eine Nummer aus dem
   * laufenden Bestand, und weil die automatische Vergabe ihr Maximum unter den
   * Nicht-Gästen suchte, bekam die nächste Neuanlage genau diese Nummer und
   * lief in die Eindeutigkeit (api#646, dort auch der Riegel in der
   * Schnittstelle).
   *
   * Der Wert wird gemerkt und beim Abwählen zurückgelegt: Sonst stünde das
   * wieder eingeblendete Pflichtfeld leer da, obwohl die Maske die Nummer beim
   * Öffnen schon geholt hat bzw. sie aus dem geladenen Datensatz stammt.
   */
  setGuest(guest: boolean): void {
    if (guest) {
      this._lizenznummerVorbelegung =
        this.referee.lizenznummer ?? this._lizenznummerVorbelegung;
    }
    this.referee = {
      ...this.referee,
      guest,
      lizenznummer: guest ? null : this._lizenznummerVorbelegung,
    };
  }

  submit(): void {
    if (!this.referee.vorname || !this.referee.nachname) return;
    if (!this.referee.guest && !this.referee.lizenznummer) {
      this._notificationService.error('Lizenznummer ist ein Pflichtfeld.', {
        autoClose: false,
        keepAfterRouteChange: false,
      });
      return;
    }
    // api#585: Die Gültigkeit einer Zusatzqualifikation ist Pflicht. Das
    // `required` am Datumsfeld allein reicht dafür nicht: Angular setzt
    // `novalidate` auf das Formular, die Browserprüfung hält das Absenden also
    // nicht auf. Ohne diese Abfrage käme statt eines Hinweises der 422 der
    // Schnittstelle zurück, und der landet in der Sammelmeldung „Fehler beim
    // Speichern." ohne zu sagen, welches Feld gemeint ist.
    //
    // Nur für die volle Bearbeitung: Bei `isRestricted` beachtet die
    // Schnittstelle die mitgeschickten Qualifikationen gar nicht, ein
    // Altbestand ohne Datum würde diesen Nutzern sonst das Speichern der
    // Felder sperren, die sie tatsächlich pflegen dürfen.
    if (!this.isRestricted && this.qualifications.some((q) => !q.valid_until)) {
      this._notificationService.error(
        'Bitte für jede Zusatzqualifikation ein Ablaufdatum angeben.',
        { autoClose: false, keepAfterRouteChange: false }
      );
      return;
    }

    this.saving = true;

    const payload: Partial<RefereeAdmin> & {
      qualifications?: RefereeQualificationEntry[];
    } = {
      ...this.referee,
      gueltigkeit: this._fromInputDate(this.referee.gueltigkeit),
      geburtsdatum: this._fromInputDate(this.referee.geburtsdatum),
      qualifications: this.qualifications.map((q) => ({
        ...q,
        valid_until: this._fromInputDate(q.valid_until),
      })),
      tag_ids: this.selectedTagIds,
    };

    const call =
      this.editMode && this.referee.id
        ? this._refereeService.adminUpdate(this.referee.id, payload)
        : this._refereeService.adminCreate(payload);

    call.pipe(takeUntil(this._destroy$)).subscribe({
      next: (saved) => {
        this._notificationService.success(
          this.editMode
            ? 'Schiedsrichter gespeichert.'
            : 'Schiedsrichter angelegt.',
          { autoClose: true, keepAfterRouteChange: true }
        );
        const detailId = saved.guest
          ? saved.lizenznummer_display
          : saved.lizenznummer;
        this._router.navigate(['/', 'verwaltung', 'schiedsrichter', detailId]);
      },
      error: () => {
        this.saving = false;
        this._cdr.markForCheck();
        this._notificationService.error('Fehler beim Speichern.', {
          autoClose: false,
          keepAfterRouteChange: false,
        });
      },
    });
  }

  delete(): void {
    if (!this.referee.id) return;
    if (
      !confirm(
        `Schiedsrichter ${this.referee.vorname} ${this.referee.nachname} wirklich löschen?`
      )
    )
      return;

    this._refereeService
      .adminDelete(this.referee.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          this._notificationService.success('Schiedsrichter gelöscht.', {
            autoClose: true,
            keepAfterRouteChange: true,
          });
          this._router.navigate(['/', 'verwaltung', 'schiedsrichter']);
        },
        // Kein eigener Text: Der ErrorInterceptor zeigt die Meldung der API,
        // und die benennt seit api#744 im Klartext, was den Datensatz
        // festhält (Kursergebnisse, Ansetzungen, zusammengeführte Profile,
        // Feedback). Das feste „Fehler beim Löschen." stünde als zweiter,
        // ebenfalls nicht selbstschließender Toast darüber und sagte weniger
        // als der darunter. Für 5xx und `status === 0` meldet der Interceptor
        // ebenfalls, es geht also kein Fehlschlag still verloren.
        error: () => undefined,
      });
  }

  createUserAccount(): void {
    if (!this.referee.id) return;
    this.userAccountLoading = true;
    this._refereeService
      .adminCreateUserAccount(this.referee.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.referee = {
            ...this.referee,
            user_id: updated.user_id,
            user_name: updated.user_name,
          };
          this.userAccountLoading = false;
          this._cdr.markForCheck();
          if (updated.email_sent === false && updated.email_unclear) {
            // Die Begrüßungsmail kann angekommen sein (api#771). Ein
            // Passwort-Reset machte ihren Link ungültig.
            this._notificationService.warning(
              `Konto „${
                updated.user_name ?? ''
              }" angelegt. Unklar, ob die E-Mail angekommen ist. Bitte erst bei der Person nachfragen, bevor du das Passwort zurücksetzt: Ein neuer Link macht den aus der ersten E-Mail ungültig.`,
              { autoClose: false, keepAfterRouteChange: false }
            );
          } else if (updated.email_sent === false) {
            this._notificationService.error(
              `Konto „${
                updated.user_name ?? ''
              }" angelegt, aber die E-Mail konnte nicht versendet werden. Bitte Passwort manuell zurücksetzen.`,
              { autoClose: false, keepAfterRouteChange: false }
            );
          } else if (updated.duplicate_email) {
            // Mehrfach vergebene Adressen sind ausdrücklich erlaubt: Der Login
            // läuft über den Benutzernamen, dieselbe Person kann Schiri- und
            // Vereinskonto haben. Das Konto steht, die Mail ist raus, es bleibt
            // ein Hinweis. Deshalb Warnung (orange) statt Fehler (rot).
            this._notificationService.warning(
              `Konto „${
                updated.user_name ?? ''
              }" angelegt und E-Mail verschickt. Hinweis: Die E-Mail-Adresse wird bereits von einem anderen Konto genutzt. Das ist zulässig, prüfe aber bitte, ob sie richtig ist.`,
              { autoClose: false, keepAfterRouteChange: false }
            );
          } else {
            this._notificationService.success(
              `Konto „${
                updated.user_name ?? ''
              }" angelegt. Eine E-Mail mit dem Link zum Passwort-Setzen wurde verschickt.`,
              { autoClose: true, keepAfterRouteChange: false }
            );
          }
        },
        error: () => {
          this.userAccountLoading = false;
          this._cdr.markForCheck();
        },
      });
  }

  deleteUserAccount(): void {
    if (!this.referee.id || !this.referee.user_id) return;
    if (
      !confirm(
        `Benutzerkonto „${
          this.referee.user_name ?? ''
        }" wirklich löschen? Der Schiedsrichter kann sich danach nicht mehr anmelden.`
      )
    )
      return;

    this.userDeleteLoading = true;
    this._refereeService
      .adminDeleteUserAccount(this.referee.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.referee = {
            ...this.referee,
            user_id: updated.user_id,
            user_name: updated.user_name,
          };
          this.userDeleteLoading = false;
          this._cdr.markForCheck();
          this._notificationService.success('Benutzerkonto gelöscht.', {
            autoClose: true,
            keepAfterRouteChange: false,
          });
        },
        error: () => {
          this.userDeleteLoading = false;
          this._cdr.markForCheck();
        },
      });
  }

  private _applyReferee(r: RefereeAdmin): void {
    const { qualifications: _q, ...rest } = r;
    this.referee = {
      ...rest,
      gueltigkeit: this._toInputDate(r.gueltigkeit),
      geburtsdatum: this._toInputDate(r.geburtsdatum),
    };
    this.qualifications = (_q ?? []).map((q) => ({
      ...q,
      valid_until: this._toInputDate(q.valid_until),
    }));
    this.selectedTagIds = r.tag_ids ?? (r.tags ?? []).map((t) => t.id);
    this.licenseNumberLocked = !!r.lizenznummer;
    this._lizenznummerVorbelegung = r.lizenznummer ?? null;
    this._recomputeAvailableTypes();
    this.loading = false;
    this._cdr.markForCheck();
  }

  private _recomputeAvailableTypes(): void {
    this.availableTypesList = this.qualifications.map((_, i) => {
      const usedIds = new Set(
        this.qualifications
          .filter((_, j) => j !== i)
          .map((q) => q.qualification_type_id)
      );
      return this.qualificationTypes.filter((t) => !usedIds.has(t.id));
    });
  }

  private _handleLoadError(): void {
    this.loading = false;
    this._cdr.markForCheck();
    this._notificationService.error('Fehler beim Laden des Schiedsrichters.', {
      autoClose: false,
      keepAfterRouteChange: false,
    });
  }

  /** Convert DD.MM.YYYY (API) to YYYY-MM-DD (HTML date input) */
  private _toInputDate(value: string | undefined): string | undefined {
    if (!value) return undefined;
    const parts = value.split('.');
    if (parts.length !== 3) return value;
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }

  /** Convert YYYY-MM-DD (HTML date input) to DD.MM.YYYY (API) */
  private _fromInputDate(value: string | undefined): string | undefined {
    if (!value) return undefined;
    const parts = value.split('-');
    if (parts.length !== 3) return value;
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  }
}
