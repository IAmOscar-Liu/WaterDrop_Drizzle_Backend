import writeProductMultipart from "../../controller/productMultipart";
import { createMultipartUpload } from "../../middleware/multipart";
import { validateProductMultipartKey } from "../../middleware/admin/productMultipart";
import { Router } from "express";
import ProductController from "../../controller/product";
import isAuth from "../../middleware/isAuth";
import isAdmin from "../../middleware/isAdmin";
import validateZod from "../../middleware/validateZod";
import { adminValidation } from "../../middleware/admin";

const router = Router();
router.post("/create-with-images", isAuth, validateProductMultipartKey,
  createMultipartUpload({ schema: adminValidation.product.multipartCreateBody, maxFiles: 20,
    fileBytes: 10 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, payloadBytes: 1024 * 1024, requestBytes: 50 * 1024 * 1024 }), writeProductMultipart);
router.put("/:id/with-images", isAuth, validateZod({ params: adminValidation.product.idParams }), validateProductMultipartKey,
  createMultipartUpload({ schema: adminValidation.product.multipartUpdateBody, maxFiles: 20,
    fileBytes: 10 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, payloadBytes: 1024 * 1024, requestBytes: 50 * 1024 * 1024 }), writeProductMultipart);

/**
 * @swagger
 * tags:
 *   name: Product
 *   description: Product management for administrators
 *
 * components:
 *   schemas:
 *     Category:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *           description: The unique identifier for the category.
 *         name:
 *           type: string
 *           description: The name of the category.
 *         createdAt:
 *           type: string
 *           format: date-time
 *           description: The date and time the category was created.
 *         updatedAt:
 *           type: string
 *           format: date-time
 *           description: The date and time the category was last updated.
 *         deletedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *           description: Null for active categories. Soft deletion preserves the category and existing product associations.
 *
 *     Product:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         sellerId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         name:
 *           type: string
 *         avatar:
 *           type: string
 *           nullable: true
 *         description:
 *           type: string
 *         price:
 *           type: number
 *           format: double
 *           description: Minimum eligible variant price. Derived by the API; not independently writable.
 *         type:
 *           type: string
 *           enum: [normal, refrigeration, virtual]
 *         allowHomeDelivery:
 *           type: boolean
 *         images:
 *           type: array
 *           items:
 *             type: string
 *           nullable: true
 *         status:
 *           type: string
 *           enum: [active, inactive]
 *         metadata:
 *           type: object
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *         deletedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         deletedByAccountId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         availableStock:
 *           type: integer
 *           description: Calculated as active variant stock minus reserve.
 *
 *     ProductVariant:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         productId:
 *           type: string
 *           format: uuid
 *         name:
 *           type: string
 *           nullable: true
 *         sku:
 *           type: string
 *           nullable: true
 *         price:
 *           type: number
 *           format: double
 *           description: Current variant price.
 *         refundWindowHours:
 *           type: integer
 *           nullable: true
 *           minimum: 0
 *           maximum: 87600000
 *           default: 192
 *           description: This variant's own refund policy; 0 disables requests, null is unlimited (not inheritance), positive whole hours start at trusted receipt. New variants default to 192 hours; omitted updates preserve. Snapshotted at order creation; local/development finite durations run at one tenth.
 *         images:
 *           type: array
 *           items:
 *             type: string
 *           nullable: true
 *         optionValues:
 *           type: object
 *           description: Free-form option map, for example color and size.
 *         stock:
 *           type: integer
 *         reserve:
 *           type: integer
 *         availableStock:
 *           type: integer
 *         sortOrder:
 *           type: integer
 *         status:
 *           type: string
 *           enum: [active, inactive]
 *         metadata:
 *           type: object
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     ProductWithRelations:
 *       allOf:
 *         - $ref: '#/components/schemas/Product'
 *         - type: object
 *           properties:
 *             variants:
 *               type: array
 *               description: Admin responses include all variants, including inactive variants, so order/refund history can still resolve old variants.
 *               items:
 *                 $ref: '#/components/schemas/ProductVariant'
 *             advertisement:
 *               nullable: true
 *               description: Current non-archived ad (active, paused or depleted), or null if none exists. Archived ads remain in ad history, even before financial close. If a replacement exists, this field returns the replacement.
 *               allOf:
 *                 - $ref: '#/components/schemas/Advertisement'
 *             productsToCategories:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   productId:
 *                     type: string
 *                     format: uuid
 *                   categoryId:
 *                     type: string
 *                     format: uuid
 *                   category:
 *                     $ref: '#/components/schemas/Category'
 *
 *     ListProductsResponse:
 *       type: object
 *       properties:
 *         products:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/ProductWithRelations'
 *         total:
 *           type: integer
 *         page:
 *           type: integer
 *         limit:
 *           type: integer
 *         totalPages:
 *           type: integer
 */

