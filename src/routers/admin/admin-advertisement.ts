import writeAdvertisementMultipart from "../../controller/advertisementMultipart";
import { createMultipartUpload } from "../../middleware/multipart";
import { validateAdvertisementMultipartKey } from "../../middleware/admin/advertisementMultipart";
import { Router } from "express";
import AdvertisementController from "../../controller/advertisement";
import isAuth from "../../middleware/isAuth";
import isAdmin from "../../middleware/isAdmin";
import validateZod from "../../middleware/validateZod";
import { adminValidation } from "../../middleware/admin";

const router = Router();
router.post("/create-with-video", isAuth, validateAdvertisementMultipartKey,
  createMultipartUpload({ schema: adminValidation.advertisement.multipartCreateBody, maxFiles: 1,
    fileBytes: 50 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, requestBytes: 50 * 1024 * 1024,
    payloadBytes: 64 * 1024 }), writeAdvertisementMultipart);
router.put("/:id/with-video", isAuth, validateZod({ params: adminValidation.advertisement.idParams }), validateAdvertisementMultipartKey,
  createMultipartUpload({ schema: adminValidation.advertisement.multipartUpdateBody, maxFiles: 1,
    fileBytes: 50 * 1024 * 1024, totalBytes: 50 * 1024 * 1024, requestBytes: 50 * 1024 * 1024,
    payloadBytes: 64 * 1024 }), writeAdvertisementMultipart);

/**
 * @swagger
 * /api/admin/advertisement/status-counts:
 *   get:
 *     tags: [Advertisement]
 *     summary: Count advertisements for every status tab in one request
 *     description: Returns counts across all pages with the same seller scope, product-status and literal search rules as the admin advertisement list. Sellers see only their own ads; employees see their parent seller's ads. Platform admins may select a sellerId or omit it for platform totals. Archived and financially closed ads remain included. Status and pagination parameters are not accepted; counts are independent of the currently selected ad-status tab. Empty results return zeros. Separate list and count requests are not a shared database snapshot. Counts represent advertisements, not money or view counts.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: sellerId, schema: { type: string, format: uuid }, description: Optional seller scope for platform admins. }
 *       - { in: query, name: productStatus, schema: { type: string, enum: [active, inactive] }, description: Omit for all products. Soft-deleted products remain included under their current status. }
 *       - { in: query, name: search, schema: { type: string, maxLength: 200 }, description: "Trimmed case-insensitive literal substring of ad title or product name. Blank means no filter. Percent, underscore and backslash are literal." }
 *     responses:
 *       '200':
 *         description: All status counts for the selected scope and filters.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [success, data]
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   required: [all, active, paused, depleted, archived]
 *                   properties:
 *                     all: { type: integer, minimum: 0, example: 33 }
 *                     active: { type: integer, minimum: 0, example: 17 }
 *                     paused: { type: integer, minimum: 0, example: 11 }
 *                     depleted: { type: integer, minimum: 0, example: 0 }
 *                     archived: { type: integer, minimum: 0, example: 5 }
 *       '400': { description: Invalid query or unsupported status/pagination/unknown parameters. }
 *       '401': { description: Authentication required. }
 *       '403': { description: Inactive account or access to another seller is forbidden. }
 */
router.get("/status-counts", isAuth, validateZod({ query: adminValidation.advertisement.statusCountsQuery }), AdvertisementController.statusCounts);

router.put("/batch/auto-refill", isAuth, validateZod({ body: adminValidation.advertisement.batchAutoRefillBody }), AdvertisementController.batchAutoRefill);
router.post("/batch/budget", isAuth, validateZod({ body: adminValidation.advertisement.batchFundingBody }), AdvertisementController.batchFunding);
router.patch("/batch/status", isAuth, validateZod({ body: adminValidation.advertisement.batchStatusBody }), AdvertisementController.batchStatus);
router.get("/:id/auto-refill", isAuth, validateZod({ params: adminValidation.advertisement.idParams }), AdvertisementController.autoRefill);
router.put("/:id/auto-refill", isAuth, validateZod({ params: adminValidation.advertisement.idParams, body: adminValidation.advertisement.autoRefillBody }), AdvertisementController.configureAutoRefill);
router.get("/:id/budget-withdrawal-preview", isAuth, validateZod({ params: adminValidation.advertisement.idParams }), AdvertisementController.withdrawalPreview);
router.post("/:id/budget-withdrawal", isAuth, validateZod({ params: adminValidation.advertisement.idParams, body: adminValidation.advertisement.withdrawalBody }), AdvertisementController.withdrawBudget);

