import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { provideRouter, RouterLink } from '@angular/router';
import {
  RouterTestingHarness,
  RouterTestingModule,
} from '@angular/router/testing';
import { BehaviorSubject, of } from 'rxjs';
import {
  AssociationService,
  DocumentTypeService,
  getTranslocoTestingModule,
  LeagueService,
  SessionService,
} from '@floorball/core';
import { UikitCommonModule } from '@floorball/uikit/common';
import { League, User } from '@floorball/types';
import { LeagueEditComponent } from './league-edit.component';

describe('LeagueEditComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule,
        getTranslocoTestingModule(),
      ],
      declarations: [LeagueEditComponent],
    })
      .overrideTemplate(LeagueEditComponent, '')
      .compileComponents();
  });

  it('should create', () => {
    const fixture = TestBed.createComponent(LeagueEditComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  // Angenommene Spieldauer für Hallenkonflikt und Kalender: optional, gesetzt
  // 15..600 Minuten. 0 hieße „belegt die Halle nicht“, die Warnung schwiege.
  describe('Spieldauer', () => {
    const errGameDuration = 'leagueAdmin.notifications.errGameDuration';

    function leagueWith(duration: number | null | undefined, periods = 3) {
      const fixture = TestBed.createComponent(LeagueEditComponent);
      const component = fixture.componentInstance;
      component.newLeague();

      let league!: League;
      component.league$?.subscribe((l) => (league = l));
      league.game_duration_minutes = duration;
      league.periods = periods;
      return { component, league };
    }

    it('lässt das Feld leer und nimmt ganze Minuten von 15 bis 600', () => {
      for (const value of [null, undefined, 15, 55, 600]) {
        const { component, league } = leagueWith(value);
        expect(component.errorMsg(league)).not.toContain(errGameDuration);
      }
    });

    it('meldet 0, zu kleine, zu große und gebrochene Werte', () => {
      for (const value of [0, 10, 601, 55.5]) {
        const { component, league } = leagueWith(value);
        expect(component.errorMsg(league)).toContain(errGameDuration);
      }
    });

    it('nennt als Vorgabe 120 Minuten ab 3 Abschnitten, sonst 60', () => {
      const { component, league } = leagueWith(null, 3);
      expect(component.fallbackGameDuration(league)).toBe(120);
      league.periods = 2;
      expect(component.fallbackGameDuration(league)).toBe(60);
    });
  });

  // „Lizenzen kostenfrei“ (api#1005) kommt nur über die Verwaltungsliste und
  // nur für bundesweite Admins. Die öffentliche Liga-Antwort hat es nicht.
  describe('Lizenzen kostenfrei', () => {
    function component() {
      return TestBed.createComponent(LeagueEditComponent).componentInstance;
    }

    it('übernimmt den Wert aus der Verwaltungsliste', () => {
      const c = component();
      c.allLeagues = [{ id: 7, license_fee_exempt: true } as League];
      const league = c.withAdminOnlyFields({ id: 7 } as League);
      expect(league.license_fee_exempt).toBeTrue();
    });

    it('lässt das Feld weg, wenn die Liste es nicht liefert (kein Admin)', () => {
      const c = component();
      c.allLeagues = [{ id: 7 } as League];
      const league = c.withAdminOnlyFields({ id: 7 } as League);
      expect('license_fee_exempt' in league).toBeFalse();
    });

    it('zeigt das Feld nur bundesweiten Admins', () => {
      const user$ = new BehaviorSubject<User | null>(null);
      TestBed.overrideProvider(SessionService, {
        useValue: { currentUser$: user$ } as unknown as SessionService,
      });
      const c = component();
      c.ngOnInit();
      expect(c.isFederalAdmin).toBeFalse();

      user$.next({
        permissions: { menu_item_league_admin: true },
      } as unknown as User);
      expect(c.isFederalAdmin).toBeFalse();

      user$.next({
        permissions: { menu_item_game_operation_admin: true },
      } as unknown as User);
      expect(c.isFederalAdmin).toBeTrue();
    });
  });

  // Das Mindestalter ist optional, gesetzt aber 1..99 - dieselben Grenzen wie
  // in der API-Validierung. Geprueft wird nur diese eine Meldung, damit der
  // Test nicht an den uebrigen Pflichtfeldern haengt.
  describe('errorMsg: Mindestalter', () => {
    const errMinimumAge = 'leagueAdmin.notifications.errMinimumAge';
    const errBadInput = 'leagueAdmin.notifications.errMinimumAgeBadInput';

    function errorsFor(minimumAge: number | null | undefined): string[] {
      const fixture = TestBed.createComponent(LeagueEditComponent);
      const component = fixture.componentInstance;
      component.newLeague();

      let league!: League;
      component.league$?.subscribe((l) => (league = l));
      league.minimum_age = minimumAge;

      return component.errorMsg(league);
    }

    it('meldet nichts, wenn das Feld leer bleibt', () => {
      expect(errorsFor(null)).not.toContain(errMinimumAge);
      expect(errorsFor(undefined)).not.toContain(errMinimumAge);
    });

    it('laesst ganze Zahlen von 1 bis 99 zu', () => {
      expect(errorsFor(1)).not.toContain(errMinimumAge);
      expect(errorsFor(15)).not.toContain(errMinimumAge);
      expect(errorsFor(99)).not.toContain(errMinimumAge);
    });

    it('meldet 0, negative, zu grosse und gebrochene Werte', () => {
      expect(errorsFor(0)).toContain(errMinimumAge);
      expect(errorsFor(-1)).toContain(errMinimumAge);
      expect(errorsFor(100)).toContain(errMinimumAge);
      expect(errorsFor(15.5)).toContain(errMinimumAge);
    });

    // Text im Zahlenfeld kommt im Modell als null an, sieht also aus wie
    // "keine Untergrenze", steht aber sichtbar im Feld. Ohne die native
    // Auskunft des Feldes wuerde der Editor still das Gegenteil speichern.
    it('meldet eine Eingabe, die der Browser nicht als Zahl lesen kann', () => {
      const fixture = TestBed.createComponent(LeagueEditComponent);
      const component = fixture.componentInstance;
      component.newLeague();

      let league!: League;
      component.league$?.subscribe((l) => (league = l));
      league.minimum_age = null;
      component.onMinimumAgeInput({
        validity: { badInput: true },
      } as HTMLInputElement);

      expect(component.errorMsg(league)).toContain(errBadInput);
    });

    it('vergisst die unlesbare Eingabe, sobald das Feld wieder lesbar ist', () => {
      const fixture = TestBed.createComponent(LeagueEditComponent);
      const component = fixture.componentInstance;
      component.newLeague();

      let league!: League;
      component.league$?.subscribe((l) => (league = l));
      component.onMinimumAgeInput({
        validity: { badInput: true },
      } as HTMLInputElement);
      component.onMinimumAgeInput({
        validity: { badInput: false },
      } as HTMLInputElement);
      league.minimum_age = 15;

      expect(component.errorMsg(league)).not.toContain(errMinimumAge);
      expect(component.errorMsg(league)).not.toContain(errBadInput);
    });
  });

  // Die Overage-Regel lockert nur einen Stichtag "geboren ab"; dieselbe
  // Bedingung prueft die API (League#female_overage_needs_born_from_deadline).
  describe('Altersklasse (api#1064)', () => {
    const errReason = 'leagueAdmin.notifications.errAgeLimitOverrideReason';

    function setupLeague(changes: Partial<League>) {
      const component =
        TestBed.createComponent(LeagueEditComponent).componentInstance;
      component.newLeague();
      let league!: League;
      component.league$?.subscribe((l) => (league = l));
      Object.assign(league, changes);
      return { component, league };
    }

    it('sperrt die Grenzen, solange sie aus der Altersklasse kommen', () => {
      const { component, league } = setupLeague({
        age_limits_from_class: true,
        age_limit_override: false,
      });
      expect(component.ageLimitsLocked(league)).toBeTrue();
      league.age_limit_override = true;
      expect(component.ageLimitsLocked(league)).toBeFalse();
      league.age_limits_from_class = false;
      league.age_limit_override = false;
      expect(component.ageLimitsLocked(league)).toBeFalse();
    });

    it('verlangt bei einer Ausnahme eine Begründung', () => {
      const { component, league } = setupLeague({
        age_limit_override: true,
        age_limit_override_reason: '  ',
      });
      expect(component.errorMsg(league)).toContain(errReason);
      league.age_limit_override_reason = 'Sonderregel des LV';
      expect(component.errorMsg(league)).not.toContain(errReason);
    });
  });

  // Feldgröße als Pflicht, wo die API sie verlangt (api#1077 Teil 2).
  describe('Feldgröße (api#1077)', () => {
    const errFieldSize = 'leagueAdmin.notifications.errFieldSize';

    function setupLeague(changes: Partial<League>) {
      const component =
        TestBed.createComponent(LeagueEditComponent).componentInstance;
      component.newLeague();
      let league!: League;
      component.league$?.subscribe((l) => (league = l));
      Object.assign(league, changes);
      return { component, league };
    }

    it('verlangt die Feldgröße bei einer Liga mit Modus ohne Quellligen', () => {
      const { component, league } = setupLeague({
        league_modus: 'league',
        field_size: '',
        league_ids_preround: [],
        league_id_preround: null,
      });
      expect(component.fieldSizeRequired(league)).toBeTrue();
      expect(component.errorMsg(league)).toContain(errFieldSize);
      league.field_size = 'KF';
      expect(component.errorMsg(league)).not.toContain(errFieldSize);
    });

    it('lässt die Feldgröße bei einer Fortführung frei', () => {
      const { component, league } = setupLeague({
        league_modus: 'playoff',
        field_size: '',
        league_ids_preround: [7],
        league_id_preround: 7,
      });
      expect(component.fieldSizeRequired(league)).toBeFalse();
      expect(component.errorMsg(league)).not.toContain(errFieldSize);
    });

    it('lässt die Feldgröße bei einer Altliga und ohne Modus frei', () => {
      const { component, league } = setupLeague({
        league_modus: 'league',
        field_size: '',
        legacy_league: true,
      });
      expect(component.fieldSizeRequired(league)).toBeFalse();
      league.legacy_league = false;
      league.league_modus = '';
      expect(component.fieldSizeRequired(league)).toBeFalse();
      expect(component.errorMsg(league)).not.toContain(errFieldSize);
    });
  });

  describe('errorMsg: Overage-Regel', () => {
    const errFemaleOverage = 'leagueAdmin.notifications.errFemaleOverage';

    function errorsFor(changes: Partial<League>): string[] {
      const fixture = TestBed.createComponent(LeagueEditComponent);
      const component = fixture.componentInstance;
      component.newLeague();

      let league!: League;
      component.league$?.subscribe((l) => (league = l));
      Object.assign(league, changes);

      return component.errorMsg(league);
    }

    it('meldet nichts ohne Overage-Regel', () => {
      expect(errorsFor({ female_overage_years: null })).not.toContain(
        errFemaleOverage
      );
    });

    it('akzeptiert die Regel mit Stichtag geboren ab', () => {
      expect(
        errorsFor({
          female_overage_years: 1,
          before_deadline: false,
          deadline: '2014-01-01',
        })
      ).not.toContain(errFemaleOverage);
    });

    it('lehnt die Regel bei geboren bis oder ohne Stichtag ab', () => {
      expect(
        errorsFor({
          female_overage_years: 1,
          before_deadline: true,
          deadline: '2014-01-01',
        })
      ).toContain(errFemaleOverage);
      expect(
        errorsFor({
          female_overage_years: 1,
          before_deadline: false,
          deadline: undefined,
        })
      ).toContain(errFemaleOverage);
    });
  });

  describe('Vorrunden-Ligen', () => {
    function setup(): { component: LeagueEditComponent; league: League } {
      const component =
        TestBed.createComponent(LeagueEditComponent).componentInstance;
      component.otherLeagues = [
        { id: 7, name: 'Staffel A', game_operation_name: 'FVB' },
        { id: 8, name: 'Staffel B', game_operation_name: 'FVB' },
        { id: 9, name: 'Andere', game_operation_name: '' },
      ] as League[];
      return { component, league: { has_preround: false } as League };
    }

    it('liest den Altstand mit nur league_id_preround', () => {
      const { component, league } = setup();
      league.league_id_preround = 7;
      expect(component.preroundIds(league)).toEqual([7]);
    });

    it('fuegt hinzu, haelt league_id_preround auf der ersten und blendet Gewaehltes aus', () => {
      const { component, league } = setup();
      component.addPreroundLeague(league, 8);
      component.addPreroundLeague(league, '7');
      component.addPreroundLeague(league, 8);
      component.addPreroundLeague(league, null);

      expect(league.league_ids_preround).toEqual([8, 7]);
      expect(league.league_id_preround).toBe(8);
      expect(
        component.availablePreroundLeagues(league).map((l) => l.id)
      ).toEqual([9]);
      expect(component.preroundLeagueLabel(7)).toBe('Staffel A (FVB)');
      expect(component.preroundLeagueLabel(99)).toBe('#99');
    });

    it('meldet fehlende Quellligen nur fuer Arten, die sie brauchen (api#1065)', () => {
      const { component, league } = setup();
      league.continuation_type = 'playoff';
      expect(component.continuationNeedsSources(league)).toBeTrue();

      component.addPreroundLeague(league, 7);
      expect(component.continuationNeedsSources(league)).toBeFalse();

      component.removePreroundLeague(league, 7);
      league.continuation_type = 'trophy';
      expect(component.continuationNeedsSources(league)).toBeFalse();

      league.continuation_type = null;
      expect(component.continuationNeedsSources(league)).toBeFalse();
    });

    it('setzt die Uebernahme zurueck, wenn die letzte Vorrunde entfernt wird', () => {
      const { component, league } = setup();
      component.addPreroundLeague(league, 7);
      component.addPreroundLeague(league, 8);
      league.preround_point_modus = 'full';
      league.preround_transfer_scope = 'goals';

      component.removePreroundLeague(league, 7);
      expect(league.league_id_preround).toBe(8);
      expect(league.preround_point_modus).toBe('full');

      component.removePreroundLeague(league, 8);
      expect(league.league_ids_preround).toEqual([]);
      expect(league.league_id_preround).toBeNull();
      expect(league.preround_point_modus).toBeNull();
      expect(league.preround_transfer_scope).toBeNull();
    });
  });

  // Reiter mit echtem Template. Die Dienste liefern nur, was die Ansicht zum
  // Aufbauen braucht.
  describe('Reiter', () => {
    const existing = {
      id: 5,
      game_operation_id: 1,
      name: 'Testliga',
      short_name: 'TL',
      order_key: '1',
      league_modus: 'league',
      league_class_id: 'll',
      age_group: 'Herren',
      field_size: 'GF',
      periods: 3,
      period_length: 20,
      overtime_length: 10,
      qualifications: [],
      required_documents: [],
    } as unknown as League;

    let league: League;
    let harness: RouterTestingHarness;

    async function open(url: string): Promise<void> {
      league = { ...existing };
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [
          CommonModule,
          FormsModule,
          HttpClientTestingModule,
          UikitCommonModule,
          RouterLink,
          getTranslocoTestingModule(),
        ],
        declarations: [LeagueEditComponent],
        providers: [
          provideRouter([
            { path: 'ligen/neu', component: LeagueEditComponent },
            { path: 'ligen/:leagueId', component: LeagueEditComponent },
          ]),
          {
            provide: LeagueService,
            useValue: {
              getAdminLeagues: () => of([{ id: 1, name: 'FD', leagues: [] }]),
              getSingleLeague: () => of(league),
            },
          },
          {
            provide: DocumentTypeService,
            useValue: { adminGetDocumentTypes: () => of([]) },
          },
          { provide: AssociationService, useValue: { associations$: of([]) } },
        ],
      }).compileComponents();
      harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(url, LeagueEditComponent);
      harness.detectChanges();
    }

    function tab(id: string): HTMLElement | null {
      return harness.routeNativeElement!.querySelector(
        `[data-testid="tab-${id}"]`
      );
    }

    function panel(): HTMLElement {
      return harness.routeNativeElement!.querySelector('[role="tabpanel"]')!;
    }

    it('oeffnet die Liga mit den Hauptdaten', async () => {
      await open('/ligen/5');
      expect(panel().getAttribute('data-testid')).toBe('tabpanel-liga');
      expect(panel().querySelector('[name="league_modus"]')).not.toBeNull();
      expect(panel().querySelector('[name="before_deadline"]')).toBeNull();
      expect(panel().querySelector('[name="table_modus"]')).toBeNull();
      expect(panel().querySelector('[name="direct_comparison"]')).toBeNull();
    });

    it('oeffnet den Reiter aus der URL', async () => {
      await open('/ligen/5?reiter=modus');
      expect(panel().getAttribute('data-testid')).toBe('tabpanel-modus');
      expect(
        panel().querySelector('[name="preround_league_add"]')
      ).not.toBeNull();
      // Tabellenregeln stehen mit im Modus-Reiter.
      expect(panel().querySelector('[name="table_modus"]')).not.toBeNull();
      expect(
        panel().querySelector('[name="direct_comparison"]')
      ).not.toBeNull();
    });

    it('zeigt mehrere Vorrunden-Ligen und die Uebernahmestufe', async () => {
      existing.league_ids_preround = [7, 8];
      existing.preround_point_modus = 'full';
      try {
        await open('/ligen/5?reiter=modus');
        expect(
          panel().querySelectorAll('[data-testid="preround-league"]').length
        ).toBe(2);
        expect(
          panel().querySelector('[name="preround_transfer_scope"]')
        ).not.toBeNull();
      } finally {
        delete existing.league_ids_preround;
        delete existing.preround_point_modus;
      }
    });

    it('bietet Logo und Banner nur fuer eine gespeicherte Liga an', async () => {
      await open('/ligen/5');
      expect(tab('medien')).not.toBeNull();

      await open('/ligen/neu?reiter=medien');
      expect(tab('medien')).toBeNull();
      expect(panel().getAttribute('data-testid')).toBe('tabpanel-liga');
    });

    it('markiert den Reiter mit dem fehlenden Pflichtfeld', async () => {
      await open('/ligen/5');
      expect(tab('regeln')!.className).not.toContain('!text-red-600');

      // Wie eine Eingabe im Formular: ohne markForCheck erreicht der Durchlauf
      // die Ansicht unter dem Harness-Wurzelelement nicht.
      league.periods = 0;
      harness.routeDebugElement!.injector.get(ChangeDetectorRef).markForCheck();
      harness.detectChanges();

      expect(tab('regeln')!.className).toContain('!text-red-600');
      expect(tab('liga')!.className).not.toContain('!text-red-600');
      expect(tab('modus')!.className).not.toContain('!text-red-600');
    });

    // Der Reiterwechsel zerstoert das Feld samt unlesbarem Text, das Modell
    // bleibt null. Die Sperre muss bleiben, sonst wuerde still "keine
    // Untergrenze" gespeichert.
    it('haelt die unlesbare Mindestalter-Eingabe ueber den Reiterwechsel fest', async () => {
      await open('/ligen/5?reiter=regeln');
      const component = harness.routeDebugElement!
        .componentInstance as LeagueEditComponent;
      component.onMinimumAgeInput({
        validity: { badInput: true },
      } as HTMLInputElement);
      harness.detectChanges();

      tab('liga')!.click();
      await harness.fixture.whenStable();
      harness.detectChanges();

      expect(panel().getAttribute('data-testid')).toBe('tabpanel-liga');
      expect(component.error(league)).toBeTrue();
      expect(tab('regeln')!.className).toContain('!text-red-600');
      expect(harness.routeNativeElement!.textContent).toContain(
        'leagueAdmin.notifications.errMinimumAgeBadInput'
      );
    });

    // Zurueck im Reiter ist das Feld leer, und ein leeres Zahlenfeld loest
    // kein input aus. Verwerfen ist der einzige Weg zu "keine Untergrenze".
    it('laesst die unlesbare Eingabe nach dem Reiterwechsel verwerfen', async () => {
      await open('/ligen/5?reiter=regeln');
      const component = harness.routeDebugElement!
        .componentInstance as LeagueEditComponent;
      component.onMinimumAgeInput({
        validity: { badInput: true },
      } as HTMLInputElement);
      harness.detectChanges();

      tab('liga')!.click();
      await harness.fixture.whenStable();
      harness.detectChanges();
      tab('regeln')!.click();
      await harness.fixture.whenStable();
      harness.detectChanges();

      const field = panel().querySelector<HTMLInputElement>(
        '[name="minimum_age"]'
      )!;
      expect(field.value).toBe('');
      expect(component.error(league)).toBeTrue();

      harness
        .routeNativeElement!.querySelector<HTMLButtonElement>(
          '[data-testid="discard-minimum-age"]'
        )!
        .click();
      harness.detectChanges();

      expect(component.error(league)).toBeFalse();
      expect(league.minimum_age).toBeNull();
      expect(
        harness.routeNativeElement!.querySelector(
          '[data-testid="discard-minimum-age"]'
        )
      ).toBeNull();
      expect(harness.routeNativeElement!.textContent).toContain(
        'leagueAdmin.edit.saveChanges'
      );
    });
  });

  // Ligagruppen der Navigation (fe#724): nur die des gewählten Spielbetriebs,
  // und beim Wechsel des Spielbetriebs fällt eine fremde Gruppe heraus.
  describe('Ligagruppe', () => {
    function setup() {
      const component =
        TestBed.createComponent(LeagueEditComponent).componentInstance;
      component.permittedGameOperations = [
        {
          id: 1,
          leagues: [],
          league_groups: [
            { id: 10, game_operation_id: 1, name: 'Trophys', league_count: 0 },
          ],
        },
        { id: 2, leagues: [], league_groups: [] },
      ] as unknown as typeof component.permittedGameOperations;
      return component;
    }

    it('bietet die Gruppen des gewählten Spielbetriebs an', () => {
      const component = setup();
      const league = { game_operation_id: '1' } as unknown as League;
      expect(component.leagueGroupOptions(league).map((g) => g.id)).toEqual([
        10,
      ]);
    });

    it('leert die Gruppe beim Wechsel in einen anderen Spielbetrieb', () => {
      const component = setup();
      const league = {
        game_operation_id: 2,
        league_group_id: 10,
      } as unknown as League;
      component.onGameOperationChange(league);
      expect(league.league_group_id).toBeNull();
    });

    it('behält die Gruppe, wenn sie zum Spielbetrieb passt', () => {
      const component = setup();
      const league = {
        game_operation_id: 1,
        league_group_id: 10,
      } as unknown as League;
      component.onGameOperationChange(league);
      expect(league.league_group_id).toBe(10);
    });
  });
});
