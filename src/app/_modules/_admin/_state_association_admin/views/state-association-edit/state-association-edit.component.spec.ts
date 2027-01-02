import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { RouterTestingHarness } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { BehaviorSubject, of, throwError } from 'rxjs';
import {
  getTranslocoTestingModule,
  NotificationService,
  SessionService,
  StateAssociationService,
} from '@floorball/core';
import { StateAssociation, User } from '@floorball/types';
import { UikitCommonModule } from '@floorball/uikit/common';
import {
  INHERITED_SETTINGS,
  StateAssociationEditComponent,
} from './state-association-edit.component';

// Untergeordneter Landesverband, wie ihn der Detail-Endpunkt liefert: eigene
// Postfächer leer, die geerbten Werte als effective_* daneben.
//
// Die eigenen Einstellungen weichen bewusst von den geerbten ab. Das ist der
// Bestand, den ein Kind-LV nach dem Anhängen eines Verbunds behält: gespeichert
// bleibt er stehen, gelesen wird er nirgends mehr. Die Maske darf ihn deshalb
// weder anzeigen noch zurückschreiben.
const KIND_LV: StateAssociation = {
  id: 2,
  name: 'Kind-LV',
  short_name: 'KLV',
  parent_id: 1,
  parent_name: 'Verbund Ost',
  vsk_email: null,
  sbk_email: null,
  rsk_email: null,
  express_license_enabled: true,
  scan_required: true,
  referee_license_review_enabled: false,
  referee_assignment_external_enabled: false,
  referee_assignment_enabled: false,
  person_level_assignment_default: false,
  report_form_email_enabled: false,
  manual_proceeding_creation: false,
  effective_referee_license_review_enabled: true,
  effective_express_license_enabled: false,
  effective_scan_required: false,
  effective_referee_assignment_external_enabled: true,
  effective_referee_assignment_enabled: true,
  effective_person_level_assignment_default: true,
  effective_report_form_email_enabled: true,
  effective_manual_proceeding_creation: true,
  effective_requested_license_playable: true,
  effective_vsk_email: 'vsk@verbund.example.com',
  effective_sbk_email: 'sbk@verbund.example.com',
  effective_rsk_email: null,
  // Zuständigkeitsbereich: Sachsen-Anhalt selbst, Sachsen kommt über einen
  // untergeordneten Verband dazu. Die Vererbung läuft hier nach unten, deshalb
  // steht in effective_states mehr als in states. Die Kinder stehen als
  // short_hash in `children`, also ohne ihre eigenen `states` — genau deshalb
  // wird der geerbte Rest aus effective_states gerechnet.
  states: ['de-st'],
  effective_states: ['de-sn', 'de-st'],
  children: [{ id: 3, name: 'Enkel-LV', short_name: 'ELV' }],
  checklist_items: [],
  releases: [],
};