/**
 * @swagger
 * tags:
 *   name: Advertisement
 *   description: Advertisement management for administrators
 *
 * components:
 *   schemas:
 *     Advertisement:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         productId:
 *           type: string
 *           format: uuid
 *         title:
 *           type: string
 *         description:
 *           type: string
 *           nullable: true
 *         video_url:
 *           type: string
 *         archivedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         archiveGraceEndsAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *           description: Completion deadline for pre-archive assignments (also limited by their local day). Defaults to archivedAt plus 24 hours; not a minimum financial-close time. Safe closure may happen earlier.
 *         financiallyClosedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *           description: Successful automatic or manual financial-close timestamp. Null means not closed. Closure is permanent and does not withdraw or transfer the ad balance.
 *         replacementOfAdvertisementId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     AdvertisementWithCount:
 *       allOf:
 *         - $ref: '#/components/schemas/Advertisement'
 *         - type: object
 *           properties:
 *             count:
 *               type: integer
 *               description: The view count for the advertisement within the specified date range.
 *
 *     AdvertisementWithProduct:
 *       allOf:
 *         - $ref: '#/components/schemas/Advertisement'
 *         - type: object
 *           properties:
 *             product:
 *               allOf:
 *                 - $ref: '#/components/schemas/Product'
 *                 - type: object
 *                   properties:
 *                     variants:
 *                       type: array
 *                       description: Active product variants available from the advertisement.
 *                       items:
 *                         $ref: '#/components/schemas/ProductVariant'
 *                     price:
 *                       type: number
 *                       format: double
 *                       description: Minimum active variant price.
 *
 *     AdvertisementWithProductAndStats:
 *       allOf:
 *         - $ref: '#/components/schemas/Advertisement'
 *         - type: object
 *           properties:
 *             stats:
 *               $ref: '#/components/schemas/AdvertisementBudgetStatus'
 *               nullable: true
 *             product:
 *               allOf:
 *                 - $ref: '#/components/schemas/Product'
 *                 - type: object
 *                   properties:
 *                     variants:
 *                       type: array
 *                       description: Active product variants available from the advertisement.
 *                       items:
 *                         $ref: '#/components/schemas/ProductVariant'
 *                     price:
 *                       type: number
 *                       format: double
 *                       description: Minimum active variant price.
 *
 *     AdvertisementWithProductAndDetails:
 *       allOf:
 *         - $ref: '#/components/schemas/Advertisement'
 *         - type: object
 *           properties:
 *             stats:
 *               $ref: '#/components/schemas/AdvertisementBudgetStatus'
 *               nullable: true
 *             transactions:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/AdvertisementTransaction'
 *             product:
 *               allOf:
 *                 - $ref: '#/components/schemas/Product'
 *                 - type: object
 *                   properties:
 *                     variants:
 *                       type: array
 *                       description: Active product variants available from the advertisement.
 *                       items:
 *                         $ref: '#/components/schemas/ProductVariant'
 *                     price:
 *                       type: number
 *                       format: double
 *                       description: Minimum active variant price.
 *
 *     ListAdvertisementsResponse:
 *       type: object
 *       properties:
 *         advertisements:
 *           type: array
 *           items:
 *             allOf:
 *               - $ref: '#/components/schemas/AdvertisementWithProductAndStats'
 *               - type: object
 *                 required: [autoRefill, autoRefillAmount, allowFunding]
 *                 properties:
 *                   autoRefill:
 *                     type: boolean
 *                     default: false
 *                     description: Whether automatic refill is enabled; false when no setting exists. Does not indicate successful funding or eligibility.
 *                   autoRefillAmount:
 *                     type: string
 *                     example: "500.00"
 *                     description: Configured refill amount per operation in TWD, retained when disabled; defaults to "500.00" when no setting exists.
 *                   allowFunding:
 *                     type: boolean
 *                     description: Whether this caller may manually increase the ad budget or enable/edit auto-refill settings. Requires owner/admin, active non-deleted product and seller, and a non-archived/non-closed ad. Paused ads may be configured but never automatically funded while paused. Independent of current toggle, balance, stock, and wallet funds; funding operations additionally check feature availability and spendable wallet funds. False does not prevent an authorized caller disabling via enabled=false with amount omitted. Operations revalidate permissions and state.
 *         total:
 *           type: integer
 *         page:
 *           type: integer
 *         limit:
 *           type: integer
 *         totalPages:
 *           type: integer
 *
 *     AdvertisementBudgetStatus:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         advertisementId:
 *           type: string
 *           format: uuid
 *         balance:
 *           type: number
 *         totalSpent:
 *           type: number
 *         sellerReturnedCurrencyAmount:
 *           type: string
 *           example: "2.00"
 *         returnedCoinAmount:
 *           type: string
 *           example: "20.00"
 *         netSettledSpentAmount:
 *           type: string
 *           example: "13.00"
 *         status:
 *           type: string
 *           enum: [active, paused, depleted, archived]
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     AdvertisementTransaction:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         createdAt:
 *           type: string
 *           format: date-time
 *         metadata:
 *           type: object
 *           description: Transaction metadata.
 *         advertisementId:
 *           type: string
 *           format: uuid
 *         amount:
 *           type: number
 *         coinAmount:
 *           type: string
 *           nullable: true
 *           example: "15.00"
 *         coinToCurrencyRate:
 *           type: string
 *           nullable: true
 *           example: "10.000000"
 *         sourceSellerId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         adViewCountId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         balanceBefore:
 *           type: string
 *           nullable: true
 *           example: "100.00"
 *         balanceAfter:
 *           type: string
 *           nullable: true
 *           example: "98.50"
 *         idempotencyKey:
 *           type: string
 *           nullable: true
 *         type:
 *           type: string
 *           enum: [deposit, wallet_funding, view_debit, seller_return_credit, balance_transfer_out, balance_transfer_in, manual_adjustment]
 *
 *     AdvertisementCoinFundingAccount:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         advertisementId:
 *           type: string
 *           format: uuid
 *         sourceSellerId:
 *           type: string
 *           format: uuid
 *         coinToCurrencyRate:
 *           type: string
 *           example: "10.000000"
 *         sellerFundingAvailableAmount:
 *           type: string
 *           example: "30.00"
 *         platformAdvanceOutstandingAmount:
 *           type: string
 *           example: "0.00"
 *         platformFundedConsumedAmount:
 *           type: string
 *           example: "0.00"
 *         platformPromotionalExpenseAmount:
 *           type: string
 *           example: "0.00"
 *         status:
 *           type: string
 *           enum: [active, closing, closed, exception]
 *         openedAt:
 *           type: string
 *           format: date-time
 *         closedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     AdvertisementCoinSettlementCohort:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         fundingAccountId:
 *           type: string
 *           format: uuid
 *         businessDate:
 *           type: string
 *           format: date
 *         claimSettlementAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         openingPlatformAdvanceAmount:
 *           type: string
 *           example: "0.00"
 *         sellerFundedAmount:
 *           type: string
 *           example: "30.00"
 *         acquiredRewardAmount:
 *           type: string
 *           example: "15.00"
 *         advanceCreatedAmount:
 *           type: string
 *           example: "0.00"
 *         advanceRepaidAmount:
 *           type: string
 *           example: "0.00"
 *         advanceCancelledAtExpiryAmount:
 *           type: string
 *           example: "0.00"
 *         sellerSurplusReturnedAmount:
 *           type: string
 *           example: "15.00"
 *         closingPlatformAdvanceAmount:
 *           type: string
 *           example: "0.00"
 *         status:
 *           type: string
 *           enum: [open, settling, settled, exception]
 *         settledAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *
 *     SellerCoinReturnTransaction:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         sourceSellerId:
 *           type: string
 *           format: uuid
 *         advertisementId:
 *           type: string
 *           format: uuid
 *         fundingAccountId:
 *           type: string
 *           format: uuid
 *         settlementCohortId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         rewardAllocationId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         userCoinLotId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         reason:
 *           type: string
 *           enum: [unacquired_surplus, expired_unused, refund_after_expiry, manual]
 *         coinAmount:
 *           type: string
 *           example: "15.00"
 *         coinToCurrencyRate:
 *           type: string
 *           example: "10.000000"
 *         currencyEquivalent:
 *           type: string
 *           example: "1.50"
 *         destinationType:
 *           type: string
 *           example: advertisement_balance
 *         destinationReferenceId:
 *           type: string
 *           format: uuid
 *         idempotencyKey:
 *           type: string
 *         metadata:
 *           type: object
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *
 *     AdvertisementCoinFundingTransaction:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         fundingAccountId:
 *           type: string
 *           format: uuid
 *         settlementCohortId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         type:
 *           type: string
 *           enum: [view_funded, reward_acquired_seller_funded, platform_advance_created, platform_advance_repaid, funding_source_reclassified, platform_advance_cancelled_expiry, platform_advance_written_off_archive, coin_consumed, coin_consumption_reversed, seller_surplus_returned, seller_unused_returned, seller_refund_after_expiry_returned, manual_adjustment]
 *         coinAmount:
 *           type: string
 *           example: "15.00"
 *         currencyEquivalent:
 *           type: string
 *           nullable: true
 *           example: "1.50"
 *         coinToCurrencyRate:
 *           type: string
 *           example: "10.000000"
 *         adViewCountId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         treasureBoxRewardAllocationId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         userCoinLotId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         sellerReturnTransactionId:
 *           type: string
 *           format: uuid
 *           nullable: true
 *         idempotencyKey:
 *           type: string
 *         metadata:
 *           type: object
 *           nullable: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *
 *     AdvertisementCoinLedger:
 *       type: object
 *       properties:
 *         fundingAccount:
 *           $ref: '#/components/schemas/AdvertisementCoinFundingAccount'
 *         cohorts:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/AdvertisementCoinSettlementCohort'
 *         sellerReturns:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/SellerCoinReturnTransaction'
 *         fundingTransactions:
 *           type: array
 *           items:
 *             $ref: '#/components/schemas/AdvertisementCoinFundingTransaction'
 *
 *     AdvertisementBalanceTransfer:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         sourceAdvertisementId:
 *           type: string
 *           format: uuid
 *         destinationAdvertisementId:
 *           type: string
 *           format: uuid
 *         sourceSellerId:
 *           type: string
 *           format: uuid
 *         coinAmount:
 *           type: string
 *           example: "200.00"
 *         coinToCurrencyRate:
 *           type: string
 *           example: "10.000000"
 *         currencyAmount:
 *           type: string
 *           example: "20.00"
 *         sourceBalanceBefore:
 *           type: string
 *           example: "50.00"
 *         sourceBalanceAfter:
 *           type: string
 *           example: "30.00"
 *         destinationBalanceBefore:
 *           type: string
 *           example: "100.00"
 *         destinationBalanceAfter:
 *           type: string
 *           example: "120.00"
 *         idempotencyKey:
 *           type: string
 *         createdAt:
 *           type: string
 *           format: date-time
 *
 *
 */

