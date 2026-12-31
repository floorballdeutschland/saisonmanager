import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TRANSLOCO_SCOPE, TranslocoModule } from '@jsverse/transloco';
import { UikitCommonModule } from '@floorball/uikit/common';
import { PublicGfConsentRoutingModule } from './public-gf-consent-routing.module';
import * as Views from './views';

// Zustimmung der Person zum Zweitlizenz- oder Tauschantrag (api#1063).
@NgModule({
  declarations: [Views.GfConsentComponent],
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    TranslocoModule,
    UikitCommonModule,
    PublicGfConsentRoutingModule,
  ],
  providers: [
    {
      provide: TRANSLOCO_SCOPE,
      useValue: { scope: 'gf-consent', alias: 'gfConsent' },
      multi: true,
    },
  ],
})
export class PublicGfConsentModule {}