/**
 * @swagger
 * /api/admin/product/categories/list:
 *   get:
 *     tags: [Product]
 *     summary: List non-deleted product categories
 *     description: Returns only categories with deletedAt null, sorted by name. Deleted categories retain their product associations but are omitted from this selector list.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       '200':
 *         description: A list of non-deleted categories.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Category'
 */
router.get("/categories/list", isAuth, ProductController.listCategory);

/**
 * @swagger
 * /api/admin/product/categories/create:
 *   post:
 *     tags: [Product]
 *     summary: Create or restore a product category by name
 *     description: Platform admin only. Names are trimmed and unique case-insensitively across both active and deleted rows. A new name creates a category; an existing name returns the same ID and clears deletedAt. Existing spelling, createdAt and product associations are preserved. Repeated or concurrent requests do not create duplicates.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *                 example: "Electronics"
 *     responses:
 *       '200':
 *         description: The created, existing active, or restored category. deletedAt is null.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Category'
 */
router.post(
  "/categories/create",
  isAuth,
  isAdmin,
  validateZod({ body: adminValidation.product.categoryCreateBody }),
  ProductController.createCategory,
);

/**
 * @swagger
 * /api/admin/product/categories/{id}:
 *   put:
 *     tags: [Product]
 *     summary: Rename a category (platform admin only)
 *     description: Renames only a non-deleted category. Deleted category names remain reserved; renaming another category to the same case-insensitive name returns 409. Restore a deleted category via the create endpoint instead.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string }
 *     responses:
 *       '200': { description: Category renamed. }
 *       '409': { description: A case-insensitive duplicate name exists. }
 *       '404': { description: Category not found or soft-deleted. }
 *   delete:
 *     tags: [Product]
 *     summary: Soft-delete a category (platform admin only)
 *     description: Sets deletedAt without removing the category, products or product-category associations. The category disappears from both admin and app category lists. Repeated deletion returns the original deletion timestamp without another activity event. Creating the same name restores the same ID and associations. No permanent-delete endpoint is provided.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       '200':
 *         description: Category soft-deleted; existing product associations preserved.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   required: [id, deleted, deletedAt, detachedProductCount]
 *                   properties:
 *                     id: { type: string, format: uuid }
 *                     deleted: { type: boolean, example: true }
 *                     deletedAt: { type: string, format: date-time }
 *                     detachedProductCount: { type: integer, example: 0, deprecated: true, description: Always 0; soft deletion preserves associations. }
 *       '404': { description: Category not found. }
 */
router.put(
  "/categories/:id",
  isAuth,
  isAdmin,
  validateZod({
    params: adminValidation.product.idParams,
    body: adminValidation.product.categoryUpdateBody,
  }),
  ProductController.updateCategory,
);
router.delete(
  "/categories/:id",
  isAuth,
  isAdmin,
  validateZod({ params: adminValidation.product.idParams }),
  ProductController.deleteCategory,
);

