import { Pipe, PipeTransform } from '@angular/core';
import { formatMoney } from './money';

@Pipe({ name: 'signedMoney' })
export class SignedMoneyPipe implements PipeTransform {
  public transform(cents: number): string {
    const sign = cents > 0 ? '+' : cents < 0 ? '−' : '';
    return sign + formatMoney(Math.abs(cents));
  }
}
