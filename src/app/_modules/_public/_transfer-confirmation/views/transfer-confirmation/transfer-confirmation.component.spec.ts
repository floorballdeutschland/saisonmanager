import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { TransferRequestService } from '@floorball/core';
import { PlayerConfirmationPreview } from '@floorball/types';
import { getTranslocoTestingModule } from 'src/app/_modules/_core/_i18n/transloco-testing';
import de from 'src/assets/i18n/transfer-confirmation/de.json';

import { TransferConfirmationComponent } from './transfer-confirmation.component';

describe('TransferConfirmationComponent', () => {
  let fixture: ComponentFixture<TransferConfirmationComponent>;
  let component: TransferConfirmationComponent;
  let service: jasmine.SpyObj<TransferRequestService>;
  let router: jasmine.SpyObj<Router>;

  const pending: PlayerConfirmationPreview = {
    state: 'pending',
    request_type: 'transfer',
    player_first_name: 'Carla',
    former_club_name: 'Alter Verein',
    requesting_club_name: 'Neuer Verein',
    effective_date: null,
  };

  function build(queryParams: Record<string, string>) {
    service = jasmine.createSpyObj('TransferRequestService', [
      'getPlayerConfirmation',
      'confirmByPlayer',
    ]);
    router = jasmine.createSpyObj('Router', ['navigate']);

    TestBed.configureTestingModule({
      // Global unter dem Alias, weil die Komponente ohne ihr Modul (und damit
      // ohne dessen Scope) im TestBed steht.
      imports: [
        getTranslocoTestingModule({ de: { transferConfirmation: de } }),
      ],
      declarations: [TransferConfirmationComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: TransferRequestService, useValue: service },
        { provide: Router, useValue: router },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap(queryParams) },
          },
        },
      ],
    });

    fixture = TestBed.createComponent(TransferConfirmationComponent);
    component = fixture.componentInstance;
  }

  function text(selector: string): string {
    fixture.detectChanges();
    const el = fixture.nativeElement.querySelector(selector) as HTMLElement;
    return el?.textContent?.trim() ?? '';
  }

  afterEach(() => TestBed.resetTestingModule());

  describe('Ergebnis aus ?result= (Altfälle)', () => {
    it('zeigt die Zustimmung als Erfolg', () => {
      build({ result: 'approved' });
      component.ngOnInit();

      expect(component.variant).toBe('success');
      expect(text('[data-test="result-title"]')).toBe(
        de.results.approved.title
      );
    });

    // Der Sammelfall trägt mehr als den kaputten Link: Ein beendeter Antrag
    // hat keinen gültigen Link mehr, der alte Link aus der Mail landet also
    // hier. Der Text darf ihn deshalb nicht für ungültig erklären und nicht
    // an einen Verein verweisen, den es nach einer Deaktivierung nicht mehr
    // gibt.
    it('erklärt den nicht mehr verwendbaren Link ohne ihn für ungültig zu erklären', () => {
      build({ result: 'withdrawn' });
      component.ngOnInit();

      expect(component.variant).toBe('error');
      const message = text('[data-test="result-message"]');
      expect(message).toContain('beendet');
      expect(message).not.toContain('deinen Verein');
      expect(text('[data-test="result-title"]')).not.toContain('ungültig,');
    });

    it('fällt ohne Parameter auf den Hinweis zurück', () => {
      build({});
      component.ngOnInit();

      expect(component.variant).toBe('error');
      expect(service.getPlayerConfirmation).not.toHaveBeenCalled();
    });

    it('fällt bei unbekanntem result auf den Hinweis zurück', () => {
      build({ result: 'toString' });
      component.ngOnInit();

      expect(component.result?.code).toBe('error');
    });
  });

  describe('Link mit Token', () => {
    it('lädt nur die Vorschau, entscheidet nichts und nimmt das Token aus der Adresse', () => {
      build({ token: 'tok', decision: 'approve' });
      service.getPlayerConfirmation.and.returnValue(of(pending));

      component.ngOnInit();

      expect(service.getPlayerConfirmation).toHaveBeenCalledWith('tok');
      expect(service.confirmByPlayer).not.toHaveBeenCalled();
      expect(router.navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({
          queryParams: { token: null },
          replaceUrl: true,
        })
      );
      expect(text('[data-test="prompt-text"]')).toContain('Neuer Verein');
      expect(text('[data-test="prompt-text"]')).toContain('Alter Verein');
      expect(text('[data-test="chosen"]')).toBe(de.prompt.chosenApprove);
    });

    it('schickt die Entscheidung erst auf Klick, mit dem gemerkten Token', () => {
      build({ token: 'tok', decision: 'reject' });
      service.getPlayerConfirmation.and.returnValue(of(pending));
      service.confirmByPlayer.and.returnValue(of({ result: 'rejected' }));
      component.ngOnInit();
      fixture.detectChanges();

      const button = fixture.nativeElement.querySelector(
        '[data-test="reject"]'
      ) as HTMLElement;
      expect(service.confirmByPlayer).not.toHaveBeenCalled();
      button.dispatchEvent(new Event('handleClick'));

      expect(service.confirmByPlayer).toHaveBeenCalledOnceWith('tok', 'reject');
      expect(component.result?.code).toBe('rejected');
      expect(text('[data-test="result-title"]')).toBe(
        de.results.rejected.title
      );
    });

    it('sendet bei einem Doppelklick nur einmal', () => {
      build({ token: 'tok' });
      service.getPlayerConfirmation.and.returnValue(of(pending));
      const response = new Subject<{ result: string }>();
      service.confirmByPlayer.and.returnValue(response);
      component.ngOnInit();

      component.decide('approve');
      component.decide('approve');

      expect(service.confirmByPlayer).toHaveBeenCalledTimes(1);
    });

    it('zeigt einen schon entschiedenen Antrag direkt als Ergebnis', () => {
      build({ token: 'tok', decision: 'approve' });
      service.getPlayerConfirmation.and.returnValue(
        of({ ...pending, state: 'already_approved' })
      );

      component.ngOnInit();

      expect(component.preview).toBeNull();
      expect(component.result?.code).toBe('already_approved');
    });

    it('zeigt einen unbekannten Link als Hinweis', () => {
      build({ token: 'tok' });
      service.getPlayerConfirmation.and.returnValue(
        throwError(() => ({ status: 404, error: { result: 'error' } }))
      );

      component.ngOnInit();

      expect(component.result?.code).toBe('error');
    });

    // Ein Server- oder Leitungsfehler sagt nichts über den Link. Die Seite
    // darf ihn dann nicht für ungültig erklären.
    for (const status of [0, 429, 500]) {
      it(`erklärt den Link bei Status ${status} nicht für ungültig und bietet einen neuen Versuch`, () => {
        build({ token: 'tok' });
        service.getPlayerConfirmation.and.returnValues(
          throwError(() => ({ status, error: null })),
          of(pending)
        );

        fixture.detectChanges(); // ngOnInit

        expect(component.result).toBeNull();
        expect(component.previewFailed).toBeTrue();
        expect(text('[data-test="preview-failed"]')).toBe(de.previewFailed);

        component.retryPreview();
        fixture.detectChanges();

        expect(service.getPlayerConfirmation).toHaveBeenCalledTimes(2);
        expect(component.previewFailed).toBeFalse();
        expect(component.preview).toEqual(pending);
      });
    }

    it('übernimmt den Ergebniscode aus einer Fehlerantwort', () => {
      build({ token: 'tok' });
      service.getPlayerConfirmation.and.returnValue(of(pending));
      service.confirmByPlayer.and.returnValue(
        throwError(() => ({
          status: 409,
          error: { result: 'already_approved' },
        }))
      );
      component.ngOnInit();

      component.decide('approve');

      expect(component.result?.code).toBe('already_approved');
    });

    it('lässt nach einem Leitungsfehler einen zweiten Versuch zu', () => {
      build({ token: 'tok' });
      service.getPlayerConfirmation.and.returnValue(of(pending));
      service.confirmByPlayer.and.returnValue(
        throwError(() => ({ status: 0, error: null }))
      );
      component.ngOnInit();

      component.decide('approve');

      expect(component.result).toBeNull();
      expect(component.sendFailed).toBeTrue();
      expect(component.sending).toBeFalse();
      expect(text('[data-test="send-failed"]')).toBe(de.prompt.sendFailed);
    });
  });
});