/**
 * @swagger
 * /api/admin/product/list:
 *   get:
 *     tags: [Product]
 *     summary: List products with filters and pagination
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *       - in: query
 *         name: categoryId
 *         schema:
 *           type: string
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [active, inactive]
 *         description: Filter products by their status.
 *       - in: query
 *         name: minPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: maxPrice
 *         schema:
 *           type: number
 *       - in: query
 *         name: sellerId
 *         schema: { type: string, format: uuid }
 *         description: Platform-admin seller filter. Seller and employee callers are always server-scoped.
 *       - in: query
 *         name: includeDeleted
 *         schema: { type: boolean, default: false }
 *         description: Platform-admin-only visibility of soft-deleted products.
 *     responses:
 *       '200':
 *         description: A paginated list of products.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/ListProductsResponse'
 */
router.get(
  "/list",
  isAuth,
  validateZod({ query: adminValidation.product.listQuery }),
  ProductController.listAdminProducts,
);

/**
 * @swagger
 * /api/admin/product/{id}:
 *   get:
 *     tags: [Product]
 *     summary: Get a single product by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       '200':
 *         description: The requested product.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/ProductWithRelations'
 */
router.get(
  "/:id",
  isAuth,
  validateZod({ params: adminValidation.product.idParams }),
  ProductController.getProduct,
);

/**
 * @swagger
 * /api/admin/product/create:
 *   post:
 *     tags: [Product]
 *     summary: Create a new product
 *     description: Variant refundWindowHours belongs inside variants[]. Top-level refundWindowHours/refundWindowDays and nested refundWindowDays are rejected with HTTP 400 VALIDATION_FAILED.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             required:
 *               - sellerId
 *               - name
 *               - description
 *               - variants
 *             type: object
 *             description: Variants are required. Active variants must be either exactly one unnamed default variant, or at least two named variants. Inactive historical variants may remain. At most one unnamed default row may exist.
 *             properties:
 *               name:
 *                 type: string
 *                 example: "New Awesome Product"
 *               description:
 *                 type: string
 *                 example: "This product is really awesome."
 *               avatar:
 *                 type: string
 *                 example: "http://example.com/avatar.png"
 *               variants:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required:
 *                     - price
 *                     - optionValues
 *                     - stock
 *                   properties:
 *                     name:
 *                       type: string
 *                       nullable: true
 *                       description: Null/omitted identifies the single default variant. It must be active in simple mode and absent or inactive while two or more named variants are active.
 *                       example: "Black / M"
 *                     sku:
 *                       type: string
 *                       nullable: true
 *                       example: "TS-BLK-M"
 *                     price:
 *                       type: number
 *                       format: double
 *                       example: 99.99
 *                     images:
 *                       type: array
 *                       items:
 *                         type: string
 *                       nullable: true
 *                     optionValues:
 *                       type: object
 *                       example:
 *                         color: "Black"
 *                         size: "M"
 *                     refundWindowHours:
 *                       type: integer
 *                       nullable: true
 *                       minimum: 0
 *                       maximum: 87600000
 *                       default: 192
 *                       description: Variant-only policy. 0 disables, null means unlimited, positive whole hours are finite. New variants default to 192 hours; omit on existing variant update to preserve.
 *                     stock:
 *                       type: integer
 *                       example: 20
 *                     sortOrder:
 *                       type: integer
 *                       example: 0
 *                     status:
 *                       type: string
 *                       enum: [active, inactive]
 *                       default: active
 *                     metadata:
 *                       type: object
 *                       nullable: true
 *               type:
 *                 type: string
 *                 enum: [normal, refrigeration, virtual]
 *                 default: "normal"
 *               allowHomeDelivery:
 *                 type: boolean
 *               images:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example: ["http://example.com/img1.png"]
 *               categoryIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: uuid
 *                 example: ["c4e1b8d8-3d2e-4b1a-9c8f-2a3d4e5f6g7h"]
 *               sellerId:
 *                 type: string
 *                 format: uuid
 *                 description: The ID of the seller account.
 *                 example: "a1b2c3d4-e5f6-g7h8-i9j0-k1l2m3n4o5p6"
 *               status:
 *                 type: string
 *                 description: The status of the product.
 *                 default: "active"
 *                 example: "active"
 *               metadata:
 *                 type: object
 *                 description: Additional metadata for the product.
 *                 example:
 *                   weight: "2kg"
 *     responses:
 *       '200':
 *         description: The created product.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/ProductWithRelations'
 */
