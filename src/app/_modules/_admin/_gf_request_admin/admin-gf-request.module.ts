import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TRANSLOCO_SCOPE } from '@jsverse/transloco';
import { UikitCommonModule } from '@floorball/uikit/common';
import { AdminGfRequestRoutingModule } from './admin-gf-request-routing.module';
import * as Views from './views';

// Zweitlizenz- und Tauschanträge im SM (api#1063).
@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    AdminGfRequestRoutingModule,
    UikitCommonModule,
  ],
  declarations: [
    Views.GfRequestListComponent,
    Views.GfPersonFormComponent,
    Views.GfCorrectionFormComponent,
    Views.GfConsentPrintComponent,
  ],
  providers: [
    {
      provide: TRANSLOCO_SCOPE,
      useValue: { scope: 'admin/gf-request', alias: 'gfRequest' },
      multi: true,
    },
  ],
})
export class AdminGfRequestModule {}
