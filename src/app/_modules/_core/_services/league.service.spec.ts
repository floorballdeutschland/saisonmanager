import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { BehaviorSubject, of } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';

import { LeagueService } from './league.service';
import { AssociationService } from './association.service';
import { GameOperation, League } from '@floorball/types';
import { environment } from 'src/environments/environment';

describe('LeagueService', () => {
  let service: LeagueService;
  let httpMock: HttpTestingController;
  let associationServiceMock: {
    selectedAssociation$: unknown;
    selectedSeasonId$: unknown;
    selectSeason: jasmine.Spy;
  };
  let routerMock: { navigate: jasmine.Spy };

  const association = { id: 1, path: 'fvd' } as GameOperation;
  const currentLeague = { id: 1000, name: 'Aktuelle Liga' } as League;
  const pastLeague = {
    id: 944,
    name: '1. FBL',
    season_id: '12',
  } as League;

  const leaguesUrl = (seasonId: number) =>
    `${environment.apiURL}game_operations/1/leagues/${seasonId}.json`;
  const singleLeagueUrl = `${environment.apiURL}leagues/944.json`;

  beforeEach(() => {
    associationServiceMock = {
      selectedAssociation$: of(association),
      selectedSeasonId$: of(18),
      selectSeason: jasmine.createSpy('selectSeason'),
    };

    routerMock = {
      navigate: jasmine
        .createSpy('navigate')
        .and.returnValue(Promise.resolve(true)),
    };

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        LeagueService,
        { provide: AssociationService, useValue: associationServiceMock },
        { provide: Router, useValue: routerMock },
      ],
    });

    service = TestBed.inject(LeagueService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('liefert eine Liga aus der Ligenliste der gewählten Saison', (done) => {
    service.getLeague(1000).subscribe((league) => {
      expect(league).toEqual(currentLeague);
      expect(associationServiceMock.selectSeason).not.toHaveBeenCalled();
      done();
    });

    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);
  });

  it('lädt eine Liga aus einer anderen Saison einzeln nach (ohne selbst die Saison umzustellen)', (done) => {
    service.getLeague(944).subscribe((league) => {
      expect(league).toEqual(pastLeague);
      // getLeague stellt die Saison nicht mehr selbst um – das übernimmt
      // selectedLeague$ (siehe eigener Test).
      expect(associationServiceMock.selectSeason).not.toHaveBeenCalled();
      done();
    });

    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);
    httpMock.expectOne(singleLeagueUrl).flush(pastLeague);
  });

  it('liefert null, wenn die Liga auch einzeln nicht gefunden wird', (done) => {
    service.getLeague(944).subscribe((league) => {
      expect(league).toBeNull();
      expect(associationServiceMock.selectSeason).not.toHaveBeenCalled();
      done();
    });

    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);
    httpMock
      .expectOne(singleLeagueUrl)
      .flush('not found', { status: 404, statusText: 'Not Found' });
  });

  it('stellt beim Betrachten einer Liga den Saison-Switcher auf deren Saison', (done) => {
    const route = {
      snapshot: { params: { leagueId: '944' } },
    } as unknown as ActivatedRoute;

    service.selectedLeague$.subscribe((league) => {
      if (!league) return;
      expect(league).toEqual(pastLeague);
      expect(associationServiceMock.selectSeason).toHaveBeenCalledWith(12);
      done();
    });

    service.selectLeague(route);

    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);
    httpMock.expectOne(singleLeagueUrl).flush(pastLeague);
  });

  // SAISONMANAGER-2D: Mit `shareReplay()` ohne Puffergröße bekam jede neu
  // aufgebaute Ansicht ALLE bisher gewählten Ligen nachgespielt. Die
  // Übersicht lädt je Wert Spielplan, Liga und Tabelle; nach zehnmal Liga und
  // Spiel im Wechsel gingen so Dutzende Abrufe in derselben Millisekunde raus
  // und rissen die Grenze von 300 Abrufen pro Minute je Sitzung.
  it('spielt einer neuen Ansicht nur die aktuelle Liga nach, nicht den Verlauf', () => {
    const route = (id: number) =>
      ({
        snapshot: { params: { leagueId: String(id) } },
      }) as unknown as ActivatedRoute;
    const otherLeague = { id: 1001, name: 'Andere Liga' } as League;

    // Die Seitenleiste hält den Strom die ganze Sitzung über offen.
    const keepAlive = service.selectedLeague$.subscribe();
    // Die Ligenliste wird mit der ersten Auswahl einmal geladen und dann geteilt.
    service.selectLeague(route(1000));
    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague, otherLeague]);

    [1000, 1001, 1000, 1001, 1000].forEach((id) => {
      service.selectLeague(route(id));
      service.clearLeague();
    });
    service.selectLeague(route(1000));

    const replayed: (League | null)[] = [];
    const lateView = service.selectedLeague$.subscribe((league) =>
      replayed.push(league)
    );

    expect(replayed).toEqual([currentLeague]);

    lateView.unsubscribe();
    keepAlive.unsubscribe();
  });

  // Dieselbe Falle bei leagues$: Jede Ligawahl abonniert die Liste über
  // getLeague neu und bekam mit unbegrenztem Puffer jede je geladene Liste.
  it('spielt einem späten Abo von leagues$ nur die aktuelle Ligenliste nach', () => {
    const season$ = new BehaviorSubject(17);
    const leagueService = new LeagueService(
      TestBed.inject(HttpClient),
      {
        ...associationServiceMock,
        selectedSeasonId$: season$,
      } as unknown as AssociationService,
      routerMock as unknown as Router
    );

    const keepAlive = leagueService.leagues$.subscribe();
    httpMock.expectOne(leaguesUrl(17)).flush([pastLeague]);
    season$.next(18);
    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);

    const replayed: (League[] | null)[] = [];
    const late = leagueService.leagues$.subscribe((l) => replayed.push(l));

    expect(replayed).toEqual([[currentLeague]]);

    late.unsubscribe();
    keepAlive.unsubscribe();
  });

  // Jede Ansicht ruft beim Aufbau selectAssociation auf, und
  // selectedAssociation$ meldet denselben Verband dann erneut. Das lud die
  // Ligenliste jedes Mal neu.
  it('lädt die Ligenliste nicht neu, wenn derselbe Verband erneut gemeldet wird', () => {
    const association$ = new BehaviorSubject<GameOperation | null>(association);
    const leagueService = new LeagueService(
      TestBed.inject(HttpClient),
      {
        ...associationServiceMock,
        selectedAssociation$: association$,
      } as unknown as AssociationService,
      routerMock as unknown as Router
    );

    const sub = leagueService.leagues$.subscribe();
    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);

    association$.next({ ...association });
    httpMock.expectNone(leaguesUrl(18));

    association$.next({ id: 2, path: 'ost' } as GameOperation);
    httpMock
      .expectOne(`${environment.apiURL}game_operations/2/leagues/18.json`)
      .flush([]);

    sub.unsubscribe();
  });

  // Dieselbe Liga erneut gemeldet löste bei jedem Abnehmer einen zweiten
  // Abruf von Spielplan, Tabelle und Scorer aus. Ein Ligawechsel innerhalb
  // derselben Ansicht (league-host ruft selectLeague je Routenparameter, ohne
  // clearLeague dazwischen) muss aber durchkommen.
  it('meldet dieselbe Liga nur einmal, eine andere oder nach dem Verlassen aber wieder', () => {
    const route = (id: number) =>
      ({
        snapshot: { params: { leagueId: String(id) } },
      }) as unknown as ActivatedRoute;
    const otherLeague = { id: 1001, name: 'Andere Liga' } as League;
    const seen: (number | null)[] = [];
    const sub = service.selectedLeague$.subscribe((l) =>
      seen.push(l?.id ?? null)
    );

    service.selectLeague(route(1000));
    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague, otherLeague]);
    service.selectLeague(route(1000));
    expect(seen).toEqual([null, 1000]);

    service.selectLeague(route(1001));
    expect(seen).toEqual([null, 1000, 1001]);

    service.clearLeague();
    service.selectLeague(route(1001));
    expect(seen).toEqual([null, 1000, 1001, null, 1001]);

    sub.unsubscribe();
  });

  // Deep-Link in eine alte Saison: Die Liga kommt erst einzeln, dann zieht
  // der tap die Saison nach, und leagues$ liefert dieselbe Liga als NEUES
  // Objekt. Verglichen wird deshalb die Kennung, nicht die Referenz. Und weil
  // der tap vor der Entdopplung steht, stellt er den Saison-Switcher auch dann
  // zurück, wenn die Saison von außen wechselt, während die Liga offen ist.
  it('meldet beim Deep-Link in eine alte Saison die Liga einmal und hält den Saison-Switcher auf ihr', () => {
    const season$ = new BehaviorSubject(18);
    const selectSeason = jasmine
      .createSpy('selectSeason')
      .and.callFake((id: number) => season$.next(id));
    const leagueService = new LeagueService(
      TestBed.inject(HttpClient),
      {
        ...associationServiceMock,
        selectedSeasonId$: season$,
        selectSeason,
      } as unknown as AssociationService,
      routerMock as unknown as Router
    );
    const seen: (number | null)[] = [];
    const sub = leagueService.selectedLeague$.subscribe((l) =>
      seen.push(l?.id ?? null)
    );

    leagueService.selectLeague({
      snapshot: { params: { leagueId: '944' } },
    } as unknown as ActivatedRoute);
    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);
    httpMock.expectOne(singleLeagueUrl).flush(pastLeague);
    // Der tap hat Saison 12 gewählt, die Liste dieser Saison enthält 944.
    expect(selectSeason).toHaveBeenCalledWith(12);
    httpMock.expectOne(leaguesUrl(12)).flush([{ ...pastLeague }]);

    expect(seen).toEqual([null, 944]);

    // Saison springt von außen zurück (z. B. init.json kommt spät).
    selectSeason.calls.reset();
    season$.next(18);
    httpMock.expectOne(leaguesUrl(18)).flush([currentLeague]);
    expect(selectSeason).toHaveBeenCalledWith(12);
    httpMock.expectOne(leaguesUrl(12)).flush([{ ...pastLeague }]);
    expect(seen).toEqual([null, 944]);

    sub.unsubscribe();
  });

  it('changeSeason ohne geöffnete Liga stellt die Saison direkt um', () => {
    service.changeSeason(12);

    expect(associationServiceMock.selectSeason).toHaveBeenCalledWith(12);
    expect(routerMock.navigate).not.toHaveBeenCalled();
  });

  it('changeSeason mit geöffneter Liga navigiert zur Verbands-Übersicht und stellt erst danach die Saison um', async () => {
    // paramsInheritanceStrategy 'always': association liegt direkt auf der Liga-Route.
    const route = {
      snapshot: { params: { leagueId: '944', association: 'fvd' } },
    } as unknown as ActivatedRoute;
    service.selectLeague(route);

    service.changeSeason(12);

    expect(routerMock.navigate).toHaveBeenCalledWith(['/', 'fvd']);
    // Reihenfolge: Navigation zuerst, Saison erst im then() (siehe changeSeason).
    expect(associationServiceMock.selectSeason).not.toHaveBeenCalled();

    await routerMock.navigate.calls.mostRecent().returnValue;
    expect(associationServiceMock.selectSeason).toHaveBeenCalledWith(12);
  });

  it('changeSeason lässt die Saison unverändert, wenn die Navigation nicht zustande kommt', async () => {
    routerMock.navigate.and.returnValue(Promise.resolve(false));
    const route = {
      snapshot: { params: { leagueId: '944', association: 'fvd' } },
    } as unknown as ActivatedRoute;
    service.selectLeague(route);

    service.changeSeason(12);
    await routerMock.navigate.calls.mostRecent().returnValue;

    // Liga-Seite ist noch offen – selectSeason würde nur den Tap-Reset auslösen.
    expect(associationServiceMock.selectSeason).not.toHaveBeenCalled();
  });

  it('adminScheduleExportUrl zeigt auf den Export der Liga', () => {
    expect(service.adminScheduleExportUrl(944, 'xlsx')).toBe(
      `${environment.apiURL}admin/leagues/944/schedule_export.xlsx`
    );
    expect(service.adminScheduleExportUrl(944, 'csv')).toBe(
      `${environment.apiURL}admin/leagues/944/schedule_export.csv`
    );
  });

  it('changeSeason nach clearLeague stellt die Saison wieder direkt um', () => {
    const route = {
      snapshot: { params: { leagueId: '944', association: 'fvd' } },
    } as unknown as ActivatedRoute;
    service.selectLeague(route);
    service.clearLeague();

    service.changeSeason(15);

    expect(associationServiceMock.selectSeason).toHaveBeenCalledWith(15);
    expect(routerMock.navigate).not.toHaveBeenCalled();
  });
});
