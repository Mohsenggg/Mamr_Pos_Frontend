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
      import('./features/pos/cashier/cashier-page.component').then((m) => m.CashierPageComponent),
    canActivate: [authGuard]
  },
  {
    path: 'pos/products',
    loadComponent: () =>
      import('./features/pos/products/components/products-main-page/products-main-page.component').then(
        (m) => m.ProductsMainPageComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/products/tree',
    loadComponent: () =>
      import('./features/pos/products/components/new/productTreeView/product-tree-view.component').then(
        (m) => m.ProductTreeViewComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/product/manage',
    loadComponent: () =>
      import('./features/pos/products/components/manage-product/manage-product.component').then(
        (m) => m.ManageProductComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/product/manage/:id',
    loadComponent: () =>
      import('./features/pos/products/components/manage-product/manage-product.component').then(
        (m) => m.ManageProductComponent
      ),
    canActivate: [authGuard]
  },
  {
    path: 'pos/settings',
    loadComponent: () =>
      import('./features/pos/settings/settings-page.component').then((m) => m.SettingsPageComponent),
    canActivate: [authGuard]
  },
  { path: '**', redirectTo: 'pos/cashier' }
];
