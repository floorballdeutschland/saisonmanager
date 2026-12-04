import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import {
  getTranslocoTestingModule,
  RefereeCourseSignupService,
} from '@floorball/core';
import { RegistrationLinkComponent } from './registration-link.component';

describe('RegistrationLinkComponent', () => {
  function render(kind: 'confirm' | 'cancel' | 'claim', late = false) {
    const service = jasmine.createSpyObj('RefereeCourseSignupService', [
      'registrationLink',
      'submitRegistrationLink',
    ]);
    service.registrationLink.and.returnValue(
      of({
        name: 'Neu Ling',
        status: 'registered',
        late,
        course: { id: 7, title: 'G-Kurs', sessions: [] },
      })
    );
    service.submitRegistrationLink.and.returnValue(
      of({ status: 'cancelled_by_participant', late_cancellation: late })
    );
    TestBed.configureTestingModule({
      imports: [getTranslocoTestingModule()],
      declarations: [RegistrationLinkComponent],
      providers: [
        { provide: RefereeCourseSignupService, useValue: service },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ token: 'tok' }),
              data: { kind },
            },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(RegistrationLinkComponent);
    fixture.detectChanges();
    return { fixture, service };
  }

  const el = (root: HTMLElement, test: string) =>
    root.querySelector(`[data-test="${test}"]`);

  it('handelt erst auf Knopfdruck', () => {
    const { fixture, service } = render('confirm');
    expect(service.registrationLink).toHaveBeenCalledWith('confirm', 'tok');
    expect(service.submitRegistrationLink).not.toHaveBeenCalled();
    (el(fixture.nativeElement, 'submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(service.submitRegistrationLink).toHaveBeenCalledWith(
      'confirm',
      'tok'
    );
    expect(el(fixture.nativeElement, 'done')).not.toBeNull();
  });

  it('ordnet ueber den Zuordnungslink erst auf Knopfdruck zu', () => {
    const { fixture, service } = render('claim');
    const root: HTMLElement = fixture.nativeElement;
    expect(fixture.componentInstance.kind).toBe('claim');
    expect(service.registrationLink).toHaveBeenCalledWith('claim', 'tok');
    expect(service.submitRegistrationLink).not.toHaveBeenCalled();
    expect(el(root, 'submit')?.textContent).toContain('link.claim.button');
    service.submitRegistrationLink.and.returnValue(
      of({ status: 'registered' })
    );
    (el(root, 'submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(service.submitRegistrationLink).toHaveBeenCalledWith('claim', 'tok');
    expect(el(root, 'done')).not.toBeNull();
  });

  it('zeigt vor dem Zuordnen, was aus der Anmeldung uebernommen wird', () => {
    const { fixture, service } = render('claim');
    service.registrationLink.and.returnValue(
      of({
        name: 'Ada Muster',
        status: 'pending_email',
        course: { id: 7, title: 'G-Kurs', sessions: [] },
        takeover: {
          remarks: 'vegetarisch',
          desired_license_level: 'G',
          answers: [{ label: 'Trikot', value: ['L', 'XL'] }],
        },
      })
    );
    fixture.componentInstance.ngOnInit();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(el(root, 'takeover-remarks')?.textContent).toContain('vegetarisch');
    expect(el(root, 'takeover-level')?.textContent).toContain('G');
    expect(el(root, 'takeover-answer')?.textContent).toContain('Trikot: L, XL');
  });

  it('zeigt die Begruendung, wenn die Zuordnung abgelehnt wird, statt „ungueltig“', () => {
    const { fixture, service } = render('claim');
    const root: HTMLElement = fixture.nativeElement;
    service.submitRegistrationLink.and.returnValue(
      throwError(() => ({
        status: 422,
        error: {
          error: 'Für diesen Kurs liegt schon eine Anmeldung von dir vor',
        },
      }))
    );
    (el(root, 'submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el(root, 'invalid')).toBeNull();
    expect(el(root, 'rejected')?.textContent).toContain('schon eine Anmeldung');
  });

  it('warnt bei der Abmeldung nach der Frist', () => {
    const { fixture } = render('cancel', true);
    expect(el(fixture.nativeElement, 'late')).not.toBeNull();
  });

  it('behauptet nach einem Netzwerkfehler beim zweiten Versuch nicht „ungueltig“', () => {
    const { fixture, service } = render('confirm');
    const root: HTMLElement = fixture.nativeElement;
    service.submitRegistrationLink.and.returnValue(
      throwError(() => ({ status: 0 }))
    );
    (el(root, 'submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el(root, 'retry')).not.toBeNull();

    service.submitRegistrationLink.and.returnValue(
      throwError(() => ({ status: 404 }))
    );
    (el(root, 'submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el(root, 'maybe-done')).not.toBeNull();
    expect(el(root, 'invalid')).toBeNull();
  });

  it('sagt bei pending_club, dass der Verein noch bestaetigen muss', () => {
    const { fixture, service } = render('confirm');
    service.submitRegistrationLink.and.returnValue(
      of({ status: 'pending_club' })
    );
    (el(fixture.nativeElement, 'submit') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(
      (el(fixture.nativeElement, 'done') as HTMLElement).textContent
    ).toContain('doneClub');
  });
});