/**
 * @swagger
 * /api/admin/advertisement/list:
 *   get:
 *     tags: [Advertisement]
 *     summary: List advertisements with pagination
 *     description: Returns all statuses by default, including archived and financially closed ads. Optional status filtering preserves the caller's seller scope. Pagination totals use the same filters. Ordered by createdAt DESC, id DESC, matching metrics. Merge responses by advertisement ID, never array position; concurrent writes can shift separate requests.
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
 *         name: sellerId
 *         schema: { type: string, format: uuid }
 *         description: Platform-admin seller filter. Seller and employee callers are server-scoped.
 *       - in: query
 *         name: status
 *         required: false
 *         schema:
 *           type: string
 *           enum: [active, paused, depleted, archived]
 *         description: Filter by one exact status. Omit for all statuses; status=all is not supported.
 *       - in: query
 *         name: productStatus
 *         required: false
 *         schema:
 *           type: string
 *           enum: [active, inactive]
 *         description: Filter by the associated product status, combined with ad status using AND. Omit for all product statuses; all is not supported. Soft-deleted products are not excluded and retain their stored product status. Pagination totals apply both filters.
 *       - in: query
 *         name: search
 *         required: false
 *         schema: { type: string, maxLength: 200 }
 *         description: Case-insensitive literal substring search across advertisement title or product name. Trimmed; blank means no search filter. Percent and underscore are literal characters. Combines with all other filters and pagination totals.
 *     responses:
 *       '400':
 *         description: Invalid status or pagination query.
 *       '200':
 *         description: A paginated list of advertisements.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/ListAdvertisementsResponse'
 */
router.get(
  "/list",
  isAuth,
  validateZod({ query: adminValidation.advertisement.listQuery }),
  AdvertisementController.listAdminAdvertisements,
);

/**
 * @swagger
 * /api/admin/advertisement/metrics:
 *   get:
 *     tags: [Advertisement]
 *     summary: List financial and reward metrics for advertisements
 *     description: Seller/employee scope is resolved by the server. Platform admins may filter sellerId. Each ad includes budgetWithdrawnAmount (lifetime) and periodBudgetWithdrawnAmount (filtered range), exact positive TWD strings for 回收廣告費. Withdrawals are separate from view spend and settlement returns. CTR and impressions are absent because they are not reliably recorded. Both list and metrics use createdAt DESC, id DESC. Use identical page, limit and shared filters, and merge by advertisement ID. Separate requests are not a shared snapshot; concurrent writes can shift pages.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: page, schema: { type: integer } }
 *       - { in: query, name: limit, schema: { type: integer } }
 *       - { in: query, name: sellerId, schema: { type: string, format: uuid } }
 *       - { in: query, name: productId, schema: { type: string, format: uuid } }
 *       - { in: query, name: status, schema: { type: string, enum: [active, paused, depleted, archived] } }
 *       - { in: query, name: startAt, schema: { type: string, format: date-time } }
 *       - { in: query, name: endAt, schema: { type: string, format: date-time } }
 *       - { in: query, name: productStatus, schema: { type: string, enum: [active, inactive] }, description: "Filter by current product status, matching the advertisement list endpoint." }
 *       - { in: query, name: search, schema: { type: string, maxLength: 200 }, description: "Trimmed case-insensitive literal substring of advertisement title or product name. Blank means no filter; percent, underscore and backslash are literal. Combines with all other filters and pagination totals." }
 *     responses:
 *       '200':
 *         description: Paginated ad metrics including completed views, spend, returned/net amounts, funded coins, current balance, and platform advance/expense.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data:
 *                   type: object
 *                   properties:
 *                     advertisements:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           totalFundedAmount: { type: string, example: "1000.00", description: Lifetime wallet_funding plus legacy deposit; excludes transfers and returns }
 *                           periodFundedAmount: { type: string, example: "500.00", description: Same funding types within inclusive startAt/endAt }
 *                           periodViewSpend: { type: string, example: "150.00", description: View charges within inclusive startAt/endAt }
 *                           budgetWithdrawnAmount: { type: string, example: "300.00", description: Lifetime positive TWD withdrawal total }
 *                           periodBudgetWithdrawnAmount: { type: string, example: "100.00", description: Positive TWD withdrawal total within startAt/endAt }
 *                     page: { type: integer }
 *                     limit: { type: integer }
 *                     total: { type: integer }
 *                     totalPages: { type: integer }
 *                     startAt: { type: string, format: date-time, nullable: true }
 *                     endAt: { type: string, format: date-time, nullable: true }
 */
router.get(
  "/metrics",
  isAuth,
  validateZod({ query: adminValidation.advertisement.metricsQuery }),
  AdvertisementController.listMetrics,
);

/**
 * @swagger
 * /api/admin/advertisement/product/{productId}/dashboard:
 *   get:
 *     tags: [Advertisement]
 *     summary: Get a product's current and historical advertisement dashboard
 *     description: Includes archived/replacement ads and a Taipei daily view/spend/funded-coin series. Product ownership is enforced.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: productId
 *         required: true
 *         schema: { type: string, format: uuid }
 *       - { in: query, name: startAt, schema: { type: string, format: date-time } }
 *       - { in: query, name: endAt, schema: { type: string, format: date-time } }
 *     responses:
 *       '200': { description: Product, advertisement-chain metrics, and daily points. }
 *       '403': { description: Product belongs to another seller. }
 */
router.get(
  "/product/:productId/dashboard",
  isAuth,
  validateZod({
    params: adminValidation.advertisement.productDashboardParams,
    query: adminValidation.advertisement.productDashboardQuery,
  }),
  AdvertisementController.getProductDashboard,
);

/**
 * @swagger
 * /api/admin/advertisement/{id}:
 *   get:
 *     tags: [Advertisement]
 *     summary: Get an advertisement by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The ID of the advertisement.
 *     responses:
 *       '200':
 *         description: The requested advertisement.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   allOf:
 *                     - $ref: '#/components/schemas/AdvertisementWithProductAndDetails'
 *                     - type: object
 *                       required: [autoRefill, autoRefillAmount, allowFunding]
 *                       properties:
 *                         autoRefill:
 *                           type: boolean
 *                           default: false
 *                           description: Whether automatic refill is enabled; false when no setting exists. Does not indicate funding eligibility or success.
 *                         autoRefillAmount:
 *                           type: string
 *                           example: "500.00"
 *                           description: Configured refill amount per operation in TWD, retained when disabled; defaults to "500.00" when no setting exists.
 *                         allowFunding:
 *                           type: boolean
 *                           description: Whether this caller may manually increase the ad budget or enable/edit auto-refill settings. Requires owner/admin, active non-deleted product and seller, and a non-archived/non-closed ad. Paused ads may be configured but never automatically funded while paused. Independent of current toggle, balance, stock, and wallet funds; funding operations additionally check feature availability and spendable wallet funds. False does not prevent an authorized caller disabling via enabled=false with amount omitted. Operations revalidate permissions and state.
 */
router.get(
  "/:id",
  isAuth,
  validateZod({ params: adminValidation.advertisement.idParams }),
  AdvertisementController.getAdvertisement,
);

/**
 * @swagger
 * /api/admin/advertisement/create:
 *   post:
 *     tags: [Advertisement]
 *     summary: Create a new advertisement
 *     description: >-
 *       Only the product seller or a platform admin may create its ad. At most one non-archived
 *       ad (active, paused or depleted) may exist per product. Once the previous ad is archived,
 *       a replacement can be created immediately, even during its archive grace period and before
 *       financial close. The replacement starts paused with zero balance and automatically links
 *       to the previous ad through replacementOfAdvertisementId. Fund it independently through
 *       the budget increase API. Creating it does not settle or transfer the old balance;
 *       transfers and withdrawals from the old ad still require financial close.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [productId, title, video_url]
 *             properties:
 *               productId:
 *                 type: string
 *                 format: uuid
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               video_url:
 *                 type: string
 *                 format: uri
 *     responses:
 *       '200':
 *         description: The created advertisement.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Advertisement'
 *       '403':
 *         description: Caller is not the owning seller or a platform admin.
 *       '404':
 *         description: Product not found.
 *       '409':
 *         description: This product already has a non-archived advertisement, including a paused or depleted ad.
 */
router.post(
  "/create",
  isAuth,
  validateZod({ body: adminValidation.advertisement.createBody }),
  AdvertisementController.createAdvertisement,
);

/**
 * @swagger
 * /api/admin/advertisement/{id}:
 *   put:
 *     tags: [Advertisement]
 *     summary: Update an existing advertisement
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
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               video_url:
 *                 type: string
 *                 format: uri
 *     responses:
 *       '200':
 *         description: The updated advertisement.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Advertisement'
 */
