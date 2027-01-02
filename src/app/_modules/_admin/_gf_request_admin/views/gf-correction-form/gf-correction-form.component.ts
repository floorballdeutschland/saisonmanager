import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import { GfLicenseRequest, GfPersonParams } from '@floorball/core';
import { GfRole } from '@floorball/types';

export interface GfCorrection {
  role: GfRole;
  person: GfPersonParams;
}

/**
 * Korrigierter Zweitlizenz-Antrag (api#1063): Rolle und Weg zur Zustimmung der
 * Person neu wählen, der Lizenzantrag bleibt derselbe. Steht in der Vereins-
 * und in der Admin-Liste am abgelehnten oder noch offenen Antrag.
 */
@Component({
  selector: 'fb-gf-correction-form',
  templateUrl: './gf-correction-form.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GfCorrectionFormComponent implements OnChanges {
  @Input({ required: true }) request!: GfLicenseRequest;
  @Input() busy = false;
  @Output() correct = new EventEmitter<GfCorrection>();

  open = false;
  role: GfRole | '' = '';
  consentForm = false;
  email = '';
  readonly roles: GfRole[] = ['erstlizenz', 'zweitlizenz'];

  // Nach dem Neuladen steht dieselbe Zeile wieder da: Eingaben nur beim ersten
  // Mal aus dem Antrag übernehmen, sonst verwürfe eine Absage sie.
  ngOnChanges(changes: SimpleChanges): void {
    // Auch `busy` löst ngOnChanges aus: Dann bleibt alles stehen.
    const change = changes['request'];
    if (!change) return;
    const before = change.previousValue as GfLicenseRequest | undefined;
    if (before?.id === this.request.id) return;
    this.open = false;
    this.role = this.request.requested_role ?? '';
    // Weg der Person wie im bisherigen Antrag: ohne Adresse war es das Formular.
    this.consentForm = (this.request.consents ?? []).some(
      (c) => c.party === 'person' && !c.email_present
    );
    this.email = '';
  }

  submit(): void {
    if (!this.role || this.busy) return;
    const email = this.email.trim();
    this.correct.emit({
      role: this.role,
      person: this.consentForm ? { consentForm: true } : email ? { email } : {},
    });
  }
}
