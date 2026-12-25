import { Routes } from '@angular/router';
import { ExpenseEdit } from './expense/expense-edit';
import { HomeView } from './home/home-view';
import { PaymentView } from './payment/payment-view';
import { SettingsView } from './settings/settings-view';

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: HomeView },
  { path: 'expense/:id', component: ExpenseEdit },
  { path: 'payment/:id', component: PaymentView },
  { path: 'settings', component: SettingsView },
  { path: '**', redirectTo: '' },
];