router.put(
  "/:id",
  isAuth,
  validateZod({
    params: adminValidation.advertisement.idParams,
    body: adminValidation.advertisement.updateBody,
  }),
  AdvertisementController.updateAdvertisement,
);

/**
 * @swagger
 * /api/admin/advertisement/list/view-count:
 *   get:
 *     tags: [Advertisement]
 *     summary: List all advertisements for a seller with their view counts
 *     description: Retrieves all advertisements for the authenticated seller, each with a view count calculated for an optional date range.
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
 *         name: startAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional start date (ISO 8601 format) to filter view counts.
 *       - in: query
 *         name: endAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional end date (ISO 8601 format) to filter view counts.
 *     responses:
 *       '200':
 *         description: A list of the seller's advertisements with their respective view counts.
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
 *                     startAt:
 *                       type: string
 *                       format: date-time
 *                       nullable: true
 *                     endAt:
 *                       type: string
 *                       format: date-time
 *                       nullable: true
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 *                     advertisements:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AdvertisementWithCount'
 *
 *
 *
 */
router.get(
  "/list/view-count",
  isAuth,
  validateZod({ query: adminValidation.advertisement.viewCountListQuery }),
  AdvertisementController.listAdViewCount,
);

/**
 * @swagger
 * /api/admin/advertisement/platform/list/view-count:
 *   get:
 *     tags: [Advertisement]
 *     summary: List advertisement view counts across the platform
 *     description: Platform-admin-only view of every seller's advertisements. Supply sellerId to restrict the result to one seller.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: sellerId
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Optional seller account ID.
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
 *         name: startAt
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: endAt
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       '200':
 *         description: Paginated advertisements with view counts.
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
 *                     startAt:
 *                       type: string
 *                       format: date-time
 *                       nullable: true
 *                     endAt:
 *                       type: string
 *                       format: date-time
 *                       nullable: true
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 *                     advertisements:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/AdvertisementWithCount'
 *       '403':
 *         description: Only a platform admin account may call this endpoint.
 */
router.get(
  "/platform/list/view-count",
  isAuth,
  isAdmin,
  validateZod({
    query: adminValidation.advertisement.platformViewCountListQuery,
  }),
  AdvertisementController.listPlatformAdViewCount,
);

/**
 * @swagger
 * /api/admin/advertisement/{id}/view-count:
 *   get:
 *     tags: [Advertisement]
 *     summary: Get the view count for an advertisement
 *     description: Retrieves the total number of views for a specific advertisement, with an optional date range filter. Only the owning seller or a platform admin may call it.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The ID of the advertisement.
 *       - in: query
 *         name: startAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional start date (ISO 8601 format) to filter view counts.
 *       - in: query
 *         name: endAt
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional end date (ISO 8601 format) to filter view counts.
 *     responses:
 *       '200':
 *         description: The total view count for the advertisement within the specified range.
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
 *                     advertisement:
 *                       $ref: '#/components/schemas/Advertisement'
 *                     stats:
 *                       type: object
 *                       properties:
 *                         startAt:
 *                           type: string
 *                           format: date-time
 *                           nullable: true
 *                           description: The start date of the filter range.
 *                         endAt:
 *                           type: string
 *                           format: date-time
 *                           nullable: true
 *                           description: The end date of the filter range.
 *                         count:
 *                           type: integer
 *                           description: The total number of views.
 *       '403':
 *         description: The caller is neither the owning seller nor a platform admin.
 */
router.get(
  "/:id/view-count",
  isAuth,
  validateZod({
    params: adminValidation.advertisement.idParams,
    query: adminValidation.advertisement.viewCountQuery,
  }),
  AdvertisementController.getAdViewCount,
);

/**
 * @swagger
 * /api/admin/advertisement/{id}/coin-ledger:
 *   get:
 *     tags: [Advertisement]
 *     summary: Get advertisement coin funding and seller-return ledger
 *     description: Returns the funding account plus the latest settlement cohorts, seller returns, and funding transactions. Monetary coin fields are exact decimal strings.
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
 *         description: Advertisement coin-ledger details.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/AdvertisementCoinLedger'
 *             example:
 *               success: true
 *               data:
 *                 fundingAccount:
 *                   id: 11111111-1111-4111-8111-111111111111
 *                   advertisementId: 22222222-2222-4222-8222-222222222222
 *                   sourceSellerId: 33333333-3333-4333-8333-333333333333
 *                   coinToCurrencyRate: "10.000000"
 *                   sellerFundingAvailableAmount: "15.00"
 *                   platformAdvanceOutstandingAmount: "0.00"
 *                   platformFundedConsumedAmount: "0.00"
 *                   platformPromotionalExpenseAmount: "0.00"
 *                   status: active
 *                   openedAt: "2026-09-13T01:00:00.000Z"
 *                   closedAt: null
 *                   createdAt: "2026-09-13T01:00:00.000Z"
 *                   updatedAt: "2026-09-13T01:05:00.000Z"
 *                 cohorts:
 *                   - id: 44444444-4444-4444-8444-444444444444
 *                     fundingAccountId: 11111111-1111-4111-8111-111111111111
 *                     businessDate: "2026-09-13"
 *                     claimSettlementAt: "2026-09-13T16:00:00.000Z"
 *                     openingPlatformAdvanceAmount: "0.00"
 *                     sellerFundedAmount: "30.00"
 *                     acquiredRewardAmount: "15.00"
 *                     advanceCreatedAmount: "0.00"
 *                     advanceRepaidAmount: "0.00"
 *                     advanceCancelledAtExpiryAmount: "0.00"
 *                     sellerSurplusReturnedAmount: "15.00"
 *                     closingPlatformAdvanceAmount: "0.00"
 *                     status: settled
 *                     settledAt: "2026-09-13T16:01:00.000Z"
 *                     createdAt: "2026-09-13T01:05:00.000Z"
 *                     updatedAt: "2026-09-13T16:01:00.000Z"
 *                 sellerReturns:
 *                   - id: 55555555-5555-4555-8555-555555555555
 *                     sourceSellerId: 33333333-3333-4333-8333-333333333333
 *                     advertisementId: 22222222-2222-4222-8222-222222222222
 *                     fundingAccountId: 11111111-1111-4111-8111-111111111111
 *                     settlementCohortId: 44444444-4444-4444-8444-444444444444
 *                     rewardAllocationId: null
 *                     userCoinLotId: null
 *                     reason: unacquired_surplus
 *                     coinAmount: "15.00"
 *                     coinToCurrencyRate: "10.000000"
 *                     currencyEquivalent: "1.50"
 *                     destinationType: advertisement_balance
 *                     destinationReferenceId: 22222222-2222-4222-8222-222222222222
 *                     idempotencyKey: cohort-surplus:44444444-4444-4444-8444-444444444444
 *                     metadata: null
 *                     createdAt: "2026-09-13T16:01:00.000Z"
 *                 fundingTransactions:
 *                   - id: 66666666-6666-4666-8666-666666666666
 *                     fundingAccountId: 11111111-1111-4111-8111-111111111111
 *                     settlementCohortId: 44444444-4444-4444-8444-444444444444
 *                     type: view_funded
 *                     coinAmount: "15.00"
 *                     currencyEquivalent: "1.50"
 *                     coinToCurrencyRate: "10.000000"
 *                     adViewCountId: 77777777-7777-4777-8777-777777777777
 *                     treasureBoxRewardAllocationId: null
 *                     userCoinLotId: null
 *                     sellerReturnTransactionId: null
 *                     idempotencyKey: view-funded:77777777-7777-4777-8777-777777777777
 *                     metadata: null
 *                     createdAt: "2026-09-13T01:05:00.000Z"
 *       '403':
 *         description: The authenticated account does not own this advertisement.
 *       '404':
 *         description: Funding account not found.
 *       '409':
 *         description: Coin ledger is not enabled.
 */
router.get(
  "/:id/coin-ledger",
  isAuth,
  validateZod({ params: adminValidation.advertisement.idParams }),
  AdvertisementController.getAdvertisementCoinLedger,
);

