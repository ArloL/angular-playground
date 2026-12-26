import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { ExpenseEdit } from './expense/expense-edit';
import { FormDraft } from './expense/form-draft';
import { HomeView } from './home/home-view';
import { PaymentView } from './payment/payment-view';
import { SettingsView } from './settings/settings-view';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    component: HomeView,
    resolve: { claimed: () => inject(FormDraft).claim() },
  },
  { path: 'expense/:id', component: ExpenseEdit },
  { path: 'payment/:id', component: PaymentView },
  { path: 'settings', component: SettingsView },
  { path: '**', redirectTo: '' },
];