router.post(
  "/create",
  isAuth,
  validateZod({ body: adminValidation.product.createBody }),
  ProductController.createProduct,
);

/**
 * @swagger
 * /api/admin/product/{id}:
 *   put:
 *     tags: [Product]
 *     summary: Update an existing product
 *     description: Variant refundWindowHours belongs inside variants[]. Top-level refundWindowHours/refundWindowDays and nested refundWindowDays are rejected with HTTP 400 VALIDATION_FAILED. Setting the product to inactive removes all of its variants from every user's cart. Setting an individual variant to inactive removes only that variant from every user's cart. The status update and cart cleanup are atomic.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               avatar:
 *                 type: string
 *                 example: "http://example.com/avatar.png"
 *               variants:
 *                 type: array
 *                 description: Create or update variants. If id is provided, the existing variant is updated; otherwise a new variant is created. Variants are not deleted; set status to inactive. Active variants must be either exactly one unnamed default variant, or at least two named variants. Inactive historical variants may remain.
 *                 items:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       format: uuid
 *                       description: Existing variant id. Omit to create a new variant.
 *                     name:
 *                       type: string
 *                       nullable: true
 *                       description: Null/omitted identifies the single default variant. It must be active in simple mode and absent or inactive while two or more named variants are active.
 *                     sku:
 *                       type: string
 *                       nullable: true
 *                     price:
 *                       type: number
 *                       format: double
 *                       description: Required when creating a variant; optional for an existing variant update.
 *                     images:
 *                       type: array
 *                       items:
 *                         type: string
 *                       nullable: true
 *                     optionValues:
 *                       type: object
 *                     refundWindowHours:
 *                       type: integer
 *                       nullable: true
 *                       minimum: 0
 *                       maximum: 87600000
 *                       default: 192
 *                       description: Variant-only policy. 0 disables, null means unlimited, positive whole hours are finite. New variants default to 192 hours; omit on existing variant update to preserve.
 *                     stock:
 *                       type: integer
 *                     sortOrder:
 *                       type: integer
 *                     status:
 *                       type: string
 *                       enum: [active, inactive]
 *                     metadata:
 *                       type: object
 *                       nullable: true
 *               type:
 *                 type: string
 *                 enum: [normal, refrigeration, virtual]
 *               allowHomeDelivery:
 *                 type: boolean
 *               images:
 *                 type: array
 *                 items:
 *                   type: string
 *               categoryIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: uuid
 *               status:
 *                 type: string
 *                 description: The status of the product.
 *                 example: "inactive"
 *               metadata:
 *                 type: object
 *                 description: Additional metadata for the product.
 *                 example:
 *                   weight: "2.1kg"
 *                   dimensions: "10x10x10 cm"
 *               sellerId:
 *                 type: string
 *                 format: uuid
 *     responses:
 *       '200':
 *         description: The updated product.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/ProductWithRelations'
 */
router.put(
  "/:id",
  isAuth,
  validateZod({
    params: adminValidation.product.idParams,
    body: adminValidation.product.updateBody,
  }),
  ProductController.updateProduct,
);

/**
 * @swagger
 * /api/admin/product/{id}:
 *   delete:
 *     tags: [Product]
 *     summary: Soft-delete a product (platform admin only)
 *     description: Only a platform admin may soft-delete a product and deactivate all variants. The product is removed from every user's cart and collection in the same transaction. Non-archived ads are paused and business history is preserved. Sellers and employees cannot soft-delete. Sellers may deactivate their products through PUT with status inactive. There is no restore endpoint; soft-deleted products cannot be updated.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       '200': { description: Product soft-deleted; repeated calls are idempotent. }
 *       '403': { description: Platform administrator access required. }
 */