describe('StateAssociationEditComponent', () => {
  let service: jasmine.SpyObj<StateAssociationService>;

  const createComponent = () => {
    const fixture = TestBed.createComponent(StateAssociationEditComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  };

  beforeEach(async () => {
    service = jasmine.createSpyObj<StateAssociationService>(
      'StateAssociationService',
      [
        'adminGetAll',
        'adminGet',
        'adminGetReleaseCandidates',
        'adminUpdate',
        'adminCreate',
      ]
    );
    // Bewusst leer: Ein regionaler SBK bekommt über adminGetAll nur die eigenen
    // Landesverbände, den übergeordneten Verbund nicht. Name und geerbte Werte
    // dürfen davon nicht abhängen.
    service.adminGetAll.and.returnValue(of([]));
    service.adminGet.and.returnValue(of(KIND_LV));
    service.adminGetReleaseCandidates.and.returnValue(of([]));
    service.adminUpdate.and.returnValue(of(KIND_LV));
    service.adminCreate.and.returnValue(of(KIND_LV));

    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        RouterTestingModule,
        getTranslocoTestingModule(),
      ],
      declarations: [StateAssociationEditComponent],
      providers: [
        { provide: StateAssociationService, useValue: service },
        {
          provide: SessionService,
          useValue: { currentUser$: of(null) } as unknown as SessionService,
        },
        {
          provide: NotificationService,
          useValue: jasmine.createSpyObj<NotificationService>(
            'NotificationService',
            ['success', 'error']
          ),
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { params: { id: '2' } } },
        },
      ],
    })
      .overrideTemplate(StateAssociationEditComponent, '')
      .compileComponents();
  });

  // Der Abschnitt „Spielbetrieb" haengt an einem eigenen, engeren Recht als die
  // Maske selbst: Der globale SBK darf den Verband pflegen, aber am Spielbetrieb
  // haengen zwei Felder, die Rechte verschieben. Die API antwortet ihm mit 403,
  // und der ErrorInterceptor wuerde ihn aus dieser Maske werfen -- der Abschnitt
  // darf ihm deshalb nicht einmal angezeigt werden.
  it('zeigt den Spielbetriebs-Abschnitt nur bundesweiten Admins', () => {
    const component = createComponent();

    expect(component.canManageGameOperation).toBeFalse();

    component.currentUser = {
      permissions: { menu_item_state_association_sbk: true },
    } as unknown as User;
    expect(component.canManageGameOperation).toBeFalse();

    component.currentUser = {
      permissions: { menu_item_game_operation_admin: true },
    } as unknown as User;
    expect(component.canManageGameOperation).toBeTrue();
  });

  it('nennt den Verbund aus dem Detail-Datensatz, nicht aus der Liste', () => {
    expect(createComponent().stateAssociation.parent_name).toBe('Verbund Ost');
  });

  it('zeigt den geerbten Wert nur fuer den gespeicherten Verbund', () => {
    const component = createComponent();

    expect(component.showInheritedValues).toBeTrue();
    expect(component.inheritedPending).toBeFalse();
    expect(component.mailboxPlaceholder('sbk')).toBe('sbk@verbund.example.com');

    // Auswahl umgestellt, aber noch nicht gespeichert: die effective_*-Werte
    // gehören noch zum alten Verbund und dürfen nicht angezeigt werden.
    component.stateAssociation.parent_id = 99;

    expect(component.showInheritedValues).toBeFalse();
    expect(component.inheritedPending).toBeTrue();
    expect(component.mailboxPlaceholder('sbk')).toBe('');
  });

  it('zeigt bei einem Kind-LV die Einstellungen des Verbunds', () => {
    const component = createComponent();

    // Nicht der eigene (stehengebliebene) Stand, sondern der geerbte: Der ist
    // der einzige, den das Backend noch liest.
    expect(component.setting('scan_required')).toBeFalse();
    expect(component.setting('express_license_enabled')).toBeFalse();
    expect(component.setting('referee_license_review_enabled')).toBeTrue();
    expect(component.setting('report_form_email_enabled')).toBeTrue();
    expect(component.setting('manual_proceeding_creation')).toBeTrue();
    expect(component.setting('requested_license_playable')).toBeTrue();
    // Der Ansetzungsweg ebenso.
    expect(component.assignmentMode).toBe('person');
    expect(component.personLevelAssignmentDefault).toBeTrue();
  });

  it('zeigt den eigenen Stand, solange der Verbund nicht gespeichert ist', () => {
    const component = createComponent();
    component.stateAssociation.parent_id = 99;

    // Die effective_*-Werte gehören noch zum alten Verbund. Bis zum Speichern
    // bleibt deshalb der eigene Stand stehen, dazu der Hinweis im Template.
    expect(component.inheritedPending).toBeTrue();
    expect(component.setting('scan_required')).toBeTrue();
    expect(component.setting('report_form_email_enabled')).toBeFalse();
  });

  it('sendet die Einstellungen eines Kind-LV gar nicht mit', () => {
    const component = createComponent();

    component.submit();

    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    // Nicht mitsenden statt auf false zwingen: Der gespeicherte Stand bleibt
    // unangetastet und steht wieder zur Verfügung, wenn der Verbund gelöst wird.
    expect('scan_required' in payload).toBeFalse();
    expect('express_license_enabled' in payload).toBeFalse();
    expect('referee_license_review_enabled' in payload).toBeFalse();
    expect('referee_assignment_external_enabled' in payload).toBeFalse();
    expect('report_form_email_enabled' in payload).toBeFalse();
    expect('manual_proceeding_creation' in payload).toBeFalse();
    expect('requested_license_playable' in payload).toBeFalse();
    // Stammdaten und Postfächer gehen weiter mit; die Postfächer erben anders
    // (ein eigener Eintrag gewänne), am Kind-LV steht bewusst keiner.
    expect(payload.name).toBe('Kind-LV');
    expect(payload.vsk_email).toBeNull();
    expect(payload.sbk_email).toBeNull();
  });

  // api#1062 Teil B: Antragsschluss und Express-Schluss je Landesverband.
  it('sendet Antragsschluss und Express-Schluss im API-Format', () => {
    service.adminGet.and.returnValue(
      of({ ...KIND_LV, parent_id: null, parent_name: null } as StateAssociation)
    );
    const component = createComponent();

    expect(component.expressCutoffMode).toBe('game_start');
    component.requestCutoffDisplay = 'mi 23.59';
    component.expressCutoffMode = 'hours';
    expect(component.expressCutoffHours).toBe(24);
    component.expressCutoffHours = 6;
    component.submit();
    let payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.license_request_cutoff).toBe('3-23:59');
    expect(payload.express_request_cutoff).toBe('6h');

    component.expressCutoffMode = 'weekday';
    component.expressCutoffWeekday = 'Fr 12:00';
    expect(component.expressCutoffWeekday).toBe('Fr 12:00');
    component.requestCutoffDisplay = '';
    component.submit();
    payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.license_request_cutoff).toBeNull();
    expect(payload.express_request_cutoff).toBe('5-12:00');

    component.expressCutoffMode = 'game_start';
    component.submit();
    payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.express_request_cutoff).toBeNull();
  });

  it('uebernimmt beim Loesen des Verbunds die bis dahin geltenden Werte', () => {
    const component = createComponent();

    component.stateAssociation.parent_id = null;
    component.onParentChanged();
    component.submit();

    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    // Nicht der eigene (nie gepflegte) Stand: Sonst schaltete das Lösen des
    // Verbunds in derselben Speicherung den Berichtsworkflow und den
    // Ansetzungsweg ab, ohne dass irgendwo etwas davon steht.
    expect(payload.report_form_email_enabled).toBeTrue();
    expect(payload.manual_proceeding_creation).toBeTrue();
    expect(payload.referee_assignment_external_enabled).toBeTrue();
    expect(payload.referee_assignment_enabled).toBeTrue();
    expect(payload.person_level_assignment_default).toBeTrue();
    // Und umgekehrt: der eigene Haken am Kind-LV setzt sich nicht durch, wenn
    // der Verbund die Einstellung aus hatte.
    expect(payload.scan_required).toBeFalse();
    expect(payload.express_license_enabled).toBeFalse();
  });

  it('greift auch, wenn das Dropdown den Wechsel nicht meldet', () => {
    const component = createComponent();

    // Ohne den Aufruf von onParentChanged: submit() holt es nach.
    component.stateAssociation.parent_id = null;
    component.submit();

    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.report_form_email_enabled).toBeTrue();
  });

  it('sendet die Einstellungen ohne Verbund weiterhin mit', () => {
    const component = createComponent();
    // Ein Verband, der nie einen Verbund hatte: kein Loesen, keine Uebernahme.
    component.stateAssociation.parent_id = null;
    component['_persistedParentId'] = null;
    component.setSetting('scan_required', true);
    component.setSetting('requested_license_playable', true);
    component.assignmentMode = 'person';

    component.submit();

    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.scan_required).toBeTrue();
    expect(payload.referee_assignment_external_enabled).toBeTrue();
    expect(payload.referee_assignment_enabled).toBeTrue();
    // Die Staffelung steht schon im Payload: Die Voreinstellung ist nicht
    // gesetzt, obwohl die Personenebene an ist.
    expect(payload.person_level_assignment_default).toBeFalse();
    // Der neue Schalter ebenso: Er stand in INHERITED_SETTINGS und in der
    // Maske, fehlte aber im handgeschriebenen Payload-Block — die Checkbox
    // liess sich anhaken und der Wert verschwand beim Speichern spurlos.
    expect(payload.requested_license_playable).toBeTrue();
  });

  describe('Ansetzungsweg', () => {
    let component: StateAssociationEditComponent;

    beforeEach(() => {
      component = createComponent();
      component.stateAssociation.parent_id = null;
      component['_persistedParentId'] = null;
    });

    it('bildet die drei Schalter auf eine Auswahl ab', () => {
      component.setSetting('referee_assignment_external_enabled', false);
      expect(component.assignmentMode).toBe('none');

      component.setSetting('referee_assignment_external_enabled', true);
      component.setSetting('referee_assignment_enabled', false);
      expect(component.assignmentMode).toBe('club');

      component.setSetting('referee_assignment_enabled', true);
      expect(component.assignmentMode).toBe('person');
    });

    it('sendet die Coach-Ansetzung im reduzierten Modus mit', () => {
      component.assignmentMode = 'club';
      component.coachAssignment = true;

      component.submit();

      const payload = service.adminUpdate.calls.mostRecent()
        .args[1] as StateAssociation;
      expect(payload.referee_assignment_external_enabled).toBeTrue();
      expect(payload.referee_assignment_enabled).toBeFalse();
      expect(payload.coach_assignment_enabled).toBeTrue();
    });

    // Sonst bliebe die Unteroption im Modell stehen und tauchte beim
    // Zurückwechseln unerwartet aktiv wieder auf.
    it('verwirft beim Wechsel die Unteroption der alten Moeglichkeit', () => {
      component.assignmentMode = 'club';
      component.coachAssignment = true;
      component.assignmentMode = 'person';
      component.personLevelAssignmentDefault = true;

      expect(component.coachAssignment).toBeFalse();
      component.assignmentMode = 'club';
      expect(component.coachAssignment).toBeFalse();
      expect(component.personLevelAssignmentDefault).toBeFalse();

      component.assignmentMode = 'none';
      component.submit();
      const payload = service.adminUpdate.calls.mostRecent()
        .args[1] as StateAssociation;
      expect(payload.referee_assignment_external_enabled).toBeFalse();
      expect(payload.referee_assignment_enabled).toBeFalse();
      expect(payload.person_level_assignment_default).toBeFalse();
      expect(payload.coach_assignment_enabled).toBeFalse();
    });
  });

  // Der strukturelle Test unten prueft nur, DASS jede Einstellung im Payload
  // steht, nicht mit welchem Wert. Das genuegt nicht mehr, seit es eine
  // Einstellung mit Standard „an" gibt: In der Anlage-Maske ist das Feld noch
  // undefined, ein pauschales `?? false` haette den neuen Landesverband mit
  // gesperrter Mannschaftspflege angelegt, ohne dass irgendwo etwas davon steht.
  it('zeigt und sendet in der Anlage-Maske den Spaltenstandard', () => {
    const component = createComponent();
    component.stateAssociation = { name: 'Neuer LV', short_name: 'NLV' };
    component['_persistedParentId'] = null;

    expect(component.setting('team_info_editable_during_season')).toBeTrue();
    expect(component.setting('scan_required')).toBeFalse();

    component.submit();

    const payload = service.adminCreate.calls.mostRecent()
      .args[0] as StateAssociation;
    expect(payload.team_info_editable_during_season).toBeTrue();
    expect(payload.scan_required).toBeFalse();
  });

  // Strukturell und nicht Feld fuer Feld: Die naechste Einstellung, die jemand
  // in INHERITED_SETTINGS eintraegt, aber im Payload vergisst, faellt hier auf.
  // Der negative Test weiter oben (Kind-LV sendet nichts mit) kann das nicht
  // leisten — ein Schluessel, der nirgends geschrieben wird, besteht ihn.
  it('sendet ohne Verbund JEDE Einstellung aus INHERITED_SETTINGS mit', () => {
    const component = createComponent();
    component.stateAssociation.parent_id = null;
    component['_persistedParentId'] = null;

    component.submit();

    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    INHERITED_SETTINGS.forEach((key) => {
      expect(key in payload)
        .withContext(`${key} fehlt im Payload`)
        .toBeTrue();
    });
  });

  it('trennt eigene und geerbte Bundeslaender', () => {
    const component = createComponent();

    expect(component.isStateSelected('de-st')).toBeTrue();
    // Sachsen kommt über einen untergeordneten Verband und steht deshalb nicht
    // als eigene Auswahl da, sondern als Hinweis.
    expect(component.isStateSelected('de-sn')).toBeFalse();
    expect(component.inheritedStates).toEqual(['de-sn']);
    expect(component.inheritedStateNames).toBe('Sachsen');
  });

  it('zaehlt ein abgewaehltes eigenes Bundesland nicht als geerbt', () => {
    // effective_states ist ein Serverwert zum gespeicherten Stand, die Auswahl
    // im Formular läuft ihm voraus. Ohne den gemerkten Stand rutschte das
    // gerade abgewählte Sachsen-Anhalt in die geerbten, und die Maske
    // behauptete, es käme über einen untergeordneten Verband.
    const component = createComponent();

    component.toggleState('de-st');

    expect(component.inheritedStates).toEqual(['de-sn']);
    expect(component.inheritedStateNames).toBe('Sachsen');
  });

  it('meldet einen Speicherfehler nicht selbst', () => {
    // Das übernimmt der ErrorInterceptor für jeden Status. Ein zweiter Toast
    // wäre eine Dublette, und weil beide nicht selbst schließen und ein
    // Fehlschlag nicht navigiert, stapeln sie sich mit jedem Versuch (#228).
    const notification = TestBed.inject(
      NotificationService
    ) as jasmine.SpyObj<NotificationService>;
    service.adminUpdate.and.returnValue(
      throwError(() => ({ status: 422, error: { errors: ['kaputt'] } }))
    );
    const component = createComponent();

    component.submit();

    expect(notification.error).not.toHaveBeenCalled();
    expect(component.saving).toBeFalse();
  });

  it('schaltet ein Bundesland um und haelt die Auswahl sortiert', () => {
    const component = createComponent();

    component.toggleState('de-nw');
    component.toggleState('de-be');

    // Sortiert und nicht in Klickreihenfolge, damit die Anzeige stabil bleibt.
    expect(component.stateAssociation.states).toEqual([
      'de-be',
      'de-nw',
      'de-st',
    ]);

    component.toggleState('de-st');

    expect(component.stateAssociation.states).toEqual(['de-be', 'de-nw']);
  });

  it('sendet den Zustaendigkeitsbereich mit', () => {
    const component = createComponent();
    component.toggleState('de-st');
    component.toggleState('de-nw');

    component.submit();

    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.states).toEqual(['de-nw']);
  });

  it('nennt den ganzen greifenden Bereich im Klartext', () => {
    // Nur-Lese-Ansicht der SBK: eigene und geerbte Bundesländer zusammen.
    expect(createComponent().effectiveStateNames).toBe(
      'Sachsen, Sachsen-Anhalt'
    );
  });
});