/**
 * @swagger
 * /api/admin/advertisement/budget/{id}:
 *   put:
 *     tags: [Advertisement]
 *     summary: Increase advertisement balance
 *     description: Canonical balance-funding endpoint; replaces the retired deposit endpoint. increase debits the product seller wallet and credits the ad by the requested amount. Funding requires an active seller, sufficient wallet funds, and an ad that is not archived or financially closed. decrease is accepted as an operation but returns 409 because withdrawals are not supported. set is not accepted and returns 400.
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
 *             required: [operation, amount, idempotencyKey]
 *             properties:
 *               operation: { type: string, enum: [increase, decrease] }
 *               amount: { oneOf: [{ type: string }, { type: number }], example: "200.00", description: Positive TWD amount with at most two decimal places. Increase adds this amount to the advertisement balance. }
 *               idempotencyKey: { type: string, minLength: 8, maxLength: 200 }
 *               metadata: { type: object, additionalProperties: true }
 *     responses:
 *       '400': { description: Invalid operation, amount, idempotency key, or advertisement UUID. }
 *       '401': { description: Authentication required. }
 *       '404': { description: Advertisement not found. }
 *       '200':
 *         description: Updated advertisement balance plus linked wallet and ledger transactions. Decimal wallet values are strings. A depleted ad is automatically reactivated only when its new balance reaches the configured minimum; paused ads remain paused.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   allOf:
 *                     - $ref: '#/components/schemas/AdvertisementBudgetStatus'
 *                     - type: object
 *                       properties:
 *                         wallet: { $ref: '#/components/schemas/AccountWallet' }
 *                         walletTransaction: { $ref: '#/components/schemas/AccountWalletTransaction' }
 *                         advertisementTransaction:
 *                           type: object
 *                           properties:
 *                             type: { type: string, example: wallet_funding }
 *                             amount: { type: number, example: 200 }
 *                             balanceBefore: { type: string, example: "0.00" }
 *                             balanceAfter: { type: string, example: "200.00" }
 *                         idempotentReplay: { type: boolean, example: false }
 *       '403': { description: Only the owning seller or a platform administrator may fund the ad. }
 *       '409': { description: Insufficient wallet balance, inactive seller, inactive/deleted product (AD_PRODUCT_NOT_ACTIVE), archived/closed ad, idempotency conflict, or unsupported decrease operation. }
 *       '503': { description: Wallet-based advertisement funding is disabled during rollout. }
 */
router.put(
  "/budget/:id",
  isAuth,
  validateZod({
    params: adminValidation.advertisement.idParams,
    body: adminValidation.advertisement.budgetBody,
  }),
  AdvertisementController.adjustAdBudget,
);

/**
 * @swagger
 * /api/admin/advertisement/status/{id}:
 *   put:
 *     tags: [Advertisement]
 *     summary: Update advertisement status
 *     description: Only the owning seller or a platform admin may change the status. Activation additionally requires an active product, an active variant with stock greater than reserve, and sufficient advertisement balance. Archiving is permanent and immediately permits a new ad for the product. The 30-minute maintenance job financially closes the archived ad once outstanding assignment/reward obligations are resolved; archiving itself does not move its balance.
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
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [active, paused, depleted, archived]
 *                 description: The new status for the advertisement.
 *     responses:
 *       '200':
 *         description: The advertisement with the updated status.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/AdvertisementBudgetStatus'
 *       '403':
 *         description: The caller is neither the owning seller nor a platform admin.
 *       '409':
 *         description: Activation prerequisites failed, or the advertisement is permanently archived.
 */
router.put(
  "/status/:id",
  isAuth,
  validateZod({
    params: adminValidation.advertisement.idParams,
    body: adminValidation.advertisement.statusBody,
  }),
  AdvertisementController.setAdStatus,
);

/**
 * @swagger
 * /api/admin/advertisement/{id}/financial-close:
 *   post:
 *     tags: [Advertisement]
 *     summary: Financially close an archived advertisement
 *     description: The 30-minute coin-ledger maintenance job automatically performs this same operation for eligible archived ads. This endpoint remains an optional manual attempt for the owning seller or platform admin. No fixed 24-hour wait is required, but valid pre-archive assignments, collecting reward cycles and demand allocations must all be absent. Expired cycles/claims need maintenance cleanup first. Checks and closure are atomic. Seller funding surplus returns to the ad balance, outstanding platform advances become promotional expense, and financiallyClosedAt is set. Existing acquired user coins remain valid. Does not credit the seller wallet or transfer funds. Repeated calls, including after automatic closure, succeed without repeating accounting changes.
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
 *         description: The financially closed advertisement, including an unchanged original timestamp if already closed.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/Advertisement'
 *             example:
 *               success: true
 *               data:
 *                 id: 22222222-2222-4222-8222-222222222222
 *                 productId: 88888888-8888-4888-8888-888888888888
 *                 title: Archived campaign
 *                 description: null
 *                 video_url: https://example.com/archive-ad.mp4
 *                 archivedAt: "2026-09-12T00:00:00.000Z"
 *                 archiveGraceEndsAt: "2026-09-13T00:00:00.000Z"
 *                 financiallyClosedAt: "2026-09-13T00:05:00.000Z"
 *                 replacementOfAdvertisementId: null
 *                 createdAt: "2026-09-01T00:00:00.000Z"
 *                 updatedAt: "2026-09-13T00:05:00.000Z"
 *       '403':
 *         description: The authenticated account does not own this advertisement.
 *       '404':
 *         description: Advertisement not found.
 *       '409':
 *         description: Not archived, ledger disabled, or outstanding obligations. Grace being in the future alone is not a blocker.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: false
 *                 message:
 *                   type: string
 *                 code:
 *                   type: string
 *                   description: Present for outstanding-obligation errors; other existing 409 errors may omit it.
 *                   enum: [AD_FINANCIAL_CLOSE_ASSIGNMENTS_PENDING, AD_FINANCIAL_CLOSE_CYCLES_PENDING, AD_FINANCIAL_CLOSE_CLAIMS_PENDING]
 */
router.post(
  "/:id/financial-close",
  isAuth,
  validateZod({ params: adminValidation.advertisement.idParams }),
  AdvertisementController.financiallyCloseAdvertisement,
);

/**
 * @swagger
 * /api/admin/advertisement/{id}/balance-transfer:
 *   post:
 *     tags: [Advertisement]
 *     summary: Transfer archived ad balance to its replacement
 *     description: Moves available currency from a financially closed source ad to its direct replacement for the same product and seller. Neither ad is automatically activated. Reusing the same idempotencyKey and transfer parameters returns the original transfer; a key collision or changed parameters returns 409. Amount must have at most two decimal places. Balances are locked against withdrawal and settlement updates.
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
 *             required: [destinationAdvertisementId, amount, idempotencyKey]
 *             properties:
 *               destinationAdvertisementId:
 *                 type: string
 *                 format: uuid
 *               amount:
 *                 type: number
 *                 exclusiveMinimum: 0
 *               idempotencyKey:
 *                 type: string
 *     responses:
 *       '200':
 *         description: Immutable balance-transfer record.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/AdvertisementBalanceTransfer'
 *             example:
 *               success: true
 *               data:
 *                 id: 99999999-9999-4999-8999-999999999999
 *                 sourceAdvertisementId: 22222222-2222-4222-8222-222222222222
 *                 destinationAdvertisementId: aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa
 *                 sourceSellerId: 33333333-3333-4333-8333-333333333333
 *                 coinAmount: "200.00"
 *                 coinToCurrencyRate: "10.000000"
 *                 currencyAmount: "20.00"
 *                 sourceBalanceBefore: "50.00"
 *                 sourceBalanceAfter: "30.00"
 *                 destinationBalanceBefore: "100.00"
 *                 destinationBalanceAfter: "120.00"
 *                 idempotencyKey: transfer-archived-ad-20260913-001
 *                 createdAt: "2026-09-13T02:00:00.000Z"
 *       '400':
 *         description: Invalid amount, same source/destination, or insufficient source balance.
 *       '403':
 *         description: The authenticated account does not own the source advertisement.
 *       '404':
 *         description: Source or destination advertisement not found.
 *       '409':
 *         description: Ads are not a valid source/replacement pair.
 */
