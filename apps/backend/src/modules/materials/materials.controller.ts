import {
  CatalogueImportRequestDto,
  CheckMaterialAttributeDto,
  CreateMaterialCategoryDto,
  CreateMaterialDto,
  CreateSupplierListingDto,
  DetectMaterialDuplicatesDto,
  MaterialListQueryDto,
  MaterialSuggestionsQueryDto,
  RejectMaterialDto,
  ResolveMaterialChangeDto,
  UpdateMaterialCategoryDto,
  UpdateMaterialDto,
  UpdateSupplierListingDto,
} from '@forethread/shared-types';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { MaterialChangeRequestStatus } from '@prisma/client';

import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequirePermissions } from '../../common/permissions';

import { SuggestedAlternativesLookupDto } from './catalogue-item-alternatives.dto';
import { CatalogueItemAlternativesService } from './catalogue-item-alternatives.service';
import { MaterialAttributeValuesService } from './material-attribute-values.service';
import { MaterialCategoriesService } from './material-categories.service';
import { MaterialStatusService } from './material-status.service';
import { MaterialsService } from './materials.service';
import { SupplierListingsService } from './supplier-listings.service';

@ApiTags('Materials')
@ApiBearerAuth()
@Controller('materials')
export class MaterialsController {
  constructor(
    private readonly materialsService: MaterialsService,
    private readonly materialStatusService: MaterialStatusService,
    private readonly materialCategoriesService: MaterialCategoriesService,
    private readonly supplierListingsService: SupplierListingsService,
    private readonly alternatives: CatalogueItemAlternativesService,
    private readonly attributeValues: MaterialAttributeValuesService,
  ) {}

  // ── GET /v1/materials ───────────────────────────────────────────────────────

  @Get()
  @RequirePermissions('material.list')
  @ApiOperation({ summary: 'List materials with search, filter, and pagination' })
  @ApiResponse({ status: 200, description: 'Paginated list of materials' })
  async listMaterials(
    @Query() query: MaterialListQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.materialsService.listMaterials(query, user);
  }

  // ── GET /v1/materials/categories ────────────────────────────────────────────
  // NOTE: static routes MUST stay declared before the `:id` routes below so the
  // router does not match `/categories`, `/suggestions`, etc. as an `:id`.

  @Get('categories')
  @RequirePermissions('material.listCategories')
  @ApiOperation({ summary: 'List all material categories, active and inactive' })
  @ApiResponse({ status: 200, description: 'List of material categories' })
  async listCategories() {
    return this.materialCategoriesService.listCategories();
  }

  // ── POST /v1/materials/categories (FOR-362) ─────────────────────────────────

  @Post('categories')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('material.manageCategories')
  @ApiOperation({ summary: 'Create a global material category' })
  @ApiResponse({ status: 201, description: 'Category created' })
  @ApiResponse({ status: 409, description: 'Duplicate category name' })
  async createCategory(@Body() dto: CreateMaterialCategoryDto) {
    return this.materialCategoriesService.createCategory(dto);
  }

  // ── PATCH /v1/materials/categories/:categoryId (FOR-362) ────────────────────

  @Patch('categories/:categoryId')
  @RequirePermissions('material.manageCategories')
  @ApiOperation({ summary: 'Rename and/or activate / deactivate a material category' })
  @ApiResponse({ status: 200, description: 'Category updated' })
  @ApiResponse({ status: 404, description: 'Category not found' })
  @ApiResponse({ status: 409, description: 'Duplicate category name' })
  async updateCategory(
    @Param('categoryId') categoryId: string,
    @Body() dto: UpdateMaterialCategoryDto,
  ) {
    return this.materialCategoriesService.updateCategory(categoryId, dto);
  }

  // ── GET /v1/materials/facets ────────────────────────────────────────────────