// Die Reiter mit echtem Template und echtem Router: Welcher Reiter offen ist,
// steht in `?reiter=`, und welche es gibt, haengt an Modus, Verbund und Recht.
describe('StateAssociationEditComponent Reiter', () => {
  let service: jasmine.SpyObj<StateAssociationService>;
  let user$: BehaviorSubject<User | null>;

  const OHNE_VERBUND: StateAssociation = {
    ...KIND_LV,
    parent_id: null,
    parent_name: null,
  };

  const GO_ADMIN = {
    permissions: { menu_item_game_operation_admin: true },
  } as unknown as User;

  beforeEach(async () => {
    user$ = new BehaviorSubject<User | null>(null);
    service = jasmine.createSpyObj<StateAssociationService>(
      'StateAssociationService',
      ['adminGetAll', 'adminGet', 'adminGetReleaseCandidates', 'adminUpdate']
    );
    service.adminGetAll.and.returnValue(of([]));
    // Kopie je Test: die Maske schreibt in den geladenen Datensatz.
    service.adminGet.and.callFake(() => of({ ...OHNE_VERBUND }));
    service.adminGetReleaseCandidates.and.returnValue(of([]));
    service.adminUpdate.and.returnValue(of(OHNE_VERBUND));

    await TestBed.configureTestingModule({
      imports: [FormsModule, UikitCommonModule, getTranslocoTestingModule()],
      declarations: [StateAssociationEditComponent],
      // fb-game-operation-section kommt aus einem anderen Modul.
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provideRouter([
          {
            path: 'verwaltung/landesverbaende/neu',
            component: StateAssociationEditComponent,
          },
          {
            path: 'verwaltung/landesverbaende/:id/bearbeiten',
            component: StateAssociationEditComponent,
          },
          { path: 'verwaltung/landesverbaende', children: [] },
        ]),
        { provide: StateAssociationService, useValue: service },
        {
          provide: SessionService,
          useValue: { currentUser$: user$ } as unknown as SessionService,
        },
        {
          provide: NotificationService,
          useValue: jasmine.createSpyObj<NotificationService>(
            'NotificationService',
            ['success', 'error']
          ),
        },
      ],
    }).compileComponents();
  });

  // whenStable, weil ngModel seinen Wert erst asynchron ins Feld schreibt;
  // eine Eingabe davor wuerde wieder ueberschrieben.
  const settle = async (harness: RouterTestingHarness) => {
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  };

  const open = async (url: string) => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, StateAssociationEditComponent);
    await settle(harness);
    return harness;
  };

  const root = (harness: RouterTestingHarness) =>
    harness.routeNativeElement as HTMLElement;

  const tabIds = (harness: RouterTestingHarness) =>
    Array.from(root(harness).querySelectorAll('[role="tab"]')).map((el) =>
      el.getAttribute('data-testid')
    );

  // Der sichtbare Reiterinhalt; mit fbTabKeepAlive bleiben andere versteckt
  // im DOM stehen.
  const activePanel = (harness: RouterTestingHarness) =>
    root(harness).querySelector(
      '[role="tabpanel"]:not([hidden])'
    ) as HTMLElement | null;

  const panel = (harness: RouterTestingHarness) =>
    activePanel(harness)?.getAttribute('data-testid');

  const switchTo = async (harness: RouterTestingHarness, id: string) => {
    (
      root(harness).querySelector(`[data-testid="tab-${id}"]`) as HTMLElement
    ).click();
    await settle(harness);
  };

  const type = (harness: RouterTestingHarness, selector: string, v: string) => {
    const input = activePanel(harness)!.querySelector(
      selector
    ) as HTMLInputElement;
    input.value = v;
    input.dispatchEvent(new Event('input'));
  };

  const saveButton = (harness: RouterTestingHarness) =>
    activePanel(harness)?.querySelector(
      'button[type="submit"]'
    ) as HTMLButtonElement | null;

  it('oeffnet die Stammdaten als Standard', async () => {
    const harness = await open('/verwaltung/landesverbaende/2/bearbeiten');

    // Ohne Recht am Spielbetrieb kein Reiter Spielbetrieb: der Abschnitt
    // rendert dann nichts, der Reiter waere leer.
    expect(tabIds(harness)).toEqual([
      'tab-stammdaten',
      'tab-einstellungen',
      'tab-freigaben',
      'tab-medien',
    ]);
    expect(panel(harness)).toBe('tabpanel-stammdaten');
    expect(activePanel(harness)?.querySelector('input[name="name"]'))
      .withContext('Name steht in den Stammdaten')
      .not.toBeNull();
  });

  it('zeigt den Reiter Spielbetrieb mit Recht am Spielbetrieb', async () => {
    user$.next(GO_ADMIN);
    const harness = await open('/verwaltung/landesverbaende/2/bearbeiten');

    expect(tabIds(harness)).toEqual([
      'tab-stammdaten',
      'tab-einstellungen',
      'tab-freigaben',
      'tab-medien',
      'tab-spielbetrieb',
    ]);
  });

  it('behaelt den Spielbetrieb beim Reiterwechsel', async () => {
    // Der Abschnitt haelt eigene Eingaben und Anfragen; zerstoert verloere
    // er beides.
    user$.next(GO_ADMIN);
    const harness = await open(
      '/verwaltung/landesverbaende/2/bearbeiten?reiter=spielbetrieb'
    );
    const section = root(harness).querySelector('fb-game-operation-section');
    expect(section).not.toBeNull();

    await switchTo(harness, 'stammdaten');
    await switchTo(harness, 'spielbetrieb');

    expect(root(harness).querySelector('fb-game-operation-section')).toBe(
      section
    );
  });

  it('oeffnet den Reiter aus der URL', async () => {
    const harness = await open(
      '/verwaltung/landesverbaende/2/bearbeiten?reiter=einstellungen'
    );

    expect(panel(harness)).toBe('tabpanel-einstellungen');
    expect(
      activePanel(harness)?.querySelector(
        'input[name="requested_license_playable"]'
      )
    ).not.toBeNull();
    // Speichern steht auch hier, die Einstellungen gehen ueber submit().
    expect(saveButton(harness)).not.toBeNull();
  });

  it('zeigt im Spielbetrieb und in den Freigaben keinen Formular-Knopf', async () => {
    // Beide speichern selbst; ein Speichern-Knopf darunter liesse glauben,
    // er gehoere dazu.
    user$.next(GO_ADMIN);
    const harness = await open('/verwaltung/landesverbaende/2/bearbeiten');
    for (const reiter of ['spielbetrieb', 'freigaben']) {
      await switchTo(harness, reiter);
      expect(panel(harness)).toBe(`tabpanel-${reiter}`);
      expect(saveButton(harness)).withContext(reiter).toBeNull();
    }
  });

  it('laesst Freigaben weg, wenn ein Verbund darueber steht', async () => {
    service.adminGet.and.callFake(() => of({ ...KIND_LV }));
    const harness = await open(
      '/verwaltung/landesverbaende/2/bearbeiten?reiter=freigaben'
    );

    expect(tabIds(harness)).not.toContain('tab-freigaben');
    // Unbekannter Reiter faellt auf den Standard zurueck.
    expect(panel(harness)).toBe('tabpanel-stammdaten');
  });

  it('zeigt beim Anlegen nur Stammdaten und Einstellungen', async () => {
    const harness = await open('/verwaltung/landesverbaende/neu');

    expect(tabIds(harness)).toEqual(['tab-stammdaten', 'tab-einstellungen']);
  });

  it('markiert die Stammdaten, solange der Name fehlt', async () => {
    const harness = await open('/verwaltung/landesverbaende/2/bearbeiten');
    const tab = () =>
      root(harness).querySelector(
        '[data-testid="tab-stammdaten"]'
      ) as HTMLElement;

    expect(tab().textContent).not.toContain('!');

    type(harness, 'input[name="name"]', '  ');
    await switchTo(harness, 'einstellungen');

    // Im Reiter Einstellungen ist das Namensfeld nicht im DOM; die Markierung
    // zeigt, warum Speichern gesperrt ist.
    expect(panel(harness)).toBe('tabpanel-einstellungen');
    expect(tab().textContent).toContain('!');
    expect(saveButton(harness)!.disabled).toBeTrue();
  });

  // Jeder Reiter hat sein eigenes <form>, alle speichern denselben Datensatz:
  // Eingaben aus einem anderen, gerade nicht gerenderten Reiter muessen mit.
  it('speichert in Logo & Banner auch den geaenderten Namen', async () => {
    const harness = await open('/verwaltung/landesverbaende/2/bearbeiten');

    type(harness, 'input[name="name"]', 'Neuer Name');
    await switchTo(harness, 'medien');
    type(harness, 'input[type="url"]', 'https://example.com/werbung');
    saveButton(harness)!.click();
    await settle(harness);

    expect(service.adminUpdate).toHaveBeenCalledTimes(1);
    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.name).toBe('Neuer Name');
    expect(payload.banner_link_url).toBe('https://example.com/werbung');
  });

  it('speichert aus den Stammdaten einen Haken aus den Einstellungen', async () => {
    const harness = await open(
      '/verwaltung/landesverbaende/2/bearbeiten?reiter=einstellungen'
    );

    (
      activePanel(harness)!.querySelector(
        'input[name="requested_license_playable"]'
      ) as HTMLInputElement
    ).click();
    await switchTo(harness, 'stammdaten');
    saveButton(harness)!.click();
    await settle(harness);

    expect(service.adminUpdate).toHaveBeenCalledTimes(1);
    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.requested_license_playable).toBeTrue();
  });
  // Review 30.12.2026: Die Frist formatiert erst beim Verlassen um, und Enter
  // im Feld speichert den getippten Wert, nicht den alten.
  it('übernimmt die getippte Frist auch beim Speichern per Enter', async () => {
    service.adminGet.and.callFake(() =>
      of({ ...OHNE_VERBUND, license_deadline: '03-31' })
    );
    const harness = await open(
      '/verwaltung/landesverbaende/2/bearbeiten?reiter=einstellungen'
    );
    const input = activePanel(harness)!.querySelector(
      '[data-test="license-deadline"]'
    ) as HTMLInputElement;
    expect(input.value).toBe('31.03.');

    input.focus();
    input.value = '1.8';
    input.dispatchEvent(new Event('input'));
    harness.detectChanges();
    // Beim Tippen formatiert nichts um.
    expect(input.value).toBe('1.8');

    // Enter im Feld: Das Formular wird abgeschickt, der Fokus bleibt im Feld.
    (input.form as HTMLFormElement).requestSubmit();
    await settle(harness);

    expect(service.adminUpdate).toHaveBeenCalledTimes(1);
    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.license_deadline).toBe('08-01');
  });

  for (const [typed, saved] of [
    ['15.1.', '01-15'],
    ['', null],
  ] as [string, string | null][]) {
    it(`speichert die eigene Zweitlizenz-Frist „${typed}“ als ${saved}`, async () => {
      service.adminGet.and.callFake(() =>
        of({ ...OHNE_VERBUND, second_license_deadline: '02-10' })
      );
      const harness = await open(
        '/verwaltung/landesverbaende/2/bearbeiten?reiter=einstellungen'
      );
      const input = activePanel(harness)!.querySelector(
        '[data-test="second-license-deadline"]'
      ) as HTMLInputElement;
      expect(input.value).toBe('10.02.');

      input.value = typed;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      (input.form as HTMLFormElement).requestSubmit();
      await settle(harness);

      const payload = service.adminUpdate.calls.mostRecent()
        .args[1] as StateAssociation;
      expect(payload.second_license_deadline).toBe(saved);
    });
  }

  it('speichert Altersgrenze und Tauschregel des Landesverbands', async () => {
    service.adminGet.and.callFake(() =>
      of({ ...OHNE_VERBUND, second_license_email: 'antrag@example.com' })
    );
    const harness = await open(
      '/verwaltung/landesverbaende/2/bearbeiten?reiter=einstellungen'
    );
    const panel = activePanel(harness)!;
    const select = panel.querySelector(
      '[data-test="second-license-max-class"]'
    ) as HTMLSelectElement;
    const swap = panel.querySelector(
      '[data-test="gf-swap-within-club-only"]'
    ) as HTMLInputElement;
    expect(select.value).toBe('');
    expect(swap.checked).toBeFalse();

    select.value = 'U21';
    select.dispatchEvent(new Event('change'));
    swap.click();
    (select.form as HTMLFormElement).requestSubmit();
    await settle(harness);

    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.second_license_men_max_class).toBe('U21');
    expect(payload.gf_swap_within_club_only).toBeTrue();
    expect(payload.second_license_email).toBe('antrag@example.com');
  });

  const FD: StateAssociation = {
    ...OHNE_VERBUND,
    gf_national: true,
    gf_license_requests_enabled: false,
    gf_quota_limit: 6,
  };

  async function openFd(rights: Partial<StateAssociation>) {
    service.adminGet.and.callFake(() => of({ ...FD, ...rights }));
    const harness = await open(
      '/verwaltung/landesverbaende/2/bearbeiten?reiter=einstellungen'
    );
    const panel = activePanel(harness)!;
    return {
      harness,
      panel,
      toggle: panel.querySelector(
        '[data-test="gf-requests-enabled"]'
      ) as HTMLInputElement,
    };
  }

  it('Floorball Deutschland: Admin schaltet den Zweitlizenz-Antrag für alle', async () => {
    const { harness, panel, toggle } = await openFd({
      gf_quota_writable: true,
      gf_switch_writable: true,
    });
    expect(
      panel.querySelector('[data-test="second-license-deadline"]')
    ).toBeNull();
    expect(
      panel.querySelector('[data-test="second-license-max-class"]')
    ).toBeNull();
    expect(
      panel.querySelector('[data-test="gf-swap-within-club-only"]')
    ).toBeNull();
    expect(toggle.disabled).toBeFalse();
    toggle.click();
    (toggle.form as HTMLFormElement).requestSubmit();
    await settle(harness);
    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect(payload.gf_license_requests_enabled).toBeTrue();
    expect(payload.gf_national).toBeTrue();
    expect(payload.gf_quota_limit).toBe(6);
  });

  it('Floorball Deutschland: die SBK FD sieht den Schalter nur', async () => {
    const { harness, toggle } = await openFd({
      gf_quota_writable: true,
      gf_switch_writable: false,
    });
    expect(toggle.disabled).toBeTrue();
    (toggle.form as HTMLFormElement).requestSubmit();
    await settle(harness);
    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect('gf_license_requests_enabled' in payload).toBeFalse();
    expect(payload.gf_quota_limit).toBe(6);
  });

  it('Floorball Deutschland: ohne bundesweites Recht ist auch das Kontingent gesperrt', async () => {
    const { harness, panel, toggle } = await openFd({
      gf_quota_writable: false,
      gf_switch_writable: false,
    });
    const limit = panel.querySelector(
      '[name="gf_quota_limit"]'
    ) as HTMLInputElement;
    expect(limit.disabled).toBeTrue();
    (toggle.form as HTMLFormElement).requestSubmit();
    await settle(harness);
    const payload = service.adminUpdate.calls.mostRecent()
      .args[1] as StateAssociation;
    expect('gf_quota_limit' in payload).toBeFalse();
  });
});
