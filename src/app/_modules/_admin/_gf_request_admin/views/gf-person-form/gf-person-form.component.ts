import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
} from '@angular/core';
import {
  GfConsentFormUpload,
  GfCustody,
  GfLicenseConsent,
  GfLicenseRequest,
} from '@floorball/core';

/**
 * Formular als Notweg ohne Mail-Adresse (api#1087): Der antragstellende Verein
 * druckt es und lädt es unterschrieben hoch, die SBK bestätigt es oder weist
 * es zurück. Steht in der Vereins- und in der SBK-Liste unter der Zustimmung.
 */
@Component({
  selector: 'fb-gf-person-form',
  templateUrl: './gf-person-form.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GfPersonFormComponent {
  @Input({ required: true }) request!: GfLicenseRequest;
  @Input({ required: true }) consent!: GfLicenseConsent;
  @Input() busy = false;
  @Output() upload = new EventEmitter<GfConsentFormUpload>();
  @Output() accept = new EventEmitter<void>();
  @Output() reject = new EventEmitter<string>();

  open = false;
  file: File | null = null;
  signerName = '';
  secondName = '';
  custody: GfCustody | '' = '';
  rejectReason = '';
  readonly custodies: GfCustody[] = ['sole', 'joint_together', 'joint_apart'];

  onFile(event: Event): void {
    this.file = (event.target as HTMLInputElement).files?.[0] ?? null;
  }

  get apart(): boolean {
    return !!this.consent.person_minor && this.custody === 'joint_apart';
  }

  get complete(): boolean {
    if (!this.file || !this.signerName.trim()) return false;
    if (this.consent.person_minor && !this.custody) return false;
    return !this.apart || !!this.secondName.trim();
  }

  submit(): void {
    if (!this.complete || !this.file || this.busy) return;
    this.upload.emit({
      file: this.file,
      signerName: this.signerName.trim(),
      ...(this.consent.person_minor && this.custody
        ? { custody: this.custody }
        : {}),
      ...(this.apart ? { secondName: this.secondName.trim() } : {}),
    });
  }
}