  @Get('facets')
  @RequirePermissions('material.list')
  @ApiOperation({ summary: 'Distinct filter facet values (manufacturer / UoM / type / country)' })
  @ApiResponse({ status: 200, description: 'Distinct facet option lists' })
  async facets(@CurrentUser() user: AuthenticatedUser) {
    return this.materialsService.getFacets(user);
  }

  // ── GET /v1/materials/suggestions ───────────────────────────────────────────

  @Get('suggestions')
  @RequirePermissions('material.suggestions')
  @ApiOperation({ summary: 'Catalogue search autocomplete (results + recently/frequently used)' })
  @ApiResponse({ status: 200, description: 'Grouped material suggestions' })
  async suggestions(
    @Query() query: MaterialSuggestionsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    // `q` is the documented param; `search` is accepted as a legacy alias.
    const term = query.q ?? query.search ?? '';
    return this.materialsService.suggestions(term, user, query.limit);
  }

  // ── POST /v1/materials/suggested-alternatives ───────────────────────────────

  @Post('suggested-alternatives')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('material.read')
  @ApiOperation({
    summary: 'Suggested Alternatives of Master Catalogue items (FOR-416)',
    description:
      'Similar items from other manufacturers that matching found, not checked by anyone. ' +
      'Only Master Catalogue items are answered: a private material is left out.',
  })
  @ApiResponse({ status: 200, description: 'Per Master Catalogue item: its alternatives' })
  async suggestedAlternatives(@Body() body: SuggestedAlternativesLookupDto) {
    return this.alternatives.lookup(body.materialIds);
  }

  // ── POST /v1/materials ──────────────────────────────────────────────────────

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('material.create')
  @ApiOperation({ summary: 'Create a new material' })
  @ApiResponse({ status: 201, description: 'Material created' })
  @ApiResponse({ status: 409, description: 'Duplicate material name' })
  async createMaterial(@Body() dto: CreateMaterialDto, @CurrentUser() user: AuthenticatedUser) {
    return this.materialsService.createMaterial(dto, user);
  }

  // ── POST /v1/materials/catalogue-import ───────────────────────────────────────

  @Post('catalogue-import')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('material.import')
  @ApiOperation({ summary: 'Bulk-import materials from a confirmed catalogue extraction' })
  @ApiResponse({ status: 200, description: 'Catalogue import summary' })
  @ApiResponse({ status: 404, description: 'Extraction not found' })
  async importCatalogue(
    @Body() dto: CatalogueImportRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.materialsService.importCatalogueFromExtraction(dto.extractionId, user);
  }

  // ── POST /v1/materials/detect-duplicates ──────────────────────────────────────

  @Post('detect-duplicates')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('material.detectDuplicates')
  @ApiOperation({ summary: 'Check candidate rows against the catalogue for duplicates' })
  @ApiResponse({ status: 200, description: 'Per-candidate duplicate matches' })
  async detectDuplicates(
    @Body() dto: DetectMaterialDuplicatesDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.materialsService.detectDuplicates(dto, user);
  }

  // ── GET /v1/materials/change-requests ─────────────────────────────────────────
  // NOTE: declared before `:id` so the literal `change-requests` is not matched
  // as an `:id`.

  @Get('change-requests')
  @RequirePermissions('material.listChangeRequests')
  @ApiOperation({ summary: 'List material change requests awaiting review' })
  @ApiResponse({ status: 200, description: 'List of change requests' })
  async listChangeRequests(@Query('status') status?: string) {
    return this.materialsService.listChangeRequests(
      status as MaterialChangeRequestStatus | undefined,
    );
  }

  // ── PATCH /v1/materials/change-requests/:changeId/approve ──────────────────────

  @Patch('change-requests/:changeId/approve')
  @RequirePermissions('material.approveChange')
  @ApiOperation({ summary: 'Approve a change request (applies the diff to the material)' })
  @ApiResponse({ status: 200, description: 'Change request approved' })
  @ApiResponse({ status: 404, description: 'Change request not found' })
  async approveChangeRequest(
    @Param('changeId') changeId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.materialsService.approveChangeRequest(changeId, user);
  }

