import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Params } from '@angular/router';
import { BehaviorSubject, of } from 'rxjs';

import { LicenseAdminLeagueDetailComponent } from './license-admin-league-detail.component';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { getTranslocoTestingModule, SessionService } from '@floorball/core';
import { PlayerWithLicense, TeamWithPlayers } from '@floorball/types';

describe('LicenseAdminLeagueDetailComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule,
        getTranslocoTestingModule(),
      ],
      declarations: [LicenseAdminLeagueDetailComponent],
    })
      .overrideTemplate(LicenseAdminLeagueDetailComponent, '')
      .compileComponents();
  });

  it('should create', () => {
    const fixture = TestBed.createComponent(LicenseAdminLeagueDetailComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  describe('angesprungener Spieler', () => {
    const params$ = new BehaviorSubject<Params>({ leagueId: '7' });
    const query$ = new BehaviorSubject<Params>({});
    let http: HttpTestingController;
    let fixture: ComponentFixture<LicenseAdminLeagueDetailComponent>;
    const anchors: HTMLElement[] = [];

    beforeEach(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [HttpClientTestingModule, getTranslocoTestingModule()],
        declarations: [LicenseAdminLeagueDetailComponent],
        providers: [
          {
            provide: ActivatedRoute,
            useValue: {
              params: params$,
              queryParams: query$,
              snapshot: { params: { leagueId: '7' } },
            },
          },
        ],
      })
        .overrideTemplate(LicenseAdminLeagueDetailComponent, '')
        .compileComponents();
      http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
      while (anchors.length) anchors.pop()?.remove();
    });

    function player(id: number): PlayerWithLicense {
      return { id } as unknown as PlayerWithLicense;
    }

    // Die Sprungziele stehen sonst im echten Template, das diese Specs
    // ersetzen; scrollToFocusedPlayer() sucht sie ohnehin nur per ID.
    function anchor(id: string): HTMLElement {
      const element = document.createElement('div');
      element.id = id;
      document.body.appendChild(element);
      anchors.push(element);
      return element;
    }

    // Erst mit den beantworteten Anfragen rendert die Liste, und erst danach
    // laeuft der afterNextRender-Haken mit dem Sprung.
    function loadLeague(): void {
      http.match(() => true).forEach((request) => request.flush([]));
      fixture.detectChanges();
    }

    function create(query: Params): LicenseAdminLeagueDetailComponent {
      query$.next(query);
      fixture = TestBed.createComponent(LicenseAdminLeagueDetailComponent);
      fixture.detectChanges();
      return fixture.componentInstance;
    }

    it('klappt seinen Antrag auf, nicht den ersten der Liste', () => {
      const component = create({ spieler: '42' });

      expect(component.isInitiallyOpen(player(42), 3, 5)).toBe(true);
      expect(component.isInitiallyOpen(player(11), 0, 0)).toBe(false);
    });

    it('bleibt ohne Parameter beim ersten Antrag', () => {
      const component = create({});

      expect(component.isInitiallyOpen(player(11), 0, 0)).toBe(true);
      expect(component.isInitiallyOpen(player(42), 1, 0)).toBe(false);
    });

    it('verwirft einen Parameter, der keine Zahl ist', () => {
      const component = create({ spieler: 'abc' });

      expect(component.focusPlayerId).toBeUndefined();
      expect(component.isInitiallyOpen(player(11), 0, 0)).toBe(true);
    });

    it('springt zum offenen Antrag', () => {
      const target = anchor('antrag-42');
      const scroll = spyOn(target, 'scrollIntoView');
      create({ spieler: '42' });

      loadLeague();

      expect(scroll).toHaveBeenCalledTimes(1);
    });

    // Die Uebersicht verlinkt jede Lizenz, nicht nur die beantragten: fuer
    // eine laengst erteilte gibt es gar keinen Antrag mehr.
    it('springt zur Mannschaftszeile, wenn kein Antrag mehr offen ist', () => {
      const row = anchor('spieler-42');
      const scroll = spyOn(row, 'scrollIntoView');
      create({ spieler: '42' });

      loadLeague();

      expect(scroll).toHaveBeenCalledTimes(1);
    });

    // Jede Entscheidung laedt die Liga neu, auch die zu einem anderen Antrag.
    // Ein zweiter Sprung risse die Ansicht aus der gerade bearbeiteten Stelle.
    it('springt nur beim ersten Laden', () => {
      const request = anchor('antrag-42');
      const scroll = spyOn(request, 'scrollIntoView');
      const component = create({ spieler: '42' });
      loadLeague();

      component.handledPlayer(11);
      loadLeague();

      expect(scroll).toHaveBeenCalledTimes(1);
    });

    // Ohne das Zuruecksetzen bliebe der Rest des Besuchs zugeklappt, weil
    // isInitiallyOpen() dann jeden Antrag am erledigten Spieler misst.
    it('gibt den ersten Antrag wieder frei, sobald er entschieden ist', () => {
      const component = create({ spieler: '42' });
      loadLeague();

      component.handledPlayer(42);

      expect(component.focusPlayerId).toBeUndefined();
      expect(component.isInitiallyOpen(player(11), 0, 0)).toBe(true);
    });

    // Der Router meldet bei gleichem Pfad nur queryParams; ohne das Nachladen
    // bliebe die Seite auf dem zuerst angesprungenen Spieler stehen.
    it('laedt die Liga neu, wenn nur der Spieler wechselt', () => {
      const component = create({ spieler: '42' });
      loadLeague();

      query$.next({ spieler: '43' });

      expect(http.match(() => true).length).toBeGreaterThan(0);
      expect(component.focusPlayerId).toBe(43);
    });
  });

  // Das Einverständnis-Kennzeichen hing vorher allein am Geburtsdatum und stand
  // deshalb auch in Ligen ohne diese Pflicht.
  describe('needsParentalConsent', () => {
    function player(requiredDocuments?: string[]): PlayerWithLicense {
      return {
        birthdate: '2012-05-04',
        team_license: { required_documents: requiredDocuments },
      } as unknown as PlayerWithLicense;
    }

    it('folgt der serverseitig aufgelösten Liste', () => {
      const component = TestBed.createComponent(
        LicenseAdminLeagueDetailComponent
      ).componentInstance;

      expect(component.needsParentalConsent(player(['parental_consent']))).toBe(
        true
      );
      expect(component.needsParentalConsent(player([]))).toBe(false);
      expect(component.needsParentalConsent(player(undefined))).toBe(false);
    });
  });
  // Die API prueft keine Hoechstzahl je Mannschaft; die SBK zaehlt anhand der
  // Markierung, die die API je Zeile setzt.
  describe('femaleOverageCount', () => {
    function player(femaleOverage?: boolean): PlayerWithLicense {
      return {
        team_license: { female_overage: femaleOverage },
      } as unknown as PlayerWithLicense;
    }

    it('zaehlt nur die markierten Spielerinnen der Mannschaft', () => {
      const component = TestBed.createComponent(
        LicenseAdminLeagueDetailComponent
      ).componentInstance;

      const team = {
        players: [player(true), player(false), player(undefined), player(true)],
      } as unknown as TeamWithPlayers;

      expect(component.femaleOverageCount(team)).toBe(2);
      expect(
        component.femaleOverageCount({
          players: [player(false)],
        } as unknown as TeamWithPlayers)
      ).toBe(0);
    });
  });

  // Die Liga-Detailansicht liest den Zeitpunkt je Spieler aus der Zeile, nicht
  // aus einem Eintrag der Verbandsliste.
  describe('Uploadzeitpunkt der Dokumente', () => {
    function playerWithDocuments(
      documents: Record<string, unknown> | undefined
    ): PlayerWithLicense {
      return {
        birthdate: '2012-05-04',
        team_license: { documents },
      } as unknown as PlayerWithLicense;
    }

    it('liefert den Uploadzeitpunkt einer Dokumentart', () => {
      const component = TestBed.createComponent(
        LicenseAdminLeagueDetailComponent
      ).componentInstance;

      expect(
        component.docUploadedAt(
          playerWithDocuments({
            id_copy: true,
            id_copy_url: 'https://example.test/doc.pdf',
            id_copy_uploaded_at: '2026-08-12T09:30:00.000Z',
          }),
          'id_copy'
        )
      ).toBe('2026-08-12T09:30:00.000Z');
    });

    it('bleibt ohne Zeitpunkt und ohne boolesche Durchreiche bei null', () => {
      const component = TestBed.createComponent(
        LicenseAdminLeagueDetailComponent
      ).componentInstance;

      expect(
        component.docUploadedAt(
          playerWithDocuments({ id_copy: true }),
          'id_copy'
        )
      ).toBeNull();
      expect(
        component.docUploadedAt(playerWithDocuments(undefined), 'id_copy')
      ).toBeNull();
      expect(
        component.docUploadedAt(
          playerWithDocuments({ id_copy_uploaded_at: true }),
          'id_copy'
        )
      ).toBeNull();
    });
  });

  describe('Recht zum kostenfreien Ablehnen', () => {
    function create(
      permissions: Record<string, boolean>
    ): LicenseAdminLeagueDetailComponent {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [HttpClientTestingModule, getTranslocoTestingModule()],
        declarations: [LicenseAdminLeagueDetailComponent],
        providers: [
          {
            provide: ActivatedRoute,
            useValue: {
              params: new BehaviorSubject<Params>({ leagueId: '7' }),
              queryParams: new BehaviorSubject<Params>({}),
              snapshot: { params: { leagueId: '7' } },
            },
          },
          {
            provide: SessionService,
            useValue: { currentUser$: of({ permissions }) },
          },
        ],
      }).overrideTemplate(LicenseAdminLeagueDetailComponent, '');
      const fixture = TestBed.createComponent(
        LicenseAdminLeagueDetailComponent
      );
      fixture.detectChanges();
      return fixture.componentInstance;
    }

    const canFreeReject = (permissions: Record<string, boolean>) =>
      create(permissions).canFreeReject;

    // Staging-Fund 20: Teamname als Link zur Teamseite nur für den Admin.
    it('erkennt den Admin für den Teamlink', () => {
      expect(create({ admin: true }).isAdmin).toBeTrue();
      expect(create({ player_suspend: true }).isAdmin).toBeFalse();
    });

    it('folgt player_free_reject_license', () => {
      expect(canFreeReject({ player_free_reject_license: true })).toBeTrue();
    });

    // Admin allein reicht nicht: Massgeblich ist das eigene Recht, das die
    // API vergibt.
    it('bleibt ohne das Recht aus', () => {
      expect(canFreeReject({ player_suspend: true })).toBeFalse();
    });
  });

  describe('Spielberechtigung nach der Frist (api#1062 Teil B)', () => {
    let http: HttpTestingController;

    beforeEach(async () => {
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [HttpClientTestingModule, getTranslocoTestingModule()],
        declarations: [LicenseAdminLeagueDetailComponent],
        providers: [
          {
            provide: ActivatedRoute,
            useValue: {
              params: of({ leagueId: '9' }),
              queryParams: of({}),
              snapshot: { params: { leagueId: '9' } },
            },
          },
        ],
      })
        .overrideTemplate(LicenseAdminLeagueDetailComponent, '')
        .compileComponents();
      http = TestBed.inject(HttpTestingController);
    });

    function grantsRequest() {
      return http.expectOne(
        (r) =>
          r.method === 'GET' &&
          r.url.endsWith('/admin/leagues/9/eligibility_grants')
      );
    }

    function flushRest(): void {
      http
        .match((r) => !r.url.includes('eligibility_grants'))
        .forEach((r) => r.flush([]));
    }

    it('darf nur erteilen, wem die API das erlaubt (may_grant)', () => {
      const fixture = TestBed.createComponent(
        LicenseAdminLeagueDetailComponent
      );
      fixture.detectChanges();
      grantsRequest().flush({ may_grant: false, grants: [] });
      flushRest();
      expect(fixture.componentInstance.canGrantRound).toBeFalse();
    });

    it('erteilt mit Begründung, lädt neu und nennt die Person', () => {
      const fixture = TestBed.createComponent(
        LicenseAdminLeagueDetailComponent
      );
      fixture.detectChanges();
      grantsRequest().flush({ may_grant: true, grants: [] });
      flushRest();
      const component = fixture.componentInstance;
      expect(component.canGrantRound).toBeTrue();

      component.openGrant(5);
      component.submitGrant();
      http.expectNone((r) => r.method === 'POST');

      component.grantReason = '  Nachlizenzierung ';
      component.submitGrant();
      const post = http.expectOne((r) => r.method === 'POST');
      expect(post.request.body).toEqual({
        player_id: 5,
        reason: 'Nachlizenzierung',
      });
      post.flush({ id: 1 });
      expect(component.grantPlayerId).toBeUndefined();

      const grant = {
        id: 1,
        league_id: 9,
        player_id: 5,
        reason: 'Nachlizenzierung',
        created_at: '2027-03-02T10:00:00+01:00',
        created_by: null,
      };
      grantsRequest().flush({ may_grant: true, grants: [grant] });
      flushRest();
      component.teams = [
        {
          players: [{ id: 5, first_name: 'A', last_name: 'B' }],
        } as unknown as TeamWithPlayers,
      ];
      expect(component.grants.length).toBe(1);
      expect(component.grantPlayerName(grant)).toBe('B, A');

      component.revokeGrant(grant);
      const del = http.expectOne((r) => r.method === 'DELETE');
      expect(del.request.url).toContain(
        '/admin/leagues/9/eligibility_grants/1'
      );
      del.flush({ success: true });
      grantsRequest().flush({ may_grant: true, grants: [] });
      flushRest();
      expect(component.grants.length).toBe(0);
    });
  });
});
