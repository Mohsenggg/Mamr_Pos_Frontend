import { Routes } from '@angular/router';
import { authGuard } from './auth/service/auth.guard';

export const routes: Routes = [
  { path: '', redirectTo: 'pos/cashier', pathMatch: 'full' },
  {
    path: 'pos/login',
    loadComponent: () =>
      import('./auth/login-page/login-page.component').then((m) => m.LoginPageComponent)
  },
  { path: 'login', redirectTo: 'pos/login', pathMatch: 'full' },
  {
    path: 'pos/cashier',
    loadComponent: () =>
      import('./cashier/cashier-page/cashier-page.component').then((m) => m.CashierPageComponent),
    canActivate: [authGuard]
  },
  {
    path: 'pos/products',
    loadComponent: () =>
      import('./products/product-list/product-list.component').then(
        (m) => m.ProductListComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/products/tree',
    loadComponent: () =>
      import('./products/product-tree/product-tree.component').then(
        (m) => m.ProductTreeComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/product/manage',
    loadComponent: () =>
      import('./products/product-management/product-management.component').then(
        (m) => m.ProductManagementComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/product/manage/:id',
    loadComponent: () =>
      import('./products/product-management/product-management.component').then(
        (m) => m.ProductManagementComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/settings',
    loadComponent: () =>
      import('./settings/settings-page/settings-page.component').then(
        (m) => m.SettingsPageComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/sync',
    loadComponent: () =>
      import('./sync/sync-page/sync-page.component').then((m) => m.SyncPageComponent),
    canActivate: [authGuard]
  },
  { path: '**', redirectTo: 'pos/cashier' }
];