router.delete(
  "/:id",
  isAuth,
  isAdmin,
  validateZod({ params: adminValidation.product.idParams }),
  ProductController.softDeleteProduct,
);

/**
 * @swagger
 * /api/admin/product/{id}/sales-summary:
 *   get:
 *     tags: [Product]
 *     summary: Get sales summary for a product
 *     description: Retrieves the total quantity sold and total revenue for a specific product from 'paid' orders, with an optional date range filter.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The ID of the product.
 *       - in: query
 *         name: startAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional start date (ISO 8601 format) to filter sales data.
 *       - in: query
 *         name: endAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional end date (ISO 8601 format) to filter sales data.
 *     responses:
 *       '200':
 *         description: The product and its sales summary.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: object
 *                   properties:
 *                     product:
 *                       $ref: '#/components/schemas/Product'
 *                     stats:
 *                       type: object
 *                       properties:
 *                         startAt:
 *                           type: string
 *                           format: date-time
 *                           nullable: true
 *                         endAt:
 *                           type: string
 *                           format: date-time
 *                           nullable: true
 *                         totalQuantity:
 *                           type: integer
 *                         totalRevenue:
 *                           type: number
 */
router.get(
  "/:id/sales-summary",
  isAuth,
  validateZod({
    params: adminValidation.product.idParams,
    query: adminValidation.product.salesSummaryQuery,
  }),
  ProductController.getProductSalesSummary,
);

export default router;

