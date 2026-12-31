import {
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ControlsOf, FormControl, FormGroup } from '@ngneat/reactive-forms';
import { Validators } from '@angular/forms';
import { NotificationService, SessionService } from '@floorball/core';
import { Subscription, finalize } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';

export interface LoginFormValue {
  username: string;
  password: string;
}

@Component({
  templateUrl: './login.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class LoginComponent implements OnInit, OnDestroy {
  public loginForm!: FormGroup<ControlsOf<LoginFormValue>>;
  public error = '';
  // Sperrt „Passwort vergessen“, solange die Anfrage läuft. Jede Anfrage
  // erzeugt einen neuen Link und macht den vorigen ungültig; nach einem
  // Doppelklick öffneten Nutzer die erste Mail und scheiterten.
  public lostPasswordPending = false;

  private subscriptions: Subscription[] = [];
  private returnUrl: string | null = null;

  constructor(
    private _sessionService: SessionService,
    private _router: Router,
    private _route: ActivatedRoute,
    private _notificationService: NotificationService
  ) {}

  public ngOnInit(): void {
    this.loginForm = new FormGroup({
      username: new FormControl('', [Validators.required]),
      password: new FormControl('', [Validators.required]),
    });
    this.returnUrl = this._route.snapshot.queryParams['returnUrl'] ?? null;
  }

  public ngOnDestroy() {
    if (this.subscriptions) {
      this.subscriptions.forEach((sub) => {
        if (sub && typeof sub.unsubscribe === 'function') {
          sub.unsubscribe();
        }
      });
    }
  }

  private _isSafeReturnUrl(url: string | null): url is string {
    return (
      !!url &&
      url.startsWith('/') &&
      !url.startsWith('//') &&
      !url.startsWith('/login')
    );
  }

  public loginSubmit(data: LoginFormValue) {
    if (!this.loginForm.valid) {
      return;
    }

    this.subscriptions.push(
      this._sessionService.login(data.username, data.password).subscribe({
        next: (data) => {
          if (data.success) {
            if (this._isSafeReturnUrl(this.returnUrl)) {
              this._router.navigateByUrl(this.returnUrl);
            } else if (data.user.permissions['menu_item_referee_profile']) {
              // Die API vergibt diesen Key nur an User, deren einzige Rolle
              // Schiedsrichter ist (Early-Return in User#permissions_items) –
              // Mischrollen (z. B. Schiri + VM) haben ihn nicht und behalten
              // die nachfolgenden Redirects.
              this._router.navigate(['/', 'schiedsrichter', 'profil']);
            } else if (data.user.permissions['menu_item_tasks']) {
              this._router.navigate(['/', 'aufgaben']);
            } else if (data.user.permissions['show_league_index_admin']) {
              this._router.navigate(['verwaltung', 'ligen']);
            } else if (data.user.permissions['menu_item_licence_club_admin']) {
              this._router.navigate([
                '/',
                'verwaltung',
                'lizenzwesen',
                'verein',
              ]);
            } else {
              this._router.navigate(['/']);
            }
          } else {
            this._router.navigate(['/']);
          }
        },
        error: (err) => {
          console.error(err);
          this.error = err;
        },
      })
    );
  }

  public lostPassword(data: LoginFormValue) {
    if (!data.username) {
      this._notificationService.error(
        'Bitte gib deinen Benutzernamen ein, damit wir dir einen Link zum Zurücksetzen schicken können.',
        {
          autoClose: false,
          keepAfterRouteChange: true,
        }
      );
      return;
    }

    // Die E-Mail-Adresse ist keine Login-Kennung: Sie darf mehrfach vergeben
    // sein (Vereins-Sammelpostfach, Schiri- und VM-Konto derselben Person) und
    // taugt deshalb nicht zum Auffinden des Kontos. Der Server weist dieselbe
    // Eingabe ebenfalls ab; hier sparen wir den Umweg.
    if (data.username.includes('@')) {
      this._notificationService.error(
        'Bitte gib deinen Benutzernamen ein, nicht deine E-Mail-Adresse.',
        {
          autoClose: false,
          keepAfterRouteChange: true,
        }
      );
      return;
    }

    if (this.lostPasswordPending) {
      return;
    }
    this.lostPasswordPending = true;

    this.subscriptions.push(
      this._sessionService
        .lostPassword(data.username)
        .pipe(finalize(() => (this.lostPasswordPending = false)))
        .subscribe({
          next: () => {
            // this.router.navigate([this.returnUrl])
            this._router.navigate(['/', 'login']);
          },
          error: (err) => {
            console.error(err);
            this.error = err;
          },
        })
    );
  }
}