  // ── PATCH /v1/materials/change-requests/:changeId/reject ───────────────────────

  @Patch('change-requests/:changeId/reject')
  @RequirePermissions('material.rejectChange')
  @ApiOperation({ summary: 'Reject a change request (discards it)' })
  @ApiResponse({ status: 200, description: 'Change request rejected' })
  @ApiResponse({ status: 404, description: 'Change request not found' })
  async rejectChangeRequest(
    @Param('changeId') changeId: string,
    @Body() dto: ResolveMaterialChangeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.materialsService.rejectChangeRequest(changeId, dto, user);
  }

  // ── GET /v1/materials/:id ─────────────────────────────────────────────────────

  @Get(':id')
  @RequirePermissions('material.read')
  @ApiOperation({ summary: 'Read a single material' })
  @ApiResponse({ status: 200, description: 'Material detail' })
  @ApiResponse({ status: 404, description: 'Material not found' })
  async getMaterial(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.materialsService.getMaterialById(id, user);
  }

  // ── PATCH /v1/materials/:id ────────────────────────────────────────────────────

  @Patch(':id')
  @RequirePermissions('material.update')
  @ApiOperation({ summary: 'Update a material' })
  @ApiResponse({ status: 200, description: 'Material updated' })
  @ApiResponse({ status: 404, description: 'Material not found' })
  @ApiResponse({ status: 409, description: 'Duplicate material name' })
  async updateMaterial(
    @Param('id') id: string,
    @Body() dto: UpdateMaterialDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.materialsService.updateMaterial(id, dto, user);
  }

  // ── PATCH /v1/materials/:id/approve ────────────────────────────────────────────

  @Patch(':id/approve')
  @RequirePermissions('material.approve')
  @ApiOperation({ summary: 'Approve a pending material (→ PUBLIC)' })
  @ApiResponse({ status: 200, description: 'Material approved' })
  async approveMaterial(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.materialStatusService.approve(id, user);
  }

  // ── PATCH /v1/materials/:id/reject ─────────────────────────────────────────────

  @Patch(':id/reject')
  @RequirePermissions('material.reject')
  @ApiOperation({ summary: 'Reject a pending material (→ ARCHIVED)' })
  @ApiResponse({ status: 200, description: 'Material rejected' })
  async rejectMaterial(
    @Param('id') id: string,
    @Body() dto: RejectMaterialDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.materialStatusService.reject(id, dto, user);
  }

  // ── PATCH /v1/materials/:id/archive ────────────────────────────────────────────

  @Patch(':id/archive')
  @RequirePermissions('material.archive')
  @ApiOperation({ summary: 'Archive a published material (→ ARCHIVED)' })
  @ApiResponse({ status: 200, description: 'Material archived' })
  async archiveMaterial(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.materialStatusService.archive(id, user);
  }

  // ── PATCH /v1/materials/:id/restore ────────────────────────────────────────────

  @Patch(':id/restore')
  @RequirePermissions('material.restore')
  @ApiOperation({ summary: 'Restore an archived material (→ PUBLIC)' })
  @ApiResponse({ status: 200, description: 'Material restored' })
  async restoreMaterial(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.materialStatusService.restore(id, user);
  }

  // ── DELETE /v1/materials/:id ───────────────────────────────────────────────────

  @Delete(':id')
  @RequirePermissions('material.delete')
  @ApiOperation({ summary: 'Delete a material (blocked when referenced)' })
  @ApiResponse({ status: 200, description: 'Material deleted' })
  @ApiResponse({ status: 409, description: 'Material is referenced by documents' })
  async deleteMaterial(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.materialsService.deleteMaterial(id, user);
  }

  // ── PUT /v1/materials/:id/favourite ────────────────────────────────────────────

