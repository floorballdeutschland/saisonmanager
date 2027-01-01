import { TestBed } from '@angular/core/testing';

import { LicenseTeamDetailComponent } from './license-team-detail.component';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { FormsModule } from '@angular/forms';
import { getTranslocoTestingModule } from '@floorball/core';
import { UikitCommonModule } from '@floorball/uikit/common';
import {
  LicenseDocument,
  LicenseHash,
  PlayerWithLicense,
} from '@floorball/types';
import { AssociationService } from '@floorball/core';
import { GfPersonAddressComponent } from './gf-person-address/gf-person-address.component';
import { NEVER, Observable, of } from 'rxjs';

describe('LicenseTeamDetailComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule,
        getTranslocoTestingModule(),
      ],
      declarations: [LicenseTeamDetailComponent, GfPersonAddressComponent],
    }).compileComponents();
  });

  it('should create', () => {
    const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  // Ob ein `per_season`-Dokument vorliegt, entscheidet die LAUFENDE Saison:
  // Der Upload von dieser Maske aus wird mit ihr gestempelt
  // (Admin::LicenseDocumentsController#create). Hinge die Prüfung stattdessen
  // am Saison-Umschalter der Seitenleiste, zählte nach einem Blick ins Archiv
  // einer Vorsaison deren Zustimmung als vorliegend -- der Verein lüde nichts
  // nach, und die API lehnte den Antrag später ab.
  describe('getDoc', () => {
    const dokumente = [
      { id: 1, document_type: 'parental_consent', season_id: 17 },
      { id: 2, document_type: 'parental_consent', season_id: 18 },
      { id: 3, document_type: 'passport', season_id: 16 },
    ] as LicenseDocument[];

    /**
     * Eigenes TestBed: Die Saison kommt über den Verbandsdienst in ngOnInit und
     * wird bewusst nicht am Feld gesetzt -- geprüft ist sonst die Rechenregel
     * und nicht die Verdrahtung, und nur die war der Fehler.
     */
    function build(
      laufend: Observable<number | null>
    ): LicenseTeamDetailComponent {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          RouterTestingModule,
          getTranslocoTestingModule(),
        ],
        declarations: [LicenseTeamDetailComponent, GfPersonAddressComponent],
        providers: [
          {
            // Der Umschalter steht auf einer Vorsaison, die laufende ist 18.
            provide: AssociationService,
            useValue: {
              selectedSeasonId$: of(17),
              realCurrentSeasonId$: laufend,
            },
          },
        ],
      });

      const component = TestBed.createComponent(
        LicenseTeamDetailComponent
      ).componentInstance;
      component.licenseHash = {
        document_types: [
          { key: 'parental_consent', validity: 'per_season' },
          { key: 'passport', validity: 'once' },
        ],
      } as unknown as LicenseHash;
      component.documents = { 7: dokumente };
      component.ngOnInit();

      return component;
    }

    it('nimmt das Dokument der laufenden Saison, nicht der gewählten', () => {
      const component = build(of(18));

      expect(component.getDoc(7, 'parental_consent')?.id).toBe(2);
    });

    // `once` gilt saisonübergreifend -- der Saisonfilter darf hier gar nicht
    // erst greifen, sonst forderte die Maske einen Spielerpass jede Saison neu.
    it('lässt eine Dokumentart ohne Saisonbindung unberührt', () => {
      const component = build(of(18));

      expect(component.getDoc(7, 'passport')?.id).toBe(3);
    });

    // Solange `init` nicht geantwortet hat, steht die laufende Saison nicht
    // fest. Ohne den Riegel in #getDoc fiele die Prüfung auf den Zweig ohne
    // Saison zurück und meldete die Zustimmung der VORsaison als vorliegend --
    // und beantwortet `init` gar nicht, bliebe es dabei.
    it('meldet bei unbekannter Saison kein per_season-Dokument als vorliegend', () => {
      const component = build(NEVER);

      expect(component.currentSeasonId).toBeNull();
      expect(component.getDoc(7, 'parental_consent')).toBeUndefined();
      expect(component.getDoc(7, 'passport')?.id).toBe(3);
    });
  });

  // Der Upload der Elternzustimmung wurde vorher bei jeder minderjährigen
  // Person eingefordert, auch in Ligen, die sie gar nicht verlangen.
  describe('needsConsentFor', () => {
    function setup(
      requiredDocuments: string[] | undefined,
      flag = false
    ): {
      component: LicenseTeamDetailComponent;
      player: PlayerWithLicense;
    } {
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      const component = fixture.componentInstance;
      component.licenseHash = {
        parental_consent_required: flag,
      } as LicenseHash;
      const player = {
        id: 1,
        birthdate: '2012-05-04',
        required_documents: requiredDocuments,
      } as unknown as PlayerWithLicense;
      return { component, player };
    }

    it('fordert die Zustimmung, wenn die Liga sie verlangt', () => {
      const { component, player } = setup(['parental_consent'], true);

      expect(component.needsConsentFor(player)).toBe(true);
    });

    it('fordert sie nicht ohne Liga-Pflicht, auch bei Minderjährigen', () => {
      const { component, player } = setup([]);

      expect(component.needsConsentFor(player)).toBe(false);
    });

    it('greift ohne aufgelöste Liste auf das Liga-Flag zurück', () => {
      const withFlag = setup(undefined, true);
      expect(withFlag.component.needsConsentFor(withFlag.player)).toBe(true);

      const withoutFlag = setup(undefined);
      expect(withoutFlag.component.needsConsentFor(withoutFlag.player)).toBe(
        false
      );
    });
  });

  // Der Datenschutz-Hinweis nennt die Liga, die die Zustimmung verlangt. Ohne
  // sie las sich der Block wie eine Aussage über die 1. und 2. Bundesliga,
  // obwohl ihn auf Produktion auch Regionalligen auslösen.
  describe('parentalConsentLeagueName', () => {
    function componentWith(hash: Partial<LicenseHash>) {
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      fixture.componentInstance.licenseHash = hash as LicenseHash;
      return fixture.componentInstance;
    }

    it('gibt den Namen der auslösenden Liga zurück', () => {
      const component = componentWith({
        parental_consent_required: true,
        parental_consent_league: { id: 7, name: 'Regionalliga Bayern' },
      });

      expect(component.parentalConsentLeagueName).toBe('Regionalliga Bayern');
    });

    it('gibt null zurück, solange die API die Liga nicht mitliefert', () => {
      const component = componentWith({ parental_consent_required: true });

      expect(component.parentalConsentLeagueName).toBeNull();
    });
  });

  // Der Express-Hinweis nennt die Liga, wegen der die Expresslizenz möglich ist.
  // Das kann eine Pokal-Liga sein, deren Verband der Verein im Formular sonst
  // nirgends sieht (api#455).
  describe('expressLicenseLeagueName', () => {
    function componentWith(hash: Partial<LicenseHash>) {
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      fixture.componentInstance.licenseHash = hash as LicenseHash;
      return fixture.componentInstance;
    }

    it('gibt den Namen der erlaubenden Liga zurück', () => {
      const component = componentWith({
        express_license_enabled: true,
        express_license_league: { id: 12, name: 'FD-Pokal' },
      });

      expect(component.expressLicenseLeagueName).toBe('FD-Pokal');
    });

    it('gibt null zurück, solange die API die Liga nicht mitliefert', () => {
      const component = componentWith({ express_license_enabled: true });

      expect(component.expressLicenseLeagueName).toBeNull();
    });
  });

  // Der Getter allein sagt nichts über das, was der Verein liest. Bricht die
  // Verdrahtung Template ↔ i18n-Schlüssel ↔ Platzhalter, verschwindet der
  // Liganame lautlos: Bei einem Platzhalter, der nicht `league` heißt, rendert
  // der Satz als "Möglich ist sie wegen der Liga ." und in Produktion protokolliert
  // Transloco das nicht einmal (`logMissingKey: false`). Genau die Angabe, um die
  // es in diesem Fix geht, wäre dann weg, und die Getter-Specs bleiben grün.
  //
  // Die Übersetzung wird global gestellt (`de: { licenseAdmin: … }`), nicht als
  // Scope-Schlüssel `'admin/license/de'`: Letzteres bleibt in diesem TestBed
  // unaufgelöst, weil die Komponente hier ohne ihr Modul und damit ohne dessen
  // TRANSLOCO_SCOPE steht.
  describe('Express-Hinweis im Formular', () => {
    function render(hash: Partial<LicenseHash>): string {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          RouterTestingModule,
          // Das Template braucht die Pipes aus dem UIKit (sortPlayers und
          // Nachbarn) und ngModel fuer die Formularfelder. Die Getter-Specs oben
          // rendern nicht und kommen ohne beides aus.
          UikitCommonModule,
          FormsModule,
          getTranslocoTestingModule({
            de: {
              licenseAdmin: {
                teamDetail: {
                  expressLeagueHint: 'Zuständig ist {{league}}.',
                },
              },
            },
          }),
        ],
        declarations: [LicenseTeamDetailComponent, GfPersonAddressComponent],
      });
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      // ngOnInit lädt nichts: ohne teamId-Param im Router bleibt
      // loadUserLicenses() aus, der Hash kommt hier direkt aus dem Test.
      fixture.componentInstance.licenseHash = {
        team: { id: 1, name: 'Musterstadt' },
        current_requests: [],
        other_players: [],
        ...hash,
      } as unknown as LicenseHash;
      fixture.detectChanges();
      return fixture.nativeElement.textContent ?? '';
    }

    it('nennt die Liga im Hinweis, mit aufgeloestem Platzhalter', () => {
      const text = render({
        express_license_enabled: true,
        express_license_league: { id: 12, name: 'FD-Pokal' },
      });

      expect(text).toContain('Zuständig ist FD-Pokal.');
      // Ein vertippter Schlüsselpfad rendert den rohen Punktpfad in die Seite.
      // Nur auf diesen einen Schlüssel prüfen: Der Test stellt bewusst nur ihn
      // bereit, alle übrigen Schlüssel der Seite stehen hier erwartungsgemäß roh.
      expect(text).not.toContain('expressLeagueHint');
    });

    // Der Hinweis hängt am Express-Häkchen, nicht am Liga-Feld. Stellt jemand das
    // äußere @if später auf expressLicenseLeagueName um, stünde die Ligazeile im
    // Formular, ohne dass die Expresslizenz überhaupt angeboten wird.
    it('zeigt den Hinweis nicht, wenn keine Liga die Expresslizenz erlaubt', () => {
      const text = render({
        express_license_enabled: false,
        express_license_league: { id: 12, name: 'FD-Pokal' },
      });

      expect(text).not.toContain('FD-Pokal');
    });
  });

  // Beantragt der Verein für einen Spieler, der vor seinem Transfer schon für
  // diese Mannschaft lizenziert war, reaktiviert der Antrag diese Lizenz
  // (api#760). Das ist kostenfrei und nie eine Expresslizenz.
  describe('Reaktivierung nach Transfer', () => {
    function build(): {
      fixture: ReturnType<
        typeof TestBed.createComponent<LicenseTeamDetailComponent>
      >;
      component: LicenseTeamDetailComponent;
    } {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          RouterTestingModule,
          UikitCommonModule,
          FormsModule,
          getTranslocoTestingModule({
            de: {
              licenseAdmin: {
                teamDetail: {
                  reactivationHint: 'Reaktivierung ohne Gebühr',
                  expressLabel: 'Als Expresslizenz beantragen',
                },
              },
            },
          }),
        ],
        declarations: [LicenseTeamDetailComponent, GfPersonAddressComponent],
      });
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      fixture.componentInstance.licenseHash = {
        team: { id: 1, name: 'Musterstadt' },
        current_requests: [],
        express_license_enabled: true,
        other_players: [
          {
            id: 7,
            last_name: 'Zurück',
            first_name: 'Kehrer',
            reactivation: true,
          },
          { id: 8, last_name: 'Neu', first_name: 'Ling' },
        ],
      } as unknown as LicenseHash;
      return { fixture, component: fixture.componentInstance };
    }

    it('zeigt den Hinweis und keine Expressoption für eine Reaktivierung', () => {
      const { fixture, component } = build();
      component.playerId = 7;
      fixture.detectChanges();
      const text = fixture.nativeElement.textContent ?? '';

      expect(component.selectedIsReactivation).toBe(true);
      expect(text).toContain('Reaktivierung ohne Gebühr');
      expect(text).not.toContain('Als Expresslizenz beantragen');
    });

    it('bietet für einen gewöhnlichen Antrag weiter die Expresslizenz an', () => {
      const { fixture, component } = build();
      component.playerId = 8;
      fixture.detectChanges();
      const text = fixture.nativeElement.textContent ?? '';

      expect(component.selectedIsReactivation).toBe(false);
      expect(text).toContain('Als Expresslizenz beantragen');
      expect(text).not.toContain('Reaktivierung ohne Gebühr');
    });

    // Ein vorher für einen anderen Spieler gesetztes Häkchen darf nicht mit
    // der Reaktivierung verschickt werden, sonst lehnt die API mit 422 ab.
    it('schickt eine Reaktivierung nie als Expresslizenz', () => {
      const { component } = build();
      const create = spyOn(
        component['_clubService'],
        'userCreateLicenseRequest'
      ).and.returnValue(NEVER);
      component.playerId = 7;
      component.expressLicense = true;

      component.createLicenseRequest();

      expect(create.calls.mostRecent().args[2]).toBe(false);
    });
  });

  // Zweitlizenz-Antrag im SM (api#1063): Vorabprüfung, Pflicht-Rolle, kein
  // Express.
  describe('Zweitlizenz-Antrag', () => {
    function build(enabled = true) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          RouterTestingModule,
          UikitCommonModule,
          FormsModule,
          getTranslocoTestingModule({ de: {} }),
        ],
        declarations: [LicenseTeamDetailComponent, GfPersonAddressComponent],
      });
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      const component = fixture.componentInstance;
      component.teamId = 1;
      component.licenseHash = {
        team: { id: 1, name: 'Musterstadt' },
        current_requests: [],
        express_license_enabled: true,
        gf_requests_enabled: enabled,
        other_players: [{ id: 8, last_name: 'Neu', first_name: 'Ling' }],
      } as unknown as LicenseHash;
      const http = TestBed.inject(HttpTestingController);
      return { fixture, component, http };
    }

    it('prüft vorab, verlangt die Rolle und schickt sie mit, Express bleibt möglich', () => {
      const { component, http } = build();
      component.playerId = 8;
      component.expressLicense = true;
      component.onPlayerChange();
      http
        .expectOne((r) =>
          r.url.includes('user/players/8/gf_second_license_check.json')
        )
        .flush({
          second_license: true,
          existing: { license_id: 'a', team_name: 'Team A', status: 'erteilt' },
          blocked: [],
          consents: ['Person', 'SBK'],
        });

      expect(component.gfSecondLicense).toBeTrue();
      expect(component.expressLicense).toBeTrue();
      expect(component.submitDisabled).toBeTrue();

      component.gfRole = 'zweitlizenz';
      expect(component.submitDisabled).toBeFalse();

      const create = spyOn(
        component['_clubService'],
        'userCreateLicenseRequest'
      ).and.returnValue(NEVER);
      component.createLicenseRequest();
      expect(create.calls.mostRecent().args[2]).toBeTrue();
      expect(create.calls.mostRecent().args[5]).toBe('zweitlizenz');
    });

    it('sperrt den Antrag bei Hinderungsgründen', () => {
      const { component, http } = build();
      component.playerId = 8;
      component.onPlayerChange();
      http
        .expectOne((r) => r.url.includes('gf_second_license_check'))
        .flush({
          second_license: true,
          blocked: ['Kontingent erschöpft'],
          consents: [],
        });
      component.gfRole = 'erstlizenz';
      expect(component.submitDisabled).toBeTrue();
    });

    it('prüft nicht, solange der Schalter aus ist', () => {
      const { component, http } = build(false);
      component.playerId = 8;
      component.onPlayerChange();
      http.expectNone((r) => r.url.includes('gf_second_license_check'));
      expect(component.submitDisabled).toBeFalse();
    });

    it('setzt die Begründung des Admins beim Spielerwechsel zurück', () => {
      const { component } = build(false);
      component.gfOverrideReason = 'Ausnahme';
      component.playerId = 8;
      component.onPlayerChange();
      expect(component.gfOverrideReason).toBe('');
    });

    function reapply(
      component: LicenseTeamDetailComponent,
      http: HttpTestingController,
      check: Record<string, unknown>
    ) {
      spyOn(component, 'loadUserLicenses');
      component.recreateLicenseRequest(7, 'abc');
      const req = http.expectOne((r) =>
        r.url.includes('user/players/7/gf_second_license_check.json')
      );
      expect(req.request.params.get('license_id')).toBe('abc');
      req.flush(check);
    }

    it('fragt vor dem erneuten Beantragen nach der Adresse, wenn ein Zweitlizenz-Antrag entsteht', () => {
      const { component, http } = build();
      reapply(component, http, {
        second_license: true,
        person_email_on_file: false,
      });
      http.expectNone((r) => r.url.includes('reenable_license_request'));
      expect(component.reapplying.has('abc')).toBeFalse();
      expect(component.gfPanel?.roleRequired).toBeFalse();
      expect(component.gfPanelIncomplete).toBeTrue();

      component.gfPanel!.email = ' neu@example.org ';
      component.submitGfPanel();
      const req = http.expectOne((r) =>
        r.url.includes('reenable_license_request')
      );
      expect(req.request.body.gf_person_email).toBe('neu@example.org');
      expect(req.request.body.gf_requested_role).toBeUndefined();
      req.flush({});
      expect(component.gfPanel).toBeNull();
    });

    it('Tausch: erst die Angaben zur Person, dann der Antrag', () => {
      const { component, http } = build();
      spyOn(component, 'loadUserLicenses');
      const success = spyOn(component['_notificationService'], 'success');
      const navigate = spyOn(component['_router'], 'navigate');
      component.requestSwap(7, 'abc');
      http.expectNone((r) => r.url.includes('gf_license_requests/swap'));
      component.gfPanel!.form = true;
      component.gfPanel!.email = 'egal@example.org';
      component.submitGfPanel();
      component.submitGfPanel();
      const req = http.expectOne((r) =>
        r.url.includes('gf_license_requests/swap')
      );
      expect(req.request.body).toEqual({
        player_id: 7,
        license_id: 'abc',
        team_id: 1,
        gf_person_consent_form: true,
      });
      req.flush({});
      expect(component.gfPanel).toBeNull();
      // Gleich weiter zum Antrag, dort liegt das Formular.
      expect(success).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledOnceWith(
        ['/', 'verwaltung', 'zweitlizenz-antraege'],
        { queryParams: { spieler: 7 } }
      );
      expect(component.loadUserLicenses).not.toHaveBeenCalled();
    });

    it('eine späte Antwort schließt nicht den Kasten einer anderen Person', () => {
      const { component, http } = build();
      spyOn(component, 'loadUserLicenses');
      component.requestSwap(7, 'abc');
      component.submitGfPanel();
      component.gfPanel = {
        ...component.gfPanel!,
        mode: 'reapply',
        playerId: 8,
        licenseId: 'def',
        email: 'b@example.org',
      };
      http
        .expectOne((r) => r.url.includes('gf_license_requests/swap'))
        .flush({});
      expect(component.gfPanel?.email).toBe('b@example.org');
    });

    it('Tausch: zeigt beim Öffnen, ob eine Adresse hinterlegt ist, und verlangt sie sonst', () => {
      const { component, http } = build();
      const check = (licenseId: string) =>
        http.expectOne(
          (r) =>
            r.url.includes('user/players/7/gf_swap_check') &&
            r.params.get('license_id') === licenseId &&
            r.params.get('team_id') === '1'
        );
      component.requestSwap(7, 'abc');
      expect(component.gfPanel!.onFile).toBeNull();
      check('abc').flush({ person_email_on_file: true });
      expect(component.gfPanel!.onFile).toBeTrue();
      expect(component.gfPanelIncomplete).toBeFalse();

      component.requestSwap(7, 'def');
      check('def').flush({ person_email_on_file: false });
      expect(component.gfPanel!.onFile).toBeFalse();
      expect(component.gfPanelIncomplete).toBeTrue();
      component.gfPanel!.email = 'person@example.org';
      expect(component.gfPanelIncomplete).toBeFalse();

      // Ohne Angabe der API bleibt der allgemeine Hinweis.
      component.requestSwap(7, 'ghi');
      check('ghi').flush({});
      expect(component.gfPanel!.onFile).toBeNull();
    });

    it('Tausch: eine Absage lässt den Kasten mit den Angaben stehen', () => {
      const { component, http } = build();
      component.requestSwap(7, 'abc');
      component.submitGfPanel();
      http
        .expectOne((r) => r.url.includes('gf_license_requests/swap'))
        .flush({ message: 'Adresse fehlt' }, { status: 422, statusText: 'x' });
      expect(component.gfPanel?.mode).toBe('swap');
      expect(component.gfSwapBusy).toBeNull();
    });

    function reapply2(
      component: LicenseTeamDetailComponent,
      http: HttpTestingController,
      check: Record<string, unknown>
    ) {
      component.recreateLicenseRequest(7, 'abc');
      http
        .expectOne((r) => r.url.includes('gf_second_license_check.json'))
        .flush(check);
    }

    it('verlangt ohne früheren Antrag die Rolle, statt still „Zweitlizenz“ zu nehmen', () => {
      const { component, http } = build();
      reapply(component, http, {
        second_license: true,
        role_required: true,
        person_email_on_file: true,
      });
      expect(component.gfPanel?.licenseId).toBe('abc');
      component.submitGfPanel();
      http.expectNone((r) => r.url.includes('reenable_license_request'));

      component.gfPanel!.role = 'erstlizenz';
      component.submitGfPanel();
      component.submitGfPanel();
      const req = http.expectOne((r) =>
        r.url.includes('reenable_license_request')
      );
      expect(req.request.body.gf_requested_role).toBe('erstlizenz');
      req.flush({});
      expect(component.gfPanel).toBeNull();
    });

    it('fragt nicht beim Admin und nicht bei einem schon bestehenden Antrag', () => {
      const { component, http } = build();
      const confirmSpy = spyOn(window, 'confirm');
      reapply(component, http, {
        second_license: true,
        override_allowed: true,
      });
      http
        .expectOne((r) => r.url.includes('reenable_license_request'))
        .flush({});
      reapply2(component, http, {
        second_license: true,
        request_exists: true,
      });
      http
        .expectOne((r) => r.url.includes('reenable_license_request'))
        .flush({});
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    function check(
      component: LicenseTeamDetailComponent,
      http: HttpTestingController,
      body: Record<string, unknown>
    ) {
      component.playerId = 8;
      component.onPlayerChange();
      http
        .expectOne((r) => r.url.includes('gf_second_license_check'))
        .flush(body);
    }

    it('verlangt ohne hinterlegte Adresse eine Adresse oder das Formular', () => {
      const { fixture, component, http } = build();
      check(component, http, {
        second_license: true,
        blocked: [],
        consents: ['Person'],
        person_email_on_file: false,
      });
      component.gfRole = 'zweitlizenz';
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(
        el.querySelector('[data-testid="gf-person-email-missing"]')
      ).toBeTruthy();
      expect(el.querySelector('[data-testid="gf-person-email"]')).toBeTruthy();
      expect(component.submitDisabled).toBeTrue();

      component.gfPersonEmail = ' person@example.org ';
      expect(component.submitDisabled).toBeFalse();
      const create = spyOn(
        component['_clubService'],
        'userCreateLicenseRequest'
      ).and.returnValue(NEVER);
      component.createLicenseRequest();
      expect(create.calls.mostRecent().args[7]).toEqual({
        email: 'person@example.org',
        consentForm: false,
      });

      component.gfPersonEmail = '';
      component.gfPersonForm = true;
      expect(component.submitDisabled).toBeFalse();
    });

    it('zeigt das Adressfeld auch bei hinterlegter Adresse, mit Hinweis', () => {
      const { fixture, component, http } = build();
      check(component, http, {
        second_license: true,
        blocked: [],
        person_email_on_file: true,
      });
      component.gfRole = 'erstlizenz';
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(
        el.querySelector('[data-testid="gf-person-email-on-file"]')
      ).toBeTruthy();
      expect(el.querySelector('[data-testid="gf-person-email"]')).toBeTruthy();
      expect(component.submitDisabled).toBeFalse();
    });

    it('Formular statt Adresse: Kästchen blendet das Adressfeld aus und geht mit dem Antrag', async () => {
      const { fixture, component, http } = build();
      spyOn(component, 'loadUserLicenses');
      const success = spyOn(component['_notificationService'], 'success');
      check(component, http, {
        second_license: true,
        blocked: [],
        person_email_on_file: false,
      });
      component.gfRole = 'zweitlizenz';
      component.gfPersonEmail = 'alt@example.org';
      fixture.detectChanges();
      await fixture.whenStable();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('input[type="file"]')).toBeNull();
      el.querySelector<HTMLInputElement>(
        '[data-testid="gf-person-form"]'
      )!.click();
      expect(component.gfPersonForm).toBeTrue();
      fixture.detectChanges();
      expect(el.querySelector('[data-testid="gf-person-email"]')).toBeNull();
      expect(
        el.querySelector('[data-testid="gf-person-form-hint"]')
      ).toBeTruthy();

      component.createLicenseRequest();
      const req = http.expectOne((r) =>
        r.url.includes('user/players/8/request_license.json')
      );
      expect(req.request.body.gf_person_consent_form).toBeTrue();
      expect(req.request.body.gf_person_email).toBeUndefined();
      req.flush({ success: true });
      expect(success).toHaveBeenCalled();
      expect(component.gfPersonForm).toBeFalse();
    });

    it('stellt eine dritte GF-Lizenz für den Verein nicht erneut ein', () => {
      const { component, http } = build();
      const error = spyOn(component['_notificationService'], 'error');
      reapply(component, http, {
        second_license: true,
        third_license: true,
        blocked: ['Keine weitere GF-Lizenz.'],
      });
      http.expectNone((r) => r.url.includes('reenable_license_request'));
      expect(error.calls.mostRecent().args[0]).toBe('Keine weitere GF-Lizenz.');
      expect(component.reapplying.size).toBe(0);
    });

    it('zeigt bei einer dritten GF-Lizenz nur den Sperrkasten', () => {
      const { fixture, component, http } = build();
      check(component, http, {
        second_license: true,
        third_license: true,
        blocked: ['Die Person hat bereits zwei erteilte GF-Lizenzen.'],
        override_allowed: false,
      });
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('[data-testid="gf-third-license"]')).toBeTruthy();
      expect(el.querySelector('[data-testid="gf-requested-role"]')).toBeNull();
      expect(el.querySelector('[data-testid="gf-second-license"]')).toBeNull();
      expect(component.submitDisabled).toBeTrue();
    });

    it('lässt den Admin bei einer dritten GF-Lizenz normal beantragen', () => {
      const { fixture, component, http } = build();
      component.isAdmin = true;
      check(component, http, {
        second_license: true,
        third_license: true,
        blocked: ['Die Person hat bereits zwei erteilte GF-Lizenzen.'],
        override_allowed: false,
      });
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('[data-testid="gf-third-admin"]')).toBeTruthy();
      expect(component.submitDisabled).toBeFalse();
      const create = spyOn(
        component['_clubService'],
        'userCreateLicenseRequest'
      ).and.returnValue(NEVER);
      component.createLicenseRequest();
      expect(create.calls.mostRecent().args[5]).toBeUndefined();
      expect(create.calls.mostRecent().args[6]).toBeUndefined();
    });

    it('fragt beim erneuten Beantragen einer dritten GF-Lizenz nicht nach', () => {
      const { component, http } = build();
      component.isAdmin = true;
      const confirmSpy = spyOn(window, 'confirm');
      reapply(component, http, { second_license: true, third_license: true });
      http
        .expectOne((r) => r.url.includes('reenable_license_request'))
        .flush({});
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it('ordnet die Kontingent-Tabelle nach Erst- und Zweitlizenz', () => {
      const { component } = build();
      component.licenseHash.team = {
        id: 1,
        name: 'Musterstadt',
        league_name: 'Regionalliga Nord',
        league_short_name: 'RL',
        game_operation_short_name: 'SBK Nord',
      } as unknown as LicenseHash['team'];
      const person = {
        player_id: 1,
        name: 'P',
        other_team_name: 'Beispielhausen',
        other_league_name: 'VL',
        other_game_operation: 'SBK Süd',
        top: false,
      };
      expect(
        component.gfQuotaRow({ ...person, role_here: 'zweitlizenz' })
      ).toEqual({
        erst: 'Beispielhausen (VL, SBK Süd)',
        zweit: 'Musterstadt (Regionalliga Nord, SBK Nord)',
      });
      expect(
        component.gfQuotaRow({ ...person, other_role: 'zweitlizenz' })
      ).toEqual({
        erst: 'Musterstadt (Regionalliga Nord, SBK Nord)',
        zweit: 'Beispielhausen (VL, SBK Süd)',
      });
      expect(component.gfQuotaRow(person)).toBeNull();
    });

    it('zeigt das Kontingent ohne Grenze mit Zahl, U19-Hinweis und nicht Gezählten', () => {
      const { fixture, component, http } = build();
      component.loadGfQuota();
      http
        .expectOne((r) => r.url.includes('user/teams/1/gf_quota.json'))
        .flush({
          team_id: 1,
          rules: {
            limit: null,
            top_limit: null,
            top_classes: [],
            u19_not_counted: true,
            u19_second_allowed: true,
            source: 'fd',
          },
          limit: null,
          used: 1,
          open_requests: 1,
          persons: [
            {
              player_id: 1,
              name: 'P',
              other_team_name: 'Beispielhausen',
              top: false,
              role_here: 'erstlizenz',
            },
          ],
          not_counted: [
            {
              player_id: 2,
              name: 'Q',
              other_team_name: 'U19 Beispielhausen',
              reason: 'u19',
            },
          ],
        });
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(
        el.querySelector('[data-testid="gf-quota-none"]')?.textContent
      ).toContain('licenseAdmin.gf.quotaNoneUsedOne');
      expect(
        el.querySelector('[data-testid="gf-quota-open"]')?.textContent
      ).toContain('licenseAdmin.gf.quotaOpenRequestsOne');
      expect(el.querySelector('[data-testid="gf-quota-u19"]')).toBeTruthy();
      expect(el.querySelector('[data-testid="gf-quota-table"]')).toBeTruthy();
      expect(
        el.querySelector('[data-testid="gf-quota-not-counted"]')?.textContent
      ).toContain('Q');
    });

    it('sendet bei einem Doppelklick nur einmal', () => {
      const { component, http } = build();
      spyOn(component, 'loadUserLicenses');
      component.recreateLicenseRequest(7, 'abc');
      component.recreateLicenseRequest(7, 'abc');
      http
        .expectOne((r) => r.url.includes('gf_second_license_check.json'))
        .flush({ second_license: false });
      http
        .expectOne((r) => r.url.includes('reenable_license_request'))
        .flush({});
      expect(component.reapplying.size).toBe(0);
    });
  });

  // Eine Sperre auf einen Wettbewerb oder eine Liga fasst den Lizenzstatus
  // nicht an (api#605). Die Zeile stand hier deshalb weiter auf „erteilt", und
  // der Verein sah von der Sperre nichts.
  describe('Sperre in der Antragsliste', () => {
    function render(player: Partial<PlayerWithLicense>) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          RouterTestingModule,
          UikitCommonModule,
          FormsModule,
          getTranslocoTestingModule({
            de: {
              licenseAdmin: {
                teamDetail: {
                  suspendedLabel: 'Gesperrt:',
                  gamesRemaining:
                    'noch {{ remaining }} von {{ total }} Spielen',
                  suspendedUntil: 'bis',
                },
              },
            },
          }),
        ],
        declarations: [LicenseTeamDetailComponent, GfPersonAddressComponent],
      });
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      fixture.componentInstance.licenseHash = {
        team: { id: 1, name: 'Musterstadt' },
        current_requests: [
          {
            id: 7,
            last_name: 'Meier',
            first_name: 'Anna',
            birthdate: '1990-01-01',
            team_license: { id: 'abc', license: {} },
            current_status: { license_status_id: 1, license_status: 'erteilt' },
            ...player,
          },
        ],
        other_players: [],
      } as unknown as LicenseHash;
      fixture.detectChanges();
      return fixture;
    }

    const sperre = {
      scope_summary: 'Herren Großfeld, Ligaspielbetrieb',
      games_total: 3,
      remaining_games: 2,
      valid_until: '2026-10-31',
    };

    it('nennt Geltungsbereich und Dauer, obwohl der Status erteilt bleibt', () => {
      const text = render({ suspension: sperre }).nativeElement.textContent;

      expect(text).toContain('Gesperrt:');
      expect(text).toContain('Herren Großfeld, Ligaspielbetrieb');
      expect(text).toContain('noch 2 von 3 Spielen');
      expect(text).toContain('31.10.2026');
    });

    it('nennt bei einer Sperre über Spiele kein Datum', () => {
      const text = render({
        suspension: {
          scope_summary: 'Herren Großfeld, Ligaspielbetrieb',
          games_total: 3,
          remaining_games: 2,
          valid_until: null,
        },
      } as unknown as Partial<PlayerWithLicense>).nativeElement.textContent;

      expect(text).toContain('noch 2 von 3 Spielen');
      expect(text).not.toContain('bis');
    });

    it('nennt bei einer Sperre bis zu einem Datum keine Spiele', () => {
      const text = render({
        suspension: {
          scope_summary: 'Herren Großfeld, Ligaspielbetrieb',
          games_total: null,
          remaining_games: null,
          valid_until: '2026-10-31',
        },
      } as unknown as Partial<PlayerWithLicense>).nativeElement.textContent;

      expect(text).toContain('31.10.2026');
      expect(text).not.toContain('Spielen');
    });

    // Diese Ansicht liest der Verein. Der Grund einer Sperre gehört dem
    // Verband -- die API schickt ihn hier gar nicht mit, und die Ansicht darf
    // ihn auch dann nicht zeigen, wenn er doch im Payload landet.
    it('zeigt die Begründung der Sperre nicht', () => {
      const text = render({
        suspension: { ...sperre, reason: 'Unsportliches Verhalten' },
      } as unknown as Partial<PlayerWithLicense>).nativeElement.textContent;

      expect(text).toContain('Gesperrt:');
      expect(text).not.toContain('Unsportliches');
    });

    it('zeigt ohne Sperre keinen Hinweis', () => {
      const text = render({ suspension: null }).nativeElement.textContent;

      expect(text).toContain('Meier');
      expect(text).not.toContain('Gesperrt:');
    });

    // Eine mannschaftsweite Sperre schreibt den Status 9 in die Historie. Der
    // fiel hier in die graue Sammelfarbe und war von „zurückgezogen" nicht zu
    // unterscheiden.
    it('färbt den Status gesperrt rot', () => {
      const fixture = render({
        current_status: { license_status_id: 9, license_status: 'gesperrt' },
        suspension: sperre,
      } as unknown as Partial<PlayerWithLicense>);
      const badge = Array.from(
        fixture.nativeElement.querySelectorAll('p')
      ).find((el) => (el as HTMLElement).textContent?.trim() === 'gesperrt');

      expect((badge as HTMLElement).className).toContain('bg-red-100');
    });
  });

  // Ein zurückgezogener Antrag bleibt nach der kostenfreien Stunde stehen, der
  // Spieler taucht unter „Neue Lizenz" nicht mehr auf. Wer den Express-Haken
  // vergessen hatte, kam deshalb nicht mehr zur Expresslizenz.
  describe('Erneut als Express beantragen', () => {
    function render(
      player: Partial<PlayerWithLicense>,
      expressEnabled = true,
      expressLocked = false,
      hash: Partial<LicenseHash> = {}
    ) {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [
          HttpClientTestingModule,
          RouterTestingModule,
          UikitCommonModule,
          FormsModule,
          getTranslocoTestingModule({
            de: {
              licenseAdmin: {
                teamDetail: {
                  reapply: 'erneut beantragen',
                  reapplyExpress: 'erneut als Express beantragen',
                  withdrawLink: 'zurückziehen',
                  withdrawLinkFree: 'kostenfrei löschen',
                },
              },
            },
          }),
        ],
        declarations: [LicenseTeamDetailComponent, GfPersonAddressComponent],
      });
      const fixture = TestBed.createComponent(LicenseTeamDetailComponent);
      fixture.componentInstance.licenseHash = {
        team: { id: 1, name: 'Musterstadt' },
        express_license_enabled: expressEnabled,
        license_request_cutoff: expressLocked ? { express_locked: true } : null,
        current_requests: [
          {
            id: 7,
            last_name: 'Meier',
            first_name: 'Anna',
            birthdate: '1990-01-01',
            team_license: { id: 'abc', license: {} },
            current_status: {
              license_status_id: 8,
              license_status: 'zurückgezogen',
            },
            ...player,
          },
        ],
        other_players: [],
        ...hash,
      } as unknown as LicenseHash;
      fixture.detectChanges();
      return fixture;
    }

    const text = (fixture: { nativeElement: HTMLElement }) =>
      fixture.nativeElement.textContent ?? '';

    it('bietet den Weg für einen zurückgezogenen Antrag an', () => {
      const fixture = render({});
      expect(text(fixture)).toContain('erneut beantragen');
      expect(text(fixture)).toContain('erneut als Express beantragen');
    });

    it('bietet ihn auch für einen abgelehnten Antrag an', () => {
      const fixture = render({
        current_status: { license_status_id: 3, license_status: 'abgelehnt' },
      } as Partial<PlayerWithLicense>);
      expect(text(fixture)).toContain('erneut als Express beantragen');
    });

    it('bietet ihn nicht an, wenn die Mannschaft keine Expresslizenz hat', () => {
      const fixture = render({}, false);
      expect(text(fixture)).toContain('erneut beantragen');
      expect(text(fixture)).not.toContain('erneut als Express beantragen');
    });

    it('bietet ihn nicht an, wenn der Antrag schon Express war', () => {
      const fixture = render({
        team_license: { id: 'abc', license: {}, express: true },
      } as unknown as Partial<PlayerWithLicense>);
      expect(text(fixture)).not.toContain('erneut als Express beantragen');
    });

    it('bietet ihn nicht für eine Reaktivierung nach Transfer an', () => {
      const fixture = render({ reactivation: true });
      expect(text(fixture)).not.toContain('erneut als Express beantragen');
    });

    it('bietet ihn nach dem Express-Schluss nicht an', () => {
      const fixture = render({}, true, true);
      expect(text(fixture)).toContain('erneut beantragen');
      expect(text(fixture)).not.toContain('erneut als Express beantragen');
    });

    it('bietet ihn nicht für einen laufenden Antrag an', () => {
      const fixture = render({
        current_status: { license_status_id: 2, license_status: 'beantragt' },
      } as Partial<PlayerWithLicense>);
      expect(text(fixture)).not.toContain('erneut als Express beantragen');
    });

    // Ein `hidden sm:flex` an den Knöpfen oder ihren Hüllen nähme Vereinen
    // mobil das Zurückziehen und erneute Beantragen.
    const isHidden = (el: Element) =>
      [...el.classList].some((c) =>
        /(^|:)hidden$|^invisible$|^sr-only$/.test(c)
      );

    function expectVisibleButton(root: HTMLElement, label: string) {
      const button = root.querySelector<HTMLButtonElement>(
        `button[type="button"][aria-label="${label}"]`
      );
      expect(button).withContext(label).not.toBeNull();
      for (
        let el: Element | null = button;
        el && el !== root;
        el = el.parentElement
      ) {
        expect(isHidden(el))
          .withContext(`${label}: ${el.className}`)
          .toBeFalse();
      }
      expect(button!.getAttribute('title')).withContext(label).toBe(label);
      expect(button!.querySelector('svg')).withContext(label).not.toBeNull();
    }

    it('blendet die Knöpfe auf kleinen Bildschirmen nicht aus', () => {
      const fixture = render({
        can_withdraw: true,
      } as Partial<PlayerWithLicense>);
      for (const label of [
        'zurückziehen',
        'erneut beantragen',
        'erneut als Express beantragen',
      ]) {
        expectVisibleButton(fixture.nativeElement, label);
      }
    });

    it('nennt in der kostenfreien Stunde das kostenfreie Löschen', () => {
      const fixture = render({
        can_withdraw: true,
        grace_period_ends_at: new Date(Date.now() + 3_600_000).toISOString(),
      } as Partial<PlayerWithLicense>);
      expectVisibleButton(fixture.nativeElement, 'kostenfrei löschen');
    });

    it('zeigt „Tausch beantragen“ nur mit gf_may_request_swap', () => {
      const approved = {
        team_license: { id: 'abc', license: {}, gf_role: 'zweitlizenz' },
        current_status: { license_status_id: 1, license_status: 'erteilt' },
      } as unknown as Partial<PlayerWithLicense>;
      const swap = (f: { nativeElement: HTMLElement }) =>
        f.nativeElement.querySelector('[data-testid="gf-request-swap"]');
      expect(
        swap(
          render(approved, true, false, {
            gf_requests_enabled: true,
            gf_may_request_swap: true,
          })
        )
      ).not.toBeNull();
      expect(
        swap(
          render(approved, true, false, {
            gf_requests_enabled: true,
            gf_may_request_swap: false,
          })
        )
      ).toBeNull();
    });

    it('offener Tauschantrag: Link zum Antrag statt „Tausch beantragen“', () => {
      const root: HTMLElement = render(
        {
          id: 7,
          gf_swap_requested: true,
          team_license: { id: 'abc', license: {}, gf_role: 'zweitlizenz' },
          current_status: { license_status_id: 1, license_status: 'erteilt' },
        } as unknown as Partial<PlayerWithLicense>,
        true,
        false,
        { gf_requests_enabled: true, gf_may_request_swap: true }
      ).nativeElement;
      expect(root.querySelector('[data-testid="gf-request-swap"]')).toBeNull();
      expect(
        root
          .querySelector('[data-testid="gf-request-pending"]')!
          .getAttribute('href')
      ).toBe('/verwaltung/zweitlizenz-antraege?spieler=7');
    });

    it('schon getauscht: Hinweis statt „Tausch beantragen“', () => {
      const root: HTMLElement = render(
        {
          gf_swap_used: true,
          team_license: { id: 'abc', license: {}, gf_role: 'zweitlizenz' },
          current_status: { license_status_id: 1, license_status: 'erteilt' },
        } as unknown as Partial<PlayerWithLicense>,
        true,
        false,
        { gf_requests_enabled: true, gf_may_request_swap: true }
      ).nativeElement;
      expect(root.querySelector('[data-testid="gf-request-swap"]')).toBeNull();
      expect(root.querySelector('[data-testid="gf-swap-used"]')).not.toBeNull();
    });

    it('schickt express nur mit, wenn er gewählt ist', () => {
      const fixture = render({});
      const http = TestBed.inject(HttpTestingController);
      const component = fixture.componentInstance;
      spyOn(component, 'loadUserLicenses');

      component.recreateLicenseRequest(7, 'abc', true);
      const withExpress = http.expectOne((r) =>
        r.url.endsWith('user/players/7/reenable_license_request.json')
      );
      expect(withExpress.request.body).toEqual({
        license_id: 'abc',
        express: true,
      });
      withExpress.flush({});

      component.recreateLicenseRequest(7, 'abc');
      const plain = http.expectOne((r) =>
        r.url.endsWith('user/players/7/reenable_license_request.json')
      );
      expect(plain.request.body).toEqual({ license_id: 'abc' });
      plain.flush({});
    });
  });
});