router.post(
  "/:id/balance-transfer",
  isAuth,
  validateZod({
    params: adminValidation.advertisement.idParams,
    body: adminValidation.advertisement.balanceTransferBody,
  }),
  AdvertisementController.transferArchivedAdvertisementBalance,
);

export default router;

/**
 * @swagger
 * components:
 *   schemas:
 *     AdvertisementWithdrawalPreview:
 *       type: object
 *       properties:
 *         advertisementId:
 *           type: string
 *           format: uuid
 *         sellerId:
 *           type: string
 *           format: uuid
 *         eligible:
 *           type: boolean
 *         reasons:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               code:
 *                 type: string
 *               message:
 *                 type: string
 *         balance:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *         withdrawableAmount:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *         walletBalance:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *           nullable: true
 *         currency:
 *           type: string
 *           enum:
 *             - TWD
 *         advertisementStatus:
 *           type: string
 *           enum:
 *             - active
 *             - paused
 *             - depleted
 *             - archived
 *         financiallyClosedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         confirmationToken:
 *           type: string
 *           pattern: ^[a-f0-9]{64}$
 *           description: >-
 *             Opaque snapshot token from preview; bound to caller and advertisement. Obtain a new preview after
 *             any conflict.
 *     AdvertisementWithdrawalResult:
 *       type: object
 *       properties:
 *         advertisementId:
 *           type: string
 *           format: uuid
 *         mode:
 *           type: string
 *           enum:
 *             - all
 *             - amount
 *         withdrawnAmount:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *         advertisementBalanceBefore:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *         advertisementBalanceAfter:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *         walletBalanceBefore:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *         walletBalanceAfter:
 *           type: string
 *           pattern: ^\d+\.\d{2}$
 *           example: "300.00"
 *           description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *         walletId:
 *           type: string
 *           format: uuid
 *         walletTransactionId:
 *           type: string
 *           format: uuid
 *         advertisementTransactionId:
 *           type: string
 *           format: uuid
 *         advertisementStatus:
 *           type: string
 *           enum:
 *             - archived
 *         financiallyClosedAt:
 *           type: string
 *           format: date-time
 *           nullable: true
 *         idempotentReplay:
 *           type: boolean
 *     AdvertisementWithdrawalRequest:
 *       oneOf:
 *         - type: object
 *           properties:
 *             mode:
 *               type: string
 *               enum:
 *                 - all
 *             expectedBalance:
 *               type: string
 *               pattern: ^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$
 *               example: "300.00"
 *               description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *             confirmationToken:
 *               type: string
 *               pattern: ^[a-f0-9]{64}$
 *               description: >-
 *                 Opaque snapshot token from preview; bound to caller and advertisement. Obtain a new preview
 *                 after any conflict.
 *             idempotencyKey:
 *               type: string
 *               minLength: 8
 *               maxLength: 200
 *           required:
 *             - mode
 *             - expectedBalance
 *             - confirmationToken
 *             - idempotencyKey
 *           additionalProperties: false
 *         - type: object
 *           properties:
 *             mode:
 *               type: string
 *               enum:
 *                 - amount
 *             expectedBalance:
 *               type: string
 *               pattern: ^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$
 *               example: "300.00"
 *               description: Exact decimal TWD amount; do not parse through floating point for accounting.
 *             confirmationToken:
 *               type: string
 *               pattern: ^[a-f0-9]{64}$
 *               description: >-
 *                 Opaque snapshot token from preview; bound to caller and advertisement. Obtain a new preview
 *                 after any conflict.
 *             idempotencyKey:
 *               type: string
 *               minLength: 8
 *               maxLength: 200
 *             amount:
 *               type: string
 *               pattern: ^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$
 *               example: "300.00"
 *               description: Positive amount, at most the confirmed balance; max 14 whole digits.
 *           required:
 *             - mode
 *             - expectedBalance
 *             - confirmationToken
 *             - idempotencyKey
 *             - amount
 *           additionalProperties: false
 * /api/admin/advertisement/{id}/budget-withdrawal-preview:
 *   get:
 *     tags:
 *       - Advertisement
 *     summary: Preview 回收廣告費
 *     description: >-
 *       Active owning seller or platform admin. Read-only snapshot; eligibility requires archived, financially
 *       closed, initialized seller wallet, no demand allocations or outstanding funding-account balances. Legacy
 *       closed ads without a funding account are allowed. Ineligible valid ads return 200 with reasons.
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
 *       "200":
 *         description: Success
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: "#/components/schemas/AdvertisementWithdrawalPreview"
 *       "400":
 *         description: Invalid request shape/decimal format; existing validation envelope (validationErrors).
 *       "403":
 *         description: "WITHDRAWAL_FORBIDDEN: active admin or owning seller required; employees prohibited."
 *       "404":
 *         description: ADVERTISEMENT_NOT_FOUND
 *       "409":
 *         description: >-
 *           BALANCE_CHANGED, ZERO_BALANCE, INSUFFICIENT_AD_BALANCE, ADVERTISEMENT_NOT_FINANCIALLY_CLOSED,
 *           IDEMPOTENCY_CONFLICT or WITHDRAWAL_BLOCKED. Failure envelope includes success=false, statusCode,
 *           message and code.
 * /api/admin/advertisement/{id}/budget-withdrawal:
 *   post:
 *     tags:
 *       - Advertisement
 *     summary: Return all or part of a closed ad budget to the owning seller wallet
 *     description: >-
 *       Requires archived and financially closed ad. No reactivation or top-up afterwards. Partial withdrawals
 *       permitted with mode=amount. Ad debit, wallet credit and linked ledgers are atomic. Same
 *       actor/key/normalized request replays the original result; changed request conflicts. Fresh preview
 *       needed after balance/ledger changes. Funds go to walletBalance, not revenue or a bank payout. Late
 *       settlement returns may be withdrawn using a fresh preview.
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
 *             $ref: "#/components/schemas/AdvertisementWithdrawalRequest"
 *     responses:
 *       "200":
 *         description: Success
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: "#/components/schemas/AdvertisementWithdrawalResult"
 *       "400":
 *         description: Invalid request shape/decimal format; existing validation envelope (validationErrors).
 *       "403":
 *         description: "WITHDRAWAL_FORBIDDEN: active admin or owning seller required; employees prohibited."
 *       "404":
 *         description: ADVERTISEMENT_NOT_FOUND
 *       "409":
 *         description: >-
 *           BALANCE_CHANGED, ZERO_BALANCE, INSUFFICIENT_AD_BALANCE, ADVERTISEMENT_NOT_FINANCIALLY_CLOSED,
 *           IDEMPOTENCY_CONFLICT or WITHDRAWAL_BLOCKED. Failure envelope includes success=false, statusCode,
 *           message and code.
 */

