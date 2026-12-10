import {
  GameService,
  getTranslocoTestingModule,
  NotificationService,
} from '@floorball/core';
import { Game } from '@floorball/types';
import { of, Subject } from 'rxjs';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { GameEditComponent } from './game-edit.component';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { FormsModule } from '@angular/forms';
import { UikitCommonModule } from '@floorball/uikit/common';

describe('GameEditComponent', () => {
  let component: GameEditComponent;
  let fixture: ComponentFixture<GameEditComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      // FormsModule und die echten UIKit-Bausteine, damit das Formular wie in
      // der App absendet: ohne NgForm gibt es kein ngSubmit, und die Tests zum
      // Doppelabsenden (#577) liefen ins Leere.
      imports: [
        getTranslocoTestingModule(),
        HttpClientTestingModule,
        FormsModule,
        UikitCommonModule,
      ],
      declarations: [GameEditComponent],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(GameEditComponent);
    component = fixture.componentInstance;
    // Die Elternansicht liefert die Mannschaften immer mit; fb-select-search
    // setzt eine Liste voraus.
    component.teams = [];
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  // newGame() läuft im Konstruktor, der Input kommt asynchron aus
  // additional_references. Würde die Voreinstellung nur dort gelesen, bliebe die
  // Markierung immer aus – und weil die Maske das Feld beim Speichern trotzdem
  // mitschickt, käme auch die serverseitige Voreinstellung nicht zum Zug.
  it('übernimmt die Verbands-Voreinstellung, wenn der Input nachträglich eintrifft', () => {
    expect(component.game.person_level_assignment).toBe(false);

    component.personLevelAssignmentDefault = true;
    component.ngOnChanges();

    expect(component.game.person_level_assignment).toBe(true);
  });

  it('überschreibt eine von Hand entfernte Markierung nicht', () => {
    component.personLevelAssignmentDefault = true;
    component.ngOnChanges();
    expect(component.game.person_level_assignment).toBe(true);

    component.togglePersonLevelAssignment();
    expect(component.game.person_level_assignment).toBe(false);

    // Erneutes Eintreffen der Inputs darf die Entscheidung nicht zurückdrehen.
    component.ngOnChanges();
    expect(component.game.person_level_assignment).toBe(false);
  });

  // Die Felder sind bewusst `null` und nicht 0, wenn nichts festgesetzt ist:
  // 0 waere ein ausdrueckliches 0:0 und wuerde die Liga-Vorgabe stillschweigend
  // ueberschreiben.
  it('uebernimmt ein festgesetztes Forfait-Ergebnis aus dem Spiel', () => {
    component.existingGame = {
      id: 7,
      forfait: 1,
      forfait_home_goals: 2,
      forfait_guest_goals: 9,
    } as unknown as typeof component.existingGame;

    component.resetGame();

    expect(component.forfaitHomeGoals).toBe(2);
    expect(component.forfaitGuestGoals).toBe(9);
    expect(component.hasForfaitResultChanges).toBe(false);
  });

  it('laesst die Torfelder leer, wenn nichts festgesetzt ist', () => {
    component.existingGame = {
      id: 7,
      forfait: 1,
    } as unknown as typeof component.existingGame;

    component.resetGame();

    expect(component.forfaitHomeGoals).toBeNull();
    expect(component.forfaitGuestGoals).toBeNull();
  });

  // Ein halbes Ergebnis weist die API ab. Die Maske muss es vorher sagen, sonst
  // laeuft die Eingabe in eine Fehlermeldung ohne Bezug.
  it('erkennt ein halbes Forfait-Ergebnis', () => {
    component.forfaitHomeGoals = 3;
    component.forfaitGuestGoals = null;

    expect(component.forfaitResultIncomplete).toBe(true);

    component.forfaitGuestGoals = 0;

    expect(component.forfaitResultIncomplete).toBe(false);
  });

  // Der Hinweis nennt, was ohne Eintrag gewertet wuerde. Bei beidseitiger
  // Wertung sind das negative Tore -- die Vorgabe belastet dort das
  // Torverhaeltnis.
  it('zeigt die Liga-Vorgabe passend zur Wertung', () => {
    component.existingGame = {
      id: 7,
      forfait: 1,
      forfait_default_goals: 8,
    } as unknown as typeof component.existingGame;
    expect(component.forfaitDefaultResult).toBe('0:8');

    component.existingGame = {
      id: 7,
      forfait: 2,
      forfait_default_goals: 5,
    } as unknown as typeof component.existingGame;
    expect(component.forfaitDefaultResult).toBe('5:0');

    component.existingGame = {
      id: 7,
      forfait: 3,
      forfait_default_goals: 8,
    } as unknown as typeof component.existingGame;
    expect(component.forfaitDefaultResult).toBe('-8:-8');
  });

  // Zwischen Frontend- und API-Deploy fehlt das Feld. Dann lieber keinen
  // Hinweis als eine erfundene Zahl.
  it('laesst den Hinweis weg, solange die API die Vorgabe nicht liefert', () => {
    component.existingGame = {
      id: 7,
      forfait: 1,
    } as unknown as typeof component.existingGame;

    expect(component.forfaitDefaultResult).toBeNull();
  });

  // api#738: Vor der Wertung wurden started/ended ueber set_flag geschickt. Dort
  // haengt an started die Startpruefung des Spielberichts -- Aufstellung beider
  // Mannschaften und Schiedsrichter 1 -- die ein kampflos gewertetes Spiel nie
  // erfuellt. Die Wertung war damit ueberhaupt nicht setzbar. Die Marken setzt
  // jetzt die API zusammen mit der Wertung.
  it('setzt die Wertung ohne den Umweg ueber die Spielmarken', () => {
    const gameService = TestBed.inject(GameService);
    const rating = spyOn(gameService, 'updateGameRating').and.returnValue(
      of({ success: true })
    );
    const flags = spyOn(gameService, 'setGameFlags');
    // Bewusst verschiedene IDs: die Wertung haengt an `game.id`. Waeren beide
    // gleich, bliebe der Test auch dann gruen, wenn jemand auf `existingGame`
    // zurueckbaut.
    component.game.id = 7;
    component.existingGame = {
      id: 99,
      forfait: 0,
    } as unknown as typeof component.existingGame;

    component.setRatingMode('forfait-home');

    expect(rating).toHaveBeenCalledWith(7, 1);
    expect(flags).not.toHaveBeenCalled();
  });

  // Die Gegenrichtung: Genau hier tat der alte set_flag-Aufruf tatsaechlich
  // etwas, er setzte started/ended bedingungslos auf false. Das entscheidet
  // jetzt die API, die die Marken nur ohne Ereignisse und ohne Aufstellung
  // raeumt -- ein wirklich gespieltes Spiel behaelt sein Ergebnis.
  it('nimmt die Wertung ebenfalls ohne Spielmarken zurueck', () => {
    const gameService = TestBed.inject(GameService);
    const rating = spyOn(gameService, 'updateGameRating').and.returnValue(
      of({ success: true })
    );
    const flags = spyOn(gameService, 'setGameFlags');
    component.game.id = 7;
    component.existingGame = {
      id: 99,
      forfait: 1,
    } as unknown as typeof component.existingGame;

    component.setRatingMode('regular');

    expect(rating).toHaveBeenCalledWith(7, 0);
    expect(flags).not.toHaveBeenCalled();
  });

  it('laesst ein bestehendes Spiel unangetastet', () => {
    component.existingGame = {
      person_level_assignment: false,
    } as unknown as typeof component.existingGame;
    component.personLevelAssignmentDefault = true;

    component.ngOnChanges();

    expect(component.game.person_level_assignment).toBe(false);
  });
  describe('Aktionsmenue der Zeile', () => {
    const q = (sel: string): HTMLElement | null =>
      fixture.nativeElement.querySelector(sel);

    // Ein bestehendes, nicht begonnenes Spiel ohne Aenderungen: der Fall, in
    // dem alle Menueeintraege angeboten werden.
    const showExisting = (extra: Partial<Game> = {}, gameDays = 2) => {
      component.gameDayId = 5;
      component.allGameDays = Array.from({ length: gameDays }, (_, i) => ({
        id: i + 5,
      })) as unknown as typeof component.allGameDays;
      component.existingGame = {
        id: 7,
        forfait: 0,
        started: false,
        ...extra,
      } as unknown as Game;
      component.resetGame();
      fixture.detectChanges();
    };

    const openMenu = () => {
      q('[data-testid="game-menu-toggle"]')!.click();
      fixture.detectChanges();
    };

    const iconTitles = (): string[] =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          'button[title]'
        ) as NodeListOf<HTMLElement>
      ).map((b) => b.getAttribute('title') ?? '');

    it('ist geschlossen, bis es geoeffnet wird', () => {
      showExisting();
      expect(q('[data-testid="game-menu"]')).toBeNull();

      openMenu();

      expect(q('[data-testid="game-menu"]')).not.toBeNull();
      expect(q('[data-testid="game-menu-delete"]')).not.toBeNull();
      expect(q('[data-testid="game-menu-playoff"]')).not.toBeNull();
      expect(q('[data-testid="game-menu-move"]')).not.toBeNull();
    });

    it('zeigt Loeschen, Playoff und Spieltag nicht mehr als Symbol', () => {
      showExisting();

      const titles = iconTitles();
      expect(titles).not.toContain('scheduleAdmin.gameEdit.titleDeleteGame');
      expect(titles).not.toContain('scheduleAdmin.gameEdit.titleEditPlayoff');
      expect(titles).not.toContain('scheduleAdmin.gameEdit.titleMoveGameDay');
      expect(titles).toContain('scheduleAdmin.gameEdit.titleEditNotice');
    });

    // Ohne existingGame gibt es kein Menue. Die Playoff-Angaben muessen beim
    // Anlegen trotzdem erreichbar bleiben.
    it('laesst bei neuen Spielen das Playoff-Symbol stehen', () => {
      expect(q('[data-testid="game-menu-toggle"]')).toBeNull();
      expect(iconTitles()).toContain('scheduleAdmin.gameEdit.titleEditPlayoff');
    });

    it('schliesst sich nach der Auswahl und fuehrt die Aktion aus', () => {
      const gameService = TestBed.inject(GameService);
      const del = spyOn(gameService, 'deleteGame').and.returnValue(
        of({ success: true })
      );
      showExisting();
      openMenu();

      q('[data-testid="game-menu-delete"]')!.click();
      fixture.detectChanges();

      expect(del).toHaveBeenCalled();
      expect(component.menuOpen).toBe(false);
      expect(q('[data-testid="game-menu"]')).toBeNull();
    });

    it('schaltet die Playoff-Angaben ueber das Menue um', () => {
      showExisting();
      const before = component.hasGameDependencies;
      openMenu();

      q('[data-testid="game-menu-playoff"]')!.click();
      fixture.detectChanges();

      expect(component.hasGameDependencies).toBe(!before);
      expect(component.menuOpen).toBe(false);
    });

    it('schliesst sich beim Klick daneben', () => {
      showExisting();
      openMenu();

      q('[data-testid="game-menu-backdrop"]')!.click();
      fixture.detectChanges();

      expect(q('[data-testid="game-menu"]')).toBeNull();
    });

    // Nach dem Oeffnen liegt der Fokus auf dem Knopf, nicht im Menue. Escape
    // muss von dort aus wirken und den Fokus auf dem Knopf lassen.
    it('schliesst sich mit Escape vom Knopf aus', () => {
      showExisting();
      const toggle = q('[data-testid="game-menu-toggle"]')!;
      toggle.focus();
      openMenu();

      toggle.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      );
      fixture.detectChanges();

      expect(q('[data-testid="game-menu"]')).toBeNull();
      expect(document.activeElement).toBe(toggle);
    });

    it('bringt den Fokus nach Escape aus dem Menue auf den Knopf zurueck', () => {
      showExisting();
      openMenu();
      const entry = q('[data-testid="game-menu-playoff"]')!;
      entry.focus();

      entry.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      );
      fixture.detectChanges();

      expect(q('[data-testid="game-menu"]')).toBeNull();
      expect(document.activeElement).toBe(
        q('[data-testid="game-menu-toggle"]')
      );
    });

    it('bietet Loeschen nur ohne ungespeicherte Aenderungen an', () => {
      showExisting();
      component.game.game_number = 'geaendert';
      openMenu();

      expect(q('[data-testid="game-menu-delete"]')).toBeNull();
      expect(q('[data-testid="game-menu-playoff"]')).not.toBeNull();
    });

    it('bietet Spieltag wechseln nur bei mehreren Spieltagen an', () => {
      showExisting({}, 1);
      openMenu();

      expect(q('[data-testid="game-menu-move"]')).toBeNull();
    });

    // fe#734: Gruppe und Serienangaben lassen sich nach dem Anpfiff noch
    // nachtragen, der Bereich muss sich also auch dann öffnen lassen.
    it('zeigt bei begonnenen Spielen Wertung und Playoff-Angaben', () => {
      showExisting({ started: true });
      openMenu();

      expect(q('[data-testid="game-menu-delete"]')).toBeNull();
      expect(q('[data-testid="game-menu-playoff"]')).not.toBeNull();
      expect(q('[data-testid="game-menu-move"]')).toBeNull();
      expect(q('[data-testid="game-menu"]')!.textContent).toContain(
        'scheduleAdmin.gameEdit.forfaitHome'
      );
    });

    it('blendet die Playoff-Angaben begonnener Spiele nur aus, ohne zu leeren', () => {
      showExisting({
        started: true,
        group_identifier: 'group_a',
        home_team_filling_rule: 'game_winner',
        home_team_filling_parameter: 3,
      } as Partial<Game>);
      expect(component.hasGameDependencies).toBe(true);

      component.toggleGameDependencies();

      expect(component.hasGameDependencies).toBe(false);
      expect(component.game.group_identifier).toBe('group_a');
      expect(component.game.home_team_filling_rule).toBe('game_winner');
      expect(component.hasChanges()).toBe(false);
    });
  });

  // #577: Der Anlegen-Knopf hatte (click)="createGame()" UND type="submit",
  // das Formular ruft bei ngSubmit noch einmal createGame -- jedes Spiel wurde
  // doppelt angelegt. Knoepfe ohne type sind im Formular ebenfalls submit und
  // legten bei neuen Spielen schon beim Oeffnen der Notiz ein Spiel an.
  describe('Absenden des Formulars', () => {
    let create: jasmine.Spy;
    let update: jasmine.Spy;

    beforeEach(() => {
      const gameService = TestBed.inject(GameService);
      create = spyOn(gameService, 'createGame').and.returnValue(
        of({ success: true })
      );
      update = spyOn(gameService, 'updateGame').and.returnValue(
        of({ success: true })
      );
    });

    // Enter in einem Feld loest im Browser einen Klick auf den ersten
    // Absendeknopf des Formulars aus (implizites Absenden). Ein synthetisches
    // keydown tut das nicht, und requestSubmit() klickt nichts -- beides
    // wuerde den doppelten Aufruf ueber (click) nicht zeigen.
    const pressEnter = () => {
      const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
      const defaultButton = Array.from(form.elements).find(
        (el): el is HTMLButtonElement =>
          el instanceof HTMLButtonElement && el.type === 'submit'
      );
      if (defaultButton) {
        defaultButton.click();
      } else {
        form.requestSubmit();
      }
    };

    const showExisting = ({ changed = false } = {}) => {
      component.gameDayId = 5;
      component.existingGame = {
        id: 7,
        forfait: 0,
        started: false,
      } as unknown as typeof component.existingGame;
      component.resetGame();
      if (changed) {
        component.game.game_number = 'geaendert';
      }
      fixture.detectChanges();
    };

    const button = (title: string): HTMLButtonElement =>
      fixture.nativeElement.querySelector(
        `button[title="scheduleAdmin.gameEdit.${title}"]`
      );

    it('legt per Klick auf Anlegen genau ein Spiel an', () => {
      button('titleCreateGame').click();

      expect(create).toHaveBeenCalledTimes(1);
    });

    it('legt per Enter im Formular genau ein Spiel an', () => {
      pressEnter();

      expect(create).toHaveBeenCalledTimes(1);
    });

    it('setzt die Anlegezeile nach dem Anlegen zurueck', () => {
      component.gameDayId = 5;
      component.personLevelAssignmentDefault = true;
      component.game.game_number = '42';
      component.game.start_time = '18:00';
      component.hasNotice = true;

      button('titleCreateGame').click();
      fixture.detectChanges();

      expect(component.processing).toBe(false);
      expect(component.game.game_number).toBe('');
      expect(component.game.start_time).toBe('');
      expect(component.game.game_day_id).toBe(5);
      expect(component.game.person_level_assignment).toBe(true);
      expect(component.hasNotice).toBe(false);

      // Ein zweites Spiel laesst sich ohne Neuladen anlegen.
      button('titleCreateGame').click();
      expect(create).toHaveBeenCalledTimes(2);
    });

    it('legt beim Oeffnen der Notiz kein Spiel an', () => {
      button('titleEditNotice').click();

      expect(component.hasNotice).toBe(true);
      expect(create).not.toHaveBeenCalled();
    });

    it('legt beim Oeffnen der Playoff-Angaben kein Spiel an', () => {
      button('titleEditPlayoff').click();

      expect(create).not.toHaveBeenCalled();
    });

    it('speichert beim Verwerfen nichts', () => {
      showExisting({ changed: true });

      button('titleDiscardChanges').click();

      expect(create).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });

    it('legt waehrend einer laufenden Anlage kein zweites Spiel an', () => {
      // Antwort bleibt aus: die erste Anlage laeuft noch.
      create.and.returnValue(new Subject<{ success: boolean }>());

      component.createGame();
      component.createGame();

      expect(create).toHaveBeenCalledTimes(1);
    });

    it('speichert ein geaendertes Spiel per Klick genau einmal', () => {
      showExisting({ changed: true });

      button('titleSaveChanges').click();

      expect(update).toHaveBeenCalledTimes(1);
      expect(create).not.toHaveBeenCalled();
    });

    it('speichert ein geaendertes Spiel per Enter genau einmal', () => {
      showExisting({ changed: true });

      pressEnter();

      expect(update).toHaveBeenCalledTimes(1);
      expect(create).not.toHaveBeenCalled();
    });

    // Ohne type war Loeschen der erste Absendeknopf eines unveraenderten
    // Spiels und damit der, den Enter ausloest: Enter in einem Feld loeschte
    // das Spiel ohne Rueckfrage.
    it('loescht ein unveraendertes Spiel nicht per Enter', () => {
      const del = spyOn(
        TestBed.inject(GameService),
        'deleteGame'
      ).and.returnValue(of({ success: true }));
      showExisting();

      pressEnter();

      expect(del).not.toHaveBeenCalled();
    });
  });

  // „Entscheidet Platz" (fe#714, api#998)
  describe('Entscheidet Platz', () => {
    it('schlägt den Platz aus dem Rundentitel vor', () => {
      const place = GameEditComponent.placeFromSeriesTitle;
      expect(place('Finale')).toBe(1);
      expect(place(' finale ')).toBe(1);
      expect(place('Kleines Finale')).toBe(3);
      expect(place('Spiel um Platz 3')).toBe(3);
      expect(place('Spiel um Platz 11')).toBe(11);
      expect(place('Halbfinale')).toBeNull();
      expect(place('Viertelfinale')).toBeNull();
      expect(place(null)).toBeNull();
    });

    it('übernimmt den Vorschlag nur auf Klick', () => {
      component.game.series_title = 'Spiel um Platz 5';
      expect(component.game.decides_place).toBeNull();

      component.applyDecidesPlaceSuggestion();

      expect(component.game.decides_place).toBe(5);
    });

    // Das Template blendet das Feld über isGroupGame aus. Die Auswahl „ohne
    // Gruppe" liefert je nach Weg null oder den Text "null".
    it('erkennt Gruppenspiele, an denen das Feld ausgeblendet wird', () => {
      component.game.group_identifier = 'group_a';
      expect(component.isGroupGame).toBe(true);

      component.game.group_identifier = 'null';
      expect(component.isGroupGame).toBe(false);

      component.game.group_identifier = null;
      expect(component.isGroupGame).toBe(false);
    });

    it('übernimmt den Platz aus dem Spiel und erkennt Änderungen', () => {
      component.existingGame = {
        id: 7,
        decides_place: 3,
      } as unknown as typeof component.existingGame;
      component.resetGame();

      expect(component.game.decides_place).toBe(3);
      expect(component.hasGameDependencies).toBe(true);

      component.game.decides_place = 1;
      expect(component.hasChanges()).toBe(true);
    });

    it('schickt bei einem Gruppenspiel oder leerem Feld keinen Platz', () => {
      const gameService = TestBed.inject(GameService);
      const update = spyOn(gameService, 'updateGame').and.returnValue(
        new Subject()
      );
      // updateGame speichert nur Änderungen gegenüber dem geladenen Spiel.
      component.existingGame = {
        id: 7,
        decides_place: 1,
      } as unknown as typeof component.existingGame;
      component.game.id = 7;
      component.game.group_identifier = 'group_a';
      component.game.decides_place = 3;
      component.updateGame();
      expect(update.calls.mostRecent().args[0].decides_place).toBeNull();

      component.processing = false;
      component.game.group_identifier = null;
      component.game.decides_place = '' as unknown as number;
      component.updateGame();
      expect(update.calls.mostRecent().args[0].decides_place).toBeNull();
    });

    // Gespielte Spiele: Nur „Entscheidet Platz" (Fachtest Staging, Liga 2001)
    // sowie Serien-Titel und -Nummer (fe#734) lassen sich noch speichern, und
    // nur diese Felder gehen an die API.
    describe('bei angepfiffenen Spielen', () => {
      beforeEach(() => {
        component.existingGame = {
          id: 7,
          started: true,
          ended: true,
          game_day_id: 0,
          game_number: '12',
          series_title: 'Finale',
          series_number: null,
          decides_place: null,
        } as unknown as typeof component.existingGame;
        component.gameDayId = 0;
        component.resetGame();
      });

      it('bietet Speichern an, wenn sich nur der Platz ändert', () => {
        expect(component.canSave).toBe(false);

        component.game.decides_place = 1;

        expect(component.canSave).toBe(true);
      });

      it('bietet Speichern an, wenn sich nur die Serienangaben ändern', () => {
        component.game.series_title = 'Halbfinale';
        component.game.series_number = '1';

        expect(component.canSave).toBe(true);
      });

      it('bietet Speichern an, wenn sich nur die Gruppe ändert', () => {
        component.game.group_identifier = 'group_b';

        expect(component.canSave).toBe(true);
      });

      it('bietet kein Speichern an, wenn sich die Autobelegung ändert', () => {
        component.game.home_team_filling_rule = 'game_winner';

        expect(component.hasChanges()).toBe(true);
        expect(component.canSave).toBe(false);
      });

      it('bietet kein Speichern an, wenn sich noch etwas anderes ändert', () => {
        component.game.decides_place = 1;
        component.game.game_number = '13';

        expect(component.hasChanges()).toBe(true);
        expect(component.canSave).toBe(false);
      });

      it('wertet geleerte Felder nicht als Änderung', () => {
        component.game.decides_place = '' as unknown as number;
        component.game.series_number = '  ';

        expect(component.hasChanges()).toBe(false);
      });

      it('schickt nur den Platz und übernimmt ihn danach', () => {
        const gameService = TestBed.inject(GameService);
        const single = spyOn(
          gameService,
          'updateGameAfterKickoff'
        ).and.returnValue(of({ success: true }));
        const full = spyOn(gameService, 'updateGame');
        component.game.decides_place = '3' as unknown as number;

        component.updateGame();

        expect(full).not.toHaveBeenCalled();
        expect(single).toHaveBeenCalledOnceWith(7, { decides_place: 3 });
        expect(component.existingGame?.decides_place).toBe(3);
        expect(component.game.decides_place).toBe(3);
        expect(component.hasChanges()).toBe(false);
      });

      it('schickt nur die geänderten Serienangaben, ohne Leerzeichen', () => {
        const gameService = TestBed.inject(GameService);
        const single = spyOn(
          gameService,
          'updateGameAfterKickoff'
        ).and.returnValue(of({ success: true }));
        const full = spyOn(gameService, 'updateGame');
        component.game.series_title = ' Halbfinale ';
        component.game.series_number = '1';

        component.updateGame();

        expect(full).not.toHaveBeenCalled();
        expect(single).toHaveBeenCalledOnceWith(7, {
          series_title: 'Halbfinale',
          series_number: '1',
        });
        expect(component.existingGame?.series_title).toBe('Halbfinale');
        expect(component.existingGame?.series_number).toBe('1');
        expect(component.hasChanges()).toBe(false);
      });

      it('schickt nur die geänderte Gruppe, „ohne Gruppe“ als null', () => {
        const gameService = TestBed.inject(GameService);
        const single = spyOn(
          gameService,
          'updateGameAfterKickoff'
        ).and.returnValue(of({ success: true }));
        component.existingGame!.group_identifier = 'group_a';
        component.resetGame();
        component.game.group_identifier = 'null';

        component.updateGame();

        expect(single).toHaveBeenCalledOnceWith(7, { group_identifier: null });
        expect(component.hasChanges()).toBe(false);
      });

      it('speichert nichts, wenn sich noch etwas anderes geändert hat', () => {
        const gameService = TestBed.inject(GameService);
        const single = spyOn(gameService, 'updateGameAfterKickoff');
        const full = spyOn(gameService, 'updateGame');
        component.game.series_title = 'Halbfinale';
        component.game.game_number = '13';

        component.updateGame();

        expect(single).not.toHaveBeenCalled();
        expect(full).not.toHaveBeenCalled();
      });
    });
  });

  // #921: Bringt eine Änderung den Ausrichter aus dem Spiel, schickt die API
  // einen Hinweis mit. Gespeichert ist trotzdem, der Hinweis bleibt stehen.
  describe('Hinweise der API beim Speichern', () => {
    it('zeigt sie nach dem Ändern eines Spiels', () => {
      const gameService = TestBed.inject(GameService);
      const notifications = TestBed.inject(NotificationService);
      const warnings = spyOn(notifications, 'saveWarnings');
      spyOn(gameService, 'updateGame').and.returnValue(
        of({ success: true, warnings: ['Ausrichter passt nicht'] })
      );
      component.existingGame = {
        id: 7,
        home_team_id: 1,
        guest_team_id: 2,
      } as unknown as typeof component.existingGame;
      component.game.id = 7;
      component.game.home_team_id = 2;
      component.game.guest_team_id = 1;

      component.updateGame();

      expect(warnings).toHaveBeenCalledWith(['Ausrichter passt nicht']);
    });

    it('reicht sie nach dem Anlegen eines Spiels weiter', () => {
      const gameService = TestBed.inject(GameService);
      const notifications = TestBed.inject(NotificationService);
      const warnings = spyOn(notifications, 'saveWarnings');
      spyOn(gameService, 'createGame').and.returnValue(
        of({ success: true, warnings: [] })
      );

      component.createGame();

      expect(warnings).toHaveBeenCalledWith([]);
    });
  });

  // „ohne Gruppe" kam als Text "null" in der API an und erschien als
  // „Gruppe NULL" (api#1044). Die Auswahl muss echtes null liefern.
  describe('Gruppenauswahl', () => {
    const groupSelect = (): HTMLSelectElement => {
      const selects: HTMLSelectElement[] = Array.from(
        fixture.nativeElement.querySelectorAll('select')
      );
      return selects.find((s) =>
        Array.from(s.options).some((o) =>
          o.textContent?.includes('withoutGroup')
        )
      ) as HTMLSelectElement;
    };

    // Wie in der App: ein bestehendes Spiel mit Gruppe, der Bereich ist damit
    // offen (resetGame setzt hasGameDependencies).
    beforeEach(async () => {
      component.gameDayId = 5;
      component.allGameDays = [
        { id: 5 },
      ] as unknown as typeof component.allGameDays;
      component.existingGame = {
        id: 7,
        forfait: 0,
        started: false,
        group_identifier: 'group_a',
      } as unknown as Game;
      component.resetGame();
      fixture.detectChanges();
      await fixture.whenStable();
    });

    it('liefert für „ohne Gruppe" null statt des Textes "null"', () => {
      const select = groupSelect();
      expect(select).toBeTruthy();
      const index = Array.from(select.options).findIndex((o) =>
        o.textContent?.includes('withoutGroup')
      );

      select.selectedIndex = index;
      select.dispatchEvent(new Event('change'));

      expect(component.game.group_identifier).toBeNull();
    });

    it('liefert für eine Gruppe deren Kennung', () => {
      const select = groupSelect();
      const index = Array.from(select.options).findIndex((o) =>
        o.textContent?.includes('groupB')
      );

      select.selectedIndex = index;
      select.dispatchEvent(new Event('change'));

      expect(component.game.group_identifier).toBe('group_b');
    });
  });
});
