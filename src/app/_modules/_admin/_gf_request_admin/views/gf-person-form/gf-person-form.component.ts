import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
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
export class GfPersonFormComponent implements OnChanges {
  @Input({ required: true }) request!: GfLicenseRequest;
  @Input({ required: true }) consent!: GfLicenseConsent;
  @Input() busy = false;
  @Output() upload = new EventEmitter<GfConsentFormUpload>();
  @Output() accept = new EventEmitter<void>();
  @Output() acceptWithSwap = new EventEmitter<void>();
  @Output() reject = new EventEmitter<string>();

  open = false;
  file: File | null = null;
  signerName = '';
  secondName = '';
  custody: GfCustody | '' = '';
  rejectReason = '';
  readonly custodies: GfCustody[] = ['sole', 'joint_together', 'joint_apart'];

  // Neuer Stand des Formulars (hochgeladen, zurückgewiesen, ersetzt): alte
  // Datei und Eingaben verwerfen. Nach einer Absage bleibt der Stand gleich,
  // dann auch die Eingaben.
  ngOnChanges(changes: SimpleChanges): void {
    const before = changes['consent']?.previousValue as
      | GfLicenseConsent
      | undefined;
    if (!before) return;
    const now = this.consent;
    if (
      before.id === now.id &&
      before.document_status === now.document_status &&
      before.document_uploaded_at === now.document_uploaded_at &&
      !!before.may_upload === !!now.may_upload
    )
      return;
    this.open = false;
    this.file = null;
    this.signerName = '';
    this.secondName = '';
    this.custody = '';
    this.rejectReason = '';
  }

  /** Zustimmung am noch offenen Antrag; danach „entfällt“. */
  get pending(): boolean {
    return (this.consent.effective_status ?? this.consent.status) === 'pending';
  }

  /**
   * Wer laut Verein unterschrieben hat, solange das Formular auf die
   * Bestätigung wartet. Danach nennt die Liste die Namen bei der Zustimmung.
   */
  get signers(): string {
    const c = this.consent;
    if (!this.pending || c.document_status !== 'pending') return '';
    return [c.signer_name, c.second_signer_name].filter(Boolean).join(', ');
  }

  /** Sorgerechts-Angabe nach der Zustimmung (nur SBK, Admin, Antragsteller). */
  get givenCustody(): GfCustody | null {
    const given =
      (this.consent.effective_status ?? this.consent.status) === 'given';
    return (given && this.consent.custody) || null;
  }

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