/**
 * @swagger
 * {
 *   "/api/admin/advertisement/batch/budget": {
 *     "post": {
 *       "tags": [
 *         "Advertisement"
 *       ],
 *       "summary": "Batch increase ad budgets",
 *       "description": "Owner or admin; no employees. 1–100 distinct ads from one seller. All-or-nothing funding; one amount per item (repeat the same amount for uniform funding). Uses available advertising wallet only, excludes withdrawal reservations. Inactive/deleted products and archived/closed ads rejected; paused ads with active products may be funded and stay paused. Idempotency is scoped to actor and full sorted batch.",
 *       "security": [
 *         {
 *           "bearerAuth": []
 *         }
 *       ],
 *       "parameters": [],
 *       "responses": {
 *         "200": {
 *           "description": "Successful operation",
 *           "content": {
 *             "application/json": {
 *               "schema": {
 *                 "type": "object",
 *                 "properties": {
 *                   "success": {
 *                     "type": "boolean"
 *                   },
 *                   "data": {
 *                     "type": "array",
 *                     "items": {
 *                       "type": "object",
 *                       "description": "Existing ad budget response including walletTransaction and advertisementTransaction"
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           }
 *         },
 *         "400": {
 *           "description": "Invalid input or attempt to increase reviewed amounts"
 *         },
 *         "403": {
 *           "description": "Seller scope or role denied"
 *         },
 *         "409": {
 *           "description": "Insufficient available funds, debt, terminal state or idempotency conflict"
 *         }
 *       },
 *       "requestBody": {
 *         "required": true,
 *         "content": {
 *           "application/json": {
 *             "schema": {
 *               "type": "object",
 *               "properties": {
 *                 "items": {
 *                   "type": "array",
 *                   "minItems": 1,
 *                   "maxItems": 100,
 *                   "items": {
 *                     "type": "object",
 *                     "properties": {
 *                       "advertisementId": {
 *                         "type": "string",
 *                         "format": "uuid"
 *                       },
 *                       "amount": {
 *                         "type": "string",
 *                         "pattern": "^(0|[1-9]\\d{0,11})(\\.\\d{1,2})?$",
 *                         "example": "500.00"
 *                       }
 *                     },
 *                     "required": [
 *                       "advertisementId",
 *                       "amount"
 *                     ]
 *                   }
 *                 },
 *                 "idempotencyKey": {
 *                   "type": "string",
 *                   "minLength": 8,
 *                   "maxLength": 120
 *                 }
 *               },
 *               "required": [
 *                 "items",
 *                 "idempotencyKey"
 *               ]
 *             }
 *           }
 *         }
 *       }
 *     }
 *   },
 *   "/api/admin/advertisement/batch/status": {
 *     "patch": {
 *       "tags": [
 *         "Advertisement"
 *       ],
 *       "summary": "Batch activate or pause ads",
 *       "description": "1–100 distinct ads. Per-item results; owner/admin only. Existing activation prerequisites apply; archived ads cannot be reactivated.",
 *       "security": [
 *         {
 *           "bearerAuth": []
 *         }
 *       ],
 *       "parameters": [],
 *       "responses": {
 *         "200": {
 *           "description": "Successful operation",
 *           "content": {
 *             "application/json": {
 *               "schema": {
 *                 "type": "object",
 *                 "properties": {
 *                   "success": {
 *                     "type": "boolean"
 *                   },
 *                   "data": {
 *                     "type": "array",
 *                     "items": {
 *                       "type": "object",
 *                       "properties": {
 *                         "advertisementId": {
 *                           "type": "string",
 *                           "format": "uuid"
 *                         },
 *                         "success": {
 *                           "type": "boolean"
 *                         },
 *                         "data": {
 *                           "type": "object"
 *                         },
 *                         "statusCode": {
 *                           "type": "integer"
 *                         },
 *                         "message": {
 *                           "type": "string"
 *                         }
 *                       }
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           }
 *         },
 *         "400": {
 *           "description": "Invalid input or attempt to increase reviewed amounts"
 *         },
 *         "403": {
 *           "description": "Seller scope or role denied"
 *         },
 *         "409": {
 *           "description": "Insufficient available funds, debt, terminal state or idempotency conflict"
 *         }
 *       },
 *       "requestBody": {
 *         "required": true,
 *         "content": {
 *           "application/json": {
 *             "schema": {
 *               "type": "object",
 *               "properties": {
 *                 "advertisementIds": {
 *                   "type": "array",
 *                   "items": {
 *                     "type": "string",
 *                     "format": "uuid"
 *                   },
 *                   "minItems": 1,
 *                   "maxItems": 100
 *                 },
 *                 "status": {
 *                   "type": "string",
 *                   "enum": [
 *                     "active",
 *                     "paused"
 *                   ]
 *                 }
 *               },
 *               "required": [
 *                 "advertisementIds",
 *                 "status"
 *               ]
 *             }
 *           }
 *         }
 *       }
 *     }
 *   },
 *   "/api/admin/advertisement/{id}/auto-refill": {
 *     "get": {
 *       "tags": [
 *         "Advertisement"
 *       ],
 *       "summary": "Read ad automatic-refill settings",
 *       "description": "Owner/admin only. Default disabled and amount 500.00.",
 *       "security": [
 *         {
 *           "bearerAuth": []
 *         }
 *       ],
 *       "parameters": [
 *         {
 *           "name": "id",
 *           "in": "path",
 *           "required": true,
 *           "schema": {
 *             "type": "string",
 *             "format": "uuid"
 *           }
 *         }
 *       ],
 *       "responses": {
 *         "200": {
 *           "description": "Successful operation",
 *           "content": {
 *             "application/json": {
 *               "schema": {
 *                 "type": "object",
 *                 "properties": {
 *                   "success": {
 *                     "type": "boolean"
 *                   },
 *                   "data": {
 *                     "type": "object",
 *                     "properties": {
 *                       "advertisementId": {
 *                         "type": "string",
 *                         "format": "uuid"
 *                       },
 *                       "enabled": {
 *                         "type": "boolean",
 *                         "default": false
 *                       },
 *                       "amount": {
 *                         "type": "string",
 *                         "pattern": "^(0|[1-9]\\d{0,11})(\\.\\d{1,2})?$",
 *                         "example": "500.00"
 *                       },
 *                       "waitingSince": {
 *                         "type": "string",
 *                         "format": "date-time",
 *                         "nullable": true
 *                       },
 *                       "lastReason": {
 *                         "description": "Includes wallet_below_auto_refill_threshold when available seller wallet balance is below the wallet setting; the ad switch remains enabled.",
 *                         "type": "string",
 *                         "nullable": true
 *                       }
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           }
 *         },
 *         "400": {
 *           "description": "Invalid input or attempt to increase reviewed amounts"
 *         },
 *         "403": {
 *           "description": "Seller scope or role denied"
 *         },
 *         "409": {
 *           "description": "Insufficient available funds, debt, terminal state or idempotency conflict"
 *         }
 *       }
 *     },
 *     "put": {
 *       "tags": [
 *         "Advertisement"
 *       ],
 *       "summary": "Configure fixed-amount automatic refill",
 *       "description": "Owner/admin only; employees denied. Enabling or changing amount requires an active non-deleted product and seller, and a non-archived/non-closed ad; paused ads may retain/edit settings but cannot automatically debit. Otherwise returns 409 AD_AUTO_REFILL_NOT_ALLOWED. Authorized callers can still disable by sending enabled=false without amount. Minimum NT$100; technical maximum NT$90071992547409.91, at most two decimal places; no separate business maximum; default NT$500 for a new setting. Omitted amount preserves existing amount. Fixed trigger balance < 100; exactly 100 does not trigger. No daily cap. Eligible active/depleted ads only, active product and seller. Full spendable wallet amount required; never use revenue or reserved funds. Events: view debit, completed wallet deposit, enabling/changing settings. No minute cron. Paused/archived/closed ads excluded.",
 *       "security": [
 *         {
 *           "bearerAuth": []
 *         }
 *       ],
 *       "parameters": [
 *         {
 *           "name": "id",
 *           "in": "path",
 *           "required": true,
 *           "schema": {
 *             "type": "string",
 *             "format": "uuid"
 *           }
 *         }
 *       ],
 *       "responses": {
 *         "200": {
 *           "description": "Successful operation",
 *           "content": {
 *             "application/json": {
 *               "schema": {
 *                 "type": "object",
 *                 "properties": {
 *                   "success": {
 *                     "type": "boolean"
 *                   },
 *                   "data": {
 *                     "type": "object",
 *                     "properties": {
 *                       "advertisementId": {
 *                         "type": "string",
 *                         "format": "uuid"
 *                       },
 *                       "enabled": {
 *                         "type": "boolean",
 *                         "default": false
 *                       },
 *                       "amount": {
 *                         "type": "string",
 *                         "pattern": "^(0|[1-9]\\d{0,11})(\\.\\d{1,2})?$",
 *                         "example": "500.00"
 *                       },
 *                       "waitingSince": {
 *                         "type": "string",
 *                         "format": "date-time",
 *                         "nullable": true
 *                       },
 *                       "lastReason": {
 *                         "description": "Includes wallet_below_auto_refill_threshold when available seller wallet balance is below the wallet setting; the ad switch remains enabled.",
 *                         "type": "string",
 *                         "nullable": true
 *                       }
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           }
 *         },
 *         "400": {
 *           "description": "Invalid input or attempt to increase reviewed amounts"
 *         },
 *         "403": {
 *           "description": "Seller scope or role denied"
 *         },
 *         "409": {
 *           "description": "Insufficient available funds, debt, terminal state or idempotency conflict"
 *         }
 *       },
 *       "requestBody": {
 *         "required": true,
 *         "content": {
 *           "application/json": {
 *             "schema": {
 *               "type": "object",
 *               "properties": {
 *                 "enabled": {
 *                   "type": "boolean"
 *                 },
 *                 "amount": {
 *                   "type": "string",
 *                   "pattern": "^(0|[1-9]\\d{0,11})(\\.\\d{1,2})?$",
 *                   "example": "500.00"
 *                 }
 *               },
 *               "required": [
 *                 "enabled"
 *               ]
 *             }
 *           }
 *         }
 *       }
 *     }
 *   }
 * }
 */

