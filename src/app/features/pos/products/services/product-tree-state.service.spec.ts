import { TestBed } from '@angular/core/testing';
import { ProductTreeStateService } from './product-tree-state.service';
import type { CategoryNode } from '../components/new/productTreeView/models/product-tree.models';

describe('ProductTreeStateService', () => {
      let service: ProductTreeStateService;

      function createSampleTree(expanded: boolean = false): CategoryNode[] {
            return [
                  {
                        id: 1,
                        code: '01',
                        name: 'مساحيق',
                        expanded,
                        directGroups: [
                              {
                                    id: 1099,
                                    code: '0109',
                                    name: 'مجموعة مباشرة',
                                    categoryId: 1,
                                    brandId: null,
                                    products: [],
                                    expanded
                              }
                        ],
                        brands: [
                              {
                                    id: 101,
                                    code: '0101',
                                    name: 'شركة اريال',
                                    categoryId: 1,
                                    expanded,
                                    groups: [
                                          {
                                                id: 1016,
                                                code: '01016',
                                                name: 'اريال 1ك',
                                                categoryId: 1,
                                                brandId: 101,
                                                products: [],
                                                expanded
                                          }
                                    ]
                              }
                        ]
                  }
            ];
      }

      beforeEach(() => {
            TestBed.configureTestingModule({});
            service = TestBed.inject(ProductTreeStateService);
            service.reset();
      });

      it('should seed initial expanded keys on first setSkeleton and preserve subsequent changes across reloads', () => {
            service.setSkeleton(createSampleTree(true));
            expect(service.isExpanded('category', 1)).toBeTrue();
            expect(service.isExpanded('brand', 101)).toBeTrue();
            expect(service.isExpanded('group', 1016)).toBeTrue();

            service.setNodeExpanded('brand', 101, false);
            service.invalidateSkeleton();
            expect(service.hasSkeleton()).toBeFalse();

            // Reloading skeleton must NOT overwrite the user's expansion state
            service.setSkeleton(createSampleTree(true));
            expect(service.isExpanded('category', 1)).toBeTrue();
            expect(service.isExpanded('brand', 101)).toBeFalse();
      });

      it('should automatically resolve categoryId and brandId from cached skeleton in expandBranch()', () => {
            service.setSkeleton(createSampleTree(false));
            service.collapseAll();

            service.expandBranch({ productGroupId: 1016 });

            expect(service.isExpanded('category', 1)).toBeTrue();
            expect(service.isExpanded('brand', 101)).toBeTrue();
            expect(service.isExpanded('group', 1016)).toBeTrue();
      });

      it('should defer group hierarchy resolution when expandBranch() runs before skeleton is loaded', () => {
            // Simulates saving after a hard refresh on /pos/product/manage/:id?returnTo=tree
            service.expandBranch({ categoryId: 1, brandId: null, productGroupId: 1016 });

            expect(service.isExpanded('category', 1)).toBeTrue();
            expect(service.isExpanded('group', 1016)).toBeTrue();
            expect(service.isExpanded('brand', 101)).toBeFalse();

            // When the Product Tree loads its skeleton, the owning brand is resolved automatically
            service.setSkeleton(createSampleTree(false));
            expect(service.isExpanded('brand', 101)).toBeTrue();

            const applied = service.applyExpansionState(createSampleTree(false));
            expect(applied[0].expanded).toBeTrue();
            expect(applied[0].brands[0].expanded).toBeTrue();
            expect(applied[0].brands[0].groups[0].expanded).toBeTrue();
      });

      it('should expand synthetic direct-to-category group when productGroupId is null', () => {
            service.setSkeleton(createSampleTree(false));
            service.expandBranch({ categoryId: 1, brandId: null, productGroupId: null });

            expect(service.isExpanded('category', 1)).toBeTrue();
            expect(service.isExpanded('group', -1)).toBeTrue();
      });
});