/**
 * @swagger
 * components:
 *   schemas:
 *     ProductImageInput:
 *       description: Existing HTTP(S) URL, or a reference to one fileIds entry. A file may be reused in multiple image positions.
 *       oneOf:
 *         - type: string
 *           format: uri
 *         - type: object
 *           additionalProperties: false
 *           required: [fileId]
 *           properties:
 *             fileId: { type: string, format: uuid }
 *     ProductMultipartVariant:
 *       type: object
 *       additionalProperties: false
 *       properties:
 *         id: { type: string, format: uuid, description: Update only. Omit when adding a new variant. }
 *         name: { type: string, nullable: true }
 *         sku: { type: string, nullable: true }
 *         price: { type: number, minimum: 0 }
 *         stock: { type: integer, minimum: 0 }
 *         refundWindowHours: { type: integer, minimum: 0, maximum: 87600000, nullable: true }
 *         images:
 *           type: array
 *           nullable: true
 *           items: { $ref: '#/components/schemas/ProductImageInput' }
 *         optionValues: { type: object, additionalProperties: true }
 *         sortOrder: { type: integer, minimum: 0 }
 *         status: { type: string, enum: [active, inactive] }
 *         metadata: { type: object, nullable: true, additionalProperties: true }
 *     ProductMultipartPayload:
 *       type: object
 *       additionalProperties: false
 *       required: [fileIds]
 *       description: >-
 *         Serialize this object as the payload text field. Create additionally requires sellerId,
 *         name, description and at least one valid variant; every created variant requires price/stock
 *         and defaults optionValues to {}. Use one active unnamed default variant or at least two
 *         active named variants. Update requires at least one product field in addition to fileIds;
 *         new variants require price/stock/optionValues. Existing business rules still apply.
 *       properties:
 *         fileIds:
 *           type: array
 *           minItems: 1
 *           maxItems: 20
 *           uniqueItems: true
 *           items: { type: string, format: uuid }
 *           description: Maps one-to-one to files parts in order. Every ID must be referenced by avatar or product/variant images.
 *         sellerId: { type: string, format: uuid }
 *         name: { type: string, minLength: 1 }
 *         description: { type: string, minLength: 1 }
 *         avatar:
 *           nullable: true
 *           allOf: [{ $ref: '#/components/schemas/ProductImageInput' }]
 *         images:
 *           type: array
 *           nullable: true
 *           items: { $ref: '#/components/schemas/ProductImageInput' }
 *         type: { type: string, enum: [normal, refrigeration, virtual] }
 *         status: { type: string, enum: [active, inactive] }
 *         allowHomeDelivery: { type: boolean }
 *         categoryIds:
 *           type: array
 *           items: { type: string, format: uuid }
 *         metadata: { type: object, nullable: true, additionalProperties: true }
 *         variants:
 *           type: array
 *           items: { $ref: '#/components/schemas/ProductMultipartVariant' }
 * /api/admin/product/create-with-images:
 *   post:
 *     tags: [Product]
 *     summary: Create a product with batched image uploads
 *     description: >-
 *       Seller (own sellerId) or platform admin only; employees are rejected. Supply one JSON payload
 *       field and 1–20 files parts. Limits are 10 MiB/image, 50 MiB for the entire HTTP body and 1 MiB
 *       for payload. File signatures are validated. Generate the product ID before uploading directly
 *       to images/product/<id>/<uuid>.<extension>; no form_uuid/tmp/copy step. All files must be referenced.
 *       Retain Idempotency-Key and identical logical payload/files on retry. Concurrent identical requests
 *       create one product; changed inputs conflict. Retry records share IDEMPOTENCY_KEY_RETENTION_DAYS
 *       (default 3 days); start a new UUID for a new save. Existing JSON /create remains unchanged.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [payload, files]
 *             properties:
 *               payload:
 *                 type: string
 *                 description: JSON serialization of ProductMultipartPayload.
 *               files:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 20
 *                 items: { type: string, format: binary }
 *     responses:
 *       '200':
 *         description: Created product (or current product on retry), with final avatar/product/variant image URLs.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data: { $ref: '#/components/schemas/ProductWithRelations' }
 *       '400': { description: Invalid JSON, mapping, image, UUID, business fields or file count. }
 *       '401': { description: Authentication required. }
 *       '403': { description: Employee or seller ownership violation. }
 *       '409': { description: IDEMPOTENCY_KEY_CONFLICT or IDEMPOTENCY_IN_PROGRESS. }
 *       '413': { description: Image, JSON payload or total request size exceeded. }
 *       '415': { description: multipart/form-data required. }
 * /api/admin/product/{id}/with-images:
 *   put:
 *     tags: [Product]
 *     summary: Update a product and upload new images in one save
 *     description: >-
 *       Same multipart mapping, auth, Idempotency-Key and size limits as create-with-images. The product
 *       must exist and not be soft-deleted. Up to 20 NEW files per request, with no total image-count cap
 *       after the update. Existing URL strings are retained in requested order; new fileId references
 *       resolve to images/product/<id>/ URLs. Omitted image/variant fields stay unchanged, [] clears that
 *       image list and avatar=null clears the cover. Variants with id update existing rows; omitted
 *       variants are retained. Physical R2 objects from earlier saves are retained when references are
 *       removed. Existing JSON PUT /product/{id} remains available when no new files are uploaded.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [payload, files]
 *             properties:
 *               payload: { type: string, description: JSON serialization of ProductMultipartPayload. }
 *               files:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 20
 *                 items: { type: string, format: binary }
 *     responses:
 *       '200':
 *         description: Updated product with categories, variants and final image URLs.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data: { $ref: '#/components/schemas/ProductWithRelations' }
 *       '400': { description: Invalid multipart data, file mapping or business rules. }
 *       '401': { description: Authentication required. }
 *       '403': { description: Employee or seller ownership violation. }
 *       '404': { description: Product or variant unavailable. }
 *       '409': { description: Product deleted, IDEMPOTENCY_KEY_CONFLICT or IDEMPOTENCY_IN_PROGRESS. }
 *       '413': { description: Image, JSON payload or total request size exceeded. }
 *       '415': { description: multipart/form-data required. }
 */