/**
 * @swagger
 * /api/admin/advertisement/batch/auto-refill:
 *   put:
 *     tags: [Advertisement]
 *     summary: Batch configure automatic ad refill
 *     description: Owner or admin; employees denied per item. Each item revalidates the same state restrictions as the single settings endpoint; inactive/deleted products or sellers and archived/closed ads reject enabling or amount changes with 409. Disabling without amount remains allowed. Paused ads allow configuration but do not automatically debit. Applies common settings to 1–100 distinct ads in request order, returning individual results without rolling back successful items. Admins may operate ads belonging to different sellers. Omitted amount preserves each existing setting, or defaults to 500 for new settings. Enabling may immediately debit the owning seller's advertising wallet if eligible and balance is below 100. Success means settings saved, not necessarily funds transferred; inspect lastReason and refresh balances. Repeated requests recheck balances and may trigger another refill if funds have since been spent.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [advertisementIds, enabled]
 *             additionalProperties: false
 *             properties:
 *               advertisementIds:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 100
 *                 uniqueItems: true
 *                 items: { type: string, format: uuid }
 *               enabled: { type: boolean }
 *               amount:
 *                 type: string
 *                 example: '500.00'
 *                 description: TWD decimal with at most two places; minimum 100, technical maximum 90071992547409.91. No separate business maximum.
 *     responses:
 *       '200':
 *         description: Per-ad results; inspect every success flag even when outer success is true.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       advertisementId: { type: string, format: uuid }
 *                       success: { type: boolean }
 *                       message: { type: string }
 *                       statusCode: { type: integer }
 *                       code: { type: string }
 *                       data:
 *                         type: object
 *                         properties:
 *                           advertisementId: { type: string, format: uuid }
 *                           enabled: { type: boolean }
 *                           amount: { type: string }
 *                           waitingSince: { type: string, format: date-time, nullable: true }
 *                           lastReason: { type: string, nullable: true, description: Includes wallet_below_auto_refill_threshold when blocked by the seller wallet threshold. }
 *                           updatedAt: { type: string, format: date-time }
 *       '400':
 *         description: Invalid batch, duplicate IDs or amount outside limits; no items processed.
 *       '401':
 *         description: Authentication required.
 */

/**
 * @swagger
 * components:
 *   schemas:
 *     AdvertisementMultipartCreatePayload:
 *       type: object
 *       additionalProperties: false
 *       required: [productId, title]
 *       properties:
 *         productId: { type: string, format: uuid }
 *         title: { type: string, minLength: 1 }
 *         description: { type: string, nullable: true }
 *     AdvertisementMultipartUpdatePayload:
 *       type: object
 *       additionalProperties: false
 *       description: Empty object is valid for a video-only replacement. Omitted title/description stay unchanged; description=null clears it.
 *       properties:
 *         title: { type: string, minLength: 1 }
 *         description: { type: string, nullable: true }
 * /api/admin/advertisement/create-with-video:
 *   post:
 *     tags: [Advertisement]
 *     summary: Create an advertisement with an uploaded video
 *     description: >-
 *       Only the product seller or a platform admin may create it; employees are rejected.
 *       Exactly one video is required. Submit a JSON payload string (AdvertisementMultipartCreatePayload)
 *       and one files part. The server generates the advertisement UUID before uploading directly to
 *       videos/advertisement/<id>/<uuid>.<detectedExtension>, then commits the advertisement, default
 *       paused/zero-balance stats and normal funding-account initialization in the existing transaction.
 *       A product may have only one non-archived advertisement. Archive the current ad before creating
 *       a replacement; replacementOfAdvertisementId is assigned by the server. This endpoint does not
 *       fund, activate, withdraw, transfer or financially close advertisements. File signatures must
 *       identify video content. Whole-request limit is 50 MiB including JSON/framing, payload limit is
 *       64 KiB. No form_uuid, fileIds, temporary R2 folder or pre-uploaded video_url is accepted.
 *       Retain the same Idempotency-Key and payload/video bytes on retries. Identical retries return
 *       the current saved advertisement; changed inputs return IDEMPOTENCY_KEY_CONFLICT. Retry records
 *       use IDEMPOTENCY_KEY_RETENTION_DAYS (default 3 days). The existing JSON create API is unchanged.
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
 *                 description: JSON serialization of AdvertisementMultipartCreatePayload.
 *                 example: '{"productId":"f716abef-4a76-4bf9-b946-6c6aa72c13f3","title":"新品介紹","description":"廣告影片"}'
 *               files:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 1
 *                 items: { type: string, format: binary }
 *     responses:
 *       '200':
 *         description: Advertisement row with final public video_url and lifecycle metadata; stats/financial relations are not nested in this response.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data: { $ref: '#/components/schemas/Advertisement' }
 *       '400': { description: Invalid payload/UUID, missing or multiple files, or unsupported/damaged/non-video content. }
 *       '401': { description: Authentication required. }
 *       '403': { description: Employee or seller ownership violation. }
 *       '404': { description: Product unavailable. }
 *       '409': { description: Current non-archived advertisement exists, IDEMPOTENCY_KEY_CONFLICT or IDEMPOTENCY_IN_PROGRESS. }
 *       '413': { description: Whole request exceeds 50 MiB or JSON payload exceeds 64 KiB. }
 *       '415': { description: multipart/form-data required. }
 * /api/admin/advertisement/{id}/with-video:
 *   put:
 *     tags: [Advertisement]
 *     summary: Replace an advertisement video and optionally update its title/description
 *     description: >-
 *       Same authentication, multipart format, Idempotency-Key and size limits as create-with-video.
 *       Payload follows AdvertisementMultipartUpdatePayload; {} means replace video only. productId,
 *       status, budget, video_url and lifecycle fields cannot be supplied. Existing JSON creative-edit
 *       ownership/lifecycle behavior is preserved, including archived-ad creative edits. Replacing a
 *       video does not change balances, status, funding records or lifecycle metadata. Previous video
 *       objects stay stored. Retry losers and rejected new uploads clean only their own unused objects;
 *       unresolved commit outcomes retain objects rather than risking deletion of a saved video.
 *       Use the existing JSON PUT endpoint for text-only changes with no new video.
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
 *               payload:
 *                 type: string
 *                 description: JSON serialization of AdvertisementMultipartUpdatePayload.
 *                 example: '{"title":"更新標題","description":null}'
 *               files:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 1
 *                 items: { type: string, format: binary }
 *     responses:
 *       '200':
 *         description: Current advertisement row with final video_url; original JSON response shape is preserved.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data: { $ref: '#/components/schemas/Advertisement' }
 *       '400': { description: Invalid payload, file count or video content. }
 *       '401': { description: Authentication required. }
 *       '403': { description: Employee or seller ownership violation. }
 *       '404': { description: Advertisement or linked product unavailable. }
 *       '409': { description: IDEMPOTENCY_KEY_CONFLICT or IDEMPOTENCY_IN_PROGRESS. }
 *       '413': { description: Whole request exceeds 50 MiB or payload exceeds 64 KiB. }
 *       '415': { description: multipart/form-data required. }
 */