  @Put(':id/favourite')
  @RequirePermissions('material.favourite')
  @ApiOperation({ summary: 'Add a material to the current user favourites (idempotent)' })
  @ApiResponse({ status: 200, description: 'Material favourited' })
  @ApiResponse({ status: 404, description: 'Material not found' })
  async addFavourite(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.materialsService.addFavourite(id, user);
  }

  // ── DELETE /v1/materials/:id/favourite ─────────────────────────────────────────

  @Delete(':id/favourite')
  @RequirePermissions('material.favourite')
  @ApiOperation({ summary: 'Remove a material from the current user favourites (no-op safe)' })
  @ApiResponse({ status: 200, description: 'Material unfavourited' })
  async removeFavourite(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.materialsService.removeFavourite(id, user);
  }

  // ── Checked attribute values (FOR-429) ─────────────────────────────────────────

  @Put(':id/attributes')
  @RequirePermissions('material.manageAttributes')
  @ApiOperation({ summary: 'Check or correct one attribute value of a Catalogue Item' })
  @ApiResponse({ status: 200, description: "The item's attributes" })
  @ApiResponse({ status: 400, description: 'Not an attribute of the type, or not a Master item' })
  @ApiResponse({ status: 404, description: 'Material not found' })
  async checkAttribute(
    @Param('id') id: string,
    @Body() dto: CheckMaterialAttributeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.attributeValues.check(id, dto, user);
  }

  @Delete(':id/attributes')
  @RequirePermissions('material.manageAttributes')
  @ApiOperation({ summary: 'Forget a checked attribute value and read it from the text again' })
  @ApiResponse({ status: 200, description: "The item's attributes" })
  @ApiResponse({ status: 404, description: 'Material not found' })
  async uncheckAttribute(
    @Param('id') id: string,
    @Query('name') name: string | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.attributeValues.uncheck(id, name, user);
  }

  // ── Supplier Listings (FOR-410, ADR-0021) ──────────────────────────────────────
  // A Master Catalogue item's listings: one per supplier, super admin only.

  @Get(':id/supplier-listings')
  @RequirePermissions('material.listSupplierListings')
  @ApiOperation({ summary: "List a Catalogue Item's supplier listings" })
  @ApiResponse({ status: 200, description: 'Supplier listings, by supplier name' })
  @ApiResponse({ status: 404, description: 'Material not found' })
  async listSupplierListings(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.supplierListingsService.list(id, user);
  }

  @Post(':id/supplier-listings')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'Add a supplier listing to a Catalogue Item' })
  @ApiResponse({ status: 201, description: 'Supplier listing created' })
  @ApiResponse({ status: 400, description: 'Not a Master Catalogue item' })
  @ApiResponse({ status: 409, description: 'Supplier already listed, or code already used' })
  async createSupplierListing(
    @Param('id') id: string,
    @Body() dto: CreateSupplierListingDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.supplierListingsService.create(id, dto, user);
  }

  @Patch(':id/supplier-listings/:listingId')
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'Edit a supplier listing' })
  @ApiResponse({ status: 200, description: 'Supplier listing updated' })
  @ApiResponse({ status: 404, description: 'Supplier listing not found' })
  @ApiResponse({ status: 409, description: 'Code already used by this supplier' })
  async updateSupplierListing(
    @Param('id') id: string,
    @Param('listingId') listingId: string,
    @Body() dto: UpdateSupplierListingDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.supplierListingsService.update(id, listingId, dto, user);
  }

  @Delete(':id/supplier-listings/:listingId')
  @RequirePermissions('material.manageSupplierListings')
  @ApiOperation({ summary: 'Remove a supplier listing' })
  @ApiResponse({ status: 200, description: 'Supplier listing removed' })
  @ApiResponse({ status: 404, description: 'Supplier listing not found' })
  async removeSupplierListing(
    @Param('id') id: string,
    @Param('listingId') listingId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.supplierListingsService.remove(id, listingId, user);
  }
}
