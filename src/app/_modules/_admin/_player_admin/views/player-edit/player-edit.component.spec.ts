import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ErrorHandler } from '@angular/core';
import { ActivatedRoute, convertToParamMap, ParamMap } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';

import { PlayerEditComponent } from './player-edit.component';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { environment } from 'src/environments/environment';
import { HttpErrorResponse } from '@angular/common/http';
import {
  AssociationService,
  getTranslocoTestingModule,
  NotificationService,
  PlayerService,
  SessionService,
} from '@floorball/core';
import { RouterTestingModule } from '@angular/router/testing';
import { FormsModule } from '@angular/forms';
import { UikitCommonModule } from '@floorball/uikit/common';
import { UikitMatchesModule } from '@floorball/uikit/matches';
import { UikitPlayerModule } from '@floorball/uikit/player';
import { UikitTeamModule } from '@floorball/uikit/team';
import {
  Club,
  GfPairEvent,
  LicenseDocument,
  Player,
  PlayerLicense,
  Season,
  User,
} from '@floorball/models';

describe('PlayerEditComponent', () => {
  let currentUser$: BehaviorSubject<User | null>;
  // Die Reiter lesen `?reiter=` aus der Route. Gewechselt wird in den Specs
  // ueber diesen Strom, wie es ein Link oder das Neuladen der Seite taete.
  let queryParamMap$: BehaviorSubject<ParamMap>;

  /** Reiter oeffnen, als stuende er in der URL. */
  function openTab(
    fixture: ComponentFixture<PlayerEditComponent>,
    id: string
  ): void {
    queryParamMap$.next(convertToParamMap({ reiter: id }));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    currentUser$ = new BehaviorSubject<User | null>(null);
    queryParamMap$ = new BehaviorSubject(convertToParamMap({}));
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule,
        // Die Anlege-Maske rendert die Eingabefelder mit ngModel; ohne
        // FormsModule protokolliert Angular dafür eine unbekannte Bindung.
        FormsModule,
        getTranslocoTestingModule({
          de: {
            playerAdmin: {
              edit: {
                scopeSummaryCompetition:
                  '{{ ageGroup }} {{ fieldSize }} im Spielbetrieb {{ gameOperation }}, davon: {{ groups }}',
                group_liga: 'Ligaspielbetrieb (inkl. Playoffs)',
                group_meisterschaft: 'DM/Endrunde',
                group_pokal: 'Pokal',
                setupSuspension: 'Sperre einrichten',
                suspendLicenseChoice: 'Lizenz, auf die sich die Sperre bezieht',
                suspendNoLicense: 'keine',
                suspendNoLicenseHint: 'Keine Lizenz der laufenden Saison.',
                scopeSummaryAll:
                  'alle Wettbewerbe; zusätzlich sind keine neuen Lizenzanträge möglich',
              },
            },
          },
        }),
        UikitCommonModule,
        UikitPlayerModule,
        UikitTeamModule,
        UikitMatchesModule,
      ],
      declarations: [PlayerEditComponent],
      // Mit playerId in der Route bleibt editMode true, sonst schaltet ngOnInit
      // beim ersten detectChanges auf die Neuanlage um.
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            params: of({ playerId: '7' }),
            queryParamMap: queryParamMap$,
          },
        },
        { provide: SessionService, useValue: { currentUser$ } },
      ],
    }).compileComponents();
  });

  it('should create', () => {
    const fixture = TestBed.createComponent(PlayerEditComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  // api#1062: Freigaben gelten bis zum Saisonwechsel, auch über ihr Datum
  // hinaus. Die API meldet das je Eintrag als `until_season_switch`.
  describe('isAdditionalClubActive', () => {
    function build(clubs: object[]): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.player = { clubs } as unknown as Player;
      return component;
    }

    it('zählt eine Freigabe nach ihrem Datum, solange die Saison läuft', () => {
      const component = build([
        {
          club_id: 5,
          home_club: false,
          valid_until: '2000-07-31T23:59:59.999+02:00',
          until_season_switch: true,
        },
      ]);
      expect(component.isAdditionalClubActive(5)).toBeTrue();
    });

    it('zählt eine abgelaufene Freigabe ohne Saisonbezug nicht', () => {
      const component = build([
        {
          club_id: 5,
          home_club: false,
          valid_until: '2000-07-31T23:59:59.999+02:00',
        },
      ]);
      expect(component.isAdditionalClubActive(5)).toBeFalse();
    });
  });

  // fe#318: Die Karte „Zusatzverein hinzufügen" weist einen Verein zu, die
  // Liste `allClubs` benennt daneben aber auch die bestehenden Zugehörigkeiten.
  // Eingegrenzt wird deshalb nur die Auswahl.
  describe('assignableClubs', () => {
    function build(clubs: Club[]): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.player = { clubs: [] } as unknown as Player;
      component.allClubs = clubs;
      component['_refreshAssignableClubs']();
      return component;
    }

    it('bietet keine deaktivierten Vereine zur Auswahl an', () => {
      const component = build([
        { id: 1, name: 'Aktiv' } as Club,
        { id: 2, name: 'Deaktiviert', deactivated: true } as Club,
      ]);

      expect(component.assignableClubs.map((c) => c.id)).toEqual([1]);
    });

    it('behält den deaktivierten Verein zum Nachschlagen in allClubs', () => {
      const component = build([
        { id: 2, name: 'Deaktiviert', deactivated: true } as Club,
      ]);

      expect(component.getClubNameById(2)).toBe('Deaktiviert');
    });

    // „Erneut freigeben" weist denselben Verein erneut zu, geht dafür aber
    // nicht über `assignableClubs`. Ohne eigene Prüfung bliebe dieser Weg offen.
    it('erkennt den deaktivierten Verein für „Erneut freigeben"', () => {
      const component = build([
        { id: 1, name: 'Aktiv' } as Club,
        { id: 2, name: 'Deaktiviert', deactivated: true } as Club,
      ]);

      expect(component.isClubDeactivated(2)).toBe(true);
      expect(component.isClubDeactivated(1)).toBe(false);
      expect(component.isClubDeactivated(99)).toBe(false);
    });
  });

  describe('licenseSeasonGroups', () => {
    function license(id: string, seasonId?: number | string): PlayerLicense {
      return {
        id,
        team_id: 1,
        history: [],
        season_id: seasonId,
        league_class_id: '',
        requested_at: '',
      } as PlayerLicense;
    }

    function build(): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.seasons = [
        { id: 17, name: '2025/2026', current: false },
        { id: 18, name: '2026/2027', current: true },
        { id: 16, name: '2024/2025', current: false },
      ] as Season[];
      component.currentSeasonId = 18;
      return component;
    }

    it('groups by season, current first then descending, no-season last', () => {
      const component = build();
      component.player = {
        licenses: [
          license('a', 17),
          license('b', 18),
          license('c', undefined),
          license('d', 16),
        ],
      } as Player;

      const groups = component.licenseSeasonGroups();

      expect(groups.map((g) => g.seasonId)).toEqual([
        '18',
        '17',
        '16',
        undefined,
      ]);
      expect(groups[0].current).toBe(true);
      expect(groups[0].name).toBe('2026/2027');
      expect(groups[3].name).toBe('');
    });

    it('collects multiple licenses of the same season into one group', () => {
      const component = build();
      component.player = {
        licenses: [license('a', 18), license('b', 18)],
      } as Player;

      const groups = component.licenseSeasonGroups();

      expect(groups.length).toBe(1);
      expect(groups[0].licenses.map((l) => l.id)).toEqual(['a', 'b']);
    });

    it('marks only current-season licenses as editable', () => {
      const component = build();

      expect(component.isCurrentSeasonLicense(license('a', 18))).toBe(true);
      expect(component.isCurrentSeasonLicense(license('b', 17))).toBe(false);
      expect(component.isCurrentSeasonLicense(license('c', undefined))).toBe(
        false
      );
    });
  });

  // Der Verweis auf die Transferanträge ersetzt einen direkten Wechsel am
  // Profil und darf nur bei den Rollen auftauchen, die dort auch die
  // Direktzuweisung auslösen dürfen.
  // Der Lizenzverlauf rendert Zeitstempel aus einem JSONB-Feld, in dem auch
  // Bestand liegt, den die DatePipe nicht lesen kann. Sie würde dafür NG02100
  // werfen und aus einer Pipe heraus die Change Detection beenden, also die
  // ganze Maske mitnehmen (Sentry SAISONMANAGER-3B).
  //
  // Der Test rendert bewusst über das echte UikitCommonModule statt die Pipe
  // direkt zu bauen: Nur so hängt er an der Registrierung UND am
  // DatePipe-Provider, den SafeDatePipe injiziert. Ohne ihn stirbt die Maske in
  // Produktion mit NullInjectorError, während ein Pipe-Unittest grün bliebe.
  describe('Lizenzverlauf mit unlesbarem Zeitstempel', () => {
    // Der Verlauf steht im Reiter Lizenzen, eingeklappt; der Inhalt eines
    // zugeklappten Bereichs ist trotzdem im DOM.
    beforeEach(() =>
      queryParamMap$.next(convertToParamMap({ reiter: 'lizenzen' }))
    );

    function renderMitVerlauf(
      createdAt: string
    ): ComponentFixture<PlayerEditComponent> {
      currentUser$.next({ permissions: {} } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.seasons = [
        { id: 18, name: '2026/2027', current: true },
      ] as Season[];
      fixture.componentInstance.currentSeasonId = 18;
      fixture.componentInstance.player = {
        id: 7,
        licenses: [
          {
            id: 'a',
            team_id: 1,
            season_id: 18,
            league_class_id: '',
            requested_at: '',
            history: [
              {
                created_at: createdAt,
                license_status: 'beantragt',
                created_by_name: 'Testkonto',
              },
            ],
          } as unknown as PlayerLicense,
        ],
      } as Player;
      fixture.detectChanges(false);
      return fixture;
    }

    it('rendert die Maske, statt an der DatePipe zu scheitern', () => {
      const fixture = renderMitVerlauf('unbekannt');

      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('unbekannt');
      expect(text).toContain('beantragt');
    });

    it('zeigt einen unsortierten Verlauf in zeitlicher Reihenfolge', () => {
      currentUser$.next({ permissions: {} } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.seasons = [
        { id: 18, name: '2026/2027', current: true },
      ] as Season[];
      fixture.componentInstance.currentSeasonId = 18;
      fixture.componentInstance.player = {
        id: 7,
        licenses: [
          {
            id: 'a',
            team_id: 1,
            season_id: 18,
            league_class_id: '',
            requested_at: '',
            history: [
              {
                created_at: '2026-09-01T10:00:00Z',
                license_status: 'geloescht',
                created_by_name: 'Testkonto',
              },
              {
                created_at: '2026-08-01T10:00:00Z',
                license_status: 'erteilt',
                created_by_name: 'Testkonto',
              },
            ],
          } as unknown as PlayerLicense,
        ],
      } as Player;
      fixture.detectChanges(false);

      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('erteilt');
      expect(text).toContain('geloescht');
      expect(text.indexOf('erteilt')).toBeLessThan(text.indexOf('geloescht'));
    });

    it('formatiert einen lesbaren Zeitstempel weiterhin', () => {
      const fixture = renderMitVerlauf('2026-08-24T19:16:15Z');

      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('24.08.2026');
    });
  });

  // Staging-Test GF-Paket (28.12.2026): Anzeige im Reiter Lizenzen.
  describe('Erst-/Zweitlizenz im Profil (Staging-Funde)', () => {
    beforeEach(() =>
      queryParamMap$.next(convertToParamMap({ reiter: 'lizenzen' }))
    );

    function render(
      licenses: Partial<PlayerLicense>[],
      permissions: Record<string, boolean> = { player_set_gf_role: true }
    ): HTMLElement {
      currentUser$.next({ permissions } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.seasons = [
        { id: 18, name: '2026/2027', current: true },
      ] as Season[];
      fixture.componentInstance.currentSeasonId = 18;
      fixture.componentInstance.player = {
        id: 7,
        licenses: licenses.map((l) => ({
          team_id: 1,
          season_id: 18,
          league_class_id: '',
          requested_at: '',
          history: [{ license_status_id: 1, created_at: '2026-09-01' }],
          league: { field_size: 'GF', age_group: 'Herren', female: false },
          ...l,
        })),
      } as Player;
      fixture.detectChanges(false);
      return fixture.nativeElement as HTMLElement;
    }

    const flags = {
      gf_league_competition: true,
      gf_role_required: false,
      gf_role_allowed: true,
    };

    it('nennt den Grund der Tauschsperre und blendet das Datumsfeld aus', () => {
      const el = render([
        {
          id: 'a',
          gf_role: 'erstlizenz',
          gf_role_editable: true,
          gf: {
            ...flags,
            gf_pair_id: 3,
            gf_may_swap: false,
            gf_swap_form_required: true,
            gf_swap_blocked_reason: 'Tauschfrist abgelaufen.',
          },
        },
      ]);
      expect(
        el.querySelector('[data-testid="gf-swap-blocked-reason"]')?.textContent
      ).toContain('Tauschfrist abgelaufen.');
      expect(el.querySelector('[data-testid="gf-swap-form-date"]')).toBeNull();
    });

    it('zeigt das Datumsfeld, wenn getauscht werden darf', () => {
      const el = render([
        {
          id: 'a',
          gf_role: 'erstlizenz',
          gf_role_editable: true,
          gf: { ...flags, gf_pair_id: 3, gf_may_swap: true },
        },
      ]);
      expect(
        el.querySelector('[data-testid="gf-swap-form-date"]')
      ).toBeTruthy();
      expect(
        el.querySelector('[data-testid="gf-swap-blocked-reason"]')
      ).toBeNull();
    });

    // Nachtest-Fund 37: Ohne Tauschantrag im SM tauscht die zuständige SBK.
    it('nennt den Tausch in der Zuständigkeit nur, wenn der Tauschantrag aus ist', () => {
      const license = (enabled: boolean) => ({
        id: 'a',
        gf_role: 'erstlizenz' as const,
        gf_role_editable: true,
        gf: {
          ...flags,
          gf_pair_id: 3,
          gf_may_swap: true,
          gf_authority: 'FD',
          gf_authority_reason: 'höhere Ligaklasse',
          gf_requests_enabled: enabled,
        },
      });
      expect(render([license(false)]).textContent).toContain(
        'playerAdmin.edit.gfRoleAuthoritySwap'
      );
      const on = render([license(true)]).textContent ?? '';
      expect(on).toContain('playerAdmin.edit.gfRoleAuthority');
      expect(on).not.toContain('gfRoleAuthoritySwap');
    });

    it('zeigt die Korrektur im Erst-/Zweitlizenz-Kasten, auch ohne Zuordnungsrecht', () => {
      const el = render(
        [
          {
            id: 'a',
            gf_role: 'erstlizenz',
            gf_role_editable: false,
            gf: {
              ...flags,
              gf_correction: { allowed: true, message: 'Korrektur möglich.' },
            },
          },
        ],
        { player_set_gf_role: true }
      );
      const box = el.querySelector('[data-testid="gf-role-box"]');
      expect(box).toBeTruthy();
      expect(box?.querySelector('[data-testid="gf-correction"]')).toBeTruthy();
      expect(el.querySelectorAll('[data-testid="gf-correction"]').length).toBe(
        1
      );
    });

    it('nennt im Verlauf kostenfrei, kostenpflichtig und den gestrichenen Express', () => {
      const el = render([
        {
          id: 'a',
          history: [
            {
              license_status_id: 3,
              license_status: 'abgelehnt',
              created_at: new Date('2026-09-01'),
              created_by: 1,
              free_rejection: true,
            },
          ],
        },
        {
          id: 'b',
          history: [
            {
              license_status_id: 8,
              license_status: 'zurückgezogen',
              created_at: new Date('2026-09-02'),
              created_by: 1,
            },
          ],
        },
        {
          id: 'c',
          history: [
            {
              license_status_id: 1,
              license_status: 'erteilt',
              created_at: new Date('2026-09-03'),
              created_by: 1,
              express_waived: true,
            },
          ],
        },
      ]);
      const costs = Array.from(
        el.querySelectorAll('[data-testid="history-cost"]')
      ).map((n) => n.textContent?.trim());
      expect(costs).toEqual([
        '(playerAdmin.edit.historyFree)',
        '(playerAdmin.edit.historyCharged)',
      ]);
      expect(
        el.querySelector('[data-testid="history-express-waived"]')
      ).toBeTruthy();
    });

    it('zeigt einen Tausch per Antrag mit den SBKs statt des Spielbetriebs', () => {
      const el = render([
        {
          id: 'a',
          gf_role: 'erstlizenz',
          gf: {
            ...flags,
            gf_pair_role: 'erstlizenz',
            gf_events: [
              {
                entry_id: 'e1',
                kind: 'swap',
                at: '2026-12-20T10:00:00Z',
                via_request: true,
                request_game_operations: ['SBK Nord', 'SBK Süd'],
              },
            ],
          },
        },
      ]);
      const text =
        el.querySelector('[data-testid="gf-events"]')?.textContent ?? '';
      expect(text).toContain('playerAdmin.edit.gfEventViaRequest');
      expect(text).toContain('(SBK Nord, SBK Süd)');
    });

    it('nimmt die beantragte Rolle aus den Kennzeichen der Lizenz', () => {
      currentUser$.next({ permissions: {} } as unknown as User);
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      const license = {
        id: 'a',
        gf: {
          ...flags,
          gf_requested_role: 'erstlizenz',
          gf_request: { requested_role: 'zweitlizenz' },
        },
      } as unknown as PlayerLicense;
      expect(component.gfRequestedRole(license)).toBe('erstlizenz');
      expect(
        component.gfRequestedRole({
          ...license,
          gf: { ...license.gf!, gf_requested_role: undefined },
        })
      ).toBe('zweitlizenz');
      const el = render([
        {
          id: 'a',
          gf: {
            ...flags,
            gf_requested_role: 'erstlizenz',
            gf_request: {
              id: 1,
              kind: 'second_license',
              status: 'approved',
              status_label: 'erteilt',
              requested_role: 'zweitlizenz',
              consents: [],
            },
          },
        },
      ]);
      expect(el.querySelector('[data-testid="gf-request"]')).toBeTruthy();
    });

    it('nennt in einer kostenfreien Liga nichts kostenpflichtig', () => {
      const el = render([
        {
          id: 'a',
          licenses_free: true,
          history: [
            {
              license_status_id: 8,
              license_status: 'zurückgezogen',
              created_at: new Date('2026-09-02'),
              created_by: 1,
            },
            {
              license_status_id: 3,
              license_status: 'abgelehnt',
              created_at: new Date('2026-09-03'),
              created_by: 1,
              free_rejection: true,
            },
          ],
        },
      ]);
      const costs = Array.from(
        el.querySelectorAll('[data-testid="history-cost"]')
      ).map((n) => n.textContent?.trim());
      expect(costs).toEqual(['(playerAdmin.edit.historyFree)']);
    });

    it('zeigt „Tausch per Antrag“ nur bei einem Tausch', () => {
      const el = render([
        {
          id: 'a',
          gf_role: 'erstlizenz',
          gf: {
            ...flags,
            gf_pair_role: 'erstlizenz',
            gf_events: [
              {
                entry_id: 'e2',
                kind: 'assign',
                at: '2026-12-20T10:00:00Z',
                via_request: true,
                game_operation: 'SBK West',
              },
            ],
          },
        },
      ]);
      const text =
        el.querySelector('[data-testid="gf-events"]')?.textContent ?? '';
      expect(text).not.toContain('playerAdmin.edit.gfEventViaRequest');
      expect(text).toContain('playerAdmin.edit.gfEvent.assign');
      expect(text).toContain('(SBK West)');
    });

    it('zeigt die Ausnahme mit Grund und Datum an der Lizenz', () => {
      const el = render([
        {
          id: 'a',
          gf_exception: {
            reason: 'Ausnahme nach Beschluss',
            created_at: '2026-12-01T10:00:00+01:00',
          },
        },
      ]);
      const text =
        el.querySelector('[data-testid="gf-exception"]')?.textContent ?? '';
      expect(text).toContain('Ausnahme nach Beschluss');
      expect(text).toContain('01.12.2026');
    });
  });

  // 292 Profile aus dem Altdaten-Import tragen kein Geburtsdatum, 161 davon sind
  // aktiv und rund 40 hängen an echten Vereinen, sind für den Vereinsmanager also
  // über die Spielerliste erreichbar. `errorMsg` griff mit `player.birthdate.length`
  // ungeschützt darauf zu, und weil das Template `error(player)` in der Change
  // Detection auswertet, zerlegte der TypeError die ganze Maske statt nur die
  // Meldung. Gemeldet über Spieler 13271 (Sentry SAISONMANAGER-41).
  describe('Profil ohne Geburtsdatum', () => {
    function renderMitGeburtsdatum(
      birthdate: string | null
    ): ComponentFixture<PlayerEditComponent> {
      // `update_player` ist nötig, damit das Template den Block mit
      // `@if (error(player))` überhaupt rendert, und genau dort schlug der
      // TypeError zu. Mit leeren permissions bleibt die Maske lesend und der
      // Test wäre eine Scheinabsicherung.
      currentUser$.next({
        permissions: { update_player: true },
      } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.player = {
        id: 13271,
        first_name: 'Alexandra',
        last_name: 'Zadilska',
        birthdate,
        nation_id: 99,
        licenses: [],
      } as unknown as Player;
      fixture.detectChanges(false);
      return fixture;
    }

    it('rendert die Maske, statt am fehlenden Geburtsdatum zu scheitern', () => {
      const fixture = renderMitGeburtsdatum(null);

      // Der Name steckt im value der Eingabefelder, nicht im Textinhalt; die
      // Spieler-ID und die Beanstandung beweisen, dass die Maske samt dem
      // Block mit `error(player)` durchgelaufen ist.
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('13271');
      expect(text).toContain('playerAdmin.notifications.errBirthdate');
    });

    it('meldet das fehlende Geburtsdatum als Grund', () => {
      const komponente = renderMitGeburtsdatum(null).componentInstance;
      const spieler = komponente.player as Player;

      expect(komponente.error(spieler)).toBeTrue();
      // Ohne hinterlegte Scope-Übersetzungen gibt Transloco im Test den
      // Schlüssel zurück; geprüft wird hier die Verzweigung, nicht der Text.
      expect(komponente.errorMsg(spieler)).toEqual([
        'playerAdmin.notifications.errBirthdate',
      ]);
    });

    it('beanstandet ein vorhandenes Geburtsdatum nicht', () => {
      const komponente = renderMitGeburtsdatum('2000-09-25').componentInstance;
      const spieler = komponente.player as Player;

      expect(komponente.error(spieler)).toBeFalse();
      expect(komponente.errorMsg(spieler)).toEqual([]);
    });

    it('beanstandet auch leere Namen und fehlende Nationalität', () => {
      const komponente = renderMitGeburtsdatum(null).componentInstance;
      const spieler = {
        id: 0,
        first_name: '',
        last_name: null,
        birthdate: null,
        nation_id: null,
        licenses: [],
      } as unknown as Player;

      expect(komponente.errorMsg(spieler)).toEqual([
        'playerAdmin.notifications.errFirstName',
        'playerAdmin.notifications.errLastName',
        'playerAdmin.notifications.errBirthdate',
        'playerAdmin.notifications.errNationality',
      ]);
    });
  });

  // Zuständig für die Erst-/Zweitlizenz-Zuordnung ist der Verband der Liga, an
  // der die Lizenz hängt. Das Profil zeigt alle Lizenzen der Person, auch die
  // aus fremden Spielbetrieben, und `player_set_gf_role` allein unterscheidet
  // sie nicht: Der permissions-Hash kennt keine Spielbetriebe. Die Knöpfe
  // standen daher an jeder GF-Erwachsenenlizenz, und auf einer fremden wies die
  // API mit 403 ab. api#555 liefert die Zuständigkeit je Lizenz mit.
  describe('Erst-/Zweitlizenz-Zuordnung', () => {
    function gfLicense(
      id: string,
      gfRoleEditable?: boolean,
      gfRole?: 'erstlizenz' | 'zweitlizenz'
    ): PlayerLicense {
      return {
        id,
        team_id: 1,
        season_id: 18,
        league_class_id: '',
        requested_at: '',
        history: [{ license_status_id: 2 }],
        league: { field_size: 'GF', age_group: 'Herren', female: false },
        gf_role: gfRole,
        gf_role_editable: gfRoleEditable,
      } as unknown as PlayerLicense;
    }

    function build(licenses: PlayerLicense[]): PlayerEditComponent {
      currentUser$.next({
        permissions: { player_set_gf_role: true },
      } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.player = { id: 7, licenses } as Player;
      fixture.detectChanges(false);
      return fixture.componentInstance;
    }

    function buildAs(
      permissions: Record<string, boolean>,
      licenses: PlayerLicense[]
    ): PlayerEditComponent {
      currentUser$.next({ permissions } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.player = { id: 7, licenses } as Player;
      fixture.detectChanges(false);
      return fixture.componentInstance;
    }

    // api#891: Lösen und neu vergeben nur als Admin, Tausch nach API-Auskunft.
    it('bietet das Lösen der Zuordnung nur dem Admin an', () => {
      const own = gfLicense('eigen', true, 'erstlizenz');
      const sbk = buildAs({ player_set_gf_role: true }, [own]);
      expect(sbk.gfRoleReleasable(own)).toBe(false);

      const admin = buildAs({ player_set_gf_role: true, admin: true }, [own]);
      expect(admin.gfRoleReleasable(own)).toBe(true);
    });

    it('sperrt den Tausch, wenn die API ihn in der Kombination nicht zulässt', () => {
      const own = {
        ...gfLicense('eigen', true, 'erstlizenz'),
        gf: {
          gf_league_competition: true,
          gf_role_required: false,
          gf_role_allowed: true,
          gf_pair_id: 3,
          gf_may_swap: false,
          gf_swap_count: 1,
        },
      } as PlayerLicense;
      const component = build([own]);

      expect(component.gfSwapBlocked(own)).toBe(true);
      expect(component.gfSwapCount(own)).toBe(1);
    });

    // api#1062 Teil B: Tausch durch die SBK nur mit Eingangsdatum des Formulars.
    it('belegt das Eingangsdatum mit heute vor, verlangt es und schickt es mit', () => {
      const own = {
        ...gfLicense('eigen', true, 'zweitlizenz'),
        gf: {
          gf_league_competition: true,
          gf_role_required: false,
          gf_role_allowed: true,
          gf_pair_id: 3,
          gf_may_swap: true,
          gf_swap_form_required: true,
        },
      } as PlayerLicense;
      const component = build([own]);
      const service = TestBed.inject(PlayerService);
      const spy = spyOn(service, 'setGfLicenseRole').and.returnValue(
        of({ success: true })
      );
      spyOn(component, 'getPlayer');

      expect(component.gfSwapFormDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      component.gfSwapFormDate = '';
      expect(component.gfSwapBlocked(own)).toBe(true);
      component.gfSwapFormDate = '2027-02-20';
      expect(component.gfSwapBlocked(own)).toBe(false);
      component.setGfRole(own, 'erstlizenz');
      expect(spy).toHaveBeenCalledWith(7, own.id, 'erstlizenz', '2027-02-20');
    });

    // api#1061: Korrektur stellt auf die andere Rolle, Begründung Pflicht.
    it('korrigiert auf die andere Rolle und schickt die Begründung mit', () => {
      const own = {
        ...gfLicense('eigen', true, 'zweitlizenz'),
        gf: {
          gf_league_competition: true,
          gf_role_required: false,
          gf_role_allowed: true,
          gf_pair_id: 3,
          gf_pair_role: 'zweitlizenz',
          gf_correction: { allowed: true, message: 'Korrektur möglich bis …' },
        },
      } as PlayerLicense;
      const component = build([own]);
      const service = TestBed.inject(PlayerService);
      const spy = spyOn(service, 'correctGfLicenseRole').and.returnValue(
        of({ success: true })
      );
      spyOn(component, 'getPlayer');

      expect(component.gfCorrectionTarget(own)).toBe('erstlizenz');
      component.openGfCorrection(own);
      component.gfCorrectionReason = '   ';
      component.submitGfCorrection(own);
      expect(spy).not.toHaveBeenCalled();

      component.gfCorrectionReason = 'bei der Erteilung vertauscht';
      component.submitGfCorrection(own);
      expect(spy).toHaveBeenCalledWith(
        7,
        'eigen',
        'erstlizenz',
        'bei der Erteilung vertauscht'
      );
      expect(component.gfCorrectionLicenseId).toBeNull();
    });

    it('zeigt den Verlauf an der Erstlizenz und das Kennzeichnen nur dem Admin', () => {
      const swap = { entry_id: 'e1', kind: 'swap' } as GfPairEvent;
      const marked = {
        entry_id: 'e2',
        kind: 'swap',
        reclassified_as: 'correction',
      } as GfPairEvent;
      const erst = {
        ...gfLicense('erst', true, 'erstlizenz'),
        gf: {
          gf_league_competition: true,
          gf_role_required: false,
          gf_role_allowed: true,
          gf_pair_role: 'erstlizenz',
          gf_events: [swap, marked],
        },
      } as PlayerLicense;
      const zweit = {
        ...gfLicense('zweit', true, 'zweitlizenz'),
        gf: { ...erst.gf!, gf_pair_role: 'zweitlizenz' },
      } as PlayerLicense;

      const sbk = buildAs({ player_set_gf_role: true }, [erst, zweit]);
      expect(sbk.showGfEvents(erst)).toBe(true);
      expect(sbk.showGfEvents(zweit)).toBe(false);
      expect(sbk.canReclassifyGfEvent(swap)).toBe(false);

      const admin = buildAs({ admin: true }, [erst, zweit]);
      expect(admin.canReclassifyGfEvent(swap)).toBe(true);
      expect(admin.canReclassifyGfEvent(marked)).toBe(false);
    });

    it('zeigt an einer Kopie die Rolle der Quelle und bietet keine Zuordnung an', () => {
      const source = gfLicense('quelle', true, 'zweitlizenz');
      const copy = {
        ...gfLicense('kopie', true),
        copied_from_license_id: 'quelle',
      } as PlayerLicense;
      const component = build([source, copy]);

      expect(component.isLicenseCopy(copy)).toBe(true);
      expect(component.displayGfRole(copy)).toBe('zweitlizenz');
      expect(component.gfRoleEditable(copy)).toBe(false);
    });

    it('bietet die Zuordnung im eigenen Spielbetrieb an', () => {
      const own = gfLicense('eigen', true);
      const component = build([own, gfLicense('partner', true)]);

      expect(component.gfRoleEditable(own)).toBe(true);
    });

    it('bietet sie für eine Lizenz eines fremden Spielbetriebs nicht an', () => {
      // Zuordnung gesetzt und Partnerlizenz vorhanden: Ohne die Auskunft der API
      // wären damit beide übrigen Bedingungen erfüllt und die Knöpfe da.
      const foreign = gfLicense('fremd', false, 'erstlizenz');
      const component = build([foreign, gfLicense('partner', true)]);

      expect(component.gfRoleEditable(foreign)).toBe(false);
    });

    // Abwärtskompatibilität: Eine API vor api#555 liefert das Feld nicht. Würde
    // ein fehlender Wert sperren, wäre die Zuordnung im ganzen Bestand weg.
    it('bleibt beim alten Verhalten, wenn die API das Feld nicht liefert', () => {
      const legacy = gfLicense('ohne-feld', undefined, 'erstlizenz');
      const component = build([legacy]);

      expect(component.gfRoleEditable(legacy)).toBe(true);
    });

    // #480: Nach einem Spieler-Merge steht die History unsortiert. Das letzte
    // Array-Element ist dann nicht der aktuelle Status.
    it('zählt eine gelöschte Lizenz nicht als Partner, auch wenn ein älterer aktiver Eintrag hinten steht', () => {
      const own = gfLicense('eigen', true);
      const deleted = {
        ...gfLicense('geloescht', true),
        history: [
          { license_status_id: 8, created_at: '2026-09-01T10:00:00.000+00:00' },
          { license_status_id: 1, created_at: '2026-08-01T10:00:00.000+00:00' },
        ],
      } as unknown as PlayerLicense;
      const component = build([own, deleted]);

      expect(component.isActiveLicense(deleted)).toBe(false);
      expect(component.gfPartnerLicenses(own)).toEqual([]);
      expect(component.gfRoleEditable(own)).toBe(false);
    });

    it('erkennt eine aktive Lizenz, auch wenn ein älterer gelöschter Eintrag hinten steht', () => {
      const own = gfLicense('eigen', true);
      const active = {
        ...gfLicense('aktiv', true),
        history: [
          { license_status_id: 1, created_at: '2026-09-01T10:00:00.000+00:00' },
          { license_status_id: 8, created_at: '2026-08-01T10:00:00.000+00:00' },
        ],
      } as unknown as PlayerLicense;
      const component = build([own, active]);

      expect(component.isActiveLicense(active)).toBe(true);
      expect(component.gfPartnerLicenses(own)).toEqual([active]);
    });
  });

  describe('Verweis auf die Transferanträge', () => {
    beforeEach(() =>
      queryParamMap$.next(convertToParamMap({ reiter: 'freigaben' }))
    );

    // Die Berechtigung muss vor dem ersten Rendern stehen: die Komponente liest
    // sie in ngOnInit aus currentUser$, ein spaeteres Setzen des Feldes laeuft
    // nicht mehr in die Bindings (Angular 22, dirty-getrackte Views).
    function render(
      permissions: Record<string, boolean>
    ): ComponentFixture<PlayerEditComponent> {
      currentUser$.next({ permissions } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.player = { id: 7 } as Player;
      // Ohne checkNoChanges: die Saison-Abos liefern ihren Wert erst im selben
      // Durchlauf nach, das ist hier nicht der Prüflingsteil.
      fixture.detectChanges(false);
      return fixture;
    }

    function link(
      fixture: ComponentFixture<PlayerEditComponent>
    ): Element | null {
      return fixture.nativeElement.querySelector(
        'a[href="/verwaltung/transfer-anfragen"]'
      );
    }

    it('links to the transfer requests for SBK and admin', () => {
      expect(link(render({ menu_item_transfer_requests_sbk: true }))).not.toBe(
        null
      );
    });

    it('hides the link for club and team managers', () => {
      expect(link(render({ menu_item_player_admin: true }))).toBe(null);
    });
  });

  // Anlegen darf nur der Vereinsmanager des Vereins, Admin und SBK überall
  // (api: Club#user_permissions, :create_player). Ein Teammanager erreicht die
  // Maske über die Route, bekommt aber keine Eingabefelder, sondern den Grund.
  describe('Neuanlage', () => {
    function render(
      user: Partial<User>,
      params: Record<string, string> = { clubId: '113' }
    ): ComponentFixture<PlayerEditComponent> {
      TestBed.overrideProvider(ActivatedRoute, {
        useValue: { params: of(params), queryParamMap: queryParamMap$ },
      });
      currentUser$.next(user as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.detectChanges(false);
      return fixture;
    }

    function hint(
      fixture: ComponentFixture<PlayerEditComponent>
    ): Element | null {
      return fixture.nativeElement.querySelector(
        '[data-testid="create-not-allowed"]'
      );
    }

    it('lässt den Vereinsmanager des Vereins anlegen', () => {
      const fixture = render({
        club_ids: [113],
        permissions: { create_player: true },
      } as Partial<User>);

      expect(fixture.componentInstance.createNotAllowed).toBe(false);
      expect(fixture.componentInstance.can('player_create_update')).toBe(true);
      expect(hint(fixture)).toBe(null);
    });

    // Ein reiner Teammanager hat kein club_ids: permission_hash[:vm] ist leer,
    // `club_ids` kommt als null. Die übrigen Rechte sind die echten, denn genau
    // an ihnen hing der Fehler: `update_player_email` gilt auch für den TM, und
    // solange `create_player` in der Anlage true war, blieb der zweite
    // E-Mail-Zweig der Maske unerreichbar.
    it('nennt dem Teammanager den Grund statt eines Formulars', () => {
      const fixture = render({
        permissions: {
          create_player: true,
          update_player_email: true,
          player_deactivate: false,
        },
      } as Partial<User>);

      expect(fixture.componentInstance.createNotAllowed).toBe(true);
      expect(fixture.componentInstance.can('player_create_update')).toBe(false);
      expect(hint(fixture)).not.toBe(null);
    });

    // Regression: Mit `can('player_create_update') === false` erschien in der
    // Anlage der eigene Knopf „E-Mail speichern" samt Eingabefeld. Er kann
    // nicht tragen -- `saveEmail()` braucht eine Spieler-id, die es erst nach
    // dem Speichern gibt -- und kehrte ohne Meldung zurück.
    it('bietet dem Teammanager in der Anlage kein E-Mail-Feld an', () => {
      const fixture = render({
        permissions: { create_player: true, update_player_email: true },
      } as Partial<User>);

      expect(fixture.componentInstance.canEnterEmail).toBe(false);
      expect(fixture.componentInstance.canSaveEmailOnly).toBe(false);
      expect(fixture.nativeElement.querySelector('input#email')).toBe(null);
    });

    // Gegenprobe: Am bestehenden Profil bleibt genau dieser Weg dem
    // Vereins-/Teammanager erhalten (update_player_email).
    it('behaelt das E-Mail-Feld im Bearbeiten-Modus', () => {
      const fixture = render(
        { permissions: { update_player_email: true } } as Partial<User>,
        { clubId: '113', playerId: '7' }
      );
      fixture.componentInstance.player = { id: 7 } as Player;
      fixture.detectChanges(false);

      expect(fixture.componentInstance.canEnterEmail).toBe(true);
      expect(fixture.componentInstance.canSaveEmailOnly).toBe(true);
    });

    it('lässt den Teammanager auch in einem fremden Verein nicht anlegen', () => {
      const fixture = render({
        club_ids: [114],
        permissions: { create_player: true },
      } as Partial<User>);

      expect(fixture.componentInstance.createNotAllowed).toBe(true);
    });

    // Admin und SBK haben kein club_ids, das führt nur VM-Vereine. `update_player`
    // ist dabei eine unscoped Näherung für „Verbandsrolle": Eine Landes-SBK
    // bekommt hier auch für einen Verein eines fremden Spielbetriebs ein
    // Formular, dessen Speichern die API ablehnt. Für einen einzelnen fremden
    // Verein hat diese Maske keine bessere Quelle; die Vereinssicht hat eine.
    it('lässt Admin und SBK das Formular ausfüllen', () => {
      const fixture = render({
        permissions: { create_player: true, update_player: true },
      } as Partial<User>);

      expect(fixture.componentInstance.createNotAllowed).toBe(false);
      expect(hint(fixture)).toBe(null);
    });

    // Die Grenze gilt nur der Anlage: Ein bestehendes Profil öffnet der
    // Teammanager weiter, das Speichern hängt dort an :update_player.
    it('greift im Bearbeiten-Modus nicht', () => {
      const fixture = render({ permissions: {} } as Partial<User>, {
        clubId: '113',
        playerId: '7',
      });

      expect(fixture.componentInstance.createNotAllowed).toBe(false);
      expect(hint(fixture)).toBe(null);
    });

    // Der Verein kann das Anlegen seinen Teammanager*innen freigeben. Die
    // Rollenliste im Browser sieht davon nichts: `club_ids` führt nur
    // VM-Vereine. Maßgeblich ist `manage_players` aus vm/clubs_and_teams,
    // also dieselbe Quelle wie die Prüfung beim Schreiben.
    function freigeben(clubs: { id: number; manage_players: boolean }[]): void {
      const httpMock = TestBed.inject(HttpTestingController);
      httpMock
        .expectOne(`${environment.apiURL}vm/clubs_and_teams.json`)
        .flush(clubs.map((club) => ({ ...club, teams: [] })));
    }

    it('laesst den Teammanager im freigegebenen Verein anlegen', () => {
      const fixture = render({
        permissions: { create_player: true, update_player_email: true },
      } as Partial<User>);
      freigeben([{ id: 113, manage_players: true }]);
      fixture.detectChanges(false);

      expect(fixture.componentInstance.createNotAllowed).toBe(false);
      expect(fixture.componentInstance.can('player_create_update')).toBe(true);
      expect(hint(fixture)).toBe(null);
    });

    // Gegenprobe: Der Verein steht in der Liste, hat aber nicht freigegeben.
    // Der Teammanager sieht dort weiter nur den Grund.
    it('laesst ihn im nicht freigegebenen Verein weiter nicht anlegen', () => {
      const fixture = render({
        permissions: { create_player: true },
      } as Partial<User>);
      freigeben([{ id: 113, manage_players: false }]);
      fixture.detectChanges(false);

      expect(fixture.componentInstance.createNotAllowed).toBe(true);
      expect(hint(fixture)).not.toBe(null);
    });

    // Die Freigabe hängt am Verein: Wer Mannschaften zweier Vereine betreut,
    // richtet sich in jedem nach dessen Entscheidung.
    it('unterscheidet die Vereine desselben Kontos', () => {
      const fixture = render(
        { permissions: { create_player: true } } as Partial<User>,
        { clubId: '114' }
      );
      freigeben([
        { id: 113, manage_players: true },
        { id: 114, manage_players: false },
      ]);
      fixture.detectChanges(false);

      expect(fixture.componentInstance.createNotAllowed).toBe(true);
    });

    // Scheitert der Abruf, bleibt es bei der Näherung über `club_ids`, also
    // beim Verhalten von vorher. Ohne den eigenen error-Zweig würfe der
    // ErrorInterceptor bei 403 aus der Maske.
    it('faellt bei gescheitertem Abruf auf die Vereinsliste zurueck', () => {
      const fixture = render({
        club_ids: [113],
        permissions: { create_player: true },
      } as Partial<User>);
      TestBed.inject(HttpTestingController)
        .expectOne(`${environment.apiURL}vm/clubs_and_teams.json`)
        .flush(
          { message: 'Keine Berechtigung.' },
          { status: 403, statusText: 'Forbidden' }
        );
      fixture.detectChanges(false);

      expect(fixture.componentInstance.manageableClubIds).toBeNull();
      expect(fixture.componentInstance.createNotAllowed).toBe(false);
    });

    // Der 403 ist die erwartete Antwort und keine Stoerung: Er gehoert nicht
    // ins Monitoring.
    it('meldet den 403 der Vereinsliste nicht an den globalen ErrorHandler', () => {
      const fixture = render({
        permissions: { create_player: true },
      } as Partial<User>);
      // Erst nach `render`: `TestBed.inject` instanziiert das Testmodul, und
      // danach lehnt `overrideProvider` im Render-Helfer ab.
      const handleError = spyOn(TestBed.inject(ErrorHandler), 'handleError');
      TestBed.inject(HttpTestingController)
        .expectOne(`${environment.apiURL}vm/clubs_and_teams.json`)
        .flush(
          { message: 'Keine Berechtigung.' },
          { status: 403, statusText: 'Forbidden' }
        );
      fixture.detectChanges(false);

      expect(handleError).not.toHaveBeenCalled();
    });

    // Jeder andere Status dagegen schon. Faellt der Endpunkt mit 500 aus,
    // bekommt ein Teammanager eines freigegebenen Vereins die Maske lesend mit
    // der inhaltlich falschen Begruendung „das darf nur der Vereinsmanager" --
    // ein error-Zweig, der alles verschluckt, naehme genau diesen Fall lautlos
    // aus dem Monitoring.
    it('meldet einen Ausfall der Vereinsliste an den globalen ErrorHandler', () => {
      const fixture = render({
        permissions: { create_player: true },
      } as Partial<User>);
      const handleError = spyOn(TestBed.inject(ErrorHandler), 'handleError');
      TestBed.inject(HttpTestingController)
        .expectOne(`${environment.apiURL}vm/clubs_and_teams.json`)
        .flush(
          { message: 'Fehler.' },
          { status: 500, statusText: 'Server Error' }
        );
      fixture.detectChanges(false);

      expect(handleError).toHaveBeenCalled();
      // Die Naeherung bleibt: Der Ausfall darf die Maske nicht zusaetzlich
      // umbauen, er wird nur gemeldet.
      expect(fixture.componentInstance.manageableClubIds).toBeNull();
    });

    // Einer Verbandsrolle antwortet der Endpunkt mit 403, er ist die
    // Vereinssicht. Für sie wird er deshalb gar nicht erst gerufen.
    it('fragt die Vereinsliste fuer Admin und SBK nicht ab', () => {
      render({
        permissions: { create_player: true, update_player: true },
      } as Partial<User>);

      TestBed.inject(HttpTestingController).expectNone(
        `${environment.apiURL}vm/clubs_and_teams.json`
      );
    });
  });

  // Die Knöpfe zum Deaktivieren und Reaktivieren im Profil folgen derselben
  // Freigabe wie die Vereinsliste. Weil sie am Verein hängt, kann das
  // Rollen-Flag `player_deactivate` sie nicht steuern: Es gilt global.
  describe('Deaktivieren im Profil', () => {
    function build(
      permissions: Record<string, boolean>,
      player: Partial<Player>
    ): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.permissions = permissions;
      component.editMode = true;
      component.player = player as Player;
      return component;
    }

    it('zeigt die Knoepfe, wenn das Profil sie erlaubt', () => {
      const component = build(
        { player_deactivate: false },
        {
          id: 7,
          can_deactivate: true,
        }
      );

      expect(component.canDeactivate).toBe(true);
      expect(component.canReactivate).toBe(false);
    });

    it('verbirgt sie, wenn das Profil sie verneint', () => {
      const component = build(
        { player_deactivate: true },
        {
          id: 7,
          can_deactivate: false,
        }
      );

      expect(component.canDeactivate).toBe(false);
      expect(component.canReactivate).toBe(false);
    });

    it('bietet Reaktivieren am deaktivierten Profil an', () => {
      const component = build(
        { player_deactivate: false },
        {
          id: 7,
          can_deactivate: true,
          deactivated_at: '2026-08-01T10:00:00Z',
        }
      );

      expect(component.canReactivate).toBe(true);
      expect(component.canDeactivate).toBe(false);
    });

    // Die Maske uebernimmt die Antwort auf die Aktion ungefiltert
    // (`this.player = updated`) und leitet den Gegenknopf daraus ab. Solange
    // die Antwort das Feld traegt, bleibt er stehen; ohne griff der Rueckfall
    // auf das globale Rollen-Flag, und einem reinen Teammanager fehlte
    // „Reaktivieren" bis zum naechsten Seitenaufruf.
    it('behaelt den Gegenknopf nach dem Deaktivieren', () => {
      const component = build(
        { player_deactivate: false },
        { id: 7, can_deactivate: true }
      );

      component.deactivatePlayer();
      TestBed.inject(HttpTestingController)
        .expectOne(`${environment.apiURL}admin/players/7/deactivate.json`)
        .flush({
          id: 7,
          can_deactivate: true,
          deactivated_at: '2026-08-28T10:00:00Z',
        });

      expect(component.canReactivate).toBe(true);
      expect(component.canDeactivate).toBe(false);
    });

    it('behaelt den Gegenknopf nach dem Reaktivieren', () => {
      const component = build(
        { player_deactivate: false },
        { id: 7, can_deactivate: true, deactivated_at: '2026-08-28T10:00:00Z' }
      );

      component.reactivatePlayer();
      TestBed.inject(HttpTestingController)
        .expectOne(`${environment.apiURL}admin/players/7/reactivate.json`)
        .flush({ id: 7, can_deactivate: true });

      expect(component.canDeactivate).toBe(true);
      expect(component.canReactivate).toBe(false);
    });

    // Frontend-Deploy vor API-Deploy: Fehlt das Feld, gilt weiter das
    // Rollen-Flag, also genau das Verhalten von vorher.
    it('faellt ohne das Feld auf das Rollen-Flag zurueck', () => {
      expect(build({ player_deactivate: true }, { id: 7 }).canDeactivate).toBe(
        true
      );
      expect(build({ player_deactivate: false }, { id: 7 }).canDeactivate).toBe(
        false
      );
    });
  });

  describe('Dokument-Upload', () => {
    function build(): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.player = { id: 7 } as Player;
      component.licenseDocuments = [
        { id: 1, document_type: 'use' } as LicenseDocument,
      ];
      return component;
    }

    it('names the document a new upload of the same type would replace', () => {
      const component = build();

      expect(component.documentToBeReplaced).toBeUndefined();

      component.uploadDocumentType = 'use';
      expect(component.documentToBeReplaced?.id).toBe(1);

      component.uploadDocumentType = 'id_copy';
      expect(component.documentToBeReplaced).toBeUndefined();
    });

    // Die Grenze steht auch serverseitig (LicenseDocument::MAX_FILE_SIZE). Ohne
    // die Vorprüfung liefe die Datei erst durch die Leitung und käme als 422
    // zurück.
    it('rejects a file above 10 MB without calling the API', () => {
      const component = build();
      const playerService = TestBed.inject(PlayerService);
      const upload = spyOn(playerService, 'uploadLicenseDocument');
      component.uploadDocumentType = 'id_copy';

      component.onDocumentFileSelected(
        fileEvent({ size: 11 * 1024 * 1024 } as File)
      );

      expect(upload).not.toHaveBeenCalled();
      expect(component.uploadErrorKey).toBe(
        'playerAdmin.edit.documentTooLarge'
      );
    });

    it('does nothing while no document type is selected', () => {
      const component = build();
      const playerService = TestBed.inject(PlayerService);
      const upload = spyOn(playerService, 'uploadLicenseDocument');

      component.onDocumentFileSelected(fileEvent({ size: 1024 } as File));

      expect(upload).not.toHaveBeenCalled();
      expect(component.uploadErrorKey).toBeNull();
    });

    function fileEvent(file: File): Event {
      return {
        target: { files: [file], value: 'c:\\fake' },
      } as unknown as Event;
    }
  });

  // Die Spielersuche geht ueber den gesamten Bestand, das Profil dahinter ist
  // auf den Heimat-Spielbetrieb begrenzt. Bis api#567 warf der 403 ueber den
  // ErrorInterceptor auf die Startseite, mitsamt der Suche, aus der der Aufruf
  // kam. Der Interceptor nimmt diesen einen Abruf jetzt aus, also muss die
  // Maske die Absage selbst zeigen -- sonst bliebe sie kommentarlos leer.
  describe('Profil ausserhalb der eigenen Zustaendigkeit', () => {
    function denyWith(status: number): void {
      spyOn(TestBed.inject(PlayerService), 'getPlayer').and.returnValue(
        throwError(() => new HttpErrorResponse({ status }))
      );
    }

    it('zeigt die Absage in der Maske', () => {
      denyWith(403);
      currentUser$.next({
        permissions: { menu_item_player_admin: true },
      } as unknown as User);

      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.detectChanges(false);

      expect(fixture.componentInstance.loadDenied).toBe(true);
      expect(
        fixture.nativeElement.querySelector('[data-testid="load-denied"]')
      ).not.toBe(null);
    });

    // Jeder andere Status bleibt beim Interceptor, der ihn meldet. Ein 404 als
    // fehlende Zustaendigkeit auszugeben, waere schlicht falsch.
    //
    // Und er muss den globalen ErrorHandler erreichen: Das ist in Produktion
    // der Sentry-Handler, und ein error-Zweig, der alles verschluckt, haette
    // den 500 beim Oeffnen eines Profils lautlos aus dem Monitoring genommen.
    it('deutet einen anderen Fehler nicht als fehlende Zustaendigkeit', () => {
      const handleError = spyOn(TestBed.inject(ErrorHandler), 'handleError');
      denyWith(404);

      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.detectChanges(false);

      expect(fixture.componentInstance.loadDenied).toBe(false);
      expect(
        fixture.nativeElement.querySelector('[data-testid="load-denied"]')
      ).toBe(null);
      expect(handleError).toHaveBeenCalled();
    });

    // Gegenprobe: Der 403 ist der eine Fall, den die Maske selbst beantwortet.
    // Er gehoert nicht ins Monitoring, er ist eine gueltige Antwort.
    it('meldet den 403 nicht an den globalen ErrorHandler', () => {
      const handleError = spyOn(TestBed.inject(ErrorHandler), 'handleError');
      denyWith(403);

      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.detectChanges(false);

      expect(fixture.componentInstance.loadDenied).toBe(true);
      expect(handleError).not.toHaveBeenCalled();
    });

    // Nach einer Aktion laedt dieselbe Methode das offene Profil neu. Ein
    // Fehlschlag dort darf die gefuellte Maske nicht gegen einen Hinweis
    // tauschen, gemeldet werden muss er trotzdem: Der Interceptor tut es in
    // diesem einen Fall nicht mehr.
    it('tauscht ein bereits geoeffnetes Profil nicht gegen den Hinweis', () => {
      const notify = spyOn(TestBed.inject(NotificationService), 'error');
      denyWith(403);

      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.player = { id: 7 } as Player;
      component.getPlayer('7');

      expect(component.loadDenied).toBe(false);
      expect(notify).toHaveBeenCalled();
    });

    // Die Komponente haengt an `route.params` und ueberlebt einen
    // Parameterwechsel. Wer von einem erlaubten auf ein gesperrtes Profil
    // wechselt, darf nicht das alte unter der neuen Adresse weiterlesen und
    // bearbeiten -- deshalb entscheidet die angefragte id und nicht die blosse
    // Anwesenheit eines Profils.
    it('raeumt das vorige Profil beim Wechsel auf ein gesperrtes ab', () => {
      denyWith(403);

      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.player = { id: 7 } as Player;
      component.getPlayer('8');

      expect(component.loadDenied).toBe(true);
      expect(component.player).toBeUndefined();
    });

    // Der Hinweis ersetzt die Maske, er steht nicht darueber: Ohne diese
    // Bedingungen drehten sich darunter zwei Ladekreisel weiter und die Karte
    // „Freigaben" bot einen Knopf an, der ohne Spieler-id ins Leere greift.
    it('laesst unter dem Hinweis nichts Bedienbares stehen', () => {
      denyWith(403);
      currentUser$.next({
        permissions: {
          menu_item_player_admin: true,
          player_add_additional_clubs: true,
        },
      } as unknown as User);

      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.detectChanges(false);

      const dom = fixture.nativeElement;
      expect(dom.querySelector('[data-testid="load-denied"]')).not.toBe(null);
      expect(dom.querySelector('.animate-spin')).toBe(null);
      expect(dom.textContent).not.toContain('playerAdmin.edit.releases');
      expect(dom.querySelector('button')).toBe(null);
    });
  });
  // Löschen ist der einzige Statuswechsel mit Pflicht-Begründung. Ob eine Lizenz
  // überhaupt löschbar ist, entscheidet die API je Lizenz (License.deletable?:
  // laufende Saison, Status erteilt oder beantragt) und liefert es als
  // `delete_allowed` mit. Die Maske baut die Regel nicht nach, sie liest sie.
  describe('Lizenz löschen', () => {
    function license(deleteAllowed?: boolean): PlayerLicense {
      return {
        id: 'lizenz-1',
        team_id: 1,
        season_id: 18,
        league_class_id: '',
        requested_at: '',
        history: [{ license_status_id: 1 }],
        delete_allowed: deleteAllowed,
      } as unknown as PlayerLicense;
    }

    function build(
      permissions: Record<string, boolean>,
      licenses: PlayerLicense[]
    ): PlayerEditComponent {
      currentUser$.next({ permissions } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.player = { id: 7, licenses } as Player;
      fixture.detectChanges(false);
      return fixture.componentInstance;
    }

    it('bietet das Löschen an, wenn Recht und Auskunft der API zusammenkommen', () => {
      const lic = license(true);
      const component = build({ player_delete_license: true }, [lic]);

      expect(component.canDeleteLicense(lic)).toBe(true);
    });

    it('bietet es ohne das Recht nicht an', () => {
      const lic = license(true);
      const component = build({}, [lic]);

      expect(component.canDeleteLicense(lic)).toBe(false);
    });

    // Eine gesperrte, abgelehnte oder abgelaufene Lizenz kommt mit
    // delete_allowed: false. Der Knopf darf dort nicht stehen, sonst führte er
    // in ein 422.
    it('bietet es nicht an, wenn die API die Lizenz nicht freigibt', () => {
      const lic = license(false);
      const component = build({ player_delete_license: true }, [lic]);

      expect(component.canDeleteLicense(lic)).toBe(false);
    });

    // Frontend-Deploy vor API-Deploy: Fehlt das Feld, ist die API älter. Dann
    // lieber kein Knopf als einer, dessen Endpunkt den Status noch nicht kennt.
    it('bietet es nicht an, wenn die API das Feld nicht liefert', () => {
      const lic = license(undefined);
      const component = build({ player_delete_license: true }, [lic]);

      expect(component.canDeleteLicense(lic)).toBe(false);
    });

    it('schickt den Status 4 mit der Begründung', () => {
      const lic = license(true);
      const component = build({ player_delete_license: true }, [lic]);

      component.openLicenseDelete(lic);
      component.licenseDeleteReason = '  auf der falschen Mannschaft  ';
      component.submitLicenseDelete(lic);

      const req = TestBed.inject(HttpTestingController).expectOne(
        `${environment.apiURL}admin/players/7/handle_license_request.json`
      );
      expect(req.request.body.license_id).toBe('lizenz-1');
      expect(req.request.body.license_status_id).toBe(4);
      // Getrimmt wie in der API, sonst stünde die Begründung mit Leerzeichen
      // in der Historie.
      expect(req.request.body.reason).toBe('auf der falschen Mannschaft');
      req.flush({ success: true });

      expect(component.deleteLicenseId).toBe(null);
    });

    // Die API weist eine Begründung aus lauter Leerzeichen ab. Die Maske soll
    // dafür gar nicht erst losschicken.
    it('schickt ohne Begründung nichts', () => {
      const lic = license(true);
      const component = build({ player_delete_license: true }, [lic]);

      component.openLicenseDelete(lic);
      component.licenseDeleteReason = '   ';
      component.submitLicenseDelete(lic);

      TestBed.inject(HttpTestingController).expectNone(
        `${environment.apiURL}admin/players/7/handle_license_request.json`
      );
    });

    it('räumt das Formular beim Abbrechen ab', () => {
      const lic = license(true);
      const component = build({ player_delete_license: true }, [lic]);

      component.openLicenseDelete(lic);
      component.licenseDeleteReason = 'Tippfehler';
      component.cancelLicenseDelete();

      expect(component.deleteLicenseId).toBe(null);
      expect(component.licenseDeleteReason).toBe('');
    });
  });

  // Zurücksetzen auf „beantragt" ist der Gegenpart zum Löschen: Der Antrag geht
  // zurück in die Entscheidungsliste der Liga, statt zu verschwinden. Ob eine
  // Lizenz überhaupt zurücksetzbar ist, entscheidet die API je Lizenz
  // (License.resettable?: laufende Saison, Status erteilt, eigener
  // Spielbetrieb) und liefert es als `reset_allowed` mit.
  describe('Lizenz zurücksetzen', () => {
    function license(resetAllowed?: boolean): PlayerLicense {
      return {
        id: 'lizenz-1',
        team_id: 1,
        season_id: 18,
        league_class_id: '',
        requested_at: '',
        history: [{ license_status_id: 1 }],
        reset_allowed: resetAllowed,
      } as unknown as PlayerLicense;
    }

    function build(
      permissions: Record<string, boolean>,
      licenses: PlayerLicense[]
    ): PlayerEditComponent {
      currentUser$.next({ permissions } as unknown as User);
      const fixture = TestBed.createComponent(PlayerEditComponent);
      fixture.componentInstance.player = { id: 7, licenses } as Player;
      fixture.detectChanges(false);
      return fixture.componentInstance;
    }

    it('bietet das Zurücksetzen an, wenn Recht und Auskunft der API zusammenkommen', () => {
      const lic = license(true);
      const component = build({ player_reset_license: true }, [lic]);

      expect(component.canResetLicense(lic)).toBe(true);
    });

    // Eigenes Recht, nicht das vom Löschen: Wer löschen darf, darf damit noch
    // nicht zurücksetzen — und umgekehrt.
    it('bietet es mit dem Recht zum Löschen allein nicht an', () => {
      const lic = license(true);
      const component = build({ player_delete_license: true }, [lic]);

      expect(component.canResetLicense(lic)).toBe(false);
    });

    // Eine beantragte, abgelehnte, gesperrte oder abgerechnete Lizenz kommt mit
    // reset_allowed: false, ebenso die Lizenz eines fremden Spielbetriebs. Der
    // Knopf darf dort nicht stehen, sonst führte er in ein 422 oder 403.
    it('bietet es nicht an, wenn die API die Lizenz nicht freigibt', () => {
      const lic = license(false);
      const component = build({ player_reset_license: true }, [lic]);

      expect(component.canResetLicense(lic)).toBe(false);
    });

    // Frontend-Deploy vor API-Deploy: Fehlt das Feld, ist die API älter. Dann
    // lieber kein Knopf als einer, dessen Endpunkt die Pflicht-Begründung noch
    // nicht kennt.
    it('bietet es nicht an, wenn die API das Feld nicht liefert', () => {
      const lic = license(undefined);
      const component = build({ player_reset_license: true }, [lic]);

      expect(component.canResetLicense(lic)).toBe(false);
    });

    it('schickt den Status 2 mit der Begründung', () => {
      const lic = license(true);
      const component = build({ player_reset_license: true }, [lic]);

      component.openLicenseReset(lic);
      component.licenseResetReason = '  Spielerpass fehlte  ';
      component.submitLicenseReset(lic);

      const req = TestBed.inject(HttpTestingController).expectOne(
        `${environment.apiURL}admin/players/7/handle_license_request.json`
      );
      expect(req.request.body.license_id).toBe('lizenz-1');
      expect(req.request.body.license_status_id).toBe(2);
      // Getrimmt wie in der API, sonst stünde die Begründung mit Leerzeichen
      // in der Historie.
      expect(req.request.body.reason).toBe('Spielerpass fehlte');
      req.flush({ success: true });

      expect(component.resetLicenseId).toBe(null);
    });

    // Die API weist eine Begründung aus lauter Leerzeichen ab. Die Maske soll
    // dafür gar nicht erst losschicken.
    it('schickt ohne Begründung nichts', () => {
      const lic = license(true);
      const component = build({ player_reset_license: true }, [lic]);

      component.openLicenseReset(lic);
      component.licenseResetReason = '   ';
      component.submitLicenseReset(lic);

      TestBed.inject(HttpTestingController).expectNone(
        `${environment.apiURL}admin/players/7/handle_license_request.json`
      );
    });

    // Der zweite Klick träfe eine Lizenz, die schon auf „beantragt" steht: Die
    // API schreibt dafür nichts mehr, die Erfolgsmeldung erschiene aber zweimal.
    it('schickt bei zwei schnellen Klicks nur eine Anfrage', () => {
      const lic = license(true);
      const component = build({ player_reset_license: true }, [lic]);

      component.openLicenseReset(lic);
      component.licenseResetReason = 'zu früh erteilt';
      component.submitLicenseReset(lic);
      component.submitLicenseReset(lic);

      TestBed.inject(HttpTestingController).expectOne(
        `${environment.apiURL}admin/players/7/handle_license_request.json`
      );
    });

    // Getrennte Felder für die beiden Formulare: Sonst stünde die Begründung
    // für das Löschen im Formular zum Zurücksetzen.
    it('teilt den Freitext nicht mit dem Lösch-Formular', () => {
      const lic = license(true);
      const component = build(
        { player_reset_license: true, player_delete_license: true },
        [lic]
      );

      component.licenseDeleteReason = 'löschen, weil doppelt';
      component.openLicenseReset(lic);

      expect(component.licenseResetReason).toBe('');
      expect(component.licenseDeleteReason).toBe('löschen, weil doppelt');
    });

    it('räumt das Formular beim Abbrechen ab', () => {
      const lic = license(true);
      const component = build({ player_reset_license: true }, [lic]);

      component.openLicenseReset(lic);
      component.licenseResetReason = 'Tippfehler';
      component.cancelLicenseReset();

      expect(component.resetLicenseId).toBe(null);
      expect(component.licenseResetReason).toBe('');
    });
  });

  // fe#395: Dauer in Spielen und waehlbarer Geltungsbereich.
  describe('Sperrformular', () => {
    function licenseWithLeague(): PlayerLicense {
      return {
        id: 'L1',
        team_id: 5,
        history: [],
        team: { id: 5, name: 'Team A' },
        league: {
          id: 9,
          name: '1. FBL Herren',
          season_id: '18',
          age_group: 'Herren',
          field_size: 'GF',
          competition_group: 'liga',
          game_operation_id: 1,
          game_operation_name: 'Floorball Deutschland',
        },
      } as unknown as PlayerLicense;
    }

    function build(): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.player = { id: 1 } as unknown as Player;
      component.openLicenseSuspend(licenseWithLeague());
      return component;
    }

    it('legt eine Sperre auf die Mannschaft vor, nicht auf alles', () => {
      // Eine zu weit gefasste Sperre blockiert mehr, als der Anlass hergibt.
      const component = build();
      expect(component.licenseSuspendScope).toBe('team');
      expect(component.licenseSuspendMode).toBe('date');
    });

    it('hakt Ligaspielbetrieb und DM vor, den Pokal nicht', () => {
      const component = build();
      expect(component.selectedSuspendGroups).toEqual([
        'liga',
        'meisterschaft',
      ]);
    });

    // Aus einer Pokal-Lizenz heraus ist die Vorgabe falsch herum: Sie erfasst
    // nicht einmal die Liga, aus der die Sperre stammt. Die API lehnt das seit
    // api#627 ab; die Maske soll gar nicht erst hineinlaufen.
    it('hakt bei einer Pokal-Lizenz den Pokal vor und sonst nichts', () => {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.player = { id: 1 } as unknown as Player;
      const pokalLizenz = licenseWithLeague();
      pokalLizenz.league!.competition_group = 'pokal';

      component.openLicenseSuspend(pokalLizenz);

      expect(component.selectedSuspendGroups).toEqual(['pokal']);
    });

    it('benennt den Geltungsbereich im Klartext samt Spielbetrieb', () => {
      const component = build();
      component.licenseSuspendScope = 'competition';

      const summary = component.suspendScopeSummary(licenseWithLeague());

      expect(summary).toContain('Herren');
      expect(summary).toContain('GF');
      expect(summary).toContain('Floorball Deutschland');
    });

    it('sperrt den Knopf ohne Dauer und ohne Wettbewerb', () => {
      const component = build();
      const license = licenseWithLeague();
      expect(component.licenseSuspendBlocked(license)).toBe(true);

      component.licenseSuspendUntil = '2026-12-31';
      expect(component.licenseSuspendBlocked(license)).toBe(false);

      component.licenseSuspendMode = 'games';
      expect(component.licenseSuspendBlocked(license)).toBe(true);
      component.licenseSuspendGames = 3;
      expect(component.licenseSuspendBlocked(license)).toBe(false);

      // Alles abgewaehlt lehnt die API ab, statt still die Vorbelegung zu
      // nehmen -- der Knopf bleibt deshalb schon hier aus.
      component.licenseSuspendScope = 'competition';
      component.toggleSuspendGroup('liga');
      component.toggleSuspendGroup('meisterschaft');
      expect(component.selectedSuspendGroups).toEqual([]);
      expect(component.licenseSuspendBlocked(license)).toBe(true);
    });

    it('schickt Spiele und Wettbewerb an die API', () => {
      const component = build();
      const http = TestBed.inject(HttpTestingController);
      component.licenseSuspendMode = 'games';
      component.licenseSuspendGames = 2;
      component.licenseSuspendScope = 'competition';

      component.submitLicenseSuspend(licenseWithLeague());

      const req = http.expectOne(
        (r) => r.method === 'POST' && r.url.includes('/suspensions')
      );
      expect(req.request.body.scope_kind).toBe('competition');
      expect(req.request.body.games_total).toBe(2);
      expect(req.request.body.valid_until).toBeNull();
      expect(req.request.body.league_id).toBe(9);
      expect(req.request.body.competition_groups).toEqual([
        'liga',
        'meisterschaft',
      ]);
      req.flush({});
    });

    // fe#708: Eine Absage beim Aufheben blieb ohne Meldung.
    it('meldet die Absage der API beim Aufheben einer Sperre', () => {
      const component = build();
      const http = TestBed.inject(HttpTestingController);
      const notify = spyOn(TestBed.inject(NotificationService), 'error');

      component.liftSuspension({ id: 5 } as unknown as Parameters<
        PlayerEditComponent['liftSuspension']
      >[0]);

      http
        .expectOne(
          (r) => r.method === 'DELETE' && r.url.includes('/suspensions/5')
        )
        .flush(
          { message: 'Keine Berechtigung.' },
          { status: 403, statusText: 'Forbidden' }
        );
      expect(notify).toHaveBeenCalledWith(
        'Keine Berechtigung.',
        jasmine.objectContaining({ autoClose: false })
      );
    });

    it('meldet eine Absage ohne Text mit eigenem Hinweis', () => {
      const component = build();
      const http = TestBed.inject(HttpTestingController);
      const notify = spyOn(TestBed.inject(NotificationService), 'error');

      component.liftSuspension({ id: 6 } as unknown as Parameters<
        PlayerEditComponent['liftSuspension']
      >[0]);

      http
        .expectOne((r) => r.method === 'DELETE')
        .flush(null, { status: 422, statusText: 'Unprocessable' });
      expect(notify).toHaveBeenCalledWith(
        'Die Sperre konnte nicht aufgehoben werden.',
        jasmine.any(Object)
      );
    });

    it('erkennt eine Wettbewerbssperre auf einer Lizenz, nicht nur die Mannschaft', () => {
      // Vor fe#395 verglich die Anzeige allein die team_id und uebersah damit
      // jede Sperre, die einen ganzen Wettbewerb erfasst.
      const component = build();
      component.suspensions = [
        {
          id: 1,
          scope_kind: 'competition',
          competition_groups: ['liga'],
          age_group: 'Herren',
          field_size: 'GF',
          season_id: '18',
          team_id: null,
          active: true,
          games_served: 0,
        },
      ] as unknown as PlayerEditComponent['suspensions'];

      expect(component.isLicenseSuspended(licenseWithLeague())).toBe(true);
    });

    it('eine Sperre in einer anderen Altersklasse trifft die Lizenz nicht', () => {
      const component = build();
      component.suspensions = [
        {
          id: 1,
          scope_kind: 'competition',
          competition_groups: ['liga'],
          age_group: 'U13 Juniorinnen',
          field_size: 'KF',
          season_id: '18',
          team_id: null,
          active: true,
          games_served: 0,
        },
      ] as unknown as PlayerEditComponent['suspensions'];

      expect(component.isLicenseSuspended(licenseWithLeague())).toBe(false);
    });
    // Die Spielbetriebs-Grenze gehoert zur Serverregel (competition_covers?).
    // Ohne sie behauptete das Profil eine Sperre, die es nicht gibt: Eine
    // Sperre der SBK Ost truege sich auch an einer Bundesliga-Lizenz desselben
    // Spielers ein, waehrend die Lizenzliste der Bundesliga sie korrekt als
    // erteilt zeigt.
    it('eine Sperre eines anderen Spielbetriebs trifft die Lizenz nicht', () => {
      const component = build();
      component.suspensions = [
        {
          id: 1,
          scope_kind: 'competition',
          competition_groups: ['liga'],
          age_group: 'Herren',
          field_size: 'GF',
          season_id: '18',
          game_operation_id: 42,
          team_id: null,
          active: true,
          games_served: 0,
        },
      ] as unknown as PlayerEditComponent['suspensions'];

      expect(component.isLicenseSuspended(licenseWithLeague())).toBe(false);
    });

    // Gegenprobe: Ohne Grenze gilt die Sperre ueberall (das darf nur die
    // Bundesadministration setzen).
    it('eine Sperre ohne Spielbetriebs-Grenze trifft die Lizenz', () => {
      const component = build();
      component.suspensions = [
        {
          id: 1,
          scope_kind: 'competition',
          competition_groups: ['liga'],
          age_group: 'Herren',
          field_size: 'GF',
          season_id: '18',
          game_operation_id: null,
          team_id: null,
          active: true,
          games_served: 0,
        },
      ] as unknown as PlayerEditComponent['suspensions'];

      expect(component.isLicenseSuspended(licenseWithLeague())).toBe(true);
    });

    // Ohne `competition_group` (Backend noch nicht ausgerollt) NICHT auf
    // "trifft zu" zurueckfallen: Sonst truege jede Lizenz derselben
    // Altersklasse das Abzeichen, also falsch statt bloss unvollstaendig.
    it('ohne competition_group der Liga bleibt das Abzeichen aus', () => {
      const component = build();
      component.suspensions = [
        {
          id: 1,
          scope_kind: 'competition',
          competition_groups: ['liga'],
          age_group: 'Herren',
          field_size: 'GF',
          season_id: '18',
          game_operation_id: 1,
          team_id: null,
          active: true,
          games_served: 0,
        },
      ] as unknown as PlayerEditComponent['suspensions'];

      const lizenz = licenseWithLeague();
      delete (lizenz.league as unknown as Record<string, unknown>)[
        'competition_group'
      ];

      expect(component.isLicenseSuspended(lizenz)).toBe(false);
    });
  });

  // Punkt 3 der Rueckmeldung vom 07.09.2026: Die Beantragungssperre war ein
  // zweiter Weg mit eigener Maske, der dieselbe Sperre einrichtete wie der
  // Geltungsbereich „alle Wettbewerbe" -- nur ohne Spielezaehler. Jetzt gibt
  // es ein Formular und zwei Wege hinein.
  describe('Ein Sperrformular fuer beide Wege', () => {
    function license(id: string, seasonId: string, teamId = 5): PlayerLicense {
      return {
        id,
        team_id: teamId,
        season_id: seasonId,
        history: [],
        team: { id: teamId, name: 'Team ' + id },
        league: {
          id: 9,
          name: '1. FBL Herren',
          season_id: seasonId,
          age_group: 'Herren',
          field_size: 'GF',
          competition_group: 'liga',
          game_operation_id: 1,
          game_operation_name: 'Floorball Deutschland',
        },
      } as unknown as PlayerLicense;
    }

    /**
     * Gerenderte Maske mit einer Lizenz der laufenden Saison.
     *
     * Eigenes TestBed: `permissions` und `currentSeasonId` kommen in ngOnInit
     * aus den Diensten und überschreiben direkt gesetzte Felder. Der
     * Verbandsdienst emittiert seine Saison zudem nachtraeglich, was ein
     * zweites detectChanges() mit NG0100 auffliegen laesst.
     */
    function renderWithLicense(
      setup: { licenses?: PlayerLicense[]; suspensions?: unknown[] } = {}
    ): {
      fixture: ComponentFixture<PlayerEditComponent>;
      component: PlayerEditComponent;
    } {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          RouterTestingModule,
          FormsModule,
          getTranslocoTestingModule({
            de: {
              playerAdmin: {
                edit: {
                  setupSuspension: 'Sperre einrichten',
                  applicationBlockActive: 'Beantragungssperre aktiv',
                  suspendLicenseChoice: 'Lizenz der Sperre',
                  suspendNoLicense: 'keine',
                  suspendNoLicenseHint:
                    'Dieser Spieler hat keine offene Lizenz der laufenden Saison.',
                  suspendAllSuspendedHint:
                    'Alle Lizenzen der laufenden Saison sind bereits von einer Sperre erfasst.',
                  scopeSummaryAll:
                    'alle Wettbewerbe; zusätzlich sind keine neuen Lizenzanträge möglich',
                  currentSeason: 'aktuelle Saison',
                },
              },
            },
          }),
          UikitCommonModule,
          UikitPlayerModule,
          UikitTeamModule,
          UikitMatchesModule,
        ],
        declarations: [PlayerEditComponent],
        providers: [
          // Mit playerId bleibt editMode true; ohne schaltet ngOnInit auf die
          // Neuanlage um. Das Profil selbst kommt aus dem Test, die Antwort
          // der API wird nicht eingespielt.
          {
            provide: ActivatedRoute,
            useValue: {
              params: of({ playerId: '7' }),
              queryParamMap: queryParamMap$,
            },
          },
          {
            provide: SessionService,
            useValue: {
              currentUser$: of({
                permissions: { player_suspend: true },
              } as unknown as User),
            },
          },
          {
            // `selectedSeasonId$` steht bewusst auf einer VORsaison: Das ist
            // die Lage, in der der Saison-Umschalter der Seitenleiste zurueck
            // gestellt ist. Die Maske muss trotzdem die laufende Saison
            // zugrunde legen -- siehe den Fall weiter unten.
            provide: AssociationService,
            useValue: {
              seasons$: of([]),
              selectedSeasonId$: of(17),
              realCurrentSeasonId$: of(18),
            },
          },
        ],
      });

      const fixture = TestBed.createComponent(PlayerEditComponent);
      const component = fixture.componentInstance;
      component.editMode = true;
      component.player = {
        id: 1,
        licenses: setup.licenses ?? [license('L1', '18')],
      } as unknown as Player;
      // Vor dem ersten Prueflauf, nicht danach: Eine Zustandsaenderung nach
      // dem Rendern laesst Angular im Entwicklungsmodus mit NG0100
      // auffliegen, und der Test prueft dann eine Maske, die es so nie gibt.
      component.suspensions = (setup.suspensions ??
        []) as unknown as PlayerEditComponent['suspensions'];
      fixture.detectChanges();

      return { fixture, component };
    }

    /** Wert eines Bedienelements setzen, wie ein Mensch es tun wuerde. */
    function setControl(
      el: HTMLElement,
      testid: string,
      value: string,
      event: 'change' | 'input'
    ): void {
      const control = el.querySelector(`[data-testid="${testid}"]`) as
        | HTMLInputElement
        | HTMLSelectElement;
      control.value = value;
      control.dispatchEvent(new Event(event));
    }

    function build(licenses: PlayerLicense[] = []): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.permissions = { player_suspend: true };
      component.editMode = true;
      component.currentSeasonId = 18;
      component.player = { id: 1, licenses } as unknown as Player;
      return component;
    }

    it('legt aus dem Abschnitt heraus die spielerweite Sperre vor', () => {
      // Das ist der Geltungsbereich, fuer den es diesen Weg gibt: der einzige,
      // der ohne Lizenz auskommt.
      const component = build();

      component.openSuspendForm();

      expect(component.showSuspendForm).toBe(true);
      expect(component.licenseSuspendScope).toBe('all');
      expect(component.suspendPickedLicenseId).toBeNull();
    });

    // Zwei offene Formulare liefen auf denselben Feldern; das zweite
    // ueberschriebe stillschweigend die Eingaben im ersten.
    it('haelt nur einen der beiden Wege offen', () => {
      const lizenz = license('L1', '18');
      const component = build([lizenz]);

      component.openSuspendForm();
      component.openLicenseSuspend(lizenz);

      expect(component.showSuspendForm).toBe(false);
      expect(component.suspendLicenseId).toBe('L1');

      component.openSuspendForm();

      expect(component.suspendLicenseId).toBeNull();
    });

    it('richtet die Sperre ohne Lizenz ein und schickt keine Mannschaft mit', () => {
      const component = build();
      const http = TestBed.inject(HttpTestingController);
      component.openSuspendForm();
      component.licenseSuspendUntil = '2026-12-31';

      expect(component.licenseSuspendBlocked(null)).toBe(false);
      component.submitLicenseSuspend(null);

      const req = http.expectOne(
        (r) => r.method === 'POST' && r.url.includes('/suspensions')
      );
      expect(req.request.body.scope_kind).toBe('all');
      expect(req.request.body.team_id).toBeNull();
      expect(req.request.body.league_id).toBeNull();
      expect(req.request.body.valid_until).toBe('2026-12-31');
      req.flush({});
    });

    // Auch der neue Weg kennt die Dauer in Spielen -- der alte konnte nur ein
    // Datumsfenster.
    it('kennt die Dauer in Spielen auch fuer die spielerweite Sperre', () => {
      const component = build();
      const http = TestBed.inject(HttpTestingController);
      component.openSuspendForm();
      component.licenseSuspendMode = 'games';
      component.licenseSuspendGames = 3;

      component.submitLicenseSuspend(null);

      const req = http.expectOne(
        (r) => r.method === 'POST' && r.url.includes('/suspensions')
      );
      expect(req.request.body.games_total).toBe(3);
      expect(req.request.body.valid_until).toBeNull();
      req.flush({});
    });

    it('laesst die engeren Geltungsbereiche ohne Lizenz nicht zu', () => {
      const component = build();
      component.openSuspendForm();
      component.licenseSuspendUntil = '2026-12-31';

      for (const scope of ['team', 'league', 'competition'] as const) {
        component.licenseSuspendScope = scope;
        expect(component.licenseSuspendBlocked(null))
          .withContext(scope)
          .toBe(true);
      }
    });

    it('bietet nur offene Lizenzen der laufenden Saison zur Auswahl', () => {
      const aktuell = license('L1', '18');
      const alt = license('L2', '17', 6);
      const gesperrt = license('L3', '18', 7);
      const component = build([aktuell, alt, gesperrt]);
      component.suspensions = [
        {
          id: 1,
          scope_kind: 'team',
          team_id: 7,
          active: true,
          games_served: 0,
          competition_groups: [],
        },
      ] as unknown as PlayerEditComponent['suspensions'];

      expect(component.suspendableLicenses.map((l) => l.id)).toEqual(['L1']);
    });

    // Dieselbe Regel, wenn die Lizenz im Abschnitt gewaehlt wird.
    it('richtet die Wettbewerbe nach der gewaehlten Lizenz', () => {
      const pokalLizenz = license('L1', '18');
      pokalLizenz.league!.competition_group = 'pokal';
      const component = build([pokalLizenz]);

      component.openSuspendForm();
      expect(component.selectedSuspendGroups).toEqual([
        'liga',
        'meisterschaft',
      ]);

      component.suspendPickedLicenseId = 'L1';
      component.onSuspendLicensePicked();

      expect(component.selectedSuspendGroups).toEqual(['pokal']);
    });

    it('loest die gewaehlte Lizenz auf', () => {
      const component = build([license('L1', '18')]);
      component.openSuspendForm();
      component.suspendPickedLicenseId = 'L1';

      expect(component.suspendFormLicense?.team_id).toBe(5);
    });

    // Ohne diese Rueckstellung stuende ein Geltungsbereich, den das Formular
    // gar nicht mehr anbietet, und der Knopf waere ohne sichtbaren Grund aus.
    it('nimmt den Geltungsbereich zurueck, wenn die Lizenz abgewaehlt wird', () => {
      const component = build([license('L1', '18')]);
      component.openSuspendForm();
      component.suspendPickedLicenseId = 'L1';
      component.licenseSuspendScope = 'team';

      component.suspendPickedLicenseId = null;
      component.onSuspendLicensePicked();

      expect(component.licenseSuspendScope).toBe('all');
    });

    it('raeumt beide Wege beim Abbrechen ab', () => {
      const component = build([license('L1', '18')]);
      component.openSuspendForm();
      component.suspendPickedLicenseId = 'L1';
      component.licenseSuspendUntil = '2026-12-31';

      component.cancelSuspendForm();

      expect(component.showSuspendForm).toBe(false);
      expect(component.suspendLicenseId).toBeNull();
      expect(component.suspendPickedLicenseId).toBeNull();
      expect(component.licenseSuspendUntil).toBe('');
    });

    // Der Saison-Umschalter der Seitenleiste ist eine Ansicht, keine Regel.
    // Solange beides an derselben Quelle hing, genuegte ein Blick ins Archiv
    // einer Vorsaison: Danach galt der Maske die Vorsaison als laufend, die
    // Lizenz der laufenden Saison stand in keiner Auswahl mehr, und statt
    // eines Grundes zeigte die Seite den Satz fuer „gar keine Lizenz".
    // Deshalb laeuft der Fall durch die gerenderte Maske und setzt
    // `component.currentSeasonId` nicht selbst: Nur so faellt die Verdrahtung
    // auf, wenn jemand hier wieder `selectedSeasonId$` abonniert. Die erste
    // Erwartung liest den Wert bloss ab; tragend sind die beiden darunter.
    it('bleibt bei zurueckgestelltem Saison-Umschalter auf der laufenden Saison', () => {
      const { fixture, component } = renderWithLicense();
      const el = fixture.nativeElement as HTMLElement;
      openTab(fixture, 'sperren');

      (
        el.querySelector('[data-testid="open-suspend-form"]') as HTMLElement
      ).click();
      fixture.detectChanges();

      expect(component.currentSeasonId).toBe(18);
      expect(component.suspendableLicenses.map((l) => l.id)).toEqual(['L1']);
      // Auf die Beschriftungen und nicht auf die Zahl der Eintraege: „2"
      // bliebe auch dann gruen, wenn der Platzhalter doppelt gerendert und die
      // Lizenz gar nicht angeboten wuerde.
      const options = Array.from(
        el.querySelectorAll('[data-testid="suspend-license-choice"] option')
      ).map((o) => (o.textContent ?? '').trim());
      expect(options.length).toBe(2);
      expect(options[1]).toContain('1. FBL Herren');
      expect(el.textContent).not.toContain(
        'keine offene Lizenz der laufenden Saison'
      );
    });

    // Das Abzeichen ist die einzige Stelle, an der die Maske ueberhaupt sagt,
    // welche Saison sie fuer laufend haelt. Fehlt es, sind die fehlenden
    // Knoepfe daneben nicht zu erklaeren -- genau das gemeldete Bild. Die
    // Gruppierung selbst ist weiter oben geprueft; hier zaehlt, dass das
    // Abzeichen der LAUFENDEN Saison folgt und nicht dem Umschalter (17).
    it('setzt das Abzeichen der laufenden Saison, nicht der gewaehlten', () => {
      const { fixture, component } = renderWithLicense({
        licenses: [license('L1', '18'), license('L2', '17')],
      });
      const el = fixture.nativeElement as HTMLElement;
      openTab(fixture, 'lizenzen');

      const gruppen = component.licenseSeasonGroups();
      expect(gruppen.filter((g) => g.current).map((g) => g.seasonId)).toEqual([
        '18',
      ]);
      expect(el.textContent?.match(/aktuelle Saison/g)?.length).toBe(1);
    });

    it('zeigt im Abschnitt ein Formular mit Lizenzauswahl statt der Beantragungssperre', () => {
      const { fixture } = renderWithLicense();
      openTab(fixture, 'sperren');

      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent).not.toContain('Beantragungssperre einrichten');
      expect(
        el.querySelector('[data-testid="suspend-license-choice"]')
      ).toBeNull();

      (
        el.querySelector('[data-testid="open-suspend-form"]') as HTMLElement
      ).click();
      fixture.detectChanges();

      expect(
        el.querySelector('[data-testid="suspend-license-choice"]')
      ).not.toBeNull();
      // Der Geltungsbereich steht im Klartext daneben, sonst ist „alle
      // Wettbewerbe" nicht als Beantragungssperre erkennbar.
      expect(el.textContent).toContain('keine neuen Lizenzanträge');
    });

    // Die Vorlage bekommt die Lizenz ueber den `ngTemplateOutlet`-Kontext.
    // Genau diese Verdrahtung ist neu, und sie laesst sich auf `null` setzen,
    // ohne dass ein Test der Methoden es merkt: Der Weg von der Lizenz aus
    // schickte dann eine Sperre ohne Mannschaft und Liga los, bzw. der Knopf
    // bliebe dauerhaft aus. Deshalb laeuft dieser Test durch die
    // Bedienelemente und nicht ueber die Felder der Komponente.
    it('schickt vom Lizenzknopf aus Mannschaft und Liga der Zeile mit', () => {
      const { fixture } = renderWithLicense();
      const el = fixture.nativeElement as HTMLElement;
      const http = TestBed.inject(HttpTestingController);
      openTab(fixture, 'lizenzen');

      (
        el.querySelector('[data-testid="open-license-suspend"]') as HTMLElement
      ).click();
      fixture.detectChanges();
      setControl(el, 'suspend-until', '2026-12-31', 'input');
      fixture.detectChanges();
      (
        el.querySelector('[data-testid="submit-suspend"]') as HTMLElement
      ).click();

      const req = http.expectOne(
        (r) => r.method === 'POST' && r.url.includes('/suspensions')
      );
      expect(req.request.body.scope_kind).toBe('team');
      expect(req.request.body.team_id).toBe(5);
      expect(req.request.body.league_id).toBe(9);
      expect(req.request.body.valid_until).toBe('2026-12-31');
      // Das Feld „Beginn" ist bewusst weg: Player#suspend! stempelt den Status
      // sofort, ein spaeterer Beginn liess die Lizenz vor dem Fenster als
      // gesperrt erscheinen.
      expect('valid_from' in req.request.body).toBe(false);
      req.flush({});
    });

    // Der Gegenweg: aus dem Abschnitt heraus mit gewaehlter Lizenz und einem
    // engeren Geltungsbereich. Das ist die neue Faehigkeit dieses PRs, und sie
    // laeuft ueber `suspendFormLicense` im Kontext derselben Vorlage.
    it('schickt aus dem Abschnitt heraus die gewaehlte Lizenz mit', () => {
      const { fixture, component } = renderWithLicense();
      const el = fixture.nativeElement as HTMLElement;
      const http = TestBed.inject(HttpTestingController);
      openTab(fixture, 'sperren');

      (
        el.querySelector('[data-testid="open-suspend-form"]') as HTMLElement
      ).click();
      fixture.detectChanges();

      const select = el.querySelector(
        '[data-testid="suspend-license-choice"]'
      ) as HTMLSelectElement;
      setControl(
        el,
        'suspend-license-choice',
        select.options[1].value,
        'change'
      );
      fixture.detectChanges();
      expect(component.suspendPickedLicenseId).toBe('L1');

      setControl(el, 'suspend-scope', 'league', 'change');
      fixture.detectChanges();
      setControl(el, 'suspend-until', '2026-12-31', 'input');
      fixture.detectChanges();
      (
        el.querySelector('[data-testid="submit-suspend"]') as HTMLElement
      ).click();

      const req = http.expectOne(
        (r) => r.method === 'POST' && r.url.includes('/suspensions')
      );
      expect(req.request.body.scope_kind).toBe('league');
      expect(req.request.body.team_id).toBe(5);
      expect(req.request.body.league_id).toBe(9);
      req.flush({});
    });

    // Laeuft schon eine Sperre auf alle Wettbewerbe, darf es keinen Einstieg
    // geben: Alle Lizenzen stehen dann auf gesperrt, die Auswahl ist leer, der
    // Geltungsbereich zwingend „alle Wettbewerbe" -- der Knopf koennte dort nur
    // ein Duplikat anlegen. Und das Duplikat bekaeme eine leere Liste
    // betroffener Lizenzen, weil write_suspended_status! bereits gesperrte
    // Lizenzen ueberspringt: Das Aufheben der ersten Sperre stellte danach alle
    // Lizenzen wieder her, waehrend die zweite weiter jeden Antrag blockiert.
    it('bietet keinen Einstieg, solange eine Sperre auf alle Wettbewerbe laeuft', () => {
      const { fixture } = renderWithLicense({
        suspensions: [
          {
            id: 1,
            kind: 'application_block',
            scope_kind: 'all',
            team_id: null,
            active: true,
            games_served: 0,
            competition_groups: [],
          },
        ],
      });

      const el = fixture.nativeElement as HTMLElement;
      openTab(fixture, 'sperren');
      expect(el.textContent).toContain('Beantragungssperre aktiv');
      expect(el.querySelector('[data-testid="open-suspend-form"]')).toBeNull();
      // Die Lizenzzeile bietet ihn ebenfalls nicht an, weil die Sperre jede
      // Lizenz erfasst -- der Weg zurueck ist das Aufheben. Die Lizenz selbst
      // muss dabei sichtbar sein, sonst prueft das Fehlen des Knopfs nichts.
      openTab(fixture, 'lizenzen');
      expect(el.textContent).toContain('Team L1');
      expect(
        el.querySelector('[data-testid="open-license-suspend"]')
      ).toBeNull();
    });

    // Der Sammeltext behauptete „keine Lizenz" auch dann, wenn eine offene
    // Lizenz nur von einer Liga- oder Wettbewerbssperre erfasst ist -- sie
    // steht mit ihrem Abzeichen sichtbar weiter oben in derselben Maske.
    it('nennt bei gesperrter Lizenz nicht „keine Lizenz"', () => {
      const { fixture, component } = renderWithLicense({
        suspensions: [
          {
            id: 1,
            scope_kind: 'league',
            league_id: 9,
            team_id: null,
            active: true,
            games_served: 0,
            competition_groups: [],
          },
        ],
      });
      const el = fixture.nativeElement as HTMLElement;
      openTab(fixture, 'sperren');

      (
        el.querySelector('[data-testid="open-suspend-form"]') as HTMLElement
      ).click();
      fixture.detectChanges();

      expect(component.suspendableLicenses).toEqual([]);
      expect(component.hasCurrentSeasonLicense).toBe(true);
      expect(
        el.querySelector('[data-testid="suspend-hint"]')?.textContent
      ).toContain('bereits von einer Sperre erfasst');
    });

    it('nennt ohne Lizenz der laufenden Saison den anderen Satz', () => {
      const { fixture, component } = renderWithLicense({ licenses: [] });
      const el = fixture.nativeElement as HTMLElement;
      openTab(fixture, 'sperren');

      (
        el.querySelector('[data-testid="open-suspend-form"]') as HTMLElement
      ).click();
      fixture.detectChanges();

      expect(component.hasCurrentSeasonLicense).toBe(false);
      expect(
        el.querySelector('[data-testid="suspend-hint"]')?.textContent
      ).toContain('keine offene Lizenz');
    });

    // Beide Wege rendern dieselbe Vorlage. Von der Lizenz aus ohne die
    // Lizenzauswahl -- die Lizenz steht dort schon fest.
    it('rendert dieselbe Maske an der Lizenz, ohne Lizenzauswahl', () => {
      const { fixture, component } = renderWithLicense();
      openTab(fixture, 'lizenzen');

      const el = fixture.nativeElement as HTMLElement;
      (
        el.querySelector('[data-testid="open-license-suspend"]') as HTMLElement
      ).click();
      fixture.detectChanges();

      expect(component.suspendLicenseId).toBe('L1');
      expect(
        el.querySelector('[data-testid="suspend-license-choice"]')
      ).toBeNull();
      // Der Geltungsbereich ist waehlbar, und die Vorbelegung ist die engste
      // Stufe.
      expect(el.querySelector('[data-testid="cancel-suspend"]')).not.toBeNull();
      expect(component.licenseSuspendScope).toBe('team');
    });
  });
  // Der Nachname faellt in der oeffentlichen Ausgabe von Spiel- und
  // Statistikdaten weg (DSGVO Art. 17/21); hier in der Verwaltung steht weiter
  // der volle Name.
  describe('Nachname in der oeffentlichen Anzeige', () => {
    function build(player: Partial<Player>): PlayerEditComponent {
      const component =
        TestBed.createComponent(PlayerEditComponent).componentInstance;
      component.editMode = true;
      component.player = player as Player;
      return component;
    }

    it('bietet den Schalter an, wenn das Profil ihn erlaubt', () => {
      const component = build({ id: 7, can_hide_public_last_name: true });

      expect(component.canHidePublicLastName).toBe(true);
      expect(component.canShowPublicLastName).toBe(false);
    });

    // Anders als bei der Deaktivierung gibt es kein Rollen-Flag, auf das
    // zurueckzufallen waere: Ein Frontend, das vor der API ausgeliefert wird,
    // darf den Schalter nicht anbieten.
    it('bietet ihn ohne das Feld nicht an', () => {
      const component = build({ id: 7 });

      expect(component.canHidePublicLastName).toBe(false);
      expect(component.canShowPublicLastName).toBe(false);
    });

    it('bietet am geschalteten Profil den Gegenknopf an', () => {
      const component = build({
        id: 7,
        can_hide_public_last_name: true,
        public_last_name_hidden_at: '2026-09-22T10:00:00Z',
      });

      expect(component.canShowPublicLastName).toBe(true);
      expect(component.canHidePublicLastName).toBe(false);
    });

    it('schickt den Vermerk mit und uebernimmt die Antwort', () => {
      const component = build({ id: 7, can_hide_public_last_name: true });
      component.hidePublicLastNameReason = '  DSGVO 2026-09-22  ';

      component.hidePublicLastName();
      const req = TestBed.inject(HttpTestingController).expectOne(
        `${environment.apiURL}admin/players/7/hide_public_last_name.json`
      );

      expect(req.request.body).toEqual({ reason: 'DSGVO 2026-09-22' });
      req.flush({
        id: 7,
        can_hide_public_last_name: true,
        public_last_name_hidden_at: '2026-09-22T10:00:00Z',
        public_last_name_hidden_reason: 'DSGVO 2026-09-22',
      });

      expect(component.canShowPublicLastName).toBe(true);
      expect(component.confirmHidePublicLastName).toBe(false);
      expect(component.hidePublicLastNameReason).toBe('');
    });

    // Das Zurueckholen stellt einen auf Antrag entfernten Nachnamen wieder ins
    // Netz. Es bekommt deshalb dieselbe Rueckfrage wie das Weglassen, statt am
    // einzelnen Fehlklick zu haengen.
    it('holt den Nachnamen erst nach der Rueckfrage zurueck', () => {
      const component = build({
        id: 7,
        can_hide_public_last_name: true,
        public_last_name_hidden_at: '2026-09-22T10:00:00Z',
      });

      expect(component.confirmShowPublicLastName).toBe(false);
      component.confirmShowPublicLastName = true;
      component.showPublicLastName();
      TestBed.inject(HttpTestingController)
        .expectOne(
          `${environment.apiURL}admin/players/7/show_public_last_name.json`
        )
        .flush({ id: 7, can_hide_public_last_name: true });

      expect(component.canHidePublicLastName).toBe(true);
      expect(component.canShowPublicLastName).toBe(false);
      expect(component.confirmShowPublicLastName).toBe(false);
    });

    // Die Rueckfrage bleibt bei einer Absage offen, damit ein getippter Vermerk
    // nicht verloren geht. Den Fehlertext zeigt der ErrorInterceptor, und dass
    // er die Maske dabei stehen laesst, sichert error.interceptor.spec.ts --
    // hier haengt kein Interceptor, diese Zusage traegt der Test also nicht.
    it('haelt die Rueckfrage nach einer Absage offen', () => {
      const component = build({ id: 7, can_hide_public_last_name: true });
      component.confirmHidePublicLastName = true;
      component.hidePublicLastNameReason = 'DSGVO 2026-09-22';

      component.hidePublicLastName();
      TestBed.inject(HttpTestingController)
        .expectOne(
          `${environment.apiURL}admin/players/7/hide_public_last_name.json`
        )
        .flush(
          { message: 'Keine Berechtigung.' },
          { status: 403, statusText: 'Forbidden' }
        );

      expect(component.confirmHidePublicLastName).toBe(true);
      expect(component.hidePublicLastNameReason).toBe('DSGVO 2026-09-22');
      expect(component.canHidePublicLastName).toBe(true);
    });
  });

  // Die Maske ist in Reiter geteilt. Geprueft wird hier die Aufteilung selbst:
  // Standard, Sprung per URL, Rechte, Anlegen ohne Leiste und welche
  // Lizenzgruppen offen stehen. Die Inhalte pruefen die Abschnitte oben.
  describe('Reiter', () => {
    function lizenz(id: string, seasonId: string): PlayerLicense {
      return {
        id,
        team_id: 5,
        season_id: seasonId,
        history: [{ created_at: '', license_status: 'erteilt' }],
        team: { id: 5, name: 'Team ' + id },
        league: { id: 9, name: 'Liga ' + id },
      } as unknown as PlayerLicense;
    }

    function render(
      setup: {
        permissions?: Record<string, boolean>;
        params?: Record<string, string>;
        currentSeasonId?: number | null;
        licenses?: PlayerLicense[];
        suspensions?: unknown[];
        reiter?: string;
      } = {}
    ): {
      fixture: ComponentFixture<PlayerEditComponent>;
      el: HTMLElement;
    } {
      if (setup.reiter) {
        queryParamMap$.next(convertToParamMap({ reiter: setup.reiter }));
      }
      TestBed.overrideProvider(ActivatedRoute, {
        useValue: {
          params: of(setup.params ?? { playerId: '7' }),
          queryParamMap: queryParamMap$,
        },
      });
      TestBed.overrideProvider(AssociationService, {
        useValue: {
          seasons$: of([
            { id: 18, name: '2026/2027' },
            { id: 17, name: '2025/2026' },
          ]),
          selectedSeasonId$: of(18),
          realCurrentSeasonId$: of(
            setup.currentSeasonId === undefined ? 18 : setup.currentSeasonId
          ),
        },
      });
      currentUser$.next({
        permissions: setup.permissions ?? {},
      } as unknown as User);

      const fixture = TestBed.createComponent(PlayerEditComponent);
      const component = fixture.componentInstance;
      component.player = {
        id: 7,
        licenses: setup.licenses ?? [],
      } as unknown as Player;
      component.suspensions = (setup.suspensions ??
        []) as unknown as PlayerEditComponent['suspensions'];
      // Ohne checkNoChanges: die Abrufe aus ngOnInit laufen gegen den
      // HttpTestingController und kommen nie an, das ist hier nicht Thema.
      fixture.detectChanges(false);
      return { fixture, el: fixture.nativeElement as HTMLElement };
    }

    function tabIds(el: HTMLElement): string[] {
      return Array.from(el.querySelectorAll('[role="tab"]')).map((t) =>
        (t.getAttribute('data-testid') ?? '').replace('tab-', '')
      );
    }

    it('oeffnet die Spielerdaten als Standard', () => {
      const { el } = render({ permissions: { update_player: true } });

      expect(el.querySelector('[data-testid="tabpanel-daten"]')).not.toBeNull();
      expect(el.querySelector('#first_name')).not.toBeNull();
      expect(el.querySelector('[data-testid="tabpanel-lizenzen"]')).toBeNull();
    });

    it('oeffnet den Reiter aus der URL', () => {
      const { el } = render({
        reiter: 'lizenzen',
        licenses: [lizenz('L1', '18')],
      });

      expect(
        el.querySelector('[data-testid="tabpanel-lizenzen"]')
      ).not.toBeNull();
      expect(el.querySelector('#first_name')).toBeNull();
      expect(el.textContent).toContain('Team L1');
    });

    it('zeigt den Reiter Sperren nur mit dem Recht dazu', () => {
      expect(tabIds(render().el)).toEqual([
        'daten',
        'lizenzen',
        'freigaben',
        'verwaltung',
      ]);
    });

    it('zaehlt am Reiter Sperren die aktiven Sperren', () => {
      const { el } = render({
        permissions: { player_suspend: true },
        suspensions: [
          { id: 1, active: true, kind: 'license_suspension' },
          { id: 2, active: false, kind: 'license_suspension' },
        ],
      });

      expect(tabIds(el)).toContain('sperren');
      expect(
        el.querySelector('[data-testid="tab-sperren"]')?.textContent
      ).toContain('1');
    });

    // Ohne Recht faellt ein ?reiter=sperren auf den Standard zurueck, statt
    // die Maske auf einem Reiter zu oeffnen, den es fuer die Rolle nicht gibt.
    it('faellt ohne Recht von ?reiter=sperren auf die Spielerdaten zurueck', () => {
      const { el } = render({ reiter: 'sperren' });

      expect(el.querySelector('[data-testid="tabpanel-daten"]')).not.toBeNull();
      expect(el.querySelector('[data-testid="open-suspend-form"]')).toBeNull();
    });

    it('legt Duplikat zusammenfuehren in die Verwaltung, nur mit Recht', () => {
      const ohne = render({ reiter: 'verwaltung' }).el;
      expect(ohne.querySelector('a[href*="duplikat"]')).toBeNull();
      // Die Deaktivierung steht fuer jede Rolle da, deshalb gibt es den
      // Reiter auch ohne das Recht zum Zusammenfuehren.
      expect(ohne.textContent).toContain('playerAdmin.edit.clubLeave');
    });

    it('zeigt Duplikat zusammenfuehren mit dem Recht', () => {
      const { el } = render({
        reiter: 'verwaltung',
        permissions: { player_merge: true },
      });
      expect(el.querySelector('a[href*="duplikat"]')).not.toBeNull();
    });

    // Beim Anlegen bliebe nur der Reiter Daten uebrig; eine Leiste mit einem
    // Eintrag waere nur Rauschen.
    it('zeigt beim Anlegen keine Reiterleiste', () => {
      const { el } = render({
        params: { clubId: '3' },
        permissions: { create_player: true, update_player: true },
      });

      expect(el.querySelector('[role="tablist"]')).toBeNull();
      expect(el.querySelector('#first_name')).not.toBeNull();
    });

    describe('Lizenzgruppen', () => {
      function details(el: HTMLElement, testid: string): HTMLDetailsElement {
        return el.querySelector(
          `[data-testid="${testid}"] details`
        ) as HTMLDetailsElement;
      }

      it('laesst die laufende Saison offen und klappt fruehere ein', () => {
        const { el } = render({
          reiter: 'lizenzen',
          licenses: [lizenz('L1', '18'), lizenz('L2', '17')],
        });

        expect(
          el.querySelector('[data-testid="license-group-current"]')?.textContent
        ).toContain('Team L1');
        expect(details(el, 'license-group-17').open).toBe(false);
      });

      it('oeffnet ohne bekannte laufende Saison die neueste Gruppe', () => {
        const { el } = render({
          reiter: 'lizenzen',
          currentSeasonId: null,
          licenses: [lizenz('L1', '18'), lizenz('L2', '17')],
        });

        expect(
          el.querySelector('[data-testid="license-group-current"]')
        ).toBeNull();
        expect(details(el, 'license-group-18').open).toBe(true);
        expect(details(el, 'license-group-17').open).toBe(false);
      });
    });
  });
});
