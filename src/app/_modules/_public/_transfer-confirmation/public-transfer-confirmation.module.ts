import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TRANSLOCO_SCOPE, TranslocoModule } from '@jsverse/transloco';
import { UikitCommonModule } from '@floorball/uikit/common';
import { PublicTransferConfirmationRoutingModule } from './public-transfer-confirmation-routing.module';
import * as Views from './views';

@NgModule({
  declarations: [Views.TransferConfirmationComponent],
  imports: [
    CommonModule,
    RouterModule,
    TranslocoModule,
    UikitCommonModule,
    PublicTransferConfirmationRoutingModule,
  ],
  providers: [
    {
      provide: TRANSLOCO_SCOPE,
      useValue: {
        scope: 'transfer-confirmation',
        alias: 'transferConfirmation',
      },
      multi: true,
    },
  ],
})
export class PublicTransferConfirmationModule {}
